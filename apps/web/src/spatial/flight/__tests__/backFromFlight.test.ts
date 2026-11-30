import { describe, expect, it } from 'vitest';
import type { Vec3, WcsCameraRows } from '@albedian/camera-rig';
import { backPoseAt, backShareOf, carriedWith, rowsBetween, rowsCarriedWith } from '../backFromFlight.js';

// back-floor-no-jump-one: the way back from where the flight stands, blended into Back to Moment's travel by its share

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => {
  const n = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / n, a[1] / n, a[2] / n];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Axes looking along `z` with `up` as near their y as can be. */
function looking(z: Vec3, up: Vec3 = [0, 0, 1]): WcsCameraRows {
  const zz = unit(z);
  const x = unit(cross(up, zz));
  return { x, y: cross(zz, x), z: zz };
}
const orthonormal = (r: WcsCameraRows) => {
  for (const a of [r.x, r.y, r.z]) expect(Math.hypot(a[0], a[1], a[2])).toBeCloseTo(1, 9);
  expect(dot(r.x, r.y)).toBeCloseTo(0, 9);
  expect(dot(r.y, r.z)).toBeCloseTo(0, 9);
  expect(dot(r.x, r.z)).toBeCloseTo(0, 9);
};

const STAR: Vec3 = [3, 4, 2];
const AU_PC = 1 / 206264.806;
// The flight at the star's floor, three au out on the star's far side and a little round it, looking at the star
const FLOOR: Vec3 = [STAR[0] + 2 * AU_PC, STAR[1] + 2 * AU_PC, STAR[2] + 1 * AU_PC];
const floorPose = { positionPc: FLOOR, rows: looking([STAR[0] - FLOOR[0], STAR[1] - FLOOR[1], STAR[2] - FLOOR[2]]) };
// The travel's own pose at its first frame: the there pose a light year out toward Earth, the photo's axes
const THERE_SHARE = 1 - 0.3066 / Math.hypot(...STAR);
const THERE: Vec3 = [STAR[0] * THERE_SHARE, STAR[1] * THERE_SHARE, STAR[2] * THERE_SHARE];
const travelPose = { positionPc: THERE, rows: looking(STAR, [0, 1, 0]) };

describe('the way back from where the flight stands (backPoseAt)', () => {
  it('at a share of 0 the pose is the flight own, at 1 the travel own', () => {
    expect(backPoseAt(floorPose, travelPose, STAR, 0)).toEqual(floorPose);
    expect(backPoseAt(floorPose, travelPose, STAR, 1)).toEqual(travelPose);
  });

  it('the share from the travel progress: none at its first frame, whole at its end, all but whole by its last frames', () => {
    expect(backShareOf(1)).toBe(0);
    expect(backShareOf(0)).toBe(1);
    // the travel's last frame stands near q 0.02: what is left of the flight's pose there is under a thousandth
    expect(1 - backShareOf(0.02)).toBeLessThan(1e-3);
    for (let q = 1; q > 0; q -= 0.01) expect(backShareOf(q - 0.01)).toBeGreaterThanOrEqual(backShareOf(q));
  });

  it('the distance to the star goes over in log distance by the share, and the place leaves no jump', () => {
    const d0 = dist(FLOOR, STAR);
    const d1 = dist(THERE, STAR);
    let last = d0;
    for (let i = 1; i <= 100; i++) {
      const share = i / 100;
      const p = backPoseAt(floorPose, travelPose, STAR, share).positionPc;
      const d = dist(p, STAR);
      expect(Math.log(d)).toBeCloseTo((1 - share) * Math.log(d0) + share * Math.log(d1), 9);
      // each hundredth of the share takes a hundredth of the log distance, never more
      expect(Math.log(d / last)).toBeLessThanOrEqual((Math.log(d1 / d0) / 100) * 1.000001);
      last = d;
    }
  });

  it('the direction from the star and the look turn over along the shortest rotation, the axes staying square', () => {
    const a = unit([FLOOR[0] - STAR[0], FLOOR[1] - STAR[1], FLOOR[2] - STAR[2]]);
    const b = unit([THERE[0] - STAR[0], THERE[1] - STAR[1], THERE[2] - STAR[2]]);
    const whole = Math.acos(dot(a, b));
    for (const share of [0.1, 0.5, 0.9]) {
      const pose = backPoseAt(floorPose, travelPose, STAR, share);
      const dir = unit([pose.positionPc[0] - STAR[0], pose.positionPc[1] - STAR[1], pose.positionPc[2] - STAR[2]]);
      expect(Math.acos(Math.min(1, dot(a, dir)))).toBeCloseTo(whole * share, 6);
      orthonormal(pose.rows);
    }
  });

  it('from the far side of the star exactly (a half turn) it still turns, by some way round, with no gap', () => {
    const opposite: Vec3 = [STAR[0] - (THERE[0] - STAR[0]) * 1e-4, STAR[1] - (THERE[1] - STAR[1]) * 1e-4, STAR[2] - (THERE[2] - STAR[2]) * 1e-4];
    const p = backPoseAt({ positionPc: opposite, rows: floorPose.rows }, travelPose, STAR, 0.5).positionPc;
    for (const c of p) expect(Number.isFinite(c)).toBe(true);
    expect(dist(p, STAR)).toBeCloseTo(Math.sqrt(dist(opposite, STAR) * dist(THERE, STAR)), 9);
  });

  it('with no star known the place goes over in a line', () => {
    const p = backPoseAt(floorPose, travelPose, null, 0.25).positionPc;
    for (let i = 0; i < 3; i++) expect(p[i]).toBeCloseTo(FLOOR[i]! + (THERE[i]! - FLOOR[i]!) * 0.25, 12);
  });
});

describe('axes between two and axes carried with a turn', () => {
  it('rowsBetween gives the ends at 0 and 1 and square axes between, the angle shared out', () => {
    const a = floorPose.rows;
    const b = travelPose.rows;
    expect(rowsBetween(a, b, 0)).toBe(a);
    expect(rowsBetween(a, b, 1)).toBe(b);
    // the angle of the one rotation taking one set of axes to the other
    const turn = (p: WcsCameraRows, r: WcsCameraRows) => Math.acos(Math.max(-1, Math.min(1, (dot(p.x, r.x) + dot(p.y, r.y) + dot(p.z, r.z) - 1) / 2)));
    const half = rowsBetween(a, b, 0.5);
    orthonormal(half);
    expect(turn(a, half)).toBeCloseTo(turn(a, b) * 0.5, 9);
    expect(turn(half, b)).toBeCloseTo(turn(a, b) * 0.5, 9);
  });

  it('a vector carried with the axes keeps its parts along them', () => {
    const v: Vec3 = [0.3, -0.5, 0.8];
    const to = travelPose.rows;
    const w = carriedWith(v, floorPose.rows, to);
    expect(dot(w, to.x)).toBeCloseTo(dot(v, floorPose.rows.x), 12);
    expect(dot(w, to.y)).toBeCloseTo(dot(v, floorPose.rows.y), 12);
    expect(dot(w, to.z)).toBeCloseTo(dot(v, floorPose.rows.z), 12);
    orthonormal(rowsCarriedWith(looking([1, 2, 3]), floorPose.rows, to));
  });
});
