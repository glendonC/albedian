import Foundation
import XCTest
@testable import AlbedianCaptureCore

/// mobile-8 (UIUX-iphone-solve-READY, approved 2026-11-18): the wait's one row, read from the job as the laptop's
/// approved working screen reads it (`apps/web/src/reveal/arrival.ts`, `stageRows`), and the sentence of a result that
/// is not calibrated, the web's own (`apps/web/src/services/skyLayerWords.ts`), its count with a thousands comma.
final class AfterSendTests: XCTestCase {
    private let sha = String(repeating: "ab", count: 32)

    private func job(_ state: SolveJob.State, _ stages: [SolveJob.StageProgress]) -> SolveJob {
        SolveJob(id: "job_" + sha.prefix(16), sourceAssetSha256: sha, state: state, createdAtUTC: "2031-05-02T19:20:00.000Z",
                 startedAtUTC: state == .queued ? nil : "2031-05-02T19:20:01.000Z", finishedAtUTC: nil, stages: stages,
                 solutionId: nil, error: nil)
    }

    private func stage(_ name: SolveJob.Stage, _ unit: SolveJob.Unit, _ done: Int, _ total: Int?) -> SolveJob.StageProgress {
        SolveJob.StageProgress(stage: name, unit: unit, done: done, total: total)
    }

    /// The result's second row: the predicted count alone, left out when there is none, as the web's evidenceCounts
    /// filters its legend (revealStatus.ts); the design lane saw "0" beside Predicted on a calibrated result.
    /// UIUX-starcount-READY F1 and F3: the Observed count leaves the row whole, its tag with it, since a count of measured
    /// points beside the Observed tag reads as stars (on the owner's calibrated photos about one in twelve is a star).
    func testTheResultsSecondRowShowsNoObservedCountAndLeavesOutAClassWithNone() {
        let row = { (counts: [EvidenceClass: Int]) in ResultCounts.secondRow(counts).map { "\($0.0.rawValue) \($0.1)" } }
        XCTAssertEqual(row([.catalogMatched: 39, .observed: 3919, .predicted: 0]), [])
        XCTAssertEqual(row([.observed: 12, .predicted: 471]), ["predicted 471"])
        XCTAssertEqual(row([.observed: 0, .predicted: 2]), ["predicted 2"])
        XCTAssertEqual(row([.observed: 1]), [])
        XCTAssertEqual(row([:]), [])
        XCTAssertEqual(row([.simulated: 4, .catalogMatched: 9]), [], "only the predicted class stands in that row")
    }

    func testTheStepWordsAreTheLaptopsApprovedOnes() {
        XCTAssertEqual(SolveJob.Stage.allCases.map(WaitRow.word), ["Saved", "Opened", "Measured", "Matching", "Checking"])
    }

    /// D32 (UIUX-iphone-queued-READY): while the job waits its turn, "Queued" in the step name's place and "{n} ahead"
    /// in the count's, n the job's queueAhead; the name alone when none is ahead or none is said; no row once it runs.
    func testAQueuedJobShowsQueuedAndHowManyAreAhead() {
        var queued = job(.queued, [])
        queued.queueAhead = 3
        XCTAssertEqual(QueuedRow.current(queued), QueuedRow(ahead: 3))
        XCTAssertEqual(QueuedRow.current(queued)?.aheadWords, "3 ahead")
        XCTAssertEqual(QueuedRow.word, "Queued")
        queued.queueAhead = 1
        XCTAssertEqual(QueuedRow.current(queued)?.aheadWords, "1 ahead")
        queued.queueAhead = 1_204
        XCTAssertEqual(QueuedRow.current(queued)?.aheadWords, "1204 ahead", "as the web writes it, no grouping")
        queued.queueAhead = 0
        XCTAssertNotNil(QueuedRow.current(queued))
        XCTAssertNil(QueuedRow.current(queued)?.aheadWords)
        queued.queueAhead = nil
        XCTAssertNotNil(QueuedRow.current(queued))
        XCTAssertNil(QueuedRow.current(queued)?.aheadWords)
        XCTAssertNil(WaitRow.current(queued), "no step while queued")
        for state in SolveJob.State.allCases where state != .queued {
            var other = job(state, [])
            other.queueAhead = 2
            XCTAssertNil(QueuedRow.current(other), state.rawValue)
        }
    }

    func testTheRowIsTheStepBeingWorkedWithItsOwnCount() {
        let store = stage(.store, .bytes, 2_382_523, 2_382_523)
        // The last stage that reported, while its count is not full
        XCTAssertEqual(WaitRow.current(job(.running, [store, stage(.decode, .frames, 12, 36)])),
                       WaitRow(stage: .decode, count: .of(done: 12, total: 36)))
        // The stage after the last, when the last is full and has not been followed yet: its name alone
        XCTAssertEqual(WaitRow.current(job(.running, [store])), WaitRow(stage: .decode, count: .none))
        // Matching shows the time passed, never a search's count (UIUX-matching-row-NOTE)
        XCTAssertEqual(WaitRow.current(job(.running, [store, stage(.decode, .frames, 1, 1), stage(.detect, .frames, 1, 1),
                                                      stage(.solve, .candidates, 2080, 4160)])),
                       WaitRow(stage: .solve, count: .secondsPassed))
        // A total not known: the seconds passed in the count's place
        XCTAssertEqual(WaitRow.current(job(.running, [store, stage(.decode, .frames, 1, 1), stage(.detect, .frames, 0, nil)])),
                       WaitRow(stage: .detect, count: .secondsPassed))
        // A count of one: the name alone
        XCTAssertEqual(WaitRow.current(job(.running, [store, stage(.decode, .frames, 0, 1)])), WaitRow(stage: .decode, count: .none))
        // A count in bytes is not a step count: the name alone
        XCTAssertEqual(WaitRow.current(job(.running, [stage(.store, .bytes, 10, 20)])), WaitRow(stage: .store, count: .none))
    }

    func testNoRowBeforeTheJobRunsOrOnceItHasEnded() {
        XCTAssertNil(WaitRow.current(job(.queued, [stage(.store, .bytes, 10, 10)])))
        XCTAssertNil(WaitRow.current(job(.succeeded, [stage(.store, .bytes, 10, 10)])))
        XCTAssertNil(WaitRow.current(job(.failed, [stage(.store, .bytes, 10, 10)])))
        XCTAssertNil(WaitRow.current(job(.canceled, [])))
        // Every stage full on a running job: nothing is being worked that the app knows of
        let all = SolveJob.Stage.allCases.map { stage($0, .steps, 1, 1) }
        XCTAssertNil(WaitRow.current(job(.running, all)))
    }

    /// matching-row-elapsed-m (UIUX-matching-row-NOTE, the lead 30 Nov 05:50): the searches Matching runs are
    /// conditional, so no whole is known: while the solve stage is worked the row shows the time passed in the count's
    /// place, no count and no bar, and it stays the worked row until the job reports Checking or ends; a search's count
    /// reaching its own total does not end it, and a new search does not take the row back from Checking.
    func testMatchingStaysTheRowWithTheTimePassedUntilCheckingIsReported() {
        let store = stage(.store, .bytes, 2_382_523, 2_382_523)
        let measured = [store, stage(.decode, .frames, 1, 1), stage(.detect, .frames, 1, 1)]
        let matching = WaitRow(stage: .solve, count: .secondsPassed)
        // Measured full and no search reported yet: Matching has begun
        XCTAssertEqual(WaitRow.current(job(.running, measured)), matching)
        // A search under way, a search full, a short one: Matching, the time passed, never a count
        for (done, total) in [(1, 364), (60_720, 91_080), (91_080, 91_080), (364, 364), (0, 4160)] {
            XCTAssertEqual(WaitRow.current(job(.running, measured + [stage(.solve, .candidates, done, total)])), matching, "\(done) of \(total)")
        }
        XCTAssertEqual(WaitRow.current(job(.running, measured + [stage(.solve, .candidates, 3, nil)])), matching)
        XCTAssertNil(matching.count.fraction, "no bar")
        // Checking reported: Checking is the row, with its own count or the time passed
        XCTAssertEqual(WaitRow.current(job(.running, measured + [stage(.solve, .candidates, 91_080, 91_080), stage(.verify, .steps, 3, 10)])),
                       WaitRow(stage: .verify, count: .of(done: 3, total: 10)))
        XCTAssertEqual(WaitRow.current(job(.running, measured + [stage(.solve, .candidates, 2, 364), stage(.verify, .steps, 0, nil)])),
                       WaitRow(stage: .verify, count: .secondsPassed), "a search's count left short once Checking is reported")
        // Every stage full: nothing being worked, as before
        XCTAssertNil(WaitRow.current(job(.running, measured + [stage(.solve, .candidates, 4, 4), stage(.verify, .steps, 1, 1)])))
        // Done or stopped: no row
        XCTAssertNil(WaitRow.current(job(.failed, measured + [stage(.solve, .candidates, 1, 364)])))
    }

    /// C19 item 1's words, as the web writes them (`elapsedWords`, apps/web/src/reveal/elapsedRows.ts).
    func testTheTimePassedIsWrittenInSecondsThenMinutesAndSeconds() {
        XCTAssertEqual(WaitRow.Count.secondsPassed.words(secondsPassed: 0), "0 s")
        XCTAssertEqual(WaitRow.Count.secondsPassed.words(secondsPassed: 59.99), "59 s")
        XCTAssertEqual(WaitRow.Count.secondsPassed.words(secondsPassed: 60), "1 min 0 s")
        XCTAssertEqual(WaitRow.Count.secondsPassed.words(secondsPassed: 65.4), "1 min 5 s")
        XCTAssertEqual(WaitRow.Count.secondsPassed.words(secondsPassed: 3725), "62 min 5 s")
        XCTAssertNil(WaitRow.Count.secondsPassed.words(secondsPassed: -1))
        XCTAssertNil(WaitRow.Count.secondsPassed.words(secondsPassed: .infinity))
        XCTAssertNil(WaitRow.Count.secondsPassed.words(secondsPassed: .nan))
    }

    /// The time is counted from when the wait first showed the step in this job, as the web keys it by stage: once, never
    /// reset when the row comes back or a new search starts; another job starts over.
    func testAStepsTimeIsCountedOnceFromItsFirstSightInTheJob() {
        let t0 = ContinuousClock.now
        var clock = StepClock()
        XCTAssertEqual(clock.start(of: .detect, jobId: "job_a", now: t0), t0)
        XCTAssertEqual(clock.start(of: .solve, jobId: "job_a", now: t0 + .seconds(4)), t0 + .seconds(4))
        XCTAssertEqual(clock.start(of: .solve, jobId: "job_a", now: t0 + .seconds(30)), t0 + .seconds(4), "a new search: the same start")
        XCTAssertEqual(clock.start(of: .verify, jobId: "job_a", now: t0 + .seconds(41)), t0 + .seconds(41))
        XCTAssertEqual(clock.start(of: .solve, jobId: "job_a", now: t0 + .seconds(50)), t0 + .seconds(4), "back on Matching: still its first start")
        XCTAssertEqual(clock.start(of: .solve, jobId: "job_b", now: t0 + .seconds(60)), t0 + .seconds(60), "another job starts over")
        XCTAssertEqual(clock.start(of: .detect, jobId: "job_b", now: t0 + .seconds(61)), t0 + .seconds(61))
    }

    /// The wait's row reads its time from that clock: the model notes each running record's row, and the screen counts
    /// from the row's own start, no longer from when the phone asked for the solve.
    func testTheWaitRowCountsFromItsOwnStepsStart() throws {
        let screens = repositoryRoot.appendingPathComponent("apps/ios/AlbedianCapture/Screens")
        func flat(_ file: String) throws -> String {
            try SourceReader.split(String(contentsOf: screens.appendingPathComponent(file), encoding: .utf8), .swift).code.filter { !$0.isWhitespace }
        }
        let view = try flat("AfterSendScreens.swift")
        XCTAssertTrue(view.contains("letpassed=model.rowBegan.flatMap{$0.stage==row.stage?Double((ContinuousClock.now-$0.at).components.seconds):nil}??0"))
        XCTAssertFalse(view.contains("solveStartedAt"), "not from the solve's ask")
        let model = try flat("CompanionModel.swift")
        XCTAssertTrue(model.contains("@ObservationIgnoredprivatevarstepClock=StepClock()"))
        XCTAssertTrue(model.contains("privatefuncnoteRowBegan(_state:SolveState){guardcase.running(letjob)=state,letrow=WaitRow.current(job)else{return}"
            + "letat=stepClock.start(of:row.stage,jobId:job.id,now:.now)"))
        XCTAssertTrue(model.contains("self?.noteRowBegan(state)"), "every running record the solve reports")
    }

    func testTheCountIsWrittenAsTheWorkingScreenWritesIt() {
        XCTAssertEqual(WaitRow.Count.of(done: 12, total: 364).words(secondsPassed: 0), "12 of 364")
        XCTAssertEqual(WaitRow.Count.of(done: 2080, total: 4160).words(secondsPassed: 0), "2,080 of 4,160")
        XCTAssertEqual(WaitRow.Count.of(done: 2080, total: 4160).fraction, 0.5)
        XCTAssertEqual(WaitRow.Count.secondsPassed.words(secondsPassed: 12.9), "12 s")
        XCTAssertNil(WaitRow.Count.none.words(secondsPassed: 5))
        XCTAssertNil(WaitRow.Count.none.fraction)
        XCTAssertNil(WaitRow.Count.secondsPassed.fraction)
    }

    // MARK: The sentence of a result that is not calibrated

    private func readout(_ status: SolutionStatus, detected: Int? = nil, pose: SolutionReadout.Pose? = nil, wcs: Bool = false,
                         frameTimeSec: Double = 0) -> SolutionReadout {
        SolutionReadout(status: status, counts: [:], marks: [], detectedCandidateCount: detected, matchedInlierCount: nil, pose: pose,
                        hasWCS: wcs, frameTimeSec: frameTimeSec)
    }

    private let photo = AssetFacts(isVideo: false, capturedAtUTC: "2031-05-02T03:42:18.120Z", hasPlace: true)

    /// UIUX-starcount-READY F2 and F3: with no verified sky nothing tells a star from the glow or a noise peak, so the
    /// line gives no count of points: the approved form with no number from six points on, "Too few" under six.
    func testAPhotoWhosePointsOfLightWereNotMatchedSaysSoWithNoCount() {
        let unmatched = "The points of light could not be matched to stars."
        for detected in [6, 7, 999, 1_000, 31_371, 1_000_000] {
            XCTAssertEqual(OutcomeSentence.sentence(readout(.predictedOnly, detected: detected), photo), unmatched, "\(detected) points")
        }
        XCTAssertEqual(OutcomeSentence.sentence(readout(.predictedOnly, detected: 5), photo), "Too few points of light to match to stars.")
        XCTAssertEqual(OutcomeSentence.sentence(readout(.predictedOnly, detected: 0), photo), "Too few points of light to match to stars.")
        XCTAssertEqual(OutcomeSentence.sentence(readout(.predictedOnly), photo), unmatched)
    }

    func testALinedUpSkySaysWhatItTookToBeSoAndHowFarOffItMayBe() {
        let pose = SolutionReadout.Pose(method: "moon_camera_profile_level_head", maxCenterOffsetDeg: 0.4, beaconCentroidUncertaintyDeg: 0.004)
        XCTAssertEqual(OutcomeSentence.sentence(readout(.approximate, pose: pose, wcs: true), photo),
                       "Lined up by taking a bright spot to be the Moon, with the camera's field of view and a level head, within about 1 degree; not checked against stars.")
        let wide = SolutionReadout.Pose(method: "moon_horizon", maxCenterOffsetDeg: 2.5, beaconCentroidUncertaintyDeg: 0.6)
        XCTAssertEqual(OutcomeSentence.sentence(readout(.approximate, pose: wide, wcs: true), photo),
                       "Lined up by taking a bright spot to be the Moon, with the skyline taken to be level, within about 4 degrees; not checked against stars.")
        // pointing-3: the phone's own attitude, no beacon and so no beacon uncertainty, in C17's words (decided 12:47, item 7)
        let phone = SolutionReadout.Pose(method: "device_attitude", maxCenterOffsetDeg: 5.2, beaconCentroidUncertaintyDeg: nil)
        XCTAssertEqual(OutcomeSentence.sentence(readout(.approximate, pose: phone, wcs: true), photo),
                       "Lined up by where your iPhone pointed, within about 6 degrees; not checked against stars.")
        let sun = SolutionReadout.Pose(method: "sun_horizon", maxCenterOffsetDeg: 1.2, beaconCentroidUncertaintyDeg: 0.3)
        XCTAssertEqual(OutcomeSentence.sentence(readout(.approximate, pose: sun, wcs: true), photo),
                       "Lined up by taking a bright spot to be the Sun, with the skyline taken to be level, within about 2 degrees; not checked against stars.")
        // Unknown pose methods never fabricate a Moon or Sun claim (verdicts/mobile-8.md)
        let unknown = SolutionReadout.Pose(method: "compass_heading", maxCenterOffsetDeg: 4.0, beaconCentroidUncertaintyDeg: nil)
        XCTAssertEqual(OutcomeSentence.sentence(readout(.approximate, pose: unknown, wcs: true), photo),
                       "Lined up roughly, not checked against stars. How far off it may be is not known, so the sky is not drawn over your photo.")
        XCTAssertEqual(OutcomeSentence.sentence(readout(.approximate, wcs: true), photo),
                       "Lined up roughly, not checked against stars. How far off it may be is not known, so the sky is not drawn over your photo.")
        XCTAssertEqual(OutcomeSentence.sentence(readout(.approximate, pose: pose, wcs: false), photo),
                       "You can open the sky predicted for your photo's time and place.")
    }

    func testNoSkySaysWhyInTheOrderTheServerChecks() {
        XCTAssertEqual(OutcomeSentence.sentence(readout(.unresolved), AssetFacts(isVideo: false, capturedAtUTC: nil, hasPlace: false)),
                       "Your photo does not say when or where it was taken, so its sky cannot be shown.")
        XCTAssertEqual(OutcomeSentence.sentence(readout(.ambiguous), AssetFacts(isVideo: false, capturedAtUTC: nil, hasPlace: true)),
                       "Your photo does not say when it was taken, so its sky cannot be shown.")
        XCTAssertEqual(OutcomeSentence.sentence(readout(.unresolved), AssetFacts(isVideo: false, capturedAtUTC: "2031-05-02T03:42:18Z", hasPlace: false)),
                       "Your photo does not say where it was taken, so its sky cannot be shown.")
        XCTAssertEqual(OutcomeSentence.sentence(readout(.unresolved), AssetFacts(isVideo: false, capturedAtUTC: "2051-01-01T00:00:00Z", hasPlace: true)),
                       "Your photo was taken outside the years 1800 to 2050, the only years its sky can be worked out for, so its sky cannot be shown.")
        XCTAssertEqual(OutcomeSentence.sentence(readout(.unresolved), AssetFacts(isVideo: false, capturedAtUTC: "2050-12-31T23:59:59.999Z", hasPlace: true)),
                       "No sky could be worked out for your photo.")
        XCTAssertEqual(OutcomeSentence.sentence(readout(.unresolved), AssetFacts(isVideo: false, capturedAtUTC: "1799-12-31T23:59:59Z", hasPlace: true)),
                       "Your photo was taken outside the years 1800 to 2050, the only years its sky can be worked out for, so its sky cannot be shown.")
        XCTAssertEqual(OutcomeSentence.sentence(readout(.pending), photo), "The sky for your photo has not been worked out yet.")
    }

    func testACalibratedResultHasNoSentence() {
        XCTAssertNil(OutcomeSentence.sentence(readout(.calibrated, detected: 40), photo))
    }

    /// "The counts the result has, each with its tag", and no zero count; UIUX-starcount-READY F3: the predicted count
    /// alone, never the observed (a result that is not calibrated has no verified sky to tell its stars by).
    func testTheResultsCountsAreThePredictedItHasAndNeverTheObserved() {
        let r = SolutionReadout(status: .predictedOnly, counts: [.observed: 31_371, .predicted: 471, .catalogMatched: 0, .simulated: 2], marks: [],
                                detectedCandidateCount: nil, matchedInlierCount: nil, pose: nil, hasWCS: false, frameTimeSec: 0)
        XCTAssertEqual(OutcomeSentence.countsShown(r).map { "\($0.0.rawValue) \($0.1)" }, ["predicted 471"])
        let none = SolutionReadout(status: .unresolved, counts: [.observed: 0, .predicted: 3], marks: [], detectedCandidateCount: nil,
                                   matchedInlierCount: nil, pose: nil, hasWCS: false, frameTimeSec: 0)
        XCTAssertEqual(OutcomeSentence.countsShown(none).map(\.0), [.predicted])
        let observedOnly = SolutionReadout(status: .approximate, counts: [.observed: 1_586], marks: [], detectedCandidateCount: 1_586,
                                           matchedInlierCount: nil, pose: nil, hasWCS: false, frameTimeSec: 0)
        XCTAssertEqual(OutcomeSentence.countsShown(observedOnly).map(\.0), [])
    }

    func testAnInstantIsReadBackAsTheInstantItNames() throws {
        XCTAssertEqual(UTCInstant.date("1970-01-01T00:00:00Z")?.timeIntervalSince1970, 0)
        XCTAssertEqual(UTCInstant.date("2000-03-01T00:00:00Z")?.timeIntervalSince1970, 951_868_800)
        XCTAssertEqual(UTCInstant.date("2000-02-29T23:59:59.999Z")?.timeIntervalSince1970, 951_868_799.999)
        XCTAssertEqual(UTCInstant.date("1800-01-01T00:00:00Z")?.timeIntervalSince1970, -5_364_662_400)
        XCTAssertNil(UTCInstant.date("2031-02-29T00:00:00Z"), "not a real day")
        XCTAssertNil(UTCInstant.date("2031-05-02T03:42:18+00:00"))
        var generator = SeededGenerator(seed: propertySeed())
        for _ in 0..<2000 {
            let ms = Double(generator.int(in: -62_135_596_800_000...253_402_300_799_999))
            let date = Date(timeIntervalSince1970: ms / 1000)
            let text = try XCTUnwrap(UTCInstant.string(from: date))
            // The writer rounds down after dividing in floating point, so it may write the millisecond before
            let back = (try XCTUnwrap(UTCInstant.date(text)).timeIntervalSince1970 * 1000).rounded()
            XCTAssertLessThanOrEqual(abs(back - ms), 1, text)
        }
    }

    // MARK: The readers carry what the sentence needs

    func testTheSolutionReaderKeepsTheCountsAndPoseTheSentenceReads() throws {
        let valid = try XCTUnwrap(try ContractFixture.load("observation_solution_contract")["valid"]?.objectValue)
        let posed = try XCTUnwrap(valid["approximate_with_pose"])
        let readout = try SolutionReader.read(posed, sha256: try XCTUnwrap(posed["sourceSha256"]?.stringValue)).get()
        XCTAssertEqual(readout.pose, SolutionReadout.Pose(method: "moon_camera_profile_level_head", maxCenterOffsetDeg: 0.4,
                                                         beaconCentroidUncertaintyDeg: 0.004))
        XCTAssertTrue(readout.hasWCS)
        let predicted = try XCTUnwrap(valid["predicted_only"])
        let p = try SolutionReader.read(predicted, sha256: try XCTUnwrap(predicted["sourceSha256"]?.stringValue)).get()
        XCTAssertEqual(p.detectedCandidateCount, 1)
        XCTAssertFalse(p.hasWCS)
        XCTAssertNil(p.pose)
    }

    func testTheReceiptReaderKeepsTheFactsTheSentenceReads() throws {
        let samples = try XCTUnwrap(try ContractFixture.load("ingest_contract")["valid"]?["IngestReceipt"]?.arrayValue)
        let first = try XCTUnwrap(samples.first)
        let receipt = try XCTUnwrap(StoredReceiptReader.read(first, sha256: try XCTUnwrap(first["sourceAsset"]?["sha256"]?.stringValue)))
        XCTAssertEqual(receipt.facts.capturedAtUTC, first["sourceAsset"]?["capturedAtUTC"]?.stringValue)
        XCTAssertEqual(receipt.facts.hasPlace, first["sourceAsset"]?["observerLocation"] != nil)
        XCTAssertEqual(receipt.facts.isVideo, first["sourceAsset"]?["mediaKind"]?.stringValue == "video")
    }
}
