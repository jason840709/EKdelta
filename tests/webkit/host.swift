// 用 Safari 的核心（WKWebView）開一個網頁、執行一段程式，把回傳的文字寫到檔案。只給測試用。
//   host 網頁.html 程式.js 參數.txt 輸出.txt 頁面縮放
import AppKit
import WebKit

let args = CommandLine.arguments
final class Host: NSObject, WKNavigationDelegate, WKUIDelegate {
  let view: WKWebView, window: NSWindow
  var loaded: CheckedContinuation<Void, Never>?
  override init() {
    let setup = WKWebViewConfiguration(), frame = NSRect(x: 0, y: 0, width: 1440, height: 900)
    setup.websiteDataStore = .nonPersistent()
    setup.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")
    view = WKWebView(frame: frame, configuration: setup)
    window = NSWindow(contentRect: frame, styleMask: [.borderless], backing: .buffered, defer: false)
    super.init()
    view.navigationDelegate = self; view.uiDelegate = self; view.pageZoom = CGFloat(Double(args[5]) ?? 1)
    window.contentView = view; window.setFrameOrigin(NSPoint(x: -4000, y: -4000)); window.orderFrontRegardless()
    let hidden = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")   // 視窗在畫面外也要照常更新
    if view.responds(to: hidden) { typealias F = @convention(c) (AnyObject, Selector, Bool) -> Void; unsafeBitCast(view.method(for: hidden), to: F.self)(view, hidden, false) }
  }
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) { loaded?.resume(); loaded = nil }
  func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping () -> Void) { done() }
  func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping (Bool) -> Void) { done(true) }
}
let app = NSApplication.shared; app.setActivationPolicy(.prohibited)
Task { @MainActor in
  let host = Host(), page = URL(fileURLWithPath: args[1])
  await withCheckedContinuation { host.loaded = $0; host.view.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent()) }
  let script = try! String(contentsOfFile: args[2], encoding: .utf8), text = try! String(contentsOfFile: args[3], encoding: .utf8)
  do { let got = try await host.view.callAsyncJavaScript(script, arguments: ["text": text], contentWorld: .page) as? String ?? "null"; try got.write(toFile: args[4], atomically: true, encoding: .utf8); exit(0) }
  catch { print("執行失敗：", (error as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? error); exit(1) }
}
app.run()
