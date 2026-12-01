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
import { FADE_HEIGHT, registerFadeHeight, useEasedFade } from '../../hooks/useEasedFade.js';
import { RevealPhoto } from '../RevealPhoto.js';

// keys-fade-with-words-one (the lead's 03:44 line, RULED C at 03:53; LOOK-press-fade-step-NOTE.md): at Fly on your own the
// keys lines join the disclosure column and its corner fade, sized from the column's box, grew in one frame while the
// words eased in (LOOK: the left tenth's luma 30.4 to 27.5 between two frames). Now each corner fade, the column's and
// the laptop readout's, is sized from a registered length that eases with the words: in over words in after their
// delay, out over words out, ending exactly where today's ends. A browser that cannot register it steps as today.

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
const revealCss = fs.readFileSync(path.resolve(here, '../../styles/reveal.css'), 'utf8');
const motionCss = fs.readFileSync(path.resolve(here, '../../styles/motion.css'), 'utf8');

/** A ResizeObserver jsdom lacks: each element's height is told by the test, and a resize is sent by hand. */
const heights = new Map<Element, number>();
const observers: Array<{ cb: ResizeObserverCallback; els: Element[] }> = [];
class FakeResizeObserver {
  private entry: { cb: ResizeObserverCallback; els: Element[] };
  constructor(cb: ResizeObserverCallback) {
    this.entry = { cb, els: [] };
    observers.push(this.entry);
  }
  observe(el: Element) {
    this.entry.els.push(el);
  }
  unobserve() {}
  disconnect() {
    this.entry.els = [];
  }
}
const resize = (el: Element, h: number) => {
  heights.set(el, h);
  act(() => {
    for (const o of observers) if (o.els.includes(el)) o.cb([], o as unknown as ResizeObserver);
  });
};

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  heights.clear();
  observers.length = 0;
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return heights.get(this) ?? 80;
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const q = (selector: string) => container.querySelector(selector) as HTMLElement | null;

describe('useEasedFade: a block\'s height as a length its fade reads, eased by direction', () => {
  const Probe = () => createElement('div', { ref: useEasedFade(), 'data-testid': 'block' });
  it('sets the height at once on mount, with no ease; then marks each change grow or shrink with the new height', () => {
    act(() => root.render(createElement(Probe)));
    const block = q('[data-testid="block"]')!;
    expect(block.style.getPropertyValue(FADE_HEIGHT)).toBe('80px');
    expect(block.hasAttribute('data-fade')).toBe(false);
    resize(block, 161);
    expect([block.style.getPropertyValue(FADE_HEIGHT), block.getAttribute('data-fade')]).toEqual(['161px', 'grow']);
    resize(block, 161);
    expect([block.style.getPropertyValue(FADE_HEIGHT), block.getAttribute('data-fade')]).toEqual(['161px', 'grow']);
    resize(block, 80);
    expect([block.style.getPropertyValue(FADE_HEIGHT), block.getAttribute('data-fade')]).toEqual(['80px', 'shrink']);
  });

  it('writes nothing where the browser has no ResizeObserver, so the fade keeps its box and steps as before', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    act(() => root.render(createElement(Probe)));
    const block = q('[data-testid="block"]')!;
    expect(block.style.getPropertyValue(FADE_HEIGHT)).toBe('');
    expect(block.hasAttribute('data-fade')).toBe(false);
  });

  it('keeps one observer through re-renders, so an ease under way is never restarted', () => {
    const Rerendered = ({ n }: { n: number }) => createElement('div', { ref: useEasedFade(), 'data-testid': 'block', 'data-n': n });
    act(() => root.render(createElement(Rerendered, { n: 1 })));
    const block = q('[data-testid="block"]')!;
    resize(block, 161);
    act(() => root.render(createElement(Rerendered, { n: 2 })));
    act(() => root.render(createElement(Rerendered, { n: 3 })));
    expect(observers.filter((o) => o.els.length > 0)).toHaveLength(1);
    expect(block.getAttribute('data-fade')).toBe('grow');
    expect(block.style.getPropertyValue(FADE_HEIGHT)).toBe('161px');
  });
});

describe('registerFadeHeight', () => {
  it('registers the length once where the browser can, inherited so the fade (a ::before) reads it, and steps where it cannot', () => {
    const registerProperty = vi.fn();
    vi.stubGlobal('CSS', { registerProperty });
    registerFadeHeight();
    expect(registerProperty).toHaveBeenCalledWith({ name: FADE_HEIGHT, syntax: '<length>', inherits: true, initialValue: '0px' });
    registerProperty.mockImplementation(() => {
      throw new Error('already registered');
    });
    expect(() => registerFadeHeight()).not.toThrow();
    vi.stubGlobal('CSS', {});
    expect(() => registerFadeHeight()).not.toThrow();
  });
});

describe('the flight\'s disclosure column and the laptop readout carry it', () => {
  const session = () => {
    const s = poseSession(sample('plate_calibrated') as ObservationSolution);
    const rigel = s.observationSolution!.findings.find((f) => f.title === 'Rigel')!;
    return { ...s, selectedFindingId: rigel.id, spatialView: { ...s.spatialView, transitionPhase: 'at_space' } } as ObservationSession;
  };
  const show = (props: Partial<Parameters<typeof RevealPhoto>[0]> = {}) =>
    act(() => root.render(createElement(RevealPhoto, { session: session(), onSelectFinding: () => {}, onHome: () => {}, viewportWidthPx: 1440, viewportHeightPx: 900, flight: { name: 'Rigel', toStarLy: 1, fromEarthLy: 859.4 }, ...props })));

  it('grows the column\'s fade length as the keys lines join it at Fly on your own, and shrinks it as they go', () => {
    show();
    const column = q('[data-testid="reveal-status"][data-moment="there"]')!;
    expect(column.style.getPropertyValue(FADE_HEIGHT)).toBe('80px');
    show({ freeFlight: true });
    expect(q('[data-testid="steer-line"]')).not.toBeNull();
    resize(column, 161);
    expect([column.style.getPropertyValue(FADE_HEIGHT), column.getAttribute('data-fade')]).toEqual(['161px', 'grow']);
    show({ freeFlight: false });
    resize(column, 80);
    expect([column.style.getPropertyValue(FADE_HEIGHT), column.getAttribute('data-fade')]).toEqual(['80px', 'shrink']);
  });

  it('sets the laptop readout\'s, and none on the phone\'s', () => {
    show();
    const readout = q('[data-testid="flight-readout"]')!;
    expect(readout.style.getPropertyValue(FADE_HEIGHT)).toBe('80px');
    resize(readout, 300);
    expect(readout.getAttribute('data-fade')).toBe('grow');
    show({ phone: true, viewportWidthPx: 390, viewportHeightPx: 844 });
    const phone = q('[data-testid="flight-readout"]')!;
    expect(phone.style.getPropertyValue(FADE_HEIGHT)).toBe('');
    expect(phone.hasAttribute('data-fade')).toBe(false);
  });
});

/** The declarations of the top-level rules that name this selector exactly, merged in order. */
function declsOf(css: string, selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  postcss.parse(css).walkRules((rule) => {
    if (rule.parent?.type !== 'root') return;
    if (!rule.selectors.map((s) => s.replace(/\s+/g, ' ').trim()).includes(selector)) return;
    rule.walkDecls((d) => void (found[d.prop] = d.value.replace(/\s+/g, ' ')));
  });
  return found;
}

describe('the two corner fades read the eased length (reveal.css and motion.css)', () => {
  it('sizes each fade\'s height from the length, falling back to the box as today, its width from the box as today', () => {
    expect(declsOf(revealCss, ".reveal-status[data-moment='there']::before")).toMatchObject({
      width: 'calc(2.828 * (100% + 36px))',
      height: 'calc(2.828 * (var(--fade-h, 100%) + 70px))',
    });
    expect(declsOf(revealCss, '.flight-readout:not(.is-phone)::before')).toMatchObject({
      width: 'calc(2.828 * (100% + 32px))',
      height: 'calc(2.828 * (var(--fade-h, 100%) + 118px))',
    });
  });

  it('eases the length in on the words\' own entrance and out on their leave, for both blocks', () => {
    const grow = declsOf(motionCss, ".reveal-status[data-moment='there'][data-fade='grow']");
    expect(grow).toEqual({ transition: '--fade-h var(--look-mo-dur-words-in) var(--look-mo-ease-std) var(--look-mo-delay-words-in)' });
    expect(declsOf(motionCss, ".flight-readout:not(.is-phone)[data-fade='grow']")).toEqual(grow);
    const shrink = declsOf(motionCss, ".reveal-status[data-moment='there'][data-fade='shrink']");
    expect(shrink).toEqual({ transition: '--fade-h var(--look-mo-dur-words-out) var(--look-mo-ease-std)' });
    expect(declsOf(motionCss, ".flight-readout:not(.is-phone)[data-fade='shrink']")).toEqual(shrink);
  });
});
