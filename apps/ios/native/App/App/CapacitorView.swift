import SwiftUI

struct CapacitorView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> KeyboardAvoidingController {
        KeyboardAvoidingController(content: BridgeViewController())
    }

    func updateUIViewController(_ controller: KeyboardAvoidingController, context: Context) {}
}
