// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { raDecToUnitVector } from '@albedian/camera-rig';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { FlightStarsLayer, type OpenFlightTiles } from '../FlightStarsLayer.js';
import { flightCameraOf } from '../flightFrame.js';
import { STEER_START_SPEED_PC_S } from '../steering.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

// speed-line-whole-one (MOTION's stack-measure.md item 2, F4a; the lead's queue of 29 Nov): the laptop's speed line never
// shows the set speed for a frame: the layer's first report tells the speed its first step flies (the approach's pace,
// nothing while it holds for the row), as every later report does.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function there(moving: boolean): ObservationSession {
  const base = createSyntheticCalibratedSession();
  const session = { ...base, sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 1920, height: 1080, durationMs: 0 }, spatialView: { ...base.spatialView, mode: 'source_2d' } } as ObservationSession;
  const star = session.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc)!;
  const gone = dispatchAlbedianAction(session, { type: 'space.enter', requestId: 'go', expectedViewRevision: session.viewRevision, findingId: star.id, distancePolicy: 'measured_or_estimated' } as never).session;
  return { ...gone, spatialView: { ...gone.spatialView, transitionPhase: moving ? 'transitioning' : 'at_space', transitionProgress: moving ? 0.5 : 1 } } as ObservationSession;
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

/** The star flown to's own row (as starRowInTime.test.tsx places it), as bright as Rigel. */
function theRow(w: number, h: number): CatalogStarCoreTile {
  const ref = flightCameraOf(there(false), w, h)!.referencePc;
  const d = Math.hypot(ref[0], ref[1], ref[2]);
  const u = [ref[0] / d, ref[1] / d, ref[2] / d];
  const p = Math.abs(u[2]!) < 0.9 ? [-u[1]!, u[0]!, 0] : [0, -u[2]!, u[1]!];
  const pn = Math.hypot(p[0]!, p[1]!, p[2]!);
  const directions = new Float32Array([u[0]! + (1e-4 * p[0]!) / pn, u[1]! + (1e-4 * p[1]!) / pn, u[2]! + (1e-4 * p[2]!) / pn]);
  return { ...elsewhere, pix: 2, directions, distancePc: new Float32Array([d * 1.01]), magnitude: new Float32Array([0.13]) };
}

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

const layer = () => container.querySelector('[data-testid="flight-stars"]')!;
async function fly(n: number) {
  for (let r = 0; r < n; r++) {
    now += 1000 / 60;
    const due = frames.splice(0);
    await act(async () => {
      for (const cb of due) cb(now);
    });
  }
}

type Report = { toStarPc: number; speedPcPerS: number } | null;

async function go(opts: { rowNow: boolean }) {
  const row = theRow(1440, 900);
  const openTiles: OpenFlightTiles = async (onTile) => {
    onTile(opts.rowNow ? row : elsewhere);
    return { setView: () => {}, dispose: () => {}, loadFirst: () => (opts.rowNow ? Promise.resolve() : new Promise<void>(() => {})) };
  };
  const reports: NonNullable<Report>[] = [];
  const tree = (moving: boolean) =>
    createElement(FlightStarsLayer, { session: there(moving), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, steering: false, onPressSky: () => {}, onSteer: (r: Report) => r && reports.push(r) } as never);
  await act(async () => root.render(tree(true)));
  await act(async () => root.render(tree(false)));
  return reports;
}

describe('the speed line never shows the set speed for a frame (speed-line-whole-one)', () => {
  it('the first report on its own tells the approach\'s pace, the speed its first step flies, not the set speed', async () => {
    const reports = await go({ rowNow: true });
    expect(reports.length).toBeGreaterThan(0);
    const told = reports[0]!.speedPcPerS;
    await fly(1);
    const paced = Number(layer().getAttribute('data-near')!.split(' ')[2]);
    expect(Math.abs(paced / STEER_START_SPEED_PC_S - 1)).toBeGreaterThan(0.01);
    expect(Math.abs(told / paced - 1)).toBeLessThan(0.01);
  });

  it('holding at its rest for the row: the first report tells nothing flown, as the hold flies', async () => {
    const reports = await go({ rowNow: false });
    expect(reports[0]!.speedPcPerS).toBe(0);
  });});
