import Foundation

/// The wait's one row (UIUX-iphone-solve-READY, 1): the step the laptop is working on, read from the job as the
/// laptop's approved working screen reads it (`apps/web/src/reveal/arrival.ts`, `stageRows`), with its own count.
public struct WaitRow: Equatable, Sendable {
    public enum Count: Equatable, Sendable {
        /// The step's own count, "done of total".
        case of(done: Int, total: Int)
        /// The step reports no total, or it is Matching (UIUX-matching-row-NOTE): the time passed since the wait first
        /// showed the step in this job (`StepClock`), in the count's place, with no bar.
        case secondsPassed
        /// The name alone: a step that has not reported yet, a count of one, or a count in bytes.
        case none

        /// The count as the working screen writes it ("2,080 of 4,160"), or the time passed ("12 s", "1 min 5 s").
        public func words(secondsPassed: Double) -> String? {
            switch self {
            case .of(let done, let total): return "\(Self.grouped(done)) of \(Self.grouped(total))"
            case .secondsPassed: return secondsPassed.isFinite && secondsPassed >= 0 ? Self.elapsed(secondsPassed) : nil
            case .none: return nil
            }
        }

        /// How much of the line is filled: done over total, only for a count.
        public var fraction: Double? {
            guard case .of(let done, let total) = self, total > 0 else { return nil }
            return min(max(Double(done) / Double(total), 0), 1)
        }

        /// C19 item 1's words, as the web writes them (`elapsedWords`, apps/web/src/reveal/elapsedRows.ts): whole seconds
        /// under a minute ("12 s"), then minutes and seconds ("1 min 5 s").
        static func elapsed(_ seconds: Double) -> String {
            let s = Int(min(seconds, 1e9).rounded(.down))
            return s < 60 ? "\(s) s" : "\(s / 60) min \(s % 60) s"
        }

        /// Thousands with a comma, as `toLocaleString('en-US')` writes them, whatever the phone's own locale.
        static func grouped(_ n: Int) -> String {
            let digits = String(abs(n))
            var out = ""
            for (index, character) in digits.enumerated() {
                if index > 0, (digits.count - index) % 3 == 0 { out.append(",") }
                out.append(character)
            }
            return n < 0 ? "-" + out : out
        }
    }

    public let stage: SolveJob.Stage
    public let count: Count

    public init(stage: SolveJob.Stage, count: Count) {
        self.stage = stage
        self.count = count
    }

    /// The laptop's approved step names (`STAGE_WORDS` in `arrival.ts`).
    public static func word(_ stage: SolveJob.Stage) -> String {
        switch stage {
        case .store: "Saved"
        case .decode: "Opened"
        case .detect: "Measured"
        case .solve: "Matching"
        case .verify: "Checking"
        }
    }

    /// The step being worked on a running job: the last stage that reported while its count is not full, else the
    /// one after it; none for a job that is not running, or when every stage is full.
    public static func current(_ job: SolveJob) -> WaitRow? {
        guard job.state == .running else { return nil }
        let order = SolveJob.Stage.allCases
        let entries = Dictionary(job.stages.map { ($0.stage, $0) }, uniquingKeysWith: { _, last in last })
        let last = order.lastIndex { entries[$0] != nil } ?? -1
        let lastFull = last >= 0 && entries[order[last]].map { $0.total != nil && $0.done >= $0.total! } == true
        let at: Int
        // matching-row-elapsed-m (UIUX-matching-row-NOTE, the lead 30 Nov 05:50): Matching stays the worked row until the
        // job reports Checking; a search's count reaching its own total does not end it
        if !lastFull || order[last] == .solve {
            at = max(0, last)
        } else if last < order.count - 1 {
            at = last + 1
        } else {
            return nil
        }
        let stage = order[at]
        // Matching's searches are conditional, so no whole is known: the time passed, never a search's count or a bar
        if stage == .solve { return WaitRow(stage: stage, count: .secondsPassed) }
        guard let entry = entries[stage] else { return WaitRow(stage: stage, count: .none) }
        guard let total = entry.total else { return WaitRow(stage: stage, count: .secondsPassed) }
        guard entry.unit != .bytes, total != 1 else { return WaitRow(stage: stage, count: .none) }
        return WaitRow(stage: stage, count: .of(done: entry.done, total: total))
    }
}

/// matching-row-elapsed-m (C19 item 1, as the web's `useElapsedRows` keys its time by stage): when the wait's row first
/// showed each step of one job, so a step's time is counted once, never reset when its row comes back or a new search
/// starts; another job starts over.
public struct StepClock: Sendable {
    private var jobId: String?
    private var starts: [SolveJob.Stage: ContinuousClock.Instant] = [:]

    public init() {}

    /// When `stage` was first seen in `jobId`, `now` the first time it is asked.
    public mutating func start(of stage: SolveJob.Stage, jobId: String, now: ContinuousClock.Instant) -> ContinuousClock.Instant {
        if jobId != self.jobId {
            self.jobId = jobId
            starts = [:]
        }
        if let seen = starts[stage] { return seen }
        starts[stage] = now
        return now
    }
}

/// The wait's row while the job waits its turn (D32, UIUX-iphone-queued-READY): "Queued" in the step name's place and
/// "{n} ahead" in the count's, n the job's queueAhead as the web writes it (`WorkingScreen.tsx`), the name alone when
/// none is ahead or the count is not said; the line under them stays empty.
public struct QueuedRow: Equatable, Sendable {
    public static let word = "Queued"
    public let ahead: Int?

    public init(ahead: Int?) { self.ahead = ahead }

    public var aheadWords: String? {
        guard let ahead, ahead > 0 else { return nil }
        return "\(ahead) ahead"
    }

    /// The row for a queued job, or none once it runs or ends.
    public static func current(_ job: SolveJob) -> QueuedRow? {
        job.state == .queued ? QueuedRow(ahead: job.queueAhead) : nil
    }
}

/// The calibrated result's second row (arrive 6: "the observed and predicted counts with their tags, as the server
/// reports them"): a class with no findings is left out, as the web's evidenceCounts leaves it out of its legend.
/// UIUX-starcount-READY F1 and F3: the Observed count leaves the row whole, its tag with it: a count of measured points
/// beside the Observed tag reads as stars, and most of them are glow and noise. The predicted count stays.
public enum ResultCounts {
    public static func secondRow(_ counts: [EvidenceClass: Int]) -> [(EvidenceClass, Int)] {
        [EvidenceClass.predicted].compactMap { evidence in
            counts[evidence].flatMap { $0 > 0 ? (evidence, $0) : nil }
        }
    }
}

/// The sentence of a result that is not calibrated (UIUX-iphone-solve-READY, 2): the web's own line for the outcome
/// (`skyLayerWords.ts`, `skyLayerSentence` with a star search run, as every solve of a sent photo is). For "predicted
/// only" the approved picture shows the first sentence alone, without the web's second ("You can open the sky predicted
/// ...") [inference: the picture the owner approved]. UIUX-starcount-READY F2: no count of points in it, since with no
/// verified sky nothing tells a star from the glow or a noise peak.
public enum OutcomeSentence {
    /// The plate solver's own minimum (`SOLVER_MIN_DETECTIONS`: below 6 it stops before matching).
    static let solverMinDetections = 6
    /// The ephemeris's span, as the web takes it: from 1800-01-01T00:00:00Z up to but not including 2051-01-01T00:00:00Z.
    static let ephemerisFrom = "1800-01-01T00:00:00.000Z"
    static let ephemerisUntil = "2051-01-01T00:00:00.000Z"

    static let poseTaken: [String: String] = [
        "device_attitude": "where your iPhone pointed",
        "moon_camera_profile_level_head": "taking a bright spot to be the Moon, with the camera's field of view and a level head",
        "moon_horizon": "taking a bright spot to be the Moon, with the skyline taken to be level",
        "sun_horizon": "taking a bright spot to be the Sun, with the skyline taken to be level",
    ]

    /// The line, or nil for a calibrated result, which keeps its approved title and count.
    public static func sentence(_ readout: SolutionReadout, _ facts: AssetFacts) -> String? {
        let kind = facts.isVideo ? "clip" : "photo"
        switch readout.status {
        case .calibrated:
            return nil
        case .pending:
            return "The sky for your \(kind) has not been worked out yet."
        case .approximate:
            guard let pose = readout.pose, let taken = poseTaken[pose.method] else {
                return "Lined up roughly, not checked against stars. How far off it may be is not known, so the sky is not drawn over your \(kind)."
            }
            guard readout.hasWCS else {
                return "You can open the sky predicted for your \(kind)'s time and place."
            }
            let within = Int((pose.maxCenterOffsetDeg + (pose.beaconCentroidUncertaintyDeg ?? 0)).rounded(.up))
            return "Lined up by \(taken), within about \(within) \(within == 1 ? "degree" : "degrees"); not checked against stars."
        case .predictedOnly:
            guard let detected = readout.detectedCandidateCount else { return "The points of light could not be matched to stars." }
            if detected < solverMinDetections { return "Too few points of light to match to stars." }
            return "The points of light could not be matched to stars."
        case .unresolved, .ambiguous:
            return noSkyReason(readout, facts, kind: kind)
        }
    }

    /// Why there is no sky, in the order the server checks it (`noSkyReason`).
    static func noSkyReason(_ readout: SolutionReadout, _ facts: AssetFacts, kind: String) -> String {
        let taken = kind == "clip" ? "recorded" : "taken"
        let hasTime = facts.capturedAtUTC.map { !$0.isEmpty } ?? false
        if !hasTime || !facts.hasPlace {
            let which = !hasTime && !facts.hasPlace ? "when or where" : !hasTime ? "when" : "where"
            return "Your \(kind) does not say \(which) it was \(taken), so its sky cannot be shown."
        }
        if let captured = facts.capturedAtUTC, let start = UTCInstant.date(captured) {
            let moment = start.addingTimeInterval(readout.frameTimeSec)
            if let from = UTCInstant.date(ephemerisFrom), let until = UTCInstant.date(ephemerisUntil), !(moment >= from && moment < until) {
                return "Your \(kind) was \(taken) outside the years 1800 to 2050, the only years its sky can be worked out for, so its sky cannot be shown."
            }
        }
        return "No sky could be worked out for your \(kind)."
    }

    /// The counts the result shows beside the sentence: the predicted count when the result has one, never the observed
    /// (UIUX-starcount-READY F3: a result that is not calibrated has no verified sky to tell its stars by).
    public static func countsShown(_ readout: SolutionReadout) -> [(EvidenceClass, Int)] {
        [EvidenceClass.predicted].compactMap { evidence in
            let n = readout.counts[evidence] ?? 0
            return n > 0 ? (evidence, n) : nil
        }
    }
}
