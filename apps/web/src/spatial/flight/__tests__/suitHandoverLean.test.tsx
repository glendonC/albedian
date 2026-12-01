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

// suit-handover-lean-one (LEAD ANSWER to SPATIAL, 1 Dec 13:17, AUDIT-D's flight measure on main 5fe7afd71, break two):
// with the suit chosen, where a flight there is handed to the chase the suit hopped 34 px in one frame (20 left, 34 up;
// the frames either side under 1 px): the hand-over eased its framing, facing and heading from where it was drawn, but
// not the suit's own lean (aliveRotation: 20 degrees even at rest speed, where a spacecraft has none), which came in
// whole on the chase's first frame. The lean now goes over with the rest of the hand-over, from the pose last drawn.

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
// a tall figure, as the suit stands: its lean moves its box's top and side
const craftLoad = async () => {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 2, 0.5), new THREE.MeshStandardMaterial()));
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

const craftEl = () => container.querySelector('[data-testid="flight-craft"]');
const box = () => craftEl()?.getAttribute('data-box')?.split(',').map(Number) ?? null;
const pose = () => craftEl()?.getAttribute('data-pose') ?? null;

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

/** The flight there's last frames at rest, then the chase; every box drawn, and the index of the first chase frame. */
async function handOver(w: number, h: number, phone: boolean, reduced = false) {
  const tree = (s: ObservationSession) =>
    createElement(FlightStarsLayer, {
      session: s, viewportWidthPx: w, viewportHeightPx: h, phone, openTiles, steering: false, autopilot: true, onPressSky: () => {},
      ...(phone ? { craftFraming: phoneCraftFraming(w, h - 220) } : {}),
      craft: CRAFTS['astronaut-emu']!, craftLoad, makeCraftRenderer,
    } as never);
  await act(async () => root.render(tree(arriving(0.9, reduced))));
  await act(async () => await new Promise((r) => setTimeout(r, 0)));
  const boxes: number[][] = [];
  const poses: (string | null)[] = [];
  const keep = () => {
    const b = box();
    if (b) {
      boxes.push(b);
      poses.push(pose());
    }
  };
  for (let i = 1; i <= 10; i++) {
    await act(async () => root.render(tree(arriving(0.9 + i * 0.01, reduced))));
    await fly(1);
    keep();
  }
  await fly(Math.ceil(HANDOVER_EASE_S * 60) + 40, keep);
  return { boxes, poses, firstChase: poses.indexOf('chase') };
}

describe('the suit leans into the chase with the rest of the hand-over (suit-handover-lean-one)', () => {
  for (const [w, h, phone] of [[1440, 900, false], [390, 844, true]] as const) {
    it(`${phone ? 'phone' : 'laptop'}: its first chase frame stands where it stood at rest, and no frame after hops`, async () => {
      const { boxes, firstChase } = await handOver(w, h, phone);
      expect(firstChase).toBeGreaterThan(2);
      const rest = boxes[firstChase - 1]!;
      const first = boxes[firstChase]!;
      if (process.env.SHL_PROBE) {
        console.log(`${phone ? 'phone' : 'laptop'} hops: ${hops(boxes).join(' | ')}`);
        console.log(boxes.slice(firstChase - 2, firstChase + 6).map((b) => b.map((v) => v.toFixed(1)).join(',')).join(' | '));
      }
      // on main the lean came in whole here: the box's top and left moved tens of pixels in this one frame
      for (let k = 0; k < 4; k++) expect(Math.abs(first[k]! - rest[k]!)).toBeLessThan(3);
      expect(hops(boxes).slice(0, 4)).toEqual([]);
      // and the lean is there once the hand-over is over: the last frames stand still, away from the rest framing
      const last = boxes.slice(-10);
      for (let i = 1; i < last.length; i++) for (let k = 0; k < 4; k++) expect(Math.abs(last[i]![k]! - last[i - 1]![k]!)).toBeLessThan(1);
    });
  }

  it('under Reduce Motion the suit stands in the chase, its lean included, from the chase\'s first frame', async () => {
    const { boxes, firstChase } = await handOver(1440, 900, false, true);
    expect(firstChase).toBeGreaterThan(0);
    const settled = boxes.at(-1)!;
    for (const b of boxes.slice(firstChase)) for (let k = 0; k < 4; k++) expect(Math.abs(b[k]! - settled[k]!)).toBeLessThan(3);
  });
});
