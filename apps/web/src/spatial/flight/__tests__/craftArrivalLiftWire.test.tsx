// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { ObservationSession } from '@albedian/contracts';
import { raDecToUnitVector } from '@albedian/camera-rig';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';
import { CRAFTS } from '../crafts.js';
import { phoneCraftFraming } from '../craftScene.js';

// craft-band-ease-one: the flight hands the craft layer Reduce Motion as it stands, so the arrival's clearance lift is let
// go at once under it (craftArrivalLift.test.tsx holds the layer's own easing)

const seen = vi.hoisted(() => ({ reduced: [] as unknown[] }));
vi.mock('../FlightCraftLayer.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../FlightCraftLayer.js')>();
  return {
    ...real,
    FlightCraftLayer: (props: { reduced?: boolean }) => {
      seen.reduced.push(props.reduced);
      return null;
    },
  };
});
const { FlightStarsLayer } = await import('../FlightStarsLayer.js');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function arriving(reduced: boolean): ObservationSession {
  const base = createSyntheticCalibratedSession();
  const session = { ...base, reducedMotion: reduced, sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 1920, height: 1080, durationMs: 0 }, spatialView: { ...base.spatialView, mode: 'source_2d' } } as ObservationSession;
  const star = session.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc)!;
  const gone = dispatchAlbedianAction(session, { type: 'space.enter', requestId: 'go', expectedViewRevision: session.viewRevision, findingId: star.id, distancePolicy: 'measured_or_estimated' } as never).session;
  return { ...gone, spatialView: { ...gone.spatialView, transitionPhase: 'phase_b_sky_to_space', transitionProgress: 0.8 } } as ObservationSession;
}
const elsewhere: CatalogStarCoreTile = {
  layer: 0, order: 0, pix: 1, count: 1, positionBits: 32, directions: new Float32Array(raDecToUnitVector(200, -40)),
  magnitude: new Float32Array([3]), colorIndex: new Float32Array([0.5]), distancePc: new Float32Array([50]), flags: new Uint8Array([1]), byteLength: 0,
};
const openTiles = async (onTile: (t: CatalogStarCoreTile) => void) => {
  onTile(elsewhere);
  return { setView: () => {}, dispose: () => {} };
};

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  seen.reduced = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe('the flight tells the craft layer Reduce Motion (craft-band-ease-one)', () => {
  for (const reduced of [false, true])
    it(`hands it ${reduced} when Reduce Motion is ${reduced ? 'on' : 'off'}`, async () => {
      await act(async () =>
        root.render(createElement(FlightStarsLayer, {
          session: arriving(reduced), viewportWidthPx: 390, viewportHeightPx: 844, phone: true, openTiles, steering: false, autopilot: true, onPressSky: () => {},
          craftFraming: phoneCraftFraming(390, 448), craft: CRAFTS['voyager-1']!, craftLoad: async () => new THREE.Group(),
        } as never))
      );
      expect(seen.reduced.length).toBeGreaterThan(0);
      expect(seen.reduced.at(-1)).toBe(reduced);
    });
});
