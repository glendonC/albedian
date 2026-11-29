import AlbedianCaptureCore
import SwiftUI
import VisionKit

/// scan-code-m (UIUX-phone-code-READY Q4): "Scan code" stands on Connect only where Apple's scanner can run now: a
/// device that supports it, with the camera allowed and not restricted. Elsewhere Connect is as before.
@MainActor
enum CodeScannerGate {
    static var shows: Bool {
        #if DEBUG
        // `-AlbedianScanCodeStandIn`: the pill for a simulator capture, which has no scanner; a stand-in, never a reading
        if ProcessInfo.processInfo.arguments.contains("-AlbedianScanCodeStandIn") { return true }
        #endif
        return DataScannerViewController.isSupported && DataScannerViewController.isAvailable
    }
}

/// scan-code-m (UIUX-phone-code-READY Q5): Apple's scanner full screen with the app's Back at Connect's place over it and
/// no words of ours; the system's own highlights and guidance. Back returns to Connect as it was.
struct CodeScannerScreen: View {
    let model: CompanionModel

    var body: some View {
        ZStack {
            CodeScanner(found: model.scanned).ignoresSafeArea()
            IconButton(icon: .back, label: "Back", action: model.closeScanner)
                .atTop(Arrive.topControls, alignment: .leading).padding(.leading, CGFloat(Arrive.edge))
        }
        .ignoresSafeArea(.container)
    }
}

/// VisionKit's DataScannerViewController for QR codes only, one at a time, pinch to zoom as the system gives it; each
/// code it finds or reads again is handed on as its text, and the model takes the first that makes a pairing address.
struct CodeScanner: UIViewControllerRepresentable {
    let found: ([String?]) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(found: found) }

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])], recognizesMultipleItems: false,
                                                isPinchToZoomEnabled: true, isGuidanceEnabled: true, isHighlightingEnabled: true)
        scanner.delegate = context.coordinator
        return scanner
    }

    func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {
        context.coordinator.found = found
        if !scanner.isScanning { try? scanner.startScanning() }
    }

    static func dismantleUIViewController(_ scanner: DataScannerViewController, coordinator: Coordinator) { scanner.stopScanning() }

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        var found: ([String?]) -> Void
        init(found: @escaping ([String?]) -> Void) { self.found = found }

        func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) { read(addedItems) }

        func dataScanner(_ dataScanner: DataScannerViewController, didUpdate updatedItems: [RecognizedItem], allItems: [RecognizedItem]) { read(updatedItems) }

        private func read(_ items: [RecognizedItem]) {
            found(items.map { item in if case .barcode(let code) = item { code.payloadStringValue } else { nil } })
        }
    }
}
