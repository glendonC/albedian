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
import { HANDOVER_EASE_S, type CraftRenderer } from '../FlightCraftLayer.js';
import { CRAFTS } from '../crafts.js';
import { phoneCraftFraming } from '../craftScene.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

// craft-handover-ease-one (SPATIAL's walk of the flight, 30 Nov, break eight): on Go there with a craft chosen, where the
// flight is handed to the steering frame the craft went in one frame from the page's arrival framing, seen at rest, to the
// chase's framing seen from behind (167 px and two thirds larger on the laptop, 66 px on the phone). It now goes over as
// the flight comes up to speed, from where it was drawn: no frame a hop by AUDIT-D's measure, the chase's own place reached.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function arriving(progress: number, reduced = false): ObservationSession {
  const base = createSyntheticCalibratedSession();
  const session = { ...base, reducedMotion: reduced, sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 1920, height: 1080, durationMs: 0 }, spatialView: { ...base.spatialView, mode: 'source_2d' } } as ObservationSession;
  const star = session.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc)!;
  const gone = dispatchAlbedianAction(session, { type: 'space.enter', requestId: 'go', expectedViewRevision: session.viewRevision, findingId: star.id, distancePolicy: 'measured_or_estimated' } as never).session;
  return { ...gone, spatialView: { ...gone.spatialView, transitionPhase: progress >= 1 ? 'at_space' : 'phase_b_sky_to_space', transitionProgress: Math.min(1, progress) } } as ObservationSession;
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

const box = () => container.querySelector('[data-testid="flight-craft"]')?.getAttribute('data-box')?.split(',').map(Number) ?? null;

async function fly(n: number, each?: () => void) {
  for (let r = 0; r < n; r++) {
    now += 1000 / 60;
    const due = [...frames.values()];
    frames.clear();
    await act(async () => {
      for (const cb of due) cb(now);
    });
    each?.();
  }
}

/** AUDIT-D's hop: a frame moving the craft's box (centre or height) more than 3 px beyond the larger move either side. */
function hops(boxes: readonly (readonly number[])[]): string[] {
  const c = (b: readonly number[]) => [(b[0]! + b[2]!) / 2, (b[1]! + b[3]!) / 2, b[3]! - b[1]!];
  const move = (a: readonly number[], b: readonly number[]) => {
    const [ax, ay, ah] = c(a);
    const [bx, by, bh] = c(b);
    return Math.max(Math.abs(bx! - ax!), Math.abs(by! - ay!), Math.abs(bh! - ah!));
  };
  const out: string[] = [];
  for (let i = 2; i < boxes.length - 1; i++) {
    const here = move(boxes[i - 1]!, boxes[i]!);
    const around = Math.max(move(boxes[i - 2]!, boxes[i - 1]!), move(boxes[i]!, boxes[i + 1]!));
    if (here > around + 3) out.push(`frame ${i}: ${here.toFixed(1)} px against ${around.toFixed(1)}`);
  }
  return out;
}

describe('the craft changes hands at the hand-over with no hop (craft-handover-ease-one)', () => {
  for (const [w, h, phone] of [[1440, 900, false], [390, 844, true]] as const) {
    it(`${phone ? 'phone' : 'laptop'}: from its arrival framing to the chase's, eased as the flight comes up to speed`, async () => {
      const tree = (s: ObservationSession) =>
        createElement(FlightStarsLayer, {
          session: s, viewportWidthPx: w, viewportHeightPx: h, phone, openTiles, steering: false, autopilot: true, onPressSky: () => {},
          ...(phone ? { craftFraming: phoneCraftFraming(w, h - 220) } : {}),
          craft: CRAFTS['voyager-1']!, craftLoad, makeCraftRenderer,
        } as never);
      // the flight there's last frames, the craft drawn at the page's arrival framing
      await act(async () => root.render(tree(arriving(0.9))));
      await act(async () => await new Promise((r) => setTimeout(r, 0)));
      const boxes: number[][] = [];
      for (let i = 1; i <= 10; i++) {
        await act(async () => root.render(tree(arriving(0.9 + i * 0.01))));
        await fly(1);
        const b = box();
        if (b) boxes.push(b);
      }
      expect(boxes.length).toBeGreaterThan(5);
      const arrived = boxes.length;
      // at rest there: the steering frame takes the flight, and the craft its chase framing
      await fly(90, () => {
        const b = box();
        if (b) boxes.push(b);
      });
      expect(boxes.length).toBeGreaterThan(arrived + 60);
      if (process.env.CHE_PROBE) {
        console.log(`${phone ? 'phone' : 'laptop'} hops: ${hops(boxes).join(' | ')}`);
        console.log(boxes.slice(Math.max(0, arrived - 3), arrived + 12).map((b, k) => `${Math.max(0, arrived - 3) + k}: ${b.map((v) => v.toFixed(0)).join(',')}`).join(' | '));
      }
      expect(hops(boxes).slice(0, 4)).toEqual([]);
      // and it reaches the chase's own place: the last ten frames move under a pixel each
      const last = boxes.slice(-10);
      for (let i = 1; i < last.length; i++) for (let k = 0; k < 4; k++) expect(Math.abs(last[i]![k]! - last[i - 1]![k]!)).toBeLessThan(1);
    });
  }

  it('under Reduce Motion it stands at the chase framing at once, as the clearance does', async () => {
    const tree = (s: ObservationSession) =>
      createElement(FlightStarsLayer, {
        session: s, viewportWidthPx: 1440, viewportHeightPx: 900, phone: false, openTiles, steering: false, autopilot: true, onPressSky: () => {},
        craft: CRAFTS['voyager-1']!, craftLoad, makeCraftRenderer,
      } as never);
    await act(async () => root.render(tree(arriving(0.9, true))));
    await act(async () => await new Promise((r) => setTimeout(r, 0)));
    const boxes: number[][] = [];
    for (let i = 1; i <= 10; i++) {
      await act(async () => root.render(tree(arriving(0.9 + i * 0.01, true))));
      await fly(1);
      const b = box();
      if (b) boxes.push(b);
    }
    await fly(30, () => {
      const b = box();
      if (b) boxes.push(b);
    });
    // one frame takes it from where it was at rest to the chase's own framing, and every frame after stands there
    const moved = (a: readonly number[], b: readonly number[]) => Math.max(Math.abs((b[0]! + b[2]!) / 2 - (a[0]! + a[2]!) / 2), Math.abs((b[1]! + b[3]!) / 2 - (a[1]! + a[3]!) / 2), Math.abs(b[3]! - b[1]! - (a[3]! - a[1]!)), Math.abs(b[2]! - b[0]! - (a[2]! - a[0]!)));
    const taken = boxes.findIndex((b, i) => i > 0 && moved(boxes[i - 1]!, b) > 50);
    expect(taken).toBeGreaterThan(0);
    for (const b of boxes.slice(taken + 1)) for (let k = 0; k < 4; k++) expect(Math.abs(b[k]! - boxes[taken]![k]!)).toBeLessThan(3);
  });

  it('and Reduce Motion asked while it changes hands stands it at the chase framing on the next frame', async () => {
    const tree = (s: ObservationSession) =>
      createElement(FlightStarsLayer, {
        session: s, viewportWidthPx: 1440, viewportHeightPx: 900, phone: false, openTiles, steering: false, autopilot: true, onPressSky: () => {},
        craft: CRAFTS['voyager-1']!, craftLoad, makeCraftRenderer,
      } as never);
    await act(async () => root.render(tree(arriving(0.9))));
    await act(async () => await new Promise((r) => setTimeout(r, 0)));
    for (let i = 1; i <= 10; i++) {
      await act(async () => root.render(tree(arriving(0.9 + i * 0.01))));
      await fly(1);
    }
    // a third of the way through the change of hands, still moving
    await fly(Math.round((HANDOVER_EASE_S * 60) / 3));
    const before = box()!;
    await fly(1);
    const easing = box()!;
    const move = (a: readonly number[], b: readonly number[]) => Math.max(...[0, 1, 2, 3].map((k) => Math.abs(b[k]! - a[k]!)));
    expect(move(before, easing)).toBeGreaterThan(3);
    // Reduce Motion asked: the next frame is the chase's own framing, and no frame after moves as the ease did
    await act(async () => root.render(tree(arriving(1, true))));
    const boxes: number[][] = [];
    await fly(10, () => boxes.push(box()!));
    for (let i = 1; i < boxes.length; i++) expect(move(boxes[i - 1]!, boxes[i]!)).toBeLessThan(3);
    expect(move(easing, boxes[0]!)).toBeGreaterThan(10);
  });
});
