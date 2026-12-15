//! C ABI for running host-core inside a mobile app process.
//!
//! iOS forbids spawning subprocesses, so instead of launching the
//! `pi-desktop-host-core` binary the app links this static library and calls
//! [`pi_host_core_start`]. host-core then listens on `127.0.0.1:<port>` and
//! speaks the unchanged NDJSON JSON-RPC protocol to whoever connects (the
//! embedded Node host in production, the Swift shell in the P0 probe).
//!
//! P0 limitation: the loopback listener has no authentication yet.

use std::ffi::{c_char, CStr};
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::mpsc;
use std::thread;

/// Start host-core on a background thread.
///
/// `data_dir` is a NUL-terminated UTF-8 path inside the app sandbox.
/// Returns the loopback TCP port, or 0 on failure. Connections are served
/// one at a time; each gets a freshly opened state over the same data dir.
#[no_mangle]
pub extern "C" fn pi_host_core_start(data_dir: *const c_char) -> u16 {
    if data_dir.is_null() {
        return 0;
    }
    let data_dir = match unsafe { CStr::from_ptr(data_dir) }.to_str() {
        Ok(path) => PathBuf::from(path),
        Err(_) => return 0,
    };
    host_core::init_stderr_tracing();

    let listener = match TcpListener::bind(("127.0.0.1", 0)) {
        Ok(listener) => listener,
        Err(error) => {
            tracing::error!(%error, "host-core embedded listener bind failed");
            return 0;
        }
    };
    let port = match listener.local_addr() {
        Ok(addr) => addr.port(),
        Err(_) => return 0,
    };

    let (ready_tx, ready_rx) = mpsc::channel::<bool>();
    let spawned = thread::Builder::new()
        .name("pi-host-core-embedded".into())
        .spawn(move || {
            let runtime = match tokio::runtime::Builder::new_multi_thread()
                .enable_all()
                .build()
            {
                Ok(runtime) => runtime,
                Err(error) => {
                    tracing::error!(%error, "host-core embedded runtime failed");
                    let _ = ready_tx.send(false);
                    return;
                }
            };
            let _ = ready_tx.send(true);
            for stream in listener.incoming() {
                let stream = match stream {
                    Ok(stream) => stream,
                    Err(error) => {
                        tracing::warn!(%error, "host-core embedded accept failed");
                        continue;
                    }
                };
                let _ = stream.set_nodelay(true);
                let reader = match stream.try_clone() {
                    Ok(reader) => reader,
                    Err(_) => continue,
                };
                let result = runtime.block_on(host_core::serve_embedded(
                    &data_dir,
                    Box::new(reader),
                    Box::new(stream),
                ));
                if let Err(error) = result {
                    tracing::warn!(error = %format!("{error:#}"), "host-core embedded session ended");
                }
            }
        });
    if spawned.is_err() || !ready_rx.recv().unwrap_or(false) {
        return 0;
    }
    port
}

/// Self-test for the P0 probe: start host-core, connect over loopback, send
/// `requests_json` (NDJSON, one request per line), and return every line the
/// host writes until each request id has a response. The caller frees the
/// returned string with [`pi_host_core_free_string`]. Returns NULL on failure.
#[no_mangle]
pub extern "C" fn pi_host_core_roundtrip(port: u16, requests_ndjson: *const c_char) -> *mut c_char {
    if requests_ndjson.is_null() || port == 0 {
        return std::ptr::null_mut();
    }
    let Ok(requests) = unsafe { CStr::from_ptr(requests_ndjson) }.to_str() else {
        return std::ptr::null_mut();
    };
    match roundtrip(port, requests) {
        Ok(text) => std::ffi::CString::new(text)
            .map(|s| s.into_raw())
            .unwrap_or(std::ptr::null_mut()),
        Err(error) => std::ffi::CString::new(format!("ERROR: {error}"))
            .map(|s| s.into_raw())
            .unwrap_or(std::ptr::null_mut()),
    }
}

fn roundtrip(port: u16, requests: &str) -> std::io::Result<String> {
    let mut stream = TcpStream::connect(("127.0.0.1", port))?;
    stream.set_read_timeout(Some(std::time::Duration::from_secs(20)))?;
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut output = String::new();
    for line in requests.lines().filter(|l| !l.trim().is_empty()) {
        stream.write_all(line.as_bytes())?;
        stream.write_all(b"\n")?;
        stream.flush()?;
        // Wait for this request's response before sending the next, so later
        // requests can depend on earlier ones (handshake first). Notifications
        // the host emits meanwhile are collected too.
        loop {
            let mut buf = String::new();
            if reader.read_line(&mut buf)? == 0 {
                output.push_str("<connection closed>\n");
                return Ok(output);
            }
            output.push_str(&buf);
            let is_response = buf.contains("\"id\"")
                && (buf.contains("\"result\"") || buf.contains("\"error\""));
            if is_response {
                break;
            }
        }
    }
    Ok(output)
}

/// Free a string returned by this library.
#[no_mangle]
pub extern "C" fn pi_host_core_free_string(value: *mut c_char) {
    if !value.is_null() {
        drop(unsafe { std::ffi::CString::from_raw(value) });
    }
}
