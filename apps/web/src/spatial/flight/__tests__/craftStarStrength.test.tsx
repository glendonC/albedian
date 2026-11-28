// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import * as THREE from 'three';
import type { ObservationSession } from '@albedian/contracts';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { FlightCraftLayer, type CraftRenderer } from '../FlightCraftLayer.js';
import {
  ACES_INPUT_SCALE,
  CRAFT_GALAXY_TO_KEY,
  CRAFT_GALAXY_TO_KEY_AT_FLOOR,
  CRAFT_HIGHLIGHT_CEILING_INPUT,
  CRAFT_WHITE_CAP_INPUT,
  LIGHT_YEAR_PC,
  SUN_ON_EARTH_MAG,
  brightestIrradiance,
  craftLighting,
  galaxyToKeyOf,
  highlightRollOff,
  keyLight,
  keyToFillOf,
  nearStarShare,
  type CraftSkyLight,
  type LightCandidate,
  type Vec3,
} from '../craftLight.js';
import { EDGE_SHARE, EDGE_SHARE_AT_FLOOR, craftFrameLighting, edgeLightColor, edgeShareOf } from '../craftEdgeLight.js';
import { CRAFTS } from '../crafts.js';
import { flightCameraOf } from '../flightFrame.js';

// craft-star-light-one, part (b) (DECIDED-BY-LEAD 27 Nov 23:34 on LOOK's sheet, the stronger far ends): the star's
// strength shows on the craft as the flight nears, on the one near-star curve (nearStarShare): the Milky Way's second
// light falls from half the key a light year out to none at the floor, and the star's own edge light grows to three
// times the key's share there, held under white by the shoulder.

describe('the far ends the lead ruled', () => {
  it('the second light to none and the edge light to three at the floor', () => {
    expect(CRAFT_GALAXY_TO_KEY_AT_FLOOR).toBe(0);
    expect(EDGE_SHARE_AT_FLOOR).toBe(3);
    expect(galaxyToKeyOf(1)).toBe(0);
    expect(edgeShareOf(1)).toBeCloseTo(3, 12);
  });
});

// ALBEDIAN_FC_SEED pins the seed for the lane's 20-seed runs; unset, fast-check draws one per run.
const SEED = process.env.ALBEDIAN_FC_SEED ? Number(process.env.ALBEDIAN_FC_SEED) : undefined;

const unit = fc
  .tuple(fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }))
  .filter(([x, y, z]) => Math.hypot(x, y, z) > 0.1)
  .map(([x, y, z]): Vec3 => {
    const n = Math.hypot(x, y, z);
    return [x / n, y / n, z / n];
  });

/** A sky stand-in (typed test data): its whole light, and its brightest part straight behind the camera. */
const skyBehindCamera: CraftSkyLight = { integral: 2, galaxy: { direction: [0, 0, 1], tint: [1, 0.9, 0.8] } };
/** The chase: the craft ten metres ahead of the camera, the star straight ahead beyond it. */
const craftAhead: Vec3 = [0, 0, -10];
const starAhead: Vec3 = [0, 0, -1];

describe('the Milky Way\'s second light falls as the star\'s light grows (galaxyToKeyOf)', () => {
  it('is half the key a light year out and beyond, none at the floor, on a straight line of the near-star share', () => {
    expect(galaxyToKeyOf(0)).toBe(CRAFT_GALAXY_TO_KEY);
    expect(galaxyToKeyOf(1)).toBe(0);
    expect(galaxyToKeyOf(0.5)).toBeCloseTo(CRAFT_GALAXY_TO_KEY / 2, 12);
    expect(galaxyToKeyOf(0.25)).toBeCloseTo((3 * CRAFT_GALAXY_TO_KEY) / 4, 12);
  });

  it('takes the far end it is given, and holds outside the share\'s range; a share that is no number is far out', () => {
    expect(galaxyToKeyOf(1, 0.1)).toBeCloseTo(0.1, 12);
    expect(galaxyToKeyOf(0.5, 0.1)).toBeCloseTo(0.3, 12);
    expect(galaxyToKeyOf(-2)).toBe(CRAFT_GALAXY_TO_KEY);
    expect(galaxyToKeyOf(3)).toBe(0);
    expect(galaxyToKeyOf(Number.NaN)).toBe(CRAFT_GALAXY_TO_KEY);
  });

  it('leaves a frame far from any star as it was before part (b)', () => {
    const before = craftLighting({ craftFromCameraM: craftAhead, keyDirection: starAhead, sky: skyBehindCamera, keyToFill: 8 });
    expect(before.galaxy!.intensity).toBe(CRAFT_GALAXY_TO_KEY);
    expect(craftLighting({ craftFromCameraM: craftAhead, keyDirection: starAhead, sky: skyBehindCamera, keyToFill: 8, nearShare: 0 })).toEqual(before);
  });

  it('at the floor the second light is out, the meter capped by the key and the fill alone, the near side darker and the rim brighter', () => {
    const fill = 4 / 16;
    const far = craftLighting({ craftFromCameraM: craftAhead, keyDirection: starAhead, sky: skyBehindCamera, keyToFill: 16, nearShare: 0 });
    const near = craftLighting({ craftFromCameraM: craftAhead, keyDirection: starAhead, sky: skyBehindCamera, keyToFill: 16, nearShare: 1 });
    expect(near.galaxy!.intensity).toBe(0);
    expect(near.exposure).toBeCloseTo((CRAFT_WHITE_CAP_INPUT * ACES_INPUT_SCALE * Math.PI) / (1 + fill / 4), 9);
    // A white surface facing the camera: lit by the second light (straight behind the camera) and the fill's quarter
    const seenInput = (l: typeof far) => (l.exposure * (l.galaxy!.intensity + fill / 4)) / Math.PI / ACES_INPUT_SCALE;
    expect(seenInput(near)).toBeLessThan(seenInput(far) / 2);
    // The edge light's radiance is the key's share over pi; the exposure carries it
    const rimInput = (l: typeof far, share: number) => (l.exposure * edgeLightColor(craftAhead, starAhead, [1, 1, 1], share)[0]) / ACES_INPUT_SCALE;
    expect(rimInput(near, edgeShareOf(1))).toBeGreaterThan(rimInput(far, edgeShareOf(0)));
  });

  it('takes the frame\'s far end for the second light', () => {
    const l = craftLighting({ craftFromCameraM: craftAhead, keyDirection: starAhead, sky: skyBehindCamera, keyToFill: 16, nearShare: 1, galaxyAtFloor: 0.2 });
    expect(l.galaxy!.intensity).toBeCloseTo(0.2, 12);
  });

  it('never lets the brightest lit white pass the cap, at any share, direction or fill (20-seed property)', () => {
    fc.assert(
      fc.property(unit, unit, unit, fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 8, max: 16, noNaN: true }), (toCraft, key, galaxyDir, share, keyToFill) => {
        const craftFromCameraM: Vec3 = [toCraft[0] * 10, toCraft[1] * 10, toCraft[2] * 10];
        const l = craftLighting({ craftFromCameraM, keyDirection: key, sky: { integral: 2, galaxy: { direction: galaxyDir, tint: [1, 1, 1] } }, keyToFill, nearShare: share });
        const lit = (l.exposure * brightestIrradiance(key, l.galaxy, 4 / keyToFill)) / (ACES_INPUT_SCALE * Math.PI);
        expect(lit).toBeLessThanOrEqual(CRAFT_WHITE_CAP_INPUT * (1 + 1e-9));
        expect(l.galaxy!.intensity).toBeCloseTo(galaxyToKeyOf(share), 12);
      }),
      { seed: SEED, numRuns: 200 },
    );
  });

  it('falls as the share grows and the edge light grows (20-seed property)', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 1, max: 3, noNaN: true }), (a, b, atFloor) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(galaxyToKeyOf(hi)).toBeLessThanOrEqual(galaxyToKeyOf(lo));
        expect(edgeShareOf(hi, atFloor)).toBeGreaterThanOrEqual(edgeShareOf(lo, atFloor));
      }),
      { seed: SEED, numRuns: 200 },
    );
  });
});

describe('the star\'s own edge light grows toward the floor (edgeShareOf)', () => {
  it('is the edge share a light year out, the far end at the floor, on a log scale between as the fill\'s ratio is', () => {
    expect(edgeShareOf(0)).toBe(EDGE_SHARE);
    expect(edgeShareOf(0, 3)).toBe(EDGE_SHARE);
    expect(edgeShareOf(1, 3)).toBeCloseTo(3, 12);
    expect(edgeShareOf(1, 2)).toBeCloseTo(2, 12);
    expect(edgeShareOf(0.5, 3)).toBeCloseTo(Math.sqrt(3), 12);
    expect(edgeShareOf(0.5, 1)).toBe(EDGE_SHARE);
  });

  it('holds outside the share\'s range; a share that is no number is far out', () => {
    expect(edgeShareOf(-1, 3)).toBe(EDGE_SHARE);
    expect(edgeShareOf(4, 3)).toBeCloseTo(3, 12);
    expect(edgeShareOf(Number.NaN, 3)).toBe(EDGE_SHARE);
  });

  it('is held under white by foil-clip-one\'s shoulder at the ruled far end, at the floor\'s exposure', () => {
    const near = craftLighting({ craftFromCameraM: craftAhead, keyDirection: starAhead, sky: skyBehindCamera, keyToFill: 16, nearShare: 1 });
    const input = (near.exposure * edgeLightColor(craftAhead, starAhead, [1, 1, 1], edgeShareOf(1))[0]) / ACES_INPUT_SCALE;
    expect(input).toBeGreaterThan(CRAFT_WHITE_CAP_INPUT);
    expect(highlightRollOff(input)).toBeLessThan(CRAFT_HIGHLIGHT_CEILING_INPUT);
  });
});

describe('one frame\'s light in one call (craftFrameLighting)', () => {
  // Typed test data: a key a tenth of a light year away, bright enough there to be well along the near-star curve
  const key = { magnitude: -20, distancePc: LIGHT_YEAR_PC / 10, tint: [1, 0.6, 0.4] as Vec3 };
  const share = nearStarShare(key.magnitude, key.distancePc);

  it('sets the second light and the edge light by the key\'s own near-star share, with the fill at its ratio', () => {
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.9);
    const f = craftFrameLighting({ key, craftFromCameraM: craftAhead, keyDirection: starAhead, sky: skyBehindCamera });
    expect(f.nearShare).toBe(share);
    expect(f.look).toEqual(craftLighting({ craftFromCameraM: craftAhead, keyDirection: starAhead, sky: skyBehindCamera, keyToFill: keyToFillOf(key), nearShare: share }));
    expect(f.look.galaxy!.intensity).toBeCloseTo(galaxyToKeyOf(share), 12);
    expect(f.edge).toEqual(edgeLightColor(craftAhead, starAhead, key.tint, edgeShareOf(share)));
  });

  it('takes both far ends it is given', () => {
    const f = craftFrameLighting({ key, craftFromCameraM: craftAhead, keyDirection: starAhead, sky: skyBehindCamera, ends: { galaxyAtFloor: 0.2, edgeAtFloor: 2 } });
    expect(f.look.galaxy!.intensity).toBeCloseTo(galaxyToKeyOf(share, 0.2), 12);
    expect(f.edge).toEqual(edgeLightColor(craftAhead, starAhead, key.tint, edgeShareOf(share, 2)));
    expect(f.edge).not.toEqual(edgeLightColor(craftAhead, starAhead, key.tint, edgeShareOf(share)));
  });
});

describe('read against Go there\'s flight on to the floor (go-there-through-one: the distance falls by the same factor each second)', () => {
  // Typed test data: a star of magnitude 0.5 seen from Earth at 150 pc
  const earthMag = 0.5;
  const earthPc = 150;
  const magAt = (d: number) => earthMag + 5 * Math.log10(d / earthPc);
  const floorPc = earthPc * 10 ** ((SUN_ON_EARTH_MAG - earthMag) / 5);

  it('the share rises by the same step for the same factor of distance, so on that flight both lights move evenly in time', () => {
    const mid = Math.sqrt(LIGHT_YEAR_PC * floorPc);
    expect(nearStarShare(magAt(LIGHT_YEAR_PC), LIGHT_YEAR_PC)).toBeCloseTo(0, 9);
    expect(nearStarShare(magAt(mid), mid)).toBeCloseTo(0.5, 9);
    expect(nearStarShare(magAt(floorPc), floorPc)).toBeCloseTo(1, 9);
    const q = LIGHT_YEAR_PC * (floorPc / LIGHT_YEAR_PC) ** 0.25;
    expect(galaxyToKeyOf(nearStarShare(magAt(q), q))).toBeCloseTo((3 * CRAFT_GALAXY_TO_KEY) / 4, 9);
  });
});

// The layer: each frame the edge light takes the share of the key edgeShareOf gives at the key's own near-star share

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

function recordingRenderer() {
  const drawn: { craftAt: Vec3 }[] = [];
  const makeRenderer = (): CraftRenderer => ({
    setPixelRatio: () => {},
    setSize: () => {},
    setClearColor: () => {},
    clear: () => {},
    dispose: () => {},
    render: (scene: THREE.Scene) => {
      const key = scene.children.find((c) => (c as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight;
      drawn.push({ craftAt: [key.target.position.x, key.target.position.y, key.target.position.z] });
    },
  });
  return { drawn, makeRenderer };
}

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('the craft layer gives the edge light the star\'s strength', () => {
  const camera = flightCameraOf(there(), 1440, 900)!;
  const at = camera.observerPc;

  async function edgeAt(star: LightCandidate): Promise<{ got: Vec3; craftAt: Vec3 }> {
    const { drawn, makeRenderer } = recordingRenderer();
    const material = new THREE.MeshStandardMaterial();
    const load = async () => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), material));
      return g;
    };
    await act(async () => root.render(createElement(FlightCraftLayer, { camera, craft: CRAFTS['voyager-1']!, load, makeRenderer, keyCandidates: [star] })));
    await act(async () => await new Promise((r) => setTimeout(r, 0)));
    const shader = { uniforms: {} as Record<string, { value: THREE.Color }>, fragmentShader: THREE.ShaderLib.physical.fragmentShader, vertexShader: '' };
    material.onBeforeCompile(shader as never, undefined as never);
    const c = shader.uniforms.uEdgeColor!.value;
    return { got: [c.r, c.g, c.b], craftAt: drawn.at(-1)!.craftAt };
  }

  it('a tenth of a light year from a star: the edge share at its near-star share, past the share far out', async () => {
    // A red star (typed test data) a tenth of a light year from the camera
    const star: LightCandidate = { positionPc: [at[0] + 0.03, at[1], at[2]], earthMag: 1, earthDistancePc: 100, colorIndex: 2, isBMinusV: false };
    const { got, craftAt } = await edgeAt(star);
    const key = keyLight(at, at, [star]);
    const share = nearStarShare(key.magnitude, key.distancePc);
    expect(share).toBeGreaterThan(0);
    const want = edgeLightColor(craftAt, key.direction, key.tint, edgeShareOf(share));
    got.forEach((v, k) => expect(v).toBeCloseTo(want[k]!, 6));
    const farOut = edgeLightColor(craftAt, key.direction, key.tint, EDGE_SHARE);
    expect(Math.max(...got)).toBeGreaterThan(Math.max(...farOut));
  });

  it('a parsec from it: the edge share far out, as before part (b)', async () => {
    const star: LightCandidate = { positionPc: [at[0] + 1, at[1], at[2]], earthMag: 1, earthDistancePc: 100, colorIndex: 2, isBMinusV: false };
    const { got, craftAt } = await edgeAt(star);
    const key = keyLight(at, at, [star]);
    const want = edgeLightColor(craftAt, key.direction, key.tint, EDGE_SHARE);
    got.forEach((v, k) => expect(v).toBeCloseTo(want[k]!, 6));
  });
});
