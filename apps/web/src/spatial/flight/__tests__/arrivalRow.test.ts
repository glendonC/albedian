import { raDecToUnitVector, type Vec3 } from '@albedian/camera-rig';
import { describe, expect, it } from 'vitest';

import { arrivalStarAtRow, arrivalStarOfTile } from '../arrival.js';
import { julianYearOf, nearerArrival, ownRowIdOf, ownRowIndexOf, rowMotionOf, rowPlaceAtEpoch } from '../arrivalRow.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';
import type { CatalogStarDetailTile } from '../../catalogStars/codec/tileTypes.js';

// arrival-own-row-one, cure two (SCIENCE-INGEST-sirius-two-distances-NOTE.md; the lead's 07:14 line): the finding's own
// row's place at the tiles' epoch, and the nearest row to it.

const ARCSEC_DEG = 1 / 3600;
const toRaDec = (v: Vec3): [number, number] => {
  const d = Math.hypot(v[0], v[1], v[2]);
  return [(((Math.atan2(v[1], v[0]) * 180) / Math.PI) + 360) % 360, (Math.asin(v[2] / d) * 180) / Math.PI];
};

describe('the finding\'s own row at the tiles\' epoch', () => {
  it('a catalog epoch as a Julian year, and none for any other form', () => {
    expect(julianYearOf('J2000.0')).toBe(2000);
    expect(julianYearOf(' J2016 ')).toBe(2016);
    expect(julianYearOf('J2015.5')).toBe(2015.5);
    expect(julianYearOf('B1950.0')).toBeNull();
    expect(julianYearOf('2000')).toBeNull();
    expect(julianYearOf(undefined)).toBeNull();
  });

  it('the motion from the catalog reference, none where it lacks either rate or the epoch', () => {
    expect(rowMotionOf({ properMotionRaMasYr: -546.01, properMotionDecMasYr: -1223.07, coordinateEpoch: 'J2000.0' })).toEqual({ pmRaMasYr: -546.01, pmDecMasYr: -1223.07, fromYear: 2000 });
    expect(rowMotionOf({ properMotionDecMasYr: -1223.07, coordinateEpoch: 'J2000.0' })).toBeNull();
    expect(rowMotionOf({ properMotionRaMasYr: -546.01, coordinateEpoch: 'J2000.0' })).toBeNull();
    expect(rowMotionOf({ properMotionRaMasYr: -546.01, properMotionDecMasYr: -1223.07, coordinateEpoch: 'ICRS' })).toBeNull();
    expect(rowMotionOf({ properMotionRaMasYr: Number.NaN, properMotionDecMasYr: 1, coordinateEpoch: 'J2000.0' })).toBeNull();
    expect(rowMotionOf(undefined)).toBeNull();
  });

  it('Sirius A, Hipparcos 2007 (J2000.0, -546.01 and -1223.07 mas a year), moved to 2016: east and south by its own motion, at its own distance', () => {
    const [ra0, dec0] = [101.28715533, -16.71611586];
    const place: Vec3 = raDecToUnitVector(ra0, dec0).map((c) => c * 2.637) as unknown as Vec3;
    const moved = rowPlaceAtEpoch(place, { pmRaMasYr: -546.01, pmDecMasYr: -1223.07, fromYear: 2000 }, 2016);
    expect(Math.hypot(moved[0], moved[1], moved[2])).toBeCloseTo(2.637, 12);
    const [ra, dec] = toRaDec(moved);
    // mu-delta times 16 years in declination; mu-alpha-star times 16 years across, the RA step times cos dec
    expect((dec - dec0) / ARCSEC_DEG).toBeCloseTo((-1223.07 * 16) / 1000, 2);
    expect(((ra - ra0) * Math.cos((dec0 * Math.PI) / 180)) / ARCSEC_DEG).toBeCloseTo((-546.01 * 16) / 1000, 2);
    // and the other way back
    const back = rowPlaceAtEpoch(moved, { pmRaMasYr: -546.01, pmDecMasYr: -1223.07, fromYear: 2016 }, 2000);
    const [raB, decB] = toRaDec(back);
    expect((raB - ra0) / ARCSEC_DEG).toBeCloseTo(0, 2);
    expect((decB - dec0) / ARCSEC_DEG).toBeCloseTo(0, 2);
  });

  it('no motion, no tiles\' epoch, or no distance: the place as it is', () => {
    const place: Vec3 = [1, 2, 3];
    expect(rowPlaceAtEpoch(place, null, 2016)).toBe(place);
    expect(rowPlaceAtEpoch(place, { pmRaMasYr: 100, pmDecMasYr: 100, fromYear: 2000 }, null)).toBe(place);
    expect(rowPlaceAtEpoch(place, { pmRaMasYr: 100, pmDecMasYr: 100, fromYear: 2000 }, Number.NaN)).toBe(place);
    const zero: Vec3 = [0, 0, 0];
    expect(rowPlaceAtEpoch(zero, { pmRaMasYr: 100, pmDecMasYr: 100, fromYear: 2000 }, 2016)).toBe(zero);
  });

  it('of two rows found, the nearer to the own row\'s place; the one kept where they are as near; none for none', () => {
    const near = { matchRad: 1e-6 };
    const far = { matchRad: 1e-4 };
    expect(nearerArrival(far, near)).toBe(near);
    expect(nearerArrival(near, far)).toBe(near);
    const same = { matchRad: 1e-6 };
    expect(nearerArrival(near, same)).toBe(near);
    expect(nearerArrival(null, far)).toBe(far);
    expect(nearerArrival(far, null)).toBe(far);
    expect(nearerArrival<{ matchRad?: number }>({}, far)).toBe(far);
  });
});

describe('the row in a tile nearest the own row\'s place', () => {
  const tileOf = (dirs: Vec3[], pc: number[], mag: number[]): CatalogStarCoreTile => ({
    layer: 0, order: 0, pix: 1, count: dirs.length, positionBits: 32, directions: new Float32Array(dirs.flat()),
    magnitude: new Float32Array(mag), colorIndex: new Float32Array(dirs.map(() => 0)), distancePc: new Float32Array(pc), flags: new Uint8Array(dirs.map(() => 1)), byteLength: 0,
  });

  it('two rows in one tile: the one nearest the match place, though the other is nearer the place flown to; how near, said', () => {
    const at = (ra: number, dec: number): Vec3 => raDecToUnitVector(ra, dec) as unknown as Vec3;
    const ref = at(101.28715533, -16.71611586).map((c) => c * 2.637) as unknown as Vec3;
    const own = at(101.28715533 - 8.736 / 3600 / Math.cos((16.716 * Math.PI) / 180), -16.71611586 - 19.569 / 3600);
    const companion = at(101.28715533, -16.71611586 + 5 / 3600);
    const tile = tileOf([companion, own], [2.67, 2.637], [8.52, -1.09]);
    const matchPc = own.map((c) => c * 2.637) as unknown as Vec3;
    // by the place flown to, the companion; by the own row's place, Sirius A
    expect(arrivalStarOfTile(tile, ref)!.magnitude).toBeCloseTo(8.52, 2);
    const found = arrivalStarOfTile(tile, ref, matchPc)!;
    expect(found.magnitude).toBeCloseTo(-1.09, 2);
    expect(found.matchRad!).toBeLessThan(0.05 * (Math.PI / 180 / 3600));
    expect(arrivalStarOfTile(tile, ref)!.matchRad! / (Math.PI / 180 / 3600)).toBeCloseTo(5, 1);
  });
});

// arrival-own-row-two (the lead's 07:44 line): where the finding names its catalog id, the arrival is the row with that
// catalog and id from the detail tile, whatever its distance from the place; the nearest row only where it names none.
describe('the finding\'s own row by its catalog id', () => {
  const detailOf = (ids: bigint[]): CatalogStarDetailTile => ({
    layer: 0, order: 0, pix: 1, count: ids.length,
    idHi: Uint32Array.from(ids, (i) => Number(i >> 32n)), idLo: Uint32Array.from(ids, (i) => Number(i & 0xffffffffn)),
    pmRaHalf: new Uint16Array(ids.length), pmDecHalf: new Uint16Array(ids.length), radialVelocityHalf: new Uint16Array(ids.length),
    distanceLowerCode: new Uint8Array(ids.length), distanceUpperCode: new Uint8Array(ids.length), byteLength: 0,
  });
  const HIP = 16;

  it('reads the two forms both solve paths write, and nothing else', () => {
    expect(ownRowIdOf('HIP 32349')).toEqual({ catalog: 'hipparcos-2007', id: '32349' });
    expect(ownRowIdOf('Gaia DR3 2947050466531873024')).toEqual({ catalog: 'gaia-dr3', id: '2947050466531873024' });
    expect(ownRowIdOf(' HIP 32349 ')).toEqual({ catalog: 'hipparcos-2007', id: '32349' });
    for (const none of [undefined, '', 'HIP', 'HIP 0', 'HIP 032349', 'HIP32349', 'Gaia DR2 2947050466531873024', 'hip 32349', 'TYC 5949-2777-1', 'HIP 32349 A'])
      expect(ownRowIdOf(none)).toBeNull();
  });

  it('the row with that catalog and id, a Gaia id past 2^53 read whole', () => {
    const big = 2947050466531873024n;
    const detail = detailOf([32349n, big, big + 1n]);
    expect(ownRowIndexOf([HIP | 3, 1, 1], detail, { catalog: 'gaia-dr3', id: big.toString() })).toBe(1);
    expect(ownRowIndexOf([HIP | 3, 1, 1], detail, { catalog: 'gaia-dr3', id: (big + 1n).toString() })).toBe(2);
    expect(ownRowIndexOf([HIP | 3, 1, 1], detail, { catalog: 'hipparcos-2007', id: '32349' })).toBe(0);
  });

  it('an id alone is not the row: the same number in the other catalog is not taken', () => {
    const detail = detailOf([32349n, 32349n]);
    expect(ownRowIndexOf([1, HIP | 3], detail, { catalog: 'hipparcos-2007', id: '32349' })).toBe(1);
    expect(ownRowIndexOf([HIP | 3, 1], detail, { catalog: 'gaia-dr3', id: '32349' })).toBe(1);
    expect(ownRowIndexOf([1, 1], detail, { catalog: 'hipparcos-2007', id: '32349' })).toBe(-1);
    expect(ownRowIndexOf([HIP | 3, HIP | 3], detailOf([32348n, 32350n]), { catalog: 'hipparcos-2007', id: '32349' })).toBe(-1);
  });

  it('the own row wins outright over a nearer row, kept or found; between two own rows, the nearer', () => {
    const own = { matchRad: 2e-5, ownRow: true as const };
    const nearer = { matchRad: 1e-6 };
    expect(nearerArrival(nearer, own)).toBe(own);
    expect(nearerArrival(own, nearer)).toBe(own);
    const ownNearer = { matchRad: 1e-6, ownRow: true as const };
    expect(nearerArrival(own, ownNearer)).toBe(ownNearer);
    expect(nearerArrival(ownNearer, own)).toBe(ownNearer);
  });

  it('two rows as near in one tile, and the finding names none: the later row, as the nearest has always taken it', () => {
    const at = (ra: number, dec: number): Vec3 => raDecToUnitVector(ra, dec) as unknown as Vec3;
    const ref = at(101.28715533, -16.71611586).map((c) => c * 2.637) as unknown as Vec3;
    const here = at(101.28715533, -16.71611586 + 5 / 3600);
    const tile: CatalogStarCoreTile = {
      layer: 0, order: 0, pix: 1, count: 2, positionBits: 32, directions: new Float32Array([...here, ...here]),
      magnitude: new Float32Array([8.52, -1.09]), colorIndex: new Float32Array([0, 0]), distancePc: new Float32Array([2.67, 2.637]), flags: new Uint8Array([1, 1]), byteLength: 0,
    };
    expect(arrivalStarOfTile(tile, ref)!.magnitude).toBeCloseTo(-1.09, 2);
  });

  it('a row by its index: the window still holds (a minute of arc and 3 percent), and how near is said', () => {
    const at = (ra: number, dec: number): Vec3 => raDecToUnitVector(ra, dec) as unknown as Vec3;
    const ref = at(101.28715533, -16.71611586).map((c) => c * 2.637) as unknown as Vec3;
    const near = at(101.28715533, -16.71611586 + 5 / 3600);
    const out = at(101.28715533, -16.71611586 + 90 / 3600);
    const tile: CatalogStarCoreTile = {
      layer: 0, order: 0, pix: 1, count: 3, positionBits: 32, directions: new Float32Array([...near, ...out, ...near]),
      magnitude: new Float32Array([8.52, 3, 4]), colorIndex: new Float32Array([0, 0, 0]), distancePc: new Float32Array([2.67, 2.637, 2.637 * 1.04]), flags: new Uint8Array([1, 1, 1]), byteLength: 0,
    };
    const row = arrivalStarAtRow(tile, 0, ref, ref)!;
    expect(row.magnitude).toBeCloseTo(8.52, 2);
    expect(row.matchRad! / (Math.PI / 180 / 3600)).toBeCloseTo(5, 1);
    expect(arrivalStarAtRow(tile, 1, ref, ref)).toBeNull();
    expect(arrivalStarAtRow(tile, 2, ref, ref)).toBeNull();
    expect(arrivalStarAtRow(tile, 3, ref, ref)).toBeNull();
  });
});
