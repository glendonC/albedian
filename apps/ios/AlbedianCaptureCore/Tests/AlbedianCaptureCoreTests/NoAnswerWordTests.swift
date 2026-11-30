import Foundation
import XCTest
@testable import AlbedianCaptureCore

/// no-answer-word-m (MOBILE's first-time walk on c875489c2, 30 Nov): under `pnpm field --lan` the phone talks to the
/// laptop's web app, whose proxy answers 500 with nothing in its body while Albedian's service behind it is still
/// starting or has stopped (seen in the walk: `HTTP/1.1 500`, `Content-Type: text/plain`, no body). The send and the wait
/// then ended back on the photo with no word on screen. Such a reply is a connection that failed one hop on, so it ends
/// as the network error does and the approved "Can't reach the laptop" stands, the photo kept on the phone. A reply that
/// says anything, the laptop's own refusal or a page of its own, stays a refusal.
final class NoAnswerWordTests: XCTestCase {
    private static func reply(_ status: Int, _ body: String) -> LoopbackHTTPServer.Response {
        LoopbackHTTPServer.Response(status: status, body: Data(body.utf8))
    }

    private func upload(answering response: LoopbackHTTPServer.Response) async throws -> UploadState {
        let server = try LoopbackHTTPServer { _ in response }
        defer { server.stop() }
        let address = try XCTUnwrap(LaptopAddress(server.baseURL))
        let photo = Data((0..<500).map { UInt8($0 % 251) })
        return await bounded { await CaptureUploader(address: address, timeoutSec: 10).send(photo: photo, contentType: .jpeg, record: nil) { _ in } }
    }

    private func solve(_ server: LoopbackHTTPServer, sha: String) async throws -> SolveState {
        let address = try XCTUnwrap(LaptopAddress(server.baseURL))
        return await within(20, otherwise: SolveState.failed(.timedOut)) {
            await SolveClient(address: address, solveTimeoutSec: 10, readTimeoutSec: 5, pollIntervalSec: 0.02).solve(sha256: sha) { _ in }
        }
    }

    func testAServerErrorWithNothingInItsBodyEndsTheSendAsUnreachable() async throws {
        for status in [500, 502, 503, 504, 599] {
            for body in ["", "\n", " \r\n"] {
                let last = try await upload(answering: Self.reply(status, body))
                XCTAssertEqual(last, .failed(.networkError(phase: .photo, posixCode: nil)), "\(status) \(body.debugDescription)")
                XCTAssertEqual(SendEnd.after(last), .unreachable, "\(status) \(body.debugDescription)")
            }
        }
    }

    func testAReplyThatSaysAnythingStaysARefusal() async throws {
        let crash = try await upload(answering: Self.reply(500, "Internal Server Error"))
        XCTAssertEqual(crash, .failed(.refused(phase: .photo, status: 500, detail: nil)), "the laptop's own crash page")
        let busy = try await upload(answering: Self.reply(503, "{\"detail\":\"busy\"}"))
        XCTAssertEqual(busy, .failed(.refused(phase: .photo, status: 503, detail: "busy")), "the laptop's own words")
        let missing = try await upload(answering: Self.reply(404, ""))
        XCTAssertEqual(missing, .failed(.refused(phase: .photo, status: 404, detail: nil)), "a client error is the laptop's own answer")
        let edge = try await upload(answering: Self.reply(499, ""))
        XCTAssertEqual(edge, .failed(.refused(phase: .photo, status: 499, detail: nil)))
    }

    func testTheWaitEndsAsUnreachableWhenTheServiceBehindTheWebAppStopsAnswering() async throws {
        let sha = String(repeating: "ab", count: 32)
        // Nothing answers the start behind the web app
        let none = try LoopbackHTTPServer { _ in Self.reply(500, "") }
        defer { none.stop() }
        let start = try await solve(none, sha: sha)
        XCTAssertEqual(start, .failed(.networkError(posixCode: nil)))
        // The job started, then the service went: every read of it answers an empty 500, so the wait ends after the reads
        // it allows a laptop gone, on the network error, never on a refusal with no words
        let gone = try LoopbackHTTPServer { request in
            request.method == "POST" ? .json(202, SolveClientTests.job(sha, "queued")) : Self.reply(500, "")
        }
        defer { gone.stop() }
        let ended = try await solve(gone, sha: sha)
        XCTAssertEqual(ended, .failed(.networkError(posixCode: nil)))
        XCTAssertEqual(gone.requests.filter { $0.path.hasPrefix("/api/ingest/jobs/") }.count, SolveClient.followFailuresAllowed)
        // A read that says it is busy stays the laptop's own refusal, as before
        let busy = try LoopbackHTTPServer { request in
            request.method == "POST" ? .json(202, SolveClientTests.job(sha, "queued")) : .json(503, "{\"detail\":\"busy\"}")
        }
        defer { busy.stop() }
        let refused = try await solve(busy, sha: sha)
        XCTAssertEqual(refused, .failed(.refused(status: 503, detail: "busy")))
    }
}
