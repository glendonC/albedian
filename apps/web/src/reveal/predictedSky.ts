import type { ObservationSession } from '@albedian/contracts';
import { startPose } from './alignPose.js';
import { PHONE_DESIGN_HEIGHT_PX, PHONE_DESIGN_WIDTH_PX } from './phoneSlot.js';
import { skyBodyOf } from './predictedSkyMarks.js';
import { onScreenWarning } from './revealStatus.js';

/**
 * D33, the predicted sky that Show predicted sky opens (UIUX-predsky-READY.md, decided by the lead 12:45): the words of
 * its status column. The time and place are the ones the solve predicted the sky for (the solution's observedAtUTC and
 * observerLocation), so a time or place lent by the iPhone's record shows as used (the lead, 13:04); the catalogues are
 * the app's own star field's. Nothing is lined up with the photo.
 */

/** Whether the screen shows now: the sky view opened for a recording whose stars were not matched (not Real sky). */
export function isPredictedSkyShown(session: ObservationSession): boolean {
  const solution = session.observationSolution;
  return session.sourceAsset !== undefined && session.spatialView?.mode === 'registered_sky' && solution !== undefined && solution.status !== 'calibrated';
}

/** How high D33's sky opens: 30 degrees up on the laptop and 26 on the phone, so the horizon sits near the foot (13:23). */
export const PREDICTED_SKY_OPEN_ALT_DEG = { laptop: 30, phone: 26 } as const;
/** The field across it opens at: the picture's, 100 degrees on the laptop and 64 on the phone (ruled 17:05). */
export const PREDICTED_SKY_OPEN_ACROSS_DEG = { laptop: 100, phone: 64 } as const;

/**
 * predicted-sky-faces-body-one (UIUX-predsky-body-READY.md item 6): the body the sky opens facing, with no heading in the
 * file: the Moon when the predicted sky places it above the horizon, else the Sun when it is up. None with neither up.
 */
export function facedBody(session: ObservationSession): { title: string; azDeg: number; altDeg: number } | null {
  const up = (kind: 'moon' | 'sun') =>
    session.observationSolution?.findings.find((f) => skyBodyOf(f) === kind && f.skyPosition?.altDeg !== undefined && f.skyPosition.altDeg > 0 && f.skyPosition.azDeg !== undefined);
  const body = up('moon') ?? up('sun');
  return body ? { title: body.title, azDeg: body.skyPosition!.azDeg!, altDeg: body.skyPosition!.altDeg! } : null;
}

/**
 * Where D33's sky opens (decided by the lead 13:23): facing the Moon or the Sun when one is up (facedBody; no contract
 * carries the file's heading yet), else D24's start (the brightest predicted star above the horizon), at the height
 * above. None where neither gives one. Line it up yourself keeps D24's start as it is (item 7).
 * Facing a body, the phone opens with it PHONE_BODY_SHARE of the way down the window, upright or sideways (the lead's
 * ruling at 14:00 on 1 Dec, that it stand above the status column and be seen): at 26 degrees a body lower than about
 * 12 stood under the column and was not drawn, and at the body's own height (the window's middle) the day sentence's
 * taller column, or a shorter window, still covered it. The horizon then lies under it, D33's ground below.
 */
export function predictedSkyStart(
  session: ObservationSession,
  phone: boolean,
  windowPx: { widthPx: number; heightPx: number } = { widthPx: PHONE_DESIGN_WIDTH_PX, heightPx: PHONE_DESIGN_HEIGHT_PX }
): { azDeg: number; altDeg: number; acrossDeg: number } | null {
  const body = facedBody(session);
  const azDeg = body?.azDeg ?? startPose(session)?.pose.azDeg;
  const size = phone ? 'phone' : 'laptop';
  const acrossDeg = PREDICTED_SKY_OPEN_ACROSS_DEG[size];
  const altDeg = phone && body ? body.altDeg - aboveMiddleDeg(acrossDeg, windowPx) : PREDICTED_SKY_OPEN_ALT_DEG[size];
  return azDeg !== undefined ? { azDeg, altDeg, acrossDeg } : null;
}

/** How far down the phone's window a faced body stands when the predicted sky opens: a quarter of its height. */
export const PHONE_BODY_SHARE = 0.25;
const R = Math.PI / 180;
/** How many degrees above the view's middle a point straight ahead stands at PHONE_BODY_SHARE down a window this size. */
function aboveMiddleDeg(acrossDeg: number, { widthPx, heightPx }: { widthPx: number; heightPx: number }): number {
  const tanHalfHigh = Math.tan((acrossDeg / 2) * R) * (heightPx / Math.max(1, widthPx));
  return Math.atan((0.5 - PHONE_BODY_SHARE) * 2 * tanHalfHigh) / R;
}

/** The catalogues the app's star field draws (the There screen names the same two). */
export const PREDICTED_SKY_CATALOGUES = 'Hipparcos 2007 · Gaia DR3';

export interface PredictedSkyWords {
  heading: string;
  note: string;
  /**
   * The Milky Way's source under its own Simulated tag (the 14:55 ruling, decided 13:08): the renderer's sky dome is
   * ESO's panorama (layer cislunar.sky, simulated), composed only from decided lines (the flight's, D33's, Real sky's).
   */
  milkyWay: string;
  /** The time, the place and the catalogues, one per line, each only when the recording gives it. */
  facts: string[];
  /**
   * predicted-sky-faces-body-one (items 8 and 11): on a day or civil twilight photo, the column's own sentence for its
   * sky (predicted_sky.py sky_phase), word for word as the reveal shows it; none in the darker phases or with none.
   */
  phase: string | null;
}

/** The Sun's sentence for a sky its light still fills: daytime or civil twilight (revealStatus.ts SUN_PHASE's form). */
const LIGHT_PHASE = /^The Sun was [^:]+: (daytime|civil twilight), by the /;

const two = (n: number) => String(n).padStart(2, '0');

/** "2025-07-24 05:32 UTC": the minute the moment falls in. */
export function formatSkyTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`;
}

/** "32.53° N · 95.63° W". */
export function formatSkyPlace(latDeg: number, lonDeg: number): string {
  return `${Math.abs(latDeg).toFixed(2)}° ${latDeg >= 0 ? 'N' : 'S'} · ${Math.abs(lonDeg).toFixed(2)}° ${lonDeg >= 0 ? 'E' : 'W'}`;
}

/**
 * At phone width the time and place are one line, "{time} · {place}" (item "Build, phone"), and the catalogues stay
 * under it as the stars' source (F2, UIUX-tagphone-READY.md, decided 13:08).
 */
export function phoneFacts(words: PredictedSkyWords): string[] {
  const values = words.facts.filter((fact) => fact !== PREDICTED_SKY_CATALOGUES);
  const catalogues = words.facts.filter((fact) => fact === PREDICTED_SKY_CATALOGUES);
  return [...(values.length > 0 ? [values.join(' · ')] : []), ...catalogues];
}

export function predictedSkyWords(session: ObservationSession, starless = false): PredictedSkyWords {
  const asset = session.sourceAsset;
  const kind = asset?.mediaKind === 'video' ? 'clip' : 'photo';
  const facts: string[] = [];
  const solution = session.observationSolution;
  const observed = solution?.observedAtUTC ? Date.parse(solution.observedAtUTC) : Number.NaN;
  if (Number.isFinite(observed)) facts.push(formatSkyTime(observed));
  const place = solution?.observerLocation;
  if (place) facts.push(formatSkyPlace(place.latDeg, place.lonDeg));
  facts.push(PREDICTED_SKY_CATALOGUES);
  const phase = solution?.warnings.find((warning) => LIGHT_PHASE.test(warning));
  return {
    heading: `The sky predicted for your ${kind}'s time and place.`,
    note: `Drawn or computed by the app; not measured in the source recording. Not lined up with your ${kind}.`,
    // predsky-starless-one: the line says what the dome shows: the copy with its stars removed once it is on, else the photograph
    milkyWay: `Milky Way: ESO/S. Brunier's photograph${starless ? ' with its own stars removed' : ''}, placed for your ${kind}'s time and place. Not light your camera recorded.`,
    facts,
    phase: phase === undefined ? null : onScreenWarning(phase),
  };
}
