// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { ObservationSession } from '@albedian/contracts';
import { raDecToUnitVector } from '@albedian/camera-rig';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { FlightStarsLayer, type OpenFlightTiles } from '../FlightStarsLayer.js';
import { HANDOVER_EASE_S, type CraftRenderer } from '../FlightCraftLayer.js';
import { CRAFTS } from '../crafts.js';
import { suitReadoutClasses, suitReadoutTiming, type SuitReadoutShown } from '../suitReadout.js';
import { SUIT_READOUT_GAP_PX, backpackOf } from '../suitReadoutPlace.js';
import type { CatalogStarCoreTile } from '../../catalogStars/tileCodec.js';

// suit-readout-place-one, the held form, in the flight's own frame loop: the laptop's readout (a stand-in for WEB-UX's
// `#flight-readout`, its classes switched as RevealPhoto's hook switches them) leaves its corner as the craft's hand-over
// to the chase starts, arrives beside the craft as it settles, and is held there; each fall-back takes it back to the
// corner; at phone width and under Reduce Motion it never leaves the corner.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function arriving(progress: number, reduced = false): ObservationSession {
  const base = createSyntheticCalibratedSession();
  const session = { ...base, reducedMotion: reduced, sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 1920, height: 1080, durationMs: 0 }, spatialView: { ...base.spatialView, mode: 'source_2d' } } as ObservationSession;
  const star = session.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc)!;
  const gone = dispatchAlbedianAction(session, { type: 'space.enter', requestId: 'go', expectedViewRevision: session.viewRevision, findingId: star.id, distancePolicy: 'measured_or_estimated' } as never).session;
  return { ...gone, spatialView: { ...gone.spatialView, transitionPhase: progress >= 1 ? 'at_space' : 'phase_b_sky_to_space', transitionProgress: Math.min(1, progress) } } as ObservationSession;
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

const rect = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

let container: HTMLDivElement;
let root: Root;
let frames: Map<number, FrameRequestCallback>;
let frameId = 0;
let now = 10_000;
let readout: HTMLElement;
/** The classes told, which React writes on the readout only after its render and commit: here two frames on, as under load. */
let pendingClass: string | null = null;
let pendingFrames = 0;
/** The bottom controls' top, which a test may raise. */
let pillsTop = 0;
let told: { atMs: number; shown: SuitReadoutShown; box: number[] | null; starPx: string | null }[];
const W = 1440;
const H = 900;

/** A stand-in for WEB-UX's laptop readout: 368 by 385, its head line the tag pill (0 to 92) and the craft's name (102 to 262). */
function standIn(): HTMLElement {
  const el = document.createElement('section');
  el.id = 'flight-readout';
  el.className = 'flight-readout';
  const head = document.createElement('div');
  head.className = 'flight-readout__head';
  const tag = document.createElement('span');
  const name = document.createElement('span');
  tag.setAttribute('data-evidence-class', 'simulated');
  head.append(tag, name);
  const trip = document.createElement('p');
  trip.setAttribute('data-testid', 'pilot-trip');
  el.append(head, trip);
  // React's own size for the block: 320 in today's corner, UIUX's 368 under by-craft
  Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => (el.classList.contains('by-craft') ? 368 : 320) });
  Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => 385 });
  el.getBoundingClientRect = () => rect(0, 0, 368, 385);
  head.getBoundingClientRect = () => rect(0, 0, 368, 24);
  tag.getBoundingClientRect = () => rect(0, 2, 92, 22);
  name.getBoundingClientRect = () => rect(102, 0, 262, 24);
  document.body.appendChild(el);
  // the bottom controls
  const pills = document.createElement('div');
  pills.setAttribute('data-testid', 'flight-pills');
  pills.getBoundingClientRect = () => rect(560, pillsTop, 880, pillsTop + 40);
  document.body.appendChild(pills);
  return el;
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  frames = new Map();
  told = [];
  pendingClass = null;
  pillsTop = H - 80;
  readout = standIn();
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
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const onSuitReadout = (shown: SuitReadoutShown) => {
  told.push({ atMs: now, shown, box: box(), starPx: container.querySelector('[data-testid="flight-stars"]')?.getAttribute('data-star-px') ?? null });
  // RevealPhoto's hook: React writes the classes on the readout
  pendingClass = `flight-readout${suitReadoutClasses(shown)}`;
  pendingFrames = 2;
};
const craftEl = () => container.querySelector('[data-testid="flight-craft"]');
const box = () => craftEl()?.getAttribute('data-box')?.split(',').map(Number) ?? null;
const at = (): [number, number] | null => {
  const x = readout.style.getPropertyValue('--by-craft-x');
  const y = readout.style.getPropertyValue('--by-craft-y');
  return x && y ? [parseFloat(x), parseFloat(y)] : null;
};
const hairline = () => container.querySelector<SVGSVGElement>('[data-testid="suit-hairline"]');

async function fly(n: number, each?: () => void) {
  for (let r = 0; r < n; r++) {
    now += 1000 / 60;
    const due = [...frames.values()];
    frames.clear();
    await act(async () => {
      for (const cb of due) cb(now);
      if (pendingClass !== null && --pendingFrames <= 0) {
        readout.className = pendingClass;
        pendingClass = null;
      }
    });
    each?.();
  }
}

type Props = { reduced?: boolean; phone?: boolean; cone?: boolean; craft?: unknown; told?: boolean; steering?: boolean; free?: boolean; load?: () => Promise<THREE.Group> };
const tree = (s: ObservationSession, p: Props = {}) =>
  createElement(FlightStarsLayer, {
    session: s, viewportWidthPx: W, viewportHeightPx: H, phone: p.phone ?? false, cone: p.cone ?? false, openTiles, steering: p.steering ?? false, freeFlight: p.free ?? false, autopilot: true, onPressSky: () => {},
    craft: p.craft === undefined ? CRAFTS['voyager-1']! : p.craft, craftLoad: p.load ?? craftLoad, makeCraftRenderer,
    ...(p.told === false ? {} : { onSuitReadout }),
  } as never);

/** The flight there's last frames with the craft at its arrival framing, then the hand-over to the chase. */
async function arrive(p: Props = {}): Promise<number> {
  await act(async () => root.render(tree(arriving(0.9, p.reduced), p)));
  await act(async () => await new Promise((r) => setTimeout(r, 0)));
  for (let i = 1; i <= 10; i++) {
    await act(async () => root.render(tree(arriving(0.9 + i * 0.01, p.reduced), p)));
    await fly(1);
  }
  // the first frame the craft is drawn in the chase: its hand-over starts there
  let chaseAt = -1;
  for (let i = 0; i < 30 && chaseAt < 0; i++) {
    await fly(1);
    if (craftEl()?.getAttribute('data-pose') === 'chase') chaseAt = now;
  }
  return chaseAt;
}

const phases = () => told.map((t) => t.shown.phase);

describe('the readout carried by the craft, held form (suit-readout-place-one)', () => {
  it('at MOTION\'s timings: leaves as the hand-over starts, arrives beside the craft as it settles, held there', async () => {
    const chaseAt = await arrive();
    expect(chaseAt).toBeGreaterThan(0);
    await fly(Math.round(((HANDOVER_EASE_S * 1000 + suitReadoutTiming(false).arriveMs) / 1000) * 60) + 6);
    const leave = told.find((t) => t.shown.phase === 'leaving')!;
    expect(leave.atMs - chaseAt).toBeLessThanOrEqual(1000 / 60 + 1e-6);
    const arrival = told.find((t) => t.shown.phase === 'arriving')!;
    expect(arrival.shown.byCraft).toBe(true);
    expect(arrival.atMs - chaseAt).toBeGreaterThanOrEqual(HANDOVER_EASE_S * 1000 - 1e-6);
    expect(arrival.atMs - chaseAt).toBeLessThan(HANDOVER_EASE_S * 1000 + 3 * (1000 / 60));
    expect(phases().slice(-1)[0]).toBe('placed');
    expect(readout.className).toBe('flight-readout by-craft place-in');
    // beside the craft's box as drawn when it settled, 40 px off it, on the side away from the star
    // the box and the star as drawn on the frame the place was taken
    const b = arrival.box!;
    const place = at()!;
    const starX = Number(arrival.starPx!.split(',')[0]);
    const awayLeft = starX >= (b[0]! + b[2]!) / 2;
    if (awayLeft) expect(b[0]! - (place[0] + 368)).toBeCloseTo(SUIT_READOUT_GAP_PX, 0);
    else expect(place[0] - b[2]!).toBeCloseTo(SUIT_READOUT_GAP_PX, 0);
    // the hairline drawn, ending 14 px off the head line's near end at its middle
    const line = hairline()!.querySelector('line')!;
    expect(hairline()!.getAttribute('data-place')).toBe('in');
    expect(Number(line.getAttribute('x2'))).toBeCloseTo(awayLeft ? place[0] + 262 + 14 : place[0] - 14, 0);
    expect(Number(line.getAttribute('y2'))).toBeCloseTo(place[1] + 12, 0);
    // held: a second on, at the hover, the place stands where it was put
    await fly(60);
    expect(at()).toEqual(place);
    expect(phases().slice(-1)[0]).toBe('placed');
    // while the hairline's backpack end follows the box as drawn now (a line has no words to hop), its block end stays
    const nowBox = box()!;
    const pack = backpackOf({ left: nowBox[0]!, top: nowBox[1]!, right: nowBox[2]!, bottom: nowBox[3]! }, awayLeft ? 'left' : 'right');
    expect(Number(line.getAttribute('x1'))).toBeCloseTo(pack[0], 0);
    expect(Number(line.getAttribute('y1'))).toBeCloseTo(pack[1], 0);
    expect(Number(line.getAttribute('y2'))).toBeCloseTo(place[1] + 12, 0);
  });

  it('under Reduce Motion it never leaves the corner', async () => {
    await arrive({ reduced: true });
    await fly(120);
    expect(told.filter((t) => t.shown.phase !== 'corner')).toEqual([]);
    expect(at()).toBeNull();
    expect(readout.className).toBe('flight-readout');
  });

  it('at phone width nothing is told or drawn', async () => {
    await arrive({ phone: true });
    await fly(120);
    expect(told.filter((t) => t.shown.phase !== 'corner')).toEqual([]);
    expect(hairline()).toBeNull();
  });

  it('with no craft it stays in the corner', async () => {
    await arrive({ craft: null });
    await fly(120);
    expect(told.filter((t) => t.shown.phase !== 'corner')).toEqual([]);
  });

  it('the details list opened: the same leave, then the corner; closed: back beside the craft', async () => {
    await arrive();
    await fly(120);
    expect(readout.className).toBe('flight-readout by-craft place-in');
    const list = document.createElement('ul');
    list.setAttribute('data-testid', 'flight-details');
    readout.appendChild(list);
    const from = told.length;
    await fly(60);
    const after = told.slice(from).map((t) => t.shown);
    // it leaves where it stands, still by the craft, then arrives in the corner
    expect(after[0]).toMatchObject({ byCraft: true, phase: 'leaving' });
    expect(after.slice(-1)[0]).toMatchObject({ byCraft: false, phase: 'placed' });
    expect(at()).toBeNull();
    expect(hairline()!.hasAttribute('data-place')).toBe(false);
    list.remove();
    await fly(90);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: true, phase: 'placed' });
    expect(at()).not.toBeNull();
  });

  it('the craft picked with the picker\'s list still open: the corner block waits for it to shut, then goes once', async () => {
    const picker = document.createElement('div');
    picker.setAttribute('data-testid', 'craft-picker');
    const list = document.createElement('div');
    list.setAttribute('role', 'listbox');
    list.getBoundingClientRect = () => rect(24, 300, 400, 760);
    picker.appendChild(list);
    document.body.appendChild(picker);
    await arrive();
    await fly(120);
    // nothing moves while it is open
    expect(told.filter((t) => t.shown.phase !== 'corner')).toEqual([]);
    picker.remove();
    await fly(120);
    expect(told.filter((t) => t.shown.phase === 'leaving').length).toBe(1);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: true, phase: 'placed' });
  });

  it('the craft picker\'s open list over the block: it leaves that frame, and stands nowhere under the list', async () => {
    await arrive();
    await fly(120);
    const place = at()!;
    expect(readout.className).toBe('flight-readout by-craft place-in');
    const picker = document.createElement('div');
    picker.setAttribute('data-testid', 'craft-picker');
    const list = document.createElement('div');
    list.setAttribute('role', 'listbox');
    const listBox = rect(place[0] - 10, place[1] + 100, place[0] + 300, place[1] + 500);
    list.getBoundingClientRect = () => listBox;
    picker.appendChild(list);
    document.body.appendChild(picker);
    const from = told.length;
    await fly(1);
    expect(told.slice(from)[0]!.shown).toMatchObject({ byCraft: true, phase: 'leaving' });
    await fly(120);
    const again = at();
    if (again) expect(again[0] + 368 <= listBox.left || again[0] >= listBox.right || again[1] + 385 <= listBox.top || again[1] >= listBox.bottom).toBe(true);
    else expect(told.slice(-1)[0]!.shown.byCraft).toBe(false);
  });

  it('a corner taken because the picker\'s list covered every place is left once the list shuts', async () => {
    await arrive();
    await fly(120);
    const picker = document.createElement('div');
    picker.setAttribute('data-testid', 'craft-picker');
    const list = document.createElement('div');
    list.setAttribute('role', 'listbox');
    list.getBoundingClientRect = () => rect(0, 0, W, H);
    picker.appendChild(list);
    document.body.appendChild(picker);
    await fly(120);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: false, phase: 'placed' });
    picker.remove();
    await fly(120);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: true, phase: 'placed' });
  });

  it('the keys card opened over the block: back to the corner once, held there while it is open, back by the craft once shut', async () => {
    await arrive();
    await fly(120);
    const place = at()!;
    const card = document.createElement('div');
    card.className = 'keys-help__card';
    card.getBoundingClientRect = () => rect(place[0] + 20, place[1] + 20, place[0] + 440, place[1] + 400);
    document.body.appendChild(card);
    const from = told.length;
    await fly(120);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: false, phase: 'placed' });
    // one leave only: the corner block does not leave again to try the craft while the card stands open
    expect(told.slice(from).filter((t) => t.shown.phase === 'leaving').length).toBe(1);
    card.remove();
    await fly(90);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: true, phase: 'placed' });
    expect(at()).not.toBeNull();
  });

  it('the photo\'s view opened: the flight loop stops and the watch takes the block back to the corner', async () => {
    await arrive();
    await fly(120);
    expect(readout.className).toBe('flight-readout by-craft place-in');
    await act(async () => root.render(tree(arriving(1), { cone: true })));
    await fly(60);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: false, phase: 'placed' });
    expect(at()).toBeNull();
  });

  it('version two: the moment steering takes the craft it leaves for the corner once, and stays there while steered', async () => {
    await arrive();
    await fly(120);
    expect(readout.className).toBe('flight-readout by-craft place-in');
    const from = told.length;
    // Fly on your own: the flight no longer flies itself
    await act(async () => root.render(tree(arriving(1), { free: true })));
    await fly(180);
    const after = told.slice(from).map((t) => t.shown);
    expect(after[0]).toMatchObject({ byCraft: true, phase: 'leaving' });
    expect(after.slice(-1)[0]).toMatchObject({ byCraft: false, phase: 'placed' });
    // once: no second leave while it is steered
    expect(after.filter((s) => s.phase === 'leaving').length).toBe(1);
    expect(at()).toBeNull();
  });

  it('version two: given back, it stays in the corner until the flight settles at the hover, then comes beside the craft', async () => {
    await arrive();
    await fly(120);
    await act(async () => root.render(tree(arriving(1), { steering: true })));
    await fly(60);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: false, phase: 'placed' });
    // given back to the flight: until it stands at the floor again, the corner
    await act(async () => root.render(tree(arriving(1), { steering: false })));
    const floorNow = () => container.querySelector('[data-testid="flight-stars"]')!.getAttribute('data-autopilot') === 'floor';
    let byCraftBeforeFloor = false;
    let settled = false;
    for (let i = 0; i < 900 && !(settled && told.slice(-1)[0]!.shown.phase === 'placed' && told.slice(-1)[0]!.shown.byCraft); i++) {
      await fly(1);
      if (floorNow()) settled = true;
      if (!settled && readout.classList.contains('by-craft')) byCraftBeforeFloor = true;
    }
    expect(byCraftBeforeFloor).toBe(false);
    expect(settled).toBe(true);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: true, phase: 'placed' });
  });

  it('version two\'s guard in the frame loop: the controls risen into the block\'s foot send it out that frame', async () => {
    await arrive();
    await fly(120);
    const place = at()!;
    expect(readout.className).toBe('flight-readout by-craft place-in');
    const from = told.length;
    // the controls rise to 20 px under the block's foot (385 px tall): inside its 28 px
    pillsTop = place[1] + 385 + 20;
    await fly(1);
    expect(told.slice(from)[0]!.shown).toMatchObject({ byCraft: true, phase: 'leaving' });
    await fly(120);
    // and where it stands again, its foot keeps the 28 px (or it is in the corner)
    const again = at();
    if (again) expect(again[1] + 385).toBeLessThanOrEqual(pillsTop - 28 + 1e-6);
    else expect(told.slice(-1)[0]!.shown.byCraft).toBe(false);
  });

  it('version two: placed in the cruise, it is placed again as the flight settles at the hover (LOOK\'s eye, 03:51)', async () => {
    await arrive();
    const floorNow = () => container.querySelector('[data-testid="flight-stars"]')!.getAttribute('data-autopilot') === 'floor';
    // by the craft before the floor: the cruise
    let placedBeforeFloor = false;
    let floorAt = -1;
    let floorMs = -1;
    for (let i = 0; i < 1200 && floorAt < 0; i++) {
      await fly(1);
      if (floorNow()) {
        floorAt = told.length;
        floorMs = now;
      }
      else if (told.slice(-1)[0]?.shown.phase === 'placed' && told.slice(-1)[0]?.shown.byCraft) placedBeforeFloor = true;
    }
    expect(placedBeforeFloor).toBe(true);
    expect(floorAt).toBeGreaterThan(0);
    // at the floor: one leave and one arrive by the craft again
    await fly(90);
    const after = told.slice(floorAt - 1).map((t) => t.shown);
    expect(after.some((s) => s.phase === 'leaving' && s.byCraft)).toBe(true);
    // on the settling's own frame, not on some later change
    expect(told.find((t) => t.atMs >= floorMs && t.shown.phase === 'leaving')!.atMs).toBe(floorMs);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: true, phase: 'placed' });
  });

  it('the craft picked at the hover: its lines join the block only at the arrive by it, never the corner block it leaves (MOTION, 04:05)', async () => {
    await arrive({ craft: null });
    await fly(60);
    const from = told.length;
    // the pick: the craft chosen, its model still loading
    // its model loading slowly (thirty frames), so the craft stands chosen and not yet drawn
    let loaded: (() => void) | null = null;
    const slow = () => new Promise<THREE.Group>((resolve) => {
      loaded = () => void craftLoad().then(resolve);
    });
    await act(async () => root.render(tree(arriving(1), { craft: CRAFTS['voyager-1']!, load: slow })));
    await fly(30);
    expect(told.slice(from).some((t) => t.shown.linesFor === 'voyager-1')).toBe(false);
    // held back from the loop's first frame after the pick
    expect(told.slice(-1)[0]!.shown.linesHeld).toBe('voyager-1');
    await act(async () => loaded!());
    await act(async () => await new Promise((r) => setTimeout(r, 0)));
    await fly(120);
    const after = told.slice(from).map((t) => t.shown);
    const arriveAt = after.findIndex((s) => s.phase === 'arriving' && s.byCraft);
    expect(arriveAt).toBeGreaterThan(0);
    // before the arrive, no state lets the new craft's lines in; at the arrive, they come
    expect(after.slice(0, arriveAt).some((s) => s.linesFor === 'voyager-1')).toBe(false);
    expect(after[arriveAt]!.linesFor).toBe('voyager-1');
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: true, phase: 'placed', linesFor: 'voyager-1' });
  });

  it('the layer leaving while the block stands by the craft tells the corner', async () => {
    await arrive();
    await fly(120);
    expect(readout.className).toBe('flight-readout by-craft place-in');
    await act(async () => root.render(createElement('div')));
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: false, phase: 'corner' });
  });
});
