import { CHASE_FOLLOW_SECONDS, followRows, type Vec3, type WcsCameraRows } from '@albedian/camera-rig';

/** A camera's place and axes in the flight. */
export interface FlightPose {
  readonly positionPc: Vec3;
  readonly rows: WcsCameraRows;
}

/**
 * The axes `share` of the way from `a` to `b` along the shortest rotation (0 gives `a`, 1 gives `b`): followRows turns by
 * the fraction 1 - exp(-dt / CHASE_FOLLOW_SECONDS) of that rotation, so the dt giving `share` is taken.
 */
export function rowsBetween(a: WcsCameraRows, b: WcsCameraRows, share: number): WcsCameraRows {
  if (!(share > 0)) return a;
  if (share >= 1) return b;
  return followRows(a, b, -CHASE_FOLLOW_SECONDS * Math.log(1 - share));
}

/** `v` turned with the axes: the same parts along `to`'s axes as it had along `from`'s. */
export function carriedWith(v: Vec3, from: WcsCameraRows, to: WcsCameraRows): Vec3 {
  const along = (r: Vec3) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2];
  const x = along(from.x);
  const y = along(from.y);
  const z = along(from.z);
  return [to.x[0] * x + to.y[0] * y + to.z[0] * z, to.x[1] * x + to.y[1] * y + to.z[1] * z, to.x[2] * x + to.y[2] * y + to.z[2] * z];
}

/** Axes carried with the camera's turn from `from` to `to` (a craft's own axes, so it keeps its look in the frame). */
export function rowsCarriedWith(rows: WcsCameraRows, from: WcsCameraRows, to: WcsCameraRows): WcsCameraRows {
  return { x: carriedWith(rows.x, from, to), y: carriedWith(rows.y, from, to), z: carriedWith(rows.z, from, to) };
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);

/** The unit direction `share` of the way from `a` to `b` (both unit) along the great circle; across a half turn, by any. */
function slerpUnit(a: Vec3, b: Vec3, share: number): Vec3 {
  const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const angle = Math.acos(dot);
  if (angle < 1e-9) return b;
  let axisFree: Vec3;
  if (Math.PI - angle < 1e-9) {
    // Opposite: any half turn will do; about an axis square to `a`
    const side: Vec3 = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const k = a[0] * side[0] + a[1] * side[1] + a[2] * side[2];
    const t = sub(side, [a[0] * k, a[1] * k, a[2] * k]);
    const n = len(t);
    axisFree = [t[0] / n, t[1] / n, t[2] / n];
  } else {
    // The unit direction square to `a` toward `b`, in their plane
    const t = sub(b, [a[0] * dot, a[1] * dot, a[2] * dot]);
    const n = len(t);
    axisFree = [t[0] / n, t[1] / n, t[2] / n];
  }
  const th = angle * share;
  const c = Math.cos(th);
  const s = Math.sin(th);
  return [a[0] * c + axisFree[0] * s, a[1] * c + axisFree[1] * s, a[2] * c + axisFree[2] * s];
}

/**
 * The way back's share of the travel's own pose at the travel's progress q (1 at its first frame, toward 0 at its last):
 * 1 - q squared, so it leaves the flight's pose as the travel leaves its own (its first steps are its slowest) and is
 * the travel's own by its last frames. A share of 1 - q would not be: from a star's floor the way back spans some
 * seventeen in log distance, so the travel's last frame (q near 0.02) would stand about a third nearer the star than
 * the travel's own as the photo comes back.
 */
export function backShareOf(q: number): number {
  const t = Math.min(1, Math.max(0, q));
  return 1 - t * t;
}

/**
 * back-floor-no-jump-one: the way back from where the flight stands. Back to Moment's travel (animateReturnToMoment)
 * runs its progress q from 1 to 0, from the there pose (the place the flight was handed over at, a light year out) to
 * Earth, its distance to the star moving in log distance. A flight that has flown on from the there pose (to the star's
 * floor, round it, or on its own) starts that travel from where it stands instead: its distance to the star goes over to
 * the travel's in log distance, as the approach brought it in (equal ratios in equal shares), and its direction from the
 * star and its look turn to the travel's along the shortest rotation, each by `share` (0 the flight's pose, 1 the
 * travel's); backShareOf gives it from q, so the first frame is the flight's last and the last frames are the travel's
 * own. With no star known the place goes over in a line.
 */
export function backPoseAt(from: FlightPose, travel: FlightPose, starPc: Vec3 | null, shareAsked: number): FlightPose {
  const share = Math.min(1, Math.max(0, shareAsked));
  if (share <= 0) return from;
  if (share >= 1) return travel;
  const rows = rowsBetween(from.rows, travel.rows, share);
  const line = (): Vec3 => [0, 1, 2].map((i) => from.positionPc[i]! + (travel.positionPc[i]! - from.positionPc[i]!) * share) as Vec3;
  if (!starPc) return { positionPc: line(), rows };
  const a = sub(from.positionPc, starPc);
  const b = sub(travel.positionPc, starPc);
  const da = len(a);
  const db = len(b);
  if (!(da > 0) || !(db > 0)) return { positionPc: line(), rows };
  const d = Math.exp(Math.log(da) * (1 - share) + Math.log(db) * share);
  const dir = slerpUnit([a[0] / da, a[1] / da, a[2] / da], [b[0] / db, b[1] / db, b[2] / db], share);
  return { positionPc: [starPc[0] + dir[0] * d, starPc[1] + dir[1] * d, starPc[2] + dir[2] * d], rows };
}
