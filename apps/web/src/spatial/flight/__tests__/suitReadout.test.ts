import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOTION_TOKENS } from '@albedian/design-system';
import { describe, expect, it } from 'vitest';

import { HANDOVER_EASE_S } from '../FlightCraftLayer.js';
import {
  SUIT_READOUT_CORNER,
  stepSuitReadout,
  stepSuitStay,
  suitCraftLines,
  suitReadoutClasses,
  suitReadoutStart,
  suitReadoutTiming,
  type SuitLinesSay,
  type SuitStay,
  type SuitReadoutFrame,
  type SuitReadoutState,
} from '../suitReadout.js';
import type { SuitReadoutAsk } from '../suitReadoutPlace.js';

// suit-readout-place-one, the held form: the block leaves where it stands and arrives in its new place on MOTION's two
// cases (a hand-over: the arrive as it settles; any other change: the arrive once the leave is done), and stays there,
// not following; back to the corner by the same leave and arrive on each fall-back.
const ASK: SuitReadoutAsk = {
  craftBox: { left: 460, top: 320, right: 680, bottom: 580 },
  starPx: [800, 300],
  side: null,
  widthPx: 368,
  heightPx: 385,
  headStartPx: 0,
  headEndPx: 262,
  headMiddlePx: 12,
  tagBox: { left: 0, top: 2, right: 92, bottom: 22 },
  glare: null,
  windowWidthPx: 1440,
  windowHeightPx: 900,
  controlsTopPx: 820,
  above: [],
  keepOut: [],
};

/** Runs frames every 16 ms from `fromMs` to `toMs`, with the say of each from `frameAt`. */
function run(state: SuitReadoutState, fromMs: number, toMs: number, frameAt: (t: number) => Partial<SuitReadoutFrame>): { state: SuitReadoutState; seen: SuitReadoutState[] } {
  const seen: SuitReadoutState[] = [];
  let s = state;
  for (let t = fromMs; t <= toMs; t += 16) {
    s = stepSuitReadout(s, { nowMs: t, eligible: true, handoverEndsAtMs: null, key: 'k', roomKey: 'k|', measure: () => ASK, ...frameAt(t) });
    seen.push(s);
  }
  return { state: s, seen };
}

const HANDOVER_MS = HANDOVER_EASE_S * 1000;
const { leaveMs: LEAVE, arriveMs: ARRIVE } = suitReadoutTiming(false);
const firstOf = (seen: SuitReadoutState[], phase: string) => seen.find((s) => s.shown.phase === phase)!;

describe('the suit readout, held form (suit-readout-place-one)', () => {
  it('MOTION\'s times from the MOTION record\'s tokens, and Reduce Motion\'s dissolve', () => {
    expect(LEAVE).toBe(MOTION_TOKENS.wordsOutMs + MOTION_TOKENS.frameOutMs);
    expect(ARRIVE).toBe(MOTION_TOKENS.wordsInDelayMs + MOTION_TOKENS.staggerMs + MOTION_TOKENS.wordsInMs);
    expect(suitReadoutTiming(true)).toEqual({ leaveMs: 2 * MOTION_TOKENS.dissolveMs, arriveMs: MOTION_TOKENS.dissolveMs });
  });

  it('case 1, a hand-over: leaves as it starts, out of sight until it settles, arrives beside the craft from 1.2 s', () => {
    const start = suitReadoutStart(0);
    expect(start.shown).toEqual(SUIT_READOUT_CORNER);
    const { seen, state } = run(start, 1000, 1000 + HANDOVER_MS + 1000, (t) => ({ handoverEndsAtMs: t < 1000 + HANDOVER_MS ? 1000 + HANDOVER_MS : null }));
    // the leave starts on the hand-over's first frame, in the corner
    expect(seen[0]!.shown).toEqual({ byCraft: false, phase: 'leaving' });
    expect(seen[0]!.sinceMs).toBe(1000);
    // out of sight once the words and the frame are out
    expect(firstOf(seen, 'away').sinceMs - 1000).toBeGreaterThanOrEqual(LEAVE);
    expect(firstOf(seen, 'away').sinceMs - 1000).toBeLessThan(LEAVE + 16);
    // arrives from the hand-over's end, by the craft, on the side away from the star
    const arriving = firstOf(seen, 'arriving');
    expect(arriving.sinceMs).toBeGreaterThanOrEqual(1000 + HANDOVER_MS);
    expect(arriving.sinceMs).toBeLessThan(1000 + HANDOVER_MS + 3 * 16);
    expect(arriving.shown.byCraft).toBe(true);
    expect(arriving.place!.side).toBe('left');
    expect(arriving.place!.leftPx).toBe(460 - 40 - 368);
    // then stands, readable by about 1.65 s after the hand-over starts
    expect(firstOf(seen, 'placed').sinceMs - arriving.sinceMs).toBeGreaterThanOrEqual(ARRIVE);
    expect(firstOf(seen, 'placed').sinceMs - 1000).toBeLessThan(1700);
    expect(state.shown).toEqual({ byCraft: true, phase: 'placed' });
  });

  it('case 2, any other change (a craft first drawn with no hand-over): arrives as soon as the leave is done', () => {
    const { seen } = run(suitReadoutStart(0), 1000, 2500, () => ({}));
    const arriving = firstOf(seen, 'arriving');
    expect(arriving.shown.byCraft).toBe(true);
    // the leave, one frame to take the class, one to measure under it
    expect(arriving.sinceMs - 1000).toBeGreaterThanOrEqual(LEAVE);
    expect(arriving.sinceMs - 1000).toBeLessThan(LEAVE + 3 * 16);
  });

  it('held: placed once, it does not follow the craft while it stays eligible', () => {
    const { state } = run(suitReadoutStart(0), 0, 2000, () => ({}));
    expect(state.shown.phase).toBe('placed');
    const placedAt = state.place;
    const moved = { ...ASK, craftBox: { left: 500, top: 360, right: 720, bottom: 620 } };
    const after = run(state, 2016, 4000, () => ({ measure: () => moved })).state;
    expect(after.shown.phase).toBe('placed');
    expect(after.place).toBe(placedAt);
  });

  it('measured under by-craft: the class goes on first, and the place waits while the page has not taken it', () => {
    let s = run(suitReadoutStart(0), 0, LEAVE + 16, () => ({})).state;
    expect(s.shown.phase).toBe('away');
    s = stepSuitReadout(s, { nowMs: 500, eligible: true, handoverEndsAtMs: null, key: 'k', roomKey: 'k|', measure: () => 'unready' });
    expect(s.shown).toEqual({ phase: 'away', byCraft: true });
    s = stepSuitReadout(s, { nowMs: 516, eligible: true, handoverEndsAtMs: null, key: 'k', roomKey: 'k|', measure: () => 'unready' });
    expect(s.shown.phase).toBe('away');
    s = stepSuitReadout(s, { nowMs: 532, eligible: true, handoverEndsAtMs: null, key: 'k', roomKey: 'k|', measure: () => ASK });
    expect(s.shown.phase).toBe('arriving');
  });

  it('each fall-back: the same leave where it stands, then the corner, and back by the craft once it is free again', () => {
    const placed = run(suitReadoutStart(0), 0, 2000, () => ({})).state;
    const { seen, state } = run(placed, 2016, 3200, () => ({ eligible: false }));
    expect(seen[0]!.shown).toEqual({ byCraft: true, phase: 'leaving' });
    // it leaves where it stands, still by the craft, so no frame jumps to the corner; the class goes only out of sight
    expect(seen.filter((s) => s.shown.phase === 'leaving').every((s) => s.shown.byCraft)).toBe(true);
    const back = firstOf(seen, 'arriving');
    expect(back.shown.byCraft).toBe(false);
    expect(back.sinceMs - 2016).toBeGreaterThanOrEqual(LEAVE);
    expect(state.shown).toEqual({ byCraft: false, phase: 'placed' });
    expect(state.place).toBeNull();
    const again = run(state, 3216, 5000, () => ({})).state;
    expect(again.shown).toEqual({ byCraft: true, phase: 'placed' });
  });

  it('a fall-back in the leave goes on to the corner without a second leave', () => {
    let s = run(suitReadoutStart(0), 0, 100, () => ({})).state;
    expect(s.shown.phase).toBe('leaving');
    const { seen, state } = run(s, 116, 1200, () => ({ eligible: false }));
    s = state;
    expect(s.shown).toEqual({ byCraft: false, phase: 'placed' });
    // the leave begun at 0 plays on; no second leave begins
    expect(seen.filter((x) => x.shown.phase === 'leaving' && x.sinceMs !== 0).length).toBe(0);
  });

  it('no room on either side: the corner, whole, and it stays there until the room changes', () => {
    const tight = { ...ASK, windowHeightPx: 300, controlsTopPx: 260 };
    const { seen, state } = run(suitReadoutStart(0), 0, 3000, () => ({ measure: () => tight }));
    expect(state.shown).toEqual({ byCraft: false, phase: 'placed' });
    expect(state.roomless).toBe(true);
    // one leave and one arrival in the corner, not a loop
    expect(seen.filter((s, i) => s.shown.phase === 'leaving' && seen[i - 1]?.shown.phase !== 'leaving').length).toBe(1);
    // a new room (the keys card shut) lets it try again
    const retried = run(state, 3016, 5000, () => ({ roomKey: 'k|keys' })).state;
    expect(retried.shown.byCraft).toBe(true);
  });

  it('version two\'s guard: the frame a rule breaks where it stands, it leaves, and is placed again where every rule holds', () => {
    const placed = run(suitReadoutStart(0), 0, 2000, () => ({})).state;
    expect(placed.place!.side).toBe('left');
    // the suit has grown at the hover: the old place breaks a rule; by the box as drawn now there is a place still
    const grown = { ...ASK, craftBox: { left: 440, top: 300, right: 700, bottom: 600 } };
    const { seen, state } = run(placed, 2016, 4000, (t) => ({ holds: t > 2016 ? true : false, measure: () => grown }));
    expect(seen[0]!.shown).toEqual({ byCraft: true, phase: 'leaving' });
    expect(state.shown).toEqual({ byCraft: true, phase: 'placed' });
    expect(state.place!.leftPx).toBe(440 - 40 - 368);
    expect(state.place!.side).toBe('left');
  });

  it('version two\'s guard where no place holds (the keys card over both sides): one leave to the corner, held there until the room changes', () => {
    const placed = run(suitReadoutStart(0), 0, 2000, () => ({})).state;
    const covered = { ...ASK, keepOut: [{ left: 0, top: 0, right: 1440, bottom: 900 }] };
    const { seen, state } = run(placed, 2016, 4000, () => ({ holds: false, roomKey: 'k|keys', measure: () => covered }));
    expect(seen[0]!.shown).toEqual({ byCraft: true, phase: 'leaving' });
    expect(state.shown).toEqual({ byCraft: false, phase: 'placed' });
    expect(seen.filter((s, i) => s.shown.phase === 'leaving' && seen[i - 1]?.shown.phase !== 'leaving').length).toBe(1);
    // the card shut: back by the craft
    const back = run(state, 4016, 6000, () => ({})).state;
    expect(back.shown).toEqual({ byCraft: true, phase: 'placed' });
  });

  it('the guard holds through the arrive too: a rule broken mid-arrive sends it out at once', () => {
    let s = run(suitReadoutStart(0), 0, LEAVE + 48, () => ({})).state;
    expect(s.shown.phase).toBe('arriving');
    s = stepSuitReadout(s, { nowMs: LEAVE + 64, eligible: true, handoverEndsAtMs: null, key: 'k', roomKey: 'k|', holds: false, measure: () => ASK });
    expect(s.shown).toEqual({ byCraft: true, phase: 'leaving' });
  });

  it('a new craft or window places it again through the leave and arrive; the side chosen at the first is kept', () => {
    const placed = run(suitReadoutStart(0), 0, 2000, () => ({})).state;
    expect(placed.side).toBe('left');
    // the star now on the suit's other side: a fresh choice would take its right, the kept side holds its left
    const swapped = { ...ASK, starPx: [300, 300] as [number, number] };
    const { seen, state } = run(placed, 2016, 4000, () => ({ key: 'k2', roomKey: 'k2|', measure: () => swapped }));
    expect(seen[0]!.shown.phase).toBe('leaving');
    expect(state.shown).toEqual({ byCraft: true, phase: 'placed' });
    expect(state.place!.side).toBe('left');
  });

  it('under Reduce Motion asked mid-flight, the leave and arrive on the dissolve\'s times', () => {
    const placed = run(suitReadoutStart(0), 0, 2000, () => ({})).state;
    const { seen } = run(placed, 2016, 4000, () => ({ eligible: false, reduced: true }));
    const r = suitReadoutTiming(true);
    expect(firstOf(seen, 'away').sinceMs - 2016).toBeGreaterThanOrEqual(r.leaveMs);
    expect(firstOf(seen, 'away').sinceMs - 2016).toBeLessThan(r.leaveMs + 16);
  });

  it('the classes each phase gives the block (MOTION\'s place-out and place-in)', () => {
    expect(suitReadoutClasses(SUIT_READOUT_CORNER)).toBe('');
    expect(suitReadoutClasses({ byCraft: false, phase: 'leaving' })).toBe(' place-out');
    expect(suitReadoutClasses({ byCraft: true, phase: 'leaving' })).toBe(' by-craft place-out');
    expect(suitReadoutClasses({ byCraft: true, phase: 'away' })).toBe(' by-craft place-out');
    expect(suitReadoutClasses({ byCraft: true, phase: 'arriving' })).toBe(' by-craft place-in');
    // place-in stays while it stands, by the craft or back in the corner
    expect(suitReadoutClasses({ byCraft: true, phase: 'placed' })).toBe(' by-craft place-in');
    expect(suitReadoutClasses({ byCraft: false, phase: 'placed' })).toBe(' place-in');
  });
});

describe('the craft\'s lines join the block only where it will stand (MOTION\'s 04:05 cure)', () => {
  const corner = { byCraft: false, phase: 'corner' as const, linesFor: null };
  const say = (over: Partial<SuitLinesSay> = {}): SuitLinesSay => ({ craftId: 'suit', eligible: false, pending: false, refused: false, ...over });

  it('a craft just picked and not yet drawn: the corner block it is about to leave does not take its lines', () => {
    const held = suitCraftLines(corner, corner, say({ pending: true }));
    expect(held.linesFor).toBeNull();
    // held back from the loop's first frame after the pick, so the readout takes them out before they are seen
    expect(held.linesHeld).toBe('suit');
    // drawn now, about to leave: still not
    expect(suitCraftLines(corner, corner, say({ eligible: true })).linesFor).toBeNull();
    // through the leave and out of sight: not
    const leaving = { byCraft: false, phase: 'leaving' as const, linesFor: null };
    expect(suitCraftLines(corner, leaving, say({ eligible: true })).linesFor).toBeNull();
  });

  it('they join at the arrive, by the craft or in the corner', () => {
    const away = { byCraft: true, phase: 'away' as const, linesFor: null };
    const arrived = suitCraftLines(away, { byCraft: true, phase: 'arriving' }, say({ eligible: true }));
    expect(arrived.linesFor).toBe('suit');
    expect(arrived.linesHeld).toBeNull();
    expect(suitCraftLines(away, { byCraft: false, phase: 'arriving' }, say()).linesFor).toBe('suit');
  });

  it('they join a corner block known to stay: no craft to go to, a fall-back, or the room refused', () => {
    expect(suitCraftLines(corner, corner, say()).linesFor).toBe('suit');
    expect(suitCraftLines(corner, corner, say({ eligible: true, refused: true })).linesFor).toBe('suit');
    expect(suitCraftLines(corner, corner, say({ craftId: null })).linesFor).toBeNull();
  });

  it('a block already standing keeps the craft it was let in for; a new craft picked is held back until its arrive', () => {
    const placed = { byCraft: true, phase: 'placed' as const, linesFor: 'suit' };
    const s = suitCraftLines(placed, placed, say({ craftId: 'webb', eligible: true }));
    expect(s.linesFor).toBe('suit');
    expect(s.linesHeld).toBe('webb');
    expect(suitCraftLines(s, s, say({ craftId: 'webb', eligible: true }))).toBe(s);
  });
});

describe('version three: one place-again a stay at the hover, and no word shown at full in a leave (LOOK, 04:26)', () => {
  const start: SuitStay = { steered: false, settles: 0, wasFloor: false, settledThisStay: false };
  const fly = (s: SuitStay, frames: { selfFlown: boolean; atFloor: boolean }[]) => frames.reduce(stepSuitStay, s);

  it('the floor\'s test flickering as the orbit goes round counts one settling, not one for each return to the floor', () => {
    const flicker = [false, false, true, true, false, true, false, false, true, true, true].map((atFloor) => ({ selfFlown: true, atFloor }));
    const s = fly(start, flicker);
    expect(s.settles).toBe(1);
    expect(s.settledThisStay).toBe(true);
  });

  it('steering ends the stay: given back and at the floor again, it counts once more', () => {
    let s = fly(start, [{ selfFlown: true, atFloor: true }]);
    expect(s.settles).toBe(1);
    s = fly(s, [{ selfFlown: false, atFloor: true }, { selfFlown: false, atFloor: false }]);
    expect(s.steered).toBe(true);
    expect(s.settledThisStay).toBe(false);
    // given back: steered until it stands at the floor, then a settling of its own
    s = fly(s, [{ selfFlown: true, atFloor: false }]);
    expect(s.steered).toBe(true);
    expect(s.settles).toBe(1);
    s = fly(s, [{ selfFlown: true, atFloor: true }, { selfFlown: true, atFloor: false }, { selfFlown: true, atFloor: true }]);
    expect(s.steered).toBe(false);
    expect(s.settles).toBe(2);
  });

  it('the leave takes the words out by a transition from where they stand, never an animation that starts from full', () => {
    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../styles/motion.css'), 'utf8');
    const at = css.indexOf('.flight-readout.place-out > :not(.flight-readout__head),');
    expect(at).toBeGreaterThan(-1);
    const rule = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
    const decls = rule.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(decls).toMatch(/animation:\s*none;/);
    expect(decls).toMatch(/opacity:\s*0;/);
    expect(decls).toMatch(/transition:\s*opacity var\(--look-mo-dur-words-out\)/);
    expect(decls).not.toMatch(/look-mo-words-out/);
  });

  it('the arrive\'s words rule stands aside while WEB-UX\'s words swap runs, so the swap takes the words out', () => {
    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../styles/motion.css'), 'utf8');
    expect(css).toContain('.flight-readout.place-in:not(.is-swapping) > :not(.flight-readout__head),');
    expect(css).not.toMatch(/\.flight-readout\.place-in > :not\(\.flight-readout__head\)/);
  });
});
