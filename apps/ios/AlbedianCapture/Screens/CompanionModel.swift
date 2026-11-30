import AVFoundation
import AlbedianCaptureCore
import Foundation
import Observation
import UIKit

/// A photo the phone kept with its record (`CaptureStore`), as the camera wrote it.
struct KeptShot: Equatable {
    let photo: Data
    let contentType: PhotoContentType
    let recordWire: Data?
    let sha256: String
}

/// The approved iPhone moment "arriving and bringing a night" (UIUX-arrive-READY iPhone 1, 2, 5, 6, with
/// UIUX-credit, UIUX-connect and UIUX-unreachable), one screen at a time. Every state is what the camera, the store,
/// the connection or the laptop reported; nothing is counted or timed by the app itself.
@MainActor
@Observable
final class CompanionModel {
    enum Screen: Equatable {
        case home, credits, aim, holdStill, afterShot, pairing, waiting, stopped, result, kept

        /// Its place in the system's navigation stack (MOTION-READY-iphone section 1); nil for home, the root.
        var place: CompanionPlace? {
            switch self {
            case .home: nil
            case .credits: .credits
            case .kept: .kept
            case .aim, .holdStill, .afterShot: .capture
            case .pairing: .pairing
            case .waiting: .sent
            case .stopped, .result: .result
            }
        }
    }

    private(set) var screen: Screen = .home {
        didSet {
            path = CompanionPlace.path(path, to: screen.place)
            if screen.place == .capture { captureScreen = screen }
            if screen.place == .result { resultScreen = screen }
            // firstuse-connect-one: leaving Connect by any way ends Connect from Aim
            if screen != .pairing { connectingFromAim = false }
        }
    }
    /// The navigation stack's path: forward screens pushed, going back popped, by the system (MOTION-READY-iphone).
    private(set) var path: [CompanionPlace] = []
    /// The screen each shared place last showed, so a place below the top keeps what it showed.
    private(set) var captureScreen: Screen = .aim
    private(set) var resultScreen: Screen = .result

    /// The stack's own change of path: the back button and its swipe are hidden, so this keeps the path as the system has it.
    func navigated(to newPath: [CompanionPlace]) { path = newPath }
    private(set) var shot: KeptShot?
    /// Under the photo after a send the laptop did not answer (UIUX-unreachable).
    private(set) var unreachable = false
    private(set) var result: (readout: SolutionReadout, frame: StoredFrame, facts: AssetFacts)?
    /// The failed screen's sentence (UIUX-iphone-solve-READY, 3): the job's own, or the laptop's own words for a refusal.
    private(set) var stoppedSentence: String?
    /// What "Try again" on the failed screen does: the solve again, or the send again.
    private var retry: (sha256: String, address: LaptopAddress, solveOnly: Bool)?
    /// The text typed after "http://" on the connect screen; typing again brings the hint back.
    var typedAddress = "" { didSet { if typedAddress != oldValue { addressRefused = false } } }
    /// INTERIM (UIUX-iphone-connect-QUESTION, D11, for the owner's review): Connect was pressed with an address that is
    /// not on the local network, so nothing was sent and the hint gives way to one line.
    private(set) var addressRefused = false
    private(set) var cameraProblem: CameraSession.Failure?
    /// D8, INTERIM: the person refused the camera (or it is restricted), so aiming shows why in place of the preview.
    private(set) var cameraRefused = false
    /// camera-unusable-m1 (UIUX-iphone-cameraunusable-READY): the aim view's camera as the person meets it.
    private(set) var aimCamera: AimCamera = .live
    private var cameraWatch: [NSObjectProtocol] = []
    /// The page the Safari view shows, set only for a page `SafariViewGate` allows.
    var openPage: OutsidePageItem?

    let camera = CameraSession()
    private var recorder: SensorRecorder?
    private let store: CaptureStore
    /// Each capture's send state, kept across launches (task 9).
    private let ledger: SendLedger
    private let pairing: PairingKeeper
    private let uploads = UploadCoordinator()
    private let solver = SolveCoordinator()
    private var shooting = false
    /// The long exposure under way (mobile-7): its length as the device set it, when the camera began it, and the
    /// attitude then, for the second crosshair; a second tap stops, and the photo then in flight is not kept.
    private(set) var exposureSec: Double?
    private(set) var exposureBegan: Date?
    private(set) var startAttitude: PointingRecord.Quaternion?
    private var stopRequested = false
    /// D13, INTERIM (UIUX-iphone-kept-QUESTION): photos kept from earlier sessions and never sent, oldest first, and while
    /// they go, how many of them have been sent.
    private(set) var keptNotSent: [String] = []
    private(set) var keptSending: (sent: Int, total: Int)?
    private var keptMode = false
    /// Debug builds only: the stand-in's fixed time into the exposure, so its capture holds still.
    private(set) var standInElapsedSec: Double?

    init(pairing: PairingKeeper = PairingKeeper()) {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        store = CaptureStore(folder: support.appendingPathComponent("Captures"))
        ledger = SendLedger(folder: support.appendingPathComponent("Sends"))
        self.pairing = pairing
        typedAddress = pairing.kept.map { String($0.description.dropFirst(PairingKeeper.fixedScheme.count)) } ?? ""
        hasKeptLaptop = pairing.kept != nil
    }

    /// A send or its solve is under way: Send and Try again take no second press.
    var isBusy: Bool { uploads.isSending || solver.isSolving }

    /// firstuse-connect-one: Aim shows "Connect laptop" only while no laptop is kept. Observed (the keeper's store is
    /// not), so Aim draws the pill away the moment an address is kept.
    private(set) var hasKeptLaptop = false

    /// Every address the app keeps goes through here.
    private func keepLaptop(_ address: LaptopAddress) {
        pairing.keep(address)
        hasKeptLaptop = true
    }
    /// Connect was opened from Aim: its button asks the typed address's health route, and Back returns to Aim.
    private(set) var connectingFromAim = false
    private var checkingAddress = false

    /// The wait's row: the step the job is on, once a job has been read (UIUX-iphone-solve-READY, 1).
    var waitRow: WaitRow? {
        if case .running(let job)? = solver.state { return WaitRow.current(job) }
        return nil
    }

    /// The wait's row while the job waits its turn (D32, UIUX-iphone-queued-READY).
    var queuedRow: QueuedRow? {
        if case .running(let job)? = solver.state { return QueuedRow.current(job) }
        return nil
    }

    /// matching-row-elapsed-m: when the wait's row first showed its step in this job (`StepClock`), for the time passed
    /// in a timed row's count place (C19 item 1; Matching, UIUX-matching-row-NOTE).
    @ObservationIgnored private var stepClock = StepClock()
    private(set) var rowBegan: (stage: SolveJob.Stage, at: ContinuousClock.Instant)?

    private func noteRowBegan(_ state: SolveState) {
        guard case .running(let job) = state, let row = WaitRow.current(job) else { return }
        let at = stepClock.start(of: row.stage, jobId: job.id, now: .now)
        if rowBegan?.stage != row.stage || rowBegan?.at != at { rowBegan = (row.stage, at) }
    }

    // MARK: Moving between screens

    func showCredits() { screen = .credits }
    func showHome() { stopAiming(); screen = .home }

    func startAiming() {
        screen = .aim
        guard recorder == nil else { return }
        let place = CoreLocationSource()
        place.onCalibrationAsked = { [weak self] in self?.compassAskedAt = Date() }
        recorder = SensorRecorder(motion: CoreMotionSource(), place: place)
        recorder?.start(interface: .portrait)
        let access = AVCaptureDevice.authorizationStatus(for: .video)
        cameraRefused = access == .denied || access == .restricted
        guard !cameraRefused else { return cameraReported(.refused) }
        cameraProblem = camera.configure()
        cameraReported(Self.cameraEvent(cameraProblem))
        watchCamera()
        if cameraProblem == nil { camera.start() }
        startSky()
    }

    /// "Try again" on a camera that cannot be used: set it up and start it again; after an interruption, start it again,
    /// and it comes back when the system ends the interruption.
    func tryCameraAgain() {
        if case .interrupted = aimCamera { return camera.start() }
        cameraProblem = camera.configure()
        cameraReported(Self.cameraEvent(cameraProblem))
        if cameraProblem == nil { camera.start() }
    }

    private func cameraReported(_ event: CameraEvent?) {
        guard let event else { return }
        aimCamera = aimCamera.after(event)
    }

    /// What setting the camera up said, as the aim view's camera reads it.
    nonisolated static func cameraEvent(_ failure: CameraSession.Failure?) -> CameraEvent {
        switch failure {
        case nil: .configured
        case .noCamera?: .noCamera
        default: .notUsable
        }
    }

    /// Why the running session was interrupted (Apple's `AVCaptureSession.InterruptionReason`), or nil for a reason that
    /// leaves the camera as it is (the app in the background, the microphone).
    nonisolated static func cameraEvent(_ reason: AVCaptureSession.InterruptionReason?) -> CameraEvent? {
        switch reason {
        case .videoDeviceInUseByAnotherClient?, .videoDeviceNotAvailableWithMultipleForegroundApps?: .interruptedInUse
        case .videoDeviceNotAvailableDueToSystemPressure?: .interruptedBySystemPressure
        default: nil
        }
    }

    /// The session's interruptions and their ends, while aiming.
    private func watchCamera() {
        guard cameraWatch.isEmpty else { return }
        let center = NotificationCenter.default
        cameraWatch = [
            center.addObserver(forName: AVCaptureSession.wasInterruptedNotification, object: camera.session, queue: .main) { [weak self] note in
                let reason = (note.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int).flatMap(AVCaptureSession.InterruptionReason.init(rawValue:))
                let event = Self.cameraEvent(reason)
                MainActor.assumeIsolated { self?.cameraReported(event) }
            },
            center.addObserver(forName: AVCaptureSession.interruptionEndedNotification, object: camera.session, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.cameraReported(.interruptionEnded) }
            },
        ]
    }

    /// D8, INTERIM: the line under the aiming preview, what the photo's record would say of its place and heading now,
    /// with the sky the overlay is drawn for, from one read of the readings, once a frame (AUDIT-C's sweep, items 10, 11).
    func aimingNow() -> AimingNow {
        #if DEBUG
        if let standIn = standInAim { return AimingNow(line: nil, sky: standIn.sky) }
        #endif
        return recorder?.aimingNow(at: Date()) ?? AimingNow(line: nil, sky: nil)
    }

    // MARK: The aim overlay (mobile-5)

    /// The marks the kept laptop last predicted for the phone's time and place, every one `predicted`; none without a
    /// kept laptop, while the laptop cannot be reached, or while the record would hold no place or no heading.
    private(set) var skyMarks: [SkyMark] = []
    /// The capture coach's sky (D29): the same reply's predicted darkness and Moon; nil whenever the marks are none.
    private(set) var skyConditions: SkyConditions?
    /// When iOS last asked for a heading calibration while aiming.
    private(set) var compassAskedAt: Date?
    /// The heading accuracy the marks were asked with, for the line under the preview.
    private(set) var skyHeadingAccuracyDeg: Double?
    private var skyTask: Task<Void, Never>?

    /// While aiming, asks the kept laptop for the sky every `SkyContextRequest.refreshSec`, and at once when the place and
    /// heading first come; clears the marks whenever the place or heading goes, or the laptop does not answer.
    private func startSky() {
        skyTask?.cancel()
        skyMarks = []
        skyConditions = nil
        skyHeadingAccuracyDeg = nil
        guard let address = pairing.kept else { return }
        let client = SkyContextClient(address: address)
        skyTask = Task { @MainActor [weak self] in
            var askedAt: Date?
            while !Task.isCancelled {
                guard let self else { return }
                let now = Date()
                if let sky = self.aimingSkyNow() {
                    if askedAt.map({ now.timeIntervalSince($0) >= SkyContextRequest.refreshSec }) ?? true {
                        askedAt = now
                        let reply = await client.context(at: now, latDeg: sky.latDeg, lonDeg: sky.lonDeg)
                        guard !Task.isCancelled else { return }
                        let marks = reply.flatMap(SkyContextReader.marks)
                        self.skyMarks = marks ?? []
                        self.skyConditions = reply.flatMap(SkyConditions.read)
                        self.skyHeadingAccuracyDeg = marks == nil ? nil : sky.headingAccuracyDeg
                    }
                } else {
                    askedAt = nil
                    self.skyMarks = []
                    self.skyConditions = nil
                    self.skyHeadingAccuracyDeg = nil
                }
                try? await Task.sleep(for: .seconds(1))
            }
        }
    }

    private func stopAiming() {
        skyTask?.cancel()
        skyTask = nil
        skyMarks = []
        skyConditions = nil
        compassAskedAt = nil
        skyHeadingAccuracyDeg = nil
        recorder?.stop()
        recorder = nil
        cameraWatch.forEach(NotificationCenter.default.removeObserver)
        cameraWatch = []
        camera.stop()
    }

    /// Take again: back to aiming; the kept photo stays on the phone.
    func takeAgain() {
        uploads.reset()
        solver.reset()
        unreachable = false
        shot = nil
        startAiming()
    }

    func close() {
        uploads.reset()
        solver.reset()
        earlyTask?.cancel()
        laptopEarlyTask?.cancel()
        swapTask?.cancel()
        earlyPose = nil
        earlyMarks = []
        lockOnPass = nil
        lockOnSettled = false
        laptopEarly = nil
        laptopSwapOver = false
        laptopEarlyAsked = false
        hadWaitRow = false
        unreachable = false
        shot = nil
        result = nil
        showHome()
    }

    // MARK: The shot

    /// The capture button: one long exposure, with "Hold still" while it runs (arrive iPhone 4).
    func shoot() {
        guard !shooting, cameraProblem == nil, aimCamera.showsCaptureButton else { return }
        shooting = true
        stopRequested = false
        exposureSec = nil
        exposureBegan = nil
        startAttitude = nil
        screen = .holdStill
        camera.shootLong(began: { [weak self] seconds in
            Task { @MainActor in self?.began(seconds) }
        }, { [weak self] result in
            Task { @MainActor in self?.keep(result) }
        })
    }

    private func began(_ seconds: Double) {
        exposureSec = seconds
        exposureBegan = Date()
        startAttitude = currentAttitude
    }

    /// The second tap: back to aiming; the photo the camera is taking is not kept.
    func stopExposure() {
        stopRequested = true
        screen = .aim
    }

    /// The newest attitude Core Motion reported.
    var currentAttitude: PointingRecord.Quaternion? {
        #if DEBUG
        if let standIn = standInAim { return standIn.attitude }
        #endif
        return recorder?.status.lastSample?.quaternion
    }

    /// The field of view across the aiming preview.
    var previewFovDeg: Double? {
        #if DEBUG
        if let standIn = standInAim { return standIn.fovDeg }
        #endif
        return camera.previewAcrossFieldOfViewDeg
    }

    /// The place and heading the overlay is asked with, while a photo's record would hold both.
    private func aimingSkyNow() -> AimingSky? {
        #if DEBUG
        if let standIn = standInAim { return standIn.sky }
        #endif
        return recorder?.aimingSky(at: Date())
    }

    private func keep(_ result: Result<CameraSession.Shot, CameraSession.Failure>) {
        guard !stopRequested, case .success(let taken) = result else {
            shooting = false
            if screen == .holdStill { screen = .aim }
            return
        }
        let recorder = recorder
        let device = DeviceLabels(hardwareModel: CaptureCheckModel.hardwareModel(), systemVersion: UIDevice.current.systemVersion)
        let step = ShotRecordStep.build(photoBytes: taken.bytes, recorder: recorder, photoBootClockSec: taken.photoBootClockSec,
                                        photoDeviceClock: taken.photoDeviceClock, device: device, camera: taken.camera,
                                        exposureSec: taken.exposureSec)
        let wire: Data?
        switch step {
        case .couldNotWriteJSON:
            shooting = false
            screen = .aim
            return
        case .none: wire = nil
        case .wire(let bytes): wire = bytes
        }
        let store = store
        let photo = taken.bytes
        let type = taken.contentType
        Task { @MainActor [weak self] in
            let kept: StoredCapture? = await store.offMain { store in
                do throws(CaptureStoreFailure) { return try store.keep(photo: photo, contentType: type, recordWire: wire) } catch { return nil }
            }
            guard let self else { return }
            self.shooting = false
            guard let kept, !self.stopRequested else {
                if self.screen == .holdStill { self.screen = .aim }
                return
            }
            self.show(KeptShot(photo: photo, contentType: type, recordWire: wire, sha256: kept.sha256))
        }
    }

    private func show(_ kept: KeptShot) {
        stopAiming()
        shot = kept
        unreachable = false
        screen = .afterShot
    }

    // MARK: Sending, the solve and the result

    /// Send: straight to the kept laptop, or, the first time, the screen where the address is typed (UIUX-connect).
    func send() {
        guard let address = pairing.kept else {
            screen = .pairing
            return
        }
        send(to: address)
    }

    /// "Connect": the typed address, used for this send and kept once the send goes through.
    func useTypedAddress() {
        guard let address = PairingKeeper.address(typed: typedAddress) else {
            addressRefused = true
            return
        }
        if connectingFromAim { return checkFromAim(address) }
        if connectsForKept { return sendKept(to: address) }
        screen = .afterShot
        send(to: address)
    }

    func changeAddress() { screen = .pairing }

    /// scan-code-m (UIUX-phone-code-READY Q5): Apple's scanner over Connect, from "Scan code" until a code makes a
    /// pairing address or Back.
    var scanning = false

    func scanCode() { scanning = true }

    /// The codes the scanner read: the first whose text makes a pairing address closes the scanner, goes whole into the
    /// field and connects as Connect's press does (the bound, the health answer before anything is kept, the refused line
    /// with the address left in the field); any other code does nothing and the scanner goes on.
    func scanned(_ payloads: [String?]) {
        guard scanning, let text = ScanCode.firstFieldText(in: payloads) else { return }
        scanning = false
        typedAddress = text
        useTypedAddress()
    }

    /// Back over the scanner: Connect as it was.
    func closeScanner() { scanning = false }

    /// firstuse-connect-one: "Connect laptop" on Aim opens Connect.
    func connectFromAim() {
        connectingFromAim = true
        addressRefused = false
        screen = .pairing
    }

    /// From Aim, the typed address is asked once whether it is Albedian (`LaptopHealthClient`, a request that carries
    /// nothing personal); only on that answer is it kept, the sky asked of it and Aim shown again. Otherwise Connect stays
    /// with the refused line (the lead's ruling of 27 Nov 04:17).
    private func checkFromAim(_ address: LaptopAddress) {
        guard !checkingAddress else { return }
        checkingAddress = true
        addressRefused = false
        Task { @MainActor [weak self] in
            let isAlbedian = await LaptopHealthClient(address: address).isAlbedian()
            guard let self else { return }
            self.checkingAddress = false
            // Left Connect while it asked: nothing is kept
            guard self.connectingFromAim else { return }
            guard isAlbedian else {
                self.addressRefused = true
                return
            }
            self.keepLaptop(address)
            self.connectingFromAim = false
            self.screen = .aim
            self.startSky()
        }
    }

    /// "Open" on the result: the photo's reveal on the paired laptop's web app (mobile-4b).
    func openReveal() {
        guard let shot, let laptop = pairing.kept, let url = RevealPage.address(of: shot.sha256, on: laptop) else { return }
        show(url)
    }

    /// A Credits row's link.
    func openCredit(_ page: OutsidePage) { show(page.address) }

    private func show(_ url: URL) {
        guard SafariViewGate.permits(url, paired: pairing.kept) else { return }
        openPage = OutsidePageItem(url: url)
    }

    func back() {
        if connectingFromAim {
            connectingFromAim = false
            screen = .aim
            return
        }
        screen = shot == nil ? .home : .afterShot
    }

    private func send(to address: LaptopAddress) {
        guard let shot, !isBusy else { return }
        unreachable = false
        solver.reset()
        uploads.start(photo: shot.photo, contentType: shot.contentType, recordWire: shot.recordWire,
                      uploader: CaptureUploader(address: address)) { [weak self] last in
            guard let self else { return }
            self.ledger.record(last, for: shot.sha256)
            switch SendEnd.after(last) {
            case .solve(let sha256)?:
                self.keepLaptop(address)
                self.startSolve(sha256: sha256, address: address)
            case .unreachable?:
                self.unreachable = true
            case .notSent?:
                // A photo the laptop refused, in its own words, follows the failed screen; a refused record's sentence is
                // review question C9, so that one leaves the screen as it is
                if case .failed(.refused(.photo, _, let detail?)) = last {
                    // The laptop's reason as a sentence, by the approved rule (UIUX-iphone-cameraunusable-READY item 3)
                    self.stop(RefusalSentence.of(detail) ?? detail, sha256: shot.sha256, address: address, solveOnly: false)
                }
            case nil:
                break
            }
        }
    }

    /// D31 (UIUX-iphone-lockon-READY): the early pose from the shot's own pointing record, and the marks the kept laptop's
    /// sky context predicts for its moment and place, asked once when the solve starts; none without either.
    private(set) var earlyPose: EarlyPose?
    private(set) var earlyMarks: [SkyMark] = []
    /// D31 item 3: the calibrated solution the early rings travel to on the wait, and whether they have come to rest
    /// (the class change follows the travel).
    private(set) var lockOnPass: (readout: SolutionReadout, frame: StoredFrame)?
    /// lockon-m5: the early sky the laptop's running solve predicted (platform-10b), asked once when the job's record
    /// says it published one; while it is here the wait draws it instead of the phone's own projection.
    private(set) var laptopEarly: (sky: PredictedEarlySky, frame: StoredFrame)?
    private var laptopEarlyAsked = false
    private var hadWaitRow = false
    /// Whether early marks actually stand over the wait's photo (`D31` item 3, `UIUX-built-1756` 17:38 tag rule).
    var hasEarlyMarks: Bool {
        EarlyPose.hasDrawnMarks(laptopEarly: laptopEarly, pose: earlyPose, phoneMarks: earlyMarks, rowShown: hadWaitRow)
    }
    private(set) var lockOnSettled = false
    /// The laptop's early sky came `EarlyLine.swapWordsAfterSeconds` ago or more: the phone's rings have gone.
    private(set) var laptopSwapOver = false
    private var swapTask: Task<Void, Never>?
    private var earlyTask: Task<Void, Never>?
    private var laptopEarlyTask: Task<Void, Never>?

    private func startEarlySky(address: LaptopAddress) {
        earlyTask?.cancel()
        laptopEarlyTask?.cancel()
        swapTask?.cancel()
        earlyMarks = []
        lockOnPass = nil
        lockOnSettled = false
        laptopEarly = nil
        laptopSwapOver = false
        laptopEarlyAsked = false
        hadWaitRow = false
        earlyPose = shot?.recordWire.flatMap { EarlyPose.read(recordWire: $0) }
        guard let pose = earlyPose else { return }
        let client = SkyContextClient(address: address)
        earlyTask = Task { @MainActor [weak self] in
            let marks = await client.marks(at: pose.moment, latDeg: pose.latDeg, lonDeg: pose.lonDeg)
            guard !Task.isCancelled, let self else { return }
            self.earlyMarks = marks ?? []
        }
    }

    private func startSolve(sha256: String, address: LaptopAddress) {
        stoppedSentence = nil
        screen = .waiting
        startEarlySky(address: address)
        solver.start(sha256: sha256, client: SolveClient(address: address),
                     then: { [weak self] end in
                         if end.laptopTookTheAsk { self?.ledger.recordSolveTaken(sha256) }
                         self?.solved(end, sha256: sha256, address: address)
                     },
                     each: { [weak self] state in
                         // kept-solve-retry-one: the photo is done once the laptop took the ask for its solve
                         if state.laptopTookTheAsk { self?.ledger.recordSolveTaken(sha256) }
                         self?.noteRowBegan(state)
                         self?.watchEarlySky(state, sha256: sha256, address: address)
                     })
    }

    /// The first running record that names the predicted sky's time asks the laptop for that sky, once.
    private func watchEarlySky(_ state: SolveState, sha256: String, address: LaptopAddress) {
        guard case .running(let job) = state else { return }
        if WaitRow.current(job) != nil || QueuedRow.current(job) != nil { hadWaitRow = true }
        guard job.predictedSkyAtUTC != nil, !laptopEarlyAsked else { return }
        laptopEarlyAsked = true
        let client = SolveClient(address: address)
        laptopEarlyTask?.cancel()
        laptopEarlyTask = Task { @MainActor [weak self] in
            let early = await client.earlySky(jobId: job.id, sha256: sha256)
            guard !Task.isCancelled, let self, self.laptopEarlyAsked, self.lockOnPass == nil, let early else { return }
            self.laptopEarly = early
            // The swap's words change once the phone's rings have gone (EarlyLine.namedSource)
            self.swapTask = Task { @MainActor [weak self] in
                try? await Task.sleep(for: .seconds(EarlyLine.swapWordsAfterSeconds))
                guard !Task.isCancelled else { return }
                self?.laptopSwapOver = true
            }
        }
    }

    private func solved(_ end: SolveState, sha256: String, address: LaptopAddress) {
        earlyTask?.cancel()
        laptopEarlyTask?.cancel()
        switch end {
        case .solved(_, let readout, let frame, let facts):
            result = (readout, frame, facts)
            // D31 item 3: a calibrated solve with early rings drawn passes on the wait first (the travel, then the class
            // change at rest, MOTION-READY-iphone section 5), then the result; anything else goes straight there
            guard readout.status == .calibrated, readout.hasWCS, hasEarlyMarks else {
                screen = .result
                return
            }
            lockOnPass = (readout, frame)
            lockOnSettled = false
            // Under Reduce Motion nothing travels: the 0.27 s dissolve, then the result at once (MOTION's check, item 4)
            let reduced = UIAccessibility.isReduceMotionEnabled
            earlyTask = Task { @MainActor [weak self] in
                try? await Task.sleep(for: .seconds(reduced ? MotionStyle.reduceMotionSeconds : MotionStyle.frameIn.seconds))
                guard !Task.isCancelled, let self else { return }
                self.lockOnSettled = true
                if !reduced { try? await Task.sleep(for: .seconds(MotionStyle.colour.seconds)) }
                guard !Task.isCancelled, self.lockOnPass != nil else { return }
                self.screen = .result
            }
        case .failed(.networkError), .failed(.timedOut), .failed(.connectionClosed), .failed(.notThePairedPeer):
            unreachable = true
            screen = .afterShot
        case .failed(.jobDidNotSucceed(let job)):
            if let sentence = job.error { stop(sentence, sha256: sha256, address: address, solveOnly: true) } else { screen = .afterShot }
        case .failed(.refused(_, let detail?)):
            stop(detail, sha256: sha256, address: address, solveOnly: true)
        default:
            screen = .afterShot
        }
    }

    private func stop(_ sentence: String, sha256: String, address: LaptopAddress, solveOnly: Bool) {
        stoppedSentence = sentence
        retry = (sha256, address, solveOnly)
        screen = .stopped
    }

    /// "Try again" on the failed screen: the solve again for a job that failed, the send again for a refused photo.
    func tryAgainAfterStop() {
        guard let retry, !isBusy else { return }
        if retry.solveOnly { startSolve(sha256: retry.sha256, address: retry.address) } else { screen = .afterShot; send(to: retry.address) }
    }

    #if DEBUG
    /// `-AlbedianAimStandIn <latDeg> <lonDeg> <azDeg> <altDeg> <fovDeg>`: aiming with a phone held still toward that
    /// azimuth and altitude at that place, a heading of ±12 degrees (the record's own number) and that field of view, so
    /// the overlay can be seen in the simulator, which has no camera, motion or compass. A stand-in, never a reading.
    private(set) var standInAim: (attitude: PointingRecord.Quaternion, sky: AimingSky, fovDeg: Double)?
    #endif

    #if DEBUG
    /// `-AlbedianCoachStandIn moving` or `compass` (either or both): the capture coach as if the phone moved, or iOS asked
    /// for a heading calibration, which the simulator never does. A stand-in for captures, never a reading.
    private(set) var standInCoach: Set<String> = []
    #endif

    /// coach-predicted-tag-m version two: whether the aim screen's Predicted tag stands this frame, a leaving Moon or Sun
    /// line held to its last frame (`PredictedTagHold`); asked from the screen's frames, so the hold is not observed.
    @ObservationIgnored private var tagHold = PredictedTagHold()

    func predictedTagShows(marksPlaced: Bool, reduceMotion: Bool) -> Bool {
        tagHold.shows(marksPlaced: marksPlaced, lines: coachLines(), nowSec: ProcessInfo.processInfo.systemUptime,
                      leaveSec: PredictedTagHold.leaveSec(reduceMotion: reduceMotion))
    }

    /// The capture coach's lines now (D29): the compass while iOS's request stands (until a heading within the record's
    /// limit arrives after it), the Moon from the sky context, and steadiness from the last half second of motion.
    func coachLines() -> [CoachLine] {
        var compassAsked = false
        if let asked = compassAskedAt {
            let settled = recorder?.status.lastHeading.map {
                $0.timestamp > asked && $0.headingAccuracyDeg >= 0 && $0.headingAccuracyDeg <= PointingContract.headingAccuracyLimitDeg
            } ?? false
            compassAsked = !settled
        }
        var moving = CoachSteadiness.moving(recorder?.recentMotion(seconds: CoachSteadiness.windowSec) ?? [],
                                            exposureSec: camera.comingExposureSec, focalPx: camera.photoFocalPx)
        #if DEBUG
        compassAsked = compassAsked || standInCoach.contains("compass")
        moving = moving || standInCoach.contains("moving")
        #endif
        return Coach.lines(compassAsked: compassAsked, conditions: skyConditions, moving: moving)
    }

    #if DEBUG
    /// For simulator captures only (the simulator has no camera): `-AlbedianShotFile <path>` takes a photo file from the
    /// Mac as if the camera had written it, with no record, and opens the screen after the shot; `-AlbedianSendShot`
    /// then sends it. `-AlbedianOpen credits|pairing` opens that screen.
    func runFromLaunchArguments() {
        let args = ProcessInfo.processInfo.arguments
        // `-AlbedianSolveStored <sha256>` follows the solve of a file the kept laptop already holds (a clip sent there by
        // other means), so the runner's records of a clip's job can be seen through the phone's reader (mobile-9)
        if let index = args.firstIndex(of: "-AlbedianSolveStored"), args.indices.contains(index + 1), let laptop = pairing.kept,
           PhotoHash.isContractHash(args[index + 1]) {
            startSolve(sha256: args[index + 1], address: laptop)
            return
        }
        for (index, flag) in args.enumerated() where flag == "-AlbedianCoachStandIn" && args.indices.contains(index + 1) {
            standInCoach.insert(args[index + 1])
        }
        // `-AlbedianCameraStandIn noCamera|inUse|interruptedThenEnds`: the camera states the simulator cannot make
        // (camera-unusable-m1) on aiming, no sensors started; the last comes back 3 s after it was interrupted. A stand-in
        if let index = args.firstIndex(of: "-AlbedianCameraStandIn"), args.indices.contains(index + 1) {
            screen = .aim
            switch args[index + 1] {
            case "noCamera": cameraReported(.noCamera)
            case "inUse": cameraReported(.notUsable)
            default:
                cameraReported(.configured)
                cameraReported(.interruptedInUse)
                Task { @MainActor [weak self] in
                    try? await Task.sleep(for: .seconds(3))
                    self?.cameraReported(.interruptionEnded)
                }
            }
            return
        }
        if let index = args.firstIndex(of: "-AlbedianAimStandIn"), args.indices.contains(index + 5) {
            let n = args[(index + 1)...(index + 5)].compactMap(Double.init)
            if n.count == 5 {
                standInAim = (SkyProjection.uprightAttitude(towardAzDeg: n[2], pitchUpDeg: n[3]),
                              AimingSky(latDeg: n[0], lonDeg: n[1], headingAccuracyDeg: 12), n[4])
                screen = .aim
                startSky()
                // `-AlbedianSequence <photo path>` then plays the capture's two changes for a look at their motion
                // (MOTION-READY-iphone section 3): Hold still 3 s in, with the mockup's 1.1 s exposure, and after the shot
                // with that photo 2 s later; with `-AlbedianSequenceBack`, back to aiming 2 s after that, for the aim
                // view's coming back (aimexit-m2). A stand-in, never a capture
                if let at = args.firstIndex(of: "-AlbedianSequence"), args.indices.contains(at + 1),
                   let photo = FileManager.default.contents(atPath: args[at + 1]) {
                    let back = args.contains("-AlbedianSequenceBack")
                    Task { @MainActor [weak self] in
                        try? await Task.sleep(for: .seconds(3))
                        guard let self else { return }
                        self.exposureSec = 1.1
                        self.exposureBegan = Date()
                        self.screen = .holdStill
                        try? await Task.sleep(for: .seconds(2))
                        self.show(KeptShot(photo: photo, contentType: .jpeg, recordWire: nil, sha256: PhotoHash.sha256Hex(photo)))
                        guard back else { return }
                        try? await Task.sleep(for: .seconds(2))
                        // Take again as `takeAgain` does after `show(_:)` stopped aiming: back to aiming and the sky drawn
                        // again from nothing, with the stand-in's sky in place of the sensors `startAiming` would start
                        // (in the simulator they would ask for the place, and that prompt would cover the screen)
                        self.unreachable = false
                        self.shot = nil
                        self.screen = .aim
                        self.startSky()
                    }
                }
                return
            }
        }
        // The hold-still layout with the mockup's own numbers (1.1 s, 0.6 s in), for the owner's look at it in the
        // simulator, which has no camera: a stand-in, never a capture
        if args.contains("-AlbedianHoldStillLayout") {
            screen = .holdStill
            exposureSec = 1.1
            exposureBegan = Date()
            standInElapsedSec = 0.6
            return
        }
        // `-AlbedianScannedCode <text>`: Connect from Aim with the scanner open, handed that text as the scanner hands a
        // code's text over (scan-code-m), since the simulator has no scanner. A stand-in, never a reading
        if let index = args.firstIndex(of: "-AlbedianScannedCode"), args.indices.contains(index + 1) {
            connectFromAim()
            scanning = true
            scanned([args[index + 1]])
            return
        }
        if let index = args.firstIndex(of: "-AlbedianOpen"), args.indices.contains(index + 1) {
            screen = args[index + 1] == "credits" ? .credits : args[index + 1] == "pairing" ? .pairing : screen
        }
        // `-AlbedianKeepFile <path>` (any number of times) keeps a file from the Mac in the store as a capture the camera
        // could have written, with no record, so the kept photos can be seen in the simulator
        for (index, flag) in args.enumerated() where flag == "-AlbedianKeepFile" && args.indices.contains(index + 1) {
            guard let photo = FileManager.default.contents(atPath: args[index + 1]) else { continue }
            let name = args[index + 1].lowercased()
            let type: PhotoContentType = name.hasSuffix(".heic") ? .heic : name.hasSuffix(".png") ? .png : .jpeg
            do throws(CaptureStoreFailure) { _ = try store.keep(photo: photo, contentType: type, recordWire: nil) } catch {}
        }
        if args.contains("-AlbedianKeepFile") { refreshKept() }
        // The sending row's layout with the mockup's own numbers (1 of 3), for the owner's look at it: on the Mac's own
        // loopback the photos go too fast to see it. A stand-in, never a send
        if args.contains("-AlbedianKeptSendingLayout"), let path = args.firstIndex(of: "-AlbedianShotFile").map({ args[$0 + 1] }),
           let photo = FileManager.default.contents(atPath: path) {
            shot = KeptShot(photo: photo, contentType: .jpeg, recordWire: nil, sha256: PhotoHash.sha256Hex(photo))
            keptSending = (1, 3)
            screen = .kept
            return
        }
        // `-AlbedianTypeAddress <text>` types into the connect screen's field and presses Connect, as a person would
        if let index = args.firstIndex(of: "-AlbedianTypeAddress"), args.indices.contains(index + 1) {
            typedAddress = args[index + 1]
            useTypedAddress()
        }
        guard let index = args.firstIndex(of: "-AlbedianShotFile"), args.indices.contains(index + 1),
              let photo = FileManager.default.contents(atPath: args[index + 1]) else { return }
        let name = args[index + 1].lowercased()
        let type: PhotoContentType = name.hasSuffix(".heic") ? .heic : name.hasSuffix(".png") ? .png : .jpeg
        // `-AlbedianShotRecord <path>`: a pointing record's wire form sent beside the shot, for simulator captures of D31
        let record = args.firstIndex(of: "-AlbedianShotRecord").flatMap { args.indices.contains($0 + 1) ? args[$0 + 1] : nil }
            .flatMap { FileManager.default.contents(atPath: $0) }
        show(KeptShot(photo: photo, contentType: type, recordWire: record, sha256: PhotoHash.sha256Hex(photo)))
        if args.contains("-AlbedianSendShot") { send() }
    }
    #endif
}

// MARK: D13, INTERIM: photos kept from earlier sessions and never sent

extension CompanionModel {
    /// Reads which kept photos the laptop is not known to hold, oldest first (`CaptureStore.keptOldestFirst`, `SendLedger`).
    func refreshKept() {
        let store = store
        let ledger = ledger
        Task { @MainActor [weak self] in
            let hashes: [String] = await store.offMain { store in
                do throws(CaptureStoreError) { return ledger.notSent(among: try store.keptOldestFirst().map(\.sha256)) } catch { return [] }
            }
            self?.keptNotSent = hashes
        }
    }

    /// The home's pill: the after-the-shot screen on the oldest kept photo.
    func openKept() {
        guard let oldest = keptNotSent.first, let kept = load(oldest) else { return }
        shot = kept
        unreachable = false
        keptSending = nil
        screen = .kept
    }

    /// Send: every kept photo, oldest first, to the kept laptop; the first time, the connect screen first.
    func sendKept() {
        guard keptSending == nil, !isBusy else { return }
        guard let address = pairing.kept else {
            keptMode = true
            screen = .pairing
            return
        }
        sendKept(to: address)
    }

    func sendKept(to address: LaptopAddress) {
        keptMode = false
        screen = .kept
        let queue = keptNotSent
        keptSending = (0, queue.count)
        let uploader = CaptureUploader(address: address)
        let solver = SolveClient(address: address)
        Task { @MainActor [weak self] in
            guard let self else { return }
            // kept-send-solves-one (DECIDED-BY-LEAD 24 Nov 18:28): each photo that goes has its solve asked for once, without
            // waiting, so its result waits on the laptop where Open leads; nothing new on these screens.
            // kept-solve-retry-one (DECIDED-BY-LEAD 24 Nov 18:54): a photo is done only once the laptop took its ask; else
            // it stays counted, and the next counted send asks again without sending the photo again
            var lastTried: KeptShot?
            let end = await KeptSend.run(queue, held: { self.ledger.state(of: $0) == .stored }, send: { sha in
                guard let kept = self.load(sha) else { return nil }
                lastTried = kept
                let last = await uploader.send(photo: kept.photo, contentType: kept.contentType, recordWire: kept.recordWire) { _ in }
                self.ledger.record(last, for: sha)
                if case .solve? = SendEnd.after(last) { self.keepLaptop(address) }
                return last
            }, startSolve: { sha in
                guard case .success = await solver.start(sha256: sha) else { return false }
                self.ledger.recordSolveTaken(sha)
                return true
            }, progress: { done in self.keptSending = (done, queue.count) })
            self.keptSending = nil
            switch end {
            case .allTried:
                self.refreshKept()
                self.showHome()
            case .stopped(let sha256, let last):
                self.shot = lastTried
                if case .unreachable? = SendEnd.after(last) {
                    // The approved "Can't reach the laptop" on the photo that did not go; it stays kept
                    self.unreachable = true
                    self.screen = .afterShot
                } else if case .failed(.refused(.photo, _, let detail?)) = last {
                    self.stop(RefusalSentence.of(detail) ?? detail, sha256: sha256, address: address, solveOnly: false)
                } else {
                    self.screen = .afterShot
                }
            }
        }
    }

    /// Whether the connect screen was opened by the kept photos' Send.
    var connectsForKept: Bool { keptMode }

    private func load(_ sha256: String) -> KeptShot? {
        do throws(CaptureStoreError) {
            let kept = try store.load(sha256)
            return KeptShot(photo: kept.photo, contentType: kept.contentType, recordWire: kept.recordWire, sha256: sha256)
        } catch {
            return nil
        }
    }
}
