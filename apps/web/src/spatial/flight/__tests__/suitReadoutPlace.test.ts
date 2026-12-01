import { describe, expect, it } from 'vitest';

import {
  SUIT_READOUT_CEILING_GAP_PX,
  SUIT_READOUT_EDGE_PX,
  SUIT_READOUT_FLOOR_GAP_PX,
  backpackOf,
  suitPlaceHolds,
  suitReadoutPlaceOf,
  suitSideOf,
  type PlaceBox,
  type SuitReadoutAsk,
} from '../suitReadoutPlace.js';
import { arrivalGlareRadiusPx } from '../arrival.js';

// suit-readout-place-one: LOOK's A2 rules (board-A-again), at the film's size, the laptop's 1440 by 900 and small laptop
// windows. The block is UIUX's 368 px wide and about 385 px high with a suit (UIUX-suit-readout-READY.md item 5); its
// head line's text runs from the tag pill at its left to the craft's name ending 262 px across.
const box = (left: number, top: number, right: number, bottom: number): PlaceBox => ({ left, top, right, bottom });
const askAt = (w: number, h: number, over: Partial<SuitReadoutAsk> = {}): SuitReadoutAsk => ({
  craftBox: box(w * 0.32, h * 0.35, w * 0.47, h * 0.65),
  starPx: [w * 0.55, h * 0.33],
  side: null,
  widthPx: 368,
  heightPx: 385,
  headStartPx: 0,
  headEndPx: 262,
  headMiddlePx: 12,
  tagBox: { left: 0, top: 2, right: 92, bottom: 22 },
  glare: null,
  windowWidthPx: w,
  windowHeightPx: h,
  controlsTopPx: h - 80,
  // the disclosure column, top left, and the views row, top right
  above: [box(36, 70, 36 + 380, 70 + 230), box(w - 32 - 300, 26, w - 32, 60)],
  keepOut: [],
  ...over,
});
const footOf = (p: { topPx: number }, a: SuitReadoutAsk) => p.topPx + a.heightPx;

describe('the suit readout place (suit-readout-place-one, LOOK\'s A2)', () => {
  for (const [w, h] of [[1920, 1080], [1440, 900]] as const) {
    it(`${w} by ${h}: beside the craft on the side away from the star, 40 px off its box, a little below its top`, () => {
      const a = askAt(w, h);
      const p = suitReadoutPlaceOf(a)!;
      expect(p).not.toBeNull();
      // the star stands right of the suit's middle: the block on its left, its right edge 40 px off the box
      expect(p.side).toBe('left');
      expect(a.craftBox.left - (p.leftPx + a.widthPx)).toBeCloseTo(40, 6);
      expect(p.topPx).toBeCloseTo(a.craftBox.top + (a.craftBox.bottom - a.craftBox.top) * 0.06, 6);
      expect(footOf(p, a)).toBeLessThanOrEqual(a.controlsTopPx - SUIT_READOUT_FLOOR_GAP_PX);
      // the hairline: from the backpack's edge (17 percent in from the box's side the block stands on, two fifths down)
      // to 14 px past the head line's text, the craft's name's end, at its middle (UIUX item 7)
      expect(p.hairline.from[0]).toBeCloseTo(a.craftBox.left + (a.craftBox.right - a.craftBox.left) * 0.17, 6);
      expect(p.hairline.from[1]).toBeCloseTo(a.craftBox.top + (a.craftBox.bottom - a.craftBox.top) * 0.4, 6);
      expect(p.hairline.to).toEqual([p.leftPx + 262 + 14, p.topPx + 12]);
    });

    it(`${w} by ${h}: with the star left of the suit's middle, on its right, the hairline 14 px short of the tag pill`, () => {
      const a = askAt(w, h, { starPx: [w * 0.2, h * 0.4], headStartPx: 2 });
      const p = suitReadoutPlaceOf(a)!;
      expect(p.side).toBe('right');
      expect(p.leftPx - a.craftBox.right).toBeCloseTo(40, 6);
      expect(p.hairline.from[0]).toBeCloseTo(a.craftBox.right - (a.craftBox.right - a.craftBox.left) * 0.17, 6);
      expect(p.hairline.to).toEqual([p.leftPx + 2 - 14, p.topPx + 12]);
    });

    it(`${w} by ${h}: a craft low in the window: the block's foot held 28 px above the bottom controls, and 8 px inside that line`, () => {
      const a = askAt(w, h, { craftBox: box(w * 0.4, h * 0.6, w * 0.55, h * 0.82) });
      const p = suitReadoutPlaceOf(a)!;
      expect(footOf(p, a)).toBeCloseTo(a.controlsTopPx - SUIT_READOUT_FLOOR_GAP_PX - 8, 6);
    });
  }

  it('LOOK\'s 1440 by 900 frame: the controls at 768, the guard\'s line at 740, the foot placed 8 px inside it at 732', () => {
    const a = askAt(1440, 900, { controlsTopPx: 768, craftBox: box(470, 560, 690, 800) });
    const p = suitReadoutPlaceOf(a)!;
    expect(Math.round(footOf(p, a))).toBe(732);
  });

  it('under what stands over it: 28 px below the disclosure column where the block comes within 24 px of it across', () => {
    const a = askAt(1440, 900, { craftBox: box(700, 120, 900, 400), starPx: [1100, 200] });
    const p = suitReadoutPlaceOf(a)!;
    expect(p.side).toBe('left');
    // the block (292 to 660) comes within 24 px of the column (36 to 416) across: its top held 28 px under the column
    expect(p.topPx).toBeCloseTo(300 + SUIT_READOUT_CEILING_GAP_PX, 6);
    // and with no column near it across, the box's own top holds it
    const free = suitReadoutPlaceOf({ ...a, above: [] })!;
    expect(free.topPx).toBeCloseTo(120 + 280 * 0.06, 6);
  });

  it('a small laptop window: the whole block or none, never a shortened one (the lead\'s 03:13 ruling)', () => {
    // 1280 by 720: on the side away from the star, under the column, 612 less 328 leaves 284 for the 385: the other side
    const a = askAt(1280, 720, { craftBox: box(560, 260, 760, 520), starPx: [900, 240] });
    const p = suitReadoutPlaceOf(a)!;
    expect(p.side).toBe('right');
    expect(footOf(p, a)).toBeLessThanOrEqual(a.controlsTopPx - SUIT_READOUT_FLOOR_GAP_PX);
    // a taller block than the 516 px between the views row and the floor (less the 8 px margin) fits on neither: the corner, whole
    expect(suitReadoutPlaceOf({ ...a, heightPx: 517 })).toBeNull();
    expect(suitReadoutPlaceOf({ ...a, heightPx: 516 })!.side).toBe('right');
    // 1024 by 400: no room on either side
    const tight = askAt(1024, 400, { craftBox: box(430, 150, 600, 300), starPx: [700, 140] });
    expect(suitReadoutPlaceOf(tight)).toBeNull();
  });

  it('never over the craft: the side away from the star where it fits, the other where it does not, none where neither', () => {
    // the craft near the window's left edge with the star on its right: no room on its left, so on its right
    const a = askAt(1440, 900, { craftBox: box(60, 300, 300, 560), starPx: [500, 280] });
    const p = suitReadoutPlaceOf(a)!;
    expect(p.side).toBe('right');
    expect(p.leftPx).toBeGreaterThanOrEqual(a.craftBox.right);
    // a craft as wide as the window leaves room on neither side
    expect(suitReadoutPlaceOf(askAt(1440, 900, { craftBox: box(200, 300, 1240, 560) }))).toBeNull();
  });

  it('a craft low under the floor near the window side: the block beside it, never held in over its column', () => {
    // the floor lifts the block above the craft, so it would not cover the box; held in by the window's left side it
    // would still stand over the craft's column, not beside it: on its right instead
    const a = askAt(1440, 900, { craftBox: box(60, 800, 300, 880), starPx: [500, 780] });
    const p = suitReadoutPlaceOf(a)!;
    expect(p.side).toBe('right');
    expect(p.leftPx).toBeGreaterThanOrEqual(300);
  });

  it('within 24 px of the window\'s sides', () => {
    // a craft near the window's right side with the star on its left: on its right, held in by the window's side (under
    // 40 px off the box), still clear of it
    const a = askAt(1440, 900, { craftBox: box(1000, 300, 1040, 560), starPx: [800, 280] });
    const p = suitReadoutPlaceOf(a)!;
    expect(p.side).toBe('right');
    expect(p.leftPx + a.widthPx).toBeLessThanOrEqual(1440 - SUIT_READOUT_EDGE_PX + 1e-9);
    expect(p.leftPx).toBeGreaterThanOrEqual(a.craftBox.right);
  });

  it('the side kept for the flight is held to, even where the star now stands on that side, and none where it no longer fits', () => {
    const a = askAt(1440, 900, { side: 'left', starPx: [100, 300] });
    expect(suitReadoutPlaceOf(a)!.side).toBe('left');
    expect(suitReadoutPlaceOf({ ...a, craftBox: box(80, 300, 300, 560) })).toBeNull();
  });

  it('never over the keys card: the other side where it covers one, none where it covers both', () => {
    const a = askAt(1440, 900);
    const left = suitReadoutPlaceOf(a)!;
    expect(left.side).toBe('left');
    // a card over the left side's place sends it right
    const onLeft = box(left.leftPx + 10, left.topPx + 10, left.leftPx + 200, left.topPx + 200);
    expect(suitReadoutPlaceOf({ ...a, keepOut: [onLeft] })!.side).toBe('right');
    // the keys card as drawn, 420 wide in the window's middle, over both
    expect(suitReadoutPlaceOf({ ...a, craftBox: box(620, 300, 820, 560), keepOut: [box(510, 150, 930, 750)] })).toBeNull();
    // and a side kept for the flight is not swapped for it
    expect(suitReadoutPlaceOf({ ...a, side: 'left', keepOut: [onLeft] })).toBeNull();
  });

  it('none for a box not measured or a block not laid out', () => {
    const a = askAt(1440, 900);
    expect(suitReadoutPlaceOf({ ...a, craftBox: box(500, 300, 500, 560) })).toBeNull();
    expect(suitReadoutPlaceOf({ ...a, craftBox: box(500, 300, 700, 300) })).toBeNull();
    expect(suitReadoutPlaceOf({ ...a, craftBox: box(Number.NaN, 300, 700, 560) })).toBeNull();
    expect(suitReadoutPlaceOf({ ...a, widthPx: 0 })).toBeNull();
    expect(suitReadoutPlaceOf({ ...a, heightPx: 0 })).toBeNull();
    expect(suitReadoutPlaceOf({ ...a, windowWidthPx: Number.NaN })).toBeNull();
  });

  it('the side away from the star, and with no star the roomier side', () => {
    const b = box(400, 300, 600, 500);
    expect(suitSideOf(b, [700, 200], 1440)).toBe('left');
    expect(suitSideOf(b, [500, 200], 1440)).toBe('left');
    expect(suitSideOf(b, [499, 200], 1440)).toBe('right');
    expect(suitSideOf(b, null, 1440)).toBe('right');
    expect(suitSideOf(box(900, 300, 1100, 500), null, 1440)).toBe('left');
  });

  it('the backpack end on either side', () => {
    const b = box(400, 300, 600, 500);
    expect(backpackOf(b, 'left')).toEqual([434, 380]);
    expect(backpackOf(b, 'right')).toEqual([566, 380]);
  });

  it('version two: the tag never where the star\'s glare stands; the other side where it would, none where both would', () => {
    const a = askAt(1440, 900);
    const left = suitReadoutPlaceOf(a)!;
    expect(left.side).toBe('left');
    // a glare reaching the left side's tag (its pill 0 to 92 across, 2 to 22 down from the block's top left)
    const tagMid: [number, number] = [left.leftPx + 46, left.topPx + 12];
    const onTag = { xPx: tagMid[0] + 150, yPx: tagMid[1], radiusPx: 160 };
    const other = suitReadoutPlaceOf({ ...a, glare: onTag })!;
    expect(other.side).toBe('right');
    // a place is taken only with the tag a tenth of the glare's radius clear of it; the guard holds it to the radius
    const clear = { xPx: left.leftPx + 92 + 100, yPx: tagMid[1], radiusPx: 100 / 1.1 - 0.01 };
    expect(suitReadoutPlaceOf({ ...a, glare: clear })!.side).toBe('left');
    const inside = { ...clear, radiusPx: 100 / 1.1 + 0.01 };
    expect(suitReadoutPlaceOf({ ...a, glare: inside })!.side).toBe('right');
    // a block standing there already holds until the glare reaches the tag itself
    expect(suitPlaceHolds({ leftPx: left.leftPx, topPx: left.topPx }, { ...a, glare: inside })).toBe(true);
    expect(suitPlaceHolds({ leftPx: left.leftPx, topPx: left.topPx }, { ...a, glare: { ...clear, radiusPx: 99.99 } })).toBe(true);
    expect(suitPlaceHolds({ leftPx: left.leftPx, topPx: left.topPx }, { ...a, glare: { ...clear, radiusPx: 100.01 } })).toBe(false);
    // a glare over the whole window: the corner
    expect(suitReadoutPlaceOf({ ...a, glare: { xPx: 720, yPx: 450, radiusPx: 2000 } })).toBeNull();
    // no glare, or one of no size: no rule
    expect(suitReadoutPlaceOf({ ...a, glare: { xPx: 720, yPx: 450, radiusPx: 0 } })!.side).toBe('left');
  });

  it('version two\'s guard on a place standing: each rule with what stands on the window now', () => {
    const a = askAt(1440, 900);
    const p = suitReadoutPlaceOf(a)!;
    const at = { leftPx: p.leftPx, topPx: p.topPx };
    expect(suitPlaceHolds(at, a)).toBe(true);
    // the block grown at the hover so its foot comes within 28 px of the controls
    const floor = a.controlsTopPx - 28;
    expect(suitPlaceHolds(at, { ...a, heightPx: floor - p.topPx })).toBe(true);
    expect(suitPlaceHolds(at, { ...a, heightPx: floor - p.topPx + 1 })).toBe(false);
    // the controls risen into its foot's 28 px
    expect(suitPlaceHolds(at, { ...a, controlsTopPx: p.topPx + a.heightPx + 27 })).toBe(false);
    // the craft's box grown over it
    expect(suitPlaceHolds(at, { ...a, craftBox: { ...a.craftBox, left: p.leftPx + a.widthPx - 1 } })).toBe(false);
    // the keys card opened over it
    expect(suitPlaceHolds(at, { ...a, keepOut: [{ left: p.leftPx + 10, top: p.topPx + 10, right: p.leftPx + 40, bottom: p.topPx + 40 }] })).toBe(false);
    // the star's glare reaching its tag
    expect(suitPlaceHolds(at, { ...a, glare: { xPx: p.leftPx + 46, yPx: p.topPx + 12, radiusPx: 5 } })).toBe(false);
  });

  it('the glare\'s own radius from the arrival\'s figures: where its wide glare falls to 1/e, half the bloom\'s radius', () => {
    expect(arrivalGlareRadiusPx(1440)).toBe(360);
    expect(arrivalGlareRadiusPx(0)).toBe(0);
    expect(arrivalGlareRadiusPx(Number.NaN)).toBe(0);
  });

  it('placed 8 px clear of the craft\'s box where the window\'s side holds it in, never nearer', () => {
    // on its right the window's side would hold the block 3 px off the box: that side is refused, the left taken
    const a = askAt(1440, 900, { craftBox: box(1000, 300, 1045, 560), starPx: [800, 280] });
    expect(suitReadoutPlaceOf(a)!.side).toBe('left');
    // 8 px off: taken
    expect(suitReadoutPlaceOf({ ...a, craftBox: box(1000, 300, 1040, 560) })!.side).toBe('right');
    // and the guard holds a block standing 3 px off
    expect(suitPlaceHolds({ leftPx: 1048, topPx: 340 }, { ...a, craftBox: box(1000, 300, 1045, 560) })).toBe(true);
  });
});
