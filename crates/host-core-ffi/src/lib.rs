//! C ABI for running host-core inside a mobile app process.
//!
//! iOS forbids spawning subprocesses, so instead of launching the
//! `pi-desktop-host-core` binary the app links this static library and calls
//! [`pi_host_core_start`]. host-core then listens on `127.0.0.1:<port>` and
//! speaks the unchanged NDJSON JSON-RPC protocol to whoever connects (the
//! embedded Node host in production, the Swift shell in the P0 probe).
//!
//! Any process on the device can reach a loopback port, so every connection
//! must open with the token the app passed to [`pi_host_core_start`] on its own
//! line; anything else is dropped before host-core sees a byte.

use std::ffi::{c_char, CStr};
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

/// How long a new connection has to present its token.
const AUTH_TIMEOUT: Duration = Duration::from_secs(5);

/// Start host-core on a background thread.
///
/// `data_dir` is a NUL-terminated UTF-8 path inside the app sandbox; `token`
/// is a NUL-terminated secret (at least 16 bytes) every client must send as
/// its first line. Returns the loopback TCP port, or 0 on failure. Connections
/// are served one at a time; each gets a freshly opened state over the same
/// data dir.
///
/// # Safety
///
/// `data_dir` and `token` must each be NULL or point to a valid
/// NUL-terminated string that stays alive for the duration of the call.
#[no_mangle]
pub unsafe extern "C" fn pi_host_core_start(data_dir: *const c_char, token: *const c_char) -> u16 {
    if data_dir.is_null() || token.is_null() {
        return 0;
    }
    let data_dir = match unsafe { CStr::from_ptr(data_dir) }.to_str() {
        Ok(path) => PathBuf::from(path),
        Err(_) => return 0,
    };
    let token = match unsafe { CStr::from_ptr(token) }.to_str() {
        Ok(token) if token.len() >= 16 => token.to_owned(),
        _ => return 0,
    };
    start(data_dir, token)
}

/// Start the embedded listener; shared by the C entry point and the Mac
/// development binary.
pub fn start(data_dir: PathBuf, token: String) -> u16 {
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
                if !authenticate(&stream, &token) {
                    tracing::warn!("host-core embedded connection rejected: bad token");
                    let _ = stream.shutdown(std::net::Shutdown::Both);
                    continue;
                }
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

/// Read the first line byte by byte (so nothing after it is buffered away from
/// host-core) and compare it with the expected token.
fn authenticate(stream: &TcpStream, token: &str) -> bool {
    use std::io::Read;
    if stream.set_read_timeout(Some(AUTH_TIMEOUT)).is_err() {
        return false;
    }
    let mut line = Vec::with_capacity(token.len() + 1);
    let mut byte = [0u8; 1];
    let mut reader = stream;
    loop {
        match reader.read(&mut byte) {
            Ok(1) if byte[0] == b'\n' => break,
            Ok(1) if line.len() <= token.len() + 1 => line.push(byte[0]),
            _ => return false,
        }
    }
    if line.last() == Some(&b'\r') {
        line.pop();
    }
    let ok = constant_time_eq(&line, token.as_bytes());
    ok && stream.set_read_timeout(None).is_ok()
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Self-test for the P0 probe: start host-core, connect over loopback, send
/// `requests_json` (NDJSON, one request per line), and return every line the
/// host writes until each request id has a response. The caller frees the
/// returned string with [`pi_host_core_free_string`]. Returns NULL on failure.
///
/// # Safety
///
/// `token` and `requests_ndjson` must each be NULL or point to a valid
/// NUL-terminated string that stays alive for the duration of the call.
#[no_mangle]
pub unsafe extern "C" fn pi_host_core_roundtrip(
    port: u16,
    token: *const c_char,
    requests_ndjson: *const c_char,
) -> *mut c_char {
    if requests_ndjson.is_null() || token.is_null() || port == 0 {
        return std::ptr::null_mut();
    }
    let Ok(requests) = unsafe { CStr::from_ptr(requests_ndjson) }.to_str() else {
        return std::ptr::null_mut();
    };
    let Ok(token) = unsafe { CStr::from_ptr(token) }.to_str() else {
        return std::ptr::null_mut();
    };
    match roundtrip(port, token, requests) {
        Ok(text) => std::ffi::CString::new(text)
            .map(|s| s.into_raw())
            .unwrap_or(std::ptr::null_mut()),
        Err(error) => std::ffi::CString::new(format!("ERROR: {error}"))
            .map(|s| s.into_raw())
            .unwrap_or(std::ptr::null_mut()),
    }
}

fn roundtrip(port: u16, token: &str, requests: &str) -> std::io::Result<String> {
    let mut stream = TcpStream::connect(("127.0.0.1", port))?;
    stream.set_read_timeout(Some(Duration::from_secs(20)))?;
    stream.write_all(token.as_bytes())?;
    stream.write_all(b"\n")?;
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
            let is_response =
                buf.contains("\"id\"") && (buf.contains("\"result\"") || buf.contains("\"error\""));
            if is_response {
                break;
            }
        }
    }
    Ok(output)
}

/// Free a string returned by this library.
///
/// # Safety
///
/// `value` must be NULL or a pointer previously returned by this library that
/// has not been freed yet.
#[no_mangle]
pub unsafe extern "C" fn pi_host_core_free_string(value: *mut c_char) {
    if !value.is_null() {
        drop(unsafe { std::ffi::CString::from_raw(value) });
    }
}
