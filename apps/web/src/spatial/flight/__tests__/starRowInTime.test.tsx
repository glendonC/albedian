// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { raDecToUnitVector } from '@albedian/camera-rig';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { FlightStarsLayer, STAR_ROW_WAIT_S, type OpenFlightTiles } from '../FlightStarsLayer.js';
import { ROW_MATCH_RAD } from '../arrival.js';
import { FLIGHT_LOAD_LIMIT_MAG, flightCameraOf } from '../flightFrame.js';
import { AU_PC, GO_THERE_APPROACH_S, HOVER_WITHIN_FLOORS, nearStarFloorPc } from '../nearStar.js';
import { restPointPx } from '../heldStar.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

// star-row-in-time-one (the lead's order of 29 Nov; LOOK's goflight-check-one.md section 1): the flight never flies to a
// fallback floor. The star's own catalog row is in hand before the approach begins: the layer asks the tile source for the
// tiles that could hold it ahead of the view's queue, and the flight that flies on its own holds at its rest until the
// row is in hand, or until those tiles are in and none holds it (the record's "else the place flown to", a floor of 1 AU).
// A row that comes later still (a tile that failed and came again) is taken up whenever it comes, steering or not.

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

/** The star flown to's own row, as nearStarLayer.test.tsx places it (a hundredth farther, 1e-4 rad off), as bright as Rigel. */
function theRow(w: number, h: number) {
  const ref = flightCameraOf(there(), w, h)!.referencePc;
  const d = Math.hypot(ref[0], ref[1], ref[2]);
  const u = [ref[0] / d, ref[1] / d, ref[2] / d];
  const p = Math.abs(u[2]!) < 0.9 ? [-u[1]!, u[0]!, 0] : [0, -u[2]!, u[1]!];
  const pn = Math.hypot(p[0]!, p[1]!, p[2]!);
  const directions = new Float32Array([u[0]! + (1e-4 * p[0]!) / pn, u[1]! + (1e-4 * p[1]!) / pn, u[2]! + (1e-4 * p[2]!) / pn]);
  const tile: CatalogStarCoreTile = { ...elsewhere, pix: 2, directions, distancePc: new Float32Array([d * 1.01]), magnitude: new Float32Array([0.13]) };
  const floorPc = nearStarFloorPc({ earthPc: tile.distancePc[0]!, magnitude: 0.13 });
  return { tile, floorPc, ref, u };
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
  // (version two: a frame asked for and then cancelled is dropped, as the browser drops it, so a flight that ends and a
  // new one that begins never run two loops side by side, as they would with a cancel that does nothing)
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
/** The distance to the star and its floor, parsecs, as the loop flew them. */
const near = (): [number, number] => {
  const [d, floor] = layer().getAttribute('data-near')!.split(' ').map(Number);
  return [d!, floor!];
};

async function fly(n: number, each?: () => void) {
  for (let r = 0; r < n; r++) {
    now += 1000 / 60;
    const due = frames.splice(0);
    await act(async () => {
      for (const cb of due) cb(now);
    });
    each?.();
  }
}

type Report = { toStarPc: number; speedPcPerS: number; atFloor?: boolean | null } | null;

/** A tile source whose star tiles come when the test says: `come(true)` brings the row, `come(false)` only says they are in. */
function lateSource(row: CatalogStarCoreTile) {
  let give: ((tile: CatalogStarCoreTile) => void) | null = null;
  let done: () => void = () => {};
  const first = new Promise<void>((resolve) => (done = resolve));
  const loadFirst = vi.fn(() => first);
  const openTiles: OpenFlightTiles = async (onTile) => {
    give = onTile;
    onTile(elsewhere);
    return { setView: () => {}, dispose: () => {}, loadFirst };
  };
  const come = async (withRow: boolean) => {
    await act(async () => {
      if (withRow) give!(row);
      done();
      await first;
    });
  };
  return { openTiles, loadFirst, come };
}

const SIZES = [
  { name: 'phone', w: 390, h: 844, phone: true },
  { name: 'laptop', w: 1440, h: 900, phone: false },
] as const;

describe('the star row in hand before the approach (star-row-in-time-one)', () => {
  for (const size of SIZES) {
    it(`holds at the rest until the row comes, then flies to the star's own floor in the approach's time (${size.name})`, async () => {
      const { tile, floorPc } = theRow(size.w, size.h);
      expect(floorPc / AU_PC).toBeGreaterThan(100);
      const { openTiles, come } = lateSource(tile);
      const reports: Report[] = [];
      await act(async () => root.render(createElement(FlightStarsLayer, { session: there(), viewportWidthPx: size.w, viewportHeightPx: size.h, phone: size.phone, openTiles, autopilot: true, steering: false, onPressSky: () => {}, onSteer: (r: Report) => reports.push(r) } as never)));
      await fly(1);
      const [d0] = near();
      // A second and a half with no row (inside STAR_ROW_WAIT_S): past the hand-over's turn, the camera has not moved in
      const held: number[] = [];
      await fly(90, () => held.push(near()[0]));
      for (const d of held) expect(Math.abs(d - d0) / d0).toBeLessThan(1e-9);
      expect(layer().getAttribute('data-row')).toBe('waiting');
      // The row comes: the approach flies to its own floor, never under it, in the approach's own time
      await come(true);
      await fly(1, () => held.push(near()[0]));
      expect(layer().getAttribute('data-row')).toBe('row');
      let hoverAt = -1;
      let least = Infinity;
      await fly(Math.ceil((GO_THERE_APPROACH_S + 2) * 60), () => {
        const [d, floor] = near();
        least = Math.min(least, d / floorPc);
        expect(Math.abs(floor / floorPc - 1)).toBeLessThan(1e-8);
        if (hoverAt < 0 && d <= floor * HOVER_WITHIN_FLOORS) hoverAt = held.length;
        held.push(d);
      });
      const [d, floor] = near();
      expect(Math.abs(floor / floorPc - 1)).toBeLessThan(1e-8);
      expect(d / floorPc).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
      expect(least).toBeGreaterThan(1 - 1e-9);
      // (frame j after the row came is held[89 + j])
      const seconds = (hoverAt - 89) / 60;
      expect(seconds).toBeGreaterThan(GO_THERE_APPROACH_S - 0.3);
      expect(seconds).toBeLessThan(GO_THERE_APPROACH_S + 0.6);
      // The readout's last distance is to the star's own floor, never the 1 AU of a star with no row
      const told = reports.filter((r): r is NonNullable<Report> => r !== null);
      expect(told.at(-1)!.toStarPc / floorPc).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
      expect(told.at(-1)!.atFloor).toBe(true);
      for (const r of told) expect(r.toStarPc).toBeGreaterThan(floorPc * (1 - 1e-9));
      // The row's own star ahead at its resting place on the window, as with a row in hand from the start
      const rest = restPointPx(size.w, size.h, size.phone);
      const [x, y] = layer().getAttribute('data-star-px')!.split(',').map(Number);
      expect(Math.hypot(x! - rest[0], y! - rest[1])).toBeLessThan(2);
    }, 30_000);
  }

  it('asks the tile source for the tiles that could hold the row, around the place flown to, ahead of the view', async () => {
    const { tile, u } = theRow(1440, 900);
    const { openTiles, loadFirst } = lateSource(tile);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, onPressSky: () => {} } as never)));
    expect(loadFirst).toHaveBeenCalledTimes(1);
    const view = (loadFirst.mock.calls[0] as unknown as [{ centerIcrs: number[]; radiusRad: number; limitingMagnitude: number }])[0];
    for (let i = 0; i < 3; i++) expect(view.centerIcrs[i]).toBeCloseTo(u[i]!, 12);
    expect(view.radiusRad).toBe(ROW_MATCH_RAD);
    expect(view.limitingMagnitude).toBe(FLIGHT_LOAD_LIMIT_MAG);
  });

  it('with no row at all among those tiles, flies the place flown to once they are in, as the record says', async () => {
    const { tile } = theRow(1440, 900);
    const { openTiles, come } = lateSource(tile);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, onPressSky: () => {} } as never)));
    await fly(1);
    const [d0] = near();
    await fly(60);
    expect(Math.abs(near()[0] - d0) / d0).toBeLessThan(1e-9);
    await come(false);
    await fly(1);
    expect(layer().getAttribute('data-row')).toBe('none');
    await fly(Math.ceil((GO_THERE_APPROACH_S + 2) * 60));
    const [d, floor] = near();
    expect(Math.abs(floor / AU_PC - 1)).toBeLessThan(1e-8);
    expect(d / floor).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
  }, 30_000);

  it('a row in hand at the hand-over: the approach begins on the first frames, no hold', async () => {
    const { tile, floorPc } = theRow(1440, 900);
    const openTiles: OpenFlightTiles = async (onTile) => {
      onTile(tile);
      return { setView: () => {}, dispose: () => {}, loadFirst: () => Promise.resolve() };
    };
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, onPressSky: () => {} } as never)));
    await fly(1);
    const [d0, floor] = near();
    expect(Math.abs(floor / floorPc - 1)).toBeLessThan(1e-8);
    await fly(30);
    expect(near()[0] / d0).toBeLessThan(0.9);
    expect(layer().getAttribute('data-row')).toBe('row');
  });

  it('a row that comes while the person steers is taken up there: the floor is the row\'s from then on', async () => {
    const { tile, floorPc } = theRow(1440, 900);
    const { openTiles, come } = lateSource(tile);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, steering: true, onPressSky: () => {} } as never)));
    await fly(1);
    const [d1] = near();
    await fly(60);
    // Steering flies on before the row, as it always has: no hold under a person's hands
    expect(near()[0] / d1).toBeLessThan(0.99);
    expect(Math.abs(near()[1] / AU_PC - 1)).toBeLessThan(1e-8);
    const setBefore = Number(layer().getAttribute('data-near')!.split(' ')[3]);
    await come(true);
    await fly(1);
    expect(Math.abs(near()[1] / floorPc - 1)).toBeLessThan(1e-8);
    // The speed the person set is theirs: the row's pace does not raise it under their hands
    expect(Number(layer().getAttribute('data-near')!.split(' ')[3])).toBe(setBefore);
  });

  it('a key that takes the steering during the hold ends it at once, before the page has given the steering', async () => {
    const { tile } = theRow(1440, 900);
    const { openTiles } = lateSource(tile);
    const takes = vi.fn();
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, steering: false, onTakeSteering: takes, onPressSky: () => {} } as never)));
    await fly(60);
    const [d0] = near();
    expect(layer().getAttribute('data-row')).toBe('waiting');
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
    });
    expect(takes).toHaveBeenCalledTimes(1);
    await fly(30);
    expect(near()[0] / d0).toBeLessThan(0.99);
  });

  it('a row given, and its tiles in, in one task before any render: the next frame already flies by the row', async () => {
    const { tile, floorPc } = theRow(1440, 900);
    let give: ((t: CatalogStarCoreTile) => void) | null = null;
    let done: () => void = () => {};
    const first = new Promise<void>((resolve) => (done = resolve));
    const openTiles: OpenFlightTiles = async (onTile) => {
      give = onTile;
      return { setView: () => {}, dispose: () => {}, loadFirst: () => first };
    };
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, onPressSky: () => {} } as never)));
    await fly(10);
    // Outside act: the tile and the promise's answer, then a frame, with no render between
    const warn = vi.spyOn(console, 'error').mockImplementation(() => {});
    give!(tile);
    done();
    await first;
    await Promise.resolve();
    now += 1000 / 60;
    for (const cb of frames.splice(0)) cb(now);
    warn.mockRestore();
    expect(Math.abs(near()[1] / floorPc - 1)).toBeLessThan(1e-8);
    expect(layer().getAttribute('data-row')).toBe('row');
  });

  it('with no WebGL there is no catalog to ask: the flight flies the place flown to, no hold', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { tile } = theRow(1440, 900);
    const { openTiles, loadFirst } = lateSource(tile);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, onPressSky: () => {} } as never)));
    await fly(1);
    const [d0] = near();
    await fly(30);
    expect(near()[0] / d0).toBeLessThan(0.9);
    expect(layer().getAttribute('data-row')).toBe('none');
    expect(loadFirst).not.toHaveBeenCalled();
  });
});

// Version two (AUDIT-D's verdict .lead/kiro/verdicts/star-row-in-time-one.md and the lead's answer of 16:45 on 29 Nov):
// the paths no test held (a second star asked while the first's tiles are out; a request that fails), and a bound on
// the hold, so a first press never hangs on a request that never answers.
describe('star-row-in-time-one version two: a second star, a failed request, a request that never answers', () => {
  function thereTo(i: number, moving: boolean): ObservationSession {
    const base = createSyntheticCalibratedSession();
    const session = { ...base, sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 1920, height: 1080, durationMs: 0 }, spatialView: { ...base.spatialView, mode: 'source_2d' } } as ObservationSession;
    const stars = session.observationSolution!.findings.filter((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc);
    const gone = dispatchAlbedianAction(session, { type: 'space.enter', requestId: `go-${i}`, expectedViewRevision: session.viewRevision, findingId: stars[i]!.id, distancePolicy: 'measured_or_estimated' } as never).session;
    return { ...gone, spatialView: { ...gone.spatialView, transitionPhase: moving ? 'transitioning' : 'at_space', transitionProgress: moving ? 0.5 : 1 } } as ObservationSession;
  }
  /** A source whose every ask for a star's tiles is answered when the test says, in any order. */
  function askedSource() {
    const asks: { resolve: () => void; reject: (e: unknown) => void }[] = [];
    const loadFirst = vi.fn(() => new Promise<void>((resolve, reject) => asks.push({ resolve, reject })));
    const openTiles: OpenFlightTiles = async (onTile) => {
      onTile(elsewhere);
      return { setView: () => {}, dispose: () => {}, loadFirst };
    };
    return { openTiles, loadFirst, asks };
  }
  const tree = (session: ObservationSession, openTiles: OpenFlightTiles) =>
    createElement(FlightStarsLayer, { session, viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, steering: false, onPressSky: () => {} } as never);
  const answer = (settle: () => void) =>
    act(async () => {
      settle();
      await Promise.resolve();
      await Promise.resolve();
    });

  it('a second star asked while the first star\'s tiles are still out: their coming says nothing of the second\'s row', async () => {
    const { openTiles, loadFirst, asks } = askedSource();
    await act(async () => root.render(tree(thereTo(0, false), openTiles)));
    await fly(10);
    expect(layer().getAttribute('data-row')).toBe('waiting');
    // Go there to another star, the first star's ask unanswered
    await act(async () => root.render(tree(thereTo(1, true), openTiles)));
    await act(async () => root.render(tree(thereTo(1, false), openTiles)));
    expect(loadFirst).toHaveBeenCalledTimes(2);
    await fly(2);
    expect(layer().getAttribute('data-row')).toBe('waiting');
    // The first star's tiles come in now, after the second's ask: the second still holds
    await answer(() => asks[0]!.resolve());
    await fly(30);
    expect(layer().getAttribute('data-row')).toBe('waiting');
    // Its own coming in ends its hold (no row among them: the place flown to)
    await answer(() => asks[1]!.resolve());
    await fly(1);
    expect(layer().getAttribute('data-row')).toBe('none');
  });

  it('a second star after the first star\'s row was known: the second holds for its own, never carrying the first\'s', async () => {
    const { openTiles, asks } = askedSource();
    await act(async () => root.render(tree(thereTo(0, false), openTiles)));
    await fly(2);
    await answer(() => asks[0]!.resolve());
    await fly(2);
    expect(layer().getAttribute('data-row')).toBe('none');
    await act(async () => root.render(tree(thereTo(1, true), openTiles)));
    await act(async () => root.render(tree(thereTo(1, false), openTiles)));
    await fly(1);
    const [d0] = near();
    await fly(30);
    expect(layer().getAttribute('data-row')).toBe('waiting');
    expect(Math.abs(near()[0] - d0) / d0).toBeLessThan(1e-9);
  });

  it('a request that fails, no row among the tiles: the row known at once, the place flown to at a floor of 1 AU', async () => {
    const openTiles: OpenFlightTiles = async (onTile) => {
      onTile(elsewhere);
      return { setView: () => {}, dispose: () => {}, loadFirst: () => Promise.reject(new Error('tile request failed')) };
    };
    await act(async () => root.render(tree(there(), openTiles)));
    await fly(1);
    const [d0] = near();
    await fly(30);
    expect(layer().getAttribute('data-row')).toBe('none');
    expect(Math.abs(near()[1] / AU_PC - 1)).toBeLessThan(1e-8);
    expect(near()[0] / d0).toBeLessThan(0.999);
  });

  it('a request that never answers: held STAR_ROW_WAIT_S at most, then the place flown to as on a failed request; a row that comes after is still taken up, at its own floor and never inside it', async () => {
    const { tile, floorPc } = theRow(1440, 900);
    let give: ((t: CatalogStarCoreTile) => void) | null = null;
    const openTiles: OpenFlightTiles = async (onTile) => {
      give = onTile;
      onTile(elsewhere);
      return { setView: () => {}, dispose: () => {}, loadFirst: () => new Promise<void>(() => {}) };
    };
    expect(STAR_ROW_WAIT_S).toBe(2);
    await act(async () => root.render(tree(there(), openTiles)));
    await fly(1);
    const [d0] = near();
    await fly(Math.round(STAR_ROW_WAIT_S * 60) - 3, () => expect(Math.abs(near()[0] - d0) / d0).toBeLessThan(1e-9));
    expect(layer().getAttribute('data-row')).toBe('waiting');
    await fly(5);
    expect(layer().getAttribute('data-row')).toBe('none');
    expect(Math.abs(near()[1] / AU_PC - 1)).toBeLessThan(1e-8);
    const [d1] = near();
    await fly(60);
    expect(near()[0] / d1).toBeLessThan(0.99);
    // The row comes a second after the give-up (its tile from the view's queue): taken up, flown to its own floor
    await act(async () => give!(tile));
    await fly(1);
    expect(layer().getAttribute('data-row')).toBe('row');
    expect(Math.abs(near()[1] / floorPc - 1)).toBeLessThan(1e-8);
    let least = Infinity;
    await fly(Math.ceil((GO_THERE_APPROACH_S + 2) * 60), () => {
      least = Math.min(least, near()[0] / floorPc);
    });
    expect(least).toBeGreaterThan(1 - 1e-9);
    expect(near()[0] / floorPc).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
  }, 30_000);

  it('the wait counts while the person steers too: given back after it, the flight flies the place flown to, no new hold', async () => {
    const openTiles: OpenFlightTiles = async (onTile) => {
      onTile(elsewhere);
      return { setView: () => {}, dispose: () => {}, loadFirst: () => new Promise<void>(() => {}) };
    };
    const steered = (steering: boolean) => createElement(FlightStarsLayer, { session: there(), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, steering, onPressSky: () => {} } as never);
    await act(async () => root.render(steered(true)));
    await fly(Math.round(STAR_ROW_WAIT_S * 60) - 3);
    expect(layer().getAttribute('data-row')).toBe('waiting');
    await fly(5);
    expect(layer().getAttribute('data-row')).toBe('none');
    await act(async () => root.render(steered(false)));
    await fly(1);
    const [d0] = near();
    await fly(30);
    expect(near()[0] / d0).toBeLessThan(0.99);
    expect(Math.abs(near()[1] / AU_PC - 1)).toBeLessThan(1e-8);
  });
});
