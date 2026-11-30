// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObservationSolutionSchema, type CelestialFinding, type ObservationSession, type ObservationSolution, type SampleAsset } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { phoneSlotCrop } from '../phoneSlot.js';
import { buildSessionFromSampleAsset } from '../../services/apiClient.js';
import { DEEP_SKY_CATALOG_URL, forgetDeepSkyTable } from '../deepSky.js';
import { KeyboardHelp } from '../KeyboardHelp.js';
import { markKeyTarget, markTabStop, revealMarksName } from '../markKeys.js';
import { REVEAL_ARRIVAL_MS, RevealPhoto } from '../RevealPhoto.js';

vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  return { ...original, RealSkyLayer: () => null };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// marks-one-tab-stop-one (UIUX-marks-keys-READY.md part one, RULED by the lead 12:09 on 30 Nov, from WEB-UX's walk: a
// keyboard person pressed Tab about sixty times, once per mark, before Type a question). The reveal's marks are one Tab
// stop, Google Maps' pattern for its markers and WAI-ARIA's toolbar: a role="toolbar" named by the legend's own words,
// one mark at tabindex 0 and the rest at -1; the arrow keys move between them in the order the marks arrive (brightest
// catalog magnitude first, a deep-sky mark among the stars by its own), wrapping, Home and End to the ends; Tab enters on
// the picked mark, else the mark last focused, else the first. The photo is the public sample night rp-b-16 as the
// reveal reads it (fixtures/rpb16NightMarks.json).

const here = path.dirname(fileURLToPath(import.meta.url));
const NIGHT = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/rpb16NightMarks.json'), 'utf8')) as { asset: SampleAsset; solution: unknown };
const TABLE_FILE = fs.readFileSync(path.join(here, '../../../public/catalog/deepsky/openngc.json'), 'utf8');
const night = (): ObservationSession => buildSessionFromSampleAsset(NIGHT.asset, ObservationSolutionSchema.parse(NIGHT.solution));
const LAPTOP = { w: 1440, h: 900, phone: false } as const;
const PHONE = { w: 390, h: 844, phone: true } as const;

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

/** The reveal of the night at a size, its arrival over and the deep-sky table read. */
async function reveal(size: typeof LAPTOP | typeof PHONE, session: ObservationSession = night()) {
  forgetDeepSkyTable();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === DEEP_SKY_CATALOG_URL ? new Response(TABLE_FILE) : new Response('', { status: 404 }))));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const sent = { onSelectFinding: vi.fn(), onGoThere: vi.fn(), onHome: vi.fn(), onCloseCard: vi.fn() };
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  const render = (s: ObservationSession) =>
    act(() => root!.render(createElement(RevealPhoto, { session: s, ...sent, phone: size.phone, viewportWidthPx: size.w, viewportHeightPx: size.h })));
  render(session);
  // The table's read and the arrival
  for (let i = 0; i < 5; i++) await act(async () => void (await Promise.resolve()));
  act(() => vi.advanceTimersByTime(REVEAL_ARRIVAL_MS + 2000));
  return { render, sent };
}

const layer = () => document.querySelector<HTMLElement>('[data-testid="reveal-marks"]')!;
const markButtons = () => [...layer().querySelectorAll<HTMLButtonElement>('button[data-testid^="reveal-mark-"]')];
const idOf = (el: Element | null) => el?.getAttribute('data-testid')?.replace(/^reveal-mark-/, '') ?? null;
/** The marks a key reaches: not under the phone's card. */
const reachable = () => markButtons().filter((b) => !b.hasAttribute('inert'));
const inTabOrder = () => markButtons().filter((b) => b.tabIndex >= 0 && !b.hasAttribute('inert'));
const magnitudeOf = (id: string | null) =>
  (NIGHT.solution as { findings: Array<{ id: string; catalogRef?: { apparentMagnitude?: number } }> }).findings.find((f) => f.id === id)?.catalogRef?.apparentMagnitude ??
  Number.POSITIVE_INFINITY;
function press(key: string, init: KeyboardEventInit = {}) {
  const target = document.activeElement ?? document.body;
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  act(() => void target.dispatchEvent(event));
  return event;
}
/** Focus moved from outside, as Tab from the control before the group lands on its one stop. */
function tabIn() {
  const stop = inTabOrder();
  expect(stop).toHaveLength(1);
  act(() => stop[0]!.focus());
  return stop[0]!;
}
function focusOutside() {
  const outside = document.createElement('button');
  document.body.appendChild(outside);
  act(() => outside.focus());
  return outside;
}

describe('marks-one-tab-stop-one: the reveal\'s marks are one Tab stop', () => {
  for (const size of [LAPTOP, PHONE]) {
    it(`is one toolbar named In this photo, with one mark in the Tab order, the brightest arrival, at ${size.w} by ${size.h}`, async () => {
      await reveal(size);
      expect(markButtons().length).toBeGreaterThan(20);
      expect(layer().getAttribute('role')).toBe('toolbar');
      expect(layer().getAttribute('aria-label')).toBe('In this photo');
      const stop = inTabOrder();
      expect(stop).toHaveLength(1);
      const brightest = Math.min(...reachable().map((b) => magnitudeOf(idOf(b))));
      expect(magnitudeOf(idOf(stop[0]!))).toBe(brightest);
      // Every other mark is reached by the arrows alone
      for (const b of markButtons()) if (b !== stop[0]) expect(b.tabIndex).toBe(-1);
    });
  }

  it('moves by Right and Down to the next mark in arrival order and by Left and Up back, each once round, wrapping', async () => {
    await reveal(LAPTOP);
    const first = tabIn();
    const n = reachable().length;
    const seen: string[] = [idOf(first)!];
    for (let i = 1; i < n; i++) {
      const event = press(i % 2 ? 'ArrowRight' : 'ArrowDown');
      // The key is the group's: no other handler (the hidden 3D view's look keys among them) takes it
      expect(event.defaultPrevented).toBe(true);
      seen.push(idOf(document.activeElement)!);
    }
    // Every reachable mark once, brightest first, deep-sky marks among the stars by their own magnitude
    expect(new Set(seen).size).toBe(n);
    expect(new Set(seen)).toEqual(new Set(reachable().map((b) => idOf(b)!)));
    const order = [...seen];
    for (let i = 1; i < order.length; i++) expect(magnitudeOf(order[i]!)).toBeGreaterThanOrEqual(magnitudeOf(order[i - 1]!));
    expect(order.some((id) => id.startsWith('finding-openngc-'))).toBe(true);
    // Past the last, back to the first; before the first, the last
    press('ArrowRight');
    expect(idOf(document.activeElement)).toBe(order[0]);
    press('ArrowLeft');
    expect(idOf(document.activeElement)).toBe(order[n - 1]);
    press('ArrowUp');
    expect(idOf(document.activeElement)).toBe(order[n - 2]);
    press('Home');
    expect(idOf(document.activeElement)).toBe(order[0]);
    press('End');
    expect(idOf(document.activeElement)).toBe(order[n - 1]);
    // The focused mark is the one stop while focus is in the group, so Tab leaves from it
    expect(inTabOrder().map((b) => idOf(b))).toEqual([order[n - 1]]);
  });

  it('leaves Tab, Enter, Space and keys with a modifier to the browser and the button', async () => {
    await reveal(LAPTOP);
    const first = tabIn();
    for (const key of ['Tab', 'Enter', ' ', 'g', 'Escape']) expect(press(key).defaultPrevented, key).toBe(false);
    for (const init of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) {
      expect(press('ArrowRight', init).defaultPrevented, JSON.stringify(init)).toBe(false);
      expect(document.activeElement).toBe(first);
    }
  });

  it('enters on the mark last focused once focus has left, and on the picked mark over it', async () => {
    const shown = await reveal(LAPTOP);
    tabIn();
    press('ArrowRight');
    press('ArrowRight');
    const third = document.activeElement;
    focusOutside();
    expect(inTabOrder()).toEqual([third]);
    // A star picked (its card open): Tab enters on it
    const picked = reachable().find((b) => b !== third && !idOf(b)!.startsWith('finding-openngc-'))!;
    shown.render({ ...night(), selectedFindingId: idOf(picked) });
    expect(inTabOrder().map((b) => idOf(b))).toEqual([idOf(picked)]);
  });

  it('reaches no mark under the phone\'s open card, and keeps such a mark out of the Tab order', async () => {
    // phoneStarCardInert's four stars round the card's top (469 at 390 by 844): two above it, two under it
    const base = poseSession(sample('plate_calibrated'));
    const template = base.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched')!;
    const star = (id: string, title: string, xPx: number, yPx: number, magnitude: number): CelestialFinding => ({
      ...template,
      id,
      title,
      sourceDetection: { ...template.sourceDetection!, xPx, yPx },
      catalogRef: { ...template.catalogRef!, apparentMagnitude: magnitude },
    });
    const boundary = (selectedFindingId: string | null): ObservationSession =>
      ({
        ...base,
        selectedFindingId,
        sourceAsset: { ...base.sourceAsset!, width: 390, height: 520, displayOrientation: { quarterTurnsClockwise: 0, mirrored: false } },
        cropTransform: { ...base.cropTransform, ...phoneSlotCrop(390, 520, PHONE.w, PHONE.h) },
        observationSolution: {
          ...base.observationSolution!,
          // The two under the card are the brightest, so the order would reach them first
          findings: [star('star-above', 'Rigel', 120, 199.5, 2.0), star('star-edge', 'Bellatrix', 220, 350.5, 1.6), star('star-just-under', 'Saiph', 140, 351.5, 0.5), star('star-deep', 'Mintaka', 250, 439.5, 0.8)],
        } as ObservationSolution,
      }) as ObservationSession;
    const shown = await reveal(PHONE, boundary(null));
    expect(inTabOrder().map((b) => idOf(b))).toEqual(['star-just-under']);
    shown.render(boundary('star-above'));
    act(() => vi.advanceTimersByTime(2000));
    const covered = markButtons().filter((b) => b.hasAttribute('inert'));
    expect(covered.map((b) => idOf(b)).sort()).toEqual(['star-deep', 'star-just-under']);
    for (const b of covered) expect(b.tabIndex).toBe(-1);
    // Tab enters on the picked star, and the arrows walk the two above the card only, brightest first
    expect(inTabOrder().map((b) => idOf(b))).toEqual(['star-above']);
    act(() => inTabOrder()[0]!.focus());
    const walked = [0, 1, 2, 3].map(() => (press('ArrowRight'), idOf(document.activeElement)));
    expect(walked).toEqual(['star-edge', 'star-above', 'star-edge', 'star-above']);
    press('Home');
    expect(idOf(document.activeElement)).toBe('star-edge');
  });
});

describe('marks-one-tab-stop-one: the keyboard help names the group', () => {
  it('adds the group\'s own name with the four arrows after Go there, on a screen with marks, and not in the flight', async () => {
    await reveal(LAPTOP);
    const help = document.createElement('div');
    document.body.appendChild(help);
    const helpRoot = createRoot(help);
    const rows = () => [...help.querySelectorAll('.keys-help__row')].map((row) => [row.querySelector('span')!.textContent, [...row.querySelectorAll('kbd')].map((k) => k.textContent)]);
    const open = () => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true })));
    const close = () => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    act(() => helpRoot.render(createElement(KeyboardHelp, { threeD: false })));
    open();
    const names = rows().map(([name]) => name);
    expect(names.indexOf('In this photo')).toBe(names.indexOf('Go there') + 1);
    expect(rows()[names.indexOf('In this photo')]![1]).toEqual(['←', '↑', '↓', '→']);
    close();
    act(() => vi.advanceTimersByTime(2000));
    // In the flight the arrows steer: no such row
    act(() => helpRoot.render(createElement(KeyboardHelp, { threeD: false, flight: { starName: 'Altair', atFloor: false } })));
    open();
    expect(rows().map(([name]) => name)).not.toContain('In this photo');
    close();
    act(() => vi.advanceTimersByTime(2000));
    // A screen with no marks: no such row
    act(() => root!.unmount());
    root = null;
    act(() => helpRoot.render(createElement(KeyboardHelp, { threeD: false })));
    open();
    expect(rows().map(([name]) => name)).not.toContain('In this photo');
    act(() => helpRoot.unmount());
    help.remove();
  });
});

describe('marks-one-tab-stop-one: the rules by themselves (markKeys.ts)', () => {
  const order = ['a', 'b', 'c', 'd'];
  it('steps on by Right and Down and back by Left and Up, wrapping; Home and End to the ends; nothing else', () => {
    expect(['ArrowRight', 'ArrowDown'].map((k) => markKeyTarget(order, 'b', k))).toEqual(['c', 'c']);
    expect(['ArrowLeft', 'ArrowUp'].map((k) => markKeyTarget(order, 'b', k))).toEqual(['a', 'a']);
    expect(markKeyTarget(order, 'd', 'ArrowRight')).toBe('a');
    expect(markKeyTarget(order, 'a', 'ArrowUp')).toBe('d');
    expect(markKeyTarget(order, 'c', 'Home')).toBe('a');
    expect(markKeyTarget(order, 'b', 'End')).toBe('d');
    // A mark no longer in the order steps to the first
    expect(markKeyTarget(order, 'gone', 'ArrowLeft')).toBe('a');
    for (const key of ['Tab', 'Enter', ' ', 'Escape', 'g', 'PageDown']) expect(markKeyTarget(order, 'b', key), key).toBeNull();
    expect(markKeyTarget([], 'b', 'ArrowRight')).toBeNull();
    expect(markKeyTarget(['a'], 'a', 'ArrowRight')).toBe('a');
  });
  it('keeps its one stop on the focused mark inside, else the picked, else the last focused, else the first', () => {
    expect(markTabStop(order, 'c', 'b', true)).toBe('b');
    expect(markTabStop(order, 'c', 'b', false)).toBe('c');
    expect(markTabStop(order, null, 'b', false)).toBe('b');
    expect(markTabStop(order, null, null, false)).toBe('a');
    expect(markTabStop(order, 'gone', 'also-gone', true)).toBe('a');
    expect(markTabStop([], 'a', 'a', true)).toBeNull();
  });
  it('names the reveal\'s group by the legend\'s words, In this clip on a clip', () => {
    expect(revealMarksName('image')).toBe('In this photo');
    expect(revealMarksName(undefined)).toBe('In this photo');
    expect(revealMarksName('video')).toBe('In this clip');
  });
});
