import { craftPlacementInView, photoCameraClipMatrix, wcsCameraRows, type PhotoPinhole, type Vec3, type WcsCameraRows } from '@albedian/camera-rig';
import type { FlightCamera } from './flightFrame.js';
import { CRAFT_FRAMING, modelToIcrs, type Craft } from './crafts.js';
import { ALIVE_TAU } from './craftAlive.js';

/**
 * pilot-1: the craft's scene for its renderer. The scene is laid out in metres along ICRS axes around the camera,
 * which keeps the photo's orientation and stands where the flight's camera stands: the craft a few metres ahead of it
 * at the framing point, turned to face the star flown to. Its stars stay the star layer's: metres never move a star.
 */

/** The flight camera as the pinhole the craft is drawn through (the solve's lens model left out for a near object). */
export function photoPinholeOf(camera: FlightCamera): PhotoPinhole {
  return {
    rows: wcsCameraRows(camera.wcs),
    crpixX: camera.wcs.crpixX,
    crpixY: camera.wcs.crpixY,
    scaleRadPerPx: (camera.wcs.scaleDegPerPx * Math.PI) / 180,
    storedToScreen: camera.storedToScreen,
    viewportWidthPx: camera.viewportWidthPx,
    viewportHeightPx: camera.viewportHeightPx,
  };
}

/** Where a screen frames the craft: its centre in window pixels and its bounding sphere's diameter across. */
export interface CraftFraming {
  readonly xPx: number;
  readonly yPx: number;
  readonly diameterPx: number;
  /** The height of the frame the craft is framed in, px: the window on the laptop, the sky above the readout on a phone. */
  readonly frameHeightPx?: number;
  /**
   * craft-phone-frame-two: on the phone, while the craft takes its arrival place (arrivalCraftFraming): where it moves
   * from, its ruled resting place, the share of the move made, and the box about the star's resting point its own box
   * keeps clear of there (the mark's half and the arrival's clearance), so the layer can fit the resting place to the
   * craft as drawn and move toward that.
   */
  readonly arrival?: { readonly from: CraftFraming; readonly to: CraftFraming; readonly share: number; readonly clearOfPx: ScreenBox };
}

/** The laptop window D26's frame was approved at, CSS px. */
export const LAPTOP_FRAME_PX = { width: 1440, height: 900 } as const;

/**
 * craft-frame-share-one (DECIDED-BY-LEAD 27 Nov 12:04): how much larger than D26's 320 px the craft is framed on a
 * larger window: the smaller of the width's and the height's ratio to 1440 by 900, never below 1, so the craft keeps
 * the laptop's approved share of the frame on a larger window (the film's 1920 by 1080 frames it at 384 px) and stays
 * 320 px on any smaller one.
 */
export function laptopFrameShare(viewportWidthPx: number, viewportHeightPx: number): number {
  return Math.max(1, Math.min(viewportWidthPx / LAPTOP_FRAME_PX.width, viewportHeightPx / LAPTOP_FRAME_PX.height));
}

/**
 * D26 item 2 on the laptop: centred across, its middle at 62 percent of the window's height, 320 px across, grown with
 * a larger window by `laptopFrameShare`.
 */
export function laptopCraftFraming(camera: FlightCamera): CraftFraming {
  return {
    xPx: CRAFT_FRAMING.xFraction * camera.viewportWidthPx,
    yPx: CRAFT_FRAMING.yFraction * camera.viewportHeightPx,
    diameterPx: CRAFT_FRAMING.diameterPx * laptopFrameShare(camera.viewportWidthPx, camera.viewportHeightPx),
    frameHeightPx: camera.viewportHeightPx,
  };
}

/**
 * D30 item 1 at phone width: the sky's height is the band from the top bar's foot to the readout's top, as NASA's Eyes
 * frames the craft it follows inside its own band; the craft centred across, its middle at 62 percent of that band
 * (D26's 62 percent), 184 px across.
 */
export const PHONE_SKY_TOP_PX = 104;
export const PHONE_CRAFT_DIAMETER_PX = 184;
export function phoneCraftFraming(viewportWidthPx: number, readoutTopPx: number): CraftFraming {
  return {
    xPx: viewportWidthPx / 2,
    yPx: PHONE_SKY_TOP_PX + CRAFT_FRAMING.yFraction * (readoutTopPx - PHONE_SKY_TOP_PX),
    diameterPx: PHONE_CRAFT_DIAMETER_PX,
    frameHeightPx: readoutTopPx - PHONE_SKY_TOP_PX,
  };
}

/**
 * craft-phone-frame-one (DECIDED-BY-LEAD 27 Nov 17:48): on the phone the craft's own box on screen keeps this much clear
 * of the top bar's foot and of the readout's top, the clearance the arrival's rule keeps from the readout and the mark
 * (UIUX-arrivalstar 16:32, ARRIVAL_CLEAR_PX).
 */
export const PHONE_BAND_CLEAR_PX = 8;

/** The band a phone's craft stands whole in, CSS px: its top, foot and sides. */
export interface PhoneBand {
  readonly topPx: number;
  readonly bottomPx: number;
  readonly leftPx: number;
  readonly rightPx: number;
}

/**
 * The band a phone's craft stands whole in: from the top bar's foot to the readout's top and from the window's left side
 * to its right (craft-phone-frame-two, DECIDED-BY-LEAD 27 Nov 21:39), each PHONE_BAND_CLEAR_PX clear.
 */
export function phoneBandOf(framing: CraftFraming, viewportWidthPx: number): PhoneBand | null {
  if (!(framing.frameHeightPx !== undefined && framing.frameHeightPx > 0)) return null;
  if (!(viewportWidthPx > 2 * PHONE_BAND_CLEAR_PX)) return null;
  return {
    topPx: PHONE_SKY_TOP_PX + PHONE_BAND_CLEAR_PX,
    bottomPx: PHONE_SKY_TOP_PX + framing.frameHeightPx - PHONE_BAND_CLEAR_PX,
    leftPx: PHONE_BAND_CLEAR_PX,
    rightPx: viewportWidthPx - PHONE_BAND_CLEAR_PX,
  };
}

export type ScreenBox = { x0: number; y0: number; x1: number; y1: number };

/**
 * craft-phone-frame-one and two: the framing that brings a craft whose box on screen spans `box` (CSS px, as drawn at
 * `framing`) whole into `band`: moved down or up, and left or right, only as far as it must, its size kept; where the
 * box is taller or wider than the band, drawn smaller by the band over its height or width, whichever is less (its box
 * scaling about the framing point with the framed size), then moved as far as it must. Unchanged where the box already
 * stands inside the band.
 */
export function phoneBandFit(framing: CraftFraming, box: ScreenBox, band: PhoneBand): CraftFraming {
  const tall = box.y1 - box.y0;
  const wide = box.x1 - box.x0;
  const room = band.bottomPx - band.topPx;
  const across = band.rightPx - band.leftPx;
  if (!(tall > 0) || !(room > 0) || !(wide > 0) || !(across > 0)) return framing;
  const k = Math.min(1, room / tall, across / wide);
  const scaled: ScreenBox = k < 1
    ? { x0: framing.xPx + (box.x0 - framing.xPx) * k, y0: framing.yPx + (box.y0 - framing.yPx) * k, x1: framing.xPx + (box.x1 - framing.xPx) * k, y1: framing.yPx + (box.y1 - framing.yPx) * k }
    : box;
  const dy = scaled.y0 < band.topPx ? band.topPx - scaled.y0 : scaled.y1 > band.bottomPx ? band.bottomPx - scaled.y1 : 0;
  const dx = scaled.x0 < band.leftPx ? band.leftPx - scaled.x0 : scaled.x1 > band.rightPx ? band.rightPx - scaled.x1 : 0;
  if (k === 1 && dx === 0 && dy === 0) return framing;
  return { ...framing, xPx: framing.xPx + dx, yPx: framing.yPx + dy, diameterPx: framing.diameterPx * k };
}

/** How far past the band a fitted box may stand, CSS px (a quarter pixel: what the drawn box's rounding allows). */
export const PHONE_FIT_TOLERANCE_PX = 0.25;

/**
 * craft-phone-frame-one and two: the framing whose drawn box (`boxAt`: the craft placed at a framing and measured from
 * its own parts, as drawn) stands whole in `band`. A box that fits the band's height and width is moved only
 * (phoneBandFit, again on the box as drawn there, since a framing point moved is another ray). A box taller or wider
 * than the band is drawn at the largest size whose box fits both ways, found by halving (a part near the camera makes
 * the box grow faster than the size, so one scale by the band over the box would draw it smaller than it must), then
 * moved. None when the craft cannot be placed.
 */
export function fitFramingToBand(framing: CraftFraming, band: PhoneBand, boxAt: (f: CraftFraming) => ScreenBox | null): { framing: CraftFraming; box: ScreenBox } | null {
  const tol = PHONE_FIT_TOLERANCE_PX;
  const room = band.bottomPx - band.topPx;
  const across = band.rightPx - band.leftPx;
  const inside = (b: ScreenBox) => b.y0 >= band.topPx - tol && b.y1 <= band.bottomPx + tol && b.x0 >= band.leftPx - tol && b.x1 <= band.rightPx + tol;
  const fitsSize = (b: ScreenBox) => b.y1 - b.y0 <= room && b.x1 - b.x0 <= across;
  // The edge a box crossed on each axis and the band's edge it must stand at: where a framing point moved draws its box
  // further than the point (another ray), the first move takes it past that edge into the band, so it is brought back
  // by the move's own measured share, only as far as it must stand
  const crossed = (b: ScreenBox) => ({
    x: b.x0 < band.leftPx - tol ? { at: (c: ScreenBox) => c.x0, edge: band.leftPx } : b.x1 > band.rightPx + tol ? { at: (c: ScreenBox) => c.x1, edge: band.rightPx } : null,
    y: b.y0 < band.topPx - tol ? { at: (c: ScreenBox) => c.y0, edge: band.topPx } : b.y1 > band.bottomPx + tol ? { at: (c: ScreenBox) => c.y1, edge: band.bottomPx } : null,
  });
  const moved = (f: CraftFraming, b: ScreenBox) => {
    let at = { framing: f, box: b };
    for (let pass = 0; pass < 4 && !inside(at.box); pass++) {
      const next = phoneBandFit(at.framing, at.box, band);
      const box = boxAt(next);
      if (!box) break;
      at = { framing: next, box };
    }
    const sides = crossed(b);
    for (let pass = 0; pass < 3 && inside(at.box); pass++) {
      let back = at.framing;
      for (const [axis, side] of [['x', sides.x], ['y', sides.y]] as const) {
        if (!side) continue;
        const off = side.edge - side.at(at.box);
        const was = axis === 'x' ? f.xPx : f.yPx;
        const now = axis === 'x' ? at.framing.xPx : at.framing.yPx;
        const share = now === was ? 0 : (side.at(at.box) - side.at(b)) / (now - was);
        if (!(Math.abs(off) > tol) || !(share > 0)) continue;
        back = axis === 'x' ? { ...back, xPx: now + off / share } : { ...back, yPx: now + off / share };
      }
      if (back === at.framing) break;
      const box = boxAt(back);
      if (!box || !inside(box)) break;
      at = { framing: back, box };
    }
    return at;
  };
  const first = boxAt(framing);
  if (!first) return null;
  if (inside(first)) return { framing, box: first };
  // The largest share of the framed size, from `from` up, whose box fits the band both ways at `at`'s framing point
  const largest = (at: CraftFraming, from: number) => {
    let lo = from;
    let hi = 1;
    let best: { framing: CraftFraming; box: ScreenBox } | null = null;
    for (let step = 0; step < 12; step++) {
      const k = (lo + hi) / 2;
      const f = { ...at, diameterPx: framing.diameterPx * k };
      const b = boxAt(f);
      if (b && fitsSize(b)) {
        lo = k;
        best = { framing: f, box: b };
      } else hi = k;
    }
    return best;
  };
  // A framing point moved is another ray, so a box that fitted before a move may be drawn smaller by it (its box grew)
  // or the size that fitted before it may no longer be the largest after it: the largest found again where the box was
  // moved to, and moved again, until it grows no more
  const refined = (from: { framing: CraftFraming; box: ScreenBox }) => {
    let at = from;
    for (let round = 0; round < 4; round++) {
      const again = largest(at.framing, at.framing.diameterPx / framing.diameterPx);
      if (!again || !(again.framing.diameterPx > at.framing.diameterPx)) break;
      const next = moved(again.framing, again.box);
      if (!inside(next.box)) break;
      at = next;
    }
    return at;
  };
  if (fitsSize(first)) {
    const at = moved(framing, first);
    return at.framing.diameterPx < framing.diameterPx ? refined(at) : at;
  }
  const best = largest(framing, 0);
  if (!best) return { framing, box: first };
  return refined(moved(best.framing, best.box));
}

/**
 * craft-phone-frame-two (DECIDED-BY-LEAD 28 Nov 05:37): the framing whose drawn box stands whole in `band` and clear of
 * `clear` (the star's mark at its resting point with the arrival's clearance): the sides first (fitFramingToBand); then,
 * where its box still reaches into `clear`, moved up above it as the arrival's rule of 24 Nov 16:32 allows, only as far
 * as it must, and drawn smaller only where up is not enough (fitFramingToBand again, in the band above the clearance).
 * Whole only, where the band leaves no room above the clearance. None when the craft cannot be placed.
 */
export function fitFramingClearOf(framing: CraftFraming, band: PhoneBand, clear: ScreenBox, boxAt: (f: CraftFraming) => ScreenBox | null): { framing: CraftFraming; box: ScreenBox } | null {
  const whole = fitFramingToBand(framing, band, boxAt);
  if (!whole) return null;
  const tol = PHONE_FIT_TOLERANCE_PX;
  const b = whole.box;
  const over = b.x1 > clear.x0 + tol && b.x0 < clear.x1 - tol && b.y1 > clear.y0 + tol && b.y0 < clear.y1 - tol;
  if (!over) return whole;
  const above: PhoneBand = { ...band, bottomPx: Math.min(band.bottomPx, clear.y0) };
  if (!(above.bottomPx > above.topPx)) return whole;
  return fitFramingToBand(whole.framing, above, boxAt) ?? whole;
}

/**
 * craft-star-clear-steer-one version two (AUDIT-D's verdict on 8d8b259af): how far the star's clearance moves the
 * framing beyond the band's own place, across, down and its size's ratio, so the layer can ease that lift rather than
 * draw it at once.
 */
export interface ClearLift {
  readonly dx: number;
  readonly dy: number;
  readonly scale: number;
}
/** The lift last asked (`target`), the part of it not yet drawn (`owed`, eased away), and when (performance.now, ms). */
export interface DrawnLift {
  readonly target: ClearLift;
  readonly owed: ClearLift;
  readonly atMs: number;
}
export const NO_LIFT: ClearLift = { dx: 0, dy: 0, scale: 1 };
const NOTHING_OWED: ClearLift = { dx: 0, dy: 0, scale: 0 };

export function liftOf(plain: CraftFraming, cleared: CraftFraming): ClearLift {
  return { dx: cleared.xPx - plain.xPx, dy: cleared.yPx - plain.yPx, scale: plain.diameterPx > 0 ? cleared.diameterPx / plain.diameterPx : 1 };
}

export function lifted(plain: CraftFraming, lift: ClearLift): CraftFraming {
  return { ...plain, xPx: plain.xPx + lift.dx, yPx: plain.yPx + lift.dy, diameterPx: plain.diameterPx * lift.scale };
}

/**
 * A change of the lift faster than this is a jump, px a second: AUDIT-D's measure of a hop, 3 px in one frame at 60
 * frames a second. The lift jumps where the craft's box first reaches the star's clearance from the side (up "only as
 * far as it must" is then the whole overlap at once) and where the hold ends; it changes slowly as a drag turns the craft.
 */
export const LIFT_JUMP_PX_S = 180;
/** Owed lift under this is drawn: px across and down (and the same share of the craft's size). */
export const LIFT_SNAP_PX = 0.01;

/**
 * The lift drawn now. A jump in what the clearance asks is owed and eased away on the brake's own smoothing
 * (ALIVE_TAU.brake, first order, frame-rate independent), since the clearance engages as the body brakes; a slower change
 * is drawn as it comes, so a drag never leaves the craft behind its cleared place. A craft with none drawn yet, or under
 * Reduce Motion, takes the lift at once. `sizePx` is the framed size the scale's change is read against.
 */
export function easeClearLift(shown: { clearLift?: DrawnLift }, target: ClearLift, nowMs: number, reduced: boolean, sizePx: number): ClearLift {
  const prev = shown.clearLift;
  if (!prev || reduced) {
    shown.clearLift = { target, owed: NOTHING_OWED, atMs: nowMs };
    return target;
  }
  const dt = Math.max(0, (nowMs - prev.atMs) / 1000);
  const decay = Math.exp(-dt / ALIVE_TAU.brake);
  const owe = (owed: number, was: number, now: number, perPx: number) => {
    const jump = Math.abs(now - was) * perPx > LIFT_JUMP_PX_S * dt;
    const left = (owed + (jump ? now - was : 0)) * decay;
    return Math.abs(left) * perPx < LIFT_SNAP_PX ? 0 : left;
  };
  const owed: ClearLift = {
    dx: owe(prev.owed.dx, prev.target.dx, target.dx, 1),
    dy: owe(prev.owed.dy, prev.target.dy, target.dy, 1),
    scale: owe(prev.owed.scale, prev.target.scale, target.scale, Math.max(1, sizePx)),
  };
  shown.clearLift = { target, owed, atMs: nowMs };
  return { dx: target.dx - owed.dx, dy: target.dy - owed.dy, scale: target.scale - owed.scale };
}

/**
 * How wide a craft looks from behind at rest, in its model's units: the larger of its bounding box's extents along the
 * model's own up and right (forward x up), the box's size along each model axis given. A long part (Voyager's boom)
 * makes the bounding sphere far wider than the craft looks, so the framing's "across" (D26 item 2, D30 item 1) is this.
 */
export function restExtentM(craft: Craft, boxSize: Vec3): number {
  const f = craft.modelForward;
  const u = craft.modelUp;
  const r: Vec3 = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]];
  const along = (a: Vec3) => Math.abs(a[0]) * boxSize[0] + Math.abs(a[1]) * boxSize[1] + Math.abs(a[2]) * boxSize[2];
  return Math.max(along(u), along(r));
}

/**
 * Half of what the screen frames for a craft (D26 item 2, D30 item 1): its body's radius where the design lane rules it
 * framed by the body (18:35); else half of how wide it looks from behind; else its bounding sphere.
 */
export function craftFrameRadiusM(craft: Craft, boxSize: Vec3, sphereRadiusM: number): number {
  return craft.frameByBodyRadiusM ?? (restExtentM(craft, boxSize) / 2 || sphereRadiusM);
}

export interface CraftScene {
  /** Model space to camera-relative ICRS metres, column-major 4 by 4 (three.js Matrix4.fromArray). */
  readonly modelMatrix: number[];
  /** Camera-relative ICRS metres to clip space, column-major 4 by 4. */
  readonly clipMatrix: number[];
  readonly near: number;
  readonly far: number;
  /** Unit vector from the craft toward the Sun: the one real light out there. */
  readonly toSun: Vec3;
}

/**
 * The way the craft flies: while steered its own axes' look (the chase camera's where it has none); at rest toward the
 * star the camera frames. None where the camera stands on that star.
 */
export function craftHeadingOf(camera: FlightCamera, steer?: { positionPc: Vec3; rows: WcsCameraRows; craftRows?: WcsCameraRows }): Vec3 | null {
  if (steer) return (steer.craftRows ?? steer.rows).z;
  const o = camera.observerPc;
  const t = camera.referencePc;
  const along: Vec3 = [t[0] - o[0], t[1] - o[1], t[2] - o[2]];
  const toTarget = Math.hypot(along[0], along[1], along[2]);
  if (!(toTarget > 0)) return null;
  return [along[0] / toTarget, along[1] / toTarget, along[2] / toTarget];
}

/**
 * The craft's scene for a model whose bounding sphere has `modelCentre` and `modelRadius` in its own units, or none
 * when the camera has no star to fly to (the reference is the Sun).
 */
export function craftSceneOf(
  camera: FlightCamera,
  craft: Craft,
  modelCentre: Vec3,
  modelRadius: number,
  /**
   * While the person steers (pilot-1e): where the camera stands and its axes, and the craft's own axes when the chase
   * camera's look lags behind them (MOTION k13); the craft flies along its own heading, framed as at rest from its axes.
   */
  steer?: { positionPc: Vec3; rows: WcsCameraRows; craftRows?: WcsCameraRows },
  /** Where the screen frames the craft; the laptop's by default. */
  framing: CraftFraming = laptopCraftFraming(camera),
  /** Half of how wide the craft looks from behind (`restExtentM` / 2), framed at the screen's size; the sphere's by default. */
  frameRadiusM: number = modelRadius,
  /** The way it flies, where it is eased over from another (craft-handover-ease-one); craftHeadingOf's by default. */
  headingAsked?: Vec3
): CraftScene | null {
  const o = steer ? steer.positionPc : camera.observerPc;
  const heading = headingAsked ?? craftHeadingOf(camera, steer);
  if (!heading) return null;
  const pin = steer ? { ...photoPinholeOf(camera), rows: steer.rows } : photoPinholeOf(camera);
  // The craft's place behind which the camera stands at once: framed from the craft's own axes (at rest they are the
  // camera's), then seen through the camera's, so in a turn the craft leads off the centre
  const framePin = steer?.craftRows ? { ...pin, rows: steer.craftRows } : pin;
  const placed = craftPlacementInView(
    framePin,
    { xPx: framing.xPx, yPx: framing.yPx },
    framing.diameterPx,
    frameRadiusM,
    heading,
    frameRadiusM !== modelRadius
  );
  const r = modelToIcrs(craft, placed.right, placed.up, placed.forward);
  const c = placed.centreFromCameraM;
  // x_world = R (x_model - modelCentre) + c
  const tx = c[0] - (r[0]! * modelCentre[0] + r[1]! * modelCentre[1] + r[2]! * modelCentre[2]);
  const ty = c[1] - (r[3]! * modelCentre[0] + r[4]! * modelCentre[1] + r[5]! * modelCentre[2]);
  const tz = c[2] - (r[6]! * modelCentre[0] + r[7]! * modelCentre[1] + r[8]! * modelCentre[2]);
  const modelMatrix = [r[0]!, r[3]!, r[6]!, 0, r[1]!, r[4]!, r[7]!, 0, r[2]!, r[5]!, r[8]!, 0, tx, ty, tz, 1];
  const distance = Math.hypot(c[0], c[1], c[2]);
  const near = Math.max(1e-3, (distance - modelRadius) * 0.5);
  const far = (distance + modelRadius) * 2;
  // At the Sun itself (the flight's first frame) the Sun is behind the camera, where the flight left from
  const fromSun = Math.hypot(o[0], o[1], o[2]);
  const toSun: Vec3 = fromSun > 0 ? [-o[0] / fromSun, -o[1] / fromSun, -o[2] / fromSun] : [-heading[0], -heading[1], -heading[2]];
  return { modelMatrix, clipMatrix: photoCameraClipMatrix(pin, near, far), near, far, toSun };
}
