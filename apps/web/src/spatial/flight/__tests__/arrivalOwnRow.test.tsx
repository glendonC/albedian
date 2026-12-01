// @vitest-environment jsdom
import { Fragment, act, createElement, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { raDecToUnitVector, type Vec3 } from '@albedian/camera-rig';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { FlightStarsLayer, STAR_ROW_WAIT_S, type OpenFlightTiles } from '../FlightStarsLayer.js';
import { flightCameraOf } from '../flightFrame.js';
import { nearStarFloorPc } from '../nearStar.js';
import { rowPlaceAtEpoch } from '../arrivalRow.js';
import { ROW_MATCH_RAD } from '../arrival.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';
import type { CatalogStarDetailTile } from '../../catalogStars/codec/tileTypes.js';

// arrival-own-row-one, cure two (SCIENCE-INGEST-sirius-two-distances-NOTE.md; the lead's 07:14 line): Go there to a star
// with a companion inside the arrival's window (Sirius A and Sirius B) arrives at the star's OWN row whichever tile loads
// first or last: its place moved by its own proper motion to the tiles' epoch, and the nearest row to that across every
// tile. Read by the floor the loop flies to, which goes by the row's light.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** About Sirius A's own motion, mas a year (mu-alpha-star, mu-delta): 21 arcsec over the 16 years to the tiles' epoch. */
const PM: [number, number] = [-546, -1223];

/** `id`: the finding's catalogSourceId as given (arrival-own-row-two), or none at all where null; as made where left out. */
function there(motion: boolean, id?: string | null): ObservationSession {
  const base = createSyntheticCalibratedSession();
  const session = { ...base, sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 1920, height: 1080, durationMs: 0 }, spatialView: { ...base.spatialView, mode: 'source_2d' } } as ObservationSession;
  const star = session.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc)!;
  const gone = dispatchAlbedianAction(session, { type: 'space.enter', requestId: 'go', expectedViewRevision: session.viewRevision, findingId: star.id, distancePolicy: 'measured_or_estimated' } as never).session;
  const named = id === undefined ? {} : { catalogSourceId: id ?? undefined };
  const findings = gone.observationSolution!.findings.map((f) =>
    f.id === star.id ? { ...f, catalogRef: { ...f.catalogRef!, ...named, coordinateEpoch: 'J2000.0', ...(motion ? { properMotionRaMasYr: PM[0], properMotionDecMasYr: PM[1] } : { properMotionRaMasYr: undefined, properMotionDecMasYr: undefined }) } } : f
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

/**
 * A source whose row tiles come in the order given, then say they are all in; its manifest at the tiles' epoch, 2016.
 * arrival-own-row-two: with `detail`, it gives a tile's detail as the catalog loader does (`asked` lists each asked).
 */
function pairSource(tiles: CatalogStarCoreTile[], epoch = true, detail?: (layer: number, pix: number, order: number) => Promise<CatalogStarDetailTile>) {
  let give: ((tile: CatalogStarCoreTile) => void) | null = null;
  let done: () => void = () => {};
  const first = new Promise<void>((resolve) => (done = resolve));
  const asked: string[] = [];
  const loadDetail = detail ? (layer: number, pix: number, order: number) => (asked.push(`${layer}/${pix}`), detail(layer, pix, order)) : undefined;
  const openTiles: OpenFlightTiles = async (onTile) => {
    give = onTile;
    onTile(elsewhere);
    return { setView: () => {}, dispose: () => {}, loadFirst: () => first, ...(epoch ? { manifest: { epochJulianYear: 2016 } } : {}), ...(loadDetail ? { loadDetail } : {}) };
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
  return { openTiles, come, more, asked };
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

// arrival-own-row-two (the lead's 07:44 line; SCIENCE-INGEST-to-SPATIAL-arrival-own-row-NOTE.md): where the finding names
// its catalog id ("HIP 32349", "Gaia DR3 2947050466531873024"), the arrival is the row with that catalog and id from its
// tile's detail, whatever the place or the load order says; the nearest row only where it names none. The wait covers
// the detail: the pace is taken once the own row is in hand, or the details round the place are in without it (or one
// failed, or STAR_ROW_WAIT_S passed), and an own row that comes after that is taken up when it comes.

/** Hipparcos 2007, its distance the parallax's inverse (the core flags SCIENCE-INGEST's note gives for Sirius A). */
const HIP_FLAGS = 16 | 3;
const SIRIUS_A = 32349n;
const SIRIUS_B = 2947050466531873024n;

function detailOf(tile: CatalogStarCoreTile, ids: bigint[]): CatalogStarDetailTile {
  const n = ids.length;
  return {
    layer: tile.layer, order: tile.order, pix: tile.pix, count: n,
    idHi: Uint32Array.from(ids, (i) => Number(i >> 32n)), idLo: Uint32Array.from(ids, (i) => Number(i & 0xffffffffn)),
    pmRaHalf: new Uint16Array(n), pmDecHalf: new Uint16Array(n), radialVelocityHalf: new Uint16Array(n), distanceLowerCode: new Uint8Array(n), distanceUpperCode: new Uint8Array(n), byteLength: 0,
  };
}

/** The pair as the tiles hold it: A a Hipparcos row (HIP 32349), B a Gaia DR3 row, each tile with its detail. */
function namedPair(bId = SIRIUS_B) {
  const p = thePair();
  const tileA: CatalogStarCoreTile = { ...p.tileA, flags: new Uint8Array([HIP_FLAGS]) };
  const details = new Map<string, CatalogStarDetailTile>([[`0/${tileA.pix}`, detailOf(tileA, [SIRIUS_A])], [`0/${p.tileB.pix}`, detailOf(p.tileB, [bId])]]);
  const given = (layer: number, pix: number) => {
    const d = details.get(`${layer}/${pix}`);
    return d ? Promise.resolve(d) : Promise.reject(new Error(`no detail ${layer}/${pix}`));
  };
  return { ...p, tileA, given };
}

const props = (openTiles: OpenFlightTiles) => ({ viewportWidthPx: 1440, viewportHeightPx: 900, phone: false, openTiles, autopilot: true, steering: false, onPressSky: () => {} });

async function flyNamed(session: ObservationSession, tiles: CatalogStarCoreTile[], detail: (layer: number, pix: number, order: number) => Promise<CatalogStarDetailTile>) {
  const src = pairSource(tiles, true, detail);
  await act(async () => root.render(createElement(FlightStarsLayer, { session, ...props(src.openTiles) } as never)));
  await fly(1);
  await src.come();
  await fly(3);
  return { floor: floorFlown(), asked: src.asked };
}

function again() {
  act(() => root.unmount());
  root = createRoot(container);
}

/** A promise the test settles itself. */
function later<T>() {
  let settle!: (v: T) => void;
  let fail!: (e: Error) => void;
  const promise = new Promise<T>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  return { promise, settle, fail };
}

describe('arrival-own-row-two: Go there arrives at the row the finding names by its catalog id', () => {
  it('named HIP 32349 with no motion (B nearer its place): Sirius A, whichever tile loads last; only the tiles with a row in the window asked', async () => {
    const { tileA, tileB, floorA, given } = namedPair();
    for (const tiles of [[tileA, tileB], [tileB, tileA]]) {
      const { floor, asked } = await flyNamed(there(false, 'HIP 32349'), tiles, given);
      expect(floor / floorA).toBeCloseTo(1, 5);
      expect([...asked].sort()).toEqual(['0/2', '0/3']);
      again();
    }
  });

  it('two rows at one encoded place in one tile, which no angle tells apart: the one the finding names, in either row order', async () => {
    const { a, ref, floorA, floorB } = thePair();
    const d = Math.hypot(ref[0], ref[1], ref[2]);
    const rowA = { pc: d, mag: -1.09, flags: HIP_FLAGS, id: SIRIUS_A };
    const rowB = { pc: d * 1.013, mag: 8.52, flags: 1, id: SIRIUS_B };
    for (const [name, want] of [['HIP 32349', floorA], ['Gaia DR3 2947050466531873024', floorB]] as const) {
      for (const rows of [[rowA, rowB], [rowB, rowA]]) {
        const tile: CatalogStarCoreTile = {
          ...elsewhere, pix: 4, count: 2, directions: new Float32Array([...a, ...a]), distancePc: new Float32Array(rows.map((r) => r.pc)),
          magnitude: new Float32Array(rows.map((r) => r.mag)), colorIndex: new Float32Array([0.5, 0.5]), flags: new Uint8Array(rows.map((r) => r.flags)),
        };
        const { floor } = await flyNamed(there(true, name), [tile], () => Promise.resolve(detailOf(tile, rows.map((r) => r.id))));
        expect(floor / want).toBeCloseTo(1, 5);
        again();
      }
    }
  });

  it('an id alone is not the row: a nearer Gaia row with the same number is not taken for HIP 32349', async () => {
    const { tileA, tileB, floorA, given } = namedPair(SIRIUS_A);
    for (const tiles of [[tileA, tileB], [tileB, tileA]]) {
      const { floor } = await flyNamed(there(false, 'HIP 32349'), tiles, given);
      expect(floor / floorA).toBeCloseTo(1, 5);
      again();
    }
  });

  it('the details fail: the nearest row, and the wait settles on it', async () => {
    const { tileA, tileB, floorB } = namedPair();
    const { floor, asked } = await flyNamed(there(false, 'HIP 32349'), [tileA, tileB], () => Promise.reject(new Error('detail failed')));
    expect(asked.length).toBe(2);
    expect(floor / floorB).toBeCloseTo(1, 5);
    expect(layer().getAttribute('data-row')).toBe('row');
  });

  it('a finding that names none: the nearest row, and no detail asked', async () => {
    const { tileA, tileB, floorB, given } = namedPair();
    const { floor, asked } = await flyNamed(there(false, null), [tileA, tileB], given);
    expect(floor / floorB).toBeCloseTo(1, 5);
    expect(asked).toEqual([]);
  });

  it('the details still to come when the tiles are in: the pace waits on them, no light drawn for the nearer row, then Sirius A', async () => {
    const { tileA, tileB, floorA } = namedPair();
    const pending = [later<CatalogStarDetailTile>(), later<CatalogStarDetailTile>()];
    const byPix = new Map([[tileA.pix, pending[0]!], [tileB.pix, pending[1]!]]);
    const src = pairSource([tileB, tileA], true, (_l, pix) => byPix.get(pix)!.promise);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(false, 'HIP 32349'), ...props(src.openTiles) } as never)));
    await fly(1);
    await src.come();
    await fly(3);
    expect(layer().getAttribute('data-row')).toBe('waiting');
    expect(layer().getAttribute('data-bloom-px')).toBeNull();
    // B's detail first: not its own row, so still waiting on A's
    await act(async () => pending[1]!.settle(detailOf(tileB, [SIRIUS_B])));
    await fly(2);
    expect(layer().getAttribute('data-row')).toBe('waiting');
    await act(async () => pending[0]!.settle(detailOf(tileA, [SIRIUS_A])));
    await fly(3);
    expect(layer().getAttribute('data-row')).toBe('row');
    expect(floorFlown() / floorA).toBeCloseTo(1, 5);
  });

  it('the tiles in hand when the star is picked: the nearer row held back while the details come, then Sirius A', async () => {
    const { tileA, tileB, floorA } = namedPair();
    const pending = later<CatalogStarDetailTile>();
    const src = pairSource([tileB, tileA], true, (_l, pix) => (pix === tileA.pix ? pending.promise : Promise.resolve(detailOf(tileB, [SIRIUS_B]))));
    const unpicked = { ...there(false, 'HIP 32349'), selectedFindingId: null } as ObservationSession;
    await act(async () => root.render(createElement(FlightStarsLayer, { session: unpicked, ...props(src.openTiles) } as never)));
    await fly(1);
    await src.come();
    await fly(2);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(false, 'HIP 32349'), ...props(src.openTiles) } as never)));
    await fly(3);
    expect(layer().getAttribute('data-bloom-px')).toBeNull();
    await act(async () => pending.settle(detailOf(tileA, [SIRIUS_A])));
    await fly(3);
    expect(floorFlown() / floorA).toBeCloseTo(1, 5);
  });

  it('picked again after it was let go: the details asked again for the place, and Sirius A again', async () => {
    const { tileA, tileB, floorA, given } = namedPair();
    const src = pairSource([tileB, tileA], true, given);
    const named = there(false, 'HIP 32349');
    const unpicked = { ...named, selectedFindingId: null } as ObservationSession;
    await act(async () => root.render(createElement(FlightStarsLayer, { session: named, ...props(src.openTiles) } as never)));
    await fly(1);
    await src.come();
    await fly(3);
    expect(floorFlown() / floorA).toBeCloseTo(1, 5);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: unpicked, ...props(src.openTiles) } as never)));
    await fly(2);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: named, ...props(src.openTiles) } as never)));
    await fly(4);
    expect(src.asked.length).toBe(4);
    expect(floorFlown() / floorA).toBeCloseTo(1, 5);
  });

  it('a finding that names none: the nearer row of one tile is not flown to before the other tiles round the place are in', async () => {
    const { tileA, tileB, floorA } = thePair();
    // with its own motion, A is the nearest at the tiles' epoch; B's tile comes first, with frames between
    const src = pairSource([tileA]);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(true, null), ...props(src.openTiles) } as never)));
    await fly(1);
    await src.more(tileB);
    await fly(3);
    expect(layer().getAttribute('data-row')).toBe('waiting');
    await src.come();
    await fly(3);
    expect(layer().getAttribute('data-row')).toBe('row');
    expect(floorFlown() / floorA).toBeCloseTo(1, 5);
  });

  it('the own row in hand from the first tile: the pace is taken at once, not held for the other tiles', async () => {
    const { tileA, tileB, floorA, given } = namedPair();
    const src = pairSource([tileB], true, given);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(false, 'HIP 32349'), ...props(src.openTiles) } as never)));
    await fly(1);
    await src.more(tileA);
    await fly(2);
    expect(layer().getAttribute('data-row')).toBe('row');
    expect(floorFlown() / floorA).toBeCloseTo(1, 5);
    await src.come();
    await fly(3);
    expect(floorFlown() / floorA).toBeCloseTo(1, 5);
  });

  it('an own row past the wait (STAR_ROW_WAIT_S): the nearest flown meanwhile, then Sirius A taken up when it comes', async () => {
    const { tileA, tileB, floorA, floorB } = namedPair();
    const pendingA = later<CatalogStarDetailTile>();
    const src = pairSource([tileA, tileB], true, (_l, pix) => (pix === tileA.pix ? pendingA.promise : Promise.resolve(detailOf(tileB, [SIRIUS_B]))));
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(false, 'HIP 32349'), ...props(src.openTiles) } as never)));
    await fly(1);
    await src.come();
    await fly(3);
    expect(layer().getAttribute('data-row')).toBe('waiting');
    await fly(Math.ceil(STAR_ROW_WAIT_S * 60) + 6);
    expect(layer().getAttribute('data-row')).toBe('row');
    expect(floorFlown() / floorB).toBeCloseTo(1, 5);
    const bloomB = layer().getAttribute('data-bloom-px');
    await act(async () => pendingA.settle(detailOf(tileA, [SIRIUS_A])));
    await fly(3);
    expect(floorFlown() / floorA).toBeCloseTo(1, 5);
    expect(layer().getAttribute('data-bloom-px')).not.toBe(bloomB);
  });
});

// arrival-row-keyed-one (AUDIT-C's verdict on arrival-own-row-two, "the open gap"; the lead's 09:39 line): a second Go
// there while the flight still flies (the reducer takes a second space.enter in space, and the flight's loop runs on)
// must not leave the pace's star or the known-row flag on the first star: the distance the flight is paced by, and the
// readout's "to the star", would be the first star's under the second's name. Both are keyed to their place, so a new
// place starts with neither.
describe('arrival-row-keyed-one: a second Go there mid-flight starts the new star with no row known and no pace of the first', () => {
  /** The flight to Sirius (named HIP 32349, or as given), and the same session asked to Go there to another star while in space. */
  function hop(id: string | null = 'HIP 32349') {
    const first = there(false, id);
    const second = first.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc && f.id !== first.selectedFindingId)!;
    const asked = dispatchAlbedianAction(first, { type: 'space.enter', requestId: 'go-again', expectedViewRevision: first.viewRevision, findingId: second.id, distancePolicy: 'measured_or_estimated' } as never).session;
    const next = { ...asked, spatialView: { ...asked.spatialView, transitionPhase: 'at_space', transitionProgress: 1 } } as ObservationSession;
    return { first, next, placeTwo: flightCameraOf(next, 1440, 900)!.referencePc };
  }

  /** The paced distance and the camera's place, from the layer's own record of the frame. */
  const nearNow = () => {
    const f = layer().getAttribute('data-near')!.split(' ').map(Number);
    return { distancePc: f[0]!, p: [f[4]!, f[5]!, f[6]!] as Vec3 };
  };
  const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  /** A source as pairSource, whose first loadFirst settles when the tiles come and every later one only when let. */
  function twoPlaceSource(tiles: CatalogStarCoreTile[], detail: (layer: number, pix: number, order: number) => Promise<CatalogStarDetailTile>) {
    const src = pairSource(tiles, true, detail);
    const secondAsk = later<void>();
    let asks = 0;
    const openTiles: OpenFlightTiles = async (onTile) => {
      const opened = await src.openTiles(onTile);
      return { ...opened, loadFirst: (view) => (asks++ === 0 ? opened.loadFirst!(view) : secondAsk.promise) };
    };
    return { ...src, openTiles, letSecond: () => act(async () => secondAsk.settle()) };
  }

  it('the two stars stand apart, and the second is asked in space', () => {
    const { first, next, placeTwo } = hop();
    expect(next.selectedFindingId).not.toBe(first.selectedFindingId);
    const { a, ref } = thePair();
    expect(dist(placeTwo, ref)).toBeGreaterThan(0.1);
    expect(angle(placeTwo, a)).toBeGreaterThan(ROW_MATCH_RAD);
  });

  it('from the frame the second star is asked, the flight is paced by its distance, never by the first star\'s row', async () => {
    const { first, next, placeTwo } = hop();
    const { tileA, tileB, floorA, given, a, ref } = namedPair();
    const rowA: Vec3 = [a[0] * Math.hypot(...ref), a[1] * Math.hypot(...ref), a[2] * Math.hypot(...ref)];
    const src = twoPlaceSource([tileA, tileB], given);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: first, ...props(src.openTiles) } as never)));
    await fly(1);
    await src.come();
    await fly(5);
    expect(floorFlown() / floorA).toBeCloseTo(1, 5);
    // Go there again, to the second star, while the flight flies
    await act(async () => root.render(createElement(FlightStarsLayer, { session: next, ...props(src.openTiles) } as never)));
    for (let i = 0; i < 6; i++) {
      await fly(1);
      const { distancePc, p } = nearNow();
      expect(Math.abs(distancePc - dist(p, placeTwo)) / distancePc).toBeLessThan(1e-6);
      expect(Math.abs(distancePc - dist(p, rowA)) / distancePc).toBeGreaterThan(1e-3);
    }
    // no row of the first place stands as known for the second: the pace waits on the second's own tiles
    expect(layer().getAttribute('data-row')).toBe('waiting');
    await src.letSecond();
    await fly(3);
    expect(layer().getAttribute('data-row')).toBe('none');
    const { distancePc, p } = nearNow();
    expect(Math.abs(distancePc - dist(p, placeTwo)) / distancePc).toBeLessThan(1e-6);
    // and the flight closes on the second star
    await fly(240);
    expect(dist(nearNow().p, placeTwo)).toBeLessThan(distancePc * 0.9);
  });

  it('asked while the person steers (no orbit holds the look): the hand-over turns the view to the second star', async () => {
    const { first, next, placeTwo } = hop();
    const { tileA, tileB, given } = namedPair();
    const src = twoPlaceSource([tileA, tileB], given);
    const steered = { ...props(src.openTiles), autopilot: false, steering: true };
    await act(async () => root.render(createElement(FlightStarsLayer, { session: first, ...steered } as never)));
    await fly(1);
    await src.come();
    await fly(5);
    const lookAt = () => {
      const f = layer().getAttribute('data-drawn')!.split(',').map(Number);
      const p: Vec3 = [f[0]!, f[1]!, f[2]!];
      return angle([f[3]!, f[4]!, f[5]!], [placeTwo[0] - p[0], placeTwo[1] - p[1], placeTwo[2] - p[2]]);
    };
    await act(async () => root.render(createElement(FlightStarsLayer, { session: next, ...steered } as never)));
    await fly(1);
    const offAtAsk = lookAt();
    expect(offAtAsk).toBeGreaterThan(0.2);
    await src.letSecond();
    await fly(240);
    expect(lookAt()).toBeLessThan(offAtAsk / 4);
  });

  it('a frame the browser runs between the second Go there\'s render and its place\'s own effect: already the second star, waited on', async () => {
    const { first, next, placeTwo } = hop();
    const { tileA, tileB, floorA, given } = namedPair();
    const src = twoPlaceSource([tileA, tileB], given);
    // a frame run in a layout effect: after the commit that brings the second star, before the passive effects that clear
    // the first star's arrival and ask for the second's row (the order a browser may take; act keeps it from other tests)
    const seen: { distancePc: number; p: Vec3; row: string | null }[] = [];
    const FrameInCommit = ({ on }: { on: boolean }) => {
      useLayoutEffect(() => {
        if (!on) return;
        now += 1000 / 60;
        for (const cb of frames.splice(0)) cb(now);
        seen.push({ ...nearNow(), row: layer().getAttribute('data-row') });
      });
      return null;
    };
    const tree = (session: ObservationSession, on: boolean) => createElement(Fragment, null, createElement(FlightStarsLayer, { session, ...props(src.openTiles) } as never), createElement(FrameInCommit, { on }));
    await act(async () => root.render(tree(first, false)));
    await fly(1);
    await src.come();
    await fly(5);
    expect(floorFlown() / floorA).toBeCloseTo(1, 5);
    await act(async () => root.render(tree(next, true)));
    expect(seen.length).toBeGreaterThan(0);
    const inCommit = seen[0]!;
    expect(Math.abs(inCommit.distancePc - dist(inCommit.p, placeTwo)) / inCommit.distancePc).toBeLessThan(1e-6);
    expect(inCommit.row).toBe('waiting');
  });

  it('a first flight that waited out STAR_ROW_WAIT_S: the second star waits on its own row again, the first wait not carried', async () => {
    const { first, next } = hop(null);
    const { tileA, tileB } = thePair();
    const src = twoPlaceSource([], () => Promise.reject(new Error('no detail')));
    await act(async () => root.render(createElement(FlightStarsLayer, { session: first, ...props(src.openTiles) } as never)));
    await fly(1);
    // the first place's tiles come, but its request never says they are all in: the pace waits out the wait
    await src.more(tileB);
    await src.more(tileA);
    await fly(3);
    expect(layer().getAttribute('data-row')).toBe('waiting');
    await fly(Math.ceil(STAR_ROW_WAIT_S * 60) + 6);
    expect(layer().getAttribute('data-row')).toBe('row');
    await act(async () => root.render(createElement(FlightStarsLayer, { session: next, ...props(src.openTiles) } as never)));
    await fly(3);
    expect(layer().getAttribute('data-row')).toBe('waiting');
  });

  it('the readout\'s "to the star" told after the second Go there is the distance to the second star, never to the first\'s row', async () => {
    const { first, next, placeTwo } = hop();
    const { tileA, tileB, given, a, ref } = namedPair();
    const rowA: Vec3 = [a[0] * Math.hypot(...ref), a[1] * Math.hypot(...ref), a[2] * Math.hypot(...ref)];
    const src = twoPlaceSource([tileA, tileB], given);
    // each figure the page is told, with where the camera stood on the layer's record as it was told
    const told: { toStarPc: number; p: Vec3 }[] = [];
    const onSteer = (s: { toStarPc: number } | null) => {
      // (the first figure is told as the flight begins, before its first frame's record)
      if (s && layer()?.getAttribute('data-near')) told.push({ toStarPc: s.toStarPc, p: nearNow().p });
    };
    await act(async () => root.render(createElement(FlightStarsLayer, { session: first, ...props(src.openTiles), onSteer } as never)));
    await fly(1);
    await src.come();
    await fly(5);
    const before = told.length;
    expect(before).toBeGreaterThan(0);
    // to Sirius A: the first flight's figures are its row's
    expect(told.at(-1)!.toStarPc / dist(told.at(-1)!.p, rowA)).toBeCloseTo(1, 2);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: next, ...props(src.openTiles), onSteer } as never)));
    await fly(30);
    const after = told.slice(before);
    expect(after.length).toBeGreaterThan(0);
    for (const t of after) {
      expect(t.toStarPc / dist(t.p, placeTwo)).toBeCloseTo(1, 2);
      expect(Math.abs(t.toStarPc / dist(t.p, rowA) - 1)).toBeGreaterThan(0.5);
    }
  });
});
