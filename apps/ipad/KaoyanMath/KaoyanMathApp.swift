import SwiftUI

@main
struct KaoyanMathApp: App {
    var body: some Scene {
        WindowGroup {
            RootView()
        }
    }
}

/// The renderer fills the screen; the P0 probes run in the background and
/// open from the 诊断 button.
struct RootView: View {
    @State private var showProbe = false

    /// Dev bridge on the Mac (simulator shares localhost). Override with the
    /// launch argument `-bridgeUrl <ws url>`.
    private var bridgeUrl: String {
        UserDefaults.standard.string(forKey: "bridgeUrl") ?? "ws://127.0.0.1:18766"
    }

    var body: some View {
        RendererWebView(bridgeUrl: bridgeUrl)
            .ignoresSafeArea()
            .overlay(alignment: .bottomTrailing) {
                Button("诊断") { showProbe = true }
                    .buttonStyle(.borderedProminent)
                    .padding()
            }
            .sheet(isPresented: $showProbe) { ProbeView() }
    }
}

/// P0 diagnostics screen: V3 (embedded Rust host-core) and V2 (embedded Node).
struct ProbeView: View {
    @State private var v3 = "正在启动 host-core…"
    @State private var v2 = "等待启动 Node…"

    /// Mock OpenAI-compatible endpoint on the Mac (simulator shares localhost).
    /// Override with launch argument `-v2BaseUrl <url>`.
    private var v2BaseUrl: String {
        UserDefaults.standard.string(forKey: "v2BaseUrl") ?? "http://127.0.0.1:18765"
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                section("V3 · Rust host-core", v3)
                section("V2 · 内嵌 Node + pi agent", v2)
            }
            .padding()
        }
        .task {
            v3 = await Task.detached { HostCoreProbe.run() }.value
        }
        .task {
            await runV2()
        }
    }

    private func section(_ title: String, _ body: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.headline)
            Text(body)
                .font(.system(.footnote, design: .monospaced))
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func runV2() async {
        guard let project = Bundle.main.url(forResource: "nodejs-project", withExtension: nil) else {
            v2 = "FAIL: nodejs-project 不在应用包里"
            return
        }
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let report = docs.appendingPathComponent("v2-probe.json")
        try? FileManager.default.removeItem(at: report)
        let launchedAt = Date()
        NodeRunner.start(
            script: project.appendingPathComponent("entry.mjs").path,
            arguments: [report.path, v2BaseUrl]
        )
        for _ in 0..<240 {
            try? await Task.sleep(nanoseconds: 250_000_000)
            guard let text = try? String(contentsOf: report, encoding: .utf8) else { continue }
            let elapsed = Int(Date().timeIntervalSince(launchedAt) * 1000)
            v2 = "从启动 Node 到现在: \(elapsed) ms\n" + text
            if text.contains("\"stage\": \"done\"") || text.contains("\"stage\": \"failed\"") || text.contains("\"stage\": \"crashed\"") {
                return
            }
        }
        v2 += "\nTIMEOUT"
    }
}
