// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { raDecToUnitVector } from '@albedian/camera-rig';
import { MOTION_TOKENS } from '@albedian/design-system';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { FlightStarsLayer, type OpenFlightTiles } from '../FlightStarsLayer.js';
import { flightCameraOf } from '../flightFrame.js';
import { restPointPx } from '../heldStar.js';
import { AU_PC, HOVER_WITHIN_FLOORS, nearStarFloorPc } from '../nearStar.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

// reduce-motion-floor-one (the lead's queue of 29 Nov, DECIDED-BY-LEAD on MOTION's stack-measure.md item 3): under Reduce
// Motion nothing travels (resolveTransitionTiming: every change is the record's one dissolve, MOTION_TOKENS.dissolveMs,
// ease-in-out). Go there ends at the star's own floor with no approach flown: the camera stands there from the flight's
// first frame, the readout at the floor's distance at once and still there. A row that comes only after the flight is
// drawn (star-row-in-time-one's hold) is placed at its floor in that dissolve, not a cut.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function there(reduced: boolean, moving = false): ObservationSession {
  const base = createSyntheticCalibratedSession();
  const session = { ...base, reducedMotion: reduced, sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 1920, height: 1080, durationMs: 0 }, spatialView: { ...base.spatialView, mode: 'source_2d' } } as ObservationSession;
  const star = session.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc)!;
  const gone = dispatchAlbedianAction(session, { type: 'space.enter', requestId: 'go', expectedViewRevision: session.viewRevision, findingId: star.id, distancePolicy: 'measured_or_estimated' } as never).session;
  return { ...gone, spatialView: { ...gone.spatialView, transitionPhase: moving ? 'transitioning' : 'at_space', transitionProgress: moving ? 0.5 : 1 } } as ObservationSession;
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

/** The star flown to's own row (as starRowInTime.test.tsx places it), as bright as Rigel. */
function theRow(w: number, h: number) {
  const ref = flightCameraOf(there(true), w, h)!.referencePc;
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
const near = (): [number, number] => {
  const [d, floor] = layer().getAttribute('data-near')!.split(' ').map(Number);
  return [d!, floor!];
};
const fromEarth = () => layer().getAttribute('data-from-earth-pc');
const dissolve = () => container.querySelector<HTMLCanvasElement>('[data-testid="flight-dissolve"]');
/** The browser's word that the overlay's dissolve has played (jsdom runs no CSS animation, so the test says it). */
const ended = () => act(async () => void dissolve()?.dispatchEvent(new Event('animationend')));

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

/** The frames due run with no time gone since the last (a browser's first frame often comes so). */
async function atOnce() {
  const due = frames.splice(0);
  await act(async () => {
    for (const cb of due) cb(now);
  });
}

type Report = { toStarPc: number; speedPcPerS: number; atFloor?: boolean | null } | null;

function lateSource(row: CatalogStarCoreTile) {
  let give: ((tile: CatalogStarCoreTile) => void) | null = null;
  let done: () => void = () => {};
  const first = new Promise<void>((resolve) => (done = resolve));
  const openTiles: OpenFlightTiles = async (onTile) => {
    give = onTile;
    onTile(elsewhere);
    return { setView: () => {}, dispose: () => {}, loadFirst: () => first };
  };
  const come = async (withRow: boolean) => {
    await act(async () => {
      if (withRow) give!(row);
      done();
      await first;
    });
  };
  return { openTiles, come };
}

const SIZES = [
  { name: 'phone', w: 390, h: 844, phone: true },
  { name: 'laptop', w: 1440, h: 900, phone: false },
] as const;

describe('Reduce Motion: Go there ends at the star\'s own floor, nothing flown (reduce-motion-floor-one)', () => {
  for (const size of SIZES) {
    it(`stands at the floor from the first frame, the readout told at once, and stays (${size.name})`, async () => {
      const { tile, floorPc } = theRow(size.w, size.h);
      const openTiles: OpenFlightTiles = async (onTile) => {
        onTile(tile);
        return { setView: () => {}, dispose: () => {}, loadFirst: () => Promise.resolve() };
      };
      const reports: Report[] = [];
      const tree = (moving: boolean) => createElement(FlightStarsLayer, { session: there(true, moving), viewportWidthPx: size.w, viewportHeightPx: size.h, phone: size.phone, openTiles, autopilot: true, steering: false, onPressSky: () => {}, onSteer: (r: Report) => reports.push(r) } as never);
      // The row in hand before the flight begins (its tiles in during the move there), then at rest
      await act(async () => root.render(tree(true)));
      await act(async () => root.render(tree(false)));
      const toldFirst = reports.filter((r): r is NonNullable<Report> => r !== null);
      expect(toldFirst).toHaveLength(1);
      expect(toldFirst[0]!.atFloor).toBe(true);
      expect(toldFirst[0]!.toStarPc / floorPc).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
      await fly(1);
      // Placed in the page's own dissolve of Go there: no copy of the layer's own laid over it on the first frame
      expect(dissolve()).toBeNull();
      const [d, floor] = near();
      expect(Math.abs(floor / floorPc - 1)).toBeLessThan(1e-8);
      expect(d / floorPc).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
      expect(d / floorPc).toBeGreaterThan(1 - 1e-9);
      expect(layer().getAttribute('data-autopilot')).toBe('floor');
      const told = reports.filter((r): r is NonNullable<Report> => r !== null);
      expect(told).toHaveLength(1);
      expect(told[0]!.atFloor).toBe(true);
      expect(told[0]!.toStarPc / floorPc).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
      // The star ahead at its resting place, and nothing moves after: no approach, no orbit at the floor
      const rest = restPointPx(size.w, size.h, size.phone);
      const [x, y] = layer().getAttribute('data-star-px')!.split(',').map(Number);
      expect(Math.hypot(x! - rest[0], y! - rest[1])).toBeLessThan(2);
      const at = fromEarth();
      await fly(5 * 60, () => {
        expect(fromEarth()).toBe(at);
        expect(near()[0] / floorPc).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
      });
      // Placed in the page's own dissolve of Go there: no second dissolve of the layer's own
      expect(dissolve()).toBeNull();
    });
  }

  it('without Reduce Motion the approach is flown as before (not placed)', async () => {
    const { tile, floorPc } = theRow(1440, 900);
    const openTiles: OpenFlightTiles = async (onTile) => {
      onTile(tile);
      return { setView: () => {}, dispose: () => {}, loadFirst: () => Promise.resolve() };
    };
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(false), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, onPressSky: () => {} } as never)));
    await fly(1);
    expect(near()[0] / floorPc).toBeGreaterThan(100);
  });

  it('a row that comes after the flight is drawn: held at the rest, then placed at its floor in the one dissolve, not a cut', async () => {
    const { tile, floorPc } = theRow(1440, 900);
    const { openTiles, come } = lateSource(tile);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(true), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, onPressSky: () => {} } as never)));
    await fly(1);
    const [d0] = near();
    await fly(60);
    // Held at the rest a light year out, far from any floor, the bare place's included, until the row is in hand
    expect(Math.abs(near()[0] - d0) / d0).toBeLessThan(1e-9);
    expect(near()[0] / near()[1]).toBeGreaterThan(1000);
    expect(dissolve()).toBeNull();
    await come(true);
    await fly(1);
    // At the floor on the row's frame
    expect(Math.abs(near()[1] / floorPc - 1)).toBeLessThan(1e-8);
    expect(near()[0] / floorPc).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
    // The view it left laid over it whole on that frame; from the next, it dissolves out over the record's dissolve,
    // ease-in-out (version two: begun and clocked on the frame after the placement), then is gone
    const out = dissolve();
    expect(out).not.toBeNull();
    expect(out!.getAttribute('style')).not.toContain('animation');
    await fly(1);
    expect(dissolve()).toBe(out);
    expect(out!.getAttribute('style')).toContain('look-mo-frame-out');
    expect(out!.getAttribute('style')).toContain('var(--look-mo-dur-dissolve)');
    expect(out!.getAttribute('style')).toContain('var(--look-mo-ease-dissolve)');
    // still there through its length, and gone when the browser says the dissolve has played (animationend)
    await fly(Math.ceil(MOTION_TOKENS.dissolveMs / (1000 / 60)) + 2);
    expect(dissolve()).toBe(out);
    await ended();
    expect(dissolve()).toBeNull();
  });

  it('a row that comes after the place flown to was placed with no row known: placed again at the row\'s own floor, dissolved', async () => {
    const { tile, floorPc } = theRow(1440, 900);
    let give: ((t: CatalogStarCoreTile) => void) | null = null;
    const openTiles: OpenFlightTiles = async (onTile) => {
      give = onTile;
      onTile(elsewhere);
      return { setView: () => {}, dispose: () => {}, loadFirst: () => Promise.resolve() };
    };
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(true), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, onPressSky: () => {} } as never)));
    await fly(30);
    expect(Math.abs(near()[1] / AU_PC - 1)).toBeLessThan(1e-8);
    await ended();
    expect(dissolve()).toBeNull();
    // The row the view's queue brought later still (a tile that failed and came again)
    await act(async () => give!(tile));
    await fly(1);
    expect(Math.abs(near()[1] / floorPc - 1)).toBeLessThan(1e-8);
    expect(near()[0] / floorPc).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
    expect(dissolve()).not.toBeNull();
  });

  it('a key that takes the steering while the row is awaited: never placed, the person flies on from the rest', async () => {
    const { tile, floorPc } = theRow(1440, 900);
    const { openTiles, come } = lateSource(tile);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(true), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, onTakeSteering: () => {}, onPressSky: () => {} } as never)));
    await fly(30);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
    });
    await come(true);
    await fly(1);
    expect(near()[0] / floorPc).toBeGreaterThan(100);
    expect(dissolve()).toBeNull();
  });

  it('with no row at all: placed at the place flown to\'s floor of 1 AU once its tiles are in, as the record says', async () => {
    const { tile } = theRow(1440, 900);
    const { openTiles, come } = lateSource(tile);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(true), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, onPressSky: () => {} } as never)));
    await fly(30);
    await come(false);
    await fly(1);
    const [d, floor] = near();
    expect(Math.abs(floor / AU_PC - 1)).toBeLessThan(1e-8);
    expect(d / floor).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
  });

  // Version three (AUDIT-D's corrected verdict: askApp.test.tsx's Reduce Motion case read "this flight: 0.961 au each
  // second" at a placement). A step of no time flies nothing and tells the pace's ask (the floor over the approach's time
  // constant); a camera placed at its floor stands there, so every report it gives tells none, the speed it truly flies
  const told = (reports: Report[]) => reports.filter((r): r is NonNullable<Report> => r !== null);
  it('placed at the floor as the flight begins: no speed told, on a first frame with no time gone too', async () => {
    const { tile } = theRow(1440, 900);
    const openTiles: OpenFlightTiles = async (onTile) => {
      onTile(tile);
      return { setView: () => {}, dispose: () => {}, loadFirst: () => Promise.resolve() };
    };
    const reports: Report[] = [];
    const tree = (moving: boolean) => createElement(FlightStarsLayer, { session: there(true, moving), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, steering: false, onPressSky: () => {}, onSteer: (r: Report) => reports.push(r) } as never);
    await act(async () => root.render(tree(true)));
    await act(async () => root.render(tree(false)));
    await atOnce();
    await fly(60);
    expect(told(reports).length).toBeGreaterThan(0);
    expect(told(reports).map((r) => r.speedPcPerS)).toEqual(told(reports).map(() => 0));
  });

  it('placed at the floor in the loop, on a frame with no time gone: no speed told there or after', async () => {
    const { tile } = theRow(1440, 900);
    const { openTiles, come } = lateSource(tile);
    const reports: Report[] = [];
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(true), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, onTakeSteering: () => {}, onPressSky: () => {}, onSteer: (r: Report) => reports.push(r) } as never)));
    await fly(30);
    await come(false);
    const from = reports.length;
    await atOnce();
    const [d, floor] = near();
    expect(Math.abs(floor / AU_PC - 1)).toBeLessThan(1e-8);
    expect(d / floor).toBeLessThanOrEqual(HOVER_WITHIN_FLOORS);
    await fly(60);
    const after = told(reports.slice(from));
    expect(after.length).toBeGreaterThan(0);
    expect(after.map((r) => r.speedPcPerS)).toEqual(after.map(() => 0));
    // and once the person steers off it (a held arrow), the speed told is the one flown again
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', bubbles: true })));
    await fly(60);
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft', bubbles: true })));
    expect(told(reports).at(-1)!.speedPcPerS).toBeGreaterThan(0);
  });

  it('the person steering under Reduce Motion is never placed: steering flies as it always has', async () => {
    const { tile, floorPc } = theRow(1440, 900);
    const openTiles: OpenFlightTiles = async (onTile) => {
      onTile(tile);
      return { setView: () => {}, dispose: () => {}, loadFirst: () => Promise.resolve() };
    };
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(true), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, steering: true, onPressSky: () => {} } as never)));
    await fly(1);
    expect(near()[0] / floorPc).toBeGreaterThan(100);
  });

  // Version two (AUDIT-D's verdict .lead/kiro/verdicts/reduce-motion-floor-one.md, the lead's answer of 17:00 on 29 Nov)
  it('a long frame at the row (a slow machine): the dissolve still plays its whole length after it, never cut to a frame', async () => {
    const { tile } = theRow(1440, 900);
    const { openTiles, come } = lateSource(tile);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(true), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, onPressSky: () => {} } as never)));
    await fly(10);
    await come(true);
    // The placement's frame comes with the time it was due, 300 ms before the clock now reads (the row's long task)
    const due = now + 1000 / 60;
    now += 300 + 1000 / 60;
    const late = frames.splice(0);
    await act(async () => {
      for (const cb of late) cb(due);
    });
    const out = dissolve();
    expect(out).not.toBeNull();
    // Through the dissolve's whole length after it, more long frames or not, until the browser says it has played
    let stood = 0;
    for (let i = 0; i < 4; i++) {
      const due2 = now + 1000 / 60;
      now += 120;
      const more = frames.splice(0);
      await act(async () => {
        for (const cb of more) cb(due2);
      });
      if (dissolve() === out) stood += 1;
    }
    expect(stood).toBe(4);
    expect(out!.getAttribute('style')).toContain('look-mo-frame-out');
    await ended();
    expect(dissolve()).toBeNull();
  });

  it('if the browser never says the dissolve has played, the loop\'s clock takes the overlay at three times its length', async () => {
    const { tile } = theRow(1440, 900);
    const { openTiles, come } = lateSource(tile);
    await act(async () => root.render(createElement(FlightStarsLayer, { session: there(true), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, onPressSky: () => {} } as never)));
    await fly(10);
    await come(true);
    await fly(2);
    const out = dissolve();
    expect(out).not.toBeNull();
    const length = Math.floor((3 * MOTION_TOKENS.dissolveMs) / (1000 / 60));
    await fly(length - 2);
    expect(dissolve()).toBe(out);
    await fly(3);
    expect(dissolve()).toBeNull();
  });

  it('a flight that ends inside the dissolve takes the overlay with it: no copy of the old view is left over the layer', async () => {
    const { tile } = theRow(1440, 900);
    const { openTiles, come } = lateSource(tile);
    const tree = (moving: boolean) => createElement(FlightStarsLayer, { session: there(true, moving), viewportWidthPx: 1440, viewportHeightPx: 900, openTiles, autopilot: true, onPressSky: () => {} } as never);
    await act(async () => root.render(tree(false)));
    await fly(10);
    await come(true);
    await fly(2);
    expect(dissolve()).not.toBeNull();
    // Back to Moment, or another Go there, a few frames into the dissolve: the flight ends
    await act(async () => root.render(tree(true)));
    expect(dissolve()).toBeNull();
  });
});
