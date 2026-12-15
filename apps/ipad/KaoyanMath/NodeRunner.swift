import Foundation
import NodeMobile

/// P0 / V2: run a script on the embedded Node.js (nodejs-mobile).
/// `node_start` blocks for the life of the Node event loop and may only be
/// called once per process, so it gets its own thread with a large stack.
enum NodeRunner {
    private static var started = false

    static func start(script: String, arguments: [String]) {
        guard !started else { return }
        started = true
        let all = ["node", script] + arguments
        let thread = Thread {
            // Node expects argv strings in one contiguous block.
            let total = all.reduce(0) { $0 + $1.utf8.count + 1 }
            let block = UnsafeMutablePointer<CChar>.allocate(capacity: total)
            var argv: [UnsafeMutablePointer<CChar>?] = []
            var offset = 0
            for arg in all {
                let target = block + offset
                arg.withCString { _ = strcpy(target, $0) }
                argv.append(target)
                offset += arg.utf8.count + 1
            }
            argv.append(nil)
            let code = argv.withUnsafeMutableBufferPointer { buffer in
                node_start(Int32(all.count), buffer.baseAddress)
            }
            NSLog("[NodeRunner] node exited with code \(code)")
        }
        thread.name = "nodejs-mobile"
        thread.stackSize = 4 * 1024 * 1024
        thread.start()
    }
}
