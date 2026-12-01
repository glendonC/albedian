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
  SUIT_READOUT_FOLLOW_TAU_S,
  SUIT_READOUT_LOOP_LOST_MS,
  suitBobPx,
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

  it('held where the frame gives no follow: placed once, it stands while the craft moves', () => {
    const { state } = run(suitReadoutStart(0), 0, 2000, () => ({}));
    expect(state.shown.phase).toBe('placed');
    const placedAt = state.place;
    const moved = { ...ASK, craftBox: { left: 500, top: 360, right: 720, bottom: 620 } };
    const after = run(state, 2016, 4000, () => ({ measure: () => moved })).state;
    expect(after.shown.phase).toBe('placed');
    expect(after.place).toBe(placedAt);
  });

  it('the follow: toward the place by the box as drawn now, on the bank\'s 0.15 s, translation only, on the kept side', () => {
    expect(SUIT_READOUT_FOLLOW_TAU_S).toBe(0.15);
    const placed = run(suitReadoutStart(0), 0, 2000, () => ({})).state;
    const x0 = placed.place!.leftPx;
    const y0 = placed.place!.topPx;
    // the suit rises 30 px and moves 30 px to the right
    const moved = { left: 490, top: 290, right: 710, bottom: 550 };
    const say = (dtS: number) => ({ follow: { ask: { ...ASK, craftBox: moved, starPx: [800, 300] as [number, number] }, dtS } });
    // one 16 ms frame: 1 less e to the minus 0.016 over 0.15 of the way
    const one = run(placed, 2016, 2016, () => say(0.016)).state;
    const k = 1 - Math.exp(-0.016 / 0.15);
    expect(one.place!.leftPx - x0).toBeCloseTo(30 * k, 6);
    expect(one.place!.topPx - y0).toBeCloseTo(-30 * k, 6);
    // 0.15 s on, about 63 percent; a second on, all but a hair
    const tau = run(placed, 2016, 2016 + 16 * 9, () => say(0.016)).state;
    expect((tau.place!.leftPx - x0) / 30).toBeGreaterThan(0.6);
    expect((tau.place!.leftPx - x0) / 30).toBeLessThan(0.66);
    const later = run(placed, 2016, 3016, () => say(0.016)).state;
    expect(later.place!.leftPx).toBeCloseTo(x0 + 30, 1);
    // its hairline's block end goes with it, the side held, and it stays placed by the craft
    expect(later.place!.hairline.to[0] - later.place!.leftPx).toBeCloseTo(placed.place!.hairline.to[0] - x0, 6);
    expect(later.place!.side).toBe('left');
    expect(later.shown).toEqual({ byCraft: true, phase: 'placed' });
  });

  it('the follow from the arrive\'s first frame, so the block never trails and then catches up', () => {
    const arriving = run(suitReadoutStart(0), 0, LEAVE + 48, () => ({})).state;
    expect(arriving.shown.phase).toBe('arriving');
    const moved = { left: 490, top: 290, right: 710, bottom: 550 };
    const next = stepSuitReadout(arriving, { nowMs: LEAVE + 64, eligible: true, handoverEndsAtMs: null, key: 'k', roomKey: 'k|', measure: () => ASK, follow: { ask: { ...ASK, craftBox: moved }, dtS: 0.016 } });
    expect(next.shown.phase).toBe('arriving');
    expect(next.place!.leftPx).toBeGreaterThan(arriving.place!.leftPx);
  });

  it('the follow where the frame gives no place on the kept side: it holds where it stands, and the guard alone takes it out', () => {
    const placed = run(suitReadoutStart(0), 0, 2000, () => ({})).state;
    // the suit high over the block's place: no room on its left any more, and clear of the block, which holds
    const edge = { left: 300, top: 30, right: 380, bottom: 300 };
    const held = run(placed, 2016, 2200, () => ({ follow: { ask: { ...ASK, craftBox: edge }, dtS: 0.016 } })).state;
    expect(held.place!.leftPx).toBe(placed.place!.leftPx);
    expect(held.shown.phase).toBe('placed');
    // the suit over the block: the guard says so, and it leaves to be placed again, or the corner
    const over = { left: 60, top: 320, right: 300, bottom: 580 };
    const { seen, state } = run(placed, 2016, 3200, () => ({ holds: false, follow: { ask: { ...ASK, craftBox: over }, dtS: 0.016 }, measure: () => ({ ...ASK, craftBox: over, keepOut: [{ left: 0, top: 0, right: 1440, bottom: 900 }] }) }));
    expect(seen[0]!.shown).toEqual({ byCraft: true, phase: 'leaving' });
    expect(state.shown).toEqual({ byCraft: false, phase: 'placed' });
    expect(state.roomless).toBe(true);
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
    // readout-leave-words-ease-one: gone, the words stand still at nothing (place-gone) so the arrive's words in starts afresh
    expect(suitReadoutClasses({ byCraft: true, phase: 'away' })).toBe(' by-craft place-out place-gone');
    expect(suitReadoutClasses({ byCraft: false, phase: 'away' })).toBe(' place-out place-gone');
    expect(suitReadoutClasses({ byCraft: true, phase: 'arriving' })).toBe(' by-craft place-in');
    // place-in stays while it stands, by the craft or back in the corner
    expect(suitReadoutClasses({ byCraft: true, phase: 'placed' })).toBe(' by-craft place-in');
    expect(suitReadoutClasses({ byCraft: false, phase: 'placed' })).toBe(' place-in');
  });
});

describe('the follow, version two (the lead\'s 05:35 line)', () => {
  it('the corner block leaves only for a place found: a frame whose measure finds none changes nothing, however often it comes', () => {
    const start = suitReadoutStart(0);
    const { seen } = run(start, 0, 3000, () => ({ placeable: false }));
    // every frame the same state: no leave, no arrive, no class switched
    for (const s of seen) expect(s).toBe(start);
    // the frame a place is found, it leaves
    const next = stepSuitReadout(start, { nowMs: 3016, eligible: true, handoverEndsAtMs: null, key: 'k', roomKey: 'k|', placeable: true, measure: () => ASK });
    expect(next.shown).toEqual({ byCraft: false, phase: 'leaving' });
    // and a frame loop that does not say (the held form's callers) leaves as before
    expect(stepSuitReadout(start, { nowMs: 3016, eligible: true, handoverEndsAtMs: null, key: 'k', roomKey: 'k|', measure: () => ASK }).shown.phase).toBe('leaving');
  });

  it('a slow frame is not a stopped loop: the watch takes over only after 0.6 s with no frame of the loop\'s own', () => {
    // slowed four times the loop's frames come about 0.2 s apart, and at most a stall of a few frames is not a stop
    expect(SUIT_READOUT_LOOP_LOST_MS).toBe(600);
  });

  it('at the hover, once caught up, it holds through the suit\'s bob; it follows again only when the place moves by more than the bob', () => {
    const placed = run(suitReadoutStart(0), 0, 2000, () => ({})).state;
    expect(placed.shown).toEqual({ byCraft: true, phase: 'placed' });
    const x0 = placed.place!.leftPx;
    const y0 = placed.place!.topPx;
    const lifted = (dy: number) => ({ ...ASK, craftBox: { ...ASK.craftBox, top: ASK.craftBox.top - dy, bottom: ASK.craftBox.bottom - dy } });
    // the bob's whole reach on a 900 px window: 2 x 0.01925 x 900, and two pixels more
    expect(suitBobPx(900)).toBeCloseTo(2 * 0.035 * 1.1 * 0.5 * 900 + 2, 6);
    const bob = suitBobPx(900);
    // the suit going up and down within the bob at the hover: the block stands still
    const still = run(placed, 2016, 4216, (t) => ({ follow: { ask: lifted((bob - 1) * Math.sin(t / 350)), dtS: 0.016, atHover: true } }));
    for (const s of still.seen) expect([s.place!.leftPx, s.place!.topPx]).toEqual([x0, y0]);
    // the same moves out of the hover (the cruise, the approach) are followed every frame
    const cruising = run(placed, 2016, 2016, () => ({ follow: { ask: lifted(5), dtS: 0.016, atHover: false } })).state;
    expect(y0 - cruising.place!.topPx).toBeCloseTo(5 * (1 - Math.exp(-0.016 / 0.15)), 6);
    // caught up in the cruise, it still follows into the hover until it has caught the place there up
    const cruised = run(placed, 2016, 4016, () => ({ follow: { ask: lifted(5), dtS: 0.016, atHover: false } })).state;
    expect(cruised.place!.topPx).toBeCloseTo(y0 - 5, 1);
    expect(cruised.following).toBe(true);
    const entered = run(cruised, 4032, 4032, () => ({ follow: { ask: lifted(15), dtS: 0.016, atHover: true } })).state;
    expect(cruised.place!.topPx - entered.place!.topPx).toBeGreaterThan(0.5);
    // the place moved by more than the bob: it follows, and goes on following once inside the bob, until caught up
    const far = bob + 10;
    const one = run(placed, 2016, 2016, () => ({ follow: { ask: lifted(far), dtS: 0.016, atHover: true } })).state;
    expect(y0 - one.place!.topPx).toBeCloseTo(far * (1 - Math.exp(-0.016 / 0.15)), 6);
    expect(one.following).toBe(true);
    const caught = run(one, 2032, 4032, () => ({ follow: { ask: lifted(far), dtS: 0.016, atHover: true } }));
    const inside = caught.seen.findIndex((s) => y0 - far - s.place!.topPx > -bob);
    expect(inside).toBeGreaterThanOrEqual(0);
    expect(caught.seen[inside]!.following).toBe(true);
    expect(caught.state.place!.topPx).toBeCloseTo(y0 - far, 0);
    expect(caught.state.following).toBe(false);
    // caught up, it holds again through the bob about the new place
    const settled = caught.state.place!;
    const again = run(caught.state, 4048, 6048, (t) => ({ follow: { ask: lifted(far + (bob - 1) * Math.sin(t / 350)), dtS: 0.016, atHover: true } }));
    for (const s of again.seen) expect(s.place).toBe(settled);
  });

  it('the arrive starts held: at the hover it does not take up the bob from its first frame', () => {
    const arriving = run(suitReadoutStart(0), 0, LEAVE + 48, () => ({})).state;
    expect(arriving.shown.phase).toBe('arriving');
    expect(arriving.following).toBe(false);
    const lifted = { ...ASK, craftBox: { ...ASK.craftBox, top: ASK.craftBox.top - 20, bottom: ASK.craftBox.bottom - 20 } };
    const next = stepSuitReadout(arriving, { nowMs: LEAVE + 64, eligible: true, handoverEndsAtMs: null, key: 'k', roomKey: 'k|', measure: () => ASK, follow: { ask: lifted, dtS: 0.016, atHover: true } });
    expect(next.place).toBe(arriving.place);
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

  // readout-leave-words-ease-one (the lead's 08:45 line, MOTION-film-eleven-for-VIDEO-NOTE.md): version two's transition
  // never ran in Chrome, so every leave dropped the words in one frame; the words go out on words out again, from where
  // each stands, over the words in it runs (asked of Chrome: .lanetools/job_compose.mjs in MOTION's worktree)
  const motionCss = () => readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../styles/motion.css'), 'utf8');
  /** The declarations of the rule whose selector list starts with `first`, comments out, spaces made single. */
  const declsOf = (css: string, first: string) => {
    const at = css.indexOf(`\n${first}`);
    expect(at, first).toBeGreaterThan(-1);
    return css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at)).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim();
  };
  const WORDS_IN = 'look-mo-words-in var(--look-mo-dur-words-in) var(--look-mo-ease-std) calc(var(--look-mo-delay-words-in) + var(--look-mo-stagger)) both';

  it('the leave takes the words out on words out over the words in each runs, so each goes from where it stands', () => {
    const decls = declsOf(motionCss(), '.flight-readout.place-out > :not(.flight-readout__head),');
    expect(decls).toBe(`animation: ${WORDS_IN}, look-mo-words-out var(--look-mo-dur-words-out) var(--look-mo-ease-std) both;`);
    expect(decls).not.toMatch(/transition|opacity:/);
  });

  it('the words in under the leave is the very one the words run standing, so it goes on and is never started again', () => {
    const css = motionCss();
    expect(declsOf(css, '.flight-readout > * {')).toBe(`animation: ${WORDS_IN};`);
    expect(declsOf(css, '.flight-readout__head > :not([data-evidence-class]) {')).toBe(`animation: ${WORDS_IN};`);
    expect(declsOf(css, '.flight-readout.place-in:not(.is-swapping) > :not(.flight-readout__head),')).toBe(`animation: ${WORDS_IN};`);
  });

  it('gone, the words stand still at nothing with no animation, after the leave\'s rules, so the arrive starts its words in afresh', () => {
    const css = motionCss();
    expect(declsOf(css, '.flight-readout.place-out.place-gone > :not(.flight-readout__head),')).toBe('animation: none; opacity: 0;');
    expect(css.indexOf('\n.flight-readout.place-out.place-gone')).toBeGreaterThan(css.indexOf('\n.flight-readout.place-out.is-swapping'));
    expect(css.indexOf('\n.flight-readout.place-out.is-swapping')).toBeGreaterThan(css.indexOf('\n.flight-readout.place-out > :not(.flight-readout__head),'));
  });

  it('a leave met mid swap lets the swap\'s own words out go on for the parts it takes out', () => {
    const css = motionCss();
    const swap = declsOf(css, '.flight-readout.is-swapping > :is(');
    expect(declsOf(css, '.flight-readout.place-out.is-swapping > :is(')).toBe(swap);
    // the same parts as the swap's own rule
    const partsOf = (first: string) => css.slice(css.indexOf(`\n${first}`), css.indexOf('{', css.indexOf(`\n${first}`))).replace(/^[^(]*:is/, '').trim();
    expect(partsOf('.flight-readout.place-out.is-swapping > :is(')).toBe(partsOf('.flight-readout.is-swapping > :is('));
  });

  it('the arrive\'s words rule stands aside while WEB-UX\'s words swap runs, so the swap takes the words out', () => {
    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../styles/motion.css'), 'utf8');
    expect(css).toContain('.flight-readout.place-in:not(.is-swapping) > :not(.flight-readout__head),');
    expect(css).not.toMatch(/\.flight-readout\.place-in > :not\(\.flight-readout__head\)/);
  });

  it('version three: the craft\'s lines held back stand in the laptop block unseen; in the corner its trip is out of the flow, by the craft in it', () => {
    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../styles/reveal.css'), 'utf8');
    const ruleOf = (selector: string) => {
      const at = css.indexOf(`\n${selector} {`);
      expect(at).toBeGreaterThan(-1);
      return css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
    };
    expect(ruleOf('.flight-readout:not(.is-phone) [data-held]')).toMatch(/^\s*visibility:\s*hidden;\s*$/);
    // out of the flow only where the block is not by the craft: the corner keeps its height and its fade; by the craft the
    // block's own height counts the lines, so it is placed for them
    const corner = ruleOf('.flight-readout:not(.is-phone):not(.by-craft) > .pilot-trip[data-held]');
    expect(corner).toMatch(/position:\s*absolute;/);
    expect(corner).toMatch(/left:\s*0;/);
    expect(corner).toMatch(/right:\s*0;/);
    expect(corner).toMatch(/top:\s*100%;/);
  });
});
