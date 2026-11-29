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
import { APPROACH_ORBIT_EASE_S, approachOrbitWeight, floorOrbitRadPerS } from '../floorAlive.js';
import { restPointPx } from '../heldStar.js';
import { HANDOVER_SECONDS, nearStarFloorPc } from '../nearStar.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

// approach-orbit-one (MOTION's numbers, .lead/kiro/inbox/done/MOTION-approach-orbit-NOTE.md; DECIDED-BY-LEAD 29 Nov 05:32
// with UIUX-flight-READY.md F5): from the hand-over to the person's first input the camera goes round the star at the
// floor's own rate (floorOrbitRadPerS, 4 percent of the width a second), eased in from nothing over the first half
// second as the camera flight's own motion dies, then steady through the approach, the brake and the floor, the look
// and the distance the flight's own; nothing slides under Reduce Motion; the speed line counts the orbit's distance with
// the approach's (F4).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function there(reduced: boolean, moving: boolean): ObservationSession {
  const base = createSyntheticCalibratedSession();
  const session = { ...base, reducedMotion: reduced, sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 1920, height: 1080, durationMs: 0 }, spatialView: { ...base.spatialView, mode: 'source_2d' } } as ObservationSession;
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

/** The star flown to's own row (as starRowInTime.test.tsx places it), as bright as Rigel, and where it stands. */
function theRow(w: number, h: number) {
  const ref = flightCameraOf(there(false, false), w, h)!.referencePc;
  const d = Math.hypot(ref[0], ref[1], ref[2]);
  const u = [ref[0] / d, ref[1] / d, ref[2] / d];
  const p = Math.abs(u[2]!) < 0.9 ? [-u[1]!, u[0]!, 0] : [0, -u[2]!, u[1]!];
  const pn = Math.hypot(p[0]!, p[1]!, p[2]!);
  const directions = new Float32Array([u[0]! + (1e-4 * p[0]!) / pn, u[1]! + (1e-4 * p[1]!) / pn, u[2]! + (1e-4 * p[2]!) / pn]);
  const tile: CatalogStarCoreTile = { ...elsewhere, pix: 2, directions, distancePc: new Float32Array([d * 1.01]), magnitude: new Float32Array([0.13]) };
  const dn = Math.hypot(directions[0]!, directions[1]!, directions[2]!);
  const starPc = [0, 1, 2].map((i) => (directions[i]! / dn) * tile.distancePc[0]!);
  return { tile, floorPc: nearStarFloorPc({ earthPc: tile.distancePc[0]!, magnitude: 0.13 }), starPc };
}

/** The floor's own orbit rate at this size, as the layer reckons it (floorAliveLayer.test.tsx's way). */
function floorRate(w: number, h: number): number {
  const cam = flightCameraOf(there(false, false), w, h)!;
  const pxPerRad = Math.hypot(cam.storedToScreen[0]!, cam.storedToScreen[3]!) / ((cam.wcs.scaleDegPerPx * Math.PI) / 180);
  return floorOrbitRadPerS(w, pxPerRad);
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
const nearOf = () => layer().getAttribute('data-near')!.split(' ').map(Number);
const at = (): number[] => nearOf().slice(4, 7);
const starPx = () => layer().getAttribute('data-star-px')!.split(',').map(Number);
const sub = (a: number[], b: number[]) => a.map((v, i) => v - b[i]!);
const angle = (a: number[], b: number[]) => {
  const dot = a.reduce((n, v, i) => n + v * b[i]!, 0);
  return Math.acos(Math.max(-1, Math.min(1, dot / (Math.hypot(...a) * Math.hypot(...b)))));
};

async function fly(n: number, each?: () => void) {
  for (let r = 0; r < n; r++) {
    now += 1000 / 60;
    const due = frames.splice(0);
    await act(async () => {
      for (const cb of due) cb(now);
    });
    each?.();
  }
}

type Report = { toStarPc: number; speedPcPerS: number; atFloor?: boolean | null } | null;

/** Go there with the star's row in hand as the flight begins; each frame's step round the star, from the first. */
async function goThere(opts: { reduced?: boolean; w?: number; h?: number; phone?: boolean } = {}) {
  const w = opts.w ?? 1440;
  const h = opts.h ?? 900;
  const row = theRow(w, h);
  const openTiles: OpenFlightTiles = async (onTile) => {
    onTile(row.tile);
    return { setView: () => {}, dispose: () => {}, loadFirst: () => Promise.resolve() };
  };
  const reports: Report[] = [];
  const takes = vi.fn();
  const tree = (moving: boolean, steering = false) =>
    createElement(FlightStarsLayer, { session: there(opts.reduced ?? false, moving), viewportWidthPx: w, viewportHeightPx: h, phone: opts.phone ?? false, openTiles, autopilot: true, steering, onPressSky: () => {}, onTakeSteering: takes, onSteer: (r: Report) => reports.push(r) } as never);
  await act(async () => root.render(tree(true)));
  await act(async () => root.render(tree(false)));
  const steps: { t: number; step: number; over: number; mode: string | null; orbit: number }[] = [];
  let was: number[] | null = null;
  let t = 0;
  const watch = async (n: number, each?: () => void) =>
    fly(n, () => {
      t += 1 / 60;
      const off = sub(at(), row.starPc);
      steps.push({ t, step: was ? angle(was, off) : Number.NaN, over: Math.hypot(...off) / row.floorPc, mode: layer().getAttribute('data-autopilot'), orbit: nearOf()[7] ?? Number.NaN });
      was = off;
      each?.();
    });
  return { ...row, reports, takes, tree, steps, watch, rate: floorRate(w, h), rest: restPointPx(w, h, opts.phone ?? false) };
}

describe('the ease by MOTION\'s number', () => {
  it('rises in a straight line from nothing to the whole rate over half a second, and holds there', () => {
    expect(APPROACH_ORBIT_EASE_S).toBe(0.5);
    expect(approachOrbitWeight(-1)).toBe(0);
    expect(approachOrbitWeight(0)).toBe(0);
    expect(approachOrbitWeight(0.125)).toBeCloseTo(0.25, 12);
    expect(approachOrbitWeight(0.25)).toBeCloseTo(0.5, 12);
    expect(approachOrbitWeight(0.5)).toBe(1);
    expect(approachOrbitWeight(30)).toBe(1);
  });
});

describe('from the hand-over the camera goes round the star at the floor\'s own rate (approach-orbit-one)', () => {
  for (const size of [{ name: 'laptop', w: 1440, h: 900, phone: false }, { name: 'phone', w: 390, h: 844, phone: true }] as const) {
    it(`${size.name}: eased in from nothing over the first half second, then steady through the approach, the brake and the floor`, async () => {
      const { steps, watch, rate } = await goThere(size);
      await watch(16 * 60);
      const step = rate / 60;
      // The ease, by the orbit's own rate as the layer applies it (data-near's eighth field: the hand-over's turn moves
      // the camera round the star too in its first 0.75 s): the rate times the share of the half second gone, linear
      const easing = steps.filter((s) => s.t <= APPROACH_ORBIT_EASE_S + 0.1);
      expect(easing.length).toBeGreaterThan(30);
      for (const s of easing) expect(Math.abs(s.orbit / rate - Math.min(1, s.t / APPROACH_ORBIT_EASE_S))).toBeLessThan(0.04);
      // Then, the hand-over made, the camera truly goes round at the one rate, with no change at the brake or the floor
      const steady = steps.filter((s) => s.t >= HANDOVER_SECONDS + 0.1);
      for (const s of steps.filter((x) => x.t >= APPROACH_ORBIT_EASE_S + 2 / 60)) expect(s.orbit / rate).toBeCloseTo(1, 6);
      expect(steady.some((s) => s.mode === 'approach')).toBe(true);
      expect(steady.some((s) => s.mode === 'floor')).toBe(true);
      for (const s of steady) expect(s.step / step).toBeCloseTo(1, 2);
    }, 30_000);
  }

  it('keeps the star at its resting place and the floor its distance while it goes round', async () => {
    const { steps, watch, rest } = await goThere();
    // (the hand-over turns the star to its resting place over its first second)
    await watch(90);
    let far = 0;
    await watch(15 * 60, () => {
      far = Math.max(far, Math.hypot(starPx()[0]! - rest[0], starPx()[1]! - rest[1]));
    });
    expect(far).toBeLessThan(2);
    const atFloor = steps.filter((s) => s.mode === 'floor');
    expect(atFloor.length).toBeGreaterThan(60);
    for (const s of atFloor) expect(s.over).toBeGreaterThan(1 - 1e-6);
  }, 30_000);

  it('the speed told in the approach counts the orbit\'s distance with the approach\'s (F4)', async () => {
    const { reports, watch } = await goThere();
    // Each report the layer gives in a frame (it tells in the frame's own draw) against that frame's distance flown
    const pairs: { told: number; flown: number; mode: string | null }[] = [];
    await watch(1);
    let was = at();
    let heard = reports.length;
    await watch(8 * 60, () => {
      const now = at();
      const flown = Math.hypot(...sub(now, was)) * 60;
      was = now;
      if (reports.length > heard && reports.at(-1)) pairs.push({ told: reports.at(-1)!.speedPcPerS, flown, mode: layer().getAttribute('data-autopilot') });
      heard = reports.length;
    });
    const approach = pairs.filter((p) => p.mode === 'approach').slice(2);
    expect(approach.length).toBeGreaterThan(10);
    for (const p of approach) expect(Math.abs(p.told / p.flown - 1)).toBeLessThan(1e-6);
  }, 30_000);

  it('nothing goes round under Reduce Motion', async () => {
    const { steps, watch } = await goThere({ reduced: true });
    await watch(3 * 60);
    for (const s of steps.filter((x) => Number.isFinite(x.step))) expect(s.step).toBeLessThan(1e-12);
  });

  it('a take stops it at once; given back, it eases in again from nothing over the half second', async () => {
    const { steps, watch, rate, tree, takes } = await goThere();
    await watch(2 * 60);
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', key: 's' })));
    expect(takes).toHaveBeenCalledTimes(1);
    await act(async () => root.render(tree(false, true)));
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyS', key: 's' })));
    const taken = steps.length;
    await watch(30);
    // Steering: no orbit of its own (S turns nothing), from the take's own frame
    for (const s of steps.slice(taken)) {
      expect(s.orbit).toBe(0);
      expect(s.step).toBeLessThan((rate / 60) * 1e-3);
    }
    await act(async () => root.render(tree(false, false)));
    const back = steps.length;
    await watch(60);
    const given = steps.slice(back);
    // Given back: eased in again from nothing over the half second, linear, then whole
    given.forEach((s, i) => expect(Math.abs(s.orbit / rate - Math.min(1, (i + 1) / 60 / APPROACH_ORBIT_EASE_S))).toBeLessThan(0.04));
    expect(given.at(-1)!.orbit / rate).toBeCloseTo(1, 6);
  }, 30_000);
});
