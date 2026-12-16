//! Development helper: run the embedded host-core listener on the Mac, the
//! same way the iPad app does, so the mobile Node host can be tested without
//! a simulator. Prints `PORT <n>` and serves until killed.
//!
//! Usage: host-core-tcp <data-dir> <token>
fn main() {
    let mut args = std::env::args().skip(1);
    let (Some(data_dir), Some(token)) = (args.next(), args.next()) else {
        eprintln!("usage: host-core-tcp <data-dir> <token>");
        std::process::exit(2);
    };
    if token.len() < 16 {
        eprintln!("token must be at least 16 bytes");
        std::process::exit(2);
    }
    let port = host_core_ffi::start(data_dir.into(), token);
    if port == 0 {
        eprintln!("host-core failed to start");
        std::process::exit(1);
    }
    println!("PORT {port}");
    loop {
        std::thread::park();
    }
}
