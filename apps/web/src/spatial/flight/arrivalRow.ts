import type { Vec3 } from '@albedian/camera-rig';
import type { CatalogReference } from '@albedian/contracts';

/**
 * arrival-own-row-one, cure two (SCIENCE-INGEST-sirius-two-distances-NOTE.md; the lead's 07:14 line): the flight arrives at
 * the finding's OWN row, not at any row near its place. Two rows of a system can sit within the arrival's window (Sirius A
 * and Sirius B, 7.3 arcsec apart in the tiles), and which one the flight took went by the order the tiles loaded. The
 * finding's place is its catalog place at the catalog's epoch (J2000.0); the tiles hold each row at their own epoch
 * (the manifest's epochJulianYear, J2016.0). Moved along the sky by the finding's own proper motion to the tiles' epoch,
 * its own row stands at it (Sirius A at 0.0 arcsec at 2016, SCIENCE-INGEST's test), and the nearest row across every
 * tile is the finding's own.
 */

/** A row's motion on the sky: mu-alpha-star (the RA rate times cos dec, as Hipparcos 2007 and Gaia DR3 give it), mu-delta, mas a year, from its epoch. */
export interface RowMotion {
  readonly pmRaMasYr: number;
  readonly pmDecMasYr: number;
  readonly fromYear: number;
}

const MAS_TO_RAD = Math.PI / (180 * 3600 * 1000);

/** A catalog epoch as a Julian year ("J2000.0" is 2000), or null where it is not one. */
export function julianYearOf(epoch: string | undefined): number | null {
  const m = /^J(\d{4}(?:\.\d+)?)$/.exec((epoch ?? '').trim());
  return m ? Number(m[1]) : null;
}

/** The finding's own row's motion, from its catalog reference; null where it gives no proper motion or no epoch. */
export function rowMotionOf(ref: Pick<CatalogReference, 'properMotionRaMasYr' | 'properMotionDecMasYr' | 'coordinateEpoch'> | undefined): RowMotion | null {
  const fromYear = julianYearOf(ref?.coordinateEpoch);
  const pmRa = ref?.properMotionRaMasYr;
  const pmDec = ref?.properMotionDecMasYr;
  if (fromYear === null || pmRa === undefined || pmDec === undefined || !Number.isFinite(pmRa) || !Number.isFinite(pmDec)) return null;
  return { pmRaMasYr: pmRa, pmDecMasYr: pmDec, fromYear };
}

/**
 * Where the finding's own row stands in the tiles: its place moved along the sky by its proper motion from its epoch to
 * the tiles' (a straight step on the sky, true to far better than an arcsecond over decades), at the same distance. With
 * no motion, or no tiles' epoch, its place as it is.
 */
export function rowPlaceAtEpoch(placePc: Vec3, motion: RowMotion | null, toYear: number | null): Vec3 {
  const d = Math.hypot(placePc[0], placePc[1], placePc[2]);
  if (!motion || toYear === null || !Number.isFinite(toYear) || !(d > 0)) return placePc;
  const x = placePc[0] / d;
  const y = placePc[1] / d;
  const z = placePc[2] / d;
  const ra = Math.atan2(y, x);
  const dec = Math.asin(Math.max(-1, Math.min(1, z)));
  const years = toYear - motion.fromYear;
  const a = motion.pmRaMasYr * years * MAS_TO_RAD;
  const b = motion.pmDecMasYr * years * MAS_TO_RAD;
  // east and north on the sky at the place
  const east: Vec3 = [-Math.sin(ra), Math.cos(ra), 0];
  const north: Vec3 = [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)];
  const u: Vec3 = [x + east[0] * a + north[0] * b, y + east[1] * a + north[1] * b, z + east[2] * a + north[2] * b];
  const n = Math.hypot(u[0], u[1], u[2]);
  return [(u[0] / n) * d, (u[1] / n) * d, (u[2] / n) * d];
}

/** Of two rows found for the star flown to, the one nearer its own row's place (the first where they are as near): across every tile, not the first or the last to load. */
export function nearerArrival<T extends { readonly matchRad?: number }>(kept: T | null, found: T | null): T | null {
  if (!found) return kept;
  if (!kept) return found;
  return (found.matchRad ?? Number.POSITIVE_INFINITY) < (kept.matchRad ?? Number.POSITIVE_INFINITY) ? found : kept;
}
