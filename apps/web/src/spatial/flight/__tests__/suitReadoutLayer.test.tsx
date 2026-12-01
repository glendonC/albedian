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
import { heldLinesPx } from '../suitReadoutDom.js';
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
/** The time between the loop's frames: 60 a second, or slowed. */
let stepMs = 1000 / 60;
let readout: HTMLElement;
/** The classes told, which React writes on the readout only after its render and commit: here two frames on, as under load. */
let pendingClass: string | null = null;
let pendingFrames = 0;
/** With the classes, whether the craft's lines are held back (RevealPhoto keeps them in the block unseen, version three). */
let pendingHeld = false;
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
  // the craft's trip (PilotTrip): 61 px under a 14 px margin, so 75 of the block's 385
  const trip = document.createElement('div');
  trip.className = 'pilot-trip';
  trip.setAttribute('data-testid', 'pilot-trip');
  trip.style.marginTop = '14px';
  Object.defineProperty(trip, 'offsetHeight', { configurable: true, get: () => 61 });
  el.append(head, trip);
  // React's own size for the block: 320 in today's corner, UIUX's 368 under by-craft
  Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => (el.classList.contains('by-craft') ? 368 : 320) });
  // 36 px taller once the first-use drag hint joins (its line and margin); 75 px shorter while the craft's lines are held
  // back in the corner, where reveal.css takes the trip out of the flow (version three)
  const tripOut = () => trip.hasAttribute('data-held') && trip.style.position === 'absolute';
  Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => 310 + (tripOut() ? 0 : 75) + (el.querySelector('[data-testid="drag-hint"]') ? 36 : 0) });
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
  stepMs = 1000 / 60;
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
  pendingHeld = shown.linesHeld != null;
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
    now += stepMs;
    const due = [...frames.values()];
    frames.clear();
    await act(async () => {
      for (const cb of due) cb(now);
      if (pendingClass !== null && --pendingFrames <= 0) {
        readout.className = pendingClass;
        // and the held lines as reveal.css stands them: unseen, out of the flow in the corner, in it by the craft
        const trip = readout.querySelector<HTMLElement>('.pilot-trip')!;
        trip.toggleAttribute('data-held', pendingHeld);
        trip.style.position = pendingHeld && !readout.classList.contains('by-craft') ? 'absolute' : '';
        pendingClass = null;
      }
    });
    each?.();
  }
}

type Props = { reduced?: boolean; phone?: boolean; cone?: boolean; craft?: unknown; told?: boolean; steering?: boolean; free?: boolean; autopilot?: boolean; load?: () => Promise<THREE.Group> };
const tree = (s: ObservationSession, p: Props = {}) =>
  createElement(FlightStarsLayer, {
    session: s, viewportWidthPx: W, viewportHeightPx: H, phone: p.phone ?? false, cone: p.cone ?? false, openTiles, steering: p.steering ?? false, freeFlight: p.free ?? false, autopilot: p.autopilot ?? true, onPressSky: () => {},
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
  it('at MOTION\'s timings: leaves as the hand-over starts, arrives beside the craft as it settles, then follows it', async () => {
    const chaseAt = await arrive();
    expect(chaseAt).toBeGreaterThan(0);
    // each frame: the craft's box and the block's place as written
    const seen: { box: number[] | null; at: [number, number] | null }[] = [];
    const record = () => seen.push({ box: box(), at: at() });
    await fly(Math.round(((HANDOVER_EASE_S * 1000 + suitReadoutTiming(false).arriveMs) / 1000) * 60) + 6, record);
    const leave = told.find((t) => t.shown.phase === 'leaving')!;
    expect(leave.atMs - chaseAt).toBeLessThanOrEqual(1000 / 60 + 1e-6);
    const arrival = told.find((t) => t.shown.phase === 'arriving')!;
    expect(arrival.shown.byCraft).toBe(true);
    expect(arrival.atMs - chaseAt).toBeGreaterThanOrEqual(HANDOVER_EASE_S * 1000 - 1e-6);
    expect(arrival.atMs - chaseAt).toBeLessThan(HANDOVER_EASE_S * 1000 + 3 * (1000 / 60));
    expect(phases().slice(-1)[0]).toBe('placed');
    expect(readout.className).toBe('flight-readout by-craft place-in');
    // on the arrive's frame: 40 px off the box as drawn then, on the side away from the star
    const first = seen.find((s) => s.at !== null)!;
    const b = first.box!;
    const starX = Number(arrival.starPx!.split(',')[0]);
    const awayLeft = starX >= (b[0]! + b[2]!) / 2;
    const gapOf = (s: { box: number[] | null; at: [number, number] | null }) => (awayLeft ? s.box![0]! - (s.at![0] + 368) : s.at![0] - s.box![2]!);
    expect(gapOf(first)).toBeCloseTo(SUIT_READOUT_GAP_PX, 0);
    // then a second at the hover, following the box as the suit rises and settles: never more than a few px behind
    // the place by the box as drawn, and no frame a hop by AUDIT-D's measure (3 px beyond the larger move either side)
    const from = seen.length;
    const toldFrom = told.length;
    await fly(60, record);
    const following = seen.slice(from);
    for (const s of following) expect(Math.abs(gapOf(s) - SUIT_READOUT_GAP_PX)).toBeLessThan(4);
    const moves = following.slice(1).map((s, i) => Math.hypot(s.at![0] - following[i]!.at![0], s.at![1] - following[i]!.at![1]));
    for (let i = 1; i < moves.length - 1; i++) expect(moves[i]!).toBeLessThanOrEqual(Math.max(moves[i - 1]!, moves[i + 1]!) + 3);
    // and it follows, standing: the suit's rise moves the block with no leave in between (held, it stood still)
    expect(told.slice(toldFrom).some((t) => t.shown.phase === 'leaving')).toBe(false);
    expect(Math.hypot(following.at(-1)!.at![0] - following[0]!.at![0], following.at(-1)!.at![1] - following[0]!.at![1])).toBeGreaterThan(0.5);
    expect(phases().slice(-1)[0]).toBe('placed');
    // the hairline drawn, its block end 14 px past the head line's text with the block, its backpack end on the box now
    const line = hairline()!.querySelector('line')!;
    expect(hairline()!.getAttribute('data-place')).toBe('in');
    const now = following.at(-1)!;
    expect(Number(line.getAttribute('x2'))).toBeCloseTo(awayLeft ? now.at![0] + 262 + 14 : now.at![0] - 14, 0);
    expect(Number(line.getAttribute('y2'))).toBeCloseTo(now.at![1] + 12, 0);
    const pack = backpackOf({ left: now.box![0]!, top: now.box![1]!, right: now.box![2]!, bottom: now.box![3]! }, awayLeft ? 'left' : 'right');
    expect(Number(line.getAttribute('x1'))).toBeCloseTo(pack[0], 0);
    expect(Number(line.getAttribute('y1'))).toBeCloseTo(pack[1], 0);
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

  it('the follow: placed in the cruise, it follows into the hover with no leave at the settling, every rule kept', async () => {
    await arrive();
    const floorNow = () => container.querySelector('[data-testid="flight-stars"]')!.getAttribute('data-autopilot') === 'floor';
    let placedBeforeFloor = false;
    let floorMs = -1;
    for (let i = 0; i < 1200 && floorMs < 0; i++) {
      await fly(1);
      if (floorNow()) floorMs = now;
      else if (told.slice(-1)[0]?.shown.phase === 'placed' && told.slice(-1)[0]?.shown.byCraft) placedBeforeFloor = true;
    }
    expect(placedBeforeFloor).toBe(true);
    expect(floorMs).toBeGreaterThan(0);
    await fly(90);
    // no leave on the settling's frame: the follow has kept it to the craft already
    expect(told.some((t) => t.atMs === floorMs && t.shown.phase === 'leaving')).toBe(false);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: true, phase: 'placed' });
  });
  it('the follow: a corner taken for want of room is tried again at the next settling at the hover, not before', async () => {
    await arrive();
    await fly(120);
    expect(readout.className).toBe('flight-readout by-craft place-in');
    // the controls risen so high no place keeps 28 px over them: the corner
    pillsTop = 200;
    await fly(90);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: false, phase: 'placed' });
    // the room back, but nothing it watches for has changed: it stays
    pillsTop = H - 80;
    await fly(60);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: false, phase: 'placed' });
    // steered, given back, and settled at the hover again: tried again, and by the craft
    await act(async () => root.render(tree(arriving(1), { steering: true })));
    await fly(60);
    await act(async () => root.render(tree(arriving(1), { steering: false })));
    const floorNow = () => container.querySelector('[data-testid="flight-stars"]')!.getAttribute('data-autopilot') === 'floor';
    let settled = false;
    for (let i = 0; i < 900 && !(settled && told.slice(-1)[0]?.shown.phase === 'placed' && told.slice(-1)[0]?.shown.byCraft); i++) {
      await fly(1);
      if (floorNow()) settled = true;
    }
    expect(settled).toBe(true);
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

  it('the follow: the first-use drag hint joining at the floor does not send the block out, placed for its tallest form', async () => {
    // the controls high, so the block's foot is held by their 28 px line
    pillsTop = 600;
    await arrive();
    const floorNow = () => container.querySelector('[data-testid="flight-stars"]')!.getAttribute('data-autopilot') === 'floor';
    let placedBeforeFloor = false;
    for (let i = 0; i < 1200 && !floorNow(); i++) {
      await fly(1);
      if (told.slice(-1)[0]?.shown.phase === 'placed' && told.slice(-1)[0]?.shown.byCraft) placedBeforeFloor = true;
    }
    expect(placedBeforeFloor).toBe(true);
    // placed with room for the hint's line below it
    const before = at()!;
    expect(before[1] + 385 + 36).toBeLessThanOrEqual(600 - 28 + 1e-6);
    // the hint joins at the floor, a few frames after the flight's own floor, as it does live (after the readout hears)
    const fromFloor = told.length;
    await fly(10);
    const hint = document.createElement('p');
    hint.setAttribute('data-testid', 'drag-hint');
    readout.appendChild(hint);
    await fly(60);
    expect(told.slice(fromFloor).some((t) => t.shown.phase === 'leaving')).toBe(false);
    const after = at()!;
    expect(after[1] + 385 + 36).toBeLessThanOrEqual(600 - 28 + 1e-6);
  });

  it('the follow: a drag hint already shown is not reserved for twice', async () => {
    pillsTop = 600;
    const hint = document.createElement('p');
    hint.setAttribute('data-testid', 'drag-hint');
    readout.appendChild(hint);
    await arrive();
    await fly(120);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: true, phase: 'placed' });
    // held by the controls' line (less the 8 px placing margin): 421 px tall with the hint, no more room taken
    expect(at()![1]).toBeCloseTo(600 - 28 - 8 - 421, 0);
  });

  it('the layer leaving while the block stands by the craft tells the corner', async () => {
    await arrive();
    await fly(120);
    expect(readout.className).toBe('flight-readout by-craft place-in');
    await act(async () => root.render(createElement('div')));
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: false, phase: 'corner' });
  });
});

describe('the follow, version two (the lead\'s 05:35 line)', () => {
  const floorNow = () => container.querySelector('[data-testid="flight-stars"]')!.getAttribute('data-autopilot') === 'floor';
  /** Each leave from the corner and where its arrive went: by the craft, or back to the corner. */
  const cornerLeaves = () =>
    told.flatMap((t, i) => {
      if (t.shown.phase !== 'leaving' || t.shown.byCraft) return [];
      const arrive = told.slice(i + 1).find((n) => n.shown.phase === 'arriving');
      return [{ atMs: t.atMs, toCraft: arrive ? arrive.shown.byCraft : null }];
    });

  it('slowed four times (0.2 s frames) through the hand-over and the approach: the corner is left once, for the place by the craft, and never comes back', async () => {
    stepMs = 200;
    await arrive();
    for (let i = 0; i < 150 && !floorNow(); i++) await fly(1);
    expect(floorNow()).toBe(true);
    await fly(20);
    const leaves = cornerLeaves();
    expect(leaves).toEqual([{ atMs: leaves[0]!.atMs, toCraft: true }]);
    expect(told.filter((t) => t.shown.phase === 'arriving' && !t.shown.byCraft)).toEqual([]);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: true, phase: 'placed' });
  });

  it('slowed four times with no place by the craft anywhere: the block never leaves the corner, however many frames come', async () => {
    stepMs = 200;
    // the controls risen so high no place keeps 28 px over them
    pillsTop = 200;
    await arrive();
    await fly(80);
    expect(told.filter((t) => t.shown.phase !== 'corner')).toEqual([]);
    expect(readout.className).toBe('flight-readout');
    // the room back: it goes, once, and stands by the craft
    pillsTop = H - 80;
    await fly(30);
    expect(cornerLeaves().map((l) => l.toCraft)).toEqual([true]);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: true, phase: 'placed' });
  });

  /** At the hover, caught up, over one beat of the suit's bob and more: its rise, its box, the block's place, the hairline's backpack end. */
  async function hoverBeat(): Promise<{ seen: { rise: number; box: number[]; at: [number, number]; y1: number }[]; toldFrom: number }> {
    await arrive();
    for (let i = 0; i < 1200 && !floorNow(); i++) await fly(1);
    expect(floorNow()).toBe(true);
    // caught up with the suit's settled place, a second on
    await fly(Math.round(1000 / stepMs));
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: true, phase: 'placed' });
    const seen: { rise: number; box: number[]; at: [number, number]; y1: number }[] = [];
    const toldFrom = told.length;
    await fly(Math.round(2400 / stepMs), () =>
      seen.push({
        rise: Number(container.querySelector('[data-testid="flight-stars"]')!.getAttribute('data-rise')),
        box: box()!,
        at: at()!,
        y1: Number(hairline()!.querySelector('line')!.getAttribute('y1')),
      })
    );
    return { seen, toldFrom };
  }

  it('slowed four times at the hover: it catches the suit\'s settled place up and stands still through the bob, not riding it', async () => {
    stepMs = 200;
    const { seen, toldFrom } = await hoverBeat();
    const tops = seen.map((s) => s.box[1]!);
    expect(Math.max(...tops) - Math.min(...tops)).toBeGreaterThan(20);
    // the suit's rise does not move it at all; across, the last hair of the catch-up (within the 0.5 px it counts as caught)
    for (const s of seen) expect(s.at[1]).toBe(seen[0]!.at[1]);
    for (const s of seen) expect(Math.abs(s.at[0] - seen.at(-1)!.at[0])).toBeLessThanOrEqual(0.5);
    for (const s of seen.slice(1)) expect(s.at).toEqual(seen[1]!.at);
    expect(told.slice(toldFrom)).toEqual([]);
  });

  it('at the hover the block stands at the place by the suit\'s settled box (its bob taken out), wherever in the bob it caught up', async () => {
    // the controls at the window's foot, so the block's top goes by the box (6 percent down it), not by their line
    pillsTop = H;
    const { seen, toldFrom } = await hoverBeat();
    const tops = seen.map((s) => s.box[1]!);
    expect(Math.max(...tops) - Math.min(...tops)).toBeGreaterThan(20);
    expect(told.slice(toldFrom)).toEqual([]);
    for (const s of seen) {
      // the suit's settled box: its top with the rise taken out, the same each frame within 3 px against the bob's 20 and
      // more (the box itself grows a hair as it rises)
      const settledTop = s.box[1]! + s.rise * H;
      expect(Math.abs(settledTop - (seen[0]!.box[1]! + seen[0]!.rise * H))).toBeLessThan(3);
      // held there, within those 3 px
      expect(Math.abs(s.at[1] - (settledTop + (s.box[3]! - s.box[1]!) * 0.06))).toBeLessThan(3);
    }
  });

  it('given back and arriving at the hover: placed by the suit\'s settled box, wherever in the bob the arrive comes', async () => {
    pillsTop = H;
    await arrive();
    await fly(120);
    await act(async () => root.render(tree(arriving(1), { steering: true })));
    await fly(60);
    await act(async () => root.render(tree(arriving(1), { steering: false })));
    let arrivedAt = -1;
    const toldFrom = told.length;
    for (let i = 0; i < 900 && arrivedAt < 0; i++) {
      await fly(1);
      if (told.slice(toldFrom).some((t) => t.shown.phase === 'arriving' && t.shown.byCraft)) arrivedAt = now;
    }
    expect(arrivedAt).toBeGreaterThan(0);
    const rise = Number(container.querySelector('[data-testid="flight-stars"]')!.getAttribute('data-rise'));
    const b = box()!;
    // the arrive's frame: the place by the box with its rise taken out (a share of the window's height), within 3 px
    expect(rise * H).toBeGreaterThan(3);
    expect(Math.abs(at()![1] - (b[1]! + rise * H + (b[3]! - b[1]!) * 0.06))).toBeLessThan(3);
  });

  it('the flight ended (no longer flying on its own): the watch takes the block to the corner at the next frame, not after 0.6 s', async () => {
    await arrive();
    await fly(120);
    expect(readout.className).toBe('flight-readout by-craft place-in');
    const toldFrom = told.length;
    await act(async () => root.render(tree(arriving(1), { autopilot: false })));
    await fly(2);
    expect(told.slice(toldFrom)[0]?.shown).toMatchObject({ byCraft: true, phase: 'leaving' });
  });

  it('at the hover it holds where it stands through the suit\'s bob, the hairline alone going with the backpack', async () => {
    await arrive();
    for (let i = 0; i < 1200 && !floorNow(); i++) await fly(1);
    expect(floorNow()).toBe(true);
    // caught up with the suit's settled place
    await fly(60);
    expect(told.slice(-1)[0]!.shown).toMatchObject({ byCraft: true, phase: 'placed' });
    const seen: { rise: number; box: number[]; at: [number, number]; y1: number }[] = [];
    const toldFrom = told.length;
    await fly(Math.round(2.2 * 60) + 10, () =>
      seen.push({
        rise: Number(container.querySelector('[data-testid="flight-stars"]')!.getAttribute('data-rise')),
        box: box()!,
        at: at()!,
        y1: Number(hairline()!.querySelector('line')!.getAttribute('y1')),
      })
    );
    // the suit rises and settles over one beat of its bob, more than 20 px
    const tops = seen.map((s) => s.box[1]!);
    expect(Math.max(...tops) - Math.min(...tops)).toBeGreaterThan(20);
    expect(Math.max(...seen.map((s) => s.rise))).toBeGreaterThan(0);
    // the block stands still all the while, with no leave
    for (const s of seen) expect(s.at).toEqual(seen[0]!.at);
    expect(told.slice(toldFrom)).toEqual([]);
    // the hairline's backpack end on the box as drawn each frame
    const ys = seen.map((s) => s.y1);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(20 * 0.4);
  });
});

describe('the follow, version three (the lead\'s 07:14 line, AUDIT-D\'s slowed count)', () => {
  it('the craft\'s lines held back out of the corner block\'s flow are counted, their margin with them; in the flow, or shown, not twice', () => {
    const trip = readout.querySelector<HTMLElement>('.pilot-trip')!;
    expect(heldLinesPx(readout)).toBe(0);
    trip.setAttribute('data-held', '');
    expect(heldLinesPx(readout)).toBe(0);
    trip.style.position = 'absolute';
    expect(heldLinesPx(readout)).toBe(61 + 14);
    trip.removeAttribute('data-held');
    expect(heldLinesPx(readout)).toBe(0);
  });

  it('slowed four times: the lines held until the arrive are counted, so it is placed once, for its whole height, and their joining moves nothing', async () => {
    // the craft picked at the hover, slowed four times: its lines held back until the block arrives by it
    await arrive({ craft: null });
    stepMs = 200;
    await fly(10);
    await act(async () => root.render(tree(arriving(1), { craft: CRAFTS['voyager-1']! })));
    const tops: number[] = [];
    let joined = -1;
    await fly(40, () => {
      const p = at();
      if (p && readout.classList.contains('by-craft')) tops.push(p[1]);
      if (joined < 0 && tops.length > 0 && !readout.querySelector('.pilot-trip')!.hasAttribute('data-held')) joined = tops.length;
    });
    // held back through the leave and the away, joined once it stood by the craft
    expect(told.some((t) => t.shown.linesHeld != null)).toBe(true);
    expect(joined).toBeGreaterThan(0);
    expect(tops.length).toBeGreaterThan(joined + 5);
    // one arrive by the craft and no leave from it: placed once
    expect(told.filter((t) => t.shown.phase === 'arriving' && t.shown.byCraft)).toHaveLength(1);
    expect(told.filter((t) => t.shown.phase === 'leaving' && t.shown.byCraft)).toEqual([]);
    // held by the controls' line for the whole block (385, and the drag hint's 36 to come), from its first frame there
    for (const top of tops) expect(top).toBeCloseTo(H - 80 - 28 - 8 - 421, 0);
  });

  it('with room for the block without its held lines but not with them: it never leaves the corner, and the lines join it there', async () => {
    // the controls so high that 310 + 36 px fits above their line and 385 + 36 does not
    pillsTop = 450;
    await arrive({ craft: null });
    stepMs = 200;
    await fly(10);
    const from = told.length;
    await act(async () => root.render(tree(arriving(1), { craft: CRAFTS['voyager-1']! })));
    await fly(40);
    expect(told.slice(from).filter((t) => t.shown.phase !== 'corner')).toEqual([]);
    expect(readout.classList.contains('by-craft')).toBe(false);
    // the corner it keeps is one it stays in: the craft's lines join it rather than wait unseen
    expect(told.slice(-1)[0]!.shown.linesHeld ?? null).toBeNull();
    expect(readout.querySelector('.pilot-trip')!.hasAttribute('data-held')).toBe(false);
  });
});
