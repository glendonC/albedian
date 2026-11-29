// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession, ObservationSolution } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { REAL_SKY_FADE_MS, RevealPhoto } from '../RevealPhoto.js';

// goto-black-one (DECIDED-BY-LEAD 29 Nov 18:24, on MOTION's goto-black-zero NOTE): no frame of Go there is without the
// photo or a sky. At the seam the flight mounts its stars' canvas, opaque from its first paint, in the reveal's own
// stacking context, so it hid the photo while Real sky, beneath it, had barely begun to fade in: three black frames on
// the built page. The flight's layers now stand clear over the photo, in normal motion too, until the sky beneath them
// is in (Real sky drawn and its own fade done, or the flight's dome drawn, or, where Real sky shows nothing, the
// flight's stars drawn), then appear at once.

type Steered = { fromEarthPc: number; toStarPc: number; speedPcPerS: number; atFloor: boolean | null };
const layer = vi.hoisted(() => ({ props: null as null | { onSkyDome?: (drawn: boolean) => void; onStarsDrawn?: (drawn: boolean) => void; onSteer?: (s: Steered | null) => void } }));
const sky = vi.hoisted(() => ({ props: null as null | { onDrawn?: (drawn: boolean) => void; onGlowFailed?: (failed: boolean) => void; flightStarsDrawn?: boolean } }));
vi.mock('../../spatial/flight/FlightStarsLayer.js', async () => {
  const { createElement: h, useEffect } = await import('react');
  return {
    FlightStarsLayer: (props: { onSkyDome?: (drawn: boolean) => void; onStarsDrawn?: (drawn: boolean) => void }) => {
      layer.props = props;
      useEffect(
        () => () => {
          props.onSkyDome?.(false);
          props.onStarsDrawn?.(false);
        },
        []
      );
      return h('div', { 'data-testid': 'flight-stars' });
    },
  };
});
// Real sky's stand-in tells false as it leaves, as RealSkyLayer does
vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  const { createElement: h, useEffect } = await import('react');
  return {
    ...original,
    RealSkyLayer: (props: { onDrawn?: (drawn: boolean) => void; onGlowFailed?: (failed: boolean) => void; flightStarsDrawn?: boolean }) => {
      sky.props = props;
      useEffect(() => () => props.onDrawn?.(false), []);
      return h('div', { 'data-testid': 'real-sky' });
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RIGEL = { name: 'Rigel', toStarLy: 1, fromEarthLy: 859.4 };

function rigel(): ObservationSession {
  const session = poseSession({ ...sample('plate_calibrated') } as ObservationSolution);
  const found = session.observationSolution!.findings.find((f) => f.title === 'Rigel')!;
  return { ...session, selectedFindingId: found.id, reducedMotion: false } as ObservationSession;
}

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  layer.props = null;
  sky.props = null;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

function show(more: Partial<ComponentProps<typeof RevealPhoto>>) {
  act(() => {
    root.render(createElement(RevealPhoto, { session: rigel(), onSelectFinding: () => {}, onHome: () => {}, viewportWidthPx: 1440, viewportHeightPx: 900, ...more }));
  });
}
// The two halves of Go there as the reveal is given them: the photo to Real sky, then the flight there
const firstHalf = () => show({ realSky: true, flight: null });
const there = () => show({ realSky: false, flight: RIGEL });
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const box = () => document.querySelector<HTMLElement>('[data-testid="flight-layers"]');
// The photo shows through where the box is clear; a sky stands where it is shown
const clear = () => box()!.style.opacity === '0';
const shown = () => box() !== null && box()!.style.opacity === '' && box()!.getAttribute('data-sky-in') === 'true';

describe('Go there: no frame without the photo or a sky', () => {
  it('keeps the photo through the seam until Real sky, drawn late, has faded in, then shows the flight at once', () => {
    firstHalf();
    there();
    expect(clear()).toBe(true);
    act(() => layer.props?.onStarsDrawn?.(true));
    expect(clear()).toBe(true);
    act(() => sky.props?.onDrawn?.(true));
    expect(clear()).toBe(true);
    pass(REAL_SKY_FADE_MS - 1);
    expect(clear()).toBe(true);
    pass(1);
    expect(shown()).toBe(true);
  });

  it('counts Real sky\'s fade from its own draw in the first half', () => {
    firstHalf();
    act(() => sky.props?.onDrawn?.(true));
    pass(150);
    there();
    expect(clear()).toBe(true);
    pass(REAL_SKY_FADE_MS - 151);
    expect(clear()).toBe(true);
    pass(1);
    expect(shown()).toBe(true);
  });

  it('lets Real sky keep its own stars until the flight\'s are seen', () => {
    firstHalf();
    there();
    act(() => layer.props?.onStarsDrawn?.(true));
    expect(sky.props?.flightStarsDrawn).toBe(false);
    act(() => sky.props?.onDrawn?.(true));
    pass(REAL_SKY_FADE_MS);
    expect(sky.props?.flightStarsDrawn).toBe(true);
  });

  it('shows the flight at once over its own dome', () => {
    there();
    act(() => layer.props?.onSkyDome?.(true));
    expect(shown()).toBe(true);
  });

  it('shows the flight at its stars\' draw where Real sky\'s glow failed and it shows nothing in flight', () => {
    there();
    act(() => sky.props?.onGlowFailed?.(true));
    act(() => sky.props?.onDrawn?.(true));
    expect(clear()).toBe(true);
    act(() => layer.props?.onStarsDrawn?.(true));
    expect(shown()).toBe(true);
  });

  it('does not show the flight on Real sky\'s draw alone while the fade runs, nor on the stars alone', () => {
    there();
    act(() => sky.props?.onDrawn?.(true));
    pass(REAL_SKY_FADE_MS / 2);
    act(() => layer.props?.onStarsDrawn?.(true));
    expect(clear()).toBe(true);
  });

  it('shows the flight at its stars\' draw once Real sky has left for the flight flying on its own', () => {
    there();
    act(() => layer.props?.onSteer?.({ fromEarthPc: 26.3, toStarPc: 0.3, speedPcPerS: 0.2, atFloor: false }));
    expect(document.querySelector('[data-testid="real-sky"]')).toBeNull();
    expect(clear()).toBe(true);
    act(() => layer.props?.onStarsDrawn?.(true));
    expect(shown()).toBe(true);
  });

  it('counts the fade from Real sky\'s latest draw when it draws again within it', () => {
    there();
    act(() => sky.props?.onDrawn?.(true));
    pass(200);
    act(() => sky.props?.onDrawn?.(false));
    act(() => sky.props?.onDrawn?.(true));
    pass(REAL_SKY_FADE_MS - 1);
    expect(clear()).toBe(true);
    pass(1);
    expect(shown()).toBe(true);
  });

  it('waits again for Real sky\'s own fade on the next Go there, its layer drawn anew', () => {
    there();
    act(() => sky.props?.onDrawn?.(true));
    pass(REAL_SKY_FADE_MS);
    expect(shown()).toBe(true);
    show({ realSky: false, flight: null });
    pass(REAL_SKY_FADE_MS);
    expect(document.querySelector('[data-testid="real-sky"]')).toBeNull();
    there();
    expect(clear()).toBe(true);
    act(() => sky.props?.onDrawn?.(true));
    pass(REAL_SKY_FADE_MS - 1);
    expect(clear()).toBe(true);
  });

  it('shows the flight in normal motion with no fade of its own', () => {
    there();
    act(() => layer.props?.onSkyDome?.(true));
    expect(box()!.style.transition).toBe('');
  });

  it('keeps the flight shown while there, and starts clear on the next Go there', () => {
    there();
    act(() => layer.props?.onSkyDome?.(true));
    act(() => layer.props?.onSkyDome?.(false));
    expect(shown()).toBe(true);
    show({ realSky: false, flight: null });
    expect(box()).toBeNull();
    there();
    expect(clear()).toBe(true);
  });
});
