/**
 * suit-readout-place-one (the owner's yes to the suit screen's direction A, 1 Dec 03:04; LOOK's board-A-again and its
 * stage A2 rules; SPATIAL's sizing, the lead's rulings on its three open calls): where the flight's readout stands when
 * the craft carries it, on the laptop. Pure: given the craft's drawn box, the star's place, the block's measured size and
 * what else stands on the window, the block's place beside the craft, or none, where it goes back to today's corner.
 *
 * The rules, as A2 draws them:
 * - beside the craft's box, SUIT_READOUT_GAP_PX off it, on the side away from the star (the chase frames the star ahead
 *   in the open side, so the suit's back side is dark sky and the block's tag stands on it, clear of the star's glow);
 *   the side is chosen once, at the hand-over, and kept for the flight (the lead's ruling), so a star near the suit's
 *   middle in cruise never flips it;
 * - its top a little below the box's top (SUIT_READOUT_TOP_SHARE of its height), held SUIT_READOUT_FLOOR_GAP_PX above the
 *   bottom controls and SUIT_READOUT_CEILING_GAP_PX below what stands over it (the disclosure column, the views row);
 * - SUIT_READOUT_EDGE_PX inside the window's sides;
 * - where the whole block does not fit between the ceiling and the floor, none: it stands whole in the corner (the lead's
 *   03:13 ruling, on UIUX's point: the craft's long line is the layer's own limit or source, so it is never dropped);
 * - never over the craft's box itself, nor over a keep-out (the keys card, the craft picker's open list);
 * - its tag never where the star's glare stands (the lead's 03:53 ruling, version two of the held form): never
 *   within the glare's own radius, where the arrival's wide glare falls to 1/e (arrival.ts arrivalGlareRadiusPx).
 * suitPlaceHolds asks the same of a place already standing, every frame (version two's guard).
 * And the hairline: from the backpack's edge (SUIT_READOUT_BACKPACK of the box's width in from its edge away from the
 * star, two fifths down) to SUIT_READOUT_HAIRLINE_GAP_PX off the head line's near end.
 */

/** A box on the window, CSS pixels. */
export interface PlaceBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The side of the craft the block stands on. */
export type SuitSide = 'left' | 'right';

/** What the place is found from, all as laid out now. */
export interface SuitReadoutAsk {
  /** The craft's drawn box. */
  craftBox: PlaceBox;
  /** Where the star is drawn, or null where it is not. */
  starPx: readonly [number, number] | null;
  /** The side kept for this flight, or null to choose it now (at the hand-over). */
  side: SuitSide | null;
  /** The block's width and height, whole. */
  widthPx: number;
  heightPx: number;
  /**
   * The head line (the tag, then the craft's name): where its text starts and ends across from the block's left (the tag
   * pill's start, the name's end), and its middle down from the block's top. The hairline ends 14 px clear of its
   * nearest text (UIUX-suit-readout-READY.md item 7).
   */
  headStartPx: number;
  headEndPx: number;
  headMiddlePx: number;
  /** The tag pill's box, from the block's top left. */
  tagBox: PlaceBox;
  windowWidthPx: number;
  windowHeightPx: number;
  /** The top of the bottom controls (the pills and the ask bar), or the window's foot where none is drawn. */
  controlsTopPx: number;
  /** What stands over the block where it comes near it across: the disclosure column, the views row. */
  above: readonly PlaceBox[];
  /** What the block may never cover: the keys card. */
  keepOut: readonly PlaceBox[];
  /** Where the star's glare stands: its centre and radius on the window, or null with no star drawn. */
  glare: { xPx: number; yPx: number; radiusPx: number } | null;
}

/** Where the block stands, which side it took, and its hairline's two ends. */
export interface SuitReadoutPlace {
  leftPx: number;
  topPx: number;
  side: SuitSide;
  hairline: { from: [number, number]; to: [number, number] };
}

/** The block's gap from the craft's box (A2). */
export const SUIT_READOUT_GAP_PX = 40;
/** The block's least gap from the window's sides (A2). */
export const SUIT_READOUT_EDGE_PX = 24;
/** The block's foot this far above the bottom controls (A2: 28 px at every window size). */
export const SUIT_READOUT_FLOOR_GAP_PX = 28;
/** The block's head this far below what stands over it, and below the window's top where nothing does (A2). */
export const SUIT_READOUT_CEILING_GAP_PX = 28;
/** How near across a box over the block must come to hold it down (A2: the disclosure column within 24 px). */
export const SUIT_READOUT_ABOVE_REACH_PX = 24;
/** The block's top this share of the box's height below the box's top (A2). */
export const SUIT_READOUT_TOP_SHARE = 0.06;
/** The backpack's edge: this share of the box's width in from its side away from the star, and this share down (A2). */
export const SUIT_READOUT_BACKPACK: Readonly<{ across: number; down: number }> = { across: 0.17, down: 0.4 };
/** The hairline's end this far off the head line's near end (A2). */
export const SUIT_READOUT_HAIRLINE_GAP_PX = 14;
/**
 * A place is taken only where the tag stands this share of the glare's radius clear of it, while the guard holds it to
 * the radius itself: the star's slow drift at the hover then never brings a place just taken to the guard's edge, so the
 * block does not arrive and leave again within moments (version two's no-hop intent; engineering, not a ruled figure).
 */
export const SUIT_READOUT_GLARE_PLACE_SHARE = 1.1;
/**
 * The same for the guard's other rules: a place is taken only SUIT_READOUT_PLACE_MARGIN_PX inside the line above the
 * controls and that far clear of the craft's box and the keep-outs, while the guard holds the rules themselves. A block
 * placed exactly on the line (its foot 28 px over the controls) left again 0.2 s after it came when it grew a pixel
 * (SPATIAL's take of 04:13 at 1440 by 900).
 */
export const SUIT_READOUT_PLACE_MARGIN_PX = 8;

function overlaps(a: PlaceBox, b: PlaceBox): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** The side away from the star: its left where the star stands right of the box's middle; with no star, the roomier side. */
export function suitSideOf(craftBox: PlaceBox, starPx: readonly [number, number] | null, windowWidthPx: number): SuitSide {
  if (starPx && Number.isFinite(starPx[0])) return starPx[0] >= (craftBox.left + craftBox.right) / 2 ? 'left' : 'right';
  return craftBox.left >= windowWidthPx - craftBox.right ? 'left' : 'right';
}

/** The block's place on one side, or null where it does not fit there. */
function placeOn(ask: SuitReadoutAsk, side: SuitSide): SuitReadoutPlace | null {
  const box = ask.craftBox;
  const w = ask.widthPx;
  const wanted = side === 'left' ? box.left - SUIT_READOUT_GAP_PX - w : box.right + SUIT_READOUT_GAP_PX;
  const left = Math.max(SUIT_READOUT_EDGE_PX, Math.min(ask.windowWidthPx - SUIT_READOUT_EDGE_PX - w, wanted));
  // held in by the window's side onto the craft: not this side
  if (side === 'left' ? left + w > box.left : left < box.right) return null;
  const right = left + w;
  const over = ask.above.filter((b) => b.left < right + SUIT_READOUT_ABOVE_REACH_PX && left - SUIT_READOUT_ABOVE_REACH_PX < b.right);
  const ceiling = Math.max(0, ...over.map((b) => b.bottom)) + SUIT_READOUT_CEILING_GAP_PX;
  // placed SUIT_READOUT_PLACE_MARGIN_PX inside the guard's own line, so a pixel's growth never trips it at once
  const floor = Math.min(ask.controlsTopPx, ask.windowHeightPx) - SUIT_READOUT_FLOOR_GAP_PX - SUIT_READOUT_PLACE_MARGIN_PX;
  const wantedTop = box.top + (box.bottom - box.top) * SUIT_READOUT_TOP_SHARE;
  const h = ask.heightPx;
  let top = Math.max(ceiling, wantedTop);
  if (top + h > floor) top = Math.max(ceiling, floor - h);
  if (top + h > floor) return null;
  if (!clearAt(left, top, ask, SUIT_READOUT_GLARE_PLACE_SHARE, SUIT_READOUT_PLACE_MARGIN_PX)) return null;
  const end: [number, number] = [side === 'left' ? left + ask.headEndPx + SUIT_READOUT_HAIRLINE_GAP_PX : left + ask.headStartPx - SUIT_READOUT_HAIRLINE_GAP_PX, top + ask.headMiddlePx];
  return { leftPx: left, topPx: top, side, hairline: { from: backpackOf(box, side), to: end } };
}

/** The tag clear of the star's glare: the glare's centre farther from the tag's box than `share` times the glare's radius. */
function tagClearOfGlare(left: number, top: number, ask: SuitReadoutAsk, share: number): boolean {
  const g = ask.glare;
  if (!g || !(g.radiusPx > 0)) return true;
  const t = ask.tagBox;
  const dx = Math.max(left + t.left - g.xPx, 0, g.xPx - (left + t.right));
  const dy = Math.max(top + t.top - g.yPx, 0, g.yPx - (top + t.bottom));
  return Math.hypot(dx, dy) >= g.radiusPx * share;
}

/** The block at (left, top) over neither the craft's box nor a keep-out, and its tag clear of the star's glare (`glareShare` of its radius). */
function clearAt(left: number, top: number, ask: SuitReadoutAsk, glareShare: number, marginPx: number): boolean {
  const at: PlaceBox = { left: left - marginPx, top: top - marginPx, right: left + ask.widthPx + marginPx, bottom: top + ask.heightPx + marginPx };
  return !overlaps(at, ask.craftBox) && !ask.keepOut.some((k) => overlaps(at, k)) && tagClearOfGlare(left, top, ask, glareShare);
}

/**
 * Version two's guard (the lead's 03:53 ruling), asked every frame of a block standing by the craft, with what stands on
 * the window now: its foot SUIT_READOUT_FLOOR_GAP_PX clear of the bottom controls, the block over neither the craft's box
 * nor a keep-out, its tag clear of the star's glare. The frame any of these breaks, the block leaves (suitReadout.ts).
 */
export function suitPlaceHolds(at: { leftPx: number; topPx: number }, ask: SuitReadoutAsk): boolean {
  const floor = Math.min(ask.controlsTopPx, ask.windowHeightPx) - SUIT_READOUT_FLOOR_GAP_PX;
  return at.topPx + ask.heightPx <= floor + 1e-6 && clearAt(at.leftPx, at.topPx, ask, 1, 0);
}

/**
 * The hairline's backpack end: SUIT_READOUT_BACKPACK of the box's width in from its side the block stands on, two fifths
 * down. It follows the box every frame, held form or not (MOTION: a line has no words to hop).
 */
export function backpackOf(box: PlaceBox, side: SuitSide): [number, number] {
  const across = (box.right - box.left) * SUIT_READOUT_BACKPACK.across;
  return [side === 'left' ? box.left + across : box.right - across, box.top + (box.bottom - box.top) * SUIT_READOUT_BACKPACK.down];
}

/**
 * The block's place beside the craft, or null for today's corner. A side kept for the flight is held to (none where it
 * does not fit); a side chosen now is the one away from the star, or the other where that one does not fit.
 */
export function suitReadoutPlaceOf(ask: SuitReadoutAsk): SuitReadoutPlace | null {
  const { craftBox: b } = ask;
  const sized = [ask.widthPx, ask.heightPx, ask.windowWidthPx, ask.windowHeightPx, b.left, b.top, b.right, b.bottom].every(Number.isFinite);
  if (!sized || !(ask.widthPx > 0) || !(ask.heightPx > 0) || !(b.right > b.left) || !(b.bottom > b.top)) return null;
  if (ask.side) return placeOn(ask, ask.side);
  const first = suitSideOf(b, ask.starPx, ask.windowWidthPx);
  return placeOn(ask, first) ?? placeOn(ask, first === 'left' ? 'right' : 'left');
}
