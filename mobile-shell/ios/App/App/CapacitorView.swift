import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        VerbaViewController() // the navigation guard and the VerbaShell plugin
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
