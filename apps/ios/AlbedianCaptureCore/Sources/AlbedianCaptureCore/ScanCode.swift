import Foundation

/// scan-code-m (UIUX-phone-code-READY Q4 to Q6): Connect's "Scan code", and what a QR code read there puts in the
/// field. The laptop's terminal and home draw exactly the address the field start prints (Q1), which Connect takes
/// whole as typed, so a code's text is used only when it makes a pairing address; any other code is passed over.
public enum ScanCode {
    /// The pill on Connect (Q4, Q6): Apple's control name "Scan Code" in sentence case.
    public static let pill = "Scan code"

    /// The code's text, trimmed, when it makes a pairing address (`PairingKeeper.address(typed:)`, a local network host
    /// only); nil for a code with no text or any other text, which does nothing.
    public static func fieldText(for payload: String?) -> String? {
        guard let text = payload?.trimmingCharacters(in: .whitespacesAndNewlines),
              PairingKeeper.address(typed: text) != nil else { return nil }
        return text
    }

    /// Of the codes read at once, the first whose text makes a pairing address.
    public static func firstFieldText(in payloads: [String?]) -> String? {
        payloads.lazy.compactMap(fieldText(for:)).first
    }
}
