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
import { DEEP_SKY_CATALOG_URL, forgetDeepSkyTable } from '../deepSky.js';
import { phoneMarkRect, phoneSlotCrop, phoneSlotIn, phoneSlotRect } from '../phoneSlot.js';
import { REVEAL_ARRIVAL_MS, RevealPhoto } from '../RevealPhoto.js';

vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  return { ...original, RealSkyLayer: () => null };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// phone-marks-in-slot-one (the lead's ruling at 15:23 on 30 Nov, from MOBILE-reveal-marks-off-slot-QUESTION.md: at
// phone width the photo covers the slot and the slot's foot rises with a shorter window, so the photo's top and bottom
// are hidden, and a mark placed there stood on the black where no picture is). A mark whose place lies outside the part
// of the photo the slot shows is not drawn and not reachable by pointer or keyboard, and comes back when its place is
// shown. The photo is a made portrait 390 by 700, taller than the slot at every height, so it covers the slot at scale 1,
// centred on it.

const W = 390;
const PHOTO = { width: 390, height: 700 };
/** Three upright phone windows: the design's 844 (slot 118 to 638), 740 (118 to 534), the Safari view's 637 (118 to 431). */
const HEIGHTS = [844, 740, 637] as const;

const base = poseSession(sample('plate_calibrated'));
const template = base.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched')!;
const star = (id: string, title: string, yPx: number, magnitude: number): CelestialFinding => ({
  ...template,
  id,
  title,
  sourceDetection: { ...template.sourceDetection!, xPx: 195, yPx },
  catalogRef: { ...template.catalogRef!, apparentMagnitude: magnitude },
});
// Each star's height on the photo, and so on screen at each window height (the photo's top at 28, -24 and -75.5)
const STARS = [
  star('star-mid', 'Rigel', 300, 0.2), // 328, 276, 224.5: shown at every height
  star('star-high', 'Bellatrix', 165, 1.6), // 193, 141, 89.5: above the slot at 637 (at 740 23 px inside, past the fade's half)
  star('star-low', 'Saiph', 585, 2.1), // 613, 561, 509.5: below the slot at 740 and 637 (at 844 25 px inside)
  star('star-top', 'Mintaka', 50, 2.2), // 78: above the slot at 844; off the window at the others
  star('star-foot', 'Alnitak', 680, 1.7), // 708, 656, 604.5: under the slot's foot, over the foot block, at every height
];
const SHOWN: Record<(typeof HEIGHTS)[number], string[]> = {
  844: ['star-high', 'star-low', 'star-mid'],
  740: ['star-high', 'star-mid'],
  637: ['star-mid'],
};

/** The made night in a window `h` tall, its crop the phone slot's as the viewport sets it. */
function night(h: number, selectedFindingId: string | null = null): ObservationSession {
  return {
    ...base,
    selectedFindingId,
    sourceAsset: { ...base.sourceAsset!, width: PHOTO.width, height: PHOTO.height, displayOrientation: { quarterTurnsClockwise: 0, mirrored: false } },
    cropTransform: { ...base.cropTransform, ...phoneSlotCrop(PHOTO.width, PHOTO.height, W, h) },
    observationSolution: { ...base.observationSolution!, findings: STARS } as ObservationSolution,
  } as ObservationSession;
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const sent = { onSelectFinding: vi.fn(), onGoThere: vi.fn(), onHome: vi.fn(), onCloseCard: vi.fn() };
function show(h: number, selectedFindingId: string | null = null, extra: Record<string, unknown> = {}) {
  act(() => root!.render(createElement(RevealPhoto, { session: night(h, selectedFindingId), ...sent, phone: true, viewportWidthPx: W, viewportHeightPx: h, ...extra })));
  act(() => vi.advanceTimersByTime(REVEAL_ARRIVAL_MS + 2000));
}
function open(h: number, selectedFindingId: string | null = null, extra: Record<string, unknown> = {}) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  show(h, selectedFindingId, extra);
}
const marks = () => [...document.querySelectorAll<HTMLButtonElement>('button[data-testid^="reveal-mark-"]')];
const ids = () => marks().map((b) => b.getAttribute('data-testid')!.replace(/^reveal-mark-/, '')).sort();
const placeOf = (b: HTMLElement) => ({ x: Number.parseFloat(b.style.left), y: Number.parseFloat(b.style.top) });

describe('phone-marks-in-slot-one: a mark is drawn only where the slot shows its place', () => {
  for (const h of HEIGHTS) {
    it(`draws only the marks whose places lie in the slot at ${W} by ${h}, every one inside it`, () => {
      open(h);
      expect(ids()).toEqual(SHOWN[h]);
      const slot = phoneSlotRect(sessionPhotoRect(night(h), W, h)!, W, h);
      for (const b of marks()) {
        const { x, y } = placeOf(b);
        expect(x).toBeGreaterThanOrEqual(slot.leftPx);
        expect(x).toBeLessThanOrEqual(slot.leftPx + slot.widthPx);
        expect(y, b.getAttribute('data-testid')!).toBeGreaterThanOrEqual(slot.topPx);
        expect(y, b.getAttribute('data-testid')!).toBeLessThanOrEqual(slot.topPx + slot.heightPx);
      }
      // No name of a mark left out stands either
      for (const title of ['Mintaka', 'Alnitak']) expect(document.body.textContent).not.toContain(title);
    });
  }

  it('brings a mark back when the window grows to show its place, and takes it out again as it shrinks', () => {
    open(637);
    expect(ids()).toEqual(SHOWN[637]);
    show(844);
    expect(ids()).toEqual(SHOWN[844]);
    show(740);
    expect(ids()).toEqual(SHOWN[740]);
  });

  it('keeps a mark out of the slot out of the keyboard\'s reach: one Tab stop, and the arrows walk the shown marks only', () => {
    open(740);
    const stops = marks().filter((b) => b.tabIndex === 0);
    expect(stops.map((b) => b.getAttribute('data-testid'))).toEqual(['reveal-mark-star-mid']);
    act(() => stops[0]!.focus());
    const walked: string[] = [];
    for (let i = 0; i < 3; i++) {
      act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })));
      walked.push(document.activeElement!.getAttribute('data-testid')!);
    }
    expect(walked).toEqual(['reveal-mark-star-high', 'reveal-mark-star-mid', 'reveal-mark-star-high']);
  });

  it('keeps the card of a picked star whose place the slot hides, and draws no mark for it', () => {
    open(637, 'star-high');
    expect(document.querySelector('[data-testid="star-card"]')?.textContent).toContain('Bellatrix');
    expect(ids()).not.toContain('star-high');
    // Its place shown again, its mark comes back with the card
    show(844, 'star-high');
    expect(ids()).toContain('star-high');
  });

  it('keeps the picked star\'s mark There, after Go there, where it follows the star in the flight\'s view, not the photo', () => {
    open(637, 'star-high', { flight: { name: 'Bellatrix', toStarLy: 250, fromEarthLy: 0 } });
    expect(ids()).toEqual(['star-high']);
  });

  it('leaves the laptop as it was: the whole photo shows, so every mark on it is drawn', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const laptop = { ...night(844), cropTransform: base.cropTransform } as ObservationSession;
    act(() => root!.render(createElement(RevealPhoto, { session: laptop, ...sent, phone: false, viewportWidthPx: 1440, viewportHeightPx: 900 })));
    act(() => vi.advanceTimersByTime(REVEAL_ARRIVAL_MS + 2000));
    expect(ids()).toEqual(STARS.map((s) => s.id).sort());
  });

  it('draws over Real sky only the marks the slot shows', () => {
    open(637, null, { realSky: true });
    expect(ids()).toEqual(SHOWN[637]);
  });

  it('keeps every mark of the sample night inside the slot in a short window, its deep-sky marks too', async () => {
    // The public sample night rp-b-16 (3060 by 4080) as the reveal reads it: 390 by 520 at the phone's width, the slot's
    // own height at 844; at 637 the slot is 313 tall, so a band of the photo above it and below it is hidden
    const here = path.dirname(fileURLToPath(import.meta.url));
    const NIGHT = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/rpb16NightMarks.json'), 'utf8')) as { asset: SampleAsset; solution: unknown };
    const TABLE_FILE = fs.readFileSync(path.join(here, '../../../public/catalog/deepsky/openngc.json'), 'utf8');
    const sampleIn = (h: number, quarterTurns = 0): ObservationSession => {
      const session = buildSessionFromSampleAsset(NIGHT.asset, ObservationSolutionSchema.parse(NIGHT.solution));
      const turned = quarterTurns % 2 === 1;
      const [shownW, shownH] = turned ? [NIGHT.asset.height, NIGHT.asset.width] : [NIGHT.asset.width, NIGHT.asset.height];
      return {
        ...session,
        ...(quarterTurns ? { sourceAsset: { ...session.sourceAsset!, displayOrientation: { quarterTurnsClockwise: quarterTurns, mirrored: false } } } : {}),
        cropTransform: { ...session.cropTransform, ...phoneSlotCrop(shownW, shownH, W, h) },
      } as ObservationSession;
    };
    const drawnAt = async (h: number, quarterTurns = 0) => {
      forgetDeepSkyTable();
      vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === DEEP_SKY_CATALOG_URL ? new Response(TABLE_FILE) : new Response('', { status: 404 }))));
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      act(() => root!.render(createElement(RevealPhoto, { session: sampleIn(h, quarterTurns), ...sent, phone: true, viewportWidthPx: W, viewportHeightPx: h })));
      for (let i = 0; i < 5; i++) await act(async () => void (await Promise.resolve()));
      act(() => vi.advanceTimersByTime(REVEAL_ARRIVAL_MS + 2000));
      const slot = phoneSlotRect(sessionPhotoRect(sampleIn(h, quarterTurns), W, h)!, W, h);
      const drawn = marks().map((b) => ({ id: b.getAttribute('data-testid')!.replace(/^reveal-mark-/, ''), ...placeOf(b) }));
      act(() => root!.unmount());
      root = null;
      vi.useRealTimers();
      return { slot, drawn };
    };
    const tall = await drawnAt(844);
    const short = await drawnAt(637);
    // The same night turned a quarter, a landscape photo: it covers the slot's height and runs past both sides of the
    // window, where a deep-sky mark placed through the solve would stand off the screen and still take a key
    const wide = await drawnAt(844, 1);
    expect(wide.drawn.length).toBeGreaterThan(0);
    for (const { slot, drawn } of [tall, short, wide]) {
      for (const mark of drawn) {
        expect(mark.x, mark.id).toBeGreaterThanOrEqual(slot.leftPx);
        expect(mark.x, mark.id).toBeLessThanOrEqual(slot.leftPx + slot.widthPx);
        expect(mark.y, mark.id).toBeGreaterThanOrEqual(slot.topPx);
        expect(mark.y, mark.id).toBeLessThanOrEqual(slot.topPx + slot.heightPx);
      }
    }
    // The short window leaves out the marks of the hidden bands, deep-sky ones among them, and keeps the rest
    expect(short.drawn.length).toBeLessThan(tall.drawn.length);
    expect(short.drawn.length).toBeGreaterThan(0);
    expect(short.drawn.some((m) => m.id.startsWith('finding-openngc-'))).toBe(true);
    const shortIds = new Set(short.drawn.map((m) => m.id));
    expect(tall.drawn.filter((m) => !shortIds.has(m.id)).some((m) => m.id.startsWith('finding-openngc-'))).toBe(true);
  });
});

// mark-in-fade-one (UIUX-reveal-READY.md, its foot, RULED by the lead 00:12 on 1 Dec, on AUDIT-C's point: one mark per
// short window stood in the slot's 40 px fade where the photo shows 3 to 5 percent): a mark in the slot's faded top or
// foot is drawn only where the photo shows at least half, its centre at least 20 px inside the slot's edge; past that it
// is left out like a mark off the slot, and comes back when shown. A clip has no fade; the laptop is unchanged.
describe('mark-in-fade-one: a mark in the slot\'s faded edge only where the photo shows at least half', () => {
  it('leaves out a mark 8 px inside the slot\'s top or foot and keeps one 30 px inside, at 740 tall', () => {
    // At 740 the photo's top is at -24 and the slot is 118 to 534
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const fade = [star('fade-top', 'Alnilam', 150, 1.0), star('kept-top', 'Mintaka', 172, 1.1), star('fade-foot', 'Saiph', 550, 1.2), star('kept-foot', 'Rigel', 528, 1.3)];
    const session = { ...night(740), observationSolution: { ...base.observationSolution!, findings: fade } as ObservationSolution } as ObservationSession;
    act(() => root!.render(createElement(RevealPhoto, { session, ...sent, phone: true, viewportWidthPx: W, viewportHeightPx: 740 })));
    act(() => vi.advanceTimersByTime(REVEAL_ARRIVAL_MS + 2000));
    expect(ids()).toEqual(['kept-foot', 'kept-top']);
    const slot = phoneSlotIn(740, W);
    for (const b of marks()) {
      expect(placeOf(b).y).toBeGreaterThanOrEqual(slot.topPx + 20);
      expect(placeOf(b).y).toBeLessThanOrEqual(slot.topPx + slot.heightPx - 20);
    }
    // In a taller window the slot's foot moves down, so the mark 8 px inside the foot at 740 is shown and comes back
    act(() => root!.render(createElement(RevealPhoto, { session: { ...session, cropTransform: night(844).cropTransform } as ObservationSession, ...sent, phone: true, viewportWidthPx: W, viewportHeightPx: 844 })));
    act(() => vi.advanceTimersByTime(2000));
    expect(ids()).toContain('fade-foot');
  });

  it('on the sample night leaves out the mark AUDIT-C saw in the fade at 637 and at 740, and every drawn mark stands 20 px inside', async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const NIGHT = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/rpb16NightMarks.json'), 'utf8')) as { asset: SampleAsset; solution: unknown };
    const TABLE_FILE = fs.readFileSync(path.join(here, '../../../public/catalog/deepsky/openngc.json'), 'utf8');
    const drawnAt = async (h: number) => {
      const s0 = buildSessionFromSampleAsset(NIGHT.asset, ObservationSolutionSchema.parse(NIGHT.solution));
      const session = { ...s0, cropTransform: { ...s0.cropTransform, ...phoneSlotCrop(NIGHT.asset.width, NIGHT.asset.height, W, h) } } as ObservationSession;
      forgetDeepSkyTable();
      vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === DEEP_SKY_CATALOG_URL ? new Response(TABLE_FILE) : new Response('', { status: 404 }))));
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      act(() => root!.render(createElement(RevealPhoto, { session, ...sent, phone: true, viewportWidthPx: W, viewportHeightPx: h })));
      for (let i = 0; i < 5; i++) await act(async () => void (await Promise.resolve()));
      act(() => vi.advanceTimersByTime(REVEAL_ARRIVAL_MS + 2000));
      const drawn = marks().map((b) => ({ id: b.getAttribute('data-testid')!.replace(/^reveal-mark-/, ''), ...placeOf(b) }));
      act(() => root!.unmount());
      root = null;
      vi.useRealTimers();
      return drawn;
    };
    // AUDIT-C's two: y 119 at 637 (1 px inside the slot's top), y 532 at 740 (2 px inside its foot)
    const audited = { 637: 'finding-gaia-dr3-4506929502678142336', 740: 'finding-hip-82396' } as const;
    for (const h of [844, 740, 637] as const) {
      const drawn = await drawnAt(h);
      const slot = phoneSlotIn(h, W);
      for (const m of drawn) {
        expect(m.y, `${h} ${m.id}`).toBeGreaterThanOrEqual(slot.topPx + 20);
        expect(m.y, `${h} ${m.id}`).toBeLessThanOrEqual(slot.topPx + slot.heightPx - 20);
      }
      if (h !== 844) expect(drawn.map((m) => m.id)).not.toContain(audited[h]);
    }
  });

  it('keeps a clip\'s mark near the slot\'s edge, since a clip is drawn with no fade', () => {
    // A clip 390 by 700 fits inside the slot at 637 (313 tall, from 118), so its top edge is the slot's
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const clip = poseSession(sample('plate_calibrated'), 'video');
    const near = star('clip-near', 'Rigel', 20, 1.0); // about 9 px inside the slot's top
    const session = {
      ...clip,
      sourceAsset: { ...clip.sourceAsset!, width: PHOTO.width, height: PHOTO.height, displayOrientation: { quarterTurnsClockwise: 0, mirrored: false } },
      cropTransform: { ...clip.cropTransform, ...phoneSlotCrop(PHOTO.width, PHOTO.height, W, 637, 'video') },
      observationSolution: { ...clip.observationSolution!, findings: [{ ...near, sourceDetection: { ...near.sourceDetection!, frameTimeSec: clip.observationSolution!.findings.find((f) => f.sourceDetection)?.sourceDetection?.frameTimeSec ?? 0 } }] },
    } as ObservationSession;
    act(() => root!.render(createElement(RevealPhoto, { session, ...sent, phone: true, viewportWidthPx: W, viewportHeightPx: 637 })));
    act(() => vi.advanceTimersByTime(REVEAL_ARRIVAL_MS + 2000));
    const slot = phoneSlotIn(637, W);
    const drawn = marks().map((b) => ({ id: b.getAttribute('data-testid')!.replace(/^reveal-mark-/, ''), ...placeOf(b) }));
    expect(drawn.map((m) => m.id)).toEqual(['clip-near']);
    expect(drawn[0]!.y).toBeGreaterThanOrEqual(slot.topPx);
    expect(drawn[0]!.y).toBeLessThan(slot.topPx + 20);
  });

  it('draws the line at half the fade on a photo, upright or on its side, and none on a clip (phoneMarkRect)', () => {
    const photo = { leftPx: 0, topPx: -75.5, widthPx: 390, heightPx: 700 };
    expect(phoneMarkRect(photo, 390, 637)).toEqual({ leftPx: 0, topPx: 138, widthPx: 390, heightPx: 273 });
    expect(phoneMarkRect(photo, 390, 637, 'image')).toEqual(phoneMarkRect(photo, 390, 637));
    // A clip is drawn with no fade: its slot's part whole
    expect(phoneMarkRect(photo, 390, 637, 'video')).toEqual(phoneSlotRect(photo, 390, 637));
    // On its side the slot is the whole window and its fade lies at the window's top and foot
    const sideways = { leftPx: 160, topPx: 0, widthPx: 480, heightPx: 390 };
    expect(phoneMarkRect(sideways, 844, 390)).toEqual({ leftPx: 160, topPx: 20, widthPx: 480, heightPx: 350 });
    // A photo whose own edge lies inside the line keeps its own edge (the slot's part, then the line)
    expect(phoneMarkRect({ leftPx: 0, topPx: 200, widthPx: 390, heightPx: 100 }, 390, 637)).toEqual({ leftPx: 0, topPx: 200, widthPx: 390, heightPx: 100 });
  });
});

