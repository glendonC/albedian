import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyRows, icrsToPanoramaRows, parsePanoramaRegistration, plateCarreeUv } from '../../sky/skyRegistration.js';
import { brightestFirst, brightestSkyDirection } from '../craftLight.js';

// craft-light-two (DECIDED-BY-LEAD: every light keeps a source the scene has): the rim comes from where the craft's sky
// is brightest, found in the very pixels the craft's sky is built from, and turned into ICRS through the registration.

const here = path.dirname(fileURLToPath(import.meta.url));
const registration = parsePanoramaRegistration(JSON.parse(fs.readFileSync(path.resolve(here, '../../../../public/textures/eso0932a_registration.json'), 'utf8')));
const W = 360;
const H = 180;

/** A black sky with one bright patch, `size` pixels square, centred on pixel (cx, cy) (typed test data). */
function skyWithPatch(cx: number, cy: number, size: number, rgb: [number, number, number]): Uint8ClampedArray {
  const px = new Uint8ClampedArray(4 * W * H);
  for (let i = 0; i < W * H; i++) px[4 * i + 3] = 255;
  for (let y = cy - (size >> 1); y < cy - (size >> 1) + size; y++) {
    for (let x = cx - (size >> 1); x < cx - (size >> 1) + size; x++) {
      const i = 4 * (y * W + x);
      px[i] = rgb[0];
      px[i + 1] = rgb[1];
      px[i + 2] = rgb[2];
    }
  }
  return px;
}

describe('the rim\'s source', () => {
  it('points where the sky\'s brightest patch is, through the registration, back to that patch', () => {
    for (const [cx, cy] of [[90, 60], [270, 130], [180, 90]] as const) {
      const rim = brightestSkyDirection(skyWithPatch(cx, cy, 6, [255, 255, 255]), W, H, registration)!;
      expect(Math.hypot(...rim.direction)).toBeCloseTo(1, 9);
      const [u, v] = plateCarreeUv(applyRows(icrsToPanoramaRows(registration), [...rim.direction] as [number, number, number]));
      // Row 0 is the north: the patch's centre, in the picture's own pixels, within a pixel
      expect(Math.abs(u * W - cx)).toBeLessThan(1);
      expect(Math.abs((1 - v) * H - cy)).toBeLessThan(1);
    }
  });

  it('takes the patch\'s colour in linear light, its largest channel 1', () => {
    const rim = brightestSkyDirection(skyWithPatch(100, 80, 6, [255, 128, 64]), W, H, registration)!;
    const lin = (c: number) => ((c / 255 + 0.055) / 1.055) ** 2.4;
    expect(rim.tint[0]).toBeCloseTo(1, 9);
    expect(rim.tint[1]).toBeCloseTo(lin(128) / lin(255), 9);
    expect(rim.tint[2]).toBeCloseTo(lin(64) / lin(255), 9);
  });

  it('follows the brightest light, not the largest dim area', () => {
    const px = skyWithPatch(60, 90, 40, [40, 40, 40]);
    const bright = skyWithPatch(300, 50, 8, [255, 255, 255]);
    for (let i = 0; i < px.length; i++) px[i] = Math.max(px[i]!, bright[i]!);
    const rim = brightestSkyDirection(px, W, H, registration, 0.001)!;
    const [u] = plateCarreeUv(applyRows(icrsToPanoramaRows(registration), [...rim.direction] as [number, number, number]));
    expect(Math.abs(u * W - 300)).toBeLessThan(2);
  });

  it('takes only the top hundredth of the sphere by default, so a wide dim sky barely pulls it', () => {
    const px = skyWithPatch(60, 90, 40, [40, 40, 40]);
    const bright = skyWithPatch(300, 90, 8, [255, 255, 255]);
    for (let i = 0; i < px.length; i++) px[i] = Math.max(px[i]!, bright[i]!);
    const rim = brightestSkyDirection(px, W, H, registration)!;
    const [u] = plateCarreeUv(applyRows(icrsToPanoramaRows(registration), [...rim.direction] as [number, number, number]));
    expect(Math.abs(u * W - 300)).toBeLessThan(10);
  });

  it('gives none for a sky with no light', () => {
    expect(brightestSkyDirection(skyWithPatch(10, 10, 0, [0, 0, 0]), W, H, registration)).toBeNull();
  });
});

// picker-sky-sort-zero: the rim as it was found before, every pixel sorted by luminance, kept here as the reference the
// function must equal to the bit (craftLight.ts as of 324c21283's brightestSkyDirection, unchanged but for its name)
function linearOfCode(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function rimBySortingEvery(px: ArrayLike<number>, width: number, height: number, share = 0.01) {
  const n = width * height;
  const lum = new Float64Array(n);
  const solid = new Float64Array(height);
  for (let y = 0; y < height; y++) solid[y] = Math.cos(Math.PI / 2 - ((y + 0.5) / height) * Math.PI) * (Math.PI / height) * ((2 * Math.PI) / width);
  for (let i = 0; i < n; i++) lum[i] = 0.2126 * linearOfCode(px[4 * i]!) + 0.7152 * linearOfCode(px[4 * i + 1]!) + 0.0722 * linearOfCode(px[4 * i + 2]!);
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => lum[b]! - lum[a]!);
  const wanted = share * 4 * Math.PI;
  let taken = 0;
  const sum: [number, number, number] = [0, 0, 0];
  const rgb: [number, number, number] = [0, 0, 0];
  for (const i of order) {
    if (taken >= wanted || !(lum[i]! > 0)) break;
    const x = i % width;
    const y = (i - x) / width;
    const dO = solid[y]!;
    taken += dO;
    const lat = Math.PI / 2 - ((y + 0.5) / height) * Math.PI;
    const lon = (0.5 - (x + 0.5) / width) * 2 * Math.PI;
    const w = lum[i]! * dO;
    sum[0] += w * Math.cos(lat) * Math.cos(lon);
    sum[1] += w * Math.cos(lat) * Math.sin(lon);
    sum[2] += w * Math.sin(lat);
    rgb[0] += linearOfCode(px[4 * i]!) * dO;
    rgb[1] += linearOfCode(px[4 * i + 1]!) * dO;
    rgb[2] += linearOfCode(px[4 * i + 2]!) * dO;
  }
  const len = Math.hypot(sum[0], sum[1], sum[2]);
  const top = Math.max(rgb[0], rgb[1], rgb[2]);
  if (!(len > 0) || !(top > 0)) return null;
  const r = icrsToPanoramaRows(registration);
  const p = [sum[0] / len, sum[1] / len, sum[2] / len];
  const direction = [r[0] * p[0]! + r[3] * p[1]! + r[6] * p[2]!, r[1] * p[0]! + r[4] * p[1]! + r[7] * p[2]!, r[2] * p[0]! + r[5] * p[1]! + r[8] * p[2]!];
  return { direction, tint: [rgb[0] / top, rgb[1] / top, rgb[2] / top] };
}

/** The rim and the reference's, to the bit: both none, or every component the same number (Object.is). */
function expectSameRim(px: ArrayLike<number>, width: number, height: number, share?: number): void {
  const got = brightestSkyDirection(px, width, height, registration, share);
  const want = rimBySortingEvery(px, width, height, share);
  expect(got === null).toBe(want === null);
  if (!got || !want) return;
  for (let k = 0; k < 3; k++) {
    expect(Object.is(got.direction[k], want.direction[k])).toBe(true);
    expect(Object.is(got.tint[k], want.tint[k])).toBe(true);
  }
}

/** A seeded run of bytes (mulberry32), so a failing sky can be made again. */
function bytes(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % 256;
  };
}

/** A sky of `width` by `height` whose every channel is `code(i, next)`, opaque. */
function sky(width: number, height: number, code: (i: number, next: () => number) => number, seed: number): Uint8ClampedArray {
  const next = bytes(seed);
  const px = new Uint8ClampedArray(4 * width * height);
  for (let i = 0; i < width * height; i++) {
    for (let c = 0; c < 3; c++) px[4 * i + c] = code(i, next);
    px[4 * i + 3] = 255;
  }
  return px;
}

describe('the rim without sorting every pixel (picker-sky-sort-zero)', () => {
  const SHARES = [undefined, 0.001, 0.05, 0.5, 1];

  it('equals the rim found by sorting every pixel, to the bit, on the patch skies above', () => {
    const dimAndBright = skyWithPatch(60, 90, 40, [40, 40, 40]);
    const bright = skyWithPatch(300, 50, 8, [255, 255, 255]);
    for (let i = 0; i < dimAndBright.length; i++) dimAndBright[i] = Math.max(dimAndBright[i]!, bright[i]!);
    for (const px of [skyWithPatch(90, 60, 6, [255, 255, 255]), skyWithPatch(100, 80, 6, [255, 128, 64]), dimAndBright]) {
      for (const share of SHARES) expectSameRim(px, W, H, share);
    }
  });

  it('equals it on seeded random skies: noise, sparse stars, a few codes with many ties, and a dim band', () => {
    // 120 by 60, so the reference's full sorts stay well inside the test's time
    const RW = 120;
    const RH = 60;
    for (let seed = 1; seed <= 6; seed++) {
      const noise = sky(RW, RH, (_, next) => next(), seed);
      const stars = sky(RW, RH, (_, next) => (next() < 3 ? 128 + (next() >> 1) : 0), seed + 100);
      const ties = sky(RW, RH, (_, next) => [0, 20, 20, 90, 200][next() % 5]!, seed + 200);
      const band = sky(RW, RH, (i, next) => (Math.abs(Math.floor(i / RW) - RH / 2) < 4 ? 30 + (next() >> 2) : next() >> 6), seed + 300);
      for (const px of [noise, stars, ties, band]) for (const share of SHARES) expectSameRim(px, RW, RH, share);
    }
  });

  it('equals it at the craft sky\'s own size, 720 by 360', () => {
    const band = sky(720, 360, (i, next) => (Math.abs(Math.floor(i / 720) - 150) < 30 ? 40 + (next() >> 1) : next() >> 5), 7);
    expectSameRim(band, 720, 360);
    expectSameRim(band, 720, 360, 0.001);
  });

  it('equals it on a sky of one luminance everywhere, every pixel a tie', () => {
    const flat = sky(W, H, () => 77, 1);
    for (const share of SHARES) expectSameRim(flat, W, H, share);
  });

  it('equals it on a dark sky: none either way', () => {
    const dark = sky(W, H, () => 0, 1);
    for (const share of SHARES) expectSameRim(dark, W, H, share);
    expect(brightestSkyDirection(dark, W, H, registration)).toBeNull();
  });

  it('equals it where the lit pixels hold less than the share, the rest dark', () => {
    // three lit pixels, far under a hundredth of the sphere, and one sky lit only in its two polar rows
    const few = skyWithPatch(200, 100, 0, [0, 0, 0]);
    for (const at of [1000, 25000, 50000]) few.set([255, 200, 150], 4 * at);
    const poles = sky(W, H, (i) => (i < W || i >= W * (H - 1) ? 180 : 0), 1);
    for (const px of [few, poles]) for (const share of SHARES) expectSameRim(px, W, H, share);
  });
});

describe('the order the rim reads (brightestFirst)', () => {
  const every = (lum: Float64Array) => Array.from({ length: lum.length }, (_, i) => i).sort((a, b) => lum[b]! - lum[a]!);
  /** Where the rim's loop stops in an order: its own test, its solid angle added as it adds it; the order's end if none. */
  const stopIn = (order: readonly number[], lum: Float64Array, solid: Float64Array, width: number, wanted: number) => {
    let taken = 0;
    for (let k = 0; k < order.length; k++) {
      const i = order[k]!;
      if (taken >= wanted || !(lum[i]! > 0)) return k;
      taken += solid[(i - (i % width)) / width]!;
    }
    return order.length;
  };

  it('is the order of every pixel sorted, as far as the loop reads it, on seeded skies of every kind and share', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const next = bytes(seed);
      const width = 50;
      const rows = 40;
      const solid = Float64Array.from({ length: rows }, () => (1 + next()) / 256);
      const kind = seed % 4;
      const lum = Float64Array.from({ length: width * rows }, () => {
        const f = (next() * 256 + next()) / 65536;
        if (kind === 0) return f;
        if (kind === 1) return [0, 0.25, 0.25, 0.5, 1][next() % 5]!;
        if (kind === 2) return next() < 8 ? f : 0;
        return f * f * f;
      });
      const total = solid.reduce((a, s) => a + s * width, 0);
      for (const part of [0.001, 0.01, 0.2, 0.9, 1, 1.5]) {
        const wanted = part * total;
        const full = every(lum);
        const got = brightestFirst(lum, solid, width, wanted);
        const k = stopIn(full, lum, solid, width, wanted);
        expect(stopIn(got, lum, solid, width, wanted)).toBe(k);
        expect(got.slice(0, k)).toEqual(full.slice(0, k));
        if (k === full.length) expect(got).toEqual(full);
      }
    }
  });

  it('sorts every pixel where the top buckets hold the share by their own sum but not in the loop\'s order', () => {
    // one pixel a row (width 1): the top bucket sums its solid angles in index order, 1e-16 + 1e-16 + 1 = 1 + 2^-52,
    // reaching the share; the loop adds them brightest first, 1 + 1e-16 + 1e-16 = 1, and needs the dim pixel too
    const lum = Float64Array.from([0.9999999, 0.99999995, 1, 0.001]);
    const solid = Float64Array.from([1e-16, 1e-16, 1, 1]);
    const wanted = 1 + 2 ** -52;
    expect(brightestFirst(lum, solid, 1, wanted)).toEqual([2, 1, 0, 3]);
  });

  it('keeps only the few when they hold the share at their last pixel, the loop stopping at the next', () => {
    // the phone's own craft sky meets this: its top buckets' 1660 pixels reach the share at the last of them
    const lum = Float64Array.from([1, 0.5, 0.001]);
    const solid = Float64Array.from([0.5, 0.5, 1]);
    expect(brightestFirst(lum, solid, 1, 1)).toEqual([0, 1]);
  });

  it('sorts every pixel for a sky with no light, as before', () => {
    const lum = new Float64Array(12);
    expect(brightestFirst(lum, Float64Array.from({ length: 3 }, () => 1), 4, 0.5)).toEqual(every(lum));
  });
});
