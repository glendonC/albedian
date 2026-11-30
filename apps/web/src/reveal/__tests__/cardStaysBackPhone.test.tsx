// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession, ObservationSolution } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { REAL_SKY_FADE_MS, RevealPhoto } from '../RevealPhoto.js';

// card-stays-back-phone-one (LEAD ANSWER 30 Nov 12:09, MOTION's phone walk on main 2e5729bc0): at Back to Moment on
// the phone the star's card came in, went, and snapped back in about a quarter of a second. Traced by a probe of every
// animation frame of the return (MOTION's walk csbp): the Real sky layer standing for the fade after the flight was
// mounted afresh and began loading its catalog stars, so its drawn report said no at first (the card came in, as the
// sheet waits only for a drawn sky leaving), then yes once the stars drew (the card began to leave), and the layer went
// (the card was taken back mid-leave, at full in one frame). The phone's opaque sheet now stays out for as long as Real
// sky's layer stands, shown or fading, whatever it reports drawn: one wait, then the card comes in once.
//
// The stand-in reports drawn as the live layer did in that probe: drawn at once while shown or in flight; left for the
// photo, not drawn at first and drawn 270 ms later; and not drawn once gone.
const sky = vi.hoisted(() => ({ neverDrawn: false, mounts: 0 }));
vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  const { createElement: h, useEffect, useRef } = await import('react');
  return {
    ...original,
    RealSkyLayer: (props: { onDrawn?: (drawn: boolean) => void; there?: boolean; leaving?: boolean }) => {
      const { there = false, leaving = false, onDrawn } = props;
      sky.mounts += 1;
      // Mounted already leaving (the probe: no glow canvas, its stars loading): not drawn at first, drawn 270 ms later
      const bornLeaving = useRef(leaving && !there);
      useEffect(() => {
        if (sky.neverDrawn) {
          onDrawn?.(false);
          return undefined;
        }
        if (!bornLeaving.current) {
          onDrawn?.(true);
          return undefined;
        }
        onDrawn?.(false);
        const timer = setTimeout(() => onDrawn?.(true), 270);
        return () => clearTimeout(timer);
      }, []);
      useEffect(() => () => onDrawn?.(false), []);
      return h('div', { className: 'real-sky', 'data-testid': 'real-sky' });
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const VIEW = { w: 390, h: 844 };
const base = poseSession(sample('plate_calibrated') as ObservationSolution);
const gacrux = base.observationSolution!.findings.find((f) => f.title === 'Gacrux') ?? base.observationSolution!.findings[0]!;
const session: ObservationSession = { ...base, selectedFindingId: gacrux.id };

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  sky.neverDrawn = false;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const render = (props: Record<string, unknown>) =>
  act(() => {
    root.render(createElement(RevealPhoto, { session, onSelectFinding: () => {}, onHome: () => {}, phone: true, viewportWidthPx: VIEW.w, viewportHeightPx: VIEW.h, ...props }));
  });
const card = () => container.querySelector('[data-testid="star-card"]');
const skyLayer = () => container.querySelector('[data-testid="real-sky"]');

/** Every 10 ms for `ms`: whether the card stands, whether it is leaving, and whether Real sky's layer stands. */
function watch(ms: number) {
  const seen: { t: number; card: boolean; leaving: boolean; sky: boolean }[] = [];
  for (let t = 0; t <= ms; t += 10) {
    const c = card();
    seen.push({ t, card: c !== null, leaving: c?.classList.contains('is-leaving') ?? false, sky: skyLayer() !== null });
    act(() => {
      vi.advanceTimersByTime(10);
    });
  }
  return seen;
}

/** The card's own moments: it comes in once, after the sky's layer has gone, and never leaves or goes again. */
function cameInOnce(seen: ReturnType<typeof watch>) {
  const first = seen.findIndex((s) => s.card);
  expect(first, 'the card came back').toBeGreaterThanOrEqual(0);
  expect(seen.slice(0, first).every((s) => !s.card)).toBe(true);
  expect(seen.slice(first).every((s) => s.card && !s.leaving), 'the card never leaves or goes once in').toBe(true);
  expect(seen.filter((s) => s.card).every((s) => !s.sky), 'no card while Real sky\'s layer stands').toBe(true);
  return seen[first]!.t;
}

describe('card-stays-back-phone-one: the phone\'s star card at Back to Moment', () => {
  it('from the floor, where the flight took Real sky\'s layer off, stays out for the fade of the one Back mounts, then comes in once', () => {
    // At the floor the layer is off (RevealPhoto's earthOnly: steering, as here, or the paced approach, as in the walk),
    // so Back to Moment mounts a fresh one already leaving: the live path of the probe
    render({ flight: { name: gacrux.title, toStarLy: 1, fromEarthLy: 88.6 }, phoneSteering: true });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(card()).toBeNull();
    expect(skyLayer()).toBeNull();
    const before = sky.mounts;
    render({ flight: null, phoneSteering: false });
    expect(sky.mounts).toBeGreaterThan(before);
    const at = cameInOnce(watch(1500));
    expect(at).toBeGreaterThanOrEqual(REAL_SKY_FADE_MS);
  });

  it('from a flight still flying, its sky standing, stays out for that sky\'s fade, then comes in once', () => {
    render({ flight: { name: gacrux.title, toStarLy: 1, fromEarthLy: 88.6 } });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(card()).toBeNull();
    expect(skyLayer()).not.toBeNull();
    render({ flight: null });
    const at = cameInOnce(watch(1500));
    expect(at).toBeGreaterThanOrEqual(REAL_SKY_FADE_MS);
  });

  it('does the same leaving Real sky for the photo at rest', () => {
    render({ realSky: true });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(card()).toBeNull();
    render({ realSky: false });
    const at = cameInOnce(watch(1500));
    expect(at).toBeGreaterThanOrEqual(REAL_SKY_FADE_MS);
  });

  it('waits for the layer, not its drawn report: a sky that never drew holds the card out for its fade too', () => {
    sky.neverDrawn = true;
    render({ flight: { name: gacrux.title, toStarLy: 1, fromEarthLy: 88.6 } });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    render({ flight: null });
    const at = cameInOnce(watch(1500));
    expect(at).toBeGreaterThanOrEqual(REAL_SKY_FADE_MS);
  });

  it('opens at once when Original pixels takes Real sky\'s layer off as it leaves: nothing stands to wait for', () => {
    render({ realSky: true });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(card()).toBeNull();
    render({ realSky: false, originalPixels: true });
    expect(skyLayer()).toBeNull();
    expect(card()).not.toBeNull();
    expect(card()!.classList.contains('is-leaving')).toBe(false);
  });

  it('opens at once on the photo when no Real sky stood, as before', () => {
    render({});
    expect(card()).not.toBeNull();
    expect(card()!.classList.contains('is-leaving')).toBe(false);
  });
});
