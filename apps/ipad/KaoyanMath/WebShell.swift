import SwiftUI
import UniformTypeIdentifiers
import WebKit

/// Serves the bundled renderer (`web/`) under `pi-app://app/…`. A custom
/// scheme gives the page a stable origin and lets ES modules load, which
/// plain file:// URLs do not reliably allow in WKWebView.
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "pi-app"
    private let root: URL

    init(root: URL) { self.root = root }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.web.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(root.standardizedFileURL.path),
              let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let mime = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
                                       headerFields: ["Content-Type": mime, "Content-Length": String(data.count)])!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

/// The PI-Desktop React renderer in a web view. `bridgeUrl` is where its
/// `window.piDesktop` WebSocket bridge connects.
///
/// The page lays itself out like a desktop window (fixed-height panes with
/// their own scrolling), so the web view's own scroll view must never move:
/// when the keyboard appears SwiftUI shrinks the view to the space above it
/// instead, and the page re-lays out to the new height.
struct RendererWebView: UIViewRepresentable {
    let bridgeUrl: String

    final class Coordinator: NSObject, UIScrollViewDelegate {
        func scrollViewDidScroll(_ scrollView: UIScrollView) {
            if scrollView.contentOffset != .zero { scrollView.contentOffset = .zero }
        }

        func viewForZooming(in scrollView: UIScrollView) -> UIView? { nil }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        let root = Bundle.main.url(forResource: "web", withExtension: nil)!
        config.setURLSchemeHandler(BundleSchemeHandler(root: root), forURLScheme: BundleSchemeHandler.scheme)
        let view = WKWebView(frame: .zero, configuration: config)
        view.isInspectable = true
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.scrollView.isScrollEnabled = false
        view.scrollView.bounces = false
        view.scrollView.delegate = context.coordinator
        view.isOpaque = false
        view.backgroundColor = .black
        var components = URLComponents(string: "\(BundleSchemeHandler.scheme)://app/index.web.html")!
        components.queryItems = [URLQueryItem(name: "bridge", value: bridgeUrl)]
        #if DEBUG
        // 调试工具（讲义页的“笔 / 手指”开关）只在 Debug 外壳里放行；
        // Release 外壳不带这个参数，页面上就不出现。
        components.queryItems?.append(URLQueryItem(name: "debugTools", value: "1"))
        #endif
        view.load(URLRequest(url: components.url!))
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}
}
