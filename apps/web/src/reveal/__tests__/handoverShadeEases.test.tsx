// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession, ObservationSolution } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { phoneRealSkyShade, phoneThereScrim, realSkyShade, realSkyShadeImage, realSkyShadeMask, registerRealSkyShadeLeft } from '../RealSkyLayer.js';
import { REAL_SKY_FADE_MS, RevealPhoto } from '../RevealPhoto.js';

// handover-shade-eases-one (LEAD ANSWER 30 Nov 12:09, on LOOK's frames at the film's size): when the flight takes the
// sky from Real sky, Real sky left with its shade in the commit that mounted the dome, so the window's sides stepped
// brighter in one frame (the middle half did not move). The shade Real sky last showed is now held over the flight's
// dome in that same commit and leaves over the view's own dissolve.

type Steered = { fromEarthPc: number; toStarPc: number; speedPcPerS: number; atFloor: boolean | null };
type SkyProps = ComponentProps<typeof import('../RealSkyLayer.js').RealSkyLayer>;
const layer = vi.hoisted(() => ({ props: null as null | { onSkyDome?: (drawn: boolean) => void; onStarsDrawn?: (drawn: boolean) => void; onSteer?: (s: Steered | null) => void; onTakeSteering?: () => void } }));
const sky = vi.hoisted(() => ({ props: null as null | SkyProps }));
// The flight's stand-in tells no steered numbers at its mount, as the real layer's first steer effect does
vi.mock('../../spatial/flight/FlightStarsLayer.js', async () => {
  const { createElement: h, useEffect } = await import('react');
  return {
    FlightStarsLayer: (props: { onSkyDome?: (drawn: boolean) => void; onStarsDrawn?: (drawn: boolean) => void; onSteer?: (s: Steered | null) => void }) => {
      layer.props = props;
      useEffect(() => {
        props.onSteer?.(null);
        return () => {
          props.onSkyDome?.(false);
          props.onStarsDrawn?.(false);
        };
      }, []);
      return h('div', { 'data-testid': 'flight-stars' });
    },
  };
});
// Real sky's stand-in tells false as it leaves, as RealSkyLayer does, and keeps the props it was last drawn with
vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  const { createElement: h, useEffect } = await import('react');
  return {
    ...original,
    RealSkyLayer: (props: SkyProps) => {
      sky.props = props;
      useEffect(() => () => props.onDrawn?.(false), []);
      return h('div', { 'data-testid': 'real-sky' });
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RIGEL = { name: 'Rigel', toStarLy: 1, fromEarthLy: 859.4 };
const FLYING: Steered = { fromEarthPc: 26.3, toStarPc: 0.3, speedPcPerS: 0.2, atFloor: false };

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

function show(more: Partial<ComponentProps<typeof RevealPhoto>> = {}) {
  act(() => {
    root.render(createElement(RevealPhoto, { session: rigel(), onSelectFinding: () => {}, onHome: () => {}, viewportWidthPx: 1440, viewportHeightPx: 900, realSky: false, flight: RIGEL, ...more }));
  });
}
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const box = () => document.querySelector<HTMLElement>('[data-testid="flight-layers"]');
const leaving = () => box()?.classList.contains('is-shade-leaving') ?? false;
const mask = () => box()?.style.getPropertyValue('--real-sky-shade-mask') ?? '';
// Real sky there, drawn and its own fade done: its shade on screen
function realSkyThere(more: Partial<ComponentProps<typeof RevealPhoto>> = {}) {
  show(more);
  act(() => sky.props?.onDrawn?.(true));
  act(() => sky.props?.onGlowDrawn?.(true));
  pass(REAL_SKY_FADE_MS);
}
// The shade Real sky's layer drew with the props it was last given
const shadeDrawn = (p: SkyProps) => realSkyShadeImage({ rect: p.rect!, viewportWidthPx: p.viewportWidthPx, viewportHeightPx: p.viewportHeightPx, phone: p.phone, there: p.there, readoutTopPx: p.readoutTopPx });

describe('Go there: Real sky\'s shade leaves over the flight\'s opening', () => {
  it('holds the shade Real sky showed over the flight in the commit Real sky leaves for the flight flying on its own', () => {
    realSkyThere();
    expect(leaving()).toBe(false);
    const last = sky.props!;
    expect(last.rect).not.toBeNull();
    act(() => layer.props?.onSteer?.(FLYING));
    expect(document.querySelector('[data-testid="real-sky"]')).toBeNull();
    expect(leaving()).toBe(true);
    expect(mask()).toBe(realSkyShadeMask(shadeDrawn(last)));
    expect(mask()).toBe(realSkyShadeMask(realSkyShade(last.rect!, 1440)));
  });

  it('lets it go once the view\'s own dissolve is over, and not before', () => {
    realSkyThere();
    act(() => layer.props?.onSteer?.(FLYING));
    pass(REAL_SKY_FADE_MS);
    expect(leaving()).toBe(true);
    pass(100);
    expect(leaving()).toBe(false);
    expect(mask()).toBe('');
  });

  it('holds it too when the person takes the steering at Real sky', () => {
    realSkyThere();
    act(() => layer.props?.onTakeSteering?.());
    expect(document.querySelector('[data-testid="real-sky"]')).toBeNull();
    expect(leaving()).toBe(true);
  });

  it('holds nothing where Real sky had not shown its shade', () => {
    show();
    act(() => layer.props?.onSteer?.(FLYING));
    expect(document.querySelector('[data-testid="real-sky"]')).toBeNull();
    expect(leaving()).toBe(false);
  });

  it('holds it once a flight: steering after flying on its own starts nothing new', () => {
    realSkyThere();
    act(() => layer.props?.onSteer?.(FLYING));
    pass(REAL_SKY_FADE_MS + 100);
    act(() => layer.props?.onTakeSteering?.());
    expect(leaving()).toBe(false);
  });

  it('holds it again on the next Go there, from the shade Real sky shows then', () => {
    realSkyThere();
    act(() => layer.props?.onSteer?.(FLYING));
    pass(REAL_SKY_FADE_MS + 100);
    show({ flight: null });
    pass(REAL_SKY_FADE_MS);
    realSkyThere();
    act(() => layer.props?.onSteer?.(FLYING));
    expect(leaving()).toBe(true);
  });
});

describe('Real sky\'s shade, one drawing for its layer and the leave', () => {
  const rect = { leftPx: 400, topPx: 0, widthPx: 640, heightPx: 900 } as Parameters<typeof realSkyShade>[0];

  it('is the side columns on the laptop and the bands or There\'s scrim on the phone, as Real sky drew them', () => {
    expect(realSkyShadeImage({ rect, viewportWidthPx: 1440, viewportHeightPx: 900 })).toBe(realSkyShade(rect, 1440));
    expect(realSkyShadeImage({ rect, viewportWidthPx: 390, viewportHeightPx: 844, phone: true })).toBe(phoneRealSkyShade(844, { there: false }));
    expect(realSkyShadeImage({ rect, viewportWidthPx: 390, viewportHeightPx: 844, phone: true, there: true })).toBe(phoneRealSkyShade(844, { there: true }));
    expect(realSkyShadeImage({ rect, viewportWidthPx: 390, viewportHeightPx: 844, phone: true, there: true, readoutTopPx: 600 })).toBe(phoneThereScrim(844, 600));
  });

  it('as a mask, shows the dome at 1 less the shade\'s black times the share left, at the same stops', () => {
    const shade = realSkyShade(rect, 1440);
    const asMask = realSkyShadeMask(shade);
    expect(asMask).toBe(
      'linear-gradient(to right, rgba(0, 0, 0, calc(1 - 0.74 * var(--real-sky-shade-left, 0))) 0px, rgba(0, 0, 0, calc(1 - 0.5 * var(--real-sky-shade-left, 0))) 318px, rgba(0, 0, 0, calc(1 - 0 * var(--real-sky-shade-left, 0))) 400px, rgba(0, 0, 0, calc(1 - 0 * var(--real-sky-shade-left, 0))) 1040px, rgba(0, 0, 0, calc(1 - 0.5 * var(--real-sky-shade-left, 0))) 1122px, rgba(0, 0, 0, calc(1 - 0.74 * var(--real-sky-shade-left, 0))) 1440px)'
    );
    expect(asMask.match(/rgba/g)).toHaveLength(shade.match(/rgba/g)!.length);
  });

  it('registers the share left as a number where the browser can, so the leave eases it, and asks nothing twice of it', () => {
    const registerProperty = vi.fn().mockImplementationOnce(() => {}).mockImplementationOnce(() => {
      throw new Error('InvalidModificationError');
    });
    vi.stubGlobal('CSS', { registerProperty });
    registerRealSkyShadeLeft();
    expect(registerProperty).toHaveBeenCalledWith({ name: '--real-sky-shade-left', syntax: '<number>', inherits: false, initialValue: '0' });
    expect(() => registerRealSkyShadeLeft()).not.toThrow();
    vi.stubGlobal('CSS', undefined);
    expect(() => registerRealSkyShadeLeft()).not.toThrow();
    vi.unstubAllGlobals();
  });
});
