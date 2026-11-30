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
import { restPointPx } from '../heldStar.js';
import { HOVER_WITHIN_FLOORS, nearStarFloorPc } from '../nearStar.js';
import { STEER_KEY_TURN_RAD_S, STEER_LINES, steerLines } from '../steering.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

// floor-turn-key-one (MOTION's stack-measure.md item 2, DECIDED-BY-LEAD 29 Nov 05:01 to 05:32; UIUX-flight-READY.md F6,
// ruled 05:32): at the floor a held arrow key goes round the star at the flight's own key turn, STEER_KEY_TURN_RAD_S, the
// distance held and the look kept on the star, steady from press to release, as a drag goes round it there; away from
// the floor the keys still turn. The laptop's lines join at the floor as "Drag or arrow keys: orbit {Name}".

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function there(reduced: boolean): ObservationSession {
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

/** The star flown to's own row (as starRowInTime.test.tsx places it), as bright as Rigel, and where it stands. */
function theRow(w: number, h: number) {
  const ref = flightCameraOf(there(true), w, h)!.referencePc;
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
/** The camera's place, the last three of the layer's `data-near` (floor-turn-key-one). */
const at = (): number[] => nearOf().slice(4, 7);
const starPx = () => layer().getAttribute('data-star-px')!.split(',').map(Number);
const key = (type: 'keydown' | 'keyup', code: string) => act(async () => void window.dispatchEvent(new KeyboardEvent(type, { code, key: code })));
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

/** Go there to the star's row (in hand as the flight begins), at the laptop's size unless named. */
async function goThere(reduced: boolean, w = 1440, h = 900, phone = false) {
  const row = theRow(w, h);
  const openTiles: OpenFlightTiles = async (onTile) => {
    onTile(row.tile);
    return { setView: () => {}, dispose: () => {}, loadFirst: () => Promise.resolve() };
  };
  const reports: Report[] = [];
  const tree = (moving: boolean) =>
    createElement(FlightStarsLayer, { session: { ...there(reduced), spatialView: { ...there(reduced).spatialView, transitionPhase: moving ? 'transitioning' : 'at_space', transitionProgress: moving ? 0.5 : 1 } }, viewportWidthPx: w, viewportHeightPx: h, phone, openTiles, autopilot: true, steering: false, onPressSky: () => {}, onSteer: (r: Report) => reports.push(r) } as never);
  await act(async () => root.render(tree(true)));
  await act(async () => root.render(tree(false)));
  return { ...row, reports, rest: restPointPx(w, h, phone) };
}

/** Holds `code` for `n` frames and gives each frame's step round the star and its distance over the floor. */
async function hold(code: string, n: number, starPc: number[], floorPc: number, each?: () => void) {
  const steps: number[] = [];
  const over: number[] = [];
  let was = sub(at(), starPc);
  await key('keydown', code);
  await fly(n, () => {
    const off = sub(at(), starPc);
    steps.push(angle(was, off));
    over.push(Math.hypot(...off) / floorPc);
    was = off;
    each?.();
  });
  await key('keyup', code);
  return { steps, over };
}

describe('at the floor a held arrow key goes round the star (floor-turn-key-one)', () => {
  it('Reduce Motion, placed at the floor: ArrowLeft held two seconds goes round at the key turn, the distance held, steady from press to release, then still', async () => {
    const { starPc, floorPc, rest } = await goThere(true);
    await fly(3);
    expect(layer().getAttribute('data-autopilot')).toBe('floor');
    const start = sub(at(), starPc);
    const { steps, over } = await hold('ArrowLeft', 120, starPc, floorPc);
    // Every frame from the first after the press: the same step, 0.6 rad/s at 60 frames a second
    expect(steps).toHaveLength(120);
    for (const s of steps) expect(s / (STEER_KEY_TURN_RAD_S / 60)).toBeCloseTo(1, 2);
    for (const o of over) {
      expect(o).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
      expect(o).toBeGreaterThan(1 - 1e-6);
    }
    expect(angle(start, sub(at(), starPc)) / (STEER_KEY_TURN_RAD_S * 2)).toBeCloseTo(1, 2);
    // The look kept on the star the whole way: it stands at its resting place
    expect(Math.hypot(starPx()[0]! - rest[0], starPx()[1]! - rest[1])).toBeLessThan(2);
    // Released: it stops at once and stays at the floor
    const stood = at();
    await fly(60);
    expect(Math.hypot(...sub(at(), stood)) / floorPc).toBeLessThan(1e-6);
    expect(layer().getAttribute('data-autopilot')).toBe('floor');
  });

  it('ArrowUp at the floor goes over the star at the same rate, the distance held', async () => {
    const { starPc, floorPc } = await goThere(true);
    await fly(3);
    const { steps, over } = await hold('ArrowUp', 60, starPc, floorPc);
    for (const s of steps) expect(s / (STEER_KEY_TURN_RAD_S / 60)).toBeCloseTo(1, 2);
    for (const o of over) expect(Math.abs(o - 1)).toBeLessThan(1e-6);
  });

  it('without Reduce Motion: flown to the floor on its own, then a held key goes round it the same way (the floor\'s own slow orbit stopped by the hand)', async () => {
    const { starPc, floorPc, rest } = await goThere(false);
    await fly(15 * 60);
    expect(layer().getAttribute('data-autopilot')).toBe('floor');
    const stood = starPx();
    let far = 0;
    const { steps, over } = await hold('ArrowRight', 60, starPc, floorPc, () => {
      far = Math.max(far, Math.hypot(starPx()[0]! - stood[0]!, starPx()[1]! - stood[1]!));
    });
    // The star where it stood while the key goes round it (the held star's frame kept, as a drag keeps it)
    expect(Math.hypot(stood[0]! - rest[0], stood[1]! - rest[1])).toBeLessThan(2);
    expect(far).toBeLessThan(0.05);
    // The first frame may still carry the floor's own orbit, eased out by the hand; from the second the key's alone
    for (const s of steps.slice(1)) expect(s / (STEER_KEY_TURN_RAD_S / 60)).toBeCloseTo(1, 2);
    for (const o of over) {
      expect(o).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
      expect(o).toBeGreaterThan(1 - 1e-6);
    }
  });

  it('the speed told while the key goes round is the distance flown each second: the floor times the key turn', async () => {
    const { starPc, floorPc, reports } = await goThere(true);
    await fly(3);
    await key('keydown', 'ArrowLeft');
    await fly(60);
    const told = reports.filter((r): r is NonNullable<Report> => r !== null).at(-1)!;
    expect(told.atFloor).toBe(true);
    expect(told.speedPcPerS / (floorPc * STEER_KEY_TURN_RAD_S)).toBeCloseTo(1, 2);
    await key('keyup', 'ArrowLeft');
    await fly(30);
    expect(reports.filter((r): r is NonNullable<Report> => r !== null).at(-1)!.speedPcPerS).toBeLessThan(floorPc * 1e-3);
    expect(Math.hypot(...sub(at(), starPc)) / floorPc).toBeCloseTo(1, 6);
  });

  it('away from the floor the arrow keys still turn: the star leaves its resting place', async () => {
    const { rest, floorPc } = await goThere(false);
    await fly(60);
    expect(nearOf()[0]! / floorPc).toBeGreaterThan(10);
    await key('keydown', 'ArrowLeft');
    await fly(30);
    expect(Math.hypot(starPx()[0]! - rest[0], starPx()[1]! - rest[1])).toBeGreaterThan(20);
  });
});

describe('the laptop\'s lines at the floor (F6, ruled 05:32 on 29 Nov)', () => {
  it('join as "Drag or arrow keys: orbit {Name}" at the floor, in S3\'s words only, with no W and S line there (F7)', () => {
    expect(steerLines('Rigel', true)).toEqual(['Drag or arrow keys: orbit Rigel', 'Press the sky: autopilot again', 'Esc: Back to Moment']);
  });

  it('away from the floor S3\'s five lines stand; free flight keeps S4\'s whatever the floor', () => {
    expect(steerLines('Rigel', false)).toEqual(['W and S: faster and slower', 'Drag: orbit Rigel', 'Arrow keys: turn', 'Press the sky: autopilot again', 'Esc: Back to Moment']);
    expect(steerLines('Rigel')).toEqual(steerLines('Rigel', false));
    expect(steerLines(null, true)).toEqual(STEER_LINES);
    expect(steerLines(null, false)).toEqual(STEER_LINES);
  });
});
