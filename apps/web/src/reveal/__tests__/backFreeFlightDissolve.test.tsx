// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession, ObservationSolution } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { RevealPhoto } from '../RevealPhoto.js';

// back-free-flight-dissolve-one (the lead's 04:53 line; MOTION-back-free-flight-dissolve-one-NOTE.md; LOOK's
// cuts-trace.md B1): Back to Moment from the hover returns the photo through Real sky's own view dissolve (the record,
// DECIDED-BY-LEAD 24 Nov), but from free flight it cut: earthOnly (steering) kept Real sky unmounted through the travel
// back, so when the flight unmounted Real sky mounted already leaving and never showed, and the photo stood at full in
// one picture (films nine and ten). Now from Back to Moment's press nothing counts as Earth-only, so Real sky mounts
// at the press and runs its dissolve in over the travel and out over the photo, as from the hover.

const sky = vi.hoisted(() => ({ props: [] as Array<{ leaving: boolean; there?: boolean }> }));
vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  const { createElement: h, useEffect } = await import('react');
  return {
    ...original,
    RealSkyLayer: (props: { leaving: boolean; there?: boolean; onDrawn?: (drawn: boolean) => void; onGlowDrawn?: (drawn: boolean) => void }) => {
      sky.props.push({ leaving: props.leaving, there: props.there });
      useEffect(() => {
        props.onDrawn?.(true);
        props.onGlowDrawn?.(props.there === true);
      }, [props.onDrawn, props.onGlowDrawn, props.there]);
      return h('div', { className: 'real-sky', 'data-testid': 'real-sky', 'data-leaving': String(props.leaving) });
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  sky.props.length = 0;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});
const q = (selector: string) => container.querySelector(selector) as HTMLElement | null;
const flight = { name: 'Rigel', toStarLy: 1, fromEarthLy: 859.43 };
const session = () => {
  const s = poseSession(sample('plate_calibrated') as ObservationSolution);
  const rigel = s.observationSolution!.findings.find((f) => f.title === 'Rigel')!;
  return { ...s, selectedFindingId: rigel.id } as ObservationSession;
};
function show(props: Partial<Parameters<typeof RevealPhoto>[0]> = {}) {
  act(() => {
    root.render(createElement(RevealPhoto, { session: session(), onSelectFinding: () => {}, onHome: () => {}, viewportWidthPx: 1440, viewportHeightPx: 900, ...props }));
  });
}
const realSky = () => q('[data-testid="real-sky"]');

describe('Back to Moment from free flight returns the photo through Real sky\'s own dissolve (back-free-flight-dissolve-one)', () => {
  it('keeps Real sky away while flying on one\'s own, as before', () => {
    show({ flight, freeFlight: true });
    expect(realSky()).toBeNull();
  });

  it('mounts Real sky at the press, shown (not leaving) through the travel back, then leaving once the flight has gone', () => {
    show({ flight, freeFlight: true });
    expect(realSky()).toBeNull();
    // The press: the flight still travels back (flight set), the readout leaving
    show({ flight, freeFlight: true, returning: true });
    expect(realSky()).not.toBeNull();
    expect(realSky()!.getAttribute('data-leaving')).toBe('false');
    // The travel ends: the flight unmounts, Real sky leaves over the photo on its own dissolve
    show({ flight: null });
    expect(realSky()).not.toBeNull();
    expect(realSky()!.getAttribute('data-leaving')).toBe('true');
    // It was never mounted already leaving: its first mount was shown, as from the hover
    expect(sky.props[0]!.leaving).toBe(false);
  });

  it('takes the same path as Back to Moment from the hover', () => {
    show({ flight });
    show({ flight, returning: true });
    expect(realSky()!.getAttribute('data-leaving')).toBe('false');
    show({ flight: null });
    expect(realSky()!.getAttribute('data-leaving')).toBe('true');
  });
});
