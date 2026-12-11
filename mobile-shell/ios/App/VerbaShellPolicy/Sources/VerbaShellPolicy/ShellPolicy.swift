import Foundation

/// The iOS shell's rules, in plain Foundation so they are unit-tested off the device (`swift test`, ShellPolicyTests):
/// which addresses stay in the app, the browser sign-in address and its return, the bundled error page and who may use
/// the microphone. Mirrors the Android shell (mobile-shell/android ShellPolicy.java) and the auth service's hand-off
/// rules (gateway auth/src/desktopHandoff.ts, target "ios").
public struct ShellPolicy: Sendable {
    public enum Navigation: Equatable, Sendable {
        /// The hosted Verba web app: stays in the web view.
        case app
        /// Another http(s) address: Safari.
        case browser
        /// Anything else (other schemes, the shell's own pages, unreadable addresses): goes nowhere.
        case block
    }

    /// Where the auth service sends the code for target "ios"; ASWebAuthenticationSession's https callback matches it.
    public static let callbackPath = "/app/ios-callback"
    /// Capacitor serves the bundled error page (www/, copied by scripts/ios-build.mjs) from this origin, never the network.
    public static let localOrigin = "capacitor://localhost"
    static let maxAttempt = 4

    /// The hosted web app's origin, e.g. https://verba.example.com.
    public let frontend: String
    public let host: String

    /// Nil unless `frontend` is an https origin with a lowercase host and no port, path or trailing slash.
    public init?(frontend: String) {
        let prefix = "https://"
        guard frontend.hasPrefix(prefix) else { return nil }
        let host = String(frontend.dropFirst(prefix.count))
        guard !host.isEmpty, host.utf8.allSatisfy(Self.isHostByte) else { return nil }
        self.frontend = frontend
        self.host = host
    }

    public func classify(_ url: URL) -> Navigation {
        guard let scheme = url.scheme?.lowercased() else { return .block }
        if scheme == "blob" {
            // The app's own blob: URLs (downloads it made); never another origin's.
            let inner = URL(string: String(url.absoluteString.dropFirst("blob:".count)))
            return inner.map(isApp) == true ? .app : .block
        }
        guard scheme == "https" || scheme == "http" else { return .block }
        if isApp(url) { return .app }
        guard let host = url.host?.lowercased(), !host.isEmpty, host != "localhost" else { return .block }
        return .browser
    }

    /// True for an address of the hosted app: https, this host exactly, default port, no user info.
    public func isApp(_ url: URL) -> Bool {
        url.scheme?.lowercased() == "https" && url.host?.lowercased() == host && (url.port == nil || url.port == 443) && url.user == nil
            && url.password == nil
    }

    /// The bundled error page for a failed load of `failed` (an app address), after `attempt` failures in a row.
    public func errorPage(failed: URL?, attempt: Int) -> URL {
        let retry = failed.flatMap { isApp($0) ? $0.absoluteString : nil } ?? frontend + "/"
        let shown = max(1, min(attempt, Self.maxAttempt))
        // Every reserved character is escaped, so the page's own address can't be split by `&` or `#` in `retry`.
        let encoded = retry.addingPercentEncoding(withAllowedCharacters: Self.unreserved) ?? ""
        return URL(string: "\(Self.localOrigin)/index.html?retry=\(encoded)&attempt=\(shown)")!
    }

    /// The page the browser opens for a sign-in (the hosted /desktop-sign-in, which sends the code to the callback), or
    /// nil when the request breaks the auth service's rules. The verifier is not part of it: it stays in the web view.
    public func signInURL(challenge: String?, state: String?, provider: String?) -> URL? {
        guard let challenge, Self.isToken(challenge, 43...43), let state, Self.isToken(state, 16...128) else { return nil }
        guard provider == nil || provider == "google" else { return nil }
        let url = "\(frontend)/desktop-sign-in?target=ios&challenge=\(challenge)&state=\(state)"
        return URL(string: provider == nil ? url : url + "&provider=google")
    }

    /// True when `url` is the sign-in return (any query): https, this host, exactly the callback path, no fragment.
    public func isCallback(_ url: URL) -> Bool {
        guard isApp(url), let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return false }
        return parts.percentEncodedPath == Self.callbackPath && parts.percentEncodedFragment == nil
    }

    /// The one-time code of a sign-in return for the attempt with `state`; nil for anything else.
    public func callbackCode(_ url: URL, state: String) -> String? {
        guard Self.isToken(state, 16...128), isCallback(url),
              let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedQuery else { return nil }
        var foundCode: String?
        var foundState: String?
        for pair in query.split(separator: "&", omittingEmptySubsequences: false) {
            let parts = pair.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
            let value = parts.count > 1 ? String(parts[1]) : ""
            switch parts[0] {
            case "code" where foundCode == nil: foundCode = value
            case "state" where foundState == nil: foundState = value
            default: return nil // repeated or unknown parameters: not the auth service's address
            }
        }
        guard let code = foundCode, Self.isToken(code, 43...43), foundState == state else { return nil }
        return code
    }

    /// Only the hosted app's own page may use the microphone (WKSecurityOrigin: protocol, host, port 0 = default).
    public func allowsMicrophone(scheme: String, host: String, port: Int) -> Bool {
        scheme == "https" && host == self.host && (port == 0 || port == 443)
    }

    private static let unreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")

    /// base64url characters only (A-Z a-z 0-9 - _), `length` of them.
    static func isToken(_ value: String, _ length: ClosedRange<Int>) -> Bool {
        length.contains(value.utf8.count)
            && value.utf8.allSatisfy { isLower($0) || isDigit($0) || (0x41...0x5A).contains($0) || $0 == 0x2D || $0 == 0x5F }
    }

    private static func isHostByte(_ byte: UInt8) -> Bool { isLower(byte) || isDigit(byte) || byte == 0x2E || byte == 0x2D }
    private static func isLower(_ byte: UInt8) -> Bool { (0x61...0x7A).contains(byte) }
    private static func isDigit(_ byte: UInt8) -> Bool { (0x30...0x39).contains(byte) }
}
