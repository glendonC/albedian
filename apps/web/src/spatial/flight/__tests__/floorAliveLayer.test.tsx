// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { ObservationSession } from '@albedian/contracts';
import { raDecToUnitVector } from '@albedian/camera-rig';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { FlightStarsLayer, type OpenFlightTiles } from '../FlightStarsLayer.js';
import type { CraftRenderer } from '../FlightCraftLayer.js';
import { CRAFTS } from '../crafts.js';
import { FLOOR_ORBIT_WIDTH_PER_S, FLOOR_RISE_ONE_WAY_S, floorOrbitRadPerS } from '../floorAlive.js';
import { flightCameraOf } from '../flightFrame.js';
import { PHONE_BAND_CLEAR_PX, PHONE_FIT_TOLERANCE_PX, PHONE_SKY_TOP_PX, phoneCraftFraming } from '../craftScene.js';
import { GO_THERE_APPROACH_S, HOVER_WITHIN_FLOORS } from '../nearStar.js';
import { BRAKE_BEFORE_HOVER_S } from '../craftAlive.js';
import { restPointPx } from '../heldStar.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

// floor-alive-one (MOTION's go-there-through-numbers.md number 2; its defaults SPATIAL's of 22:07, DECIDED-BY-LEAD 22:20):
// resting at the floor on its own the camera goes slowly round the star, the sky sliding left about 4 percent of the
// width a second, the star holding its place and the floor its distance, and the suit rises and settles, 1.1 s each
// way, 3.85 percent of the height; both ease in over the brake; nothing moves under Reduce Motion; the first drag or
// steering key stops both and Autopilot again brings them back.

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
const makeCraftRenderer = (): CraftRenderer => ({ setPixelRatio: () => {}, setSize: () => {}, setClearColor: () => {}, clear: () => {}, dispose: () => {}, render: () => {} });
const craftLoad = async () => {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.5), new THREE.MeshStandardMaterial()));
  return g;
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
const near = () => layer().getAttribute('data-near')!.split(' ').map(Number) as [number, number];
const rise = () => Number(layer().getAttribute('data-rise') ?? Number.NaN);
const starPx = () => layer().getAttribute('data-star-px')!.split(',').map(Number);
const rings = () => new Map([...container.querySelectorAll('svg circle[data-finding-id]')].map((c) => [c.getAttribute('data-finding-id')!, [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))]] as const));
const box = () => container.querySelector('[data-testid="flight-craft"]')?.getAttribute('data-box')?.split(',').map(Number) ?? null;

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
const TO_FLOOR = Math.ceil((GO_THERE_APPROACH_S + 1) * 60);

/** The flight to the star, flown on its own to its floor; as the page, a take hands the steering over. */
type Report = { fromEarthPc: number; toStarPc: number; speedPcPerS: number; atFloor: boolean | null } | null;
async function atFloor(w: number, h: number, phone: boolean, opts: { reduced?: boolean; craft?: boolean; readoutTopPx?: number } = {}) {
  const session = there(opts.reduced);
  const takes = vi.fn();
  const reports: Report[] = [];
  const tree = (steering: boolean) =>
    createElement(FlightStarsLayer, {
      session, viewportWidthPx: w, viewportHeightPx: h, phone, openTiles, steering, autopilot: true, onPressSky: () => {}, onTakeSteering: takes,
      onSteer: (r: Report) => reports.push(r),
      ...(opts.readoutTopPx ? { craftFraming: phoneCraftFraming(w, opts.readoutTopPx) } : {}),
      ...(opts.craft ? { craft: CRAFTS['astronaut-emu']!, craftLoad, makeCraftRenderer } : { craft: null }),
    } as never);
  await act(async () => root.render(tree(false)));
  await act(async () => await new Promise((r) => setTimeout(r, 0)));
  await fly(TO_FLOOR);
  expect(layer().getAttribute('data-autopilot')).toBe('floor');
  return { tree, takes, reports, session };
}

/** The mean move across and down of the rings on screen both before and after `n` frames, px a second. */
async function slide(n: number, each?: () => void) {
  const before = rings();
  await fly(n, each);
  const after = rings();
  const both = [...after.keys()].filter((id) => before.has(id));
  expect(both.length).toBeGreaterThan(0);
  const s = n / 60;
  const dx = both.reduce((sum, id) => sum + (after.get(id)![0]! - before.get(id)![0]!), 0) / both.length / s;
  const dy = both.reduce((sum, id) => sum + (after.get(id)![1]! - before.get(id)![1]!), 0) / both.length / s;
  return { dx, dy };
}

describe('at the floor on its own the camera goes slowly round the star (floor-alive-one)', () => {
  for (const size of SIZES) {
    it(`${size.name}: the sky slides left about 4 percent of the width a second, the star holding its place and the floor its distance`, async () => {
      await atFloor(size.w, size.h, size.phone);
      const rest = restPointPx(size.w, size.h, size.phone);
      let far = 0;
      let off = 0;
      const { dx, dy } = await slide(180, () => {
        far = Math.max(far, Math.hypot(starPx()[0]! - rest[0], starPx()[1]! - rest[1]));
        const [d, floor] = near();
        off = Math.max(off, d / floor);
      });
      // approach-orbit-one: the orbit has gone on since the hand-over, so by the floor the sky has turned about half a
      // radian and the matched stars' rings stand off toward the window's left, where the projection moves them faster
      // than at its middle; the rate itself is the layer's own (data-near's eighth field), 4 percent of the width a second
      const cam = flightCameraOf(there(), size.w, size.h)!;
      const pxPerRad = Math.hypot(cam.storedToScreen[0]!, cam.storedToScreen[3]!) / ((cam.wcs.scaleDegPerPx * Math.PI) / 180);
      const orbit = Number(layer().getAttribute('data-near')!.split(' ')[7]);
      expect((orbit * pxPerRad) / size.w).toBeCloseTo(FLOOR_ORBIT_WIDTH_PER_S, 9);
      expect(dx / size.w).toBeLessThan(-0.04 * 0.9);
      expect(dx / size.w).toBeGreaterThan(-0.04 * 1.4);
      expect(Math.abs(dy)).toBeLessThan(Math.abs(dx) * 0.3);
      expect(far).toBeLessThan(2);
      expect(off).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
      // and it says it stands at the floor on its own the whole while
      expect(layer().getAttribute('data-autopilot')).toBe('floor');
      expect(sky().getAttribute('data-steering')).toBe('false');
    }, 30_000);
  }

  // UIUX's F4 (ruled 19:25, standing with MOTION's numbers at 19:37): the speed line tells the truth while the camera orbits
  it('tells the page the speed it truly flies round the star at the floor, and none under Reduce Motion (F4)', async () => {
    const { reports, session } = await atFloor(1440, 900, false);
    await fly(120);
    const told = reports.filter((r): r is NonNullable<Report> => r !== null).at(-1)!;
    const [, floor] = near();
    const cam = flightCameraOf(session, 1440, 900)!;
    const pxPerRad = Math.hypot(cam.storedToScreen[0]!, cam.storedToScreen[3]!) / ((cam.wcs.scaleDegPerPx * Math.PI) / 180);
    const orbit = floor * floorOrbitRadPerS(1440, pxPerRad);
    expect(told.atFloor).toBe(true);
    expect(told.speedPcPerS / orbit).toBeGreaterThan(0.98);
    expect(told.speedPcPerS / orbit).toBeLessThan(1.02);
    act(() => root.unmount());
    root = createRoot(container);
    const still = await atFloor(1440, 900, false, { reduced: true });
    await fly(120);
    const toldStill = still.reports.filter((r): r is NonNullable<Report> => r !== null).at(-1)!;
    expect(toldStill.speedPcPerS).toBeLessThan(orbit * 1e-3);
  }, 30_000);

  it('starts with the brake, not before: nothing of it three seconds into the approach', async () => {
    const takes = vi.fn();
    const tree = createElement(FlightStarsLayer, { session: there(), viewportWidthPx: 1440, viewportHeightPx: 900, phone: false, openTiles, steering: false, autopilot: true, onPressSky: () => {}, onTakeSteering: takes, craft: null } as never);
    await act(async () => root.render(tree));
    await fly(180);
    expect(layer().getAttribute('data-autopilot')).toBe('approach');
    expect(rise()).toBe(0);
  });

  it('begins with the brake, 0.75 s before the floor by the approach\'s own pace, and is whole at the floor', async () => {
    const tree = createElement(FlightStarsLayer, { session: there(), viewportWidthPx: 1440, viewportHeightPx: 900, phone: false, openTiles, steering: false, autopilot: true, onPressSky: () => {}, onTakeSteering: vi.fn(), craft: null } as never);
    await act(async () => root.render(tree));
    const seen: { rise: number; floor: boolean }[] = [];
    await fly(TO_FLOOR, () => seen.push({ rise: rise(), floor: layer().getAttribute('data-autopilot') === 'floor' }));
    const begun = seen.findIndex((s) => s.rise > 0);
    const floored = seen.findIndex((s) => s.floor);
    expect(begun).toBeGreaterThan(0);
    // the weight and the rise both start flat, so the rise reads above 0.00000 a few frames in (0.05 s measured)
    const gap = (floored - begun) / 60;
    expect(gap).toBeLessThanOrEqual(BRAKE_BEFORE_HOVER_S + 1 / 60);
    expect(gap).toBeGreaterThan(BRAKE_BEFORE_HOVER_S - 0.1);
  }, 30_000);

  it('keeps everything still at the floor under Reduce Motion', async () => {
    await atFloor(1440, 900, false, { reduced: true });
    const { dx, dy } = await slide(120);
    expect(Math.abs(dx)).toBeLessThan(0.25);
    expect(Math.abs(dy)).toBeLessThan(0.25);
    expect(rise()).toBe(0);
  }, 30_000);
});

describe('the suit rises and settles at the floor, one way at a time (floor-alive-one)', () => {
  it('rises for 1.1 s, settles for as long, 3.85 percent of the height, the craft drawn so much higher on the window', async () => {
    await atFloor(1440, 900, false, { craft: true });
    const seen: { rise: number; y: number }[] = [];
    await fly(Math.ceil(4 * FLOOR_RISE_ONE_WAY_S * 60), () => {
      const b = box();
      seen.push({ rise: rise(), y: b ? (b[1]! + b[3]!) / 2 : Number.NaN });
    });
    const rises = seen.map((s) => s.rise);
    expect(Math.min(...rises)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...rises)).toBeGreaterThan(0.0385 * 0.97);
    expect(Math.max(...rises)).toBeLessThan(0.0385 * 1.001);
    // one way at a time: its turns at least 1.1 s apart, less a frame
    const turns: number[] = [];
    for (let i = 1; i < rises.length - 1; i++) if ((rises[i]! - rises[i - 1]!) * (rises[i + 1]! - rises[i]!) < 0) turns.push(i);
    expect(turns.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < turns.length; i++) expect((turns[i]! - turns[i - 1]!) / 60).toBeGreaterThan(FLOOR_RISE_ONE_WAY_S - 1 / 30);
    // the craft drawn higher by the rise's share of the height (the window's y grows down)
    const hi = seen.reduce((a, s) => (s.rise > a.rise ? s : a));
    const lo = seen.reduce((a, s) => (s.rise < a.rise ? s : a));
    expect(lo.y - hi.y).toBeGreaterThan((hi.rise - lo.rise) * 900 * 0.9);
    expect(lo.y - hi.y).toBeLessThan((hi.rise - lo.rise) * 900 * 1.1);
  }, 30_000);

  // craft-phone-frame-one's band: on the phone the risen suit still stands whole between the top bar and the readout
  it('on the phone keeps the risen suit whole inside the band from the top bar to the readout', async () => {
    const readoutTop = 448;
    await atFloor(390, 844, true, { craft: true, readoutTopPx: readoutTop });
    const ys: number[] = [];
    let top = Infinity;
    let foot = -Infinity;
    await fly(Math.ceil(2 * FLOOR_RISE_ONE_WAY_S * 60), () => {
      const b = box()!;
      top = Math.min(top, b[1]!);
      foot = Math.max(foot, b[3]!);
      ys.push((b[1]! + b[3]!) / 2);
    });
    expect(top).toBeGreaterThanOrEqual(PHONE_SKY_TOP_PX + PHONE_BAND_CLEAR_PX - PHONE_FIT_TOLERANCE_PX);
    expect(foot).toBeLessThanOrEqual(readoutTop - PHONE_BAND_CLEAR_PX + PHONE_FIT_TOLERANCE_PX);
    // and it does rise and settle there
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(5);
  }, 30_000);
});

describe('a drag or a steering key at the floor stops both at once; Autopilot again brings them back', () => {
  // "at once": from the frame of the take, before the page has handed the steering over
  it('stops on the take itself, before the page hands the steering over', async () => {
    const { takes } = await atFloor(1440, 900, false);
    await fly(60);
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', key: 's' })));
    expect(takes).toHaveBeenCalledTimes(1);
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyS', key: 's' })));
    await fly(2);
    const { dx } = await slide(60);
    expect(sky().getAttribute('data-steering')).toBe('false');
    expect(Math.abs(dx)).toBeLessThan(0.25);
  }, 30_000);

  // the laptop's press on the sky gives the steering by the page itself, with no take in the layer
  it('stops when the page gives the steering by a press on the laptop\'s sky', async () => {
    const { tree, takes } = await atFloor(1440, 900, false);
    await fly(60);
    await act(async () => root.render(tree(true)));
    await fly(2);
    const { dx } = await slide(60);
    expect(takes).not.toHaveBeenCalled();
    expect(Math.abs(dx)).toBeLessThan(0.25);
  }, 30_000);

  it('a drag: the person\'s orbit rules, and once the hand lifts the sky stands and the suit settles', async () => {
    const { tree, takes } = await atFloor(1440, 900, false);
    await fly(90);
    expect(rise()).toBeGreaterThan(0.01);
    const rises: number[] = [rise()];
    const ev = (type: string, x: number) => act(() => void sky().dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 300 })));
    await ev('pointerdown', 700);
    for (let i = 1; i <= 12; i++) {
      await ev('pointermove', 700 + i * 5);
      if (i === 1) {
        expect(takes).toHaveBeenCalledTimes(1);
        await act(async () => root.render(tree(true)));
      }
      await fly(1);
      rises.push(rise());
    }
    await ev('pointerup', 760);
    // the drag's carry spent, the sky stands still: no slide of the floor's own
    await fly(120, () => rises.push(rise()));
    // the suit settled back, never jumping: no frame moves it more than the brake's smoothing allows (0.0032 a frame at most)
    for (let i = 1; i < rises.length; i++) expect(Math.abs(rises[i]! - rises[i - 1]!)).toBeLessThan(0.004);
    const { dx } = await slide(60);
    expect(Math.abs(dx)).toBeLessThan(0.25);
    expect(rise()).toBeLessThan(0.001);
  }, 30_000);

  it('a steering key: S at the floor takes the steering and the slide stops', async () => {
    const { tree, takes } = await atFloor(1440, 900, false);
    await fly(60);
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', key: 's' })));
    expect(takes).toHaveBeenCalledTimes(1);
    await act(async () => root.render(tree(true)));
    await fly(30);
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyS', key: 's' })));
    await fly(60);
    const { dx } = await slide(60);
    expect(Math.abs(dx)).toBeLessThan(0.25);
    expect(rise()).toBeLessThan(0.001);
    // Autopilot again: the approach from where the camera stands, at the floor, and the slow orbit with it
    await act(async () => root.render(tree(false)));
    await fly(60);
    expect(layer().getAttribute('data-autopilot')).toBe('floor');
    const back = await slide(120);
    expect(back.dx / 1440).toBeLessThan(-FLOOR_ORBIT_WIDTH_PER_S * 0.8);
    expect(rise()).toBeGreaterThan(0);
  }, 30_000);
});
