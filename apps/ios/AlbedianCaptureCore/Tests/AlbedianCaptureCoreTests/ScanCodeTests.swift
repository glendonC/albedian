import Foundation
import XCTest
@testable import AlbedianCaptureCore

/// scan-code-m (UIUX-phone-code-READY Q4 to Q6, DECIDED-BY-LEAD 27 Nov 19:25): on Connect, "Scan code" in Aim's
/// "Connect laptop" pill's form at the top right opposite Back, only where Apple's scanner can run; its press opens
/// Apple's DataScannerViewController full screen with the app's Back over it; the first QR code whose text makes a
/// pairing address closes it, goes whole into the field and connects as Connect's press does; any other code does nothing.
final class ScanCodeTests: XCTestCase {
    private let app = repositoryRoot.appendingPathComponent("apps/ios/AlbedianCapture")

    private func split(_ file: String) throws -> (code: String, literals: String) {
        let text = try String(contentsOf: app.appendingPathComponent(file), encoding: .utf8)
        return try SourceReader.split(text, .swift)
    }

    /// The code from one declaration to the next given one, without white space.
    private func body(_ file: String, from start: String, to end: String) throws -> String {
        let code = try split(file).code
        let from = try XCTUnwrap(code.range(of: start), start)
        let to = try XCTUnwrap(code.range(of: end, range: from.upperBound..<code.endIndex), end)
        return String(code[from.lowerBound..<to.lowerBound]).filter { !$0.isWhitespace }
    }

    /// The code from one declaration to the file's end, without white space.
    private func tail(_ file: String, from start: String) throws -> String {
        let code = try split(file).code
        let from = try XCTUnwrap(code.range(of: start), start)
        return String(code[from.lowerBound...]).filter { !$0.isWhitespace }
    }

    // MARK: The code's text

    func testTheWordIsApplesControlNameInSentenceCase() {
        XCTAssertEqual(ScanCode.pill, "Scan code")
    }

    func testTheTerminalsAddressGoesIntoTheFieldWhole() {
        XCTAssertEqual(ScanCode.fieldText(for: "http://172.20.10.3:5173"), "http://172.20.10.3:5173")
        XCTAssertEqual(ScanCode.fieldText(for: "http://192.168.1.20:5173"), "http://192.168.1.20:5173")
        XCTAssertEqual(ScanCode.fieldText(for: "HTTP://10.0.0.7:5173"), "HTTP://10.0.0.7:5173", "as read, the scheme in any case")
        XCTAssertEqual(ScanCode.fieldText(for: "  http://192.168.1.20:5173\n"), "http://192.168.1.20:5173", "trimmed")
        XCTAssertEqual(ScanCode.fieldText(for: "192.168.1.20:5173"), "192.168.1.20:5173", "a typed address's form is one too")
        XCTAssertEqual(ScanCode.fieldText(for: "http://[fe80::1%25en0]:5173"), "http://[fe80::1%25en0]:5173")
    }

    func testACodeThatMakesNoPairingAddressPutsNothingInTheField() {
        for payload in ["https://192.168.1.20:5173", "https://example.com", "http://8.8.8.8:5173", "http://example.com:5173",
                        "WIFI:S:Home;T:WPA;P:words;;", "", "   ", "http://", "http://192.168.1.20:0"] {
            XCTAssertNil(ScanCode.fieldText(for: payload), payload)
        }
        XCTAssertNil(ScanCode.fieldText(for: nil), "a code with no text")
    }

    func testTheFieldTextIsAlwaysAPairingAddressAndMakesTheSameOneAsThePayload() {
        for payload in ["http://172.20.10.3:5173", " 10.0.0.7:5173 ", "http://192.168.1.20:8187", "http://[fe80::1%25en0]:5173"] {
            let text = try? XCTUnwrap(ScanCode.fieldText(for: payload))
            XCTAssertEqual(text.flatMap(PairingKeeper.address(typed:)), PairingKeeper.address(typed: payload), payload)
        }
    }

    func testTheFirstCodeThatMakesAnAddressIsTakenAndTheRestPassOver() {
        XCTAssertEqual(ScanCode.firstFieldText(in: ["https://example.com", nil, "http://192.168.1.20:5173", "http://10.0.0.7:5173"]),
                       "http://192.168.1.20:5173")
        XCTAssertNil(ScanCode.firstFieldText(in: ["https://example.com", nil, "WIFI:S:Home;;"]))
        XCTAssertNil(ScanCode.firstFieldText(in: []))
    }

    // MARK: The screens

    func testScanCodeStandsOnConnectInAimsPillsFormOppositeBackOnlyWhereTheScannerRuns() throws {
        let connect = try body("Screens/CompanionScreens.swift", from: "struct ConnectScreen: View", to: "struct ResultScreen: View")
        XCTAssertTrue(connect.contains("privatevarscanPill:someView{OutlinePill(title:ScanCode.pill,height:36,fontSize:15,action:model.scanCode)"
            + ".dynamicTypeSize(...DynamicTypeSize.accessibility1).accessibilityShowsLargeContentViewer()}"),
                      "Aim's Connect laptop pill: 36 pt, Geist 15, held at the first accessibility size with the large content viewer")
        XCTAssertTrue(connect.contains("if!dynamicTypeSize.isAccessibilitySize{IconButton(icon:.back,label:,action:model.back)"
            + ".atTop(Arrive.topControls,alignment:.leading).padding(.leading,CGFloat(Arrive.edge))"
            + "ifCodeScannerGate.shows{scanPill.frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.topTrailing)"
            + ".padding(.top,CGFloat(Arrive.topControls)).padding(.trailing,CGFloat(Arrive.edge))}}"),
                      "at default sizes top right opposite Back, at Aim's pill's place")
        XCTAssertTrue(connect.contains(".safeAreaBar(edge:.top){TopBar{IconButton(icon:.back,label:,action:model.back)}"
            + ".overlay(alignment:.topTrailing){ifCodeScannerGate.shows{scanPill.fixedSize(horizontal:false,vertical:true)"
            + ".frame(height:CGFloat(ControlStyle.iconButtonSide))"
            + ".padding(.top,CGFloat(Arrive.topControls)).padding(.trailing,CGFloat(Arrive.edge))}}}"),
                      "at accessibility sizes in Connect's top bar opposite Back, at its own height (not squeezed by the bar's 44 pt), centred on Back's centre line")
        XCTAssertEqual(connect.components(separatedBy: "OutlinePill(").count - 1, 1, "one pill")
        XCTAssertEqual(connect.components(separatedBy: "ifCodeScannerGate.shows{scanPill").count - 1, 2, "both only while the gate says so")
        XCTAssertTrue(connect.contains(".fullScreenCover(isPresented:$model.scanning){CodeScannerScreen(model:model)}"),
                      "its press opens the scanner full screen")
    }

    func testThePillStandsOnlyWhereApplesScannerIsSupportedAndAvailable() throws {
        let gate = try body("Screens/CodeScanner.swift", from: "enum CodeScannerGate", to: "struct CodeScannerScreen")
        XCTAssertTrue(gate.contains("returnDataScannerViewController.isSupported&&DataScannerViewController.isAvailable"))
        XCTAssertTrue(gate.contains("#ifDEBUGifProcessInfo.processInfo.arguments.contains(){returntrue}#endif"),
                      "a debug build's stand-in shows the pill for a simulator capture, which has no scanner")
    }

    func testThePressOpensApplesScannerForOneQRCodeWithTheSystemsHighlightsGuidanceAndZoom() throws {
        let scanner = try tail("Screens/CodeScanner.swift", from: "struct CodeScanner: UIViewControllerRepresentable")
        XCTAssertTrue(scanner.contains("DataScannerViewController(recognizedDataTypes:[.barcode(symbologies:[.qr])],recognizesMultipleItems:false,"
            + "isPinchToZoomEnabled:true,isGuidanceEnabled:true,isHighlightingEnabled:true)"))
        XCTAssertTrue(scanner.contains("scanner.delegate=context.coordinator"))
        XCTAssertTrue(scanner.contains("if!scanner.isScanning{try?scanner.startScanning()}"))
        XCTAssertTrue(scanner.contains("staticfuncdismantleUIViewController(_scanner:DataScannerViewController,coordinator:Coordinator){scanner.stopScanning()}"))
        XCTAssertTrue(scanner.contains("funcdataScanner(_dataScanner:DataScannerViewController,didAddaddedItems:[RecognizedItem],allItems:[RecognizedItem]){read(addedItems)}"))
        XCTAssertTrue(scanner.contains("funcdataScanner(_dataScanner:DataScannerViewController,didUpdateupdatedItems:[RecognizedItem],allItems:[RecognizedItem]){read(updatedItems)}"))
        XCTAssertTrue(scanner.contains("found(items.map{iteminifcase.barcode(letcode)=item{code.payloadStringValue}else{nil}})"),
                      "each code's text as read; the model takes the first that makes an address")
    }

    func testTheScannerHasTheAppsBackAtConnectsPlaceAndNoWordsOfOurs() throws {
        let screen = try body("Screens/CodeScanner.swift", from: "struct CodeScannerScreen", to: "struct CodeScanner: UIViewControllerRepresentable")
        XCTAssertTrue(screen.contains("ZStack{CodeScanner(found:model.scanned).ignoresSafeArea()IconButton(icon:.back,label:,action:model.closeScanner)"
            + ".atTop(Arrive.topControls,alignment:.leading).padding(.leading,CGFloat(Arrive.edge))}.ignoresSafeArea(.container)"))
        let all = try split("Screens/CodeScanner.swift")
        XCTAssertFalse(all.code.contains("Text("), "no words of ours over the scanner")
        XCTAssertEqual(all.literals.filter { !$0.isWhitespace }, "-AlbedianScanCodeStandInBack",
                       "the only literals: the stand-in's flag and Back's accessible name")
    }

    func testACodeThatMakesAnAddressClosesTheScannerFillsTheFieldAndConnectsAsConnectsPressDoes() throws {
        let model = try split("Screens/CompanionModel.swift").code.filter { !$0.isWhitespace }
        XCTAssertTrue(model.contains("varscanning=false"))
        XCTAssertTrue(model.contains("funcscanCode(){scanning=true}"))
        XCTAssertTrue(model.contains("funcscanned(_payloads:[String?]){guardscanning,lettext=ScanCode.firstFieldText(in:payloads)else{return}"
            + "scanning=falsetypedAddress=textuseTypedAddress()}"), "the first address closes, fills and connects; any other code does nothing")
        XCTAssertTrue(model.contains("funccloseScanner(){scanning=false}"), "Back returns to Connect as it was")
    }

    func testTheBuiltAppMayLinkVisionKit() throws {
        let script = try String(contentsOf: repositoryRoot.appendingPathComponent("apps/ios/scripts/check-built.zsh"), encoding: .utf8)
        XCTAssertTrue(script.contains("  /System/Library/Frameworks/VisionKit.framework/VisionKit\n"
            + "  /System/Library/Frameworks/Vision.framework/Vision /usr/lib/swift/libswiftAccelerate.dylib\n"),
                      "in the closed list of links, with the two VisionKit's Swift interface links")
    }
}
