// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { raDecToUnitVector } from '@albedian/camera-rig';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { FlightStarsLayer, type OpenFlightTiles } from '../FlightStarsLayer.js';
import { GO_THERE_APPROACH_S } from '../nearStar.js';
import { STEER_START_SPEED_PC_S } from '../steering.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

// cone-keep-place-one (SPATIAL's walk of the flight, 30 Nov, break four): Sample photo's view and back lost the place: the
// flight's loop ended as the photo's view opened and began again from the hand-over place, a light year out, when it
// closed (on the phone at the star's floor, a light year back in one frame; in free flight 76.8 ly from Earth back to 19.3
// and the speed set back). Now the flight flies on from where it stood, and free flight keeps the speed set.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function there(): ObservationSession {
  const base = createSyntheticCalibratedSession();
  const session = { ...base, sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 1920, height: 1080, durationMs: 0 }, spatialView: { ...base.spatialView, mode: 'source_2d' } } as ObservationSession;
  const star = session.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc)!;
  const gone = dispatchAlbedianAction(session, { type: 'space.enter', requestId: 'go', expectedViewRevision: session.viewRevision, findingId: star.id, distancePolicy: 'measured_or_estimated' } as never).session;
  return { ...gone, spatialView: { ...gone.spatialView, transitionPhase: 'at_space', transitionProgress: 1 } } as ObservationSession;
}

function quietGl(): unknown {
  let n = 0;
  return new Proxy({}, {
    get: (_t, key) => {
      if (key === 'getShaderParameter' || key === 'getProgramParameter') return () => true;
      if (key === 'isContextLost') return () => false;
      if (key === 'getUniformLocation') return () => ({ id: ++n });
      if (key === 'getAttribLocation') return () => 0;
      if (typeof key === 'string' && /^create/.test(key)) return () => ({ id: ++n });
      if (typeof key === 'string' && /^[A-Z_0-9]+$/.test(key)) return 1;
      return () => {};
    },
  });
}

const elsewhere: CatalogStarCoreTile = {
  layer: 0, order: 0, pix: 1, count: 1, positionBits: 32, directions: new Float32Array(raDecToUnitVector(200, -40)),
  magnitude: new Float32Array([3]), colorIndex: new Float32Array([0.5]), distancePc: new Float32Array([50]), flags: new Uint8Array([1]), byteLength: 0,
};
const openTiles: OpenFlightTiles = async (onTile) => {
  onTile(elsewhere);
  return { setView: () => {}, dispose: () => {} };
};

let container: HTMLDivElement;
let root: Root;
let frames: Map<number, FrameRequestCallback>;
let frameId = 0;
let now = 10_000;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  frames = new Map();
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    frames.delete(id);
  });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(quietGl() as never);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

const layer = () => container.querySelector('[data-testid="flight-stars"]')!;
const near = () => layer().getAttribute('data-near')!.split(' ').map(Number);
/** The camera's place (the last three of the layer's data-near before the orbit rate) and the speed set (its fourth). */
const place = (): [number, number, number] => {
  const n = near();
  return [n[4]!, n[5]!, n[6]!];
};
const setSpeed = () => near()[3]!;
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

async function fly(n: number) {
  for (let r = 0; r < n; r++) {
    now += 1000 / 60;
    const due = [...frames.values()];
    frames.clear();
    await act(async () => {
      for (const cb of due) cb(now);
    });
  }
}

const TO_FLOOR = Math.ceil((GO_THERE_APPROACH_S + 1) * 60);

describe('Sample photo\'s view and back keeps the flight\'s place (cone-keep-place-one)', () => {
  for (const [w, h, phone] of [[1440, 900, false], [390, 844, true]] as const) {
    it(`${phone ? 'phone' : 'laptop'}: at the star's floor on its own, the photo's view opened and closed, the flight stands where it stood`, async () => {
      const session = there();
      const tree = (cone: boolean) => createElement(FlightStarsLayer, { session, viewportWidthPx: w, viewportHeightPx: h, phone, openTiles, steering: false, autopilot: true, cone, onPressSky: () => {}, craft: null } as never);
      await act(async () => root.render(tree(false)));
      await act(async () => await new Promise((r) => setTimeout(r, 0)));
      await fly(TO_FLOOR);
      expect(layer().getAttribute('data-autopilot')).toBe('floor');
      const before = place();
      const toStar = near()[0]!;
      await act(async () => root.render(tree(true)));
      await fly(20);
      await act(async () => root.render(tree(false)));
      await fly(2);
      const after = place();
      // a frame or two of the floor's own slow orbit at most, never the light year back to the hand-over place
      expect(dist(after, before) / toStar).toBeLessThan(0.05);
      expect(near()[0]! / toStar).toBeCloseTo(1, 3);
      expect(layer().getAttribute('data-autopilot')).toBe('floor');
    });
  }

  it('in free flight the photo\'s view keeps the place and the speed the person set', async () => {
    const session = there();
    const tree = (cone: boolean) => createElement(FlightStarsLayer, { session, viewportWidthPx: 1440, viewportHeightPx: 900, phone: false, openTiles, steering: true, freeFlight: true, autopilot: true, cone, onPressSky: () => {}, craft: null } as never);
    await act(async () => root.render(tree(false)));
    await act(async () => await new Promise((r) => setTimeout(r, 0)));
    await fly(10);
    // W held two seconds: the speed set doubles each second held
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w' })));
    await fly(120);
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w' })));
    await fly(2);
    const speedBefore = setSpeed();
    expect(speedBefore).toBeGreaterThan(STEER_START_SPEED_PC_S * 3);
    const before = place();
    await act(async () => root.render(tree(true)));
    await fly(20);
    await act(async () => root.render(tree(false)));
    await fly(1);
    expect(setSpeed()).toBeCloseTo(speedBefore, 9);
    // one frame flown on at the speed set, not back where free flight began
    expect(dist(place(), before)).toBeLessThan(speedBefore * 0.05);
  });
});
