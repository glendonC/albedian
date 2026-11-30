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
import { nearStarFloorPc } from '../nearStar.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

// drag-speed-line-one (SPATIAL's walk of the flight, 30 Nov, break one): at the star's floor a drag goes round the star
// as the arrow keys do, but the speed line told the pace's own step (on main "0.205 km each second" while the view swung
// round at 3.24 au); the speed told while a drag goes round the star is the whole way the camera flew each second, as it
// is for the keys and the flight's own orbit (floor-alive-one with UIUX's F4).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function there(): ObservationSession {
  const base = createSyntheticCalibratedSession();
  const session = { ...base, reducedMotion: true, sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 1920, height: 1080, durationMs: 0 }, spatialView: { ...base.spatialView, mode: 'source_2d' } } as ObservationSession;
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

/** The star flown to's own row (as floorTurnKey.test.tsx places it), so the flight under Reduce Motion stands at its floor. */
function theRow(w: number, h: number) {
  const ref = flightCameraOf(there(), w, h)!.referencePc;
  const d = Math.hypot(ref[0], ref[1], ref[2]);
  const u = [ref[0] / d, ref[1] / d, ref[2] / d];
  const p = Math.abs(u[2]!) < 0.9 ? [-u[1]!, u[0]!, 0] : [0, -u[2]!, u[1]!];
  const pn = Math.hypot(p[0]!, p[1]!, p[2]!);
  const directions = new Float32Array([u[0]! + (1e-4 * p[0]!) / pn, u[1]! + (1e-4 * p[1]!) / pn, u[2]! + (1e-4 * p[2]!) / pn]);
  const tile: CatalogStarCoreTile = { ...elsewhere, pix: 2, directions, distancePc: new Float32Array([d * 1.01]), magnitude: new Float32Array([0.13]) };
  return { tile, floorPc: nearStarFloorPc({ earthPc: tile.distancePc[0]!, magnitude: 0.13 }) };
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
/** The camera's place, the last three of the layer's `data-near` (floor-turn-key-one). */
const at = (): number[] => layer().getAttribute('data-near')!.split(' ').map(Number).slice(4, 7);

async function tick(rounds: number) {
  for (let r = 0; r < rounds; r++) {
    now += 1000 / 60;
    const due = frames.splice(0);
    await act(async () => {
      for (const cb of due) cb(now);
    });
  }
}

type Report = { toStarPc: number; speedPcPerS: number; atFloor?: boolean | null } | null;

describe('the speed told while a drag goes round the star at its floor is the way flown (drag-speed-line-one)', () => {
  for (const [w, h, phone] of [[1440, 900, false], [390, 844, true]] as const) {
    it(`${phone ? 'phone' : 'laptop'}: while the hand drags round the star the speed told is the distance flown each second, and nothing once it lets go`, async () => {
      const { tile, floorPc } = theRow(w, h);
      const openTiles: OpenFlightTiles = async (onTile) => {
        onTile(tile);
        return { setView: () => {}, dispose: () => {}, loadFirst: () => Promise.resolve() };
      };
      const reports: Report[] = [];
      const tree = (steering: boolean) =>
        createElement(FlightStarsLayer, { session: there(), viewportWidthPx: w, viewportHeightPx: h, phone, openTiles, autopilot: true, steering, onPressSky: () => {}, onSteer: (r: Report) => reports.push(r) } as never);
      await act(async () => root.render(tree(false)));
      await tick(4);
      // as the page passes it: the press on the sky gives the steering to the hand
      await act(async () => root.render(tree(true)));
      await tick(4);
      const told = () => reports.filter((r): r is NonNullable<Report> => r !== null).at(-1)!;
      expect(told().atFloor).toBe(true);
      const sky = container.querySelector('[data-testid="flight-sky"]')!;
      const ev = (type: string, x: number, y: number) => act(() => void sky.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y })));
      let x = w * 0.3;
      const y = h * 0.4;
      await ev('pointerdown', x, y);
      const pairs: [number, number][] = [];
      let was = at();
      for (let i = 0; i < 40; i++) {
        x += 6;
        await ev('pointermove', x, y);
        await tick(1);
        const here = at();
        const flown = Math.hypot(here[0]! - was[0]!, here[1]! - was[1]!, here[2]! - was[2]!) * 60;
        if (i >= 10) pairs.push([told().speedPcPerS, flown]);
        was = here;
      }
      await ev('pointerup', x, y);
      // the hand goes round the star at the floor: the way flown each second is a real share of the floor's own length
      const flownMean = pairs.reduce((n, p) => n + p[1], 0) / pairs.length;
      expect(flownMean).toBeGreaterThan(floorPc * 0.05);
      // and the speed told is that way (the readout's figures are a few, so within one percent on every frame)
      for (const [said, flown] of pairs) expect(Math.abs(said / flown - 1)).toBeLessThan(0.01);
      // let go (Reduce Motion: no carry), the speed told falls to nothing
      await tick(10);
      expect(told().speedPcPerS).toBeLessThan(floorPc * 1e-3);
    });
  }
});
