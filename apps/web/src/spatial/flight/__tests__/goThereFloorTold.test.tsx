// @vitest-environment jsdom
// go-there-through-one (F3): the page hears that the flight stands at the floor even where no number it shows changes
// as it comes there (the rest hint stands on it). Here the speed line is held to one string, so only the distances' three
// figures and the floor itself can change what the page is told; the distances' figures stop changing in the floor's
// last thousandth.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { raDecToUnitVector } from '@albedian/camera-rig';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

vi.mock('../steering.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('../steering.js')>()), steeringSpeedLine: () => 'one speed line' }));

import { FlightStarsLayer, type OpenFlightTiles } from '../FlightStarsLayer.js';
import { HOVER_WITHIN_FLOORS } from '../nearStar.js';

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

let container: HTMLDivElement;
let root: Root;
let frames: FrameRequestCallback[];
let now = 10_000;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  frames = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    frames.push(cb);
    return frames.length;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(quietGl() as never);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe('the floor told to the page (go-there-through-one F3)', () => {
  it('comes with the flight at the floor though no number shown changes there', async () => {
    const reports: ({ atFloor: boolean | null; toStarPc: number } | null)[] = [];
    const openTiles: OpenFlightTiles = async (onTile) => {
      onTile(elsewhere);
      return { setView: () => {}, dispose: () => {} };
    };
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(), viewportWidthPx: 390, viewportHeightPx: 844, phone: true, openTiles, autopilot: true, onPressSky: () => {}, onSteer: (r) => reports.push(r) })));
    for (let f = 0; f < 30 * 60; f++) {
      now += 1000 / 60;
      const due = frames.splice(0);
      await act(async () => {
        for (const cb of due) cb(now);
      });
    }
    const layer = container.querySelector('[data-testid="flight-stars"]')!;
    const [d, floor] = layer.getAttribute('data-near')!.split(' ').map(Number);
    expect(d! / floor!).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
    const told = reports.filter((r): r is NonNullable<typeof r> => r !== null);
    expect(told.at(-1)!.atFloor).toBe(true);
    expect(told.filter((r) => r.atFloor)).toHaveLength(1);
  }, 30_000);
});
