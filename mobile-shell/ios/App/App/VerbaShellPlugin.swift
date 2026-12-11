import AuthenticationServices
import Capacitor
import UIKit
import VerbaShellPolicy

/// The only native commands the hosted page can call (the navigation guard keeps the web view on the frontend origin):
/// `info` (shell version, like the desktop's shell_info) and `signIn` (Google in an ASWebAuthenticationSession that
/// shares Safari's cookies, returned through the https callback `<frontend>/app/ios-callback`). Web side:
/// src/platform/shell.ts and src/platform/androidAuth.ts (shared by both mobile shells).
@objc(VerbaShellPlugin)
final class VerbaShellPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "VerbaShellPlugin"
    let jsName = "VerbaShell"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "info", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise),
    ]

    private let policy: ShellPolicy
    // Main thread only (Capacitor calls plugin methods on its own queue; signIn hops to main).
    private var session: ASWebAuthenticationSession?
    private var pending: CAPPluginCall?
    private var pendingState: String?

    init(policy: ShellPolicy) {
        self.policy = policy
        super.init()
    }

    @objc func info(_ call: CAPPluginCall) {
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.0.0"
        call.resolve(["version": version, "platform": "ios"])
    }

    /// Opens `<frontend>/desktop-sign-in?target=ios&challenge&state[&provider]` and resolves with `{code, state}` once
    /// the page goes to this attempt's callback. The PKCE verifier stays in the page; this side only checks that the
    /// return is this attempt's.
    @objc func signIn(_ call: CAPPluginCall) {
        guard let state = call.getString("state"), let url = policy.signInURL(challenge: call.getString("challenge"), state: state, provider: call.getString("provider")) else {
            call.reject("This sign-in request isn't valid.", "BROWSER_SIGN_IN_FAILED")
            return
        }
        DispatchQueue.main.async { self.start(call, url: url, state: state) }
    }

    private func start(_ call: CAPPluginCall, url: URL, state: String) {
        end("cancelled") // one attempt at a time: a newer one replaces it
        let callback = ASWebAuthenticationSession.Callback.https(host: policy.host, path: ShellPolicy.callbackPath)
        let session = ASWebAuthenticationSession(url: url, callback: callback) { [weak self] returned, error in
            DispatchQueue.main.async { self?.finish(call, returned, error) }
        }
        session.presentationContextProvider = self
        session.prefersEphemeralWebBrowserSession = false // a Verba session already in Safari signs in without a password
        pending = call
        pendingState = state
        self.session = session
        if !session.start() { end("BROWSER_UNAVAILABLE") }
    }

    private func finish(_ call: CAPPluginCall, _ returned: URL?, _ error: Error?) {
        guard pending === call, let state = pendingState else { return } // an attempt replaced since
        if let returned, let code = policy.callbackCode(returned, state: state) {
            clear()
            call.resolve(["code": code, "state": state])
            return
        }
        let cancelled = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
        end(cancelled ? "cancelled" : "BROWSER_SIGN_IN_FAILED")
    }

    private func end(_ reason: String) {
        guard let call = pending else { return }
        let session = self.session
        clear()
        session?.cancel()
        call.reject(reason == "cancelled" ? "Sign-in in the browser was cancelled." : "Sign-in in the browser didn't finish.", reason)
    }

    private func clear() {
        pending = nil
        pendingState = nil
        session = nil
    }

}

extension VerbaShellPlugin: ASWebAuthenticationPresentationContextProviding {
    @MainActor
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }
}
