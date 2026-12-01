// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { raDecToUnitVector } from '@albedian/camera-rig';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { FlightStarsLayer, type OpenFlightTiles } from '../FlightStarsLayer.js';
import { AU_PC, DEPARTURE_TAU_S, GO_THERE_APPROACH_S } from '../nearStar.js';
import { STEER_START_SPEED_PC_S } from '../steering.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';
import { flightCameraOf } from '../flightFrame.js';

// fly-own-departure-one (the film's find, LOOK's measure on main 943fa2458; the lead 1 Dec 01:15): at Fly on your own the
// camera left the hover at the steering's start speed, 1 ly a second from its first frame, along the craft's heading,
// which points at the star: from 3 au it passed through the star in one frame and the star and its glare vanished at
// once. Now it turns off the star's line holding its place, then takes up speed as the approach slowed into the hover.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function there(reduced = false): ObservationSession {
  const base = createSyntheticCalibratedSession();
  const session = { ...base, reducedMotion: reduced, sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 1920, height: 1080, durationMs: 0 }, spatialView: { ...base.spatialView, mode: 'source_2d' } } as ObservationSession;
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


describe('Fly on your own from the hover never flies through the star (fly-own-departure-one)', () => {
  for (const [w, h, phone] of [[1440, 900, false], [390, 844, true]] as const)
    for (const reduced of [false, true])
      it(`${phone ? 'phone' : 'laptop'}${reduced ? ', Reduce Motion' : ''}: the camera never comes nearer the star than the hover, and leaves it with no leap`, async () => {
        const session = there(reduced);
        const starPc = flightCameraOf(session, w, h)!.referencePc;
        const tree = (free: boolean) => createElement(FlightStarsLayer, { session, viewportWidthPx: w, viewportHeightPx: h, phone, openTiles, steering: free, freeFlight: free, autopilot: true, onPressSky: () => {}, craft: null } as never);
        await act(async () => root.render(tree(false)));
        await act(async () => await new Promise((r) => setTimeout(r, 0)));
        await fly(TO_FLOOR);
        expect(layer().getAttribute('data-autopilot')).toBe('floor');
        const hover = dist(place(), starPc);
        // (the star the flight hovers by is the place flown to: the camera's distance from it is the hover's)
        expect(near()[0]! / hover).toBeCloseTo(1, 4);
        await act(async () => root.render(tree(true)));
        const away: number[] = [];
        for (let i = 0; i < 240; i++) {
          await fly(1);
          away.push(dist(place(), starPc));
        }
        // never nearer the star than the hover: no straight path through it
        expect(Math.min(...away) / hover).toBeGreaterThan(1 - 1e-6);
        // and it leaves: four seconds on it stands far beyond the hover
        expect(away.at(-1)! / hover).toBeGreaterThan(10);
        // no leap: each frame the distance grows by no more than a share of itself (the approach's own e-fold, mirrored),
        // except under Reduce Motion, where the speed is taken at once (square to the star, so still never nearer)
        if (!reduced) for (let i = 1; i < away.length; i++) expect(away[i]! / away[i - 1]!).toBeLessThan(1.25);
        // it holds its place while it turns off the line (the hand-over's three quarters of a second), or under Reduce
        // Motion takes its turn and its speed at once
        if (!reduced) for (let i = 0; i < 30; i++) expect(Math.abs(away[i]! / hover - 1)).toBeLessThan(1e-6);
        else expect(away[0]! / hover).toBeGreaterThan(10);
        // the lead's ruling (01:26): the start speed reached within about one and a half seconds of the turn's end (its 45
        // frames): its take-up is the distance over DEPARTURE_TAU_S, square to the star so the distance grows as the hover times
        // cosh(t / tau): it reaches the start speed tau acosh(tau v / hover) after
        // the turn, and from then each frame flies the start speed's sixtieth of a second
        if (!reduced) {
          const takeUpS = DEPARTURE_TAU_S * Math.acosh((DEPARTURE_TAU_S * STEER_START_SPEED_PC_S) / hover);
          const k = 45 + Math.ceil(takeUpS * 60) + 3;
          expect(k).toBeLessThan(away.length);
          expect((away[k]! - away[k - 1]!) / (STEER_START_SPEED_PC_S / 60)).toBeGreaterThan(0.9);
        }
      });

  it('a key pressed in the turn steers at once: the camera leaves its place without waiting for the turn', async () => {
    const session = there();
    const starPc = flightCameraOf(session, 1440, 900)!.referencePc;
    const tree = (free: boolean) => createElement(FlightStarsLayer, { session, viewportWidthPx: 1440, viewportHeightPx: 900, phone: false, openTiles, steering: free, freeFlight: free, autopilot: true, onPressSky: () => {}, craft: null } as never);
    await act(async () => root.render(tree(false)));
    await act(async () => await new Promise((r) => setTimeout(r, 0)));
    await fly(TO_FLOOR);
    const hover = dist(place(), starPc);
    await act(async () => root.render(tree(true)));
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', key: 'ArrowLeft', bubbles: true, cancelable: true })); });
    await fly(10);
    act(() => { window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft', key: 'ArrowLeft', bubbles: true, cancelable: true })); });
    expect(Math.abs(dist(place(), starPc) / hover - 1)).toBeGreaterThan(1e-3);
  });

  it('from the sample\'s 3.24 au hover the start speed comes about one and a half seconds after the turn\'s end (the lead\'s ruling, MOTION\'s figure)', () => {
    const hover = 3.24 * AU_PC;
    // (square to the star the distance grows as a cosh: 1.59 s at MOTION's 0.18 s, where a path straight out would take 1.48 s)
    expect(DEPARTURE_TAU_S * Math.acosh((DEPARTURE_TAU_S * STEER_START_SPEED_PC_S) / hover)).toBeLessThan(1.6);
  });
});
