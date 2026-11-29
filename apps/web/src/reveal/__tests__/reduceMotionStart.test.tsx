// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession, ObservationSolution } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { RevealPhoto } from '../RevealPhoto.js';

// reduce-motion-start-one (DECIDED-BY-LEAD 29 Nov 16:45, on MOTION's reduce-motion-floor-measure.md): under Reduce
// Motion Go there is one dissolve from the photo to the sky (MOTION-READY-web.md lines 28 and 95, REQ-DSA-2.1). The
// flight's stars' canvas is opaque from its mount and the dome draws with no fade, so the photo cut to black and the sky
// cut in; the reveal now holds the flight's layers clear over the photo until their sky first draws, then brings them
// in on the record's 270 ms dissolve.

const layer = vi.hoisted(() => ({ props: null as null | { onSkyDome?: (drawn: boolean) => void; onStarsDrawn?: (drawn: boolean) => void } }));
// The layer's stand-in tells false for both as it leaves, as FlightStarsLayer and its dome do (their unmount cleanups)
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
vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  const { createElement: h } = await import('react');
  return { ...original, RealSkyLayer: () => h('div', { 'data-testid': 'real-sky' }) };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DISSOLVE = 'opacity var(--look-mo-dur-dissolve) var(--look-mo-ease-dissolve)';
const RIGEL = { name: 'Rigel', toStarLy: 1, fromEarthLy: 859.4 };

function rigelThere(reducedMotion: boolean): ObservationSession {
  const session = poseSession({ ...sample('plate_calibrated') } as ObservationSolution);
  const rigel = session.observationSolution!.findings.find((f) => f.title === 'Rigel')!;
  return { ...session, selectedFindingId: rigel.id, reducedMotion } as ObservationSession;
}

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  layer.props = null;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function show(reducedMotion: boolean, more: Partial<ComponentProps<typeof RevealPhoto>> = {}) {
  act(() => {
    root.render(
      createElement(RevealPhoto, {
        session: rigelThere(reducedMotion),
        onSelectFinding: () => {},
        onHome: () => {},
        viewportWidthPx: 1440,
        viewportHeightPx: 900,
        flight: RIGEL,
        ...more,
      })
    );
  });
}

const layers = () => document.querySelector<HTMLElement>('[data-testid="flight-layers"]');
const told = (which: 'onSkyDome' | 'onStarsDrawn', drawn: boolean) => act(() => layer.props?.[which]?.(drawn));

describe('Go there under Reduce Motion: one dissolve from the photo to the sky', () => {
  it('holds the flight\'s layers clear over the photo from the press until their sky draws', () => {
    show(true);
    expect(layers()).not.toBeNull();
    expect(layers()!.querySelector('[data-testid="flight-stars"]')).not.toBeNull();
    expect(layers()!.style.opacity).toBe('0');
    expect(layers()!.getAttribute('data-sky-in')).toBe('false');
  });

  it('brings them in on the record\'s dissolve at the dome\'s first draw', () => {
    show(true);
    told('onSkyDome', true);
    expect(layers()!.style.opacity).toBe('1');
    expect(layers()!.style.transition).toBe(DISSOLVE);
    expect(layers()!.getAttribute('data-sky-in')).toBe('true');
  });

  it('brings them in at the stars\' first draw where the dome has not drawn', () => {
    show(true);
    told('onStarsDrawn', true);
    expect(layers()!.style.opacity).toBe('1');
    expect(layers()!.style.transition).toBe(DISSOLVE);
  });

  it('dissolves from the clear state, the transition standing before the sky draws', () => {
    show(true);
    expect(layers()!.style.transition).toBe(DISSOLVE);
  });

  it('keeps the sky in while there when either layer later says it is not drawn', () => {
    show(true);
    told('onSkyDome', true);
    told('onSkyDome', false);
    told('onStarsDrawn', false);
    expect(layers()!.style.opacity).toBe('1');
  });

  it('starts clear again on the next Go there', () => {
    show(true);
    told('onStarsDrawn', true);
    told('onSkyDome', true);
    show(true, { flight: null });
    expect(layers()).toBeNull();
    show(true);
    expect(layers()!.style.opacity).toBe('0');
  });

  it('starts clear again when the layers come back after Original pixels, then dissolves in at their draw', () => {
    show(true);
    told('onSkyDome', true);
    show(true, { originalPixels: true });
    expect(layers()).toBeNull();
    show(true);
    expect(layers()!.style.opacity).toBe('0');
    told('onStarsDrawn', true);
    expect(layers()!.style.opacity).toBe('1');
  });

  it('never takes the pointer from the sky beneath it or the steering inside it', () => {
    show(true);
    expect(layers()!.style.pointerEvents).toBe('none');
    show(false);
    expect(layers()!.style.pointerEvents).toBe('none');
  });

  // goto-black-one: without Reduce Motion the box is clear until its sky is in too (gotoNoBlack.test.tsx), and nothing fades
  it('fades nothing without Reduce Motion: clear until the sky is in, then shown at once with no transition', () => {
    show(false);
    expect(layers()!.style.opacity).toBe('0');
    expect(layers()!.style.transition).toBe('');
    told('onSkyDome', true);
    expect(layers()!.style.opacity).toBe('');
    expect(layers()!.style.transition).toBe('');
  });
});
