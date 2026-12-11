// swift-tools-version: 5.9
import PackageDescription

// Verba for iOS's navigation and sign-in rules in plain Foundation, so `swift test` checks them on any Mac without a
// simulator (docs/IOS.md). The app target (App.xcodeproj) links the library.
let package = Package(
    name: "VerbaShellPolicy",
    platforms: [.iOS(.v17), .macOS(.v13)],
    products: [.library(name: "VerbaShellPolicy", targets: ["VerbaShellPolicy"])],
    targets: [
        .target(name: "VerbaShellPolicy"),
        .testTarget(name: "VerbaShellPolicyTests", dependencies: ["VerbaShellPolicy"]),
    ]
)
