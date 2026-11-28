import { describe, expect, it } from 'vitest';
import { BRAKE_BEFORE_HOVER_S } from '../craftAlive.js';
import { FLOOR_ORBIT_WIDTH_PER_S, FLOOR_RISE_ONE_WAY_S, floorAliveWeight, floorOrbitRadPerS, floorRise } from '../floorAlive.js';

// floor-alive-one: MOTION's number 2 (go-there-through-numbers.md): at the floor the background slides about 4 percent of
// the frame's width a second and the suit moves about 3.5 percent of its height a second, one way at a time, turning no
// sooner than 1.1 s; both ease in over the brake's 0.75 s before the hover (SPATIAL's defaults, DECIDED-BY-LEAD 22:20).

describe('the floor\'s motion eases in over the brake before the hover', () => {
  it('plays none until the brake begins, all of it at the hover, half of it halfway', () => {
    expect(floorAliveWeight(BRAKE_BEFORE_HOVER_S + 5)).toBe(0);
    expect(floorAliveWeight(BRAKE_BEFORE_HOVER_S)).toBe(0);
    expect(floorAliveWeight(0)).toBe(1);
    expect(floorAliveWeight(-1)).toBe(1);
    expect(floorAliveWeight(BRAKE_BEFORE_HOVER_S / 2)).toBeCloseTo(0.5, 12);
  });
  it('rises smoothly, never back, from the brake to the hover', () => {
    let prev = -1;
    for (let t = BRAKE_BEFORE_HOVER_S; t >= 0; t -= 0.01) {
      const w = floorAliveWeight(t);
      expect(w).toBeGreaterThanOrEqual(prev);
      prev = w;
    }
    // no jolt: its rate at both ends is zero (a smoothstep)
    expect(floorAliveWeight(BRAKE_BEFORE_HOVER_S - 0.001)).toBeLessThan(1e-4);
    expect(1 - floorAliveWeight(0.001)).toBeLessThan(1e-4);
  });
});

describe('the camera goes round the star so the sky slides about 4 percent of the width a second', () => {
  for (const [w, pxPerRad] of [[1440, 1700], [390, 520], [1920, 2300]] as const) {
    it(`at ${w} px across and ${pxPerRad} px a radian`, () => {
      const rate = floorOrbitRadPerS(w, pxPerRad);
      expect(rate).toBeGreaterThan(0);
      expect((rate * pxPerRad) / w).toBeCloseTo(FLOOR_ORBIT_WIDTH_PER_S, 12);
      // MOTION: about 4 percent, from the reference's two hovers (3.2 and 5.5)
      expect(FLOOR_ORBIT_WIDTH_PER_S).toBe(0.04);
    });
  }
  it('is still where the screen gives no scale', () => {
    expect(floorOrbitRadPerS(1440, 0)).toBe(0);
    expect(floorOrbitRadPerS(1440, Infinity)).toBe(0);
    expect(floorOrbitRadPerS(1440, Number.NaN)).toBe(0);
  });
});

describe('the suit rises and settles, one way at a time, 3.5 percent of the height a second', () => {
  it('starts where it stands, at rest, and rises for 1.1 s then settles for as long', () => {
    expect(floorRise(0)).toBe(0);
    expect(floorRise(-1)).toBe(0);
    expect(FLOOR_RISE_ONE_WAY_S).toBeGreaterThanOrEqual(1.1);
    const top = floorRise(FLOOR_RISE_ONE_WAY_S);
    expect(top).toBeCloseTo(0.035 * FLOOR_RISE_ONE_WAY_S, 12);
    expect(floorRise(2 * FLOOR_RISE_ONE_WAY_S)).toBeCloseTo(0, 12);
    // its speed at the start and at each turn is zero
    expect(floorRise(0.001) / 0.001).toBeLessThan(1e-3);
    expect(Math.abs(floorRise(FLOOR_RISE_ONE_WAY_S + 0.001) - top) / 0.001).toBeLessThan(1e-3);
  });
  it('one way only within each 1.1 s, its mean speed 3.5 percent of the height a second', () => {
    const step = 0.001;
    for (let t = step; t <= FLOOR_RISE_ONE_WAY_S; t += step) expect(floorRise(t)).toBeGreaterThanOrEqual(floorRise(t - step));
    for (let t = FLOOR_RISE_ONE_WAY_S + step; t <= 2 * FLOOR_RISE_ONE_WAY_S; t += step) expect(floorRise(t)).toBeLessThanOrEqual(floorRise(t - step));
    expect(floorRise(FLOOR_RISE_ONE_WAY_S) / FLOOR_RISE_ONE_WAY_S).toBeCloseTo(0.035, 12);
    // and again the same way after (it never drifts off)
    expect(floorRise(3 * FLOOR_RISE_ONE_WAY_S)).toBeCloseTo(floorRise(FLOOR_RISE_ONE_WAY_S), 12);
  });
});
