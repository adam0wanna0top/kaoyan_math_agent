import Foundation
import Security

/// Starts everything behind the renderer, inside this app process:
///
///   1. host-core (Rust, linked as host-core-ffi) on a loopback port, guarded
///      by a random token;
///   2. embedded Node (nodejs-mobile) running `nodejs-project/mobile-main.mjs`,
///      which runs PI-Desktop's main process headless, connects to host-core,
///      runs agent-runtime in a worker thread, and serves the renderer over a
///      WebSocket bridge guarded by a second random token.
///
/// Both may start only once per process.
enum MobileHost {
    struct Started {
        let bridgeURL: String
        let hostCorePort: UInt16
        let bridgePort: UInt16
        let dataDir: URL
        let logFile: URL
    }

    enum Failure: Error, CustomStringConvertible {
        case missingBundle(String)
        case hostCore
        case noPort

        var description: String {
            switch self {
            case .missingBundle(let name): return "应用包里缺少 \(name)"
            case .hostCore: return "host-core 启动失败"
            case .noPort: return "找不到可用的本机端口"
            }
        }
    }

    private(set) static var started: Started?

    static func start() throws -> Started {
        if let started { return started }
        let files = FileManager.default
        guard let project = Bundle.main.url(forResource: "nodejs-project", withExtension: nil) else {
            throw Failure.missingBundle("nodejs-project")
        }
        let support = files.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let documents = files.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let dataDir = support.appendingPathComponent("pi-data", isDirectory: true)
        let workspace = documents.appendingPathComponent("workspace", isDirectory: true)
        let home = support.appendingPathComponent("home", isDirectory: true)
        let logFile = support.appendingPathComponent("logs/mobile-host.log")
        for dir in [dataDir, workspace, home, logFile.deletingLastPathComponent()] {
            try files.createDirectory(at: dir, withIntermediateDirectories: true)
        }

        let hostToken = randomToken()
        let hostPort = dataDir.path.withCString { dir in
            hostToken.withCString { token in pi_host_core_start(dir, token) }
        }
        guard hostPort != 0 else { throw Failure.hostCore }

        guard let bridgePort = freeLoopbackPort() else { throw Failure.noPort }
        let bridgeToken = randomToken()

        var environment: [String: String] = [
            "PI_DESKTOP_DATA_DIR": dataDir.path,
            "PI_MOBILE_HOST_CORE_PORT": String(hostPort),
            "PI_MOBILE_HOST_CORE_TOKEN": hostToken,
            "PI_DESKTOP_DEV_WEB_BRIDGE_PORT": String(bridgePort),
            "PI_DESKTOP_DEV_WEB_BRIDGE_TOKEN": bridgeToken,
            "PI_MOBILE_RESOURCES": project.appendingPathComponent("resources").path,
            "PI_MOBILE_MAIN_ENTRY": project.appendingPathComponent("desktop-main/index.js").path,
            "PI_MOBILE_WORKSPACE": workspace.path,
            "PI_MOBILE_LOG_FILE": logFile.path,
            "PI_MOBILE_OS_VERSION": ProcessInfo.processInfo.operatingSystemVersionString,
            "PI_MOBILE_LOCALE": Locale.preferredLanguages.first ?? "zh-CN",
            "HOME": home.path,
            "TMPDIR": files.temporaryDirectory.path,
        ]
        #if DEBUG
        // Per-channel call counts and last errors, to find what the renderer
        // asks for that the headless main cannot answer.
        environment["PI_DESKTOP_DEV_WEB_BRIDGE_LOG"] = logFile.deletingLastPathComponent()
            .appendingPathComponent("bridge-usage.json").path
        #endif
        for (key, value) in environment {
            setenv(key, value, 1)
        }
        NodeRunner.start(script: project.appendingPathComponent("mobile-main.mjs").path, arguments: [])

        let result = Started(
            bridgeURL: "ws://127.0.0.1:\(bridgePort)/?token=\(bridgeToken)",
            hostCorePort: hostPort,
            bridgePort: bridgePort,
            dataDir: dataDir,
            logFile: logFile
        )
        started = result
        #if DEBUG
        // Lets Mac-side tests (apps/ipad/mobile-host/smoke.mjs) reach the
        // simulator's bridge. Debug builds only; the file stays in the sandbox.
        try? result.bridgeURL.write(
            to: logFile.deletingLastPathComponent().appendingPathComponent("bridge-url.txt"),
            atomically: true, encoding: .utf8)
        #endif
        return result
    }

    /// 32 hex characters from the system CSPRNG.
    private static func randomToken() -> String {
        var bytes = [UInt8](repeating: 0, count: 16)
        let status = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        precondition(status == errSecSuccess, "SecRandomCopyBytes failed")
        return bytes.map { String(format: "%02x", $0) }.joined()
    }

    /// Ask the kernel for a free loopback port. Node binds it right after; the
    /// window in which another process could take it is tiny and harmless (the
    /// bridge would fail to start and the diagnostics screen would say so).
    private static func freeLoopbackPort() -> UInt16? {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return nil }
        defer { close(fd) }
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = 0
        addr.sin_addr.s_addr = inet_addr("127.0.0.1")
        let bound = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard bound == 0 else { return nil }
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        let named = withUnsafeMutablePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                getsockname(fd, $0, &length)
            }
        }
        guard named == 0 else { return nil }
        return UInt16(bigEndian: addr.sin_port)
    }
}
