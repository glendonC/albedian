// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NAME_MEASURE_STYLE, useNameWidth } from '../useNameWidth.js';

// names-drawn-width-one: each name's width laid out in the reveal's own classes inside the reveal, the estimate (none)
// where nothing is laid out. jsdom lays nothing out and has no fonts to load; here a stand-in layout gives a name's label
// a width from its letters and the type its classes give it (13 px, 11 inside the phone's reveal, 15 picked).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class Fonts extends EventTarget {
  status: 'loading' | 'loaded' = 'loaded';
  ready = Promise.resolve();
}
let fonts: Fonts;
let root: Root | null = null;
let host: HTMLDivElement;
const laidOut: { text: string; classes: string; inPhone: boolean }[] = [];

beforeEach(() => {
  fonts = new Fonts();
  Object.defineProperty(document, 'fonts', { configurable: true, get: () => fonts });
  laidOut.length = 0;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (!this.classList.contains('reveal-mark__name')) return new DOMRect(0, 0, 0, 0);
    const mark = this.parentElement!;
    const inPhone = this.closest('.reveal-photo')?.classList.contains('is-phone') ?? false;
    laidOut.push({ text: this.textContent ?? '', classes: mark.className, inPhone });
    const size = mark.classList.contains('is-picked') ? 15 : inPhone ? 11 : 13;
    return new DOMRect(0, 0, (this.textContent ?? '').length * size * 0.5, size);
  });
  host = document.createElement('div');
  document.body.appendChild(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
  vi.restoreAllMocks();
  delete (document as { fonts?: unknown }).fonts;
});

/** The reveal's root with the measuring place in it, asking each name's width at every render. */
function Probe({ phone, asks, seen }: { phone: boolean; asks: [string, boolean][]; seen: (number | null)[][] }) {
  const names = useNameWidth(phone);
  seen.push(asks.map(([name, picked]) => names.nameWidth(name, picked)));
  return createElement(
    'div',
    { className: phone ? 'reveal-photo is-phone' : 'reveal-photo' },
    names.measurable ? createElement('span', { ref: names.hostRef, 'aria-hidden': 'true', style: NAME_MEASURE_STYLE }) : null
  );
}
function show(phone: boolean, asks: [string, boolean][], seen: (number | null)[][]) {
  act(() => {
    root ??= createRoot(host);
    root.render(createElement(Probe, { phone, asks, seen }));
  });
}

describe('a name measured as the reveal draws it (useNameWidth)', () => {
  it('lays each name out in a mark of the reveal\'s classes, picked or not, and takes it away at once', () => {
    const seen: (number | null)[][] = [];
    show(false, [['Altair', false], ['Vega', true]], seen);
    expect(seen.at(-1)).toEqual([6 * 13 * 0.5, 4 * 15 * 0.5]);
    expect(laidOut).toEqual([
      { text: 'Altair', classes: 'reveal-mark is-catalog', inPhone: false },
      { text: 'Vega', classes: 'reveal-mark is-catalog is-picked', inPhone: false },
    ]);
    expect(host.querySelector('.reveal-mark')).toBeNull();
  });

  it('measures one name picked and not as two widths', () => {
    const seen: (number | null)[][] = [];
    show(false, [['Altair', false], ['Altair', true]], seen);
    expect(seen.at(-1)).toEqual([39, 45]);
  });

  it('gives none before the measuring place is in the page, and measures again before the first paint', () => {
    const seen: (number | null)[][] = [];
    show(false, [['Altair', false]], seen);
    expect(seen[0]).toEqual([null]);
    expect(seen.at(-1)).toEqual([39]);
  });

  it('measures each name once, and again when a font finishes loading', () => {
    const seen: (number | null)[][] = [];
    show(false, [['Altair', false]], seen);
    show(false, [['Altair', false]], seen);
    expect(laidOut).toHaveLength(1);
    act(() => {
      fonts.dispatchEvent(new Event('loadingdone'));
    });
    expect(laidOut).toHaveLength(2);
  });

  it('measures again once a font laid out while loading has come in', () => {
    const seen: (number | null)[][] = [];
    fonts.status = 'loading';
    show(false, [['Altair', false]], seen);
    expect(laidOut).toHaveLength(1);
    fonts.status = 'loaded';
    show(false, [['Altair', false]], seen);
    expect(laidOut).toHaveLength(2);
  });

  it('measures at phone width only inside the phone\'s reveal, never in the type of the width it is leaving', () => {
    const seen: (number | null)[][] = [];
    show(false, [['Altair', false]], seen);
    show(true, [['Altair', false]], seen);
    expect(seen.at(-1)).toEqual([6 * 11 * 0.5]);
    expect(laidOut.map((l) => l.inPhone)).toEqual([false, true]);
  });

  it('gives none where nothing is laid out: no fonts to load, or a width of none', () => {
    delete (document as { fonts?: unknown }).fonts;
    const seen: (number | null)[][] = [];
    show(false, [['Altair', false]], seen);
    expect(seen.at(-1)).toEqual([null]);
    expect(host.querySelector('span')).toBeNull();
    expect(laidOut).toHaveLength(0);
  });

  it('gives none for a name laid out with no width', () => {
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(() => new DOMRect(0, 0, 0, 0));
    const seen: (number | null)[][] = [];
    show(false, [['Altair', false]], seen);
    expect(seen.at(-1)).toEqual([null]);
  });
});
