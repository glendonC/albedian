import type { Vec3 } from '@albedian/camera-rig';
import type { CatalogReference, CatalogStarCatalogId } from '@albedian/contracts';
import { catalogIdAt, catalogOf } from '../catalogStars/codec/starFlags.js';
import type { CatalogStarDetailTile } from '../catalogStars/codec/tileTypes.js';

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

/**
 * Of two rows found for the star flown to, the one nearer its own row's place (the first where they are as near): across
 * every tile, not the first or the last to load. arrival-own-row-two: the row the finding names by its catalog id wins
 * outright, kept or found.
 */
export function nearerArrival<T extends { readonly matchRad?: number; readonly ownRow?: true }>(kept: T | null, found: T | null): T | null {
  if (!found) return kept;
  if (!kept) return found;
  if (Boolean(found.ownRow) !== Boolean(kept.ownRow)) return found.ownRow ? found : kept;
  return (found.matchRad ?? Number.POSITIVE_INFINITY) < (kept.matchRad ?? Number.POSITIVE_INFINITY) ? found : kept;
}

/**
 * arrival-own-row-two (the lead's 07:44 line; SCIENCE-INGEST-to-SPATIAL-arrival-own-row-NOTE.md): the row a finding names,
 * by catalog and id. Both solve paths write `catalogSourceId` as "HIP" and the Hipparcos number, or "Gaia DR3" and the
 * source_id (the contract's SKY_CONTEXT_SOURCE_ID_PATTERNS); an id alone is not unique across the two catalogs.
 */
export interface OwnRowId {
  readonly catalog: CatalogStarCatalogId;
  /** The number as a decimal string: a Gaia source_id exceeds 2^53. */
  readonly id: string;
}

const OWN_ROW_FORMS: readonly [RegExp, CatalogStarCatalogId][] = [
  [/^HIP ([1-9][0-9]*)$/, 'hipparcos-2007'],
  [/^Gaia DR3 ([1-9][0-9]*)$/, 'gaia-dr3'],
];

/** The catalog and id a finding's `catalogSourceId` names; null where it names neither form. */
export function ownRowIdOf(catalogSourceId: string | undefined): OwnRowId | null {
  const s = (catalogSourceId ?? '').trim();
  for (const [form, catalog] of OWN_ROW_FORMS) {
    const m = form.exec(s);
    if (m) return { catalog, id: m[1]! };
  }
  return null;
}

/** The index of the row with that catalog (its core flags) and id (its detail tile, index-aligned), or -1. */
export function ownRowIndexOf(flags: ArrayLike<number>, detail: CatalogStarDetailTile, own: OwnRowId): number {
  const n = Math.min(flags.length, detail.count);
  for (let i = 0; i < n; i++) {
    if (catalogOf(flags[i] ?? 0) === own.catalog && catalogIdAt(detail, i) === own.id) return i;
  }
  return -1;
}
