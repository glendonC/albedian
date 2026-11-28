import Foundation
import Network
import XCTest
@testable import AlbedianCaptureCore

/// connect-ask-bound-m (the lead's ruling of 27 Nov 18:38, from PLATFORM's walk): a request's bound starts only once
/// iOS's Local Network ask has been answered, so a right address is never refused for a slow Allow. TN3179 (Apple,
/// "Understanding local network privacy", read 27 Nov through its documentation JSON): with no local network access a
/// connection waits and its path's unsatisfied reason is `localNetworkDenied`; the system retries it once access is
/// given; no API says whether or how the ask was answered; the simulator does not enforce it (so only a stand-in shows it).
final class ConnectAskBoundTests: XCTestCase {
    final class AskDriver: ConnectionDriver, @unchecked Sendable {
        let lock = NSLock()
        var remoteEndpoint: NWEndpoint?
        let usesCellular = false
        let usesOther = false
        var stateHandler: (@Sendable (NWConnection.State) -> Void)?
        var replyBytes: Data
        private var askUp = false
        /// The path's unsatisfied reason is `localNetworkDenied` (the ask up, or answered Don't Allow).
        var waitsOnLocalNetwork: Bool { lock.withLock { askUp } }

        init(remoteEndpoint: NWEndpoint?, replyBytes: Data) {
            self.remoteEndpoint = remoteEndpoint
            self.replyBytes = replyBytes
        }

        func setStateHandler(_ handler: (@Sendable (NWConnection.State) -> Void)?) { lock.withLock { stateHandler = handler } }
        func start(queue: DispatchQueue) {}
        func emit(_ state: NWConnection.State, askUp up: Bool = false) {
            let handler = lock.withLock { () -> (@Sendable (NWConnection.State) -> Void)? in
                askUp = up
                return stateHandler
            }
            handler?(state)
        }
        func writeChunk(_ chunk: Data, completion: @escaping @Sendable (NWError?) -> Void) { completion(nil) }
        func readChunk(maxBytes: Int, completion: @escaping @Sendable (Data?, Bool, NWError?) -> Void) {
            let bytes = lock.withLock { () -> Data in
                defer { replyBytes = Data() }
                return replyBytes
            }
            if !bytes.isEmpty { completion(bytes, true, nil) }
        }
        func cancel() {}
    }

    private let paired = LaptopEndpoint(host: "192.168.1.20", port: 8187)
    private let remote = NWEndpoint.hostPort(host: "192.168.1.20", port: 8187)
    private let request = Data("GET /api/health HTTP/1.1\r\nHost: 192.168.1.20:8187\r\n\r\n".utf8)
    private static let reply = Data("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}".utf8)

    /// Runs one exchange whose bound is `bound` seconds; `play` emits the connection's states; returns the outcome and
    /// the seconds it took (within 10 s, so a hung exchange fails the test rather than holding it).
    private func exchange(bound: Double, driver: AskDriver,
                          play: @escaping @Sendable (AskDriver) async -> Void) async -> (Result<HTTPReply, ExchangeFailure>, Double) {
        let started = Date()
        let (request, paired) = (self.request, self.paired)
        let outcome = await within(10, otherwise: Result<HTTPReply, ExchangeFailure>.failure(.closed)) {
            await withCheckedContinuation { continuation in
                let exchange = Exchange(driver: driver, request: request, endpoint: paired, peerCheck: { _, _ in true }, onSent: { _ in })
                exchange.run(timeoutSec: bound) { continuation.resume(returning: $0) }
                Task { await play(driver) }
            }
        }
        return (outcome, Date().timeIntervalSince(started))
    }

    func testASlowAllowIsNotRefused() async {
        // The ask up for twice the bound, then Allow: the system retries the connection, which then answers
        for askUp in [(error: NWError.posix(.ENETUNREACH), path: true), (error: NWError.dns(-65570), path: false)] {
            let driver = AskDriver(remoteEndpoint: remote, replyBytes: Self.reply)
            let (outcome, _) = await exchange(bound: 0.3, driver: driver) { driver in
                driver.emit(.preparing)
                driver.emit(.waiting(askUp.error), askUp: askUp.path)
                try? await Task.sleep(for: .milliseconds(600))
                driver.emit(.preparing)
                driver.emit(.ready)
            }
            guard case .success(let reply) = outcome else { return XCTFail("refused for a slow Allow: \(outcome) (\(askUp))") }
            XCTAssertEqual(reply.status, 200)
        }
    }

    func testTheWholeBoundRunsFromTheAnswer() async {
        // Answered after 0.5 s, then the laptop never answers: the bound of 0.3 s runs from the answer, never before it
        let driver = AskDriver(remoteEndpoint: remote, replyBytes: Data())
        let (outcome, seconds) = await exchange(bound: 0.3, driver: driver) { driver in
            driver.emit(.waiting(.posix(.ENETUNREACH)), askUp: true)
            try? await Task.sleep(for: .milliseconds(500))
            driver.emit(.preparing)
        }
        XCTAssertEqual(outcome, .failure(.timedOut))
        XCTAssertGreaterThanOrEqual(seconds, 0.5 + 0.3 - 0.02, "the bound started before the answer")
    }

    func testAWrongAddressWithNoAskIsStillRefusedWithinTheBound() async {
        let driver = AskDriver(remoteEndpoint: remote, replyBytes: Data())
        let (outcome, seconds) = await exchange(bound: 0.3, driver: driver) { driver in
            driver.emit(.preparing)
            driver.emit(.waiting(.posix(.ETIMEDOUT)))
        }
        XCTAssertEqual(outcome, .failure(.timedOut))
        XCTAssertGreaterThanOrEqual(seconds, 0.3 - 0.02)
        XCTAssertLessThan(seconds, 3, "a wrong address waits only the bound")
    }

    /// An ask left up, or answered Don't Allow (no API tells them apart), ends at the ask's own cap, which repeated
    /// waits do not stretch; the cap is 60 s in the app [proposed].
    func testAnUnansweredAskEndsAtItsOwnCap() async {
        XCTAssertEqual(Exchange.localNetworkAskCapSec, 60)
        XCTAssertEqual(LaptopHealthClient.timeoutSec, 5, "Connect's bound")
        let driver = AskDriver(remoteEndpoint: remote, replyBytes: Data())
        let (request, paired) = (self.request, self.paired)
        let started = Date()
        let outcome = await within(10, otherwise: Result<HTTPReply, ExchangeFailure>.failure(.closed)) {
            await withCheckedContinuation { continuation in
                let exchange = Exchange(driver: driver, request: request, endpoint: paired, peerCheck: { _, _ in true },
                                        askCapSec: 0.6, onSent: { _ in })
                exchange.run(timeoutSec: 0.3) { continuation.resume(returning: $0) }
                Task {
                    for _ in 0..<12 {
                        driver.emit(.waiting(.posix(.ENETUNREACH)), askUp: true)
                        try? await Task.sleep(for: .milliseconds(100))
                    }
                }
            }
        }
        let seconds = Date().timeIntervalSince(started)
        XCTAssertEqual(outcome, .failure(.timedOut))
        XCTAssertGreaterThanOrEqual(seconds, 0.6 - 0.02, "the ask's cap, not the request's bound")
        XCTAssertLessThan(seconds, 1.15, "repeated waits on the ask stretched its cap")
    }

    /// One wait on the ask and nothing after it (the ask left up): the request ends at the cap, not before, not after.
    func testASingleWaitOnTheAskEndsAtTheCap() async {
        let driver = AskDriver(remoteEndpoint: remote, replyBytes: Data())
        let (request, paired) = (self.request, self.paired)
        let started = Date()
        let outcome = await within(10, otherwise: Result<HTTPReply, ExchangeFailure>.failure(.closed)) {
            await withCheckedContinuation { continuation in
                let exchange = Exchange(driver: driver, request: request, endpoint: paired, peerCheck: { _, _ in true },
                                        askCapSec: 0.6, onSent: { _ in })
                exchange.run(timeoutSec: 0.3) { continuation.resume(returning: $0) }
                Task { driver.emit(.waiting(.posix(.ENETUNREACH)), askUp: true) }
            }
        }
        let seconds = Date().timeIntervalSince(started)
        XCTAssertEqual(outcome, .failure(.timedOut))
        XCTAssertGreaterThanOrEqual(seconds, 0.6 - 0.02, "the ask's cap, not the request's bound")
        XCTAssertLessThan(seconds, 1.0, "past the ask's cap: \(seconds) s")
    }

    /// AUDIT-C's D8 (its verdict on 7901ee731, its repro word for word but the first bound's assertion): the system sends
    /// a waiting connection back through preparing when the path changes, as a phone's network changing under a Don't
    /// Allow would [inference, AUDIT-C]; a wait on the ask after such a preparing still ends at the cap set by the first.
    func testAnAskThatWaitsAgainAfterPreparingStillEndsAtItsCap() async {
        let driver = AskDriver(remoteEndpoint: remote, replyBytes: Data())
        let (request, paired) = (self.request, self.paired)
        let started = Date()
        let outcome = await within(10, otherwise: Result<HTTPReply, ExchangeFailure>.failure(.closed)) {
            await withCheckedContinuation { continuation in
                let exchange = Exchange(driver: driver, request: request, endpoint: paired, peerCheck: { _, _ in true },
                                        askCapSec: 0.6, onSent: { _ in })
                exchange.run(timeoutSec: 0.3) { continuation.resume(returning: $0) }
                Task {
                    for _ in 0..<40 {
                        driver.emit(.waiting(.posix(.ENETUNREACH)), askUp: true)
                        try? await Task.sleep(for: .milliseconds(200))
                        driver.emit(.preparing)
                    }
                }
            }
        }
        let seconds = Date().timeIntervalSince(started)
        XCTAssertEqual(outcome, .failure(.timedOut), "never ended: \(outcome)")
        XCTAssertGreaterThanOrEqual(seconds, 0.6 - 0.02, "the ask's cap, not the request's bound")
        XCTAssertLessThan(seconds, 1.15, "a wait after preparing stretched the ask's cap: \(seconds) s")
    }

    func testOnlyTheLocalNetworkDenialCountsAsTheAsk() {
        XCTAssertTrue(NetworkLaptopTransport.isLocalNetworkAsk(.posix(.ENETUNREACH), pathSaysDenied: true))
        XCTAssertTrue(NetworkLaptopTransport.isLocalNetworkAsk(.dns(-65570), pathSaysDenied: false))
        for other: NWError in [.posix(.ETIMEDOUT), .posix(.EHOSTUNREACH), .posix(.ENETDOWN), .dns(-65554)] {
            XCTAssertFalse(NetworkLaptopTransport.isLocalNetworkAsk(other, pathSaysDenied: false), "\(other)")
        }
    }

    func testTheAppsConnectionReadsTheDenialFromItsPath() throws {
        let file = repositoryRoot.appendingPathComponent("apps/ios/AlbedianCaptureCore/Sources/AlbedianCaptureCore/LaptopConnection.swift")
        let code = try SourceReader.code(String(contentsOf: file, encoding: .utf8), .swift).filter { !$0.isWhitespace }
        XCTAssertTrue(code.contains("varwaitsOnLocalNetwork:Bool{connection.currentPath?.unsatisfiedReason==.localNetworkDenied}"))
    }
}
