// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { raDecToUnitVector } from '@albedian/camera-rig';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { FlightStarsLayer, type OpenFlightTiles } from '../FlightStarsLayer.js';
import type { CraftRenderer } from '../FlightCraftLayer.js';
import { CRAFTS } from '../crafts.js';
import { ARRIVAL_CLEAR_PX, ARRIVAL_MARK_HALF_PX } from '../arrival.js';
import { PHONE_BAND_CLEAR_PX, PHONE_FIT_TOLERANCE_PX, PHONE_SKY_TOP_PX, phoneCraftFraming } from '../craftScene.js';
import { GO_THERE_APPROACH_S } from '../nearStar.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';
import { boxModel } from './hangarParts.js';

// craft-star-clear-steer-one (SPATIAL's proposal in craft-phone-frame-two's report, yes 29 Nov 06:42): on the phone, while
// the star flown to is held at its resting point (the flight flying on its own through the approach and at the floor,
// and a drag round the star, which holds it there), the chase framing keeps the craft's box clear of the star's mark by
// the arrival's clearance (ARRIVAL_MARK_HALF_PX and ARRIVAL_CLEAR_PX, UIUX-arrivalstar 16:32): up first, smaller only
// where up is not enough, and whole inside the band, as at the arrival's resting place. Measured from each craft's own
// phone file, part by part, against where the layer says the star stands.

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

const W = 390;
const H = 844;
const READOUT_TOP = 448;
const TO_FLOOR = Math.ceil((GO_THERE_APPROACH_S + 1) * 60);
const REACH = ARRIVAL_MARK_HALF_PX + ARRIVAL_CLEAR_PX;
// the fit's own tolerance, and data-box's rounding to a tenth of a pixel
const TOL = PHONE_FIT_TOLERANCE_PX + 0.05;
const BAND = { top: PHONE_SKY_TOP_PX + PHONE_BAND_CLEAR_PX, foot: READOUT_TOP - PHONE_BAND_CLEAR_PX, left: PHONE_BAND_CLEAR_PX, right: W - PHONE_BAND_CLEAR_PX };

/** One drawn frame: the craft's box, the star, whether over the star's mark or out of the band, and the flight's state. */
interface Frame { t: number; box: [number, number, number, number]; over: boolean; onMark: boolean; outOfBand: boolean; state: string; label: string }
let clock = 0;
function look(): Frame | null {
  const b = container.querySelector('[data-testid="flight-craft"]')?.getAttribute('data-box')?.split(',').map(Number);
  const s = layer().getAttribute('data-star-px')?.split(',').map(Number);
  if (!b || !s) return null;
  const [x0, y0, x1, y1] = b as [number, number, number, number];
  const [sx, sy] = s as [number, number];
  const state = layer().getAttribute('data-autopilot') ?? 'steered';
  return {
    t: clock, box: [x0, y0, x1, y1], state,
    over: x1 > sx - REACH + TOL && x0 < sx + REACH - TOL && y1 > sy - REACH + TOL && y0 < sy + REACH - TOL,
    // on the star's mark itself, not only inside the clearance about it
    onMark: x1 > sx - ARRIVAL_MARK_HALF_PX && x0 < sx + ARRIVAL_MARK_HALF_PX && y1 > sy - ARRIVAL_MARK_HALF_PX && y0 < sy + ARRIVAL_MARK_HALF_PX,
    outOfBand: y0 < BAND.top - TOL || y1 > BAND.foot + TOL || x0 < BAND.left - TOL || x1 > BAND.right + TOL,
    label: `${clock.toFixed(3)} s ${state}: box ${b.map((v) => v.toFixed(1)).join(',')} star ${sx.toFixed(1)},${sy.toFixed(1)}`,
  };
}
async function record(n: number, out: Frame[]) {
  for (let i = 0; i < n; i++) {
    await fly(1);
    clock += 1 / 60;
    const f = look();
    if (f) out.push(f);
  }
}

/**
 * AUDIT-D's measure of a hop (verdict on 8d8b259af): a frame that moves the craft's box (its centre or its height) more
 * than HOP_PX beyond the larger move of the frames either side of it.
 */
const HOP_PX = 3;
function hops(frames: readonly Frame[]): string[] {
  const move = (a: Frame, b: Frame) => {
    const c = (f: Frame) => [(f.box[0] + f.box[2]) / 2, (f.box[1] + f.box[3]) / 2, f.box[3] - f.box[1]];
    const [ax, ay, ah] = c(a);
    const [bx, by, bh] = c(b);
    return Math.max(Math.abs(bx! - ax!), Math.abs(by! - ay!), Math.abs(bh! - ah!));
  };
  const out: string[] = [];
  for (let i = 2; i < frames.length - 1; i++) {
    const here = move(frames[i - 1]!, frames[i]!);
    const around = Math.max(move(frames[i - 2]!, frames[i - 1]!), move(frames[i]!, frames[i + 1]!));
    if (here > around + HOP_PX) out.push(`${frames[i]!.label}: ${here.toFixed(1)} px against ${around.toFixed(1)}`);
  }
  return out;
}

/** Go there on the phone flown on its own with `id` in the chase, from the hand-over to the floor and two seconds there. */
async function flyOnItsOwn(id: string, reduced = false) {
  clock = 0;
  const takes = vi.fn();
  const tree = (steering: boolean) =>
    createElement(FlightStarsLayer, {
      session: there(reduced), viewportWidthPx: W, viewportHeightPx: H, phone: true, openTiles, steering, autopilot: true, onPressSky: () => {}, onTakeSteering: takes,
      craftFraming: phoneCraftFraming(W, READOUT_TOP), craft: CRAFTS[id]!, craftLoad: boxModel(id), makeCraftRenderer,
    } as never);
  await act(async () => root.render(tree(false)));
  await act(async () => await new Promise((r) => setTimeout(r, 0)));
  const frames: Frame[] = [];
  await record(TO_FLOOR + 120, frames);
  const own = frames.filter((f) => f.state !== 'steered');
  const floorAt = own.find((f) => f.state === 'floor')?.t ?? Infinity;
  return { tree, takes, own, floorAt };
}

/** The lift settles within five of its 0.2 s time constants once what it follows stops moving: from 1 s after the floor. */
const SETTLED_S = 1;

// The craft craft-phone-frame-two's live takes found over the star's mark on the approach or at the floor at 390 by 844
// (IBEX, Cassini, NEAR Shoemaker), and the suit, the default craft
const CRAFT_IDS = ['ibex', 'cassini', 'near-shoemaker', 'astronaut-emu'] as const;

describe('on the phone the chase craft keeps clear of the star it flies to (craft-star-clear-steer-one)', { timeout: 60_000 }, () => {
  for (const id of CRAFT_IDS) {
    it(`${id}: whole in the band on every frame flown on its own, no frame a hop, and clear of the star's mark once the lift has settled at the floor`, async () => {
      const { own, floorAt } = await flyOnItsOwn(id);
      expect(own.length).toBeGreaterThan(TO_FLOOR / 2);
      expect(Number.isFinite(floorAt)).toBe(true);
      expect(own.filter((f) => f.outOfBand).map((f) => f.label).slice(0, 4)).toEqual([]);
      // version two (AUDIT-D): the clearance's lift eased in, never a jump
      expect(hops(own).slice(0, 4)).toEqual([]);
      const settled = own.filter((f) => f.t >= floorAt + SETTLED_S);
      expect(settled.length).toBeGreaterThan(30);
      expect(settled.filter((f) => f.over).map((f) => f.label).slice(0, 4)).toEqual([]);
      if (process.env.CSSC_PROBE) {
        let run = 0;
        let longest = 0;
        for (const f of own) longest = Math.max(longest, (run = f.over ? run + 1 : 0));
        console.log(`${id}: ${own.filter((f) => f.over).length} of ${own.length} frames inside the clearance, longest ${(longest / 60).toFixed(2)} s, ${own.filter((f) => f.onMark).length} on the mark; hops in the first second ${hops(own.filter((f) => f.t < 1.05)).length}; floor at ${floorAt.toFixed(2)} s`);
      }
    });
  }

  it('cassini: still clear while the person\'s drag goes round the star, which holds it at its resting point, with no hop at the take', async () => {
    const { tree, takes, own } = await flyOnItsOwn('cassini');
    const frames: Frame[] = [...own.slice(-3)];
    const ev = (type: string, x: number) => act(() => void sky().dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 300 })));
    await ev('pointerdown', 200);
    for (let i = 1; i <= 20; i++) {
      await ev('pointermove', 200 + i * 6);
      if (i === 1) {
        expect(takes).toHaveBeenCalledTimes(1);
        await act(async () => root.render(tree(true)));
        // the frame the page's own render draws as it hands the steering over, before the loop's next
        const handed = look();
        expect(handed).not.toBeNull();
        expect(handed!.over).toBe(false);
      }
      await record(1, frames);
    }
    await ev('pointerup', 320);
    const released = clock;
    await record(120, frames);
    expect(frames.length).toBeGreaterThan(120);
    expect(frames.at(-1)!.t - released).toBeGreaterThan(SETTLED_S);
    // the drag turns the craft slowly, and a slow change of the lift is drawn as it comes: clear of the whole clearance
    // on every frame of the drag and its carry, never a hop
    expect(frames.filter((f) => f.over || f.onMark || f.outOfBand).map((f) => f.label).slice(0, 4)).toEqual([]);
    expect(hops(frames).slice(0, 4)).toEqual([]);
  });

  // AUDIT-D's point two: once a turn lets the star go the clearance ends, and the craft goes back without a jump
  it('ibex: when a key turn lets the star go, the craft eases back to its own place in the band, never a hop', async () => {
    const { tree, own } = await flyOnItsOwn('ibex');
    const frames: Frame[] = [...own.slice(-3)];
    const liftedFoot = own.at(-1)!.box[3];
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', key: 'ArrowLeft' })));
    await act(async () => root.render(tree(true)));
    await record(60, frames);
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft', key: 'ArrowLeft' })));
    await record(60, frames);
    expect(frames.filter((f) => f.outOfBand).map((f) => f.label).slice(0, 4)).toEqual([]);
    expect(hops(frames).slice(0, 4)).toEqual([]);
    // it was lifted clear and is now drawn lower, where the band alone puts it
    expect(frames.at(-1)!.box[3]).toBeGreaterThan(liftedFoot + 5);
  });

  it('ibex under Reduce Motion: standing at the floor clear of the star\'s mark from its first frame there', async () => {
    const { own } = await flyOnItsOwn('ibex', true);
    expect(own.length).toBeGreaterThan(60);
    expect(own.filter((f) => f.over || f.outOfBand).map((f) => f.label).slice(0, 4)).toEqual([]);
  });
});
