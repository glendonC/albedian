// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { ObservationSession } from '@albedian/contracts';
import { raDecToUnitVector, resolveFindingParsecPosition, type Vec3 } from '@albedian/camera-rig';
import { dispatchAlbedianAction, returnCheckpointOf } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { FlightStarsLayer, type OpenFlightTiles } from '../FlightStarsLayer.js';
import type { CraftRenderer } from '../FlightCraftLayer.js';
import { CRAFTS } from '../crafts.js';
import { phoneCraftFraming } from '../craftScene.js';
import { flightCameraOf } from '../flightFrame.js';
import { GO_THERE_APPROACH_S } from '../nearStar.js';
import { FLIGHT_MS, flightCurve } from '../../../hooks/useCameraFlightAnimation.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

// back-floor-no-jump-one (LEAD ANSWER to SPATIAL, 30 Nov 05:02, from MOTION's walk point three): Back to Moment pressed
// at the star's floor took the view in one frame from the floor to the there pose a light year out, the Milky Way's dome
// gone with it and the craft thrown to its arrival framing. The way back now leaves from where the flight stands: its
// first frame is the floor's last, its distance to the star grows by Back to Moment's own travel, the dome stays and the
// craft never hops, flown on its own and steered.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
const makeCraftRenderer = (): CraftRenderer => ({ setPixelRatio: () => {}, setSize: () => {}, setClearColor: () => {}, clear: () => {}, dispose: () => {}, render: () => {} });
const craftLoad = async () => {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.5), new THREE.MeshStandardMaterial()));
  return g;
};

let container: HTMLDivElement;
let root: Root;
// the frames asked for, by id, so a cancelled one never runs (as in a browser: the loop the way back stops is stopped)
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
const box = () => container.querySelector('[data-testid="flight-craft"]')?.getAttribute('data-box')?.split(',').map(Number) ?? null;
const dome = () => container.querySelector('[data-testid="flight-dome"]');
/** The drawn camera (data-drawn, the loop's while it flies, the render's after): its place, its look, the steering shift. */
const drawnNow = () => {
  const v = layer().getAttribute('data-drawn')!.split(',').map(Number);
  return { place: [v[0]!, v[1]!, v[2]!] as Vec3, look: [v[3]!, v[4]!, v[5]!] as Vec3, shift: [v[6]!, v[7]!] as const };
};
const placeNow = (): Vec3 => drawnNow().place;
const turnRad = (a: Vec3, b: Vec3) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));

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

/** useCameraFlightAnimation's travel point (its logDistanceOrigin, copied): on the line from `from` to `to`, in log distance. */
function logDistanceOrigin(from: readonly number[], to: readonly number[], star: readonly number[], q: number): Vec3 {
  if (q <= 0) return [from[0]!, from[1]!, from[2]!];
  if (q >= 1) return [to[0]!, to[1]!, to[2]!];
  const d0 = Math.hypot(from[0]! - star[0]!, from[1]! - star[1]!, from[2]! - star[2]!);
  const d1 = Math.hypot(to[0]! - star[0]!, to[1]! - star[1]!, to[2]! - star[2]!);
  const share = (d0 - d0 * Math.pow(d1 / d0, q)) / (d0 - d1 || 1);
  return [0, 1, 2].map((i) => Number((from[i]! + (to[i]! - from[i]!) * share).toFixed(4))) as Vec3;
}

/** Back to Moment's travel as animateReturnToMoment steps it, one session a frame, from its first frame to its last. */
function travelBack(session: ObservationSession): ObservationSession[] {
  const from = [...session.spatialView.observerOriginParsec] as Vec3;
  const home = [...(returnCheckpointOf(session)?.spatialView.observerOriginParsec ?? [0, 0, 0])] as Vec3;
  const anchor = (session.spatialView.lockedAnchorNdc ?? [0, 0]) as [number, number];
  const picked = session.observationSolution!.findings.find((f) => f.id === session.selectedFindingId)!;
  const star = resolveFindingParsecPosition(picked)!;
  const out: ObservationSession[] = [];
  for (let ms = 0; ; ms += 1000 / 60) {
    const u = 1 - flightCurve(ms / FLIGHT_MS);
    if (u < 0.5) break;
    const q = (u - 0.5) / 0.5;
    out.push({
      ...session,
      spatialView: {
        ...session.spatialView,
        mode: 'catalog_3d',
        transitionPhase: 'phase_b_sky_to_space',
        transitionProgress: Number(q.toFixed(3)),
        observerOriginParsec: q >= 1 ? from : logDistanceOrigin(home, from, star, q),
        fovVerticalDeg: Number((37.8 + (45.0 - 37.8) * q).toFixed(2)),
        frustumShiftNdc: [Number((anchor[0] * (1 - q) * 0.25).toFixed(4)), Number((anchor[1] * (1 - q) * 0.25).toFixed(4))],
      },
    } as ObservationSession);
  }
  return out;
}

/** AUDIT-D's hop: a frame moving the craft's box (centre or height) more than 3 px beyond the larger move either side. */
function hops(boxes: readonly (readonly number[])[], labels: readonly string[]): string[] {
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
    if (here > around + 3) out.push(`${labels[i]}: ${here.toFixed(1)} px against ${around.toFixed(1)}`);
  }
  return out;
}

const SIZES = [
  { name: 'phone', w: 390, h: 844, phone: true },
  { name: 'laptop', w: 1440, h: 900, phone: false },
] as const;
const TO_FLOOR = Math.ceil((GO_THERE_APPROACH_S + 1) * 60);

describe('Back to Moment from the star\'s floor leaves from where the flight stands (back-floor-no-jump-one)', () => {
  for (const size of SIZES) {
    for (const steered of [false, true]) {
      it(`${size.name}, ${steered ? 'steered' : 'on its own'}: no frame jumps away from the star, the dome stays and the craft never hops`, async () => {
        const session = there();
        // the phone's readout top as the page measures it: where it stands while flying, lower as it leaves on the way back
        const tree = (s: ObservationSession, steering: boolean, readoutTopPx = size.h - 220) =>
          createElement(FlightStarsLayer, {
            session: s, viewportWidthPx: size.w, viewportHeightPx: size.h, phone: size.phone, openTiles, steering, autopilot: true, onPressSky: () => {}, onTakeSteering: () => {},
            ...(size.phone ? { craftFraming: phoneCraftFraming(size.w, readoutTopPx) } : {}),
            craft: CRAFTS['astronaut-emu']!, craftLoad, makeCraftRenderer,
          } as never);
        await act(async () => root.render(tree(session, false)));
        await act(async () => await new Promise((r) => setTimeout(r, 0)));
        await fly(TO_FLOOR);
        expect(layer().getAttribute('data-autopilot')).toBe('floor');
        if (steered) {
          await act(async () => root.render(tree(session, true)));
          await fly(30);
        }
        const picked = session.observationSolution!.findings.find((f) => f.id === session.selectedFindingId)!;
        const star = resolveFindingParsecPosition(picked)!;
        const toStar = (p: Vec3) => Math.hypot(p[0] - star[0], p[1] - star[1], p[2] - star[2]);
        // the floor's last frames, then the travel back frame by frame
        const boxes: number[][] = [];
        const labels: string[] = [];
        await fly(6, () => {
          const b = box();
          if (b) {
            boxes.push(b);
            labels.push('floor');
          }
        });
        const floorDrawn = drawnNow();
        const atFloor = toStar(floorDrawn.place);
        const legs = travelBack(session);
        const dists: number[] = [];
        const looks: Vec3[] = [];
        const shifts: (readonly [number, number])[] = [];
        let domeEveryFrame = true;
        for (const [i, s] of legs.entries()) {
          await act(async () => root.render(tree(s, steered, size.h - 120)));
          await fly(1);
          const d = drawnNow();
          dists.push(toStar(d.place));
          looks.push(d.look);
          shifts.push(d.shift);
          if (!dome()) domeEveryFrame = false;
          const b = box();
          if (b) {
            boxes.push(b);
            labels.push(`travel frame ${i} (q ${s.spatialView.transitionProgress})`);
          }
        }
        const home = toStar([0, 0, 0]);
        const whole = Math.log(home / atFloor);
        const steps = dists.map((d, i) => Math.log(d / (i === 0 ? atFloor : dists[i - 1]!)));
        const worst = Math.max(...steps.map(Math.abs));
        // the look: the turn of each frame, and the whole turn from the floor's last look to the travel's last
        const turns = looks.map((l, i) => turnRad(i === 0 ? floorDrawn.look : looks[i - 1]!, l));
        const wholeTurn = turnRad(floorDrawn.look, looks.at(-1)!);
        // the steering frame's shift, each frame's change, and the whole
        const shiftMove = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1]);
        const shiftSteps = shifts.map((sh, i) => shiftMove(i === 0 ? floorDrawn.shift : shifts[i - 1]!, sh));
        const wholeShift = shiftMove(floorDrawn.shift, shifts.at(-1)!);
        if (process.env.BFNJ_PROBE) {
          console.log(`${size.name} ${steered ? 'steered' : 'own'}: floor ${atFloor.toExponential(3)} pc, first ${dists[0]!.toExponential(3)}, last ${dists.at(-1)!.toExponential(3)}, home ${home.toExponential(3)}; worst frame ${(worst / whole * 100).toFixed(1)} percent of the way in log; look: first ${turns[0]!.toExponential(2)} rad, worst ${Math.max(...turns).toFixed(4)} of ${wholeTurn.toFixed(4)}; shift: floor ${floorDrawn.shift.join(',')}, first step ${shiftSteps[0]!.toFixed(3)}, worst ${Math.max(...shiftSteps).toFixed(3)} of ${wholeShift.toFixed(3)}; ${boxes.length} boxes`);
          const at = labels.findIndex((l) => l.startsWith('travel'));
          console.log(boxes.slice(Math.max(0, at - 2), at + 3).map((b, k) => `${labels[Math.max(0, at - 2) + k]}: ${b.join(',')}`).join(' | '));
        }
        // the first frame of the way back stands where the floor's last stood, looks the same way, with the same shift
        expect(Math.abs(Math.log(dists[0]! / atFloor))).toBeLessThan(1e-3);
        expect(turns[0]!).toBeLessThan(1e-6);
        expect(shiftSteps[0]!).toBeLessThan(0.01);
        // and turns and slides over to the travel's own over its frames, no frame taking more than a fifth of either
        expect(Math.max(...turns)).toBeLessThanOrEqual(wholeTurn * 0.2 + 1e-6);
        expect(Math.max(...shiftSteps)).toBeLessThanOrEqual(wholeShift * 0.2 + 0.01);
        // no frame takes more than a tenth of the whole way out in log distance (on main the first took about four fifths)
        expect(worst / whole).toBeLessThan(0.1);
        // and it ends where the travel ends
        expect(Math.abs(Math.log(dists.at(-1)! / toStar(legs.at(-1)!.spatialView.observerOriginParsec as Vec3)))).toBeLessThan(0.05);
        expect(domeEveryFrame).toBe(true);
        expect(boxes.length).toBeGreaterThan(legs.length);
        expect(hops(boxes, labels).slice(0, 4)).toEqual([]);
        // the chase holds the craft as the view turns and backs away: its box stands within 12 px of where the way back found
        // it (measured 2.4 on the laptop, 7.6 on the phone, as the steering shift goes; without its axes carried, 165 to 580)
        const travelBoxes = boxes.filter((_, k) => labels[k]!.startsWith('travel'));
        const drift = Math.max(...travelBoxes.map((b) => Math.max(...b.map((v, k) => Math.abs(v - travelBoxes[0]![k]!)))));
        if (process.env.BFNJ_PROBE) console.log(`craft box drift over the way back: ${drift.toFixed(2)} px`);
        expect(drift).toBeLessThan(12);
      });
    }
  }

  it('once the moment is back, the next flight there is drawn from its own travel, not from the last flight\'s place', async () => {
    const session = there();
    const tree = (s: ObservationSession) =>
      createElement(FlightStarsLayer, { session: s, viewportWidthPx: 1440, viewportHeightPx: 900, phone: false, openTiles, steering: false, autopilot: true, onPressSky: () => {}, onTakeSteering: () => {}, craft: null } as never);
    await act(async () => root.render(tree(session)));
    await act(async () => await new Promise((r) => setTimeout(r, 0)));
    await fly(TO_FLOOR);
    for (const s of travelBack(session)) {
      await act(async () => root.render(tree(s)));
      await fly(1);
    }
    // the moment restored (the photo's own phase), then the flight there again at the middle of its travel
    await act(async () => root.render(tree({ ...session, spatialView: { ...session.spatialView, transitionPhase: 'phase_a_photo_to_sky', transitionProgress: 0.5 } } as ObservationSession)));
    await fly(1);
    const going = { ...session, spatialView: { ...session.spatialView, transitionPhase: 'phase_b_sky_to_space', transitionProgress: 0.5, observerOriginParsec: travelBack(session)[10]!.spatialView.observerOriginParsec } } as ObservationSession;
    await act(async () => root.render(tree(going)));
    await fly(1);
    const own = flightCameraOf(going, 1440, 900)!.observerPc;
    const drawn = placeNow();
    for (let i = 0; i < 3; i++) expect(drawn[i]).toBeCloseTo(own[i]!, 9);
  });
});
