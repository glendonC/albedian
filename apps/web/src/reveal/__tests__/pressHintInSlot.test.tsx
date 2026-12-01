// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObservationSolutionSchema, type CelestialFinding, type ObservationSession, type ObservationSolution, type SampleAsset } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { sessionPhotoRect } from '../../components/sourcePhotoRect.js';
import { buildSessionFromSampleAsset } from '../../services/apiClient.js';
import { hintBoxAt, hintChoice, hintPlace, markRingPx, overlapArea, type Box, type HintCandidate } from '../markPress.js';
import { phoneSlotCrop, phoneSlotRect } from '../phoneSlot.js';
import { REVEAL_ARRIVAL_MS, RevealPhoto } from '../RevealPhoto.js';

vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  return { ...original, RealSkyLayer: () => null };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// press-hint-in-slot-one (UIUX-first-use-wow-READY.md points 5 to 8, RULED by the lead 00:05 on 1 Dec, on WEB-UX's
// QUESTION): in a short phone window, with marks outside the slot no longer drawn, the first-use hint stood by the
// brightest drawn named star (Shaula on the sample night at 390 by 637) at its first place, past the slot's foot and
// over the photo's credit. It now stands by the brightest drawn named matched star with a place clear of every other
// mark, inside the slot and over no words; else point 3's best fit on the brightest, inside and over no words; else not
// at all. The boxes are measured live on the built sample night (fixtures/rpb16HintSlot.json).

const here = path.dirname(fileURLToPath(import.meta.url));
interface MeasuredMark {
  id: string;
  name: string | null;
  xPx: number;
  yPx: number;
  kind: string;
  deepSky: boolean;
  picked: boolean;
  nameOnLeft: boolean;
  maybeOffPx: number | null;
  nameBox: Box | null;
}
const SLOT = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/rpb16HintSlot.json'), 'utf8')) as {
  sizes: { window: [number, number]; hint: { widthPx: number; heightPx: number; box: Box; built: string }; words: { what: string; box: Box }[]; marks: MeasuredMark[] }[];
};
const NIGHT = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/rpb16NightMarks.json'), 'utf8')) as { asset: SampleAsset; solution: { findings: CelestialFinding[] } };
const findingOf = (id: string) => NIGHT.solution.findings.find((f) => f.id === id);
/** A mark's boxes as the reveal reckons them (drawnRingOf): its own ring by markRingPx, or its may-be-off ring if wider, and its name. */
function boxesOf(mark: MeasuredMark, phone: boolean): Box[] {
  const r = Math.max(markRingPx({ kind: mark.kind, picked: mark.picked, deepSky: mark.deepSky ? {} : null }, phone), mark.maybeOffPx ?? 0);
  return [{ x0: mark.xPx - r, y0: mark.yPx - r, x1: mark.xPx + r, y1: mark.yPx + r }, ...(mark.nameBox ? [mark.nameBox] : [])];
}

/** The measured night at a size, as the reveal reads it: its candidates brightest first, the words, the bounds. */
function measured(width: number, height: number) {
  const size = SLOT.sizes.find((s) => s.window[0] === width && s.window[1] === height)!;
  const phone = width < 768;
  // The bounds the reveal passes: the slot's part of the photo on a phone, the photo clipped to the window on the laptop
  const session = buildSessionFromSampleAsset(NIGHT.asset, ObservationSolutionSchema.parse(NIGHT.solution));
  const framed = phone ? ({ ...session, cropTransform: { ...session.cropTransform, ...phoneSlotCrop(NIGHT.asset.width, NIGHT.asset.height, width, height) } } as ObservationSession) : session;
  const photo = sessionPhotoRect(framed, width, height)!;
  const shown = phone
    ? phoneSlotRect(photo, width, height)
    : { leftPx: Math.max(0, photo.leftPx), topPx: Math.max(0, photo.topPx), widthPx: Math.min(width, photo.leftPx + photo.widthPx) - Math.max(0, photo.leftPx), heightPx: Math.min(height, photo.topPx + photo.heightPx) - Math.max(0, photo.topPx) };
  const bounds: Box = { x0: shown.leftPx, y0: shown.topPx, x1: shown.leftPx + shown.widthPx, y1: shown.topPx + shown.heightPx };
  const named = size.marks
    .filter((m) => m.name !== null && m.kind === 'catalog' && !m.deepSky)
    .sort((a, b) => (findingOf(a.id)?.catalogRef?.apparentMagnitude ?? 99) - (findingOf(b.id)?.catalogRef?.apparentMagnitude ?? 99));
  const candidates: HintCandidate[] = named.map((m) => ({
    id: m.id,
    anchor: m,
    nameOnLeft: m.nameOnLeft,
    own: boxesOf(m, phone),
    others: size.marks.filter((o) => o !== m).flatMap((o) => boxesOf(o, phone)),
  }));
  const hint = { widthPx: size.hint.widthPx, heightPx: size.hint.heightPx };
  const words = size.words.map((w) => w.box);
  return { size, bounds, named, candidates, hint, words };
}
const inside = (b: Box, bounds: Box) => b.x0 >= bounds.x0 && b.y0 >= bounds.y0 && b.x1 <= bounds.x1 && b.y1 <= bounds.y1;

describe('press-hint-in-slot-one on the sample night, its boxes measured as drawn', () => {
  it('390 by 637: the hint no longer stands past the slot\'s foot over the credit: no named star has a clear place, so none stands', () => {
    const { size, bounds, named, candidates, hint, words } = measured(390, 637);
    expect(named.map((m) => m.name)).toEqual(['Shaula', 'Kaus Australis']);
    const shaula = named[0]!;
    // Before: the rule on the brightest alone fell back to its first place, which the reveal drew (the box measured),
    // past the slot's foot and over the photo's credit
    const before = hintPlace(shaula, shaula.nameOnLeft, hint, candidates[0]!.others, candidates[0]!.own, bounds);
    expect(before).toBe('right');
    expect(size.hint.built).toBe('reveal-hint');
    const beforeBox = hintBoxAt(shaula, before, hint);
    expect(beforeBox.x0).toBeCloseTo(size.hint.box.x0, 0);
    expect(beforeBox.y0).toBeCloseTo(size.hint.box.y0, 0);
    expect(beforeBox.y1).toBeGreaterThan(bounds.y1);
    const credit = size.words.find((w) => w.what.startsWith('sample-credit'))!.box;
    expect(overlapArea(beforeBox, credit)).toBeGreaterThan(0);
    // Shaula has no place inside the slot; Kaus Australis has one, its name's side, and it meets HIP 88635's ring
    for (const place of ['right', 'left', 'under', 'over'] as const) expect(inside(hintBoxAt(shaula, place, hint), bounds), place).toBe(false);
    const kaus = candidates[1]!;
    const insideKaus = (['right', 'left', 'under', 'over'] as const).filter((place) => inside(hintBoxAt(kaus.anchor, place, hint), bounds));
    expect(insideKaus).toEqual(['right']);
    const ring = size.marks.find((m) => m.id === 'finding-hip-88635')!;
    expect(overlapArea(hintBoxAt(kaus.anchor, 'right', hint), boxesOf(ring, true)[0]!)).toBeGreaterThan(0);
    // After: no clear place on any named star, and no best fit on Shaula inside the slot: no hint
    expect(hintChoice(candidates, hint, words, bounds)).toBeNull();
  });

  it('390 by 637: with that one ring away, the hint goes to Kaus Australis, the next named star, on its name\'s side', () => {
    const { size, candidates, hint, words, bounds } = measured(390, 637);
    const ring = size.marks.find((m) => m.id === 'finding-hip-88635')!;
    const ringBox = boxesOf(ring, true)[0]!;
    const without = candidates.map((c) => ({ ...c, others: c.others.filter((o) => o !== ringBox && !(o.x0 === ringBox.x0 && o.y0 === ringBox.y0 && o.x1 === ringBox.x1 && o.y1 === ringBox.y1)) }));
    const choice = hintChoice(without, hint, words, bounds)!;
    expect(choice).toEqual({ id: 'finding-hip-90185', place: 'right' });
    expect(size.marks.find((m) => m.id === choice.id)!.name).toBe('Kaus Australis');
  });

  it('390 by 637 with mark-in-fade-one: Shaula left out in the faded foot, the best fit by Kaus Australis, over one ring and no words', () => {
    // The fixture was measured with Shaula drawn (17 px inside the slot's foot); mark-in-fade-one leaves it out, so Kaus
    // Australis is the brightest candidate, with no clear place, and point 7's best fit on it is its name's side
    const { size, candidates, hint, words, bounds } = measured(390, 637);
    const shaula = size.marks.find((m) => m.name === 'Shaula')!;
    expect(bounds.y1 - shaula.yPx).toBeLessThan(20);
    const shaulaBoxes = new Set(boxesOf(shaula, true).map((b) => JSON.stringify(b)));
    const left = candidates.filter((c) => c.id !== shaula.id).map((c) => ({ ...c, others: c.others.filter((o) => !shaulaBoxes.has(JSON.stringify(o))) }));
    expect(left.map((c) => c.id)).toEqual(['finding-hip-90185']);
    expect(hintChoice(left, hint, words, bounds)).toEqual({ id: 'finding-hip-90185', place: 'right' });
  });

  it('390 by 844 and 1440 by 900: nothing moves, the hint by Altair in the place the reveal drew', () => {
    const CLASS = { right: 'reveal-hint', left: 'reveal-hint is-left', under: 'reveal-hint is-under', over: 'reveal-hint is-over' } as const;
    for (const [w, h] of [
      [390, 844],
      [1440, 900],
    ] as const) {
      const { size, named, candidates, hint, words, bounds } = measured(w, h);
      const choice = hintChoice(candidates, hint, words, bounds)!;
      expect(named.find((m) => m.id === choice.id)!.name, `${w}`).toBe('Altair');
      expect(CLASS[choice.place], `${w}`).toBe(size.hint.built);
      const star = named.find((m) => m.id === choice.id)!;
      expect(hintBoxAt(star, choice.place, hint).x0, `${w}`).toBeCloseTo(size.hint.box.x0, 0);
      expect(hintBoxAt(star, choice.place, hint).y0, `${w}`).toBeCloseTo(size.hint.box.y0, 0);
    }
  });
});

describe('press-hint-in-slot-one: the rule by itself (markPress.ts hintChoice)', () => {
  const size = { widthPx: 100, heightPx: 20 };
  const bounds: Box = { x0: 0, y0: 0, x1: 400, y1: 400 };
  const at = (id: string, xPx: number, yPx: number, others: Box[] = []): HintCandidate => ({ id, anchor: { xPx, yPx }, nameOnLeft: false, own: [], others });
  it('takes the first clear place on the brightest mark that has one, in its own order', () => {
    expect(hintChoice([at('a', 100, 100)], size, [], bounds)).toEqual({ id: 'a', place: 'right' });
    // Its right meets a mark: the left
    expect(hintChoice([at('a', 200, 100, [{ x0: 250, y0: 110, x1: 260, y1: 120 }])], size, [], bounds)).toEqual({ id: 'a', place: 'left' });
  });
  it('counts words like marks: a place over words is not clear', () => {
    expect(hintChoice([at('a', 200, 100)], size, [{ x0: 250, y0: 110, x1: 260, y1: 120 }], bounds)).toEqual({ id: 'a', place: 'left' });
  });
  it('goes to the next mark when the brightest has no clear place, before any best fit', () => {
    // a: every place meets a mark; b: clear
    const crowd = [{ x0: 0, y0: 0, x1: 400, y1: 90 }, { x0: 0, y0: 110, x1: 400, y1: 400 }];
    expect(hintChoice([at('a', 200, 100, crowd), at('b', 100, 200)], size, [], bounds)).toEqual({ id: 'b', place: 'right' });
  });
  it('falls back to the best fit on the brightest, inside and over no words, the least covered, the earlier on a tie', () => {
    const small = { x0: 220, y0: 112, x1: 222, y1: 114 };
    const big = { x0: 110, y0: 112, x1: 180, y1: 130 };
    const under = { x0: 160, y0: 115, x1: 240, y1: 130 };
    const over = { x0: 160, y0: 70, x1: 240, y1: 85 };
    // Every place meets a mark; the right covers least
    expect(hintChoice([at('a', 200, 100, [small, big, under, over])], size, [], bounds)).toEqual({ id: 'a', place: 'right' });
    // Words over the right: the next least covered place that is over no words
    expect(hintChoice([at('a', 200, 100, [small, big, under, over])], size, [{ x0: 230, y0: 115, x1: 240, y1: 125 }], bounds)!.place).not.toBe('right');
  });
  it('tries its name\'s side first, then the other side', () => {
    expect(hintChoice([at('a', 200, 100)], size, [], bounds)).toEqual({ id: 'a', place: 'right' });
    expect(hintChoice([{ ...at('a', 200, 100), nameOnLeft: true }], size, [], bounds)).toEqual({ id: 'a', place: 'left' });
  });
  it('keeps the best fit off its own ring and name, and gives a tie to the earlier place', () => {
    // Each place meets one other mark of the same area (a tie): the earliest, its name's side
    const right = { x0: 300, y0: 115, x1: 310, y1: 125 };
    const left = { x0: 90, y0: 115, x1: 100, y1: 125 };
    const under = { x0: 195, y0: 125, x1: 205, y1: 132 };
    const under2 = { x0: 160, y0: 125, x1: 163, y1: 126 };
    const over = { x0: 195, y0: 70, x1: 205, y1: 80 };
    const tied = [right, left, { x0: 195, y0: 115, x1: 205, y1: 125 }, over];
    expect(hintChoice([at('a', 200, 100, tied)], size, [], bounds)).toEqual({ id: 'a', place: 'right' });
    // The right covers least but meets its own name: the next least that does not
    const own = { x0: 300, y0: 128, x1: 312, y1: 132 };
    const crowd = [{ x0: 300, y0: 115, x1: 302, y1: 116 }, left, under, under2, over];
    expect(hintChoice([{ ...at('a', 200, 100, crowd), own: [own] }], size, [], bounds)!.place).not.toBe('right');
    expect(hintChoice([at('a', 200, 100, crowd)], size, [], bounds)!.place).toBe('right');
  });
  it('shows no hint where no place is inside, over no words and off its own boxes', () => {
    // In a corner: every place leaves the bounds
    expect(hintChoice([at('a', 5, 395)], size, [], bounds)).toBeNull();
    expect(hintChoice([], size, [], bounds)).toBeNull();
  });
});

// The reveal itself at 390 by 637 (jsdom: the hint's size given as measured, 141 by 17)
const W = 390;
const H = 637;
const PHOTO = { width: 390, height: 700 };
const base = poseSession(sample('plate_calibrated'));
const template = base.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched')!;
const star = (id: string, title: string, xPx: number, yPx: number, magnitude: number): CelestialFinding => ({
  ...template,
  id,
  title,
  sourceDetection: { ...template.sourceDetection!, xPx, yPx },
  catalogRef: { ...template.catalogRef!, apparentMagnitude: magnitude },
});
/** The made night at 390 by 637, its photo's top at -75.5 (y on screen = y on the photo - 75.5); slot 118 to 431. */
function night(findings: CelestialFinding[]): ObservationSession {
  return {
    ...base,
    sourceAsset: { ...base.sourceAsset!, width: PHOTO.width, height: PHOTO.height, displayOrientation: { quarterTurnsClockwise: 0, mirrored: false } },
    cropTransform: { ...base.cropTransform, ...phoneSlotCrop(PHOTO.width, PHOTO.height, W, H) },
    observationSolution: { ...base.observationSolution!, findings } as ObservationSolution,
  } as ObservationSession;
}
// In the slot's foot corner, as Shaula: drawn (26 px inside the foot, past the fade's half line, mark-in-fade-one), and
// every place leaves the slot (on screen about 17, 405)
const CORNERED = star('star-corner', 'Shaula', 17, 480, 1.6);
// In the outer half of the slot's faded foot (on screen about 17, 414): not drawn at all (mark-in-fade-one)
const IN_FADE = star('star-in-fade', 'Shaula', 17, 489.5, 1.6);
// Mid-slot (on screen 150, 250)
const OPEN = star('star-open', 'Kaus Australis', 150, 325.5, 1.8);

let root: Root | null = null;
let container: HTMLDivElement | null = null;
const offsetW = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
const offsetH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
  document.body.innerHTML = '';
  if (offsetW) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', offsetW);
  if (offsetH) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetH);
  vi.useRealTimers();
});
function open(findings: CelestialFinding[], before?: () => void) {
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get(this: HTMLElement) { return this.getAttribute('data-testid') === 'reveal-hint' ? 141 : 0; } });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return this.getAttribute('data-testid') === 'reveal-hint' ? 17 : 0; } });
  before?.();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  const sent = { onSelectFinding: vi.fn(), onGoThere: vi.fn(), onHome: vi.fn(), onCloseCard: vi.fn() };
  act(() => root!.render(createElement(RevealPhoto, { session: night(findings), ...sent, phone: true, viewportWidthPx: W, viewportHeightPx: H })));
  act(() => vi.advanceTimersByTime(REVEAL_ARRIVAL_MS + 2000));
  return document.querySelector<HTMLElement>('[data-testid="reveal-hint"]');
}
const placeOf = (id: string) => {
  const mark = document.querySelector<HTMLElement>(`[data-testid="reveal-mark-${id}"]`)!;
  return [mark.style.left, mark.style.top];
};

describe('press-hint-in-slot-one: the reveal at 390 by 637', () => {
  it('stands the hint by the next named star where the brightest has no place in the slot', () => {
    const hint = open([CORNERED, OPEN])!;
    // The brightest is drawn: it is a candidate with no place, not a mark left out
    expect(document.querySelector('[data-testid="reveal-mark-star-corner"]')).not.toBeNull();
    expect(hint).not.toBeNull();
    expect(hint.style.visibility).toBe('');
    expect(hint.hasAttribute('aria-hidden')).toBe(false);
    expect([hint.style.left, hint.style.top]).toEqual(placeOf('star-open'));
    expect(hint.className).toBe('reveal-hint');
  });

  it('keeps the hint unseen, out of the reading order, where a named star is drawn but none has a place', () => {
    const hint = open([CORNERED])!;
    expect(document.querySelector('[data-testid="reveal-mark-star-corner"]')).not.toBeNull();
    expect(hint.style.visibility).toBe('hidden');
    expect(hint.getAttribute('aria-hidden')).toBe('true');
  });

  it('makes no hint where no named star is drawn: its one star left out in the slot\'s faded foot', () => {
    expect(open([IN_FADE])).toBeNull();
    expect(document.querySelector('[data-testid="reveal-mark-star-in-fade"]')).toBeNull();
  });

  it('keeps clear of the photo\'s credit as of any mark', () => {
    // The credit as the viewport draws it, across the open star's right place (150 + 14 = 164 to 305, 264 to 281)
    const hint = open([CORNERED, OPEN], () => {
      const credit = document.createElement('a');
      credit.setAttribute('data-testid', 'sample-credit');
      credit.textContent = 'TBOE PC Ohm / Wikimedia Commons / CC0';
      credit.getBoundingClientRect = () => ({ left: 200, top: 270, right: 300, bottom: 285, width: 100, height: 15, x: 200, y: 270, toJSON: () => ({}) }) as DOMRect;
      document.body.appendChild(credit);
    })!;
    // Its name's side and the place under it meet the credit; the other side leaves the slot: over it
    expect([hint.style.left, hint.style.top]).toEqual(placeOf('star-open'));
    expect(hint.className).toBe('reveal-hint is-over');
  });
});
