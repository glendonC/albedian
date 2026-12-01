import { raDecToUnitVector, type Vec3 } from '@albedian/camera-rig';
import { describe, expect, it } from 'vitest';

import { arrivalStarOfTile } from '../arrival.js';
import { julianYearOf, nearerArrival, rowMotionOf, rowPlaceAtEpoch } from '../arrivalRow.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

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
