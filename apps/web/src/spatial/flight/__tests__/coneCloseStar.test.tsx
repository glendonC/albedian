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
import { restPointPx } from '../heldStar.js';

// cone-close-star-one (SPATIAL's timed walk of main f37fed8ba, 1 Dec; the lead 00:42): back from the photo's view the
// flight began its hand-over's hold on the star from the arrival's hair, so its first frame drew the star as far from where
// it last stood as the flight had turned since the arrival (236 px on a slowed phone after an orbit at the floor, 35 px
// here at the floor's own slow orbit) and slid it back over the turn. It now starts from where the star was last drawn.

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

const starPx = () => (layer().getAttribute('data-star-px') ?? 'NaN,NaN').split(',').map(Number);
async function flyGap(gapMs: number) {
  now += gapMs;
  const due = [...frames.values()];
  frames.clear();
  await act(async () => {
    for (const cb of due) cb(now);
  });
}

describe('back from the photo\'s view the star stands where it was last drawn (cone-close-star-one)', () => {
  for (const [w, h, phone] of [[1440, 900, false], [390, 844, true]] as const)
    for (const gap of [1000 / 60, 133])
      it(`${phone ? 'phone' : 'laptop'}, the first frame after the close ${Math.round(gap)} ms: the star where it stood, and still there after`, async () => {
        const session = there();
        const tree = (cone: boolean) => createElement(FlightStarsLayer, { session, viewportWidthPx: w, viewportHeightPx: h, phone, openTiles, steering: false, autopilot: true, cone, onPressSky: () => {}, craft: null } as never);
        await act(async () => root.render(tree(false)));
        await act(async () => await new Promise((r) => setTimeout(r, 0)));
        await fly(TO_FLOOR);
        expect(layer().getAttribute('data-autopilot')).toBe('floor');
        const before = starPx();
        await act(async () => root.render(tree(true)));
        await fly(20);
        await act(async () => root.render(tree(false)));
        await flyGap(gap);
        const first = starPx();
        expect(Math.hypot(first[0]! - before[0]!, first[1]! - before[1]!)).toBeLessThan(1);
        for (let i = 0; i < 20; i++) {
          await flyGap(1000 / 60);
          const p = starPx();
          expect(Math.hypot(p[0]! - before[0]!, p[1]! - before[1]!)).toBeLessThan(2);
        }
      });

  it('phone: a star turned off its resting point by the keys stands where it was last drawn when the view closes, then the turn brings it home', async () => {
    const session = there();
    const tree = (cone: boolean) => createElement(FlightStarsLayer, { session, viewportWidthPx: 390, viewportHeightPx: 844, phone: true, openTiles, steering: false, autopilot: true, cone, onPressSky: () => {}, onTakeSteering: () => {}, craft: null } as never);
    await act(async () => root.render(tree(false)));
    await act(async () => await new Promise((r) => setTimeout(r, 0)));
    await fly(60);
    // the approach, away from the floor: the arrow keys turn, and a turn lets the star go from its resting point
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', key: 'ArrowLeft', bubbles: true, cancelable: true })); });
    await fly(30);
    act(() => { window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft', key: 'ArrowLeft', bubbles: true, cancelable: true })); });
    await fly(5);
    const rest = restPointPx(390, 844, true);
    const before = starPx();
    expect(Math.hypot(before[0]! - rest[0], before[1]! - rest[1])).toBeGreaterThan(20);
    await act(async () => root.render(tree(true)));
    await fly(20);
    await act(async () => root.render(tree(false)));
    await flyGap(133);
    const first = starPx();
    // the first frame (133 ms) moves it only as far as the turn home takes it in that time: no more than the next 133 ms
    const firstMove = Math.hypot(first[0]! - before[0]!, first[1]! - before[1]!);
    // then home over the hand-over's turn, no frame a leap
    let prev = first;
    let next133 = 0;
    for (let i = 0; i < 120; i++) {
      await flyGap(1000 / 60);
      const p = starPx();
      const step = Math.hypot(p[0]! - prev[0]!, p[1]! - prev[1]!);
      if (i < 8) next133 += step;
      expect(step).toBeLessThan(20);
      prev = p;
    }
    expect(firstMove).toBeLessThan(next133 + 1);
    expect(Math.hypot(prev[0]! - rest[0], prev[1]! - rest[1])).toBeLessThan(2);
  });
});
