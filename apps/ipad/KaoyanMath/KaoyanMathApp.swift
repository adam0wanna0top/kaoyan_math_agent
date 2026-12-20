import SwiftUI

@main
struct KaoyanMathApp: App {
    var body: some Scene {
        WindowGroup {
            RootView()
        }
    }
}

/// Where the renderer's bridge connects: the host inside this app, or — for
/// debugging against a desktop PI-Desktop on the Mac — the launch argument
/// `-bridgeUrl ws://127.0.0.1:<port>`, which skips starting the embedded host.
enum Backend {
    case embedded(Result<MobileHost.Started, Error>)
    case external(String)

    static let current: Backend = {
        if let url = UserDefaults.standard.string(forKey: "bridgeUrl") {
            return .external(url)
        }
        return .embedded(Result { try MobileHost.start() })
    }()

    var bridgeURL: String? {
        switch self {
        case .external(let url): return url
        case .embedded(.success(let started)): return started.bridgeURL
        case .embedded(.failure): return nil
        }
    }
}

struct RootView: View {
    @State private var showDiagnostics = false

    var body: some View {
        Group {
            if let url = Backend.current.bridgeURL {
                RendererWebView(bridgeUrl: url)
                    .ignoresSafeArea(.container, edges: .bottom)
                    .background(Color.black.ignoresSafeArea())
            } else {
                DiagnosticsView()
            }
        }
        #if DEBUG
        // 放右上角：右下角是「上岸」讲义页的输入框和发送按钮，会被挡住。
        .overlay(alignment: .topTrailing) {
            Button {
                showDiagnostics = true
            } label: {
                Image(systemName: "stethoscope")
            }
            .buttonStyle(.bordered)
            .opacity(0.6)
            .padding(.trailing, 8)
            .padding(.top, 92)
        }
        .sheet(isPresented: $showDiagnostics) { DiagnosticsView() }
        #endif
    }
}

/// What started, on which ports, and the tail of the embedded host's log.
struct DiagnosticsView: View {
    @State private var logTail = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("内嵌后端").font(.headline)
                Text(summary)
                    .font(.system(.footnote, design: .monospaced))
                    .textSelection(.enabled)
                Text("日志（最后 80 行）").font(.headline)
                Text(logTail.isEmpty ? "（暂无）" : logTail)
                    .font(.system(.caption2, design: .monospaced))
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding()
        }
        .task {
            while !Task.isCancelled {
                logTail = Self.readLogTail()
                try? await Task.sleep(nanoseconds: 1_000_000_000)
            }
        }
    }

    private var summary: String {
        switch Backend.current {
        case .external(let url):
            return "连接外部后端：\(url)"
        case .embedded(.failure(let error)):
            return "启动失败：\(error)"
        case .embedded(.success(let started)):
            return """
            host-core 端口：\(started.hostCorePort)
            界面桥端口：\(started.bridgePort)
            数据目录：\(started.dataDir.path)
            """
        }
    }

    private static func readLogTail() -> String {
        guard case .embedded(.success(let started)) = Backend.current,
              let text = try? String(contentsOf: started.logFile, encoding: .utf8) else { return "" }
        return text.split(separator: "\n", omittingEmptySubsequences: false).suffix(80).joined(separator: "\n")
    }
}
