/**
 * floor-alive-one (DECIDED-BY-LEAD 27 Nov, MOTION's go-there-through-numbers.md number 2): the owner's reference never
 * holds a still frame, and at its hovers two things move: the camera drifts sideways (3 to 5.5 percent of the frame's
 * width a second) and the figure moves against the scene (about 3.5 percent of the frame's height a second, one way at
 * a time, no hover there long enough to show a turn). At the floor of a flight to a star, while it rests there on its
 * own, the camera goes slowly round the star at that rate (the look held on the star, as the drag's orbit) and the suit
 * rises and settles; both ease in over the brake's own time before the hover, both stay still under Reduce Motion, and
 * the first drag or steering key stops both (SPATIAL's defaults of 27 Nov 22:07, DECIDED-BY-LEAD 22:20).
 */
import { BRAKE_BEFORE_HOVER_S } from './craftAlive.js';

/** The background's slide at the floor, a share of the frame's width a second (MOTION: about 4, from 3.2 and 5.5). */
export const FLOOR_ORBIT_WIDTH_PER_S = 0.04;
/** The suit's mean speed against the scene at the floor, a share of the frame's height a second (MOTION: 3.5). */
export const FLOOR_RISE_HEIGHT_PER_S = 0.035;
/** One way of the rise or the settle, seconds: no sooner than the reference's longest hover (MOTION: 1.1 s). */
export const FLOOR_RISE_ONE_WAY_S = 1.1;
/** Half the rise's reach, a share of the frame's height: a mean speed of FLOOR_RISE_HEIGHT_PER_S over each one way. */
export const FLOOR_RISE_HALF_REACH = (FLOOR_RISE_HEIGHT_PER_S * FLOOR_RISE_ONE_WAY_S) / 2;

/**
 * How much of the floor's motion plays, 0 to 1, by the time left to the hover: none until the brake begins
 * (BRAKE_BEFORE_HOVER_S before it), all of it at the hover, eased in on a smoothstep so neither starts with a jolt.
 */
export function floorAliveWeight(timeToHoverS: number): number {
  const x = Math.min(1, Math.max(0, 1 - timeToHoverS / BRAKE_BEFORE_HOVER_S));
  return x * x * (3 - 2 * x);
}

/**
 * approach-orbit-one (MOTION's numbers, `.lead/kiro/inbox/done/MOTION-approach-orbit-NOTE.md`, DECIDED-BY-LEAD 29 Nov
 * 05:32): the floor's orbit begins at the hand-over and eases in from nothing over this long, linearly, as the camera
 * flight's own motion dies (it carries on 0.5 to 0.55 s past the hand-over in MOTION's four takes), so the sky turns over
 * smoothly and never stands still.
 */
export const APPROACH_ORBIT_EASE_S = 0.5;

/** How much of the orbit's rate plays `clockS` seconds after the hand-over (or after the steering is given back). */
export function approachOrbitWeight(clockS: number): number {
  return Math.min(1, Math.max(0, clockS / APPROACH_ORBIT_EASE_S));
}

/**
 * The orbit's rate across, radians a second, positive toward the view's right (orbit.ts's sense), so the background
 * slides left: the hover after the reference's long journey (fx -0.15 at 20.25 to 21.0 s) (SPATIAL's default, DECIDED-BY-LEAD 22:20).
 * The look held on the star turns by the orbit's own angle, so the sky slides by it at the screen's pixels a radian.
 */
export function floorOrbitRadPerS(viewportWidthPx: number, screenPxPerRad: number): number {
  if (!(screenPxPerRad > 0) || !Number.isFinite(screenPxPerRad)) return 0;
  return (FLOOR_ORBIT_WIDTH_PER_S * Math.max(1, viewportWidthPx)) / screenPxPerRad;
}

/**
 * The suit's rise above its framing point, a share of the frame's height, `t` seconds into the floor's motion: up from
 * where it stands for FLOOR_RISE_ONE_WAY_S, then settling back as long, on a cosine so each turn is smooth.
 */
export function floorRise(t: number): number {
  if (!(t > 0)) return 0;
  return FLOOR_RISE_HALF_REACH * (1 - Math.cos((Math.PI * t) / FLOOR_RISE_ONE_WAY_S));
}
