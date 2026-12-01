/**
 * mark-press-nearest-one (FIELD's break on main 927612bd3: on the phone a tap on Hadar, where the first-use hint points,
 * opened the predicted cluster NGC 5316 drawn above it; DECIDED-BY-LEAD 23:54 on 26 Nov, as Stellarium's selection does
 * it, the object nearest the pointer): one press rule for every mark of the reveal.
 */

/** A mark's press target: its 44 px button, centred on it (reveal.css .reveal-mark). */
export const MARK_TARGET_PX = 44;
/** How far the first-use hint stands from its ring's centre, across and down (reveal.css .reveal-hint, 14 px). */
export const HINT_GAP_PX = 14;

/**
 * Of the marks whose press target holds the press (inside the 44 px square, its edge included), the one whose centre is
 * nearest; at an equal distance a measured or matched mark before a predicted one, then the one drawn first; none when no
 * target holds it.
 */
export function markAtPress<T extends { xPx: number; yPx: number; kind: string }>(marks: readonly T[], press: { xPx: number; yPx: number }): T | null {
  const half = MARK_TARGET_PX / 2;
  return nearestHolding(marks, press, (mark, dx, dy) => Math.abs(dx) <= half && Math.abs(dy) <= half);
}

/** Of the marks for which `holds` takes the press, the one whose centre is nearest, by markAtPress's order on a tie. */
function nearestHolding<T extends { xPx: number; yPx: number; kind: string }>(
  marks: readonly T[],
  press: { xPx: number; yPx: number },
  holds: (mark: T, dx: number, dy: number) => boolean
): T | null {
  let best: T | null = null;
  let bestDistance = Infinity;
  for (const mark of marks) {
    const dx = press.xPx - mark.xPx;
    const dy = press.yPx - mark.yPx;
    if (!holds(mark, dx, dy)) continue;
    const distance = Math.hypot(dx, dy);
    if (distance < bestDistance || (distance === bestDistance && best !== null && isPredictedMark(best) && !isPredictedMark(mark))) {
      best = mark;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * The mark a pointer's press opens. names-ring-clear-one (N5 in UIUX-first-use-wow-READY.md, DECIDED-BY-LEAD 17:23 on 29
 * Nov): a press inside a mark's own ring (its centre to `ringPxOf`'s reach, the edge included) opens that mark, also where
 * a brighter neighbour's name is drawn across it, the nearest centre where two rings hold it (markAtPress's order on a
 * tie). Else (version two, AUDIT-C's D4) the first mark whose drawn name holds the press (its edge included), as a name
 * is its mark's own even where another mark's square is drawn over it; else the nearest mark whose target holds it
 * (markAtPress). `nameBoxOf` gives a mark's name as laid out, none where it has no name drawn.
 */
export function pressedMark<T extends { xPx: number; yPx: number; kind: string }>(
  marks: readonly T[],
  press: { xPx: number; yPx: number },
  nameBoxOf: (mark: T) => Box | null,
  ringPxOf: (mark: T) => number
): T | null {
  const ringed = nearestHolding(marks, press, (mark, dx, dy) => Math.hypot(dx, dy) <= ringPxOf(mark));
  if (ringed) return ringed;
  const named = marks.find((mark) => {
    const name = nameBoxOf(mark);
    return name !== null && name.x1 > name.x0 && press.xPx >= name.x0 && press.xPx <= name.x1 && press.yPx >= name.y0 && press.yPx <= name.y1;
  });
  return named ?? markAtPress(marks, press);
}

/**
 * How far a mark's own ring reaches from its centre as MarkGlyph draws it in RevealPhoto.tsx: a star's ring with its
 * ticks, 9 px at phone width and 12 on the laptop; a deep-sky symbol 6 (12 across); a predicted ring 7; a picked mark
 * its halo, 22. A may-be-off ring drawn around a predicted mark is not its own ring.
 */
export function markRingPx(mark: { kind: string; picked: boolean; deepSky: unknown }, phone: boolean): number {
  return mark.picked ? 22 : mark.kind === 'catalog' ? (phone ? 9 : 12) : mark.deepSky !== null ? 6 : 7;
}

/** Whether a reveal mark is a predicted one (its kind), the last at an equal distance. */
export function isPredictedMark(mark: { kind: string }): boolean {
  return mark.kind === 'predicted';
}

/** A box on the screen: its leading, top, trailing and foot edges in CSS px. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A ring drawn on the photo: its centre and how far its drawing reaches. */
export interface DrawnRing {
  xPx: number;
  yPx: number;
  rPx: number;
}

/** Where the first-use hint stands about its ring: on either side, under it or over it. */
export type HintPlace = 'right' | 'left' | 'under' | 'over';

/** The hint's box in a place, at its reach (14 px across and down; centred under or over the ring). */
export function hintBoxAt(anchor: { xPx: number; yPx: number }, place: HintPlace, size: { widthPx: number; heightPx: number }): Box {
  const { widthPx: w, heightPx: h } = size;
  const x0 = place === 'right' ? anchor.xPx + HINT_GAP_PX : place === 'left' ? anchor.xPx - HINT_GAP_PX - w : anchor.xPx - w / 2;
  const y0 = place === 'over' ? anchor.yPx - HINT_GAP_PX - h : anchor.yPx + HINT_GAP_PX;
  return { x0, y0, x1: x0 + w, y1: y0 + h };
}

/** How much of two boxes overlaps, in square CSS px; boxes that only touch overlap none. */
export function overlapArea(a: Box, b: Box): number {
  return Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
}

/**
 * hint-place-one (UIUX-first-use-wow-READY.md, its addition on WEB-UX's QUESTION, DECIDED-BY-LEAD 00:44 on 27 Nov, after
 * Floating UI's flip with its best fit): the hint tries, in order, its name's side, the other side, centred under the
 * ring, centred over it; the first whose box meets no other mark (its glyph's box and its name's box) and stays inside
 * the photo as shown (clipped to the window by the caller) wins. When none is clear, among the places inside it, the one
 * whose box covers the least of other marks, the earlier on a tie, never over the hinted star's own ring or name; its
 * name's side when no place qualifies (version two, AUDIT-C's D5: a best fit past the window's edge cut the hint's words).
 * Points 1 to 4 on one mark: the reveal now calls hintChoice below, which adds points 5 to 8 (press-hint-in-slot-one);
 * this one is kept for the measured tests that pin points 1 to 4.
 */
export function hintPlace(
  anchor: { xPx: number; yPx: number },
  nameOnLeft: boolean,
  size: { widthPx: number; heightPx: number },
  others: readonly Box[],
  own: readonly Box[],
  photo: Box
): HintPlace {
  const order: HintPlace[] = nameOnLeft ? ['left', 'right', 'under', 'over'] : ['right', 'left', 'under', 'over'];
  const boxes = order.map((place) => ({ place, box: hintBoxAt(anchor, place, size) }));
  const inside = (b: Box) => b.x0 >= photo.x0 && b.y0 >= photo.y0 && b.x1 <= photo.x1 && b.y1 <= photo.y1;
  const covers = (b: Box) => others.reduce((sum, o) => sum + overlapArea(b, o), 0);
  const clearPlace = boxes.find(({ box }) => inside(box) && covers(box) === 0);
  if (clearPlace) return clearPlace.place;
  const allowed = boxes.filter(({ box }) => inside(box) && own.every((o) => overlapArea(box, o) === 0));
  if (allowed.length === 0) return order[0]!;
  return allowed.reduce((best, next) => (covers(next.box) < covers(best.box) ? next : best)).place;
}

/** One mark the first-use hint may stand by: its id, its centre, its name's side, its own boxes and every other mark's. */
export interface HintCandidate {
  id: string;
  anchor: { xPx: number; yPx: number };
  nameOnLeft: boolean;
  /** The mark's own glyph and name: the hint never stands over them. */
  own: readonly Box[];
  /** Every other drawn mark's glyph and name. */
  others: readonly Box[];
}

/** The hint's star and its place about it. */
export interface HintChoice {
  id: string;
  place: HintPlace;
}

/**
 * press-hint-in-slot-one (UIUX-first-use-wow-READY.md points 5 to 8, RULED by the lead 00:05 on 1 Dec, on WEB-UX's
 * QUESTION): the hint's candidates are the drawn named matched marks, brightest first (5). A place is clear when its box
 * meets no other mark, stays inside `bounds` (the phone's slot; on the laptop the photo as shown) and meets no words on
 * the screen: the photo's credit, the status lines (6). The first clear place, on the brightest mark that has one, wins.
 * When no mark has one, point 3's best fit on the brightest mark, among its places inside `bounds`, over no words and
 * not over its own ring or name: the one covering least of other marks, the earlier on a tie (7). With none, no hint:
 * text over text is never the answer on a first visit.
 */
export function hintChoice(candidates: readonly HintCandidate[], size: { widthPx: number; heightPx: number }, words: readonly Box[], bounds: Box): HintChoice | null {
  const inside = (b: Box) => b.x0 >= bounds.x0 && b.y0 >= bounds.y0 && b.x1 <= bounds.x1 && b.y1 <= bounds.y1;
  const covers = (b: Box, boxes: readonly Box[]) => boxes.reduce((sum, o) => sum + overlapArea(b, o), 0);
  const placesOf = (c: HintCandidate) =>
    (c.nameOnLeft ? (['left', 'right', 'under', 'over'] as const) : (['right', 'left', 'under', 'over'] as const)).map((place) => ({ place, box: hintBoxAt(c.anchor, place, size) }));
  for (const c of candidates) {
    const clear = placesOf(c).find(({ box }) => inside(box) && covers(box, c.others) === 0 && covers(box, words) === 0);
    if (clear) return { id: c.id, place: clear.place };
  }
  const first = candidates[0];
  if (!first) return null;
  const allowed = placesOf(first).filter(({ box }) => inside(box) && covers(box, words) === 0 && covers(box, first.own) === 0);
  if (allowed.length === 0) return null;
  const best = allowed.reduce((a, b) => (covers(b.box, first.others) < covers(a.box, first.others) ? b : a));
  return { id: first.id, place: best.place };
}
