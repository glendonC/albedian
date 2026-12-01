// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { raDecToUnitVector, type Vec3 } from '@albedian/camera-rig';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { FlightStarsLayer, type OpenFlightTiles } from '../FlightStarsLayer.js';
import { flightCameraOf } from '../flightFrame.js';
import { nearStarFloorPc } from '../nearStar.js';
import { rowPlaceAtEpoch } from '../arrivalRow.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

// arrival-own-row-one, cure two (SCIENCE-INGEST-sirius-two-distances-NOTE.md; the lead's 07:14 line): Go there to a star
// with a companion inside the arrival's window (Sirius A and Sirius B) arrives at the star's OWN row whichever tile loads
// first or last: its place moved by its own proper motion to the tiles' epoch, and the nearest row to that across every
// tile. Read by the floor the loop flies to, which goes by the row's light.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** About Sirius A's own motion, mas a year (mu-alpha-star, mu-delta): 21 arcsec over the 16 years to the tiles' epoch. */
const PM: [number, number] = [-546, -1223];

function there(motion: boolean): ObservationSession {
  const base = createSyntheticCalibratedSession();
  const session = { ...base, sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 1920, height: 1080, durationMs: 0 }, spatialView: { ...base.spatialView, mode: 'source_2d' } } as ObservationSession;
  const star = session.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc)!;
  const gone = dispatchAlbedianAction(session, { type: 'space.enter', requestId: 'go', expectedViewRevision: session.viewRevision, findingId: star.id, distancePolicy: 'measured_or_estimated' } as never).session;
  const findings = gone.observationSolution!.findings.map((f) =>
    f.id === star.id ? { ...f, catalogRef: { ...f.catalogRef!, coordinateEpoch: 'J2000.0', ...(motion ? { properMotionRaMasYr: PM[0], properMotionDecMasYr: PM[1] } : { properMotionRaMasYr: undefined, properMotionDecMasYr: undefined }) } } : f
  );
  return { ...gone, observationSolution: { ...gone.observationSolution!, findings }, spatialView: { ...gone.spatialView, transitionPhase: 'at_space', transitionProgress: 1 } } as ObservationSession;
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

const unit = (v: Vec3): Vec3 => {
  const d = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / d, v[1] / d, v[2] / d];
};
const ARCSEC = Math.PI / (180 * 3600);
const angle = (a: Vec3, b: Vec3) => Math.acos(Math.min(1, unit(a)[0] * unit(b)[0] + unit(a)[1] * unit(b)[1] + unit(a)[2] * unit(b)[2]));

/**
 * Sirius A's row and B's, each in a tile of its own: A at the finding's place moved to 2016 by its own motion, as bright
 * as Sirius; B 5 arcsec from the finding's J2000 place, on the side away from A (so nearer that place than A is), 1.3
 * percent farther, faint as a white dwarf.
 */
function thePair() {
  const ref = flightCameraOf(there(true), 1440, 900)!.referencePc;
  const d = Math.hypot(ref[0], ref[1], ref[2]);
  const a = unit(rowPlaceAtEpoch(ref, { pmRaMasYr: PM[0], pmDecMasYr: PM[1], fromYear: 2000 }, 2016));
  const r = unit(ref);
  // from A through the J2000 place, 5 arcsec beyond it
  const away = unit([r[0] - a[0], r[1] - a[1], r[2] - a[2]]);
  const b = unit([r[0] + away[0] * 5 * ARCSEC, r[1] + away[1] * 5 * ARCSEC, r[2] + away[2] * 5 * ARCSEC]);
  const tileA: CatalogStarCoreTile = { ...elsewhere, pix: 2, directions: new Float32Array(a), distancePc: new Float32Array([d]), magnitude: new Float32Array([-1.09]) };
  const tileB: CatalogStarCoreTile = { ...elsewhere, pix: 3, directions: new Float32Array(b), distancePc: new Float32Array([d * 1.013]), magnitude: new Float32Array([8.52]) };
  return { ref, a, b, tileA, tileB, floorA: nearStarFloorPc({ earthPc: d, magnitude: -1.09 }), floorB: nearStarFloorPc({ earthPc: d * 1.013, magnitude: 8.52 }) };
}

/** A source whose row tiles come in the order given, then say they are all in; its manifest at the tiles' epoch, 2016. */
function pairSource(tiles: CatalogStarCoreTile[], epoch = true) {
  let give: ((tile: CatalogStarCoreTile) => void) | null = null;
  let done: () => void = () => {};
  const first = new Promise<void>((resolve) => (done = resolve));
  const openTiles: OpenFlightTiles = async (onTile) => {
    give = onTile;
    onTile(elsewhere);
    return { setView: () => {}, dispose: () => {}, loadFirst: () => first, ...(epoch ? { manifest: { epochJulianYear: 2016 } } : {}) };
  };
  const come = async () => {
    await act(async () => {
      for (const t of tiles) give!(t);
      done();
      await first;
    });
  };
  const more = async (tile: CatalogStarCoreTile) => {
    await act(async () => give!(tile));
  };
  return { openTiles, come, more };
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
  const asked = new Map<number, FrameRequestCallback>();
  let seq = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    frames.push(cb);
    asked.set(++seq, cb);
    return seq;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    const cb = asked.get(id);
    asked.delete(id);
    const at = cb ? frames.indexOf(cb) : -1;
    if (at >= 0) frames.splice(at, 1);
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
/** The floor the loop flies to, parsecs: it goes by the row's light. */
const floorFlown = () => Number(layer().getAttribute('data-near')!.split(' ')[1]);

async function fly(n: number) {
  for (let r = 0; r < n; r++) {
    now += 1000 / 60;
    const due = frames.splice(0);
    await act(async () => {
      for (const cb of due) cb(now);
    });
  }
}

async function flyTo(session: ObservationSession, tiles: CatalogStarCoreTile[], epoch = true): Promise<number> {
  const { openTiles, come } = pairSource(tiles, epoch);
  await act(async () => root.render(createElement(FlightStarsLayer, { session, viewportWidthPx: 1440, viewportHeightPx: 900, phone: false, openTiles, autopilot: true, steering: false, onPressSky: () => {} } as never)));
  await fly(1);
  await come();
  await fly(3);
  return floorFlown();
}

describe('arrival-own-row-one: Go there arrives at the star\'s own row, not a companion near its place', () => {
  it('the pair as Sirius has it: B nearer the J2000 place, A at the place moved to the tiles\' epoch', () => {
    const { ref, a, b, floorA, floorB } = thePair();
    expect(angle(a, ref) / ARCSEC).toBeCloseTo(Math.hypot(PM[0], PM[1]) * 16 / 1000, 1);
    expect(angle(b, ref)).toBeLessThan(angle(a, ref));
    expect(floorA).toBeGreaterThan(floorB * 10);
  });

  for (const order of ['A then B', 'B then A'] as const) {
    it(`with its own motion and the tiles' epoch: Sirius A, whichever tile loads last (${order})`, async () => {
      const { tileA, tileB, floorA } = thePair();
      const floor = await flyTo(there(true), order === 'A then B' ? [tileA, tileB] : [tileB, tileA]);
      expect(floor / floorA).toBeCloseTo(1, 5);
    });
  }

  it('with no motion in the finding\'s reference: the row nearest its place across every tile, whichever loads last', async () => {
    const { tileA, tileB, floorB } = thePair();
    for (const tiles of [[tileA, tileB], [tileB, tileA]]) {
      const floor = await flyTo(there(false), tiles);
      expect(floor / floorB).toBeCloseTo(1, 5);
      act(() => root.unmount());
      root = createRoot(container);
    }
  });

  it('with no tiles\' epoch from the source: the row nearest its place as it is, in either order', async () => {
    const { tileA, tileB, floorB } = thePair();
    const floor = await flyTo(there(true), [tileB, tileA], false);
    expect(floor / floorB).toBeCloseTo(1, 5);
  });

  it('the tiles already in when the star is picked: Sirius A from among them, in either order they came', async () => {
    const { tileA, tileB, floorA } = thePair();
    for (const tiles of [[tileA, tileB], [tileB, tileA]]) {
      // the flight standing with no star picked: the tiles come and nothing is taken from them
      const unpicked = { ...there(true), selectedFindingId: null } as ObservationSession;
      const { openTiles, come } = pairSource(tiles);
      const props = { viewportWidthPx: 1440, viewportHeightPx: 900, phone: false, openTiles, autopilot: true, steering: false, onPressSky: () => {} };
      await act(async () => root.render(createElement(FlightStarsLayer, { session: unpicked, ...props } as never)));
      await fly(1);
      await come();
      await fly(2);
      // the star picked: its row from the tiles in hand
      await act(async () => root.render(createElement(FlightStarsLayer, { session: there(true), ...props } as never)));
      await fly(3);
      expect(floorFlown() / floorA).toBeCloseTo(1, 5);
      act(() => root.unmount());
      root = createRoot(container);
    }
  });

  it('Sirius A taken from the tiles in hand at the pick: a companion\'s tile coming after it does not take its place', async () => {
    const { tileA, tileB, floorA } = thePair();
    const unpicked = { ...there(true), selectedFindingId: null } as ObservationSession;
    const { openTiles, come, more } = pairSource([tileA]);
    const props = { viewportWidthPx: 1440, viewportHeightPx: 900, phone: false, openTiles, autopilot: true, steering: false, onPressSky: () => {} };
    await act(async () => root.render(createElement(FlightStarsLayer, { session: unpicked, ...props } as never)));
    await fly(1);
    await come();
    await fly(2);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(true), ...props } as never)));
    await fly(2);
    expect(floorFlown() / floorA).toBeCloseTo(1, 5);
    // the light drawn for the star flown to (its bloom goes by the row's magnitude), A's
    const bloomA = layer().getAttribute('data-bloom-px');
    expect(bloomA).not.toBeNull();
    // B's tile comes late: A, nearer its own row's place, is kept
    await more(tileB);
    await fly(3);
    expect(floorFlown() / floorA).toBeCloseTo(1, 5);
    expect(layer().getAttribute('data-bloom-px')).toBe(bloomA);
  });
});
