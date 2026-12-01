// @vitest-environment jsdom
import { act, createElement } from 'react';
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
