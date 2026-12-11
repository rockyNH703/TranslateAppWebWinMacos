import Capacitor
import OSLog
import UIKit
import VerbaShellPolicy
import WebKit

private let log = Logger(subsystem: "com.verba.translator", category: "shell")

/// Verba for iOS (docs/IOS.md): Capacitor's web view on the hosted Verba web app (capacitor.config.json server.url,
/// written by scripts/ios-build.mjs), locked to that origin by ShellNavigation, with one native plugin (VerbaShell;
/// NoWebViewPlugin replaces Capacitor's live-update plugin). The session is the web's HttpOnly cookie in the web view's
/// own data store (app sandbox).
final class VerbaViewController: CAPBridgeViewController {
    /// The web view holds its delegates weakly.
    private var navigation: ShellNavigation?

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let bridge, let webView = self.webView else {
            log.fault("Capacitor loaded without a bridge or web view")
            return
        }
        // Inspectable in Safari's Web Inspector only in debug builds (Capacitor's default too; stated here so a release can't drift).
        #if DEBUG
        webView.isInspectable = true
        #else
        webView.isInspectable = false
        #endif
        bridge.registerPluginInstance(NoWebViewPlugin())
        // Capacitor 9.1.1 (CAPBridgeViewController.loadView) sets its WebViewDelegationHandler as the web view's delegates
        // in prepareWebView, before this method runs, and serverURL is the config's server.url. Should either ever
        // change, the app keeps Capacitor's own navigation rules and has no VerbaShell (the web then shows its "update
        // the app" notice and no Google sign-in) rather than crashing.
        let origin = bridge.config.serverURL.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let capacitor = webView.navigationDelegate as? WebViewDelegationHandler, let policy = ShellPolicy(frontend: origin) else {
            log.fault("Verba's navigation guard is not installed: unexpected Capacitor delegate or server.url")
            return
        }
        let navigation = ShellNavigation(policy: policy, capacitor: capacitor)
        self.navigation = navigation
        webView.navigationDelegate = navigation
        webView.uiDelegate = navigation
        bridge.registerPluginInstance(VerbaShellPlugin(policy: policy))
    }
}

/// Takes the place of Capacitor's `WebView` plugin (same name, registered after it): its live-update methods
/// (setServerBasePath, persistServerBasePath, …) would let page script re-point the shell, and Verba has no bundled UI
/// to update. Every call is refused as UNIMPLEMENTED.
@objc(NoWebViewPlugin)
final class NoWebViewPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "NoWebViewPlugin"
    let jsName = "WebView"
    let pluginMethods: [CAPPluginMethod] = ["setServerAssetPath", "setServerBasePath", "getServerBasePath", "persistServerBasePath"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }

    @objc func setServerAssetPath(_ call: CAPPluginCall) { call.unimplemented() }
    @objc func setServerBasePath(_ call: CAPPluginCall) { call.unimplemented() }
    @objc func getServerBasePath(_ call: CAPPluginCall) { call.unimplemented() }
    @objc func persistServerBasePath(_ call: CAPPluginCall) { call.unimplemented() }
}

/// Capacitor's web view delegate with Verba's rules in front (docs/IOS.md), like the Android ShellWebViewClient: the
/// hosted app stays in the web view, other http(s) addresses open in Safari, everything else goes nowhere; frames may
/// only show the app; a page of the app that fails to load (no network, DNS, TLS, HTTP 5xx from the edge or tunnel)
/// shows the bundled "Can't reach Verba" page, which returns to it once the service answers; only the app's own page
/// may use the microphone. Every delegate method not written here is Capacitor's (alerts, bridge reset, …).
final class ShellNavigation: NSObject, WKNavigationDelegate, WKUIDelegate {
    private let policy: ShellPolicy
    private let capacitor: WebViewDelegationHandler
    /// Failed loads of the app in a row (the error page waits longer each time); 0 after a page of the app loads.
    private var failures = 0
    /// The error page load the shell itself started: the only capacitor:// address allowed, once.
    private var errorPage: String?

    init(policy: ShellPolicy, capacitor: WebViewDelegationHandler) {
        self.policy = policy
        self.capacitor = capacitor
    }

    override func responds(to selector: Selector!) -> Bool {
        super.responds(to: selector) || capacitor.responds(to: selector)
    }

    override func forwardingTarget(for selector: Selector!) -> Any? {
        capacitor.responds(to: selector) ? capacitor : nil
    }

    // MARK: Where an address may go

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        let mainFrame = action.targetFrame?.isMainFrame
        if mainFrame == true, let expected = errorPage, url.absoluteString == expected {
            errorPage = nil
            return decisionHandler(.allow)
        }
        // Reloading the page already shown (e.g. the error page after the web content process ended) is not a new address.
        if mainFrame == true, action.navigationType == .reload, url.absoluteString == webView.url?.absoluteString {
            return decisionHandler(.allow)
        }
        switch mainFrame {
        case false?:
            // A frame never opens Safari (only the page itself does); it may only show the app.
            decisionHandler(policy.classify(url) == .app ? .allow : .cancel)
        case true?:
            if policy.classify(url) == .app { return decisionHandler(.allow) }
            open(action.request, in: webView)
            decisionHandler(.cancel)
        case nil:
            // target=_blank / window.open: the app opens in this web view, never a second one.
            open(action.request, in: webView)
            decisionHandler(.cancel)
        }
    }

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        open(action.request, in: webView)
        return nil
    }

    private func open(_ request: URLRequest, in webView: WKWebView) {
        guard let url = request.url else { return }
        switch policy.classify(url) {
        case .app:
            webView.load(request)
        case .browser:
            UIApplication.shared.open(url)
        case .block:
            CAPLog.print("Verba: blocked navigation to a non-web address")
        }
    }

    // MARK: The error page

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.isForMainFrame, let http = response.response as? HTTPURLResponse, http.statusCode >= 500, let url = http.url, policy.isApp(url) {
            decisionHandler(.cancel)
            showErrorPage(in: webView, failed: url)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        capacitor.webView(webView, didFailProvisionalNavigation: navigation, withError: error) // no errorPath: it only logs
        failed(webView, error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        capacitor.webView(webView, didFail: navigation, withError: error)
        failed(webView, error)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        capacitor.webView(webView, didFinish: navigation)
        if let url = webView.url, policy.isApp(url) { failures = 0 }
    }

    private func failed(_ webView: WKWebView, _ error: Error) {
        let error = error as NSError
        // A load replaced by another one, or stopped by this guard or the 5xx check above, is not a failure.
        if error.domain == NSURLErrorDomain && error.code == NSURLErrorCancelled { return }
        if error.domain == "WebKitErrorDomain" && error.code == 102 { return } // WebKitErrorFrameLoadInterruptedByPolicyChange
        guard let url = error.userInfo[NSURLErrorFailingURLErrorKey] as? URL else { return }
        showErrorPage(in: webView, failed: url)
    }

    /// Only for loads of the app itself: a link the guard sent to Safari, or the error page, never counts.
    private func showErrorPage(in webView: WKWebView, failed url: URL) {
        guard policy.isApp(url) else { return }
        failures += 1
        let page = policy.errorPage(failed: url, attempt: failures)
        errorPage = page.absoluteString
        webView.load(URLRequest(url: page))
    }

    // MARK: Microphone

    func webView(
        _ webView: WKWebView,
        requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        type: WKMediaCaptureType,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        let allowed = type == .microphone && frame.isMainFrame && policy.allowsMicrophone(scheme: origin.protocol, host: origin.host, port: origin.port)
        decisionHandler(allowed ? .grant : .deny)
    }
}
