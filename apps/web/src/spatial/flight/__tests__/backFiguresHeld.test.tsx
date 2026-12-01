// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { raDecToUnitVector, resolveFindingParsecPosition, type Vec3 } from '@albedian/camera-rig';
import { dispatchAlbedianAction, returnCheckpointOf } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { FlightStarsLayer, type OpenFlightTiles } from '../FlightStarsLayer.js';
import { GO_THERE_APPROACH_S } from '../nearStar.js';
import { FLIGHT_MS, flightCurve } from '../../../hooks/useCameraFlightAnimation.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

// back-figures-held-one (LEAD ANSWER to SPATIAL, 1 Dec 13:17, AUDIT-D's flight measure on main 5fe7afd71, break three):
// at Back to Moment the readout's figure turned from "29.9 au to Tarazed" to "1.00 ly to Tarazed" in its first frame while
// its words were still on screen leaving: the layer told the page it had no figures as the way back began, and the page
// fell back to the session's own figure, the flight's rest a light year out. The motion record has the words leave by
// words out as they stand: through the way back the page keeps the figures it was last told, and hears "none" once the
// way back is over, the layer leaves, or a flight there begins again.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Told = { fromEarthPc: number; toStarPc: number; speedPcPerS: number; atFloor: boolean | null } | null;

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

const layer = () => container.querySelector('[data-testid="flight-stars"]');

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

/** useCameraFlightAnimation's travel point (its logDistanceOrigin, copied): on the line from `from` to `to`, in log distance. */
function logDistanceOrigin(from: readonly number[], to: readonly number[], star: readonly number[], q: number): Vec3 {
  if (q <= 0) return [from[0]!, from[1]!, from[2]!];
  if (q >= 1) return [to[0]!, to[1]!, to[2]!];
  const d0 = Math.hypot(from[0]! - star[0]!, from[1]! - star[1]!, from[2]! - star[2]!);
  const d1 = Math.hypot(to[0]! - star[0]!, to[1]! - star[1]!, to[2]! - star[2]!);
  const share = (d0 - d0 * Math.pow(d1 / d0, q)) / (d0 - d1 || 1);
  return [0, 1, 2].map((i) => Number((from[i]! + (to[i]! - from[i]!) * share).toFixed(4))) as Vec3;
}

/** Back to Moment's travel as animateReturnToMoment steps it, one session a frame (backFloorNoJump.test.tsx's). */
function travelBack(session: ObservationSession): ObservationSession[] {
  const from = [...session.spatialView.observerOriginParsec] as Vec3;
  const home = [...(returnCheckpointOf(session)?.spatialView.observerOriginParsec ?? [0, 0, 0])] as Vec3;
  const picked = session.observationSolution!.findings.find((f) => f.id === session.selectedFindingId)!;
  const star = resolveFindingParsecPosition(picked)!;
  const out: ObservationSession[] = [];
  for (let ms = 0; ; ms += 1000 / 60) {
    const u = 1 - flightCurve(ms / FLIGHT_MS);
    if (u < 0.5) break;
    const q = (u - 0.5) / 0.5;
    out.push({
      ...session,
      spatialView: { ...session.spatialView, mode: 'catalog_3d', transitionPhase: 'phase_b_sky_to_space', transitionProgress: Number(q.toFixed(3)), observerOriginParsec: q >= 1 ? from : logDistanceOrigin(home, from, star, q) },
    } as ObservationSession);
  }
  return out;
}

const TO_FLOOR = Math.ceil((GO_THERE_APPROACH_S + 1) * 60);
const SIZES = [
  { name: 'phone', w: 390, h: 844, phone: true },
  { name: 'laptop', w: 1440, h: 900, phone: false },
] as const;

async function atTheFloor(size: (typeof SIZES)[number], steered: boolean, told: Told[]) {
  const session = there();
  const tree = (s: ObservationSession, steering: boolean) =>
    createElement(FlightStarsLayer, {
      session: s, viewportWidthPx: size.w, viewportHeightPx: size.h, phone: size.phone, openTiles, steering, autopilot: true,
      onPressSky: () => {}, onTakeSteering: () => {}, craft: null, onSteer: (state: Told) => told.push(state),
    } as never);
  await act(async () => root.render(tree(session, false)));
  await act(async () => await new Promise((r) => setTimeout(r, 0)));
  await fly(TO_FLOOR);
  expect(layer()!.getAttribute('data-autopilot')).toBe('floor');
  if (steered) {
    await act(async () => root.render(tree(session, true)));
    await fly(30);
  }
  // the flight told its figures, the last of them standing on screen as Back to Moment is pressed
  await fly(6);
  const last = told.at(-1);
  expect(last).not.toBeNull();
  return { session, tree, last: last! };
}

describe('Back to Moment keeps the readout\'s figures as they stood while its words leave (back-figures-held-one)', () => {
  for (const size of SIZES) {
    for (const steered of [false, true]) {
      it(`${size.name}, ${steered ? 'steered' : 'on its own'}: no figure is told through the way back, and none once it is over`, async () => {
        const told: Told[] = [];
        const { session, tree, last } = await atTheFloor(size, steered, told);
        const before = told.length;
        // the way back, frame by frame: the page hears nothing new, so it keeps the figures it shows (on main it heard
        // "none" in the first frame and showed the session's figure, a light year from the star)
        for (const s of travelBack(session)) {
          await act(async () => root.render(tree(s, steered)));
          await fly(1);
        }
        expect(told.slice(before)).toEqual([]);
        expect(told.at(-1)).toEqual(last);
        // the moment restored (the photo's own view, the layer still mounted for a frame): now the page hears "none"
        const home = returnCheckpointOf(session)!;
        await act(async () => root.render(tree({ ...session, spatialView: home.spatialView } as ObservationSession, false)));
        await fly(1);
        expect(told.slice(before)).toEqual([null]);
      });
    }
  }

  it('a flight there begun again during the way back hears "none" at once, never the last flight\'s figures', async () => {
    const told: Told[] = [];
    const { session, tree } = await atTheFloor(SIZES[1], false, told);
    const legs = travelBack(session);
    for (const s of legs.slice(0, 10)) {
      await act(async () => root.render(tree(s, false)));
      await fly(1);
    }
    const before = told.length;
    // Go there pressed while still on the way back: the flight there's first half, the photo to the sky
    await act(async () => root.render(tree({ ...session, spatialView: { ...session.spatialView, transitionPhase: 'phase_a_photo_to_sky', transitionProgress: 0.4 } } as ObservationSession, false)));
    await fly(1);
    expect(told.slice(before)).toEqual([null]);
  });

  it('the layer leaving during the way back tells the page "none", so no figure outlives its flight', async () => {
    const told: Told[] = [];
    const { session, tree } = await atTheFloor(SIZES[0], false, told);
    for (const s of travelBack(session).slice(0, 10)) {
      await act(async () => root.render(tree(s, false)));
      await fly(1);
    }
    const before = told.length;
    await act(async () => root.render(createElement('div')));
    expect(told.slice(before)).toEqual([null]);
  });
});
