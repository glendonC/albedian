// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { boxModel } from './hangarParts.js';
import { FlightCraftLayer, type CraftRenderer } from '../FlightCraftLayer.js';
import { ALIVE_TAU } from '../craftAlive.js';
import { arrivalCraftFraming } from '../arrival.js';
import { CRAFTS } from '../crafts.js';
import { phoneCraftFraming, type CraftFraming } from '../craftScene.js';
import { flightCameraOf } from '../flightFrame.js';

// craft-band-ease-one (SPATIAL's walk of main 609df3106, 30 Nov; the lead 14:31; the cause measured 14:55): on the phone,
// Go there with a craft chosen, the arrival lifts the craft above the star's mark only while its box as drawn reaches the
// mark's clearance. As the turning model's box left it the lift went from 43 px to none in one frame, and the craft
// dropped 32 px at the arrival's share. The arrival's lift now eases out (and in) on the brake's own smoothing, as the
// steered lift does (craft-star-clear-steer-one version two); at once under Reduce Motion.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function there(): ObservationSession {
  const base = createSyntheticCalibratedSession();
  const session = {
    ...base,
    sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 1920, height: 1080, durationMs: 0 },
    spatialView: { ...base.spatialView, mode: 'source_2d' },
  } as ObservationSession;
  const star = session.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc)!;
  return dispatchAlbedianAction(session, { type: 'space.enter', requestId: 'go', expectedViewRevision: session.viewRevision, findingId: star.id, distancePolicy: 'measured_or_estimated' }).session;
}
const makeRenderer = (): CraftRenderer => ({ setPixelRatio: () => {}, setSize: () => {}, setClearColor: () => {}, clear: () => {}, dispose: () => {}, render: () => {} });

let container: HTMLDivElement;
let root: Root;
let now = 50_000;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});
const boxOf = () => container.querySelector('[data-testid="flight-craft"]')!.getAttribute('data-box')!.split(',').map(Number);
const centreY = (b: readonly number[]) => (b[1]! + b[3]!) / 2;

// NEAR Shoemaker at the arrival's resting place on a 390 by 844 phone, readout at 448: its box reaches over the star's
// mark, so the arrival lifts it above the mark's clearance (craftPhoneFrame.test.tsx)
const camera = flightCameraOf(there(), 390, 844)!;
const lifted = arrivalCraftFraming(phoneCraftFraming(390, 448), 390, 844, true, 1);
// the same place with the clearance far away: nothing to clear, so no lift (as the turning box leaving the mark's clearance)
const free = (k: number): CraftFraming => ({ ...lifted, yPx: lifted.yPx + k * 1e-4, arrival: { ...lifted.arrival!, clearOfPx: { x0: -1000, y0: -1000, x1: -990, y1: -990 } } });

async function drop(reduced: boolean): Promise<number[][]> {
  const tree = (framing: CraftFraming) => createElement(FlightCraftLayer, { camera, craft: CRAFTS['near-shoemaker']!, load: boxModel('near-shoemaker'), makeRenderer, framing, phone: true, reduced });
  await act(async () => root.render(tree(lifted)));
  await act(async () => await new Promise((r) => setTimeout(r, 0)));
  const boxes = [boxOf()];
  // a frame of the flight each 1/60 s, the clearance let go from the first
  for (let k = 1; k <= 90; k++) {
    now += 1000 / 60;
    await act(async () => root.render(tree(free(k))));
    boxes.push(boxOf());
  }
  return boxes;
}

describe('the arrival lets the craft down from the star\'s clearance without a jump (craft-band-ease-one)', () => {
  it('eases the craft down when its box leaves the mark\'s clearance, no frame a hop, to where nothing lifts it', async () => {
    const boxes = await drop(false);
    const fall = centreY(boxes.at(-1)!) - centreY(boxes[0]!);
    // the lift let go is a real fall, and on main it came in one frame
    expect(fall).toBeGreaterThan(15);
    const moves = boxes.slice(1).map((b, i) => Math.abs(centreY(b) - centreY(boxes[i]!)));
    expect(moves[0]!).toBeLessThan(fall * 0.15);
    expect(Math.max(...moves)).toBeLessThan(fall * 0.15);
    for (let i = 2; i < moves.length - 1; i++) expect(moves[i]!).toBeLessThan(Math.max(moves[i - 1]!, moves[i + 1]!) + 3);
    // settled on the brake's own smoothing well inside the ninety frames: the last move under a tenth of a pixel
    expect(90 / 60).toBeGreaterThan(5 * ALIVE_TAU.brake);
    expect(moves.at(-1)!).toBeLessThan(0.1);
  });

  it('under Reduce Motion lets it down at once', async () => {
    const boxes = await drop(true);
    const fall = centreY(boxes.at(-1)!) - centreY(boxes[0]!);
    expect(fall).toBeGreaterThan(15);
    expect(centreY(boxes[1]!) - centreY(boxes[0]!)).toBeGreaterThan(fall * 0.95);
  });
});
