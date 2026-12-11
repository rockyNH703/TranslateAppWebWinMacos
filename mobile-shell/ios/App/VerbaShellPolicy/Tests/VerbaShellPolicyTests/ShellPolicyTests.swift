import Foundation
import VerbaShellPolicy
import XCTest

/// The same cases as the Android shell's ShellPolicyTest.java, for target "ios". Run: `swift test` in this folder.
final class ShellPolicyTests: XCTestCase {
    private let host = "verba.example.com"
    private let frontend = "https://verba.example.com"
    private let challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    private let state = "state_0123456789-abc"
    private let code = "C0de_0123456789-abcdefghijklmnopqrstuvwxyzA"

    private func policy() throws -> ShellPolicy { try XCTUnwrap(ShellPolicy(frontend: frontend)) }
    private func url(_ string: String) throws -> URL { try XCTUnwrap(URL(string: string), string) }

    func testAcceptsOnlyAnHttpsOriginAsTheFrontend() throws {
        XCTAssertEqual(try policy().host, host)
        for bad in ["", "http://verba.example.com", "https://verba.example.com/", "https://verba.example.com:8443", "https://a@b.com", "https://VERBA.example.com"] {
            XCTAssertNil(ShellPolicy(frontend: bad), bad)
        }
    }

    func testKeepsOnlyTheHostedAppInTheWebView() throws {
        let policy = try policy()
        for app in [frontend + "/", frontend + "/settings?x=1#top", "https://VERBA.example.com:443/history", "blob:\(frontend)/0b6f2d1c-1d6e-4a7a-9b0a-3e1f2c3d4e5f"] {
            XCTAssertEqual(policy.classify(try url(app)), .app, app)
        }
    }

    func testSendsOtherWebAddressesToSafari() throws {
        let policy = try policy()
        for other in [
            "https://accounts.google.com/o/oauth2/auth",
            "http://verba.example.com/",
            "https://verba.example.com:8443/",
            "https://evil.example/?next=\(frontend)",
            "https://verba.example.com.evil.example/",
            "https://user@verba.example.com/",
        ] {
            XCTAssertEqual(policy.classify(try url(other)), .browser, other)
        }
    }

    func testSendsOtherSchemesAndTheShellsOwnPagesNowhere() throws {
        let policy = try policy()
        for blocked in [
            "javascript:alert(1)",
            "file:///private/var/mobile/Containers/Data/Application/x/Library/Cookies",
            "capacitor://localhost/index.html?retry=x",
            "capacitor://localhost/_capacitor_file_/etc/hosts",
            "mailto:someone@example.com",
            "tel:123",
            "sms:123",
            "itms-apps://apps.apple.com/app/id1",
            "data:text/html,hi",
            "about:blank",
            "blob:https://evil.example/123",
            "https://localhost/index.html",
            "http://localhost:8080/",
        ] {
            XCTAssertEqual(policy.classify(try url(blocked)), .block, blocked)
        }
    }

    func testErrorPageReturnsOnlyToAnAddressOfTheApp() throws {
        let policy = try policy()
        XCTAssertEqual(
            policy.errorPage(failed: try url(frontend + "/history?q=1&x=2#top"), attempt: 1).absoluteString,
            "capacitor://localhost/index.html?retry=https%3A%2F%2Fverba.example.com%2Fhistory%3Fq%3D1%26x%3D2%23top&attempt=1"
        )
        XCTAssertEqual(
            policy.errorPage(failed: try url("https://evil.example/"), attempt: 9).absoluteString,
            "capacitor://localhost/index.html?retry=https%3A%2F%2Fverba.example.com%2F&attempt=4"
        )
        XCTAssertTrue(policy.errorPage(failed: nil, attempt: 0).absoluteString.hasSuffix("&attempt=1"))
    }

    func testBuildsTheSignInAddressFromCheckedValuesOnly() throws {
        let policy = try policy()
        let base = "\(frontend)/desktop-sign-in?target=ios&challenge=\(challenge)&state=\(state)"
        XCTAssertEqual(policy.signInURL(challenge: challenge, state: state, provider: "google")?.absoluteString, base + "&provider=google")
        XCTAssertEqual(policy.signInURL(challenge: challenge, state: state, provider: nil)?.absoluteString, base)
        XCTAssertNil(policy.signInURL(challenge: challenge, state: state, provider: "apple"))
        XCTAssertNil(policy.signInURL(challenge: String(challenge.dropFirst()), state: state, provider: nil))
        XCTAssertNil(policy.signInURL(challenge: challenge, state: "short", provider: nil))
        XCTAssertNil(policy.signInURL(challenge: challenge, state: state + "&port=1", provider: nil))
        XCTAssertNil(policy.signInURL(challenge: nil, state: state, provider: nil))
        XCTAssertNil(policy.signInURL(challenge: challenge, state: nil, provider: nil))
    }

    func testReadsTheCodeOnlyFromThisAttemptsCallback() throws {
        let policy = try policy()
        let link = "\(frontend)/app/ios-callback?code=\(code)&state=\(state)"
        XCTAssertTrue(policy.isCallback(try url(link)))
        XCTAssertEqual(policy.callbackCode(try url(link), state: state), code)
        XCTAssertEqual(policy.callbackCode(try url("\(frontend)/app/ios-callback?state=\(state)&code=\(code)"), state: state), code)

        let refused: [(String, String, String)] = [
            ("another attempt", link, "another_state_000000"),
            ("no attempt", link, ""),
            ("another host", "https://evil.example/app/ios-callback?code=\(code)&state=\(state)", state),
            ("http", "http://\(host)/app/ios-callback?code=\(code)&state=\(state)", state),
            ("another path", "\(frontend)/app/ios-callback/x?code=\(code)&state=\(state)", state),
            ("the Android path", "\(frontend)/app/android-callback?code=\(code)&state=\(state)", state),
            ("bad code", "\(frontend)/app/ios-callback?code=x&state=\(state)", state),
            ("repeated code", link + "&code=\(code)", state),
            ("extra parameter", link + "&next=x", state),
            ("fragment", link + "#x", state),
        ]
        for (reason, address, expected) in refused {
            XCTAssertNil(policy.callbackCode(try url(address), state: expected), reason)
        }
        XCTAssertFalse(policy.isCallback(try url("\(frontend)/desktop-sign-in?code=\(code)")))
    }

    func testOnlyTheHostedAppMayUseTheMicrophone() throws {
        let policy = try policy()
        XCTAssertTrue(policy.allowsMicrophone(scheme: "https", host: host, port: 0))
        XCTAssertTrue(policy.allowsMicrophone(scheme: "https", host: host, port: 443))
        XCTAssertFalse(policy.allowsMicrophone(scheme: "http", host: host, port: 0))
        XCTAssertFalse(policy.allowsMicrophone(scheme: "https", host: "evil.example", port: 0))
        XCTAssertFalse(policy.allowsMicrophone(scheme: "https", host: host, port: 8443))
        XCTAssertFalse(policy.allowsMicrophone(scheme: "capacitor", host: "localhost", port: 0))
    }
}
