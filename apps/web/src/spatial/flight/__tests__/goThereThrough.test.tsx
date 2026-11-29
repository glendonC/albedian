// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { raDecToUnitVector } from '@albedian/camera-rig';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { FlightStarsLayer, type OpenFlightTiles } from '../FlightStarsLayer.js';
import { GO_THERE_APPROACH_S, HOVER_WITHIN_FLOORS, approachTauS, timeToHoverS } from '../nearStar.js';
import { BRAKE_BEFORE_HOVER_S } from '../craftAlive.js';
import { restPointPx } from '../heldStar.js';
import { STEER_START_SPEED_PC_S } from '../steering.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

// go-there-through-one (DECIDED-BY-LEAD 27 Nov 19:07, UIUX's first-minute-again.md F1 to F3): Go there carries on from
// its rest a light year out into the paced approach the first drag starts today, as one flight, and rests at the floor;
// a drag or a key at any moment takes the steering, the flight going on from where it stands; the same pace under
// Reduce Motion (near-star-flight-one: it is speed, not motion added), its turn at once. The page asks for it
// (`autopilot`); the layer's rest is otherwise as before.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function there(reduced = false, moving = false, noDistance = false): ObservationSession {
  const base = createSyntheticCalibratedSession();
  const session = { ...base, reducedMotion: reduced, sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 1920, height: 1080, durationMs: 0 }, spatialView: { ...base.spatialView, mode: 'source_2d' } } as ObservationSession;
  // a measured source with no catalog match, so no distance: the flight keeps its reference at Earth
  const star = noDistance
    ? session.observationSolution!.findings.find((f) => f.evidenceClass === 'observed')!
    : session.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc)!;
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
const openTiles: OpenFlightTiles = async (onTile) => {
  onTile(elsewhere);
  return { setView: () => {}, dispose: () => {} };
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

const layer = () => container.querySelector('[data-testid="flight-stars"]')!;
const sky = () => container.querySelector('[data-testid="flight-sky"]')!;
/** The distance to the star and its floor, parsecs, as the loop flew them; null while nothing flies. */
const near = (): [number, number] | null => {
  const v = layer().getAttribute('data-near');
  if (!v) return null;
  const [d, floor] = v.split(' ').map(Number);
  return [d!, floor!];
};

interface Props { steering?: boolean; freeFlight?: boolean; cone?: boolean; autopilot?: boolean }
type Report = { fromEarthPc: number; toStarPc: number; speedPcPerS: number; atFloor?: boolean | null } | null;
function harness(w: number, h: number, phone: boolean, reduced = false, moving = false, noDistance = false) {
  const session = there(reduced, moving, noDistance);
  const reports: Report[] = [];
  const takes = vi.fn();
  const tree = (p: Props) =>
    createElement(FlightStarsLayer, {
      session, viewportWidthPx: w, viewportHeightPx: h, phone, openTiles, steering: false, autopilot: true,
      onPressSky: () => {}, onSteer: (r: Report) => reports.push(r), onTakeSteering: takes, ...p,
    } as never);
  return { tree, reports, takes };
}

/** `n` frames of a sixtieth of a second, the samples of `each` after every one. */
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

const SIZES = [
  { name: 'phone', w: 390, h: 844, phone: true },
  { name: 'laptop', w: 1440, h: 900, phone: false },
] as const;

describe('Go there flies on into the paced approach and rests at the floor (go-there-through-one F1)', () => {
  for (const size of SIZES) {
    it(`flies in on its own from the rest and comes to rest at the floor, no hand on it (${size.name})`, async () => {
      const { tree, reports } = harness(size.w, size.h, size.phone);
      await act(async () => root.render(tree({})));
      await fly(1);
      const first = near();
      expect(first).not.toBeNull();
      const [d0, floor] = first!;
      expect(d0 / floor).toBeGreaterThan(1000);
      // DECIDED-BY-LEAD 19:37: the floor GO_THERE_APPROACH_S (11.5 s) after the rest, 13 s after the press, for every star
      const tau = approachTauS(d0, floor);
      const expected = timeToHoverS(d0, Math.max(STEER_START_SPEED_PC_S, d0 / tau), floor, tau);
      expect(expected).toBeGreaterThan(GO_THERE_APPROACH_S - 0.1);
      expect(expected).toBeLessThan(GO_THERE_APPROACH_S + 0.5);
      const seen: { d: number; steering: string | null; autopilot: string | null }[] = [];
      await fly(Math.ceil((expected + 2) * 60), () => seen.push({ d: near()![0], steering: sky().getAttribute('data-steering'), autopilot: layer().getAttribute('data-autopilot') }));
      // never steered by the person, never back out, and in to the hover's reach of the floor
      expect(seen.every((s) => s.steering === 'false')).toBe(true);
      // (within 1e-8 of the way: at the floor floor-alive-one's orbit goes round it, the distance kept to floating error,
      // about 2e-9 of a floor hundreds of parsecs from Earth)
      for (let i = 1; i < seen.length; i++) expect(seen[i]!.d).toBeLessThanOrEqual(seen[i - 1]!.d * (1 + 1e-8));
      expect(seen.at(-1)!.d / floor).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
      // the hover reached within a second of the approach's own time from a light year (its turn flies too)
      const reached = seen.findIndex((s) => s.d / floor <= HOVER_WITHIN_FLOORS) / 60;
      expect(reached).toBeGreaterThan(expected - 1);
      expect(reached).toBeLessThan(expected + 1);
      // the layer says it flies on its own, then that it stands at the floor; the page told the true numbers and the floor
      expect(seen[0]!.autopilot).toBe('approach');
      expect(seen.at(-1)!.autopilot).toBe('floor');
      // 'floor' exactly where the flight has come within the hover's reach, never before
      for (const s of seen) expect(s.autopilot === 'floor').toBe(s.d / floor <= HOVER_WITHIN_FLOORS);
      const told = reports.filter((r): r is NonNullable<Report> => r !== null);
      expect(told.length).toBeGreaterThan(10);
      expect(told[0]!.atFloor).toBe(false);
      expect(told.at(-1)!.atFloor).toBe(true);
      expect(told.at(-1)!.toStarPc / floor).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
      // the star flown to holds its resting place on the window through the approach (phone-star-open-one's hold)
      const rest = restPointPx(size.w, size.h, size.phone);
      const [x, y] = layer().getAttribute('data-star-px')!.split(',').map(Number);
      expect(Math.hypot(x! - rest[0], y! - rest[1])).toBeLessThan(2);
    }, 30_000);
  }

  // craft-alive-three's poses by the approach's own pace (round two's survivor on the layer's tauS to paceAsk): the brake
  // asked BRAKE_BEFORE_HOVER_S before the floor of the flight flown on its own, not by the steering's 2.5 s pace
  it('brakes 0.75 s before the floor by the approach\'s own pace, no hand on it', async () => {
    const { tree } = harness(1440, 900, false);
    await act(async () => root.render(tree({})));
    const seen: { brake: number; floor: boolean }[] = [];
    await fly(Math.ceil((GO_THERE_APPROACH_S + 1) * 60), () => {
      const [, , brake] = layer().getAttribute('data-alive')!.split(' ').map(Number);
      seen.push({ brake: brake!, floor: layer().getAttribute('data-autopilot') === 'floor' });
    });
    const braking = seen.findIndex((s) => s.brake > 0.02);
    const floored = seen.findIndex((s) => s.floor);
    expect(braking).toBeGreaterThan(0);
    // 0.75 s measured; by the steering's 2.5 s pace it came 0.47 s before
    expect(Math.abs((floored - braking) / 60 - BRAKE_BEFORE_HOVER_S)).toBeLessThanOrEqual(1 / 30);
  }, 30_000);

  it('does not fly in on its own to a target placed with no distance, whose flight keeps its reference at Earth', async () => {
    const { tree } = harness(390, 844, true, false, false, true);
    await act(async () => root.render(tree({})));
    await fly(60);
    expect(layer().getAttribute('data-from-earth-pc')).toBe('0.0000');
    expect(layer().getAttribute('data-autopilot')).toBeNull();
    expect(near()).toBeNull();
  });

  it('does not fly in on its own during the move there, only once it rests', async () => {
    const { tree } = harness(390, 844, true, false, true);
    await act(async () => root.render(tree({})));
    await fly(60);
    expect(layer().getAttribute('data-autopilot')).toBeNull();
    expect(near()).toBeNull();
  });

  it('leaves the rest as before where the page does not ask for it', async () => {
    const { tree, reports } = harness(390, 844, true);
    await act(async () => root.render(tree({ autopilot: false })));
    await fly(120);
    expect(near()).toBeNull();
    expect(layer().getAttribute('data-autopilot')).toBeNull();
    expect(reports.filter((r) => r !== null)).toHaveLength(0);
  });

  for (const [what, props] of [['Your photo\'s view', { cone: true }], ['free flight', { freeFlight: true }]] as const) {
    it(`does not fly in on its own in ${what}`, async () => {
      const { tree } = harness(1440, 900, false);
      await act(async () => root.render(tree(props)));
      await fly(60);
      expect(layer().getAttribute('data-autopilot')).toBeNull();
    });
  }
});

describe('a drag or a key takes the steering at any moment, the flight going on from where it stands (F2)', () => {
  for (const size of SIZES) {
    it(`a drag on the sky takes it once (${size.name})`, async () => {
      const { tree, takes } = harness(size.w, size.h, size.phone);
      await act(async () => root.render(tree({})));
      await fly(180);
      const before = near()![0];
      const ev = (type: string, x: number) => act(() => void sky().dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 300 })));
      await ev('pointerdown', 150);
      for (let i = 1; i <= 6; i++) await ev('pointermove', 150 + i * 3);
      await ev('pointerup', 168);
      expect(takes).toHaveBeenCalledTimes(1);
      await act(async () => root.render(tree({ steering: true })));
      await fly(1);
      // the steering goes on from the approach's own place: nearer than before, never back at the rest's light year
      expect(near()![0]).toBeLessThanOrEqual(before);
      expect(sky().getAttribute('data-steering')).toBe('true');
      expect(layer().getAttribute('data-autopilot')).toBeNull();
      // once steering, a drag steers and takes nothing more
      await ev('pointerdown', 150);
      for (let i = 1; i <= 6; i++) await ev('pointermove', 150 + i * 3);
      await ev('pointerup', 168);
      expect(takes).toHaveBeenCalledTimes(1);
    });
  }

  it('a steering key on the laptop takes it once, and Esc and Space do not', async () => {
    const { tree, takes } = harness(1440, 900, false);
    await act(async () => root.render(tree({})));
    await fly(60);
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' })));
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ' })));
    expect(takes).not.toHaveBeenCalled();
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w' })));
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', repeat: true })));
    expect(takes).toHaveBeenCalledTimes(1);
    await act(async () => root.render(tree({ steering: true })));
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', key: 'ArrowLeft' })));
    expect(takes).toHaveBeenCalledTimes(1);
  });

  it('once the steering is taken another way (the press on the laptop\'s sky), a key steers and takes nothing', async () => {
    const { tree, takes } = harness(1440, 900, false);
    await act(async () => root.render(tree({})));
    await fly(60);
    await act(async () => root.render(tree({ steering: true })));
    await fly(2);
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w' })));
    expect(takes).not.toHaveBeenCalled();
  });
});

// FIELD's break on main at the laptop (27 Nov): at rest the words said "Drag to orbit" and the star's name, and a mouse
// drag there moved nothing until a press on the sky. A mouse drag now goes round the star at once wherever the flight
// stands: at rest a light year out, in the approach and at the floor, its take handing the steering over as the page does
describe('a mouse drag on the laptop goes round the star at once wherever the flight stands (F2)', () => {
  const rings = () => [...container.querySelectorAll('svg circle[data-finding-id]')].map((c) => [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))]);
  const restPx = restPointPx(1440, 900, false);
  /** Flies `before` frames on its own, then 36 frames with a mouse drag 120 px across (or none), then 30 more. */
  async function flight(before: number, dragged: boolean) {
    act(() => root.unmount());
    root = createRoot(container);
    const { tree, takes } = harness(1440, 900, false);
    await act(async () => root.render(tree({})));
    await fly(before);
    const start = near()![0];
    const stood = layer().getAttribute('data-autopilot');
    let steering = false;
    let far = 0;
    const ev = (type: string, x: number) => act(() => void sky().dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 300 })));
    if (dragged) await ev('pointerdown', 700);
    for (let i = 1; i <= 36; i++) {
      if (dragged) await ev('pointermove', 700 - (120 * i) / 36);
      // as the page: the take hands the steering over (RevealPhoto's setSteeringAsked on the laptop)
      if (!steering && takes.mock.calls.length > 0) {
        steering = true;
        await act(async () => root.render(tree({ steering: true })));
      }
      await fly(1);
      const [x, y] = layer().getAttribute('data-star-px')!.split(',').map(Number);
      far = Math.max(far, Math.hypot(x! - restPx[0], y! - restPx[1]));
    }
    if (dragged) await ev('pointerup', 580);
    await fly(30);
    return { start, stood, far, takes: takes.mock.calls.length, rings: rings(), steering: sky().getAttribute('data-steering'), autopilot: layer().getAttribute('data-autopilot') };
  }
  for (const [where, before] of [['at rest a light year out', 1], ['in the approach', 300], ['at the floor', Math.ceil((GO_THERE_APPROACH_S + 1) * 60)]] as const) {
    it(`${where}: the drag takes the steering once and swings the sky round the star, which holds its place`, async () => {
      const still = await flight(before, false);
      const moved = await flight(before, true);
      // where the flight stood as the hand came: a light year out at the rest's first frame, in the approach, at the floor
      expect(moved.stood).toBe(before > 600 ? 'floor' : 'approach');
      if (before === 1) expect(moved.start * 3.261563777).toBeGreaterThan(0.9);
      expect(still.autopilot).toBe(before > 600 ? 'floor' : 'approach');
      expect(moved.autopilot).toBeNull();
      expect(still.takes).toBe(0);
      expect(moved.takes).toBe(1);
      expect(moved.steering).toBe('true');
      // the star where it rests the whole way, the matched stars' rings swung across by the drag beside the same flight with no hand
      expect(moved.far).toBeLessThan(2);
      expect(moved.rings.length).toBeGreaterThan(0);
      const swung = Math.max(...moved.rings.map((p, i) => Math.hypot(p[0]! - still.rings[i]![0]!, p[1]! - still.rings[i]![1]!)));
      expect(swung).toBeGreaterThan(30);
    }, 30_000);
  }
});

describe('Autopilot again resumes the approach from where the camera stands [proposed, the QUESTION of 27 Nov]', () => {
  it('turned away by the keys and handed back, the flight heads at the star again and comes to the floor', async () => {
    const { tree } = harness(1440, 900, false);
    await act(async () => root.render(tree({})));
    await fly(120);
    await act(async () => root.render(tree({ steering: true })));
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', key: 'ArrowLeft' })));
    await fly(90);
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft', key: 'ArrowLeft' })));
    const handedBack = near()![0];
    await act(async () => root.render(tree({ steering: false })));
    const ds: number[] = [];
    await fly(40 * 60, () => ds.push(near()![0]));
    const [, floor] = near()!;
    expect(Math.max(...ds)).toBeLessThanOrEqual(handedBack * 1.05);
    expect(ds.at(-1)! / floor).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
    expect(layer().getAttribute('data-autopilot')).toBe('floor');
    // the star brought back to its resting place by the turn
    const rest = restPointPx(1440, 900, false);
    const [x, y] = layer().getAttribute('data-star-px')!.split(',').map(Number);
    expect(Math.hypot(x! - rest[0], y! - rest[1])).toBeLessThan(2);
  }, 30_000);
});

describe('the end of Fly on your own resumes the approach too (DECIDED-BY-LEAD 27 Nov 19:25)', () => {
  // Resumed far beyond the star, the approach keeps its own pace from the rest, its set speed raised so the steering's
  // start speed never holds it back (round two's survivors on the raise at the resume)
  it('far past the star, resumed at the approach\'s own pace, the set speed never holding it back', async () => {
    const { tree } = harness(1440, 900, false);
    await act(async () => root.render(tree({})));
    await fly(1);
    const [d0, floor] = near()!;
    const tau = approachTauS(d0, floor);
    await fly(59);
    await act(async () => root.render(tree({ steering: true, freeFlight: true })));
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w' })));
    await fly(300);
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w' })));
    await act(async () => root.render(tree({ steering: false, freeFlight: false })));
    await fly(1);
    const far = near()![0];
    let frames = 1;
    while (layer().getAttribute('data-autopilot') !== 'floor' && frames < 60 * 60) {
      await fly(1);
      frames += 1;
    }
    // tens of light years out (45 when measured), where the steering's start speed alone would take about 56 s
    expect(far * 3.261563777).toBeGreaterThan(20);
    const expected = timeToHoverS(far, Math.max(STEER_START_SPEED_PC_S, far / tau), floor, tau);
    expect(timeToHoverS(far, STEER_START_SPEED_PC_S, floor, tau)).toBeGreaterThan(expected + 10);
    // the floor reached at the approach's own pace from there, plus the half turn back to the star (0.6 s measured)
    expect(frames / 60).toBeGreaterThan(expected - 0.25);
    expect(frames / 60).toBeLessThan(expected + 1.25);
    expect(layer().getAttribute('data-autopilot')).toBe('floor');
  }, 60_000);

  it('free flight, which drops the star, ended: the star taken again and the floor reached', async () => {
    const { tree } = harness(1440, 900, false);
    await act(async () => root.render(tree({})));
    await fly(60);
    await act(async () => root.render(tree({ steering: true, freeFlight: true })));
    await fly(60);
    await act(async () => root.render(tree({ steering: false, freeFlight: false })));
    await fly(40 * 60);
    const [d, floor] = near()!;
    expect(d / floor).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
    expect(layer().getAttribute('data-autopilot')).toBe('floor');
  }, 30_000);

  it('tells the page no floor in free flight, which flies to no star (the hint keeps its words there)', async () => {
    const { tree, reports } = harness(1440, 900, false);
    await act(async () => root.render(tree({ steering: true, freeFlight: true })));
    await fly(30);
    const told = reports.filter((r): r is NonNullable<Report> => r !== null);
    expect(told.length).toBeGreaterThan(0);
    expect(told.every((r) => r.atFloor === null)).toBe(true);
  });
});

// reduce-motion-floor-one (the lead's queue of 29 Nov, on MOTION's stack-measure.md item 3) replaces near-star-flight-one's
// "the same pace" under Reduce Motion: nothing travels, so the flight flown on its own ends at the floor with no approach
// (reduceMotionFloor.test.tsx has the row, the dissolve and the readout)
describe('Reduce Motion (reduce-motion-floor-one: at the floor, nothing flown)', () => {
  it('stands at the floor from the first frames and stays, where without it the approach is flown', async () => {
    const { tree } = harness(390, 844, true, true);
    await act(async () => root.render(tree({})));
    await fly(1);
    const [d1, floor] = near()!;
    expect(d1 / floor).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
    const ds: number[] = [];
    await fly(5 * 60, () => ds.push(near()![0]));
    for (const d of ds) expect(Math.abs(d - d1) / d1).toBeLessThan(1e-9);
    expect(layer().getAttribute('data-autopilot')).toBe('floor');
    act(() => root.unmount());
    root = createRoot(container);
    const flown = harness(390, 844, true, false);
    await act(async () => root.render(flown.tree({})));
    await fly(1);
    const [d, f] = near()!;
    expect(d / f).toBeGreaterThan(1000);
  });
});
