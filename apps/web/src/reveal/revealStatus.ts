import { hasVerifiedWcs, type EvidenceClass, type ObservationSession, type ObservationSolution } from '@albedian/contracts';
import { linedUpSky } from '../components/poseProjection.js';
import { noSkyReason, poseBasisSentence, poseUncertaintySentence, skyLayerSentence, UNMATCHED_ADVICE, unmatchedSentence } from '../services/skyLayerWords.js';

/**
 * The words of the reveal's status block and legend, each from the solution itself.
 *
 * - Matched to stars and verified (reveal, approved 2026-11-12): "Calibrated · 17 matched", then "11 of 19 held-out
 *   stars landed", the solver's own counts.
 * - Lined up by a pose estimate and not solved (estimate, decided 2026-11-12): the Predicted tag, the estimate's own
 *   sentences as the app already words them (services/skyLayerWords.ts), and the decided line that no star is matched.
 * - Neither (no-match reveal, approved 2026-11-18 20:37): the app's own sentence for that outcome, with no tag, and
 *   "Show predicted sky" when a predicted sky can be opened, as main's "Show Predicted Sky" was offered (a solution
 *   predicted only, or lined up roughly with no pose). The button says what "You can open..." said, so the sentence
 *   after a star search is its first part alone.
 * The solve's warnings follow, word for word (cautions, decided 2026-11-12).
 */

/** The decided line under an estimate: every mark on screen then comes from the catalog, none from a match. */
export const ESTIMATE_MARKS_LINE = 'No star in it is matched yet; every mark is drawn from the catalog.';

export interface RevealStatus {
  /** Which layout the status block takes. */
  kind: 'calibrated' | 'estimate' | 'unmatched';
  /** The evidence tag over the lines: Predicted for a sky lined up by an estimate, none otherwise. */
  tag: EvidenceClass | null;
  lines: string[];
  /** The solve's own warnings, word for word and in order. */
  warnings: string[];
  /** Whether "Show predicted sky" is offered: a predicted sky can be opened and nothing else shows the sky. */
  predictedSky: boolean;
}

const grouped = (n: number) => n.toLocaleString('en-US');

/**
 * `starSearchRan` says whether a star search ran for this solution (it did for every upload: services/ingest/jobs.py
 * runs the detector and the plate solver before it writes one); only then may a line speak of points of light.
 */
/**
 * The notes SCIENCE writes in two sentences so the screen can show the first (services/science/predicted_sky.py): a
 * file that names no time zone (C5), a photo whose file lends its time or place from the iPhone's record (C13), and
 * the others named below.
 */
const FIRST_SENTENCE_NOTES: readonly string[] = [
  'The file names no time zone for its capture time',
  // The same note in UIUX's words of 30 Nov (UIUX-enginewords-READY.md section 4); the earlier start stays for solves
  // stored before
  'The file gives no time zone, so the time zone at ',
  "The photo's file has no ",
  // C22: the stars alone placed a photo whose moment the iPhone lent
  'The stars alone lined this photo up;',
  // own-moment-fallback-1's clip noun (LEAD ANSWER to WEB-UX 19:03 on 24 Nov): a clip's opening, cut the same way
  'The stars alone lined this clip up;',
  // C21 and C23: a pose's refusal says its reason first; its numbers, in a second sentence, stay in the record
  'The sky is not lined up over the picture: ',
  // C24 (UIUX-starplacewords-READY.md item 1): a predicted star's place caution, on its card; what its stated
  // uncertainty adds stays in the record
  'Placed in the sky for that moment and place, at sea level;',
  // C31 (UIUX-moonposewords-READY.md): the observed glare's limitation on its card; its lower-bound sentence stays in the record
  'Measured on the picture: ',
];

/**
 * A warning as it shows on screen: those notes by their first sentence only, every other warning whole (C5,
 * UIUX-words-DECIDED-BY-LEAD.md; C13, UIUX-pointingwords-DECIDED-BY-LEAD.md; C14, UIUX-countwords-DECIDED-BY-LEAD.md; C22,
 * UIUX-blindwords-READY.md; C21, UIUX-skylinewords-READY.md; C23, UIUX-sunwords-READY.md; C25, UIUX-nearblackwords-READY.md;
 * FIELD); the whole note stays in
 * the solution's record.
 */
export function onScreenWarning(warning: string): string {
  if (!FIRST_SENTENCE_NOTES.some((start) => warning.startsWith(start))) return warning;
  return firstSentenceOf(warning);
}

/**
 * The count warnings, C14 when a floor set a frame's noise and C25 on a sky near black (services/science/detector.py
 * NOISE_LIMIT_WORDS; on a clip they open with the clip's noun): they qualify a count of measured points, which no screen
 * shows since star-count-web-one (UIUX-starcount-READY.md F5, DECIDED-BY-LEAD at the lines stamped 16:46 and 16:47 on
 * 29 Nov), so they leave the screen whole and stay in the solution's record.
 */
const COUNT_WARNINGS: readonly string[] = [
  "This photo's sky is so even that the smallest steps in its brightness",
  "This photo's sky is so close to black that its faintest noise is cut off",
  "This clip's sky is so even that the smallest steps in its brightness",
  "This clip's sky is so close to black that its faintest noise is cut off",
];

/** The solution's warnings as the reveal shows them: the count warnings left out, every other one by its rule above. */
export function onScreenWarnings(warnings: readonly string[]): string[] {
  return warnings.filter((warning) => !COUNT_WARNINGS.some((start) => warning.startsWith(start))).map(onScreenWarning);
}

/**
 * The Sun's sentence (services/science/predicted_sky.py `sky_phase`): the Sun's altitude, computed by the ephemeris from
 * the photo's time and place and never measured on the picture, so a predicted figure (AGENTS.md section 1; AUDIT-C's
 * evidence sweep of c875489c2, miss one). Told by its form, "The Sun was {where}: {band}, by the ...", not by the
 * definitions' name, so a rewording of that name (UIUX-judge-walk-NOTE.md C3, proposed) keeps the tag.
 */
const SUN_PHASE = /^The Sun was [^:]+: (daytime|civil twilight|nautical twilight|astronomical twilight|night), by the /;

export function isSunPhaseWarning(warning: string): boolean {
  return SUN_PHASE.test(warning);
}

/**
 * The solve warnings that say where a body stood in the sky from the ephemeris alone, so predicted figures as the Sun's
 * sentence is (moon-line-predicted-one; AUDIT-C's evidence sweep of the film's draft nine; UIUX-warning-tags-NOTE.md,
 * 01:11 on 1 Dec, taken as given at the lead's order of 01:08). Told by their starts, word for word:
 * - the Moon's height, pose_estimate.py MOON_NOT_UP;
 * - the Sun up by day, pose_estimate.py DAYTIME;
 * - the Sun too low, sun_pose.py SUN_LOW, its first sentence (the one on screen).
 * The two that compare the picture with the prediction (the camera's clock, the skyline) keep no tag, so their measured
 * half is not called predicted.
 */
const PREDICTED_FIGURE_STARTS: readonly string[] = [
  'The sky is not lined up over the picture: the Moon was not more than ',
  "The sky is not lined up over the picture: the Sun was above the horizon at the frame's moment",
  "The sky is not lined up over the picture: the Sun was too low at the photo's time to line it up with.",
];

/**
 * Whether a warning holds a figure worked out from the ephemeris or the catalog, so the Predicted tag stands over it
 * wherever the reveal draws it (StatusWarning.tsx): the Sun's band sentence and the three starts above.
 */
export function isPredictedFigureWarning(warning: string): boolean {
  return isSunPhaseWarning(warning) || PREDICTED_FIGURE_STARTS.some((start) => warning.startsWith(start));
}

/** A text's first sentence, cut at its first ". " (C5's rule), or the whole text when it has one sentence. */
export function firstSentenceOf(text: string): string {
  const end = text.indexOf('. ');
  return end < 0 ? text : text.slice(0, end + 1);
}

export function revealStatus(session: ObservationSession, starSearchRan = true): RevealStatus {
  const solution = session.observationSolution;
  const asset = session.sourceAsset;
  const warnings = onScreenWarnings(solution?.warnings ?? []);
  const quality = solution?.quality;
  // Calibrated is said only of a solve that passed its independent check: the status word alone is not enough
  if (solution?.status === 'calibrated' && quality && hasVerifiedWcs(solution)) {
    const lines = [`Calibrated · ${grouped(quality.matchedInlierCount)} matched`];
    if (quality.heldOutPairCount > 0) {
      lines.push(`${grouped(quality.heldOutInliers)} of ${grouped(quality.heldOutPairCount)} held-out stars landed`);
    }
    return { kind: 'calibrated', tag: null, lines, warnings: shownOnce(warnings, lines), predictedSky: false };
  }
  const linedUp = linedUpSky(session);
  if (linedUp.kind === 'shown' && asset) {
    const lines = [`${poseBasisSentence(linedUp.pose, asset.mediaKind)} ${poseUncertaintySentence(linedUp.pose)}`, ESTIMATE_MARKS_LINE];
    return { kind: 'estimate', tag: 'predicted', lines, warnings: shownOnce(warnings, lines), predictedSky: false };
  }
  const predictedSky = solution?.status === 'predicted_only' || solution?.status === 'approximate';
  // unmatched-headline-one (UIUX-enginewords-READY.md sections 2 and 3, RULED 05:21 on 30 Nov, section 3 the owner's yes
  // at 05:42): a solve the stars did not match and no sky followed leads with what happened, then the server's own reason
  // in the next line, then on a photo the advice, each in the same line type; with no star search, the reason alone
  if ((solution?.status === 'unresolved' || solution?.status === 'ambiguous') && starSearchRan) {
    const lines = [unmatchedSentence(solution), noSkyReason(solution, asset), ...(asset?.mediaKind === 'video' ? [] : [UNMATCHED_ADVICE])];
    return { kind: 'unmatched', tag: null, lines, warnings: shownOnce(warnings, lines), predictedSky };
  }
  const line =
    solution?.status === 'predicted_only' && starSearchRan ? unmatchedSentence(solution) : skyLayerSentence(solution, asset, { starSearchRan });
  return { kind: 'unmatched', tag: null, lines: [line], warnings: shownOnce(warnings, [line]), predictedSky };
}

/**
 * 1d of UIUX-enginewords-READY.md (RULED 05:21 on 30 Nov): a warning word for word the same as a line already on the
 * screen is shown once, as creditRows.ts shows an acknowledgement that is its credit word for word.
 */
function shownOnce(warnings: readonly string[], lines: readonly string[]): string[] {
  return warnings.filter((warning) => !lines.includes(warning));
}

export interface EvidenceCount {
  evidenceClass: EvidenceClass;
  count: number;
  /** The count as written, thousands grouped. */
  text: string;
}

/**
 * The legend's order: what the catalog names, what was computed, what the app draws. The measured points are not
 * counted (star-count-web-one, UIUX-starcount-READY.md F1, DECIDED-BY-LEAD at the line stamped 16:45 on 29 Nov): a number
 * beside the Observed tag read as stars where most measured points are glow and noise (about one in twelve on the
 * owner's field photos had a catalog star under it), and nothing the reveal draws carries that tag. Every measured point
 * stays a finding, observed, in the record; only its count leaves the screen.
 */
const LEGEND_ORDER: readonly EvidenceClass[] = ['catalog_matched', 'predicted', 'simulated'];

/** How many findings the photo has of each class the legend counts: only the classes it has, in the legend's order. */
export function evidenceCounts(solution: ObservationSolution | undefined): EvidenceCount[] {
  const findings = solution?.findings ?? [];
  return LEGEND_ORDER.map((evidenceClass) => {
    const count = findings.filter((finding) => finding.evidenceClass === evidenceClass).length;
    return { evidenceClass, count, text: grouped(count) };
  }).filter((row) => row.count > 0);
}
