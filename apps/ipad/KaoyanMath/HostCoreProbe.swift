import Foundation
import SwiftUI

/// P0 / V3: start the embedded Rust host-core, then talk to it over loopback
/// with the unchanged NDJSON JSON-RPC protocol.
enum HostCoreProbe {
    static func run() -> String {
        var lines: [String] = []
        let fm = FileManager.default
        let support = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let dataDir = support.appendingPathComponent("pi-host-core", isDirectory: true)
        lines.append("data dir: \(dataDir.path)")

        let started = Date()
        let port = dataDir.path.withCString { pi_host_core_start($0) }
        guard port != 0 else {
            lines.append("FAIL: pi_host_core_start returned 0")
            return finish(lines)
        }
        lines.append("host-core listening on 127.0.0.1:\(port) (\(ms(since: started)) ms)")

        let requests = [
            #"{"jsonrpc":"2.0","id":1,"method":"app.handshake","params":{"protocolVersion":11}}"#,
            #"{"jsonrpc":"2.0","id":2,"method":"session.create","params":{"mode":"agent"}}"#,
            #"{"jsonrpc":"2.0","id":3,"method":"session.list","params":{}}"#,
        ].joined(separator: "\n")
        let t0 = Date()
        guard let raw = requests.withCString({ pi_host_core_roundtrip(port, $0) }) else {
            lines.append("FAIL: roundtrip returned NULL")
            return finish(lines)
        }
        let output = String(cString: raw)
        pi_host_core_free_string(raw)
        lines.append("roundtrip: \(ms(since: t0)) ms")
        lines.append("---- host output ----")
        lines.append(output)

        let sqlite = dataDir.appendingPathComponent("pi.sqlite")
        let size = (try? fm.attributesOfItem(atPath: sqlite.path)[.size] as? Int) ?? nil
        lines.append("pi.sqlite exists: \(fm.fileExists(atPath: sqlite.path)) size=\(size.map(String.init) ?? "-")")
        let ok = output.contains(#""id":1,"result""#) && output.contains(#""id":2,"result""#)
        lines.append(ok ? "V3 RESULT: PASS" : "V3 RESULT: FAIL")
        return finish(lines)
    }

    private static func ms(since date: Date) -> Int { Int(Date().timeIntervalSince(date) * 1000) }

    private static func finish(_ lines: [String]) -> String {
        let text = lines.joined(separator: "\n")
        // Also persist the report so it can be read from the app container.
        if let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
            try? text.write(to: docs.appendingPathComponent("v3-probe.txt"), atomically: true, encoding: .utf8)
        }
        return text
    }
}
