import { describe, expect, it } from 'vitest';
import { MOTION_TOKENS } from '@albedian/design-system';
import { FLIGHT_MS } from '../../../hooks/useCameraFlightAnimation.js';
import { AU_PC, GO_THERE_APPROACH_S, GO_THERE_TO_FLOOR_S, HOVER_WITHIN_FLOORS, NEAR_STAR_TAU_S, approachTauS, headingRows, nearStarFloorPc, nearStarStep, pacedSpeed, startHandover, timeToHoverS, turnBetween, turnedRows } from '../nearStar.js';
import { BRAKE_BEFORE_HOVER_S, paceAsk } from '../craftAlive.js';
import { STEER_START_SPEED_PC_S } from '../steering.js';

// go-there-through-one (DECIDED-BY-LEAD 27 Nov 19:37, MOTION's go-there-through-numbers.md number 1): Go there takes 13 s
// from the press to the floor for every star: its 1.5 s camera flight to the light year, then the paced approach at the
// log-rate that reaches the floor in the rest; the arrival's 0.07 s ease, cruise until 0.75 s before the hover, the
// brake and the hover by time carried over unchanged.

const LY_PC = 1 / 3.261563777;
// Floors from a dim star's (0.01 au, a ten-thousandth of the Sun's light) to a bright giant's (about 100 au)
const FLOORS_AU = [0.01, 0.3, 1, 3.24, 12, 100];

/** The approach flown frame by frame straight at a star a light year off, at 60 frames a second: the seconds to the hover. */
/** A star 10 pc from Earth whose light puts its floor at `floorAu` (the floor is 1 AU times the root of its light in Suns). */
function starWithFloor(floorAu: number) {
  return { positionPc: [0, 0, LY_PC] as [number, number, number], earthPc: 10, magnitude: 4.83 - 2.5 * Math.log10(floorAu * floorAu) };
}

/** The approach flown frame by frame straight at a star a light year off, at 60 frames a second: the seconds to the hover. */
function flown(floorAu: number): number {
  const star = starWithFloor(floorAu);
  const floorPc = nearStarFloorPc(star);
  const tau = approachTauS(LY_PC, floorPc);
  const set = Math.max(STEER_START_SPEED_PC_S, LY_PC / tau);
  let s = { positionPc: [0, 0, 0] as [number, number, number], rows: { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as never };
  for (let f = 1; f < 60 * 40; f++) {
    const n = nearStarStep(s, set, { yawRadPerS: 0, pitchRadPerS: 0 } as never, 1 / 60, star, tau);
    if (n.distancePc <= floorPc * HOVER_WITHIN_FLOORS) return f / 60;
    s = { positionPc: n.positionPc as [number, number, number], rows: n.rows as never };
  }
  return Number.POSITIVE_INFINITY;
}

describe('Go there to the floor in 13 s for every star (go-there-through-one)', () => {
  it('is the camera flight of 1.5 s and the approach of 11.5 s', () => {
    expect(GO_THERE_TO_FLOOR_S).toBe(13);
    expect(FLIGHT_MS).toBe(2 * MOTION_TOKENS.cameraHalfMs);
    expect(GO_THERE_APPROACH_S + FLIGHT_MS / 1000).toBeCloseTo(GO_THERE_TO_FLOOR_S, 9);
    expect(GO_THERE_APPROACH_S).toBeCloseTo(11.5, 9);
  });

  for (const floorAu of FLOORS_AU) {
    it(`reaches the hover in the approach's 11.5 s from a light year to a floor of ${floorAu} au, by the time known in advance and by the frames`, () => {
      const floorPc = nearStarFloorPc(starWithFloor(floorAu));
      expect(floorPc / AU_PC).toBeCloseTo(floorAu, 9);
      const tau = approachTauS(LY_PC, floorPc);
      const set = Math.max(STEER_START_SPEED_PC_S, LY_PC / tau);
      const known = timeToHoverS(LY_PC, set, floorPc, tau);
      // the pace alone takes exactly 11.5 s to the floor; the 0.07 s ease adds its last few tenths
      expect(known).toBeGreaterThan(GO_THERE_APPROACH_S - 0.05);
      expect(known).toBeLessThan(GO_THERE_APPROACH_S + 0.5);
      // frames of a sixtieth of a second pace from each frame's start, about dt / (2 tau) of the time early (0.15 s at most)
      expect(Math.abs(flown(floorAu) - known)).toBeLessThan(0.25);
      // the set speed never holds the pace back at the start
      expect(pacedSpeed(set, LY_PC, floorPc, tau)).toBeCloseTo(LY_PC / tau, 12);
    });
  }

  it('is the steering\'s own 2.5 s pace by default and where the way is within a factor e of the floor', () => {
    expect(pacedSpeed(10, 1, 0.001)).toBeCloseTo(1 / NEAR_STAR_TAU_S, 12);
    expect(timeToHoverS(1, 10, 1e-6)).toBeCloseTo(timeToHoverS(1, 10, 1e-6, NEAR_STAR_TAU_S), 12);
    expect(approachTauS(2 * AU_PC, AU_PC)).toBe(NEAR_STAR_TAU_S);
    expect(approachTauS(0, AU_PC)).toBe(NEAR_STAR_TAU_S);
    expect(approachTauS(LY_PC, 0)).toBe(NEAR_STAR_TAU_S);
    expect(approachTauS(LY_PC, AU_PC)).toBeCloseTo(GO_THERE_APPROACH_S / Math.log(LY_PC / AU_PC), 12);
  });

  it('turns to a star straight behind: the half turn has its axis (the resume after free flight through the star)', () => {
    const rows = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as never;
    for (const behind of [[0, 0, -1], [1e-13, 0, -1], [0, 0.3, -1]] as [number, number, number][]) {
      const to = headingRows(rows, behind)!;
      const { axis, angleRad } = turnBetween(rows, to);
      expect(angleRad).toBeGreaterThan(2.8);
      const turned = turnedRows(rows, axis, angleRad) as unknown as { z: number[] };
      const n = Math.hypot(...behind);
      expect(turned.z[0]).toBeCloseTo(behind[0] / n, 9);
      expect(turned.z[1]).toBeCloseTo(behind[1] / n, 9);
      expect(turned.z[2]).toBeCloseTo(behind[2] / n, 9);
      expect(startHandover({ positionPc: [0, 0, 0], rows }, { positionPc: behind, earthPc: 10, magnitude: 0 })).not.toBeNull();
    }
  });

  it('brakes by the flight\'s own pace: cruise until 0.75 s before the hover, then the brake', () => {
    const floorPc = 3.24 * AU_PC;
    const tau = approachTauS(LY_PC, floorPc);
    const set = Math.max(STEER_START_SPEED_PC_S, LY_PC / tau);
    // the distance 1 s and 0.5 s before the hover on the pace alone (beyond the ease's reach)
    const d1 = floorPc * Math.exp(1 / tau) * 1.2;
    const before = timeToHoverS(d1, set, floorPc, tau);
    expect(before).toBeGreaterThan(BRAKE_BEFORE_HOVER_S);
    expect(paceAsk({ setPcPerS: set, floorPc, distancePc: d1, speedDirection: 0, tauS: tau })).toEqual({ cruise: 1, brake: 0 });
    // at the steering's pace the same place is further from the hover, so it reads its own time
    expect(timeToHoverS(d1, set, floorPc)).toBeGreaterThan(before);
    let near = d1;
    while (timeToHoverS(near, set, floorPc, tau) > BRAKE_BEFORE_HOVER_S * 0.9) near = floorPc + (near - floorPc) * 0.9;
    expect(paceAsk({ setPcPerS: set, floorPc, distancePc: near, speedDirection: 0, tauS: tau })).toEqual({ cruise: 0, brake: 1 });
    expect(nearStarFloorPc(null)).toBe(AU_PC);
  });
});

/** Straight at the star from `fromPc` at `set` on fine frames (`dt`, seconds): the seconds to the hover. */
function flownFine(floorAu: number, fromPc: number, set: number, tau: number, dt: number): number {
  const star = { ...starWithFloor(floorAu), positionPc: [0, 0, fromPc] as [number, number, number] };
  const floorPc = nearStarFloorPc(star);
  let s = { positionPc: [0, 0, 0] as [number, number, number], rows: { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as never };
  for (let f = 1; f < 60 / dt; f++) {
    const n = nearStarStep(s, set, { yawRadPerS: 0, pitchRadPerS: 0 } as never, dt, star, tau);
    if (n.distancePc <= floorPc * HOVER_WITHIN_FLOORS) return f * dt;
    s = { positionPc: n.positionPc as [number, number, number], rows: n.rows as never };
  }
  return Number.POSITIVE_INFINITY;
}

// Round two's survivors on timeToHoverS's own pace (the meeting points and each stretch's rule): the time known in
// advance, which the poses go by, is the flight's own on fine frames at the approach's pace, and at a set speed below it
// too (S slowed it and was let go), where the set speed rules the first stretch and the pace the next
describe('the time to the hover known in advance is the flight\'s own, at the approach\'s pace (go-there-through-one)', () => {
  for (const floorAu of [0.01, 12]) {
    for (const share of [1, 0.3, 0.05]) {
      it(`floor ${floorAu} au, the set speed ${share} of the pace at a light year`, () => {
        const floorPc = nearStarFloorPc(starWithFloor(floorAu));
        const tau = approachTauS(LY_PC, floorPc);
        expect(tau).toBeLessThan(NEAR_STAR_TAU_S);
        const set = share === 1 ? Math.max(STEER_START_SPEED_PC_S, LY_PC / tau) : (share * LY_PC) / tau;
        const known = timeToHoverS(LY_PC, set, floorPc, tau);
        expect(Math.abs(flownFine(floorAu, LY_PC, set, tau, 1 / 4000) - known)).toBeLessThan(0.01);
      });
    }
  }
});
