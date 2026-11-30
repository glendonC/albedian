// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObservationSolutionSchema, type ObservationSession, type SampleAsset } from '@albedian/contracts';
import { buildActionContext, executeVoiceOrTextCommand, parseUtteranceToAction } from '@albedian/observation';
import { buildSessionFromSampleAsset } from '../../services/apiClient.js';
import { isQuestion } from '../../services/voiceAnswer.js';
import { DEEP_SKY_CATALOG_URL, forgetDeepSkyTable } from '../deepSky.js';
import { READ_AHEAD_WORDS, readNamesAhead } from '../namesAhead.js';
import { REVEAL_ARRIVAL_MS, RevealPhoto } from '../RevealPhoto.js';

vi.mock('@albedian/observation', async (importOriginal) => {
  const original = await importOriginal<typeof import('@albedian/observation')>();
  return { ...original, parseUtteranceToAction: vi.fn(original.parseUtteranceToAction) };
});
vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  return { ...original, RealSkyLayer: () => null };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// goflight-names-ready-one (LEAD ANSWER to WEB-UX, 30 Nov 01:25, and the yes on the FILES note at 01:55, on LOOK's
// goflight-press-cause): four fifths of Go there's first click was the voice parser's first read of the photo's names,
// which it keeps for that findings list. The reveal has the parser read them once its whole arrival is in, in idle time,
// never inside a press, so the first press finds them kept; the parse it borrows sends no action and touches no session.
//
// The photo is the public sample night rp-b-16 as the reveal reads it (fixtures/rpb16NightMarks.json). The kept read is
// seen where the parser keeps it: a WeakMap keyed by the findings list (packages/observation/src/voiceParser.ts,
// SPOKEN_NAMES), whose fill and look-ups are read here through WeakMap's own prototype.

const here = path.dirname(fileURLToPath(import.meta.url));
const NIGHT = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/rpb16NightMarks.json'), 'utf8')) as { asset: SampleAsset; solution: unknown };
const TABLE_FILE = fs.readFileSync(path.join(here, '../../../public/catalog/deepsky/openngc.json'), 'utf8');
/** A new session of the night, with a findings list of its own that nothing has read yet. */
const fresh = (): ObservationSession => buildSessionFromSampleAsset(NIGHT.asset, ObservationSolutionSchema.parse(NIGHT.solution));
const NOW = { now: new Date('2026-11-30T00:00:00Z') };
const parse = vi.mocked(parseUtteranceToAction);
/** The parses that read a session's names ahead, by the session each was given. */
const readsAhead = () => parse.mock.calls.filter(([words]) => words === READ_AHEAD_WORDS).map(([, , session]) => session);

/** Every fill and look-up of the parser's kept read of the names for this findings list. */
function watchKeptRead(findings: readonly unknown[]) {
  const fills: unknown[] = [];
  const found: unknown[] = [];
  const isNames = (value: unknown) => Array.isArray(value) && value.length > 0 && typeof value[0]?.spoken === 'string' && value[0]?.pattern instanceof RegExp;
  const set = WeakMap.prototype.set;
  const get = WeakMap.prototype.get;
  vi.spyOn(WeakMap.prototype, 'set').mockImplementation(function (this: WeakMap<object, unknown>, key, value) {
    if (key === findings && isNames(value)) fills.push(value);
    return set.call(this, key, value);
  });
  vi.spyOn(WeakMap.prototype, 'get').mockImplementation(function (this: WeakMap<object, unknown>, key) {
    const value = get.call(this, key);
    if (key === findings && isNames(value)) found.push(value);
    return value;
  });
  return { fills, found };
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  parse.mockClear();
});

describe('goflight-names-ready-one: the photo names read ahead, the press finds them kept', () => {
  it('reads the names into the kept read once for a findings list, and the press parses that same kept value', () => {
    const session = fresh();
    const findings = session.observationSolution!.findings;
    const kept = watchKeptRead(findings);
    expect(readNamesAhead(session)).toBe(true);
    expect(kept.fills).toHaveLength(1);
    // Once for the list: the same session again, or another session holding the same solution, reads nothing more
    expect(readNamesAhead(session)).toBe(false);
    expect(readNamesAhead({ ...session, selectedFindingId: findings[0]!.id })).toBe(false);
    expect(kept.fills).toHaveLength(1);
    // Go there's press, as the App runs it: isQuestion, then the command, on the same session
    const found = kept.found.length;
    expect(isQuestion('Take me to Altair', session)).toBe(false);
    const result = executeVoiceOrTextCommand(session, 'Take me to Altair', 'pointer');
    expect(result.outcome.status).toBe('completed');
    expect(kept.fills).toHaveLength(1);
    expect(kept.found.length).toBeGreaterThanOrEqual(found + 2);
    for (const value of kept.found) expect(value).toBe(kept.fills[0]);
  });

  it('moves no answer of the parser: each request answers as it does with no read ahead', () => {
    const ahead = fresh();
    const cold = fresh();
    readNamesAhead(ahead);
    const titles = ahead.observationSolution!.findings.map((finding) => finding.title);
    const words = [...titles.map((title) => `Take me to ${title}`), 'how far is Vega', 'what is that bright star', 'take me to', 'show the Moon', 'go back'];
    for (const said of words) {
      expect(executeVoiceOrTextCommand(ahead, said, 'pointer', undefined, NOW)).toEqual(executeVoiceOrTextCommand(cold, said, 'pointer', undefined, NOW));
      expect(parseUtteranceToAction(said, buildActionContext(ahead), ahead, NOW)).toEqual(parseUtteranceToAction(said, buildActionContext(cold), cold, NOW));
    }
  });

  it('has no effect but the kept read: no session or revision touched, and a request with no target', () => {
    const session = deepFreeze(fresh());
    const before = JSON.stringify(session);
    expect(readNamesAhead(session)).toBe(true);
    expect(JSON.stringify(session)).toBe(before);
    expect(session.viewRevision).toBe(0);
    expect(session.voiceActions).toHaveLength(0);
    // The words name nothing: the parse they get proposes no action
    const other = fresh();
    expect(parseUtteranceToAction(READ_AHEAD_WORDS, buildActionContext(other), other).action).toBeUndefined();
  });
});

describe('goflight-names-ready-one: in the reveal', () => {
  const SIZES = [
    { w: 1512, h: 900, phone: false },
    { w: 390, h: 844, phone: true },
  ] as const;

  /**
   * The reveal at a size, with stand-ins for the browser's frames and its idle callback (or none), and every action it
   * can send counted. A frame's callbacks run when the test says a frame has come; the reveal's own run there too.
   */
  function showReveal(size: (typeof SIZES)[number], idle: 'callback' | 'none') {
    forgetDeepSkyTable();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === DEEP_SKY_CATALOG_URL ? new Response(TABLE_FILE) : new Response('', { status: 404 }))));
    const frames: Array<{ handle: number; run: (at: number) => void }> = [];
    const framesCancelled: number[] = [];
    let frameHandles = 0;
    vi.stubGlobal('requestAnimationFrame', vi.fn((run: (at: number) => void) => (frames.push({ handle: ++frameHandles, run }), frameHandles)));
    vi.stubGlobal('cancelAnimationFrame', vi.fn((handle: number) => framesCancelled.push(handle)));
    const waiting: Array<{ handle: number; run: () => void }> = [];
    const cancelled: number[] = [];
    if (idle === 'callback') {
      let handles = 0;
      vi.stubGlobal('requestIdleCallback', vi.fn((run: () => void) => (waiting.push({ handle: ++handles, run }), handles)));
      vi.stubGlobal('cancelIdleCallback', vi.fn((handle: number) => cancelled.push(handle)));
    } else {
      vi.stubGlobal('requestIdleCallback', undefined);
    }
    const sent = { onSelectFinding: vi.fn(), onGoThere: vi.fn(), onHome: vi.fn(), onPickVersion: vi.fn(), onShownRestoration: vi.fn(), onCloseCard: vi.fn() };
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    const render = (session: ObservationSession) =>
      act(() => root.render(createElement(RevealPhoto, { session, ...sent, phone: size.phone, viewportWidthPx: size.w, viewportHeightPx: size.h })));
    const runFrame = () => act(() => frames.splice(0).forEach(({ handle, run }) => framesCancelled.includes(handle) || run(0)));
    const runIdle = () => act(() => waiting.splice(0).forEach(({ handle, run }) => cancelled.includes(handle) || run()));
    const close = () => {
      act(() => root.unmount());
      container.remove();
    };
    return { render, runFrame, runIdle, close, cancelled, framesCancelled, sent };
  }

  for (const size of SIZES) {
    it(`asks for idle time once the arrival is in and its frame has come, reads there once, before any press, at ${size.w} by ${size.h}`, () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
      const reveal = showReveal(size, 'callback');
      try {
        const session = fresh();
        reveal.render(session);
        reveal.runFrame();
        expect(window.requestIdleCallback).not.toHaveBeenCalled();
        act(() => vi.advanceTimersByTime(REVEAL_ARRIVAL_MS - 1));
        reveal.runFrame();
        expect(window.requestIdleCallback).not.toHaveBeenCalled();
        expect(readsAhead()).toHaveLength(0);
        // The arrival ends: idle time is asked for only from the next frame's callback, so after that frame's paint
        act(() => vi.advanceTimersByTime(1));
        expect(window.requestIdleCallback).not.toHaveBeenCalled();
        reveal.runFrame();
        expect(window.requestIdleCallback).toHaveBeenCalledTimes(1);
        expect(readsAhead()).toHaveLength(0);
        const sentBefore = Object.values(reveal.sent).map((action) => [...action.mock.calls]);
        reveal.runIdle();
        expect(readsAhead()).toHaveLength(1);
        expect(readsAhead()[0]!.observationSolution!.findings).toBe(session.observationSolution!.findings);
        // Nothing was pressed, and the read sent nothing: every action the reveal can send stands as it stood before it
        expect(reveal.sent.onGoThere).not.toHaveBeenCalled();
        expect(reveal.sent.onSelectFinding).not.toHaveBeenCalled();
        expect(Object.values(reveal.sent).map((action) => action.mock.calls)).toEqual(sentBefore);
        // The same findings list again, in another session object: no second ask, no second read
        reveal.render({ ...session, selectedFindingId: null, cropTransform: { ...session.cropTransform } });
        act(() => vi.advanceTimersByTime(2000));
        reveal.runFrame();
        reveal.runIdle();
        expect(window.requestIdleCallback).toHaveBeenCalledTimes(1);
        expect(readsAhead()).toHaveLength(1);
        // A new findings list (a later solve) is read once more, after a frame, in idle time again
        const later = fresh();
        reveal.render(later);
        reveal.runIdle();
        expect(readsAhead()).toHaveLength(1);
        reveal.runFrame();
        reveal.runIdle();
        expect(readsAhead()).toHaveLength(2);
        expect(readsAhead()[1]!.observationSolution!.findings).toBe(later.observationSolution!.findings);
      } finally {
        reveal.close();
      }
    });
  }

  it('reads on the next turn of the loop after the frame where a browser has no idle callback, only after the arrival', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const reveal = showReveal(SIZES[0], 'none');
    try {
      reveal.render(fresh());
      act(() => vi.advanceTimersByTime(REVEAL_ARRIVAL_MS - 1));
      reveal.runFrame();
      act(() => vi.advanceTimersByTime(1));
      expect(readsAhead()).toHaveLength(0);
      // No frame yet: the arrived state has not painted, so no read however long
      act(() => vi.advanceTimersByTime(1000));
      expect(readsAhead()).toHaveLength(0);
      reveal.runFrame();
      expect(readsAhead()).toHaveLength(0);
      act(() => vi.advanceTimersByTime(1));
      expect(readsAhead()).toHaveLength(1);
    } finally {
      reveal.close();
    }
  });

  it('reads nothing once the reveal has left before its frame or its idle time came, with or without an idle callback', () => {
    for (const idle of ['callback', 'none'] as const) {
      for (const leaves of ['before the frame', 'after the frame'] as const) {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
        const reveal = showReveal(SIZES[0], idle);
        reveal.render(fresh());
        act(() => vi.advanceTimersByTime(REVEAL_ARRIVAL_MS));
        if (leaves === 'after the frame') reveal.runFrame();
        reveal.close();
        reveal.runFrame();
        reveal.runIdle();
        act(() => vi.advanceTimersByTime(2000));
        expect(readsAhead(), `${idle}, ${leaves}`).toHaveLength(0);
        if (idle === 'callback' && leaves === 'after the frame') expect(reveal.cancelled).toEqual([1]);
        if (leaves === 'before the frame') expect(reveal.framesCancelled.length).toBeGreaterThan(0);
        vi.useRealTimers();
        vi.unstubAllGlobals();
        parse.mockClear();
      }
    }
  });
});
