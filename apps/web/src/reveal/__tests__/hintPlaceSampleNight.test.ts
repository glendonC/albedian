import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { hintBoxAt, hintPlace, overlapArea, type Box, type HintPlace } from '../markPress.js';

// hint-place-one again (UIUX-first-use-wow-READY.md, RULED at the lead's line stamped 05:26 on 29 Nov: on the laptop the
// hint keeps clear of the star names at the photo's top edge, Altair, Tarazed and Alshain on rp-b-16 at 1440 by 900, by
// the hint-place rule, points 1 to 4, the glyph and name boxes measured as drawn). Measured live in Chrome on main
// 50b47b3e5 (fixtures/rpb16HintMarks.json): each mark's drawn ring with its ticks, each laid-out name, the hint's own size
// and the place the reveal built. The rule run on those boxes chooses the place the reveal drew, at both sizes.

const here = path.dirname(fileURLToPath(import.meta.url));
interface MeasuredMark {
  name: string | null;
  id: string;
  nameOnLeft: boolean;
  xPx: number;
  yPx: number;
  glyph: Box | null;
  nameBox: Box | null;
}
const SAMPLE = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/rpb16HintMarks.json'), 'utf8')) as {
  sizes: { window: [number, number]; photo: Box; hint: { widthPx: number; heightPx: number; xPx: number; yPx: number; built: string }; marks: MeasuredMark[] }[];
};
/** The hint's class in each place, as the reveal draws it (RevealPhoto.tsx HINT_CLASS). */
const CLASS: Readonly<Record<HintPlace, string>> = { right: 'reveal-hint', left: 'reveal-hint is-left', under: 'reveal-hint is-under', over: 'reveal-hint is-over' };
const boxesOf = (mark: MeasuredMark): Box[] => [mark.glyph, mark.nameBox].filter((box): box is Box => box !== null);

function measured(width: number) {
  const size = SAMPLE.sizes.find((s) => s.window[0] === width)!;
  const star = size.marks.find((m) => m.xPx === size.hint.xPx && m.yPx === size.hint.yPx)!;
  const others = size.marks.filter((m) => m !== star);
  // The photo as shown, clipped to the window, as the reveal passes it
  const photo = { x0: Math.max(0, size.photo.x0), y0: Math.max(0, size.photo.y0), x1: Math.min(size.window[0], size.photo.x1), y1: Math.min(size.window[1], size.photo.y1) };
  const hint = { widthPx: size.hint.widthPx, heightPx: size.hint.heightPx };
  const place = hintPlace(star, star.nameOnLeft, hint, others.flatMap(boxesOf), boxesOf(star), photo);
  const cover = (p: HintPlace) => others.flatMap(boxesOf).reduce((sum, o) => sum + overlapArea(hintBoxAt(star, p, hint), o), 0);
  const inside = (p: HintPlace) => {
    const b = hintBoxAt(star, p, hint);
    return b.x0 >= photo.x0 && b.y0 >= photo.y0 && b.x1 <= photo.x1 && b.y1 <= photo.y1;
  };
  const mark = (name: string) => others.find((m) => m.name === name || m.id === `finding-star-${name.toLowerCase()}`)!;
  return { size, star, place, cover, inside, hint, mark };
}

describe('hint-place-one on the sample night, rp-b-16, its boxes measured as drawn', () => {
  it('1440 by 900: stands left of Altair, the first place clear of every ring and name, where the reveal drew it', () => {
    const { size, star, place, cover, inside, hint, mark } = measured(1440);
    expect(star.name).toBe('Altair');
    expect(star.nameOnLeft).toBe(false);
    // Its name's side and the place under it each meet Tarazed's ring
    const tarazedRing = mark('Tarazed').glyph!;
    expect(overlapArea(hintBoxAt(star, 'right', hint), tarazedRing)).toBeGreaterThan(0);
    expect(overlapArea(hintBoxAt(star, 'under', hint), tarazedRing)).toBeGreaterThan(0);
    // The other side is clear and inside the photo, so it wins before the place over the ring is tried
    expect(cover('left')).toBe(0);
    expect(inside('left')).toBe(true);
    expect(place).toBe('left');
    expect(CLASS[place]).toBe(size.hint.built);
    // Clear of the names at the photo's top edge and of their rings: Tarazed's name and ring, Alshain's ring
    const left = hintBoxAt(star, 'left', hint);
    for (const box of [...boxesOf(mark('Tarazed')), ...boxesOf(mark('Alshain'))]) expect(overlapArea(left, box)).toBe(0);
    expect(left.y0).toBeGreaterThan(0);
  });

  it('390 by 844: with no place clear inside the photo, stands under Altair, which covers least, where the reveal drew it', () => {
    const { size, star, place, cover, inside } = measured(390);
    expect(star.name).toBe('Altair');
    // Its name's side runs past the window, and the place over it above the photo's slot
    expect(inside('right')).toBe(false);
    expect(inside('over')).toBe(false);
    expect(inside('left') && inside('under')).toBe(true);
    expect(cover('left')).toBeGreaterThan(0);
    expect(cover('under')).toBeGreaterThan(0);
    expect(cover('under')).toBeLessThan(cover('left'));
    expect(place).toBe('under');
    expect(CLASS[place]).toBe(size.hint.built);
  });
});
