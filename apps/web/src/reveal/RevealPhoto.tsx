import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { alignReadout, alignStartWords, alignTargets, personAlignmentOf, placedAtPose, startPose, type AlignedFrom, type AlignPose, type AlignStart } from './alignPose.js';
import { ALIGN_RING_PX, AlignLayer, StillAlignMarks } from './AlignLayer.js';
import { PhoneAligningBlock } from './PhoneAligning.js';
import { EARLY_SOURCE_WORDS, earlyPoseOf, type EarlyPose, type PlacedTarget } from './earlyPose.js';
import { lockOnPlan } from './lockOn.js';
import { MeasuredHandOver, sameDetection, type MeasuredMark } from './MeasuredMarks.js';
import type { MediaVariant, ObservationSolution, PersonAlignment } from '@albedian/contracts';
import { answerFindings, DISCLOSURES, hasVerifiedWcs, NOTE_LITTLE_GRAIN_PHOTO, orientedSize, type CelestialFinding, type ObservationSession, type SampleNight } from '@albedian/contracts';
import { deepSkyRowOf, isDeepSky, useDeepSkyTable, type DeepSkySymbol } from './deepSky.js';
import { readRestorations, restoredSource, saveFromServer, variantExportUrl, type StoredRestoration } from '../services/apiClient.js';
import { drawableVersion, standsAlone, useFirstNeedCopies } from './firstNeedCopies.js';
import { getMarkerVisualSpec, MOTION_TOKENS, resolveMotionTokens } from '@albedian/design-system';
import { blockLeaveMs, linesLeaveMs, reducedMotion, useLeaving, useWordsSwap } from '../hooks/useLeaving.js';
import { useEasedFade } from '../hooks/useEasedFade.js';
import { EvidenceTag, LookIcon, Logo, MainAction, SecondAction } from '../look/index.js';
import { SIDE_FADE } from '../components/SourcePhotoStage.js';
import { compareOpenAt, RestoreCompare, RestorePhoneFoot, RestorePhoneStopped, RestorePhoneWait, RestoreSteps, RestoreVersionRow, RestoreVersions, RestoreWhy } from './RestoreParts.js';
import type { Restoration } from './restoration.js';
import { sessionPhotoRect, useViewportSize } from '../components/sourcePhotoRect.js';
import { PhotoCorners } from './PhotoCorners.js';
import { leaderPath, markArrivalRanks, projectRevealFindings, revealMarks, type RevealMark } from './revealMarks.js';
import { revealMarksName, useMarkGroup } from './markKeys.js';
import { StarCard } from './StarCard.js';
import { AnswerPanel, type ShownAnswer } from './AnswerPanel.js';
import { RealSkyLayer, prepareRealSky, realSkyShadeImage, realSkyShadeMask } from './RealSkyLayer.js';
import { FlightStarsLayer } from '../spatial/flight/FlightStarsLayer.js';
import { arrivalShiftOf } from '../spatial/flight/arrival.js';
import { prepareFlight } from '../spatial/flight/prepareFlight.js';
import { FLIGHT_MILKY_WAY_LINE, flightSkyLineOf } from '../spatial/sky/flightMilkyWay.js';
import { CraftPicker, DetailsCircle, DetailsSheet, PhoneTagRow, PilotTrip } from '../spatial/flight/PilotPieces.js';
import { phoneCraftFraming } from '../spatial/flight/craftScene.js';
import { CRAFT_PICKER_FOOT, craftSpeedSource } from '../spatial/flight/pilotReadout.js';
import { FlightClock } from '../spatial/flight/pilotReadout.js';
import { craftFromSearch, type Craft } from '../spatial/flight/crafts.js';
import { SUIT_READOUT_CORNER, suitReadoutClasses, type SuitReadoutShown } from '../spatial/flight/suitReadout.js';
import { noDistanceSentence } from '../spatial/flight/flightRings.js';
import { coneDrawable, coneGeometryOf, coneLines } from '../spatial/flight/coneView.js';
import { ConeReadout, FlightPills } from '../spatial/flight/ConePieces.js';
import { phoneSteerLine, restHintLine, steerLines, steeringSpeedLine } from '../spatial/flight/steering.js';
import { CameraFlightSpeedLine } from '../spatial/flight/CameraFlightSpeedLine.js';
import { readoutDistance } from '../spatial/flight/nearStar.js';
import { placeFinding } from '../spatial/flight/flightFrame.js';
import { isSideways, phoneMarkRect, phoneSlotIn, phoneSlotRect } from './phoneSlot.js';
import { phonePillsFit } from './phonePillsRow.js';
import { cardMarkShift, coveredBySidewaysCard, sidewaysCardBox } from './cardMark.js';
import { hintChoice, markRingPx, pressedMark, type Box, type DrawnRing, type HintChoice, type HintPlace } from './markPress.js';
import { useNamesReadAhead } from './namesAhead.js';
import { NAME_MEASURE_STYLE, useNameWidth } from './useNameWidth.js';
import { PhoneAlignRefused, PhoneNoMatch } from './PhoneNoMatch.js';
import { StatusDaySun, StatusWarnItem, isDaylightSunWarning } from './StatusWarning.js';
import { ColumnCaret } from './ColumnCaret.js';

/** How long Real sky takes to dissolve in or out: the motion record's view change (reveal.css .real-sky). */
export const REAL_SKY_FADE_MS = MOTION_TOKENS.viewMs;
/** reduce-motion-start-one: the flight's sky comes in over the photo on the record's one dissolve (270 ms ease-in-out). */
const REDUCED_START_DISSOLVE = 'opacity var(--look-mo-dur-dissolve) var(--look-mo-ease-dissolve)';
/** The star card's lines, top to foot (motion.css staggers them): top, name, sub, numbers, source, actions, notes. */
const STAR_CARD_LINES = 7;
// How long the reveal is arriving: its marks' span, then the status, In this photo and Ask out loud, 20 ms apart (the
// motion record). While it is, the status waits for the marks; after, a view change brings it in at the words' delay.
/**
 * The mark the first hint stands beside (UIUX-first-use-wow-READY.md item two): the brightest named matched star; never a
 * predicted ring, an unnamed star or a deep-sky symbol.
 */
export function pressHintMarkOf(marks: readonly RevealMark[]): RevealMark | null {
  return pressHintCandidatesOf(marks)[0] ?? null;
}

/**
 * The marks the first hint may stand beside, brightest first (press-hint-in-slot-one, UIUX-first-use-wow-READY.md point
 * 5): the drawn named matched stars; never a predicted ring, an unnamed star or a deep-sky symbol.
 */
export function pressHintCandidatesOf(marks: readonly RevealMark[]): RevealMark[] {
  return [...marks]
    .filter((mark) => mark.kind === 'catalog' && mark.name !== null && mark.deepSky === null)
    .sort((a, b) => (a.finding.catalogRef?.apparentMagnitude ?? 99) - (b.finding.catalogRef?.apparentMagnitude ?? 99));
}

/** The words on the screen the first hint keeps clear of (point 6): the photo's credit, the status lines, the legend. */
const HINT_WORDS = '[data-testid="sample-credit"], [data-testid="reveal-status"] p, [data-testid="reveal-legend"]';

/** The first-use hint's class in each of its places (reveal.css; hint-place-one). */
const HINT_CLASS: Readonly<Record<HintPlace, string>> = {
  right: 'reveal-hint',
  left: 'reveal-hint is-left',
  under: 'reveal-hint is-under',
  over: 'reveal-hint is-over',
};

/**
 * How far a mark's drawing reaches from its centre: its own ring as MarkGlyph draws it (markRingPx) and any may-be-off
 * ring around it (mark-press-nearest-one: the hint keeps clear of these).
 */
function drawnRingOf(mark: RevealMark, phone: boolean): DrawnRing {
  const glyph = markRingPx(mark, phone);
  return { xPx: mark.xPx, yPx: mark.yPx, rPx: Math.max(glyph, mark.uncertaintyPx === null ? 0 : mark.uncertaintyPx + 1) };
}

/** The first-use hints, each kept on the device once used (UIUX-first-use-wow-READY.md: never back once used). */
const PRESS_HINT_KEY = 'albedian.hint.pressStar';
const DRAG_HINT_KEY = 'albedian.hint.dragLook';
function readHint(key: string): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(key) === 'used';
  } catch {
    return false;
  }
}
function keepHint(key: string): void {
  try {
    window.localStorage.setItem(key, 'used');
  } catch {
    // A browser that keeps nothing shows the hint again next time; nothing else depends on it
  }
}

export const REVEAL_ARRIVAL_MS = MOTION_TOKENS.marksSpanMs + MOTION_TOKENS.wordsInDelayMs + MOTION_TOKENS.wordsInMs + 2 * MOTION_TOKENS.staggerMs;
/** The arrival that locks on (D25): the travel, the matched marks' colour at rest, then the words as after the marks. */
export const LOCK_ON_ARRIVAL_MS = MOTION_TOKENS.frameInMs + MOTION_TOKENS.colourMs + MOTION_TOKENS.wordsInDelayMs + MOTION_TOKENS.wordsInMs + 2 * MOTION_TOKENS.staggerMs;

/** How near the status column may come to In this photo before the legend gives way (refusedwrap-1, decided 20:44 on 22 Nov). */
const LEGEND_CLEAR_PX = 24;
/**
 * Top of .reveal-card.is-phone in CSS px in a window this tall (reveal.css; phone-card-foot-one): the card stands 30 px
 * above the window's foot, 345 high, up to the room under the top bar at 118; 469 in 844. Marks below it sit behind the
 * open phone card.
 */
export function phoneCardTopPx(viewportHeightPx: number): number {
  return Math.max(118, viewportHeightPx - 30 - 345);
}

/**
 * Under the photo at phone width: the catalog matched count large with its tag, then the others with theirs; an answer
 * takes their place (ask, approved, iPhone; #p-answer). In the estimate's block (tag place A) the same row, in its flow;
 * there, with a star picked, it goes from view but keeps its room (item D), so the tag above it holds its place.
 */
const PhoneCounts: React.FC<{ counts: ReturnType<typeof evidenceCounts>; hidden?: boolean }> = ({ counts, hidden = false }) => (
  <div className="reveal-phone-counts" data-testid="reveal-legend" style={hidden ? { visibility: 'hidden' } : undefined}>
    {counts
      .filter((row) => row.evidenceClass === 'catalog_matched')
      .map((row) => (
        <p key={row.evidenceClass} className="reveal-phone-counts__big">
          <b>{row.text}</b>
          <EvidenceTag evidenceClass={row.evidenceClass} />
        </p>
      ))}
    {/* star-count-web-one (UIUX-starcount-READY.md F1): the second row is not drawn when nothing is left in it */}
    {counts.some((row) => row.evidenceClass !== 'catalog_matched') && (
      <p className="reveal-phone-counts__more">
        {counts
          .filter((row) => row.evidenceClass !== 'catalog_matched')
          .map((row) => (
            <span key={row.evidenceClass} className="reveal-phone-counts__item">
              <b>{row.text}</b>
              <EvidenceTag evidenceClass={row.evidenceClass} />
            </span>
          ))}
      </p>
    )}
  </div>
);

/** The part of a frame on screen inside the viewport (align-zoom-1's cut on the laptop). */
function clippedToView(frame: { leftPx: number; topPx: number; widthPx: number; heightPx: number }, viewW: number, viewH: number) {
  const leftPx = Math.max(0, frame.leftPx);
  const topPx = Math.max(0, frame.topPx);
  return {
    leftPx,
    topPx,
    widthPx: Math.max(0, Math.min(viewW, frame.leftPx + frame.widthPx) - leftPx),
    heightPx: Math.max(0, Math.min(viewH, frame.topPx + frame.heightPx) - topPx),
  };
}

/** When the last lock-on mark has gone: a travelling one after its travel and colour, a leaving one after frame out. */
function lockOnMarksEndMs(plan: { travelling: readonly unknown[]; leaving: readonly unknown[] }, reduce: boolean): number {
  const motion = resolveMotionTokens(reduce);
  if (plan.travelling.length > 0) return reduce ? motion.dissolveMs : motion.frameInMs + motion.colourMs;
  return plan.leaving.length > 0 ? motion.frameOutMs : 0;
}

/** One early mark of the lock-on: its ring at the point, its name beside it as the working screen drew it. */
const LockOnMark: React.FC<{ className: string; xPx: number; yPx: number; name: string | null; nameOnLeft: boolean; dxPx?: number; dyPx?: number }> = ({ className, xPx, yPx, name, nameOnLeft, dxPx, dyPx }) => (
  <div
    className={className}
    style={{ left: `${xPx}px`, top: `${yPx}px`, width: 0, height: 0, ...(dxPx === undefined ? {} : { '--lock-dx': `${dxPx}px`, '--lock-dy': `${dyPx}px` }) } as React.CSSProperties}
  >
    <svg className="align-layer__rings" aria-hidden="true" focusable="false">
      <circle cx={0} cy={0} r={ALIGN_RING_PX} />
    </svg>
    {name !== null && (
      <span className={nameOnLeft ? 'align-layer__name is-left' : 'align-layer__name'} style={nameOnLeft ? { right: `${ALIGN_RING_PX + 6}px`, top: 0 } : { left: `${ALIGN_RING_PX + 6}px`, top: 0 }}>
        {name}
      </span>
    )}
  </div>
);

/** The phone readout's foot, from the window's bottom (D30 item 2: anchored by its foot so it grows upward). */
const PHONE_READOUT_FOOT_PX = 148;

/**
 * There on the laptop, in the flight through the stars (D27, UIUX-flight-READY.md item 4), word for word and in order:
 * the spec's sentence, the stars' line, the rings' line, the no-distance count when any, the dimmed panorama's credit.
 * The cone view (cone-1) keeps the first two: no rings and no panorama are drawn there.
 */
const FLIGHT_LINES = {
  spec: 'Drawn or computed by the app; not measured in the source recording.',
  stars: 'Stars at their Bailer-Jones (2021) or Hipparcos 2007 distances, as bright as they would look from here.',
  milkyWay: FLIGHT_MILKY_WAY_LINE,
} as const;

/** The flight's rings line, naming the photo as a person reads it (sample-reveal-one: "the sample photo" on a sample). */
const ringsLine = (photo: PhotoNames) => `Rings: the stars ${photo.the} matched.`;
/** Real sky's sentence (reveal, approved): ESO's photograph placed through the solve, with the solve's residual. */
const realSkySentence = (residualArcmin: number, photo: PhotoNames = OWN_PHOTO) =>
  `ESO's photograph of this part of the sky, placed by ${photo.the}'s solve to within ${residualArcmin}′. Not light your camera recorded.`;
/** realsky-points-one (DECIDED-BY-LEAD 20:37): Real sky's sentence while it draws the glow with the catalog's stars. */
const realSkyPointsSentence = (residualArcmin: number, photo: PhotoNames = OWN_PHOTO) =>
  `ESO/S. Brunier's photograph with its own stars removed, and the Gaia and Hipparcos stars at their catalog places, placed by ${photo.the}'s solve to within ${residualArcmin}′. Not light your camera recorded.`;

/** The card's caution for a target whose catalog row gives no distance (13:03), in the readout's numbers' place (20:05). */
const NO_DISTANCE_LINE = 'Its catalog row gives no distance, so none is shown.';
import { realSkyResidualArcmin } from './realSkyGrid.js';
import { threeFigures, type FlightReadout } from './flightView.js';

/** The camera's own distance in the view's own word (flight-readout-nodistance-one), in the readout's three figures. */
const yourViewLine = (fromEarthLy: number): string => `Your view is ${threeFigures(readoutDistance(fromEarthLy).value)} ${readoutDistance(fromEarthLy).unit} from Earth.`;
import { evidenceCounts, firstSentenceOf, revealStatus } from './revealStatus.js';
import { blockBoxOf, useKeepClear } from './keepClear.js';
import { OWN_PHOTO, photoNames, type PhotoNames } from './sampleWords.js';
import { turnedImageStyle, useDrawnPhoto } from './drawnPhoto.js';
import '../styles/look-tokens.css';
import '../styles/look.css';
import '../styles/reveal.css';

export interface RevealPhotoProps {
  session: ObservationSession;
  /** The photo's restoration (D10): Restore while idle, its steps while it works, the compare once done. */
  restoration?: Restoration;
  /** Restore, or Try again after a stopped restoration. */
  onRestore?: () => void;
  /** Cancel, while the restoration works. */
  onCancelRestore?: () => Promise<unknown> | void;
  /** Told whenever Line it up yourself (D24) starts or ends, so the phone's close circle (the viewport's) can cancel it. */
  onAligningChange?: (active: boolean) => void;
  /** Told the restored version the compare shows, or null, so the session holds what is on screen (voice-restore-one). */
  onShownRestoration?: (variant: MediaVariant | null) => void;
  /**
   * Told the row pressed under Download, or null once it is let go on the recording, so the session's active variant
   * is the version pressed and the moment saved on leaving carries it (checkpoint-version-one).
   */
  onPickVersion?: (id: string | null) => void;
  /**
   * Told whenever the phone's restoration takes or frees the foot (its compare's Download, or its wait's Cancel), so
   * Ask out loud gives way to it.
   */
  onPhoneFootChange?: (taken: boolean) => void;
  /** Changed to cancel an alignment from outside: the phone's close circle while aligning. */
  cancelAligningToken?: number;
  /**
   * Changed at each press of the dim 3D pill (pill-says-why-one, UIUX-judge-walk-NOTE.md C1): the press hint stands
   * again in its own place reading "Press a star to fly to it in 3D.", whatever its used flag, until the next press.
   */
  threeDAsk?: number;
  /** Told whether the press hint has a star to stand beside now, so the 3D pill takes a press only where it can answer. */
  onPressHintReady?: (ready: boolean) => void;
  /**
   * keys-card-flight-one (the lead's ruling 08:33, (b)): told, while the flight flies on the laptop, the star it flies to
   * (null in free flight) and whether it stands at the star's floor, so the keys card says what the flight's keys do
   * there; null elsewhere.
   */
  onFlightKeys?: (flight: { starName: string | null; atFloor: boolean } | null) => void;
  /** Solve from here (D24 step 2): the person's alignment, sent as the solve's body, the pose and where it started. */
  onSolveFromHere?: (alignment: PersonAlignment, pose: AlignPose, from: AlignStart) => void;
  /** The alignment a solve was last sent from for this upload (D24 steps 4 and 5): kept after a refusal, named on a match. */
  alignedFrom?: AlignedFrom | null;
  /**
   * The sky the solve predicted from an early pose while it ran (the lock-on, D25), kept after the job ended: on the
   * laptop its marks travel to the solve's places on the first arrival once the check passed, and stay still and amber
   * at the early pose when it was refused.
   */
  lockOnSky?: ObservationSolution | null;
  /** The wait's measured marks as they stood when the solve ended (wait-measured-one, M4 and M5): handed over in place. */
  measuredHandOver?: readonly MeasuredMark[] | null;
  /**
   * The rings a Solve from here was sent from, for that upload: its job's early marks (UIUX-lockon-READY.md item 1,
   * "Placed from your alignment"), which lock on in place of any earlier served sky when that solve matches (item 2).
   */
  lockOnAligned?: { sha256: string; marks: readonly PlacedTarget[] } | null;
  /** A clip's playing original on the stage: the parent of D34's one clock when its restoration is compared. */
  clipVideo?: HTMLVideoElement | null;
  onSelectFinding: (findingId: string, pointerCoords?: { xPx: number; yPx: number }) => void;
  /** The logo, pressed: back to the home. */
  onHome: () => void;
  /** No corners and no marks: the browser turned the photo differently from its tag, so their places would be wrong. */
  frameMismatch?: boolean;
  /** Original pixels is pressed (original, decided 2026-11-12): no corners and no marks; the words and the card stay. */
  originalPixels?: boolean;
  onToggleOriginalPixels?: () => void;
  /** Go there on the picked star's card. */
  onGoThere?: (findingId: string) => void;
  /** The card's close button, Esc, or a tap on empty sky. */
  onCloseCard?: () => void;
  /** "Show predicted sky" on a reveal no star was matched on (no-match reveal, approved 2026-11-18). */
  onShowPredictedSky?: () => void;
  /** The answer to the last question, in the card's place, with the star it is about lit (ask, approved 2026-11-12). */
  answer?: ShownAnswer | null;
  onCloseAnswer?: () => void;
  /** Real sky is shown: the panorama through the solve over the photo's frame, its status the Simulated tag and sentence. */
  realSky?: boolean;
  /** There, after Go there: the readout from the flight's own distances, in the card's place (fly, approved 2026-11-12). */
  flight?: FlightReadout | null;
  /** Back to Moment pressed: on the laptop the readout leaves on words out while the flight flies back (the motion record). */
  returning?: boolean;
  /** Whether the frame's corners are drawn: a clip filling the width has none (INTERIM: UIUX-clip-QUESTION.md). */
  corners?: boolean;
  /** The sample night shown (sample-reveal-one, UIUX-sample-reveal-READY.md item 2): its photo named "the sample photo". */
  sample?: SampleNight | null;
  /** pilot-1f (D26 item 6): flying on one's own after "Fly on your own", with no star ahead. */
  freeFlight?: boolean;
  /** D30 item 6: on the phone the person steers (a drag on the sky took the camera; Autopilot in the ask bar gives it back). */
  phoneSteering?: boolean;
  /** On the phone, told when a drag on the sky takes the steering. */
  onPhoneSteer?: () => void;
  /** On the phone, told when the steering must end without Autopilot (your photo's view opened). */
  onEndPhoneSteer?: () => void;
  /** A press on the sky during free flight hands the camera back: the flight ends. */
  onEndFreeFlight?: () => void;
  /** At phone width (reveal, approved, iPhone 1): smaller marks, the counts under the photo, no logo, status or corners. */
  phone?: boolean;
  viewportWidthPx?: number;
  viewportHeightPx?: number;
}

const MARK_CLASS: Readonly<Record<RevealMark['kind'], string>> = {
  catalog: 'reveal-mark is-catalog',
  predicted: 'reveal-mark is-predicted',
};

/**
 * A deep-sky object's symbol by its type (D23, copied from build.mjs's symbol()), 12 px across: every outline dashed
 * 2.6 2.4, the cross and ticks solid.
 */
const DEEP_SKY_DASH = '2.6 2.4';
const DeepSkyGlyph: React.FC<{ symbol: DeepSkySymbol }> = ({ symbol }) =>
  symbol === 'globular' ? (
    <>
      <circle r="6" strokeDasharray={DEEP_SKY_DASH} />
      <path d="M-6 0H6M0 -6V6" />
    </>
  ) : symbol === 'cluster_nebula' ? (
    <>
      <rect x="-6" y="-6" width="12" height="12" strokeDasharray={DEEP_SKY_DASH} />
      <circle r="4.8" strokeDasharray={DEEP_SKY_DASH} />
    </>
  ) : symbol === 'planetary' ? (
    <>
      <circle r="6" strokeDasharray={DEEP_SKY_DASH} />
      <path d="M-10.5 0H-6M6 0H10.5M0 -10.5V-6M0 6V10.5" />
    </>
  ) : symbol === 'galaxy' ? (
    <ellipse rx="3" ry="6" strokeDasharray={DEEP_SKY_DASH} />
  ) : (
    <circle r="6" strokeDasharray={DEEP_SKY_DASH} />
  );

/**
 * A mark's drawing, in a box centred on the star: the approved page's rings and ticks, sized as it sizes them. The
 * picked look is a star's (the reveal record); a predicted object keeps its dashed ring when picked, so the mark never
 * stops saying it is predicted (the auditor's verdict on unit-1d; its picked look is the design lane's to give).
 */
const MarkGlyph: React.FC<{ mark: RevealMark; phone?: boolean }> = ({ mark, phone = false }) => (
  <svg className="reveal-mark__glyph" viewBox="-24 -24 48 48" aria-hidden="true" focusable="false">
    {mark.picked && mark.kind === 'catalog' ? (
      <>
        <circle className="reveal-mark__halo" r="22" />
        <circle r="10" />
        <path d="M0 -18V-13M0 13V18M-18 0H-13M13 0H18" />
      </>
    ) : mark.kind === 'catalog' && phone ? (
      // At phone width the ring is 4.5 with its ticks from 7.5 to 9 (reveal, approved, iPhone 1; #rbp-photo)
      <>
        <circle r="4.5" />
        <path d="M0 -9V-7.5M0 7.5V9M-9 0H-7.5M7.5 0H9" />
      </>
    ) : mark.kind === 'catalog' ? (
      <>
        <circle r="6" />
        <path d="M0 -12V-9M0 9V12M-12 0H-9M9 0H12" />
      </>
    ) : mark.deepSky !== null && !mark.picked ? (
      <DeepSkyGlyph symbol={mark.deepSky} />
    ) : mark.picked ? (
      // A picked predicted object (INTERIM: UIUX-predicted-pick-QUESTION.md): its dashed ring enlarged, with an outer ring
      <>
        <circle className="reveal-mark__halo" r="22" />
        <circle r="10" strokeDasharray="2.8 2.6" />
      </>
    ) : (
      <circle r="7" strokeDasharray="2.8 2.6" />
    )}
  </svg>
);

/** No restorations listed yet: one array, so the versions read from it keep their identity between renders. */
const NO_VERSIONS: readonly StoredRestoration[] = [];

/**
 * The reveal's "your photo" on the laptop (reveal, approved 2026-11-12): over the photo, which SourcePhotoStage draws
 * under it, the viewfinder corners at its exact frame and a mark on each catalog matched star; top left the logo and
 * what the solve found, in its own counts; bottom left how many findings the photo has of each evidence class. The
 * estimate's disclosure and the solve's warnings sit in the status block (estimate and cautions, decided the same
 * night). Every word and number comes from the solution (revealStatus.ts, revealMarks.ts).
 */
export const RevealPhoto: React.FC<RevealPhotoProps> = ({
  session,
  onSelectFinding,
  onHome,
  frameMismatch = false,
  originalPixels = false,
  onToggleOriginalPixels,
  onGoThere,
  onCloseCard,
  onShowPredictedSky,
  answer = null,
  onCloseAnswer,
  realSky = false,
  flight = null,
  returning = false,
  corners = true,
  sample = null,
  freeFlight = false,
  onEndFreeFlight,
  phoneSteering = false,
  onPhoneSteer,
  onEndPhoneSteer,
  phone = false,
  viewportWidthPx,
  viewportHeightPx,
  restoration,
  lockOnSky = null,
  measuredHandOver = null,
  lockOnAligned = null,
  clipVideo = null,
  onRestore,
  onCancelRestore,
  onAligningChange,
  onShownRestoration,
  onPickVersion,
  onPhoneFootChange,
  cancelAligningToken = 0,
  threeDAsk = 0,
  onPressHintReady,
  onFlightKeys,
  onSolveFromHere,
  alignedFrom = null,
}) => {
  const windowSize = useViewportSize();
  const viewW = viewportWidthPx ?? windowSize.widthPx;
  const viewH = viewportHeightPx ?? windowSize.heightPx;
  // The photo alone: a frame the browser turned wrongly, or Original pixels pressed
  const bareFrame = frameMismatch || originalPixels;
  // Real sky, and there after Go there, keep the photo's frame: marks stand where they stand on the photo
  const there = flight !== null;
  const skyShown = realSky || there;
  const photo = photoNames(sample !== null);
  const CONE_LINES = coneLines(photo);
  const framed: ObservationSession = skyShown ? { ...session, spatialView: { ...session.spatialView, mode: 'source_2d' } } : session;
  const frame = sessionPhotoRect(framed, viewW, viewH);
  // There, the frame's corners leave with the photo (fly, approved)
  // At phone width the corners mark the slot over Real sky only (reveal, approved, iPhone 1 and 2)
  const rect = bareFrame || there || !corners || (phone && !skyShown) || !frame ? null : phone ? phoneSlotRect(frame, viewW, viewH) : frame;
  // The layer stays a moment after leaving the sky, so it fades out as it faded in
  const [skyMounted, setSkyMounted] = useState(skyShown);
  useEffect(() => {
    if (skyShown) {
      setSkyMounted(true);
      return undefined;
    }
    const timer = setTimeout(() => setSkyMounted(false), REAL_SKY_FADE_MS);
    return () => clearTimeout(timer);
  }, [skyShown]);
  const residual = realSky && session.observationSolution ? realSkyResidualArcmin(session.observationSolution) : null;
  // Whether the panorama is on screen: the status says Simulated only then, and the photo's own status otherwise (while
  // it loads, when it cannot be drawn, with Original pixels pressed: the verdict on unit-realsky-1)
  const [skyDrawn, setSkyDrawn] = useState(false);
  // The flight through the stars: the craft flown (D26; the page address may ask for one), the drawn stars kept on the
  // sky sphere (D27 item 2), the flight's own measured travel time, and the cone view (cone-1)
  const [craft, setCraft] = useState<Craft | null>(() => (typeof window === 'undefined' ? null : craftFromSearch(window.location.search)));
  const [noDistance, setNoDistance] = useState(0);
  const clock = useRef(new FlightClock());
  const phase = session.spatialView?.transitionPhase;
  const [flightSeconds, setFlightSeconds] = useState<number | null>(null);
  useEffect(() => {
    clock.current.observe(phase, performance.now());
    setFlightSeconds(clock.current.seconds);
  }, [phase]);
  // D28: "Your photo's view" turns the cone view on and off there; leaving there turns it off
  const [coneAsked, setConeAsked] = useState(false);
  useEffect(() => {
    if (!there) setConeAsked(false);
  }, [there]);
  const cone = there && coneAsked;
  // D30 item 5: on the phone the caret circle opens the whole disclosure as a sheet; leaving there closes it
  const [details, setDetails] = useState(false);
  useEffect(() => {
    if (!there) setDetails(false);
  }, [there]);
  // D30 item 1: the phone's sky band ends at the readout's top, which moves as the readout's lines grow; unmeasured, at
  // its foot
  const readoutRef = useRef<HTMLElement>(null);
  // keys-fade-with-words-one (RULED C, 03:53): the flight column's and the laptop readout's corner fades ease their size
  // with the words as lines join or leave, ending where today's end (useEasedFade, motion.css)
  const columnFade = useEasedFade();
  const readoutFade = useEasedFade();
  const setLaptopReadout = useCallback(
    (el: HTMLElement | null) => {
      readoutRef.current = el;
      readoutFade(el);
    },
    [readoutFade]
  );
  const [readoutTopPx, setReadoutTopPx] = useState<number | null>(null);
  // UIUX-tagphone-READY.md item B: an answer open in the phone's flight keeps the readout's tag row and first sentence,
  // and its own foot stands 16 px above that tag row; meanwhile the sky band and the craft keep the full readout's top
  const [answerFootPx, setAnswerFootPx] = useState<number | null>(null);
  useLayoutEffect(() => {
    const answerOverReadout = phone && Boolean(answer);
    const box = readoutRef.current?.getBoundingClientRect();
    const top = box && box.height > 0 ? box.top : null;
    if (!cone && !answerOverReadout && top !== readoutTopPx) setReadoutTopPx(top);
    const row = answerOverReadout ? readoutRef.current?.querySelector('.flight-readout__tagrow')?.getBoundingClientRect() : undefined;
    const foot = row && row.height > 0 ? viewH - row.top + 16 : null;
    if (foot !== answerFootPx) setAnswerFootPx(foot);
  });
  // pilot-1e: a press on the sky hands the flight's camera to the person and takes it back; leaving there, or the cone
  // view, ends it. While they steer, the readout's numbers are their camera's own
  const [steeringAsked, setSteeringAsked] = useState(false);
  useEffect(() => {
    if (!there || cone) setSteeringAsked(false);
  }, [there, cone]);
  const steering = there && !cone && (phone ? phoneSteering : steeringAsked || freeFlight);
  // flight-column-one: the laptop's flight column opens closed on every new flight and stays as the person left it until
  // closed or until the flight ends; nothing in it leaves on a timer
  const [columnOpen, setColumnOpen] = useState(false);
  useEffect(() => {
    if (!there) setColumnOpen(false);
  }, [there]);
  // Your photo's view ends the phone's steering, as it ends the laptop's (no Autopilot left offered where nothing steers)
  useEffect(() => {
    if (phone && cone && phoneSteering) onEndPhoneSteer?.();
  }, [phone, cone, phoneSteering]);
  const [steered, setSteered] = useState<{ fromEarthPc: number; toStarPc: number; speedPcPerS: number; atFloor: boolean | null } | null>(null);
  // go-there-through-one (DECIDED-BY-LEAD 27 Nov 19:07 and 19:25): at rest the flight flies on into the paced approach on
  // its own, the star layer telling its numbers as while steering
  const approaching = there && !cone && !steering && steered !== null;
  // What is only true from Earth (the panorama, the photo-frame marks) leaves in the cone view, while steering and while
  // the flight flies on its own. back-free-flight-dissolve-one (the lead's 04:53 line; MOTION's note, LOOK's cuts trace
  // B1): from Back to Moment's press it no longer counts as steering, so Real sky mounts at the press and the photo comes
  // back through its own view dissolve from free flight as from the hover, never at full in one picture
  const earthOnly = cone || ((steering || approaching) && !returning);
  // milkyway-flight-one: while steering the sky is the starless glow's dome, told by the star layer once it has drawn
  const [domeDrawn, setDomeDrawn] = useState(false);
  // ...and at a star the starless glow, told by the Real sky layer once it has drawn (AUDIT-D 18:18)
  const [glowDrawn, setGlowDrawn] = useState(false);
  const [glowFailed, setGlowFailed] = useState(false);
  // realsky-points-one: whether Real sky draws the glow with the catalog's stars, and whether the flight's own stars have drawn
  const [pointsShown, setPointsShown] = useState(false);
  const [flightStarsDrawn, setFlightStarsDrawn] = useState(false);
  // flight-sky-line-state-one (DECIDED-BY-LEAD 21:56): in flight, the line of whichever sky is drawn
  const flightSkyKind = flightSkyLineOf({ steering: steering || approaching, glowDrawn, domeDrawn, photographDrawn: skyDrawn, glowFailed });
  const flightResidual = flightSkyKind === 'photograph' && session.observationSolution ? realSkyResidualArcmin(session.observationSolution) : null;
  const flightSkyLine = flightSkyKind === 'glow' ? FLIGHT_LINES.milkyWay : flightResidual !== null ? realSkySentence(flightResidual, photo) : null;
  // readout-words-ease-one (the lead's 03:35 line, MOTION-glare-leave-eye-NOTE.md item 2): at Fly on your own, and when
  // it ends, the laptop readout says the old mode's words going out for words out, then the new mode's coming in, never
  // in one frame; the phone changes at once, as before
  const readoutSwap = useWordsSwap(freeFlight, resolveMotionTokens(reducedMotion()).wordsOutMs);
  const readoutFree = phone ? freeFlight : readoutSwap.shown;
  const readoutSwapping = !phone && readoutSwap.out;
  // The parts that stand in both modes (the speed lines) take a new key at the swap, so they come in again as new
  // elements; the others (the name, its tag, the figures or the view's line, the craft's lines) belong to one mode only
  const swapKey = readoutFree ? 'free' : 'star';
  // Free flight has no star ahead, so the readout keeps "from Earth" only (D26 item 6)
  const shownFlight =
    flight && steered
      ? { ...flight, toStarLy: readoutFree || flight.toStarLy === null ? null : steered.toStarPc * 3.261563777, fromEarthLy: steered.fromEarthPc * 3.261563777 }
      : flight;
  // phone-orbit-one's words (UIUX-flight-READY.md S1 to S6): in a flight to a star the drag's lines and the rest hint
  // name the readout's own star, which a drag goes round. Free flight has no star, and neither has a flight to a target
  // placed with no distance (flightFrame.ts keeps the star layer's reference at Earth, so it flies to no star): a drag
  // turns there. The target is the flight's own (the session's), never a star an answer lights
  const flownTarget = session.observationSolution?.findings.find((finding) => finding.id === session.selectedFindingId) ?? null;
  // (the drag's words change in the frame Fly on your own changes the drag, S4: they are never held by the readout's swap)
  const flownStarName = freeFlight || !shownFlight || !flownTarget || placeFinding(flownTarget).kind !== 'at_distance' ? null : shownFlight.name;
  // keys-card-flight-one: while the flight flies on the laptop (its layer takes W, S and the arrows, and takes the
  // steering at the first of them), the keys card is told the star and the floor its lines name
  const keysFlying = there && !cone && !phone;
  const keysAtFloor = steered?.atFloor === true;
  useEffect(() => {
    onFlightKeys?.(keysFlying ? { starName: flownStarName, atFloor: keysAtFloor } : null);
  }, [keysFlying, flownStarName, keysAtFloor, onFlightKeys]);
  const coneGeometry = cone ? coneGeometryOf(session) : null;
  const skyOnScreen = skyShown && skyDrawn && !originalPixels;
  // Left at once from there (reduced motion), no Real sky line came before the fade: one is shown for it, its tag with it
  const skyLeaving = !skyShown && skyMounted && skyDrawn && !originalPixels && !earthOnly;
  const skyLineShown = skyOnScreen || skyLeaving;
  // Whether Real sky's layer is mounted, as its mount below reads it: fading in, drawn or fading out (its line's tag
  // lives exactly as long)
  const skyLayerOn = skyMounted && !originalPixels && !earthOnly;
  // reduce-motion-start-one (DECIDED-BY-LEAD 29 Nov 16:45 and 17:00; MOTION-READY-web.md lines 28 and 95, REQ-DSA-2.1)
  // and goto-black-one (DECIDED-BY-LEAD 18:24): no frame of Go there is without the photo or a sky. The flight's stars'
  // canvas is opaque from its mount, in this layer's own stacking context, so it hid the photo at once: under Reduce
  // Motion before the dome drew (a cut to black, then the sky cut in), and at the seam of the two halves while Real sky,
  // beneath it, had barely begun its own fade (three black frames on the built page). So the flight's layers stand clear
  // over the photo until the sky they cover it with is in. Under Reduce Motion, their own sky's first draw, the dome or
  // the stars, and they come in on the record's dissolve. Otherwise Real sky drawn and its own fade done, or the
  // flight's dome drawn, or, where Real sky shows nothing in flight (not there, or its glow failed), the flight's stars
  // drawn; then they appear at once, the stars adding their light to the sky already there. Once in they stay in while
  // they stand; they start clear again whenever they mount again
  const reducedStart = session.reducedMotion === true;
  const flightLayersOn = there && !originalPixels;
  const [skyFadedIn, setSkyFadedIn] = useState(false);
  useEffect(() => {
    if (!skyDrawn) {
      setSkyFadedIn(false);
      return undefined;
    }
    const timer = setTimeout(() => setSkyFadedIn(true), REAL_SKY_FADE_MS);
    return () => clearTimeout(timer);
  }, [skyDrawn]);
  const skyBeneath = skyLayerOn && !glowFailed;
  const flightSkyReady = reducedStart ? domeDrawn || flightStarsDrawn : domeDrawn || (skyBeneath ? skyFadedIn : flightStarsDrawn);
  const [flightSkyIn, setFlightSkyIn] = useState(false);
  useEffect(() => {
    if (!flightLayersOn) setFlightSkyIn(false);
    else if (flightSkyReady) setFlightSkyIn(true);
  }, [flightLayersOn, flightSkyReady]);
  // handover-shade-eases-one (LEAD ANSWER 30 Nov 12:09, LOOK's film-size frames): when the flight takes the sky from
  // Real sky (flying on its own or steered), Real sky leaves with its shade in the commit that mounts the dome, so the
  // window's sides stepped brighter in one frame. The shade Real sky last showed now goes on over the flight's dome,
  // under its stars as it was, and leaves over the view's own dissolve (the motion record's view timing, Real sky's own).
  // Held from the render before the hand-over, so no frame is without it
  const shadeShown = skyLayerOn && skyOnScreen && frame ? realSkyShadeImage({ rect: frame, viewportWidthPx: viewW, viewportHeightPx: viewH, phone, there, readoutTopPx: phone && there ? readoutTopPx : null }) : null;
  const flightTookSky = there && !cone && (steering || approaching);
  const [shadeHand, setShadeHand] = useState<{ seen: string | null; took: boolean; leaving: string | null }>({ seen: null, took: false, leaving: null });
  let shadeNext = shadeHand;
  if (!flightTookSky && shadeShown !== shadeNext.seen) shadeNext = { ...shadeNext, seen: shadeShown };
  if (flightTookSky !== shadeNext.took) shadeNext = { ...shadeNext, took: flightTookSky, leaving: flightTookSky ? shadeNext.seen : null };
  if (shadeNext !== shadeHand) setShadeHand(shadeNext);
  const shadeLeaving = shadeNext.leaving;
  useEffect(() => {
    if (!shadeLeaving) return undefined;
    const timer = setTimeout(() => setShadeHand((hand) => (hand.leaving ? { ...hand, leaving: null } : hand)), REAL_SKY_FADE_MS + 100);
    return () => clearTimeout(timer);
  }, [shadeLeaving]);
  // An answer lights the first star it is about, as a picked star, in the picked star's place; none for a refusal
  const lit = answer ? (answer.answer ? (answerFindings(answer.answer)[0] ?? null) : null) : undefined;
  const marked = lit === undefined ? framed : { ...framed, selectedFindingId: lit };
  const picked = session.observationSolution?.findings.find((finding) => finding.id === marked.selectedFindingId) ?? null;
  // suit-readout-look-one (the owner's yes to the suit screen's direction A, 1 Dec; the lead's 03:04 line): the craft's
  // real trip stands under the distances where it did, and on the laptop the craft's name moves out of its lines into the
  // readout's head line, after the Simulated tag
  const tripShown = !readoutFree && craft !== null && picked !== null && placeFinding(picked).kind === 'at_distance';
  // suit-readout-place-one: on the laptop the craft carries the readout; the flight's frame loop tells its classes
  // (suitReadout.ts: by-craft, place-out, place-in) and writes its place on #flight-readout itself
  const [suitReadout, setSuitReadout] = useState<SuitReadoutShown>(SUIT_READOUT_CORNER);
  // the lead 04:09, on MOTION-suit-readout-held-timing-NOTE.md (WEB-UX's seam, set here from the frame loop): on the
  // laptop the craft's name and long line are not drawn while the loop holds them back (suitCraftLines), so they join
  // the block only where it will stand, never a corner block about to leave
  const readoutCraftWords: boolean = !craft || suitReadout.linesHeld !== craft.id;
  // There, only the picked star's mark stays (fly, approved)
  // Deep-sky objects on a verified solve (D23): their OpenNGC rows read once from the shipped table
  const solution = session.observationSolution;
  const deepSkyWanted = solution?.status === 'calibrated' && hasVerifiedWcs(solution) && solution.findings.some(isDeepSky);
  const deepSky = useDeepSkyTable(deepSkyWanted);
  // realsky-upload-one: on a verified solve the sky pictures go up, and the flight's programs link, while the photo is at
  // rest, before Real sky or Go there asks for them
  // go-there-predicted-1: a pose estimate's flight to a predicted star takes the glow too, so it is prepared at rest
  const skyPrepared = (solution?.status === 'calibrated' && hasVerifiedWcs(solution)) || (solution?.status === 'approximate' && solution.poseEstimate !== undefined);
  // UIUX-predflight-READY.md item 4: the rings' line only where the photo matched stars (a predicted star's flight has none)
  const ringsMatched = solution?.findings.some((f) => f.evidenceClass === 'catalog_matched') ?? false;
  useEffect(() => {
    if (!skyPrepared) return;
    prepareRealSky();
    prepareFlight();
  }, [skyPrepared]);
  const status = revealStatus(session);
  // Every ring and name drawn on the photo keeps clear of the controls (UIUX-keepclear-READY.md, its last section
  // decided 13:34): the reveal's marks here, the calibrated reveal's and Real sky's too, the picked star excepted; the
  // kept and aligning rings below. A matched mark left out under the column is no lock-on target, so its early mark
  // leaves on frame out (MOTION's first line)
  const keepClear = useKeepClear(!there);
  // arrival-star-1 (look gap two): There, the view's move toward the star's resting place, which the picked star's mark,
  // its name and leader, and the panorama follow as the flight's stars do
  const arrivalMove = there && !originalPixels ? arrivalShiftOf(session, viewW, viewH, phone) : null;
  // names-drawn-width-one: the name rules run on each name's width as drawn here, measured in the reveal's own type
  const names = useNameWidth(phone);
  // phone-marks-in-slot-one: at phone width a mark stands only where the slot shows its place, over the photo and over
  // Real sky; There, the picked star's mark follows the star with the flight's view, not the photo. mark-in-fade-one:
  // and only where the slot's faded top and foot show at least half of a photo (phoneMarkRect)
  const shownPx = phone && !there && frame ? phoneMarkRect(frame, viewW, viewH, session.sourceAsset?.mediaKind) : null;
  // back-travel-marks-once-one (the lead's 09:14 line; MOTION-b2-catch-up-sizing-NOTE.md): the pass's part over every
  // finding is kept while nothing it reads changes, so Back to Moment's travel, which renews the session every frame,
  // no longer works it every frame; the arrival's shift is still applied to the picked star each frame below
  const markedMode = marked.spatialView?.mode ?? 'source_2d';
  const projected = useMemo(
    () => projectRevealFindings(marked, viewW, viewH, { deepSky, shownPx }),
    // Keyed on what projectRevealFindings reads, not on the session object; outside the photo's view the camera too
    [
      marked.observationSolution,
      marked.selectedFindingId,
      marked.sourceAsset,
      marked.cropTransform,
      markedMode,
      markedMode === 'source_2d' ? marked.spatialView?.activeOverlays : marked.spatialView,
      marked.isPlaying,
      marked.currentSourceTimeSec,
      viewW,
      viewH,
      deepSky,
      shownPx?.leftPx,
      shownPx?.topPx,
      shownPx?.widthPx,
      shownPx?.heightPx,
    ]
  );
  const marks = revealMarks(marked, viewW, viewH, { phone, deepSky, clear: there ? [] : keepClear, pickedShiftPx: arrivalMove?.nowPx ?? null, nameWidthPx: names.nameWidth, shownPx, projected }).filter((mark) => !there || mark.picked);
  // The order the marks arrive in: brightest first (the motion record)
  // A deep-sky mark is not a matched mark: it takes no place in their arrival and appears without movement (D23)
  const arrivingMarks = marks.filter((mark) => mark.deepSky === null || mark.picked);
  const arrival = markArrivalRanks(arrivingMarks);
  const counts = evidenceCounts(session.observationSolution);
  // The lock-on (D25, MOTION-READY-web.md section 6): on the laptop, the early sky of this upload, from the reveal's
  // first arrival; it travels only once the check passed, and the arrival lasts until its words are in
  const early = !phone && !there && frame !== null ? earlyPoseOf(lockOnSky, session.sourceAsset) : null;
  // The early marks the lock-on starts from: a Solve from here's alignment rings for this upload, else the served sky's;
  // the phone's too since its wait keeps them (MOTION-READY-web.md section six, DECIDED-BY-LEAD 24 Nov 12:58)
  const alignedEarly: EarlyPose | null =
    !there && frame !== null && lockOnAligned !== null && lockOnAligned.sha256 === session.sourceAsset?.sha256 ? { source: 'alignment', marks: [...lockOnAligned.marks] } : null;
  const lockOnEarly = alignedEarly ?? early;
  const [lockingAtStart] = useState(() => lockOnEarly !== null && status.kind === 'calibrated');
  const [arriving, setArriving] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setArriving(false), lockingAtStart ? LOCK_ON_ARRIVAL_MS : REVEAL_ARRIVAL_MS);
    return () => clearTimeout(timer);
  }, []);
  // goflight-names-ready-one: once the whole arrival is in, the parser reads the photo's names in idle time, so Go there's
  // first press finds them kept (namesAhead.ts)
  useNamesReadAhead(session, !arriving);
  const lockOn = lockingAtStart && arriving && lockOnEarly && frame && !bareFrame && !earthOnly ? lockOnPlan(lockOnEarly, frame, arrivingMarks, phone ? 11 : 13) : null;
  // wait-measured-one's hand-over (UIUX-first-use-wow-READY.md M4 and M5, RULED 12:08 on 27 Nov), by the lock-on's rows with
  // nothing travelling: during the reveal's first arrival the wait's marks stand where they stood; the mark of each matched
  // star the reveal draws changes to its matched drawing in place (its reveal mark coming in on the colour time over it);
  // every other one leaves on frame out, all of them when nothing matched (the reveal draws matched rings only on a solve
  // that passed its check); taken at the reveal's mount, so a later reveal of the photo never replays it
  const [handedAtStart] = useState(() => (measuredHandOver !== null && measuredHandOver.length > 0 ? measuredHandOver : null));
  const handing = arriving && handedAtStart !== null && !bareFrame && !earthOnly ? handedAtStart : null;
  const fromMeasured = new Map<string, number>();
  for (const mark of handing ? arrivingMarks : []) {
    // A matched star's own detection (a predicted object carries none: it was not measured)
    const at = mark.finding.sourceDetection;
    const handed = at ? handing!.find((h) => sameDetection(h.detection, at)) : undefined;
    if (handed) fromMeasured.set(mark.finding.id, handed.rank);
  }
  const matchedRanks = new Set(fromMeasured.values());
  // The lock-on's early marks keep their source line at full in the status column, with no entrance, from the reveal's
  // first frame until the last of them has gone (UIUX-lockon-READY.md item 1, "no early marks are ever drawn without a
  // source line"; the 17:38 tag rule; AUDIT-C's tag sweep, break 1): the travelling ones in the frame-in and colour
  // times, the leaving ones in frame out; under reduced motion both dissolve where they are (motion.css, the lock-on)
  const lockOnStarted = lockOn !== null;
  const lockOnFromEndMs = lockOn === null ? 0 : lockOnMarksEndMs(lockOn, reducedMotion());
  const [lockOnFromDone, setLockOnFromDone] = useState(false);
  useEffect(() => {
    if (!lockOnStarted || lockOnFromEndMs === 0) return undefined;
    const timer = setTimeout(() => setLockOnFromDone(true), lockOnFromEndMs);
    return () => clearTimeout(timer);
  }, [lockOnStarted, lockOnFromEndMs]);
  // The restoration (D10), on the laptop over the photo itself: offered while idle on a still, its steps in the counts'
  // place while it works or once it stopped, the compare once done
  const overPhoto = !phone && !there && !skyShown;
  // A clip is restored too now (restore-7; D34 compares it), so Restore is offered on a photo or a clip
  const restoreOffered = overPhoto && onRestore !== undefined && restoration?.phase === 'idle' && session.sourceAsset !== undefined;
  const restoring = overPhoto && (restoration?.phase === 'working' || restoration?.phase === 'stopped');
  // Original pixels shows the photo bare, the compare too (D15)
  const compareShown = overPhoto && restoration?.phase === 'done' && !originalPixels;
  // D10 item 5 and D34 at phone width (UIUX-clipphone-READY.md section 4): a photo or clip that already has a ready
  // restoration (or has just finished one) shows the compare in the slot, the fixed sentence, and Download at 772
  const asset = session.sourceAsset;
  // heic-display-one: the compare's original and the align zoom draw what the stage draws: the original while the
  // browser decodes it, else the photo's exact display copy, turned upright as the browser turns the original by its tag
  const drawnPhoto = useDrawnPhoto(asset);
  const originalSrc = drawnPhoto.kind === 'copy' ? drawnPhoto.src : asset?.uri ?? '';
  const originalTurn = drawnPhoto.kind === 'copy' ? drawnPhoto.orientation : undefined;
  const phoneClip = phone && asset?.mediaKind === 'video';
  const phoneMedia = phone && asset !== undefined;
  const estimateRef = useRef<HTMLDivElement>(null);
  const [clipAnswerFootPx, setClipAnswerFootPx] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!(phone && Boolean(answer) && !there && !skyShown)) {
      if (clipAnswerFootPx !== null) setClipAnswerFootPx(null);
      return;
    }
    const estBox = estimateRef.current?.getBoundingClientRect();
    const nextFoot =
      estBox && estBox.height > 0
        ? viewH - estBox.top + 16
        : phoneClip
          ? viewH - (phoneSlotIn(viewH, viewW).topPx + phoneSlotIn(viewH, viewW).heightPx)
          : null;
    if (nextFoot !== clipAnswerFootPx) setClipAnswerFootPx(nextFoot);
  });
  const [storedVersions, setStoredVersions] = useState<{ sha256: string; list: StoredRestoration[] } | null>(null);
  const listedVersions = asset && storedVersions !== null && storedVersions.sha256 === asset.sha256 ? storedVersions.list : NO_VERSIONS;
  // playback-firstneed: a listed restored clip with no copy asks for one at once, and is drawn once its copy is served
  const { versions, retry: retryCopy } = useFirstNeedCopies(asset?.sha256 ?? null, listedVersions);
  const phoneRestoring = phoneMedia && !there && !skyShown && !skyLeaving && restoration?.phase === 'working';
  const phoneRerunStopped = phoneMedia && !there && !skyShown && !skyLeaving && restoration?.phase === 'stopped';
  const phoneCompare =
    phoneMedia &&
    !there &&
    !skyShown &&
    !skyLeaving &&
    !originalPixels &&
    !bareFrame &&
    frame !== null &&
    !phoneRestoring &&
    !phoneRerunStopped &&
    (versions.length > 0 || restoration?.phase === 'done');
  const compareOn = compareShown || phoneCompare;
  // UIUX-restorephone-READY.md, ruled 15:38 and decided by the lead 15:43 on 21 Nov (D15's pictures): over the
  // compare, at every width, only the matched marks are drawn; predicted marks show, with their tag, wherever the
  // compare is not on screen, so no predicted layer stands without its tag
  const drawnMarks = compareOn ? marks.filter((mark) => mark.kind !== 'predicted') : marks;
  // first-use-hints-one, item two (UIUX-first-use-wow-READY.md, RULED 03:22): once the reveal has arrived, one hint
  // beside the brightest named matched star's ring; it leaves the moment a star is picked (pressed, or named by voice or
  // typing), never on a timer, and once used it is kept on the device so it never comes back
  const [pressHintUsed, setPressHintUsed] = useState(() => readHint(PRESS_HINT_KEY));
  useEffect(() => {
    if (picked === null || pressHintUsed) return;
    keepHint(PRESS_HINT_KEY);
    setPressHintUsed(true);
  }, [picked, pressHintUsed]);
  // first-use-hints-one, item four: when the flight's camera rests, the rest hint at the readout's foot (its words by
  // what a drag does there, steering.ts restHintLine); it
  // leaves at the first drag (a pointer moved with a button held) or key that moves the view, kept used on the device
  const [dragHintUsed, setDragHintUsed] = useState(() => readHint(DRAG_HINT_KEY));
  const flightAtRest = there && phase === 'at_space' && !returning;
  useEffect(() => {
    if (!flightAtRest || dragHintUsed) return undefined;
    const used = () => {
      keepHint(DRAG_HINT_KEY);
      setDragHintUsed(true);
    };
    const onMove = (event: Event) => {
      if ((event as MouseEvent).buttons !== 0) used();
    };
    const onKey = (event: KeyboardEvent) => {
      // A key typed into a field moves no view (AUDIT-C's D2), as the flight's own key handlers skip typing targets
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (/^(Arrow(Up|Down|Left|Right)|[wasdWASD])$/.test(event.key)) used();
    };
    // hint-key-one (MOTION's stack-measure item one): the flight's own key listener (FlightStarsLayer) stops every
    // steering key on window in the capture phase, so this one listens there too, where a stopped key still reaches it
    window.addEventListener('pointermove', onMove);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [flightAtRest, dragHintUsed]);
  // go-there-through-one (F3): in a flight to a star the hint waits for the floor, where a drag only orbits, whether the
  // flight flies on its own or the steering was taken by a press on the laptop's sky; a flight to no star as before
  const dragHintShown = flightAtRest && !dragHintUsed && (steered === null || steered.atFloor !== false);
  // pill-says-why-one (UIUX-judge-walk-NOTE.md C1, RULED 05:02 on 30 Nov): a press of the dim 3D pill stands the hint
  // again, in its own place, type and motion, reading "Press a star to fly to it in 3D.", on each such press and whatever
  // its used flag; it leaves on the next press anywhere, or when a star is picked
  // While the compare is zoomed in, the marks step aside (D15), and with them the press hint, since no star can be
  // pressed there (compare-open-hint-one, FIELD's walk of main f020c9d4b: the compare opens zoomed)
  const [compareZoomed, setCompareZoomed] = useState(false);
  const hintMarkNow =
    arriving || there || skyShown || bareFrame || answer || picked !== null || (compareShown && compareZoomed) ? null : pressHintMarkOf(drawnMarks);
  const [threeDAsked, setThreeDAsked] = useState(false);
  const threeDAskSeen = useRef(threeDAsk);
  useEffect(() => {
    if (threeDAsk === threeDAskSeen.current) return;
    threeDAskSeen.current = threeDAsk;
    setThreeDAsked(true);
  }, [threeDAsk]);
  useEffect(() => {
    if (!threeDAsked) return undefined;
    if (picked !== null) {
      setThreeDAsked(false);
      return undefined;
    }
    const leave = () => setThreeDAsked(false);
    window.addEventListener('pointerdown', leave, true);
    window.addEventListener('keydown', leave, true);
    return () => {
      window.removeEventListener('pointerdown', leave, true);
      window.removeEventListener('keydown', leave, true);
    };
  }, [threeDAsked, picked]);
  const pressHintReady = hintMarkNow !== null;
  useEffect(() => {
    onPressHintReady?.(pressHintReady);
  }, [pressHintReady, onPressHintReady]);
  useEffect(() => () => onPressHintReady?.(false), [onPressHintReady]);
  const pressHintMark = pressHintUsed && !threeDAsked ? null : hintMarkNow;
  // hint-place-one (UIUX-first-use-wow-READY.md, DECIDED-BY-LEAD 00:44 on 27 Nov), with press-hint-in-slot-one (its
  // points 5 to 8, RULED 00:05 on 1 Dec): the hint stands by the brightest drawn named matched star with a clear place,
  // clear of every other mark, inside the slot on a phone (the photo on the laptop) and over no words, else by point 3's
  // best fit on the brightest, else not at all (markPress.ts hintChoice). Its size, the names' and the words' boxes are
  // read from their own layouts. Undefined until measured; null where no place is allowed, the hint kept in the layout
  // unseen so its size can be read again
  const pressHintRef = useRef<HTMLParagraphElement>(null);
  const [pressHintChoice, setPressHintChoice] = useState<HintChoice | null | undefined>(undefined);
  useLayoutEffect(() => {
    if (!pressHintMark) return;
    const el = pressHintRef.current;
    const size = el ? { widthPx: el.offsetWidth, heightPx: el.offsetHeight } : { widthPx: 0, heightPx: 0 };
    const layer = revealRoot.current?.querySelector('.reveal-marks')?.getBoundingClientRect();
    const nameOf = (mark: RevealMark): Box[] => {
      const n = revealRoot.current?.querySelector(`[data-testid="reveal-mark-${mark.finding.id}"] .reveal-mark__name`)?.getBoundingClientRect();
      return n && layer && n.width > 0 && n.height > 0 ? [{ x0: n.left - layer.left, y0: n.top - layer.top, x1: n.right - layer.left, y1: n.bottom - layer.top }] : [];
    };
    const glyphOf = (mark: RevealMark): Box => {
      const { rPx } = drawnRingOf(mark, phone);
      return { x0: mark.xPx - rPx, y0: mark.yPx - rPx, x1: mark.xPx + rPx, y1: mark.yPx + rPx };
    };
    const shown = frame ? (phone ? phoneSlotRect(frame, viewW, viewH) : clippedToView(frame, viewW, viewH)) : { leftPx: 0, topPx: 0, widthPx: viewW, heightPx: viewH };
    const words: Box[] = layer
      ? [...document.querySelectorAll<HTMLElement>(HINT_WORDS)].flatMap((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 ? [{ x0: r.left - layer.left, y0: r.top - layer.top, x1: r.right - layer.left, y1: r.bottom - layer.top }] : [];
        })
      : [];
    const choice = hintChoice(
      pressHintCandidatesOf(drawnMarks).map((mark) => ({
        id: mark.finding.id,
        anchor: mark,
        nameOnLeft: mark.nameOnLeft,
        own: [glyphOf(mark), ...nameOf(mark)],
        others: drawnMarks.filter((other) => other !== mark).flatMap((other) => [glyphOf(other), ...nameOf(other)]),
      })),
      size,
      words,
      { x0: shown.leftPx, y0: shown.topPx, x1: shown.leftPx + shown.widthPx, y1: shown.topPx + shown.heightPx }
    );
    if (choice?.id !== pressHintChoice?.id || choice?.place !== pressHintChoice?.place || (choice === null) !== (pressHintChoice === null)) setPressHintChoice(choice);
  });
  const pressHintStar = pressHintMark && pressHintChoice ? (drawnMarks.find((mark) => mark.finding.id === pressHintChoice.id) ?? pressHintMark) : pressHintMark;
  const pressHintPlace: HintPlace = pressHintChoice?.place ?? 'right';
  const pressHintUnseen = pressHintChoice === null;
  // Line it up yourself (D24), on the laptop's no-match reveal and at phone width alike, over the photo or clip itself
  const alignStart = useMemo(() => startPose(session), [session]);
  const alignTargetList = useMemo(() => alignTargets(session.observationSolution), [session.observationSolution]);
  const [aligningState, setAligning] = useState<{ pose: AlignPose; from: AlignStart } | null>(null);
  const alignAllowed = !there && !skyShown && !compareOn && status.kind === 'unmatched' && frame !== null && !bareFrame;
  const kept = alignedFrom && session.sourceAsset && alignedFrom.sha256 === session.sourceAsset.sha256 ? alignedFrom : null;
  const aligning = alignAllowed ? aligningState : null;
  // align-zoom-1 (UIUX-alignzoom-READY.md): while aligning, the photo at its own pixels around this point of it (shares
  // of the whole frame), or the whole photo; drawn larger only, never kept in the session, gone when aligning ends
  const [alignZoomState, setAlignZoom] = useState<{ u: number; v: number } | null>(null);
  const alignZoom = aligning ? alignZoomState : null;
  const alignZoomShown = useRef(false);
  alignZoomShown.current = alignZoom !== null;
  useEffect(() => {
    if (!aligning) setAlignZoom(null);
  }, [aligning === null]);
  const keptRefused = kept && kept.refusal === undefined && alignAllowed && !aligning ? kept : null;
  // D38 (UIUX-restorephone-READY.md, UIUX-clipphone-READY.md section 4): on a matched phone photo or clip, Restore 16 px
  // under Ask out loud, reached by scrolling the whole screen under the fixed top bar; while it works, D2's phone row
  // and Cancel where Ask out loud sat. Not while a restoration is ready (the compare shows) or running
  const phoneRestoreOffered =
    phoneMedia && !phoneCompare && onRestore !== undefined && restoration?.phase === 'idle' && !there && !skyShown && !bareFrame && frame !== null && status.kind !== 'unmatched' && picked === null && !answer;
  // D38 item 5 (ruled 15:43): stopped, in D37's layout with D21's sentences; only Try again holds the foot (a refusal frees it)
  const phoneStopped = phoneRerunStopped && !aligning;
  // D38's no-match rule: on the phone's no-match screen and its refused alignment, Restore under the screen's own
  // actions, reached by their scroll (UIUX-nomatch-restore-READY.md, alp-refused, UIUX-clipphone-READY.md section 3)
  const phoneNoMatchRestore =
    phoneMedia && !phoneCompare && onRestore !== undefined && restoration?.phase === 'idle' && !there && !skyShown && !bareFrame && status.kind === 'unmatched';
  // The phone's foot taken by the restoration (its compare's Download, or its wait's Cancel): Ask out loud gives way
  const phoneFoot = phoneCompare || phoneRestoring || (phoneStopped && restoration?.phase === 'stopped' && restoration.canTryAgain);
  useEffect(() => {
    onPhoneFootChange?.(phoneFoot);
  }, [phoneFoot]);
  useEffect(() => () => onPhoneFootChange?.(false), []);
  // The compare's labels are drawn here, after the marks (AUDIT-B's finding, the lead 04:27 on 22 Nov)
  const [compareLabelHost, setCompareLabelHost] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!compareShown) setCompareZoomed(false);
  }, [compareShown]);
  // C15 (UIUX-alignwords-READY.md, ruled 17:46): refused outright for an upload with no capture time or place, the
  // route's sentence in the refusal line's place, the marks gone, only Restore (it needs neither). No Try again
  const keptRefusal = kept?.refusal !== undefined && !phone && status.kind === 'unmatched' && !aligning && !compareShown ? kept.refusal : null;
  const alignOffered = alignAllowed && alignStart !== null && restoration?.phase !== 'working';
  // Refused after an early pose (D25 point 5): its marks stay over the no-match reveal
  const earlyKept = early !== null && frame !== null && status.kind === 'unmatched' && !aligning && !skyShown && !compareShown && !bareFrame;
  // Predicted rings drawn on the photo: the status column leads with the Predicted tag, and the column has no entrance,
  // so the tag is there from the rings' first frame (the lead's 17:38 rule; its four places decided 17:56,
  // WEB-UX-refused-tag-QUESTION.md). The laptop's column only: the phone's aligning and no-match screens are their own,
  // and no record places it there
  const ringsTagged = aligning !== null || earlyKept || keptRefused !== null;
  useEffect(() => {
    setAligning(null);
  }, [session.sourceAsset?.sha256, cancelAligningToken]);
  // The phone's close circle is the viewport's: it is told while aligning shows, so the circle cancels it
  const aligningShown = aligning !== null;
  useEffect(() => {
    onAligningChange?.(aligningShown);
  }, [aligningShown]);
  useEffect(() => {
    if (!aligning) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // At the photo's own pixels, Esc returns to the whole photo first (align-zoom-1)
      if (alignZoomShown.current) setAlignZoom(null);
      else setAligning(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aligning !== null]);
  // Download (D10, D22), 18 px under the fixed sentence on a ready restoration: the export route's one zip, handed to the
  // browser's own download
  // D36: the photo's or clip's ready restorations, read once its restoration is done; the compare shows the newest, or
  // the row pressed until the compare is left; Download saves the one shown
  const doneVariant = restoration?.phase === 'done' ? restoration.job.variantId : undefined;
  const [pickedVersionState, setPickedVersionState] = useState<{ sha256: string; id: string } | null>(null);
  // checkpoint-version-one (DECIDED-BY-LEAD 18:46 on 24 Nov): the row pressed is the session's active variant too, which
  // the moment saved on leaving carries and Back to Moment restores, so an active variant that is one of these versions
  // is the row pressed; a row pressed here shows at once
  const sessionPick = versions.some((v) => v.id === session.activeVariantId) ? session.activeVariantId : null;
  const pickedVersion = (asset && pickedVersionState !== null && pickedVersionState.sha256 === asset.sha256 ? pickedVersionState.id : null) ?? sessionPick;
  const tellPick = useRef(onPickVersion);
  tellPick.current = onPickVersion;
  const setPickedVersion = (id: string) => {
    setPickedVersionState(asset ? { sha256: asset.sha256, id } : null);
    tellPick.current?.(id);
  };
  useEffect(() => {
    setStoredVersions(null);
    // On the phone a photo's or clip's stored restorations are read at once (D10 item 5, D34)
    if ((doneVariant === undefined && !phoneMedia) || !asset) return undefined;
    const sha = asset.sha256;
    let live = true;
    readRestorations(sha)
      .then((list) => {
        if (live) setStoredVersions({ sha256: sha, list });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [doneVariant, phoneMedia, asset?.sha256]);
  // The compare left on the recording itself lets the row go, in the session too; left for the sky or 3D (skyShown holds
  // the flight too) it is kept there
  useEffect(() => {
    if (compareOn) return;
    setPickedVersionState(null);
    if (!skyShown && pickedVersion !== null) tellPick.current?.(null);
  }, [compareOn]);
  // A moment returned to names its own version (or none): the session's wins over a row pressed here before
  useEffect(() => {
    setPickedVersionState(null);
  }, [session.activeVariantId]);
  useEffect(() => {
    setPickedVersionState(null);
  }, [asset?.sha256]);
  // The version drawn, which takes the check: the row pressed once it can be drawn; while a pressed row's copy is made,
  // the one drawn before it; else the newest that can be drawn here. One with no copy served is never drawn (the 22:19
  // ruling; UIUX-versionwait-READY.md, its addition of 22:20, item 2)
  const lastDrawn = useRef<string | null>(null);
  const pickedListed = pickedVersion === null ? undefined : versions.find((v) => v.id === pickedVersion);
  const drawnVersion =
    pickedListed !== undefined && drawableVersion(pickedListed)
      ? pickedListed
      : ((pickedListed !== undefined ? versions.find((v) => v.id === lastDrawn.current && drawableVersion(v)) : undefined) ??
        versions.find(drawableVersion));
  if (drawnVersion !== undefined) lastDrawn.current = drawnVersion.id;
  const shownVersionId = drawnVersion?.id ?? pickedVersion ?? versions[0]?.id ?? doneVariant;
  const shownVersion = versions.find((v) => v.id === shownVersionId) ?? null;
  // little-grain-note-one (UIUX-little-grain-READY.md): the restoration shown carries RESTORE-PHOTO's note, so its line
  // stands under the fixed sentence, always in view while it is shown; the listed version's word, else the job's own
  const littleGrain = shownVersion ? shownVersion.littleGrain === true : restoration?.phase === 'done' && restoration.littleGrain === true;
  const grainLine = littleGrain ? (
    <p className="reveal-status__grain">
      <LookIcon name="info" />
      <span>{NOTE_LITTLE_GRAIN_PHOTO}</span>
    </p>
  ) : null;
  const drawable = shownVersion
    ? drawableVersion(shownVersion)
    : !(restoration?.phase === 'done' && (restoration.noCopy === true || restoration.firstNeed === true));
  // aria-pressed follows the press, and the drawn row when none was (item 6)
  const pressedVersionId = pickedVersion ?? shownVersionId ?? null;
  // The phone clip's slot row: the chosen version, while nothing restored can be drawn because of it
  const slotVersion = phoneClip && shownVersion !== null && !drawableVersion(shownVersion) ? shownVersion : null;
  // D36 item 5: two or more ready restorations are listed under the phone's Download, reached by scrolling too
  // D36 item 5, and with one ready restoration that has no copy, its row (UIUX-versionwait-READY.md, addition stamped 02:22)
  // pending-row-phone-one: on a phone clip, while the original stands alone because of the chosen version, that
  // version's row stands in the disclosure's place above the player and is left out of the list under Download
  const listedHere = versions.filter((v) => v.id !== slotVersion?.id);
  const phoneVersionsShown =
    phoneCompare &&
    (versions.length >= 2 ? listedHere.length > 0 : listedHere[0] !== undefined && standsAlone(listedHere[0])) &&
    picked === null &&
    !answer;
  // The whole screen scrolls to Restore or to the list: the photo and Ask out loud move with it (as the no-match
  // screen's photo does)
  const phoneScroll = phoneRestoreOffered || phoneVersionsShown;
  const revealRoot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!phoneScroll) return undefined;
    if (revealRoot.current) revealRoot.current.scrollTop = 0;
    const doc = document.documentElement;
    doc.dataset.phoneScroll = '';
    doc.style.removeProperty('--phone-scroll');
    return () => {
      delete doc.dataset.phoneScroll;
      doc.style.removeProperty('--phone-scroll');
    };
  }, [phoneScroll, asset?.sha256]);
  const onRevealScroll = phoneScroll
    ? () => document.documentElement.style.setProperty('--phone-scroll', `${revealRoot.current?.scrollTop ?? 0}px`)
    : undefined;
  // restored-disclosure-one (UIUX-cliprestore-READY.md, ruled 00:44 on 27 Nov): the Restored sentence stands from the
  // restored picture's first drawn frame while the compare draws it, never while the original is drawn alone
  const [restoredDrawn, setRestoredDrawn] = useState(false);
  // download-at-once (VIDEO's break, 2 Dec): on the laptop the sentence's room is kept, unseen, from the moment the
  // compare stands until its restored picture is drawn, so Download stands where it stays and a press the moment it
  // stands is never taken by the sentence arriving above it; the little-grain line comes with the sentence, so its room
  // is kept with it
  const restoredNote = restoredDrawn ? (
    <React.Fragment key="restored-note">
      <p className="reveal-status__note">
        <LookIcon name="info" />
        <span>{DISCLOSURES.restoration}</span>
      </p>
      {grainLine}
    </React.Fragment>
  ) : compareShown && drawable && frame && asset ? (
    <React.Fragment key="restored-room">
      <p className="reveal-status__room" aria-hidden="true">
        <LookIcon name="info" />
        <span>{DISCLOSURES.restoration}</span>
      </p>
      {littleGrain && (
        <p className="reveal-status__room-grain" aria-hidden="true">
          <LookIcon name="info" />
          <span>{NOTE_LITTLE_GRAIN_PHOTO}</span>
        </p>
      )}
    </React.Fragment>
  ) : null;
  // voice-restore-one: the restored version on screen, for the session, so "make the sky clearer" finds what is shown.
  // voice-compare-one version two (AUDIT-C's FAIL): away from the recording (the flight, Real sky, the sky leaving) the
  // version last shown stays the session's, so voice there answers what the session holds; on the recording, only the
  // compare's version, or none
  const lastShownRestoration = useRef<MediaVariant | null>(null);
  if (compareOn) lastShownRestoration.current = shownVersion?.variant ?? null;
  if (lastShownRestoration.current !== null && lastShownRestoration.current.sourceSha256 !== asset?.sha256) lastShownRestoration.current = null;
  const awayFromRecording = there || realSky || skyLeaving;
  const shownRestoration = compareOn ? (shownVersion?.variant ?? null) : awayFromRecording ? lastShownRestoration.current : null;
  const tellShown = useRef(onShownRestoration);
  tellShown.current = onShownRestoration;
  useEffect(() => {
    tellShown.current?.(shownRestoration);
  }, [shownRestoration?.id ?? null]);
  const phoneCompareSrc =
    !drawable ? null : shownVersion && asset ? restoredSource(asset.sha256, shownVersion) : restoration?.phase === 'done' ? restoration.variantUrl : null;
  const phoneCompareOrientation =
    shownVersion ? shownVersion.orientation : restoration?.phase === 'done' ? restoration.orientation : undefined;
  const ready = compareShown && restoration?.phase === 'done' ? shownVersionId : undefined;
  const versionsList =
    ready !== undefined ? (
      <RestoreVersions versions={versions} shownId={ready} pressedId={pressedVersionId} onShow={setPickedVersion} onRetry={retryCopy} />
    ) : null;
  // download-check-one (UIUX-export-READY.md, "After Download is pressed"): from the press the arrow in Download's circle
  // becomes a check, the press taken and the file handed to the browser, nothing more; it stays while that restored
  // version stands, and another version shown (or Download gone with the compare) gives the arrow back
  const downloadTarget = !asset ? undefined : phone ? (phoneCompare ? shownVersionId : undefined) : ready;
  const downloadKey = asset && downloadTarget !== undefined ? `${asset.sha256}:${downloadTarget}` : null;
  const [savedKey, setSavedKey] = useState<string | null>(null);
  // Given back in the render that shows the other version, so no frame ever holds a check for it
  if (savedKey !== null && savedKey !== downloadKey) setSavedKey(null);
  const downloadSaved = savedKey !== null && savedKey === downloadKey;
  const saveShown = (id: string) => {
    if (!asset) return;
    setSavedKey(`${asset.sha256}:${id}`);
    saveFromServer(variantExportUrl(asset.sha256, id));
  };
  const downloadAction =
    ready !== undefined && asset ? (
      <>
        <MainAction label="Download" icon={downloadSaved ? 'check' : 'download-simple'} onClick={() => saveShown(ready)} />
        {versionsList}
      </>
    ) : null;
  const uprightWidth = asset ? orientedSize(asset.width, asset.height, asset.displayOrientation).widthPx : 0;

  // A star let go: its card (seven lines) and its leader line stay while they leave, with the last picked star; on the
  // phone the sheet goes down in its own time (the motion record). Another star picked swaps the card at once.
  const leaveMotion = resolveMotionTokens(reducedMotion());
  const cardLeaveMs = phone ? Math.max(blockLeaveMs(STAR_CARD_LINES, leaveMotion), leaveMotion.sheetMs) : blockLeaveMs(STAR_CARD_LINES, leaveMotion);
  const [heldStar, setHeldStar] = useState<CelestialFinding | null>(picked);
  useEffect(() => {
    if (picked) setHeldStar(picked);
  }, [picked]);
  const cardStar = picked ?? heldStar;
  // Go there Phase A starts the card leaving at once, and at phone width the opaque sheet stays out over Real sky and its fade
  // card-stays-back-phone-one: for as long as Real sky's layer stands, whatever it reports drawn. Back to Moment from the
  // floor mounts the layer afresh to fade, and its drawn report went no, then yes as its stars drew, so the card came
  // in, began to leave and was taken back at full in one frame (MOTION's probe of the phone's return)
  const card = useLeaving(
    !answer && !there && phase !== 'phase_a_photo_to_sky' && !(phone && (realSky || skyLayerOn)) && picked !== null,
    cardLeaveMs,
  );
  const leaderMark = !phone && !bareFrame && !earthOnly && picked ? (drawnMarks.find((mark) => mark.picked) ?? null) : null;
  const leaderNow = leaderMark ? { d: leaderPath(leaderMark, viewW), predicted: leaderMark.kind === 'predicted' } : null;
  const [heldLeader, setHeldLeader] = useState(leaderNow);
  useEffect(() => {
    if (leaderNow) setHeldLeader(leaderNow);
  }, [leaderNow?.d, leaderNow?.predicted]);
  const leaderShape = leaderNow ?? heldLeader;
  const leader = useLeaving(leaderNow !== null, cardLeaveMs);
  // Original pixels pressed: the marks go on the words-out time (the motion record), then the photo is whole; a frame
  // the browser turned wrongly drops them at once (a correction, not a press)
  const marksLayer = useLeaving(!bareFrame, leaveMotion.wordsOutMs);
  const marksShown = marksLayer.mounted && !frameMismatch;
  // The tag rule through the phone restoration (AUDIT-B's FAIL of d38-3; EXPORT-d38tag-QUESTION.md, recommended): while
  // D38's row and its button hold the foot and predicted marks stay drawn, item A's lead stands above the row: their
  // tag at full and, on an estimate, the pose's first sentence (UIUX-tagphone-READY.md item A). A picked star's card
  // sheet rises over it: the lead stays drawn until the sheet covers it, and the card's own tag stands in for it at full
  // (item D; the card's rules in motion.css)
  // tagalign-1 (FIELD's walk, DECIDED-BY-LEAD 21:08 on 22 Nov): over a refused line-up the kept alignment's rings stay
  // drawn through the restoration as their own layer, so the lead stands for them too, the alignment's own source line
  // in the pose sentence's place
  const keptRingsDrawn = keptRefused !== null && frame !== null;
  const phonePredictedRingsDrawn =
    (marksShown && !earthOnly && drawnMarks.some((mark) => mark.kind === 'predicted')) || keptRingsDrawn;
  const phoneCardOpen = phone && !answer && card.mounted && !card.leaving && cardStar !== null;
  // phone-sideways-three (UIUX-phone-sideways-READY.md item 5's card-mark rule, RULED at the lead's line stamped 06:27;
  // UIUX-card-mark-clear-READY.md): held on its side, the sheet stands centred on the foot, so the photo and its rings
  // slide together on the card's entrance until the picked mark stands 16 px clear of it, by its top or its side,
  // whichever move is shorter, and slide back on its exit (reveal.css moves the photo stage and the marks by
  // --card-mark-x and --card-mark-y on the sheet's own curve). The sheet's height is its content's, read from its layout
  const sideways = phone && isSideways(viewW, viewH);
  // phone-sideways-four (UIUX-phone-sideways-READY.md items 6a to 6e, DECIDED-BY-LEAD 00:11 on 27 Nov): the flight at rest
  // held on its side: the tag line under the top bar (the Simulated tag, the first sentence, the caret, one line), the
  // two numbers in the leading foot block and the two pills at the trailing foot, each pair side by side only where it
  // fits beside Back to Moment's 16 px gap, else stacked; the caret opens the other source lines in place under the line,
  // a block that scrolls inside itself down to 8 px above the highest foot block. Read from their own layouts
  const flightLine = sideways && flight !== null;
  const [sidewaysFit, setSidewaysFit] = useState<{ numbers: boolean; pills: boolean; detailsMaxPx: number | null }>({ numbers: true, pills: true, detailsMaxPx: null });
  useLayoutEffect(() => {
    if (!flightLine) return;
    const ask = document.querySelector('[data-testid="ask-bar"]')?.getBoundingClientRect();
    const block = readoutRef.current?.getBoundingClientRect();
    const line = readoutRef.current?.querySelector('.flight-readout__line')?.getBoundingClientRect();
    const stats = [...(readoutRef.current?.querySelectorAll<HTMLElement>('.flight-readout__stat') ?? [])];
    const pillsRow = document.querySelector<HTMLElement>('[data-testid="flight-pills"]');
    const row = pillsRow?.getBoundingClientRect();
    const pills = [...(pillsRow?.children ?? [])] as HTMLElement[];
    const measured = (r: DOMRect | undefined): r is DOMRect => r !== undefined && r.width > 0 && r.height > 0;
    const numbers = !(measured(ask) && measured(block) && stats.length === 2) || block.left + stats[0]!.offsetWidth + 12 + stats[1]!.offsetWidth <= ask.left - 16;
    const pillsFit = !(measured(ask) && measured(row) && pills.length === 2) || row.right - (pills[0]!.offsetWidth + 10 + pills[1]!.offsetWidth) >= ask.right + 16;
    const feet = [ask, block, row].filter(measured).map((r) => r.top);
    const detailsMaxPx = measured(line) && feet.length > 0 ? Math.max(0, Math.min(...feet) - 8 - (line.bottom + 14)) : null;
    if (numbers !== sidewaysFit.numbers || pillsFit !== sidewaysFit.pills || detailsMaxPx !== sidewaysFit.detailsMaxPx) {
      setSidewaysFit({ numbers, pills: pillsFit, detailsMaxPx });
    }
  });
  // flight-pills-width-one (UIUX-phone3d-READY.md P2, DECIDED-BY-LEAD at the lead's line stamped 06:24 on 29 Nov): upright
  // on the phone, where the craft pill and the photo-view pill do not stand side by side within 1 px, the row stacks (the
  // photo-view pill on the row's line, the craft pill 8 px above it, the readout's foot raised with it; reveal.css). Read
  // from the pills' own laid-out widths, and again when either changes (a craft picked, the font in)
  const uprightPills = phone && !sideways && there;
  const [pillsStacked, setPillsStacked] = useState(false);
  useLayoutEffect(() => {
    const row = uprightPills ? revealRoot.current?.querySelector<HTMLElement>('[data-testid="flight-pills"]') : null;
    if (!row) {
      setPillsStacked(false);
      return undefined;
    }
    const read = () => {
      const rowPx = row.getBoundingClientRect().width;
      const craftPx = row.querySelector('.look-second--with-circle')?.getBoundingClientRect().width ?? 0;
      const viewPx = row.querySelector('[data-testid="cone-pill"]')?.getBoundingClientRect().width ?? 0;
      const stacked = rowPx > 0 && craftPx > 0 && viewPx > 0 && !phonePillsFit(rowPx, craftPx, viewPx);
      setPillsStacked((was) => (was === stacked ? was : stacked));
    };
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(read);
    watch.observe(row);
    for (const pill of row.querySelectorAll('.look-second')) watch.observe(pill);
    return () => watch.disconnect();
  }, [uprightPills, cone, craft?.id, photo.view, viewW, viewH]);
  const [cardHeightPx, setCardHeightPx] = useState(0);
  useLayoutEffect(() => {
    const el = sideways && card.mounted ? revealRoot.current?.querySelector<HTMLElement>('[data-testid="star-card"]') : null;
    if (!el) return setCardHeightPx(0);
    const read = () => setCardHeightPx(el.offsetHeight);
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [sideways, card.mounted, cardStar?.id, viewW, viewH]);
  const sidewaysCard = sideways && phoneCardOpen && cardHeightPx > 0 ? sidewaysCardBox(viewW, viewH, cardHeightPx) : null;
  const pickedMark = sidewaysCard ? (drawnMarks.find((mark) => mark.picked) ?? null) : null;
  const cardShift = sidewaysCard && pickedMark ? cardMarkShift(pickedMark, sidewaysCard) : { xPx: 0, yPx: 0 };
  useLayoutEffect(() => {
    if (!sideways) return undefined;
    const doc = document.documentElement;
    doc.dataset.cardMark = '';
    return () => {
      delete doc.dataset.cardMark;
      doc.style.removeProperty('--card-mark-x');
      doc.style.removeProperty('--card-mark-y');
    };
  }, [sideways]);
  useLayoutEffect(() => {
    if (!sideways) return;
    const length = (value: number) => `${Math.round(value * 10) / 10 || 0}px`;
    document.documentElement.style.setProperty('--card-mark-x', length(cardShift.xPx));
    document.documentElement.style.setProperty('--card-mark-y', length(cardShift.yPx));
  }, [sideways, cardShift.xPx, cardShift.yPx]);
  /** Whether the open phone card covers a mark: held upright, below the sheet's top; on its side, inside the slid sheet. */
  const coveredByPhoneCardAt = (xPx: number, yPx: number) =>
    phoneCardOpen &&
    (sideways
      ? sidewaysCard !== null && coveredBySidewaysCard({ xPx: xPx + cardShift.xPx, yPx: yPx + cardShift.yPx }, sidewaysCard)
      : yPx > phoneCardTopPx(viewH));
  // marks-one-tab-stop-one (UIUX-marks-keys-READY.md part one, RULED 12:09 on 30 Nov): the drawn marks are one Tab stop,
  // the arrows moving between them in the order the marks arrive (1b: every mark drawn, a deep-sky mark among the stars
  // by its own magnitude); a mark under the phone's open card is skipped, as it is inert
  const keyOrder = [...markArrivalRanks(drawnMarks.filter((mark) => !coveredByPhoneCardAt(mark.xPx, mark.yPx))).keys()];
  const marksGroup = useMarkGroup(keyOrder, picked?.id ?? null, revealMarksName(session.sourceAsset?.mediaKind));
  const nonPredictedCardOpen =
    phone && !answer && card.mounted && cardStar !== null && cardStar.evidenceClass !== 'predicted';
  const cardAbovePredicted = nonPredictedCardOpen && phonePredictedRingsDrawn;
  const cardHadAbovePredicted = useRef(false);
  if (!card.mounted) {
    cardHadAbovePredicted.current = false;
  } else if (cardAbovePredicted) {
    cardHadAbovePredicted.current = true;
  }
  const phonePredictedLead = (
    <>
      <EvidenceTag evidenceClass="predicted" />
      {status.kind === 'estimate' ? (
        <p className="reveal-phone-estimate__source">{firstSentenceOf(status.lines[0] ?? '')}</p>
      ) : keptRingsDrawn ? (
        <p className="reveal-phone-estimate__source">{EARLY_SOURCE_WORDS.alignment}</p>
      ) : null}
    </>
  );
  const phoneAlignRefusedUnderAnswer =
    phone && !phoneCompare && !phoneRestoring && !phoneStopped && !skyOnScreen && Boolean(answer) && status.kind === 'unmatched' && keptRingsDrawn;
  const phoneStoppedUnderAnswer = phoneStopped && Boolean(answer) && restoration?.phase === 'stopped' && !restoration.canTryAgain;
  const phoneRestoreLead =
    (phoneRestoring || phoneStopped) && !nonPredictedCardOpen && (!answer || phoneStoppedUnderAnswer) && phonePredictedRingsDrawn
      ? phonePredictedLead
      : null;
  // Released, they come back on the words-in time, all together, not one by one as they first arrived
  const [marksBack, setMarksBack] = useState(false);
  useEffect(() => {
    if (originalPixels) setMarksBack(true);
  }, [originalPixels]);
  const marksClass = marksLayer.leaving ? 'reveal-marks is-leaving' : marksBack ? 'reveal-marks is-back' : 'reveal-marks';
  // At Go there, In this photo leaves: its rows last first, then its title (the motion record)
  const legend = useLeaving(!phone && !there && counts.length > 0, linesLeaveMs(counts.length + 1, leaveMotion));
  // refusedwrap-1 (DECIDED-BY-LEAD 20:44 on 22 Nov; UIUX records it beside UIUX-keepclear-READY.md): in a short laptop
  // window, while the status column's measured box comes within 24 px of In this photo, the legend is not drawn, and it
  // is back as soon as there is room, by the keep-clear rule's own precedence. Only while the column itself carries the
  // drawn rings' tag and source line (the refused alignment, or a refusal after an early pose) and every drawn mark is
  // predicted, so every drawn mark keeps its tag in view.
  const legendRef = useRef<HTMLDivElement>(null);
  const [legendGivesWay, setLegendGivesWay] = useState(false);
  const legendMayGiveWay = !phone && status.kind === 'unmatched' && (keptRefused !== null || earlyKept) && drawnMarks.every((mark) => mark.kind === 'predicted');
  useLayoutEffect(() => {
    const legendBox = legendRef.current?.getBoundingClientRect();
    const column = legendRef.current?.closest('[data-testid="reveal-photo"]')?.querySelector('[data-testid="reveal-status"]');
    const columnBox = column ? blockBoxOf(column)[0] : undefined;
    const near =
      legendMayGiveWay &&
      legendBox !== undefined &&
      legendBox.height > 0 &&
      columnBox !== undefined &&
      columnBox.y1 + LEGEND_CLEAR_PX > legendBox.top &&
      columnBox.x0 < legendBox.right &&
      columnBox.x1 > legendBox.left;
    if (near !== legendGivesWay) setLegendGivesWay(near);
  });
  // restorewhy-warns-1 (UIUX/built-main-76ae.md Drift 2; refusedwrap-1's precedence of 22 Nov 20:44): while a laptop
  // restoration's .restore-why comes within 24 px of the status column's warnings list, .reveal-status__warns (which
  // carries no tag but the Sun sentence's own, which goes with its sentence) gives way so the two never paint over each
  // other, and returns once there is room.
  const warnsRef = useRef<HTMLUListElement>(null);
  const [warnsGivesWay, setWarnsGivesWay] = useState(false);
  // card-notes-one (UIUX-card-notes-READY.md items 7 and 4): the column's warning sentences one press away behind the
  // flight column's caret circle, closed on every new photo and whenever the column's moment is left (as the flight
  // column's own lines close when the flight ends), kept as the person leaves them meanwhile, never on a timer
  const warnsKey = asset?.sha256 ?? '';
  const [warnsOpenFor, setWarnsOpenFor] = useState<string | null>(null);
  const warnsOpen = warnsOpenFor === warnsKey;
  useEffect(() => {
    // Real sky asked for, or a flight: the column's moment is being left
    if (skyShown) setWarnsOpenFor(null);
  }, [skyShown]);
  const photoWarnsFolded = !compareShown && status.warnings.length > 0;
  // card-notes-two (UIUX-card-notes-READY.md items 7 and 11): on the no-match column a daytime or civil twilight Sun
  // sentence, the reason, stays in view under the outcome sentence; every other warning folds behind the circle, which
  // stands after the column's last action (the row's own 10 px), or alone in the row's place; none while aligning
  const daySun = aligning ? undefined : status.warnings.find(isDaylightSunWarning);
  const noMatchFolded = aligning ? [] : status.warnings.filter((warning) => warning !== daySun);
  const noMatchDaySun = daySun !== undefined ? <StatusDaySun warning={daySun} columnTagged={ringsTagged} /> : null;
  // `last` false where a later block of the column holds the last action
  const noMatchActs = (buttons: React.ReactElement[], last = true): React.ReactNode =>
    noMatchFolded.length === 0 || !last ? buttons : buttons.length === 0 ? warnsCaret : [...buttons.slice(0, -1), <div key="caret-row" className="reveal-status__act-row">{buttons.at(-1)}{warnsCaret}</div>];
  const warnsCaret = <ColumnCaret open={warnsOpen} onToggle={() => setWarnsOpenFor(warnsOpen ? null : warnsKey)} className="reveal-notes-caret" testId="status-notes-caret" />;
  useLayoutEffect(() => {
    const warnsBox = warnsRef.current?.getBoundingClientRect();
    const whyBox = restoring ? revealRoot.current?.querySelector('.restore-why')?.getBoundingClientRect() : undefined;
    const near =
      !phone &&
      restoring &&
      warnsBox !== undefined &&
      warnsBox.height > 0 &&
      whyBox !== undefined &&
      whyBox.height > 0 &&
      warnsBox.bottom + LEGEND_CLEAR_PX > whyBox.top &&
      warnsBox.left < whyBox.right &&
      warnsBox.right > whyBox.left;
    if (near !== warnsGivesWay) setWarnsGivesWay(near);
  });
  // While the Real sky layer is still on screen leaving, its line stays with its Simulated tag (AGENTS.md 1.2): the
  // photo's line comes once the layer has gone. Original pixels takes the layer away at once, and the line with it.
  const lastSkyLine = useRef<React.ReactElement | null>(null);
  // The status line for this moment (each moment its own element, keyed: motion-14)
  // The phone's restoration holds the foot: its compare's sentence and Download (D10 item 5), or its wait's row and Cancel (D38)
  // nomatch-leaves-flight-one (DECIDED-BY-LEAD 11:43 and 12:05 on 27 Nov): the phone's no-match screens stand only with no
  // flight on. A flight's sky counts as on screen once its layer reports it drawn, so keyed on that alone they stood over
  // the flight's readout until then (seconds before batch 195's glow, still a moment on a slow phone), and Back to Moment
  // keeps the readout in frame while the flight returns
  const noMatchShown = phone && !skyOnScreen && !there && status.kind === 'unmatched';
  const statusLine: React.ReactElement | null = phoneCompare || phoneRestoring || phoneStopped ? null : noMatchShown && aligning ? (
        // Aligning at phone width (alp-align): the sentence at 654, the one line of hints at 700, "Solve from here"
        // centred at 772 at the approved phone size, 44 px (C30); the close circle cancels
        // UIUX-tagphone-READY.md item C: the person's rings carry the Predicted tag, at full from their first frame
        <PhoneAligningBlock onSolve={onSolveFromHere ? () => onSolveFromHere(personAlignmentOf(aligning.pose), aligning.pose, aligning.from) : undefined} />
      ) : noMatchShown && !answer && keptRefused ? (
        <PhoneAlignRefused
          assetKey={asset?.sha256}
          clip={phoneClip}
          hideTag={cardAbovePredicted}
          inert={phoneCardOpen}
          onAgain={() => setAligning({ pose: keptRefused.pose, from: keptRefused.from })}
          onShowPredictedSky={status.predictedSky ? () => onShowPredictedSky?.() : undefined}
          onRestore={restoreOffered || phoneNoMatchRestore ? () => onRestore?.() : undefined}
        />
      ) : noMatchShown && !answer ? (
        <PhoneNoMatch
          assetKey={asset?.sha256}
          clip={phoneClip}
          inert={phoneCardOpen}
          status={status}
          onShowPredictedSky={() => onShowPredictedSky?.()}
          onAlign={alignOffered ? () => setAligning(alignStart) : undefined}
          onRestore={phoneNoMatchRestore ? () => onRestore?.() : undefined}
          columnLeftPx={sideways && !phoneClip && frame ? frame.leftPx + frame.widthPx + 24 : undefined}
        />
      ) : phone && (!skyLineShown || there) ? null : there ? (
        // The flight's column from the flight's first frame (3D stars, rings and any craft draw before the panorama
        // finishes loading, and through a Back to Moment return); the Milky Way line waits for the glow, or the dome while steering, below
        <div key="there" ref={columnFade} className="reveal-status" data-testid="reveal-status" data-moment="there" role="status">
          <EvidenceTag evidenceClass="simulated" />
          {/* flight-column-one: the tag, its caret and D27's first sentence stand through the whole flight; every other line
              one press away, in place under the first sentence */}
          <ColumnCaret open={columnOpen} onToggle={() => setColumnOpen((open) => !open)} />
          {cone ? (
            <>
              <p className="reveal-status__line">{CONE_LINES.spec}</p>
              {columnOpen && (
                <>
                  <p className="reveal-status__line">{CONE_LINES.view}</p>
                  <p className="reveal-status__line">{CONE_LINES.stars}</p>
                  {ringsMatched && <p className="reveal-status__line">{CONE_LINES.rings}</p>}
                  {noDistanceSentence(noDistance) && <p className="reveal-status__line">{noDistanceSentence(noDistance)}</p>}
                </>
              )}
            </>
          ) : (
            <>
              <p className="reveal-status__line">{FLIGHT_LINES.spec}</p>
              {columnOpen && (
                <>
                  <p className="reveal-status__line">{FLIGHT_LINES.stars}</p>
                  {ringsMatched && <p className="reveal-status__line">{ringsLine(photo)}</p>}
                  {noDistanceSentence(noDistance) && <p className="reveal-status__line">{noDistanceSentence(noDistance)}</p>}
                  {/* The sky's line names what is drawn: the glow (the dome while steering), or the photograph until the glow comes */}
                  {flightSkyLine && <p className="reveal-status__line">{flightSkyLine}</p>}
                </>
              )}
              {/* While steering, D26 item 6's plain lines at 13 px, ink 66 percent */}
              {steering &&
                steerLines(flownStarName, steered?.atFloor === true).map((line) => (
                  <p key={line} className="reveal-status__line" data-testid="steer-line" style={{ fontSize: 13, color: 'rgba(244, 243, 239, 0.66)' }}>
                    {line}
                  </p>
                ))}
              {/* While a craft is drawn (outside the cone view), D26's own line names its models' source
                  (UIUX-tagphone-READY.md item F1); the phone keeps it in its details sheet */}
              {columnOpen && craft && <p className="reveal-status__line">{CRAFT_PICKER_FOOT}</p>}
            </>
          )}
        </div>
      ) : skyLeaving && lastSkyLine.current ? (
        lastSkyLine.current
      ) : skyOnScreen || skyLeaving ? (
        <div key="real-sky" className={phone ? 'reveal-status is-phone' : 'reveal-status'} data-testid="reveal-status" data-moment="real-sky" role="status">
          <EvidenceTag evidenceClass="simulated" />
          {/* A verified solve always carries its residual (the contract); without one no "within" is claimed and no sentence shows */}
          {residual !== null && (
            <p className="reveal-status__line">{pointsShown ? realSkyPointsSentence(residual, photo) : realSkySentence(residual, photo)}</p>
          )}
        </div>
      ) : status.kind === 'unmatched' ? (
        <div key="unmatched" className={ringsTagged ? 'reveal-status is-unmatched has-predicted' : 'reveal-status is-unmatched'} data-testid="reveal-status" data-moment="unmatched" role="status">
          {ringsTagged && <EvidenceTag evidenceClass="predicted" />}
          {compareShown ? (
            // Restored here too: the fixed sentence leads; the warnings stay under it, one press away (card-notes-two),
            // a daylight Sun sentence above Download as above the column's other actions
            <>
              {restoredNote}
              {noMatchDaySun}
              {downloadAction}
              {noMatchFolded.length > 0 && <div className="reveal-status__act">{warnsCaret}</div>}
            </>
          ) : aligning ? (
            // Aligning (D24): what to do, how, Solve from here and Cancel 10 px apart, then the live readout and where the
            // start came from
            <>
              <p className="reveal-status__lead align-lead">Drag the stars onto the dots you see.</p>
              <div className="align-help">
                <span>Drag to move</span>
                <span>Ctrl and drag to turn</span>
                <span>Scroll or pinch to scale</span>
                {/* align-zoom-1 (UIUX-alignzoom-READY.md item 7, the lead's words) */}
                <span>Double-click to see the photo full size</span>
              </div>
              <div className="align-acts">
                {onSolveFromHere && <MainAction label="Solve from here" onClick={() => onSolveFromHere(personAlignmentOf(aligning.pose), aligning.pose, aligning.from)} />}
                <SecondAction label="Cancel" onClick={() => setAligning(null)} />
              </div>
              <p className="align-readout" data-testid="align-readout">
                {alignReadout(aligning.pose)}
                <br />
                {alignStartWords(aligning.from)}
              </p>
            </>
          ) : keptRefusal !== null ? (
            <div className="align-refused">
              <p className="reveal-status__lead">{keptRefusal}</p>
              {noMatchDaySun}
              {(restoreOffered || noMatchFolded.length > 0) && (
                <div className="align-refused__acts">{noMatchActs(restoreOffered ? [<SecondAction key="restore" label="Restore" onClick={() => onRestore?.()} />] : [])}</div>
              )}
            </div>
          ) : keptRefused ? (
            // Refused after Solve from here (D24 step 4): the alignment kept, drawn as predicted at its pose
            <div className="align-refused">
              <p className="reveal-status__lead">No stars matched near your alignment.</p>
              {noMatchDaySun}
              <p className="align-refused__kept">Your alignment is kept, drawn as predicted.</p>
              <div className="align-refused__acts">
                {noMatchActs([
                  <MainAction key="again" label="Line it up again" onClick={() => setAligning({ pose: keptRefused.pose, from: keptRefused.from })} />,
                  ...(status.predictedSky ? [<SecondAction key="predicted" label="Show predicted sky" onClick={() => onShowPredictedSky?.()} />] : []),
                  ...(restoreOffered ? [<SecondAction key="restore" label="Restore" onClick={() => onRestore?.()} />] : []),
                ])}
              </div>
            </div>
          ) : (
            <>
              {status.lines.map((line) => (
                <p key={line} className="reveal-status__lead">
                  {line}
                </p>
              ))}
              {/* card-notes-two (item 11): a daytime or civil twilight Sun sentence, the reason, kept under the sentence */}
              {noMatchDaySun}
              {/* D25 item 5 under the tag rule (UIUX-tagplaces-DECIDED-BY-LEAD.md place 4): the early marks' source line kept */}
              {earlyKept && <p className="reveal-status__from">{EARLY_SOURCE_WORDS[early!.source]}</p>}
              {status.predictedSky && noMatchActs([<MainAction key="predicted" label="Show predicted sky" onClick={() => onShowPredictedSky?.()} />], !(alignOffered || restoreOffered))}
              {/* Line it up yourself 16 px under Show predicted sky (D24), Restore 10 px under it (D10; the lead, 06:39) */}
              {(alignOffered || restoreOffered) && (
                <div className="reveal-status__act">
                  {noMatchActs([
                    ...(alignOffered ? [<SecondAction key="align" label="Line it up yourself" onClick={() => setAligning(alignStart)} />] : []),
                    ...(restoreOffered ? [<SecondAction key="restore" label="Restore" onClick={() => onRestore?.()} />] : []),
                  ])}
                </div>
              )}
              {/* card-notes-two (item 7): with no action, the circle alone in the row's place */}
              {noMatchFolded.length > 0 && !status.predictedSky && !alignOffered && !restoreOffered && <div className="reveal-status__act">{warnsCaret}</div>}
            </>
          )}
          {/* card-notes-two (item 7): the other warnings one press away; open, the hairline and the list under the row */}
          {noMatchFolded.length > 0 && warnsOpen && (
            <ul ref={warnsRef} className="reveal-status__warns" style={warnsGivesWay ? { visibility: 'hidden' } : undefined}>
              {noMatchFolded.map((warning) => (
                <StatusWarnItem key={warning} warning={warning} columnTagged={ringsTagged} />
              ))}
            </ul>
          )}
        </div>
      ) : (
      <div key="photo" className={status.kind === 'estimate' ? 'reveal-status has-predicted' : 'reveal-status'} data-testid="reveal-status" data-moment="photo" role="status">
        {compareShown ? (
          // Once restored, the status place holds the fixed sentence (REQ-RST-9.3), verbatim
          <>
            {restoredNote}
            {downloadAction}
          </>
        ) : (
          <>
            {status.tag && <EvidenceTag evidenceClass={status.tag} />}
            {status.lines.map((line) => (
              <p key={line} className="reveal-status__line">
                {line}
              </p>
            ))}
            {/* Matched after Solve from here (D24 step 5): one more status line */}
            {kept && status.kind === 'calibrated' && <p className="reveal-status__line">Found near your alignment</p>}
          </>
        )}
        {/* card-notes-one (UIUX-card-notes-READY.md item 7): the warnings one press away, the circle after Restore, or
            alone in the row's place; open, the hairline and the list in place under the row */}
        {(restoreOffered || photoWarnsFolded) && (
          <div className="reveal-status__act">
            {restoreOffered && photoWarnsFolded ? (
              <div className="reveal-status__act-row">
                <SecondAction label="Restore" onClick={() => onRestore?.()} />
                {warnsCaret}
              </div>
            ) : restoreOffered ? (
              <SecondAction label="Restore" onClick={() => onRestore?.()} />
            ) : (
              warnsCaret
            )}
          </div>
        )}
        {photoWarnsFolded && warnsOpen && (
          <ul ref={warnsRef} className="reveal-status__warns" style={warnsGivesWay ? { visibility: 'hidden' } : undefined}>
            {status.warnings.map((warning) => (
              <StatusWarnItem key={warning} warning={warning} columnTagged={status.tag === 'predicted'} />
            ))}
          </ul>
        )}
      </div>
      );
  // The line that just gave way to another moment's stays while its words go (the motion record): no longer a
  // status for a screen reader, and taking no input
  const [outgoing, setOutgoing] = useState<React.ReactElement | null>(null);
  const latestLine = useRef<React.ReactElement | null>(statusLine);
  const lineKey = statusLine?.key ?? null;
  useEffect(() => {
    const before = latestLine.current;
    if (!before || before.key === lineKey || !(before.props as { 'data-moment'?: string })['data-moment']) return undefined;
    // motion-seams-one (AUDIT-D on flight-anim-one version two): a tag leaves on its layer's last frame, never after, so
    // Real sky's line plays no words out of its own once its layer has gone (faded out, or taken at once)
    if (before.key === 'real-sky' && !skyLayerOn) return undefined;
    setOutgoing(before);
    const timer = setTimeout(() => setOutgoing(null), leaveMotion.wordsOutMs);
    return () => clearTimeout(timer);
  }, [lineKey]);
  useEffect(() => {
    latestLine.current = statusLine;
    if (statusLine?.key === 'real-sky') lastSkyLine.current = statusLine;
    else if (!skyLeaving) lastSkyLine.current = null;
  });
  const outgoingLine = outgoing
    ? React.cloneElement(outgoing as React.ReactElement<Record<string, unknown>>, {
        key: `leaving-${outgoing.key}`,
        className: `${(outgoing.props as { className: string }).className} is-leaving`,
        role: undefined,
        'data-testid': 'reveal-status-leaving',
        inert: true,
      })
    : null;

  // The flight's other source lines, as the phone's details words them (D30 item 5); held on its side, in place under the line
  const flightDetailLines = [
    FLIGHT_LINES.spec,
    FLIGHT_LINES.stars,
    ...(ringsMatched ? [ringsLine(photo)] : []),
    ...(noDistanceSentence(noDistance) ? [noDistanceSentence(noDistance)!] : []),
    ...(flightSkyLine ? [flightSkyLine] : []),
    ...(craft && craftSpeedSource(craft) ? [craftSpeedSource(craft)!] : []),
    ...(craft ? [CRAFT_PICKER_FOOT] : []),
  ];

  return (
    <div
      ref={revealRoot}
      className={`${phone ? 'reveal-photo is-phone' : 'reveal-photo'}${phoneScroll ? ' is-scroll' : ''}${lockOn ? ' is-locking' : ''}`}
      data-testid="reveal-photo"
      data-hud-interactive="true"
      data-arriving={arriving ? 'true' : undefined}
      data-card-above-predicted={cardAbovePredicted || cardHadAbovePredicted.current ? 'true' : undefined}
      onScroll={onRevealScroll}
    >
      {/* names-drawn-width-one: where a name is laid out to measure it, never seen */}
      {names.measurable && <span ref={names.hostRef} aria-hidden="true" style={NAME_MEASURE_STYLE} />}
      {/* The room to scroll to Restore, 16 px under Ask out loud (D38 item 1) */}
      {phoneRestoreOffered && <div className="reveal-phone-room" aria-hidden="true" />}
      {skyMounted && !originalPixels && !earthOnly && <RealSkyLayer session={framed} rect={frame} viewportWidthPx={viewW} viewportHeightPx={viewH} leaving={!skyShown} onDrawn={setSkyDrawn} onGlowDrawn={setGlowDrawn} onGlowFailed={setGlowFailed} onPointsShown={setPointsShown} flightStarsDrawn={there && flightStarsDrawn && flightSkyIn} phone={phone} there={there} readoutTopPx={phone && there ? readoutTopPx : null} shift={arrivalMove} />}
      {/* go-there-through-one F2 (FIELD's break at the laptop, 27 Nov): a drag takes the steering on the laptop as on the
          phone, the flight flying on its own (onTakeSteering) or resting with no star ahead (onDragSky) */}
      {/* reduce-motion-start-one and goto-black-one: the flight's layers in one box, clear over the photo until their sky is
          in; only Reduce Motion fades it in */}
      {flightLayersOn && (
        <div
          data-testid="flight-layers"
          className={shadeLeaving ? 'flight-layers is-shade-leaving' : 'flight-layers'}
          data-sky-in={flightSkyIn ? 'true' : 'false'}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none', ...(reducedStart ? { opacity: flightSkyIn ? 1 : 0, transition: REDUCED_START_DISSOLVE } : flightSkyIn ? {} : { opacity: 0 }), ...(shadeLeaving ? ({ '--real-sky-shade-mask': realSkyShadeMask(shadeLeaving) } as React.CSSProperties) : {}) }}
        >
          <FlightStarsLayer session={session} viewportWidthPx={viewW} viewportHeightPx={viewH} craft={craft} onSuitReadout={phone ? undefined : setSuitReadout} craftFraming={phone ? phoneCraftFraming(viewW, readoutTopPx ?? viewH - PHONE_READOUT_FOOT_PX) : undefined} cone={cone} onNoDistanceCount={setNoDistance} phone={phone} steering={steering} freeFlight={freeFlight} onPressSky={phone ? undefined : () => (freeFlight ? onEndFreeFlight?.() : setSteeringAsked((on) => !on))} onDragSky={steering ? undefined : phone ? onPhoneSteer : () => setSteeringAsked(true)} onSteer={setSteered} autopilot onTakeSteering={phone ? onPhoneSteer : () => setSteeringAsked(true)} onSkyDome={setDomeDrawn} onStarsDrawn={setFlightStarsDrawn} />
        </div>
      )}
      {rect && <PhotoCorners rect={rect} />}

      {leader.mounted && leaderShape && !earthOnly && (
        <svg className={`reveal-leader${leaderShape.predicted ? ' is-predicted' : ''}${leader.leaving ? ' is-leaving' : ''}`} data-testid="reveal-leader" aria-hidden="true" focusable="false">
          <path pathLength={1} d={leaderShape.d} />
        </svg>
      )}

      {/* The compare (D10) in the photo's own frame, over the original the stage draws, with no marks over it (D15) */}
      {compareShown && drawable && frame && restoration?.phase === 'done' && asset && (
        <RestoreCompare
          onRestoredDrawn={setRestoredDrawn}
          key={asset.sha256}
          rect={frame}
          src={shownVersion ? restoredSource(asset.sha256, shownVersion) : restoration.variantUrl}
          originalSrc={originalSrc}
          originalOrientation={originalTurn}
          fade={SIDE_FADE}
          orientation={shownVersion && shownVersion.id !== restoration.job.variantId ? shownVersion.orientation : restoration.orientation}
          maxZoom={asset.mediaKind === 'video' ? 1 : uprightWidth / Math.max(1, frame.widthPx)}
          onZoomed={setCompareZoomed}
          openAt={compareOpenAt(marks.filter((mark) => mark.kind === 'catalog'), frame)}
          clipParent={asset.mediaKind === 'video' ? clipVideo : undefined}
          labelHost={compareLabelHost}
        />
      )}

      {/* The phone's compare (D10 item 5, D34) in the slot, the pictures where the stage draws the photo or clip; no zoom
          is drawn for the phone, and only matched marks stay over it (D15) */}
      {phoneCompare && frame && asset && phoneCompareSrc !== null && (
        <RestoreCompare
          onRestoredDrawn={setRestoredDrawn}
          key={asset.sha256}
          rect={frame}
          slot={phoneSlotRect(frame, viewW, viewH)}
          src={phoneCompareSrc}
          originalSrc={originalSrc}
          originalOrientation={originalTurn}
          orientation={phoneCompareOrientation}
          clipParent={asset.mediaKind === 'video' ? clipVideo : undefined}
          labelHost={compareLabelHost}
        />
      )}

      {aligning && frame && asset && (() => {
        const onPose = (pose: AlignPose) => setAligning((now) => (now ? { ...now, pose } : now));
        // The photo at its own pixels (1:1) when it is drawn smaller than that; a photo drawn at or above them has no zoom
        const fullScale = uprightWidth / Math.max(1, frame.widthPx);
        const onZoomAt = (xPx: number, yPx: number) => {
          if (alignZoom) setAlignZoom(null);
          else if (fullScale > 1) setAlignZoom({ u: (xPx - frame.leftPx) / frame.widthPx, v: (yPx - frame.topPx) / frame.heightPx });
        };
        // Inside the photo's own frame on screen (the phone's slot), the point at its centre, the frame always covered
        const box = phone ? phoneSlotRect(frame, viewW, viewH) : clippedToView(frame, viewW, viewH);
        const widthPx = frame.widthPx * fullScale;
        const heightPx = frame.heightPx * fullScale;
        const clamp = (at: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, at));
        const zoomed = alignZoom && {
          leftPx: clamp(box.leftPx + box.widthPx / 2 - alignZoom.u * widthPx, box.leftPx + box.widthPx - widthPx, box.leftPx),
          topPx: clamp(box.topPx + box.heightPx / 2 - alignZoom.v * heightPx, box.topPx + box.heightPx - heightPx, box.topPx),
          widthPx,
          heightPx,
        };
        const pictureStyle: React.CSSProperties = zoomed === null ? {} : {
          position: 'absolute',
          left: `${zoomed.leftPx}px`,
          top: `${zoomed.topPx}px`,
          width: `${zoomed.widthPx}px`,
          height: `${zoomed.heightPx}px`,
          maxWidth: 'none',
          display: 'block',
          // Turned by its own tag, as the stage draws it; no filter, no stretch: the pixels are only drawn larger
          imageOrientation: 'from-image',
        };
        // One wrapper and one layer for both views (the picture's place held by null), so the layer, and what its
        // pointers saw, lives across the toggle
        return (
          <div
            className="align-zoom"
            {...(zoomed
              ? {
                  'data-testid': 'align-zoom',
                  style: { clipPath: `inset(${box.topPx}px ${viewW - box.leftPx - box.widthPx}px ${viewH - box.topPx - box.heightPx}px ${box.leftPx}px)` },
                }
              : {})}
          >
            {zoomed === null ? null : asset.mediaKind === 'video' ? (
              <video
                src={asset.uri}
                muted
                playsInline
                preload="auto"
                aria-hidden="true"
                style={pictureStyle}
                onLoadedMetadata={(event) => {
                  event.currentTarget.currentTime = session.currentSourceTimeSec;
                }}
              />
            ) : drawnPhoto.kind === 'copy' ? (
              // The copy in the zoomed photo's own box, turned upright inside it (drawnPhoto.ts)
              <div aria-hidden="true" style={(({ imageOrientation: _byTag, ...frame }) => frame)(pictureStyle)}>
                <img
                  src={drawnPhoto.src}
                  alt=""
                  draggable={false}
                  style={{
                    position: 'absolute',
                    maxWidth: 'none',
                    display: 'block',
                    ...turnedImageStyle({ leftPx: 0, topPx: 0, widthPx: zoomed.widthPx, heightPx: zoomed.heightPx }, drawnPhoto.orientation),
                  }}
                />
              </div>
            ) : (
              <img src={asset.uri} alt="" aria-hidden="true" draggable={false} style={pictureStyle} />
            )}
            <AlignLayer
              rect={zoomed ?? frame}
              wholeRect={zoomed ? frame : undefined}
              pose={aligning.pose}
              targets={alignTargetList}
              phone={phone}
              clear={keepClear}
              onPose={onPose}
              onZoomAt={onZoomAt}
            />
          </div>
        );
      })()}

      {/* Refused after Solve from here (D24 step 4): the rings stay amber and dashed at the kept pose */}
      {keptRefused && frame && <StillAlignMarks rect={frame} placed={placedAtPose(alignTargetList, keptRefused.pose)} clear={keepClear} handOver phone={phone} />}
      {/* Refused after an early pose (D25 point 5): the early marks stay still and amber where the pose put them */}
      {earlyKept && <StillAlignMarks rect={frame!} placed={early!.marks} clear={keepClear} />}

      {/* The lock-on (D25 point 2): each early mark travels from its pose place to its solve place, together; those the
          solve does not place leave. Drawn as the early marks were, amber and dashed, taking no pointer */}
      {lockOn && lockOnFromEndMs > 0 && !lockOnFromDone &&
        (phone ? (
          // The phone's lock-on (section six, DECIDED-BY-LEAD 24 Nov 12:58): the Predicted tag and the source line stand
          // in their wait places until the last lock-on mark has gone
          <div className="lockon-from is-phone" data-testid="lockon-from">
            <span className="work-phone-early__tag">
              <EvidenceTag evidenceClass="predicted" />
            </span>
            <p className="work-phone-early__from">{EARLY_SOURCE_WORDS[lockOnEarly!.source]}</p>
          </div>
        ) : (
          <div className="lockon-from" data-testid="lockon-from">
            <p className="reveal-status__from">{EARLY_SOURCE_WORDS[lockOnEarly!.source]}</p>
          </div>
        ))}
      {lockOn && (
        <div className="lockon" data-testid="lockon" aria-hidden="true">
          {lockOn.travelling.map((t) => (
            <LockOnMark key={t.id} className={phone ? 'align-layer is-still lockon-mark is-travelling is-phone' : 'align-layer is-still lockon-mark is-travelling'} xPx={t.fromXPx} yPx={t.fromYPx} name={t.name} nameOnLeft={t.nameOnLeft} dxPx={t.toXPx - t.fromXPx} dyPx={t.toYPx - t.fromYPx} />
          ))}
          {lockOn.leaving.map((l) => (
            <LockOnMark key={l.id} className={phone ? 'align-layer is-still lockon-mark is-leaving is-phone' : 'align-layer is-still lockon-mark is-leaving'} xPx={l.xPx} yPx={l.yPx} name={l.name} nameOnLeft={l.nameOnLeft} />
          ))}
        </div>
      )}

      {handing && <MeasuredHandOver marks={handing} matched={matchedRanks} phone={phone} />}

      {marksShown && !earthOnly && !(compareShown && compareZoomed) && (
      <div className={marksClass} data-testid="reveal-marks" inert={marksLayer.leaving} style={{ '--mark-n': arrivingMarks.length } as React.CSSProperties} {...marksGroup.groupProps}>
        {drawnMarks.map((mark) =>
          mark.uncertaintyPx === null ? null : (
            <svg
              key={`may-be-off-${mark.finding.id}`}
              className="reveal-mark__may-be-off"
              data-testid={`reveal-mark-ring-${mark.finding.id}`}
              aria-hidden="true"
              style={{ left: `${mark.xPx}px`, top: `${mark.yPx}px`, width: `${2 * mark.uncertaintyPx + 2}px`, height: `${2 * mark.uncertaintyPx + 2}px` }}
              viewBox={`${-mark.uncertaintyPx - 1} ${-mark.uncertaintyPx - 1} ${2 * mark.uncertaintyPx + 2} ${2 * mark.uncertaintyPx + 2}`}
            >
              <circle r={mark.uncertaintyPx} />
            </svg>
          )
        )}
        {/* mark-press-nearest-one: a matched star's ring is never hidden under a predicted symbol drawn above it, so the
            predicted marks are drawn first and the matched ones over them (by order, with no z-index, which would lift the
            marks over the compare's labels drawn after them) */}
        {[...drawnMarks.filter((m) => m.kind === 'predicted'), ...drawnMarks.filter((m) => m.kind !== 'predicted')].map((mark) => {
          const coveredByPhoneCard = coveredByPhoneCardAt(mark.xPx, mark.yPx);
          return (
            <button
              key={mark.finding.id}
              type="button"
              className={`${MARK_CLASS[mark.kind]}${lockOn?.lockedIds.has(mark.finding.id) ? ' is-locked-on' : ''}${fromMeasured.has(mark.finding.id) ? ' is-from-measured' : ''}${mark.deepSky !== null && !mark.picked ? ' is-deepsky' : ''}${mark.picked ? ' is-picked' : ''}${mark.nameOnLeft ? ' is-left' : ''}`}
              data-testid={`reveal-mark-${mark.finding.id}`}
              data-evidence-class={mark.finding.evidenceClass}
              inert={coveredByPhoneCard}
              data-mark-id={mark.finding.id}
              tabIndex={!coveredByPhoneCard && marksGroup.tabStop === mark.finding.id ? 0 : -1}
              aria-label={
                getMarkerVisualSpec({ evidenceClass: mark.finding.evidenceClass, title: mark.finding.title, isSelected: mark.picked, isFocused: false, isHovered: false })
                  .ariaDescription
              }
              aria-pressed={mark.picked}
              style={{ left: `${mark.xPx}px`, top: `${mark.yPx}px`, '--mark-i': arrival.get(mark.finding.id) } as React.CSSProperties}
              onClick={(event) => {
                // mark-press-nearest-one: a key press (no pointer) opens this mark; a pointer's press inside a mark's own
                // ring opens that mark, also under a neighbour's drawn name (names-ring-clear-one, N5); else a press on a
                // mark's name opens that mark (version two, AUDIT-C's D4: a name is its mark's own, even where another
                // mark's square is drawn over it), read from the names' laid-out boxes; else the nearest mark whose target
                // holds it, matched before predicted at an equal distance (markPress.ts)
                const layerEl = event.currentTarget.parentElement;
                const layer = layerEl?.getBoundingClientRect();
                const pressable = drawnMarks.filter((m) => !coveredByPhoneCardAt(m.xPx, m.yPx));
                const nameBoxOf = (m: RevealMark) => {
                  const n = layerEl?.querySelector(`[data-testid="reveal-mark-${m.finding.id}"] .reveal-mark__name`)?.getBoundingClientRect();
                  return n && layer ? { x0: n.left - layer.left, y0: n.top - layer.top, x1: n.right - layer.left, y1: n.bottom - layer.top } : null;
                };
                const pressed =
                  event.detail > 0 && layer
                    ? pressedMark(pressable, { xPx: event.clientX - layer.left, yPx: event.clientY - layer.top }, nameBoxOf, (m) => markRingPx(m, phone))
                    : null;
                const chosen = pressed ?? mark;
                onSelectFinding(chosen.finding.id, { xPx: chosen.xPx, yPx: chosen.yPx });
              }}
            >
              <MarkGlyph mark={mark} phone={phone} />
              {mark.name !== null && <span className="reveal-mark__name">{mark.name}</span>}
            </button>
          );
        })}
      </div>
      )}

      {pressHintStar && (
        <p
          ref={pressHintRef}
          className={HINT_CLASS[pressHintPlace]}
          data-testid="reveal-hint"
          aria-hidden={pressHintUnseen ? true : undefined}
          style={{ left: `${pressHintStar.xPx}px`, top: `${pressHintStar.yPx}px`, ...(pressHintUnseen ? { visibility: 'hidden' as const } : {}) }}
        >
          {threeDAsked ? 'Press a star to fly to it in 3D.' : 'Press a star to open it.'}
        </p>
      )}

      {/* The compare's Original and Restored, above the marks and under the answer and the star card */}
      {compareOn && <div ref={setCompareLabelHost} />}

      {!phone && (
      <button type="button" className="reveal-word" data-testid="reveal-home" onClick={onHome}>
        <Logo sizePx={21} />
      </button>
      )}

      {/* There on the phone the Simulated tag rides in the readout (#p-there) */}
      {statusLine}
      {outgoingLine}

      {answer && <AnswerPanel key={`${answer.heard}|${answer.sentence}`} shown={answer} solution={session.observationSolution} onClose={() => onCloseAnswer?.()} phone={phone} footPx={answerFootPx ?? clipAnswerFootPx} />}

      {(!answer || phone) && shownFlight && !cone && (
        <section
          ref={phone ? readoutRef : setLaptopReadout}
          className={phone ? (returning ? 'flight-readout is-phone is-returning' : 'flight-readout is-phone') : `flight-readout${suitReadoutClasses(suitReadout)}${readoutSwapping ? ' is-swapping' : ''}${returning ? ' is-leaving' : ''}`}
          inert={returning && !phone}
          id={phone ? undefined : 'flight-readout'}
          data-testid="flight-readout"
          aria-label={readoutFree ? 'Your view' : shownFlight.name}
          style={phone && details && !flightLine ? { visibility: 'hidden' } : undefined}
          data-stacked={flightLine && !sidewaysFit.numbers ? '' : undefined}
        >
          {flightLine ? (
            // 6a: the Simulated tag, D27's first sentence 10 px after it on one line, the caret 12 px after the sentence
            <div className="flight-readout__line">
              <EvidenceTag evidenceClass="simulated" />
              <p className="flight-readout__note">{FLIGHT_LINES.spec}</p>
              <DetailsCircle open={details} onToggle={() => setDetails((on) => !on)} />
            </div>
          ) : phone ? (
            <PhoneTagRow open={false} onToggle={() => setDetails(true)} />
          ) : (
            // suit-readout-look-one: the head line, the Simulated tag first in the DOM, then the drawn craft's name as the
            // hangar writes it, Fly on your own included; Your view keeps the tag alone (UIUX-suit-readout-READY.md item 4)
            <div className="flight-readout__head">
              <EvidenceTag evidenceClass="simulated" />
              {/* (version three: held, the name stands in the head line unseen, so the hairline's end is measured past it) */}
              {craft && (readoutCraftWords ? <span className="flight-readout__craft">{craft.name}</span> : <span className="flight-readout__craft" data-held="" aria-hidden>{craft.name}</span>)}
            </div>
          )}
          {flightLine && details && (
            // The other source lines in place under the tag line, as the phone's details sheet words them
            <ul className="flight-readout__details" data-testid="flight-details" style={sidewaysFit.detailsMaxPx === null ? undefined : { maxHeight: `${sidewaysFit.detailsMaxPx}px` }}>
              {flightDetailLines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {/* On the phone, where no status line shows, the readout keeps D27's first sentence in view and the rest one
              press away behind the circle (D30 items 2b and 5; AGENTS.md 1.2) */}
          {phone && !flightLine && (
            <p className="flight-readout__note">
              {FLIGHT_LINES.spec}
              {/* D30 item 6: while steering, its line under the first sentence, at ink 66 percent */}
              {steering && (
                <>
                  <br />
                  <span data-testid="steer-line" style={{ color: 'var(--look-ink-2)' }}>
                    {phoneSteerLine(flownStarName)}
                  </span>
                </>
              )}
            </p>
          )}
          {/* Under an open answer the phone keeps only the tag row and the first sentence (tag place B) */}
          {!answer && (
            <>
              {/* predicted-star-flight-tag-one (UIUX-predflight-READY.md item 2, ruled 24 Nov; the lead 30 Nov 11:39): a
                  predicted star flies with its card's Predicted tag by its name the whole way, set above the name as the
                  card sets it and at the card's spacing, so it never flies as if it were found in the photo */}
              {flownTarget?.evidenceClass === 'predicted' && !readoutFree && (
                <div data-testid="flight-predicted-tag" style={{ margin: phone ? '22px 0 0' : '16px 0 0' }}>
                  <EvidenceTag evidenceClass="predicted" />
                </div>
              )}
              {/* free-flight-no-star-name-one (FIELD's F1; UIUX 04:07): free flight has no target, so no star's name stands
                  over the camera's own distance: no title and no figures, the view's own line in their place */}
              {!readoutFree && <h1>{shownFlight.name}</h1>}
              {/* A number under a target's name is that target's or none (flight-readout-nodistance-one, ruled 20:09 on 24
                  Nov): with no distance, the recorded line in the numbers' place and the camera's own distance apart, in
                  the view's own word; free flight has no target and no name (D26 item 6; UIUX 04:07 on 1 Dec) */}
              {readoutFree ? (
                <p className="flight-readout__view is-free">{yourViewLine(shownFlight.fromEarthLy)}</p>
              ) : shownFlight.toStarLy === null ? (
                <>
                  <p className="flight-readout__nodistance">{NO_DISTANCE_LINE}</p>
                  <p className="flight-readout__view">{yourViewLine(shownFlight.fromEarthLy)}</p>
                </>
              ) : (
              <div className="flight-readout__stats">
                {shownFlight.toStarLy !== null && (
                  <div className="flight-readout__stat">
                    {/* readout-units-one: every distance in Celestia's bands, ly, au or km (nearStar.ts readoutDistance) */}
                    <b>
                      {threeFigures(readoutDistance(shownFlight.toStarLy).value)}
                      <small>{readoutDistance(shownFlight.toStarLy).unit}</small>
                    </b>
                    <span>{`to ${shownFlight.name}`}</span>
                  </div>
                )}
                <div className="flight-readout__stat">
                  <b>
                    {threeFigures(readoutDistance(shownFlight.fromEarthLy).value)}
                    <small>{readoutDistance(shownFlight.fromEarthLy).unit}</small>
                  </b>
                  <span>from Earth</span>
                </div>
              </div>
              )}
              {/* D26 item 7: while the person steers, the flight's own speed; and while the flight flies on its own, through
                  the approach and at the floor (speed-line-own-one, DECIDED-BY-LEAD 27 Nov 23:34, F4); under the distances
                  since suit-readout-look-one (was under the Simulated tag) */}
              {(steering || approaching) && steered && !phone && (
                <p key={`speed-${swapKey}`} data-testid="steer-speed" className="flight-readout__speed">
                  {steeringSpeedLine(steered.speedPcPerS)}
                </p>
              )}
              {/* speed-line-whole-one (F4a): through Go there's camera flight, before the star layer reports, the readout's own fall */}
              {!steered && !phone && <CameraFlightSpeedLine key={`camera-speed-${swapKey}`} toStarLy={shownFlight.toStarLy} />}
              {/* suit-readout-place-one version three (the lead's 07:14 line, AUDIT-D's slowed count): on the laptop the craft's
                  lines held back from the block are kept in it unseen (reveal.css), so it is measured and placed by the craft
                  for its whole height before they join, and placed once */}
              {tripShown && craft && picked && (
                <PilotTrip craft={craft} starName={shownFlight.name} starDistancePc={(placeFinding(picked) as { distancePc: number }).distancePc} flightSeconds={flightSeconds} phone={phone} named={phone} held={!phone && !readoutCraftWords} />
              )}
            </>
          )}
          {dragHintShown && !answer && (
            <p className="flight-readout__hint" data-testid="drag-hint">
              {restHintLine({ cone: false, starName: flownStarName })}
            </p>
          )}
          {/* Version two (AUDIT-D's second finding): held on its side the steering line (D30 item 6) stands in the rest
              hint's place, the foot line of the leading block, at ink 66 percent as upright; the rest hint is not shown
              while the person steers */}
          {flightLine && steering && !answer && (
            <p className="flight-readout__hint" data-testid="steer-line" style={{ color: 'var(--look-ink-2)' }}>
              {phoneSteerLine(flownStarName)}
            </p>
          )}
        </section>
      )}

      {/* motion-seams-one: at Back to Moment the views row leaves on words out at the press, taking no input as it goes (a
          host with no box of its own, so the row stands where it stood) */}
      {there && (
        <div className={returning ? 'flight-pills-host is-leaving' : 'flight-pills-host'} inert={returning} style={{ display: 'contents' }} data-stacked={flightLine && !cone && !sidewaysFit.pills ? '' : undefined} data-upright-stacked={uprightPills && pillsStacked ? '' : undefined}>
          {/* cone-pill-no-pose-one (UIUX-predflight-READY.md item 4, RULED): the photo's view is offered only where it can be
              drawn, never in a flight from the predicted sky over a photo with no solve and no pose estimate */}
          <FlightPills craftPill={<CraftPicker craft={craft} onPick={setCraft} phone={phone} />} cone={cone} onCone={() => setConeAsked((on) => !on)} phone={phone} photoView={photo.view} showCone={coneDrawable(session)} />
        </div>
      )}
      {phone && there && details && (cone || !flightLine) && (
        <DetailsSheet
          lines={cone ? [CONE_LINES.spec, CONE_LINES.view, CONE_LINES.stars, ...(ringsMatched ? [CONE_LINES.rings] : []), ...(noDistanceSentence(noDistance) ? [noDistanceSentence(noDistance)!] : [])] : flightDetailLines}
          onClose={() => setDetails(false)}
        />
      )}
      {(!answer || phone) && cone && coneGeometry && <ConeReadout ref={readoutRef} geometry={coneGeometry} phone={phone} answerOpen={Boolean(answer)} hidden={phone && details} onDetails={() => setDetails(true)} photoView={photo.view} restHint={dragHintShown ? restHintLine({ cone: true, starName: null }) : undefined} />}

      {phone && !nonPredictedCardOpen && !phoneCompare && !phoneRestoring && !phoneStopped && !skyShown && status.kind === 'estimate' && (
        // The estimate at phone width (UIUX-tagphone-READY.md items A and B; UIUX-clipphone-READY.md section 3): one
        // block anchored by its foot 16 px above Ask out loud (or at y 638 above D16's player on a clip), staying in
        // view under an open answer with its counts hidden: the Predicted tag at full from the rings' first frame, the
        // pose's first sentence, and on a photo without an answer the counts row. With a star picked the card rises (item D)
        <div
          ref={estimateRef}
          className={phoneClip ? 'reveal-phone-estimate is-clip' : 'reveal-phone-estimate'}
          data-testid="reveal-phone-estimate"
        >
          <EvidenceTag evidenceClass="predicted" />
          <p className="reveal-phone-estimate__source">{firstSentenceOf(status.lines[0] ?? '')}</p>
          {!answer && !phoneClip && counts.length > 0 && <PhoneCounts counts={counts} hidden={picked !== null} />}
        </div>
      )}
      {/* D38 at phone width: while the restoration works, its lead (item A's tag) over the step and Cancel; once it stops,
          the stop's own block. Drawn before the card, so a picked star's sheet rises over them, the lead's tag drawn
          until the sheet covers it (item D), as the sheet covers Ask out loud */}
      {(phoneAlignRefusedUnderAnswer || (phoneStoppedUnderAnswer && phoneRestoreLead !== null)) && (
        <div
          ref={estimateRef}
          className={phoneClip ? 'reveal-phone-estimate is-clip' : 'reveal-phone-estimate'}
          data-testid="reveal-phone-estimate"
        >
          {phoneAlignRefusedUnderAnswer ? phonePredictedLead : phoneRestoreLead}
        </div>
      )}
      {phoneRestoring && phoneRestoreLead !== null && (
        <div className={phoneClip ? 'restore-phone-lead is-clip' : 'restore-phone-lead'}>{phoneRestoreLead}</div>
      )}
      {phoneRestoring && restoration?.phase === 'working' && (
        <RestorePhoneWait job={restoration.job} onCancel={() => onCancelRestore?.()} clip={phoneClip} inert={phoneCardOpen} />
      )}
      {phoneStopped && !phoneStoppedUnderAnswer && restoration?.phase === 'stopped' && (
        <RestorePhoneStopped
          job={restoration.job}
          sentence={restoration.sentence}
          subline={restoration.subline}
          canTryAgain={restoration.canTryAgain}
          onTryAgain={() => onRestore?.()}
          lead={phoneRestoreLead}
          clip={phoneClip}
          inert={phoneCardOpen}
        />
      )}
      {/* After a refusal on a phone no-match photo or clip, the screen's own main action comes back at 772 (Show predicted
          sky, or Line it up again over a kept refused alignment: DECIDED-BY-LEAD 05:02, UIUX-clipphone-READY.md section 4) */}
      {(phoneAlignRefusedUnderAnswer || (phoneStopped && restoration?.phase === 'stopped' && !restoration.canTryAgain && status.kind === 'unmatched' && (keptRefused !== null || status.predictedSky))) && (
        <div className="restore-phone-go" inert={phoneCardOpen}>
          {keptRefused !== null ? (
            <MainAction
              label="Line it up again"
              size="phone"
              onClick={() => {
                if (answer) onCloseAnswer?.();
                setAligning({ pose: keptRefused.pose, from: keptRefused.from });
              }}
            />
          ) : (
            <MainAction label="Show predicted sky" size="phone" onClick={() => onShowPredictedSky?.()} />
          )}
        </div>
      )}

      {cardAbovePredicted && (
        <div className="reveal-phone-estimate is-above-card" data-testid="reveal-phone-estimate">
          {phonePredictedLead}
        </div>
      )}

      {!answer && card.mounted && cardStar && (
        <StarCard
          key={cardStar.id}
          finding={cardStar}
          originalPixels={originalPixels}
          onToggleOriginalPixels={() => onToggleOriginalPixels?.()}
          onGoThere={() => onGoThere?.(cardStar.id)}
          onClose={() => onCloseCard?.()}
          phone={phone}
          deepSky={isDeepSky(cardStar) ? deepSkyRowOf(cardStar, deepSky) : null}
          solution={session.observationSolution}
          leaving={card.leaving}
        />
      )}

      {/* The phone's compare: the fixed sentence in the counts' place and Download in Ask out loud's (D10 item 5, D34); a
          picked star's card covers the foot, as it covers Ask out loud */}
      {phoneCompare && !answer && !picked && asset && shownVersionId !== undefined && (
        <RestorePhoneFoot
          clip={phoneClip}
          restoredDrawn={restoredDrawn}
          littleGrain={littleGrain}
          slotRow={
            slotVersion ? (
              <RestoreVersionRow
                version={slotVersion}
                index={versions.indexOf(slotVersion)}
                shownId={shownVersion?.id ?? null}
                pressedId={pressedVersionId}
                onShow={setPickedVersion}
                onRetry={retryCopy}
              />
            ) : null
          }
          saved={downloadSaved}
          onDownload={() => saveShown(shownVersionId)}
        />
      )}
      {/* D36 item 5: the list under Download, reached by scrolling, its rows 44 px */}
      {phoneVersionsShown && shownVersion && (
        <div className="restore-phone-versions">
          <RestoreVersions
            versions={versions}
            shownId={shownVersion.id}
            pressedId={pressedVersionId}
            onShow={setPickedVersion}
            onRetry={retryCopy}
            hiddenId={slotVersion?.id ?? null}
          />
        </div>
      )}

      {/* D38: Restore under Ask out loud, reached by scrolling (its wait and stop: before the card) */}
      {phoneRestoreOffered && (
        <div className="restore-phone-rest">
          <SecondAction label="Restore" size="phone" onClick={() => onRestore?.()} />
        </div>
      )}

      {phone && !phoneClip && !phoneCompare && !phoneRestoring && !phoneStopped && !answer && !picked && !cardAbovePredicted && !skyLineShown && status.kind === 'calibrated' && counts.length > 0 && <PhoneCounts counts={counts} />}

      {restoring && restoration !== undefined && (restoration.phase === 'working' || restoration.phase === 'stopped') && (() => {
        const why = (
          <RestoreWhy
            job={restoration.job}
            sentence={restoration.phase === 'stopped' ? restoration.sentence : null}
            subline={restoration.phase === 'stopped' ? restoration.subline : null}
            canTryAgain={restoration.phase === 'stopped' ? restoration.canTryAgain : true}
            working={restoration.phase === 'working'}
            onCancel={() => onCancelRestore?.()}
            onTryAgain={() => onRestore?.()}
          />
        );
        const steps = restoration.job && <RestoreSteps job={restoration.job} still={asset?.mediaKind === 'image'} />;
        // Gap eight (DECIDED-BY-LEAD 13:09 on 24 Nov): while a clip's steps count together, Cancel stands 16 px above the
        // rows' top and rises with them as their bars are added, so no row runs under it; a still, and a stopped job,
        // keep Cancel's block at its own place (D10)
        return restoration.phase === 'working' && asset?.mediaKind === 'video' ? (
          <div className="restore-wait">
            {why}
            {steps}
          </div>
        ) : (
          <>
            {why}
            {steps}
          </>
        );
      })()}

      {!phone && !restoring && legend.mounted && counts.length > 0 && (
        <div
          ref={legendRef}
          className={legend.leaving ? 'reveal-legend is-leaving' : 'reveal-legend'}
          data-testid="reveal-legend"
          style={{ '--legend-n': counts.length, ...(legendGivesWay ? { visibility: 'hidden' } : {}) } as React.CSSProperties}
        >
          {/* A clip names its kind, as "your clip" does (INTERIM: UIUX-clip-QUESTION.md, a new word for the owner) */}
          {/* The word in its own box, which stands on its own line box over the photograph at rest (words-on-photo-one) */}
          <p className="reveal-legend__title">
            <span className="reveal-legend__word">{session.sourceAsset?.mediaKind === 'video' ? 'In this clip' : 'In this photo'}</span>
          </p>
          {counts.map((row, i) => (
            <p key={row.evidenceClass} className="reveal-legend__row" style={{ '--legend-i': i } as React.CSSProperties}>
              <span className="reveal-legend__count">{row.text}</span>
              <EvidenceTag evidenceClass={row.evidenceClass} />
            </p>
          ))}
        </div>
      )}
    </div>
  );
};
