// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import postcss from 'postcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession, ObservationSolution } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { REDUCED_MOTION_QUERY } from '../../components/phoneSheet.js';
import { useWordsSwap } from '../../hooks/useLeaving.js';
import { RevealPhoto } from '../RevealPhoto.js';

// readout-words-ease-one (the lead's 03:35 line, MOTION-glare-leave-eye-NOTE.md item 2, measured on main e2c48cc48): at
// Fly on your own the laptop readout's words jumped in one frame: the distance to the star left, the second figure moved
// about 185 px to the first column, the craft's lines went. Now the parts that change go out on words out (100 ms) and
// the new ones come in on the readout's words in; the tag's head line and the star's name stand. Under Reduce Motion the
// same on the 270 ms dissolve. The phone is unchanged.

vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  const { createElement: h, useEffect } = await import('react');
  return {
    ...original,
    RealSkyLayer: (props: { onDrawn?: (drawn: boolean) => void; onGlowDrawn?: (drawn: boolean) => void; there?: boolean }) => {
      useEffect(() => {
        props.onDrawn?.(true);
        props.onGlowDrawn?.(props.there === true);
      }, [props.onDrawn, props.onGlowDrawn, props.there]);
      return h('div', { className: 'real-sky', 'data-testid': 'real-sky' });
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const here = path.dirname(fileURLToPath(import.meta.url));
const motionCss = fs.readFileSync(path.resolve(here, '../../styles/motion.css'), 'utf8');
const READOUT = '[data-testid="flight-readout"]';
const flight = { name: 'Rigel', toStarLy: 1, fromEarthLy: 859.4 };

let container: HTMLDivElement;
let root: Root;
/** Reduce Motion asked for, as the other reduced-motion tests stub it; jsdom has no matchMedia of its own. */
const reduceMotion = () =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === REDUCED_MOTION_QUERY, media: query, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {} }));
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const noop = () => {};
const q = (selector: string) => container.querySelector(selector);
const session = () => {
  const s = poseSession(sample('plate_calibrated') as ObservationSolution);
  const rigel = s.observationSolution!.findings.find((f) => f.title === 'Rigel')!;
  return { ...s, selectedFindingId: rigel.id, spatialView: { ...s.spatialView, transitionPhase: 'at_space' } } as ObservationSession;
};
function show(props: Partial<Parameters<typeof RevealPhoto>[0]> = {}) {
  act(() => {
    root.render(createElement(RevealPhoto, { session: session(), onSelectFinding: noop, onHome: noop, viewportWidthPx: 1440, viewportHeightPx: 900, flight, ...props }));
  });
}
const pickVoyager = () => {
  act(() => (q('[data-testid="craft-picker"] > button') as HTMLButtonElement).click());
  act(() => (q('[role="option"][data-craft="voyager-1"]') as HTMLButtonElement).click());
};
const labels = () => [...container.querySelectorAll(`${READOUT} .flight-readout__stat span`)].map((s) => s.textContent);
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe('readout-words-ease-one: the laptop readout\'s words go out and come in at Fly on your own', () => {
  it('holds the old words going out for words out, then brings the new ones in as new elements, and back again', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    show();
    pickVoyager();
    expect(labels()).toEqual(['to Rigel', 'from Earth']);
    const head = q(`${READOUT} > .flight-readout__head`);
    const name = q(`${READOUT} > h1`);
    const speed = q('[data-testid="steer-speed"]');
    expect(speed).not.toBeNull();
    show({ freeFlight: true });
    // The press: the old words stay, going out: the star's name, its figures and the craft's lines, and the block is
    // still named by them
    expect(q(READOUT)!.classList.contains('is-swapping')).toBe(true);
    expect(q(`${READOUT} > h1`)!.textContent).toBe('Rigel');
    expect(q(READOUT)!.getAttribute('aria-label')).toBe('Rigel');
    expect(labels()).toEqual(['to Rigel', 'from Earth']);
    expect(q('[data-testid="pilot-trip"]')).not.toBeNull();
    expect(q(`${READOUT} .flight-readout__view`)).toBeNull();
    advance(99);
    expect(labels()).toEqual(['to Rigel', 'from Earth']);
    // Words out done: free flight's words (free-flight-no-star-name-one: no name, the view's own line), new elements
    advance(1);
    expect(q(READOUT)!.classList.contains('is-swapping')).toBe(false);
    expect(q(`${READOUT} > h1`)).toBeNull();
    expect(labels()).toEqual([]);
    expect(q(`${READOUT} > .flight-readout__view.is-free`)!.textContent).toMatch(/^Your view is /);
    expect(q('[data-testid="pilot-trip"]')).toBeNull();
    expect(q(READOUT)!.getAttribute('aria-label')).toBe('Your view');
    // The speed line stands in both modes: it comes in again as a new element with the new words
    expect(q('[data-testid="steer-speed"]')).not.toBeNull();
    expect(q('[data-testid="steer-speed"]')).not.toBe(speed);
    // The tag's head line stood the whole time
    expect(q(`${READOUT} > .flight-readout__head`)).toBe(head);
    // Autopilot again: the same, the other way, the name back as a new element
    show({ freeFlight: false });
    expect(q(READOUT)!.classList.contains('is-swapping')).toBe(true);
    expect(q(`${READOUT} > .flight-readout__view.is-free`)).not.toBeNull();
    advance(100);
    expect(labels()).toEqual(['to Rigel', 'from Earth']);
    expect(q('[data-testid="pilot-trip"]')).not.toBeNull();
    expect(q(`${READOUT} > h1`)!.textContent).toBe('Rigel');
    expect(q(`${READOUT} > h1`)).not.toBe(name);
    expect(q(`${READOUT} > .flight-readout__head`)).toBe(head);
  });

  it('goes out over the 270 ms dissolve under Reduce Motion', () => {
    reduceMotion();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    show();
    show({ freeFlight: true });
    advance(269);
    expect(labels()).toEqual(['to Rigel', 'from Earth']);
    advance(1);
    expect(labels()).toEqual([]);
    expect(q(`${READOUT} .flight-readout__view.is-free`)).not.toBeNull();
  });

  it('keeps the phone as it was: its words change at once', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    show({ phone: true });
    show({ phone: true, freeFlight: true });
    expect(q(READOUT)!.classList.contains('is-swapping')).toBe(false);
    // Nothing is held: free flight's words are there at the press, and the same elements after words out
    const line = q(`${READOUT} .flight-readout__view.is-free`);
    expect(line).not.toBeNull();
    expect(q(`${READOUT} h1`)).toBeNull();
    advance(300);
    expect(q(`${READOUT} .flight-readout__view.is-free`)).toBe(line);
  });
});

describe('useWordsSwap', () => {
  const Probe = ({ value, ms }: { value: string; ms: number }) => {
    const swap = useWordsSwap(value, ms);
    return createElement('p', { 'data-out': String(swap.out) }, swap.shown);
  };
  const probe = () => [q('p')!.textContent, q('p')!.getAttribute('data-out')];
  it('shows the old value going out for its time, then the new one; a change back in time keeps the old one', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => root.render(createElement(Probe, { value: 'a', ms: 100 })));
    expect(probe()).toEqual(['a', 'false']);
    act(() => root.render(createElement(Probe, { value: 'b', ms: 100 })));
    expect(probe()).toEqual(['a', 'true']);
    advance(60);
    act(() => root.render(createElement(Probe, { value: 'a', ms: 100 })));
    expect(probe()).toEqual(['a', 'false']);
    advance(100);
    expect(probe()).toEqual(['a', 'false']);
    act(() => root.render(createElement(Probe, { value: 'c', ms: 100 })));
    advance(100);
    expect(probe()).toEqual(['c', 'false']);
  });
});

describe('the parts that change go out on words out (motion.css)', () => {
  const rule = (selector: string) => {
    let found: Record<string, string> | null = null;
    postcss.parse(motionCss).walkRules((r) => {
      if (r.parent?.type !== 'root' || !r.selectors.map((s) => s.replace(/\s+/g, ' ').trim()).includes(selector)) return;
      found = {};
      r.walkDecls((d) => void (found![d.prop] = d.value.replace(/\s+/g, ' ')));
    });
    return found as Record<string, string> | null;
  };
  it('takes the readout\'s own leave for the name, its Predicted tag, the figures or the view\'s line, the speed line and the craft\'s lines; not the head or the hint, whose words change with the drag (S4)', () => {
    const out = rule('.flight-readout.is-swapping > :is([data-testid="flight-predicted-tag"], h1, .flight-readout__stats, .flight-readout__nodistance, .flight-readout__view, .flight-readout__speed, .pilot-trip)');
    expect(out).toEqual(rule('.flight-readout.is-leaving'));
    expect(out!.animation).toMatch(/^look-mo-words-out var\(--look-mo-dur-words-out\)/);
  });
});
