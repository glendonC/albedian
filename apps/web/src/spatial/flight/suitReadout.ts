import { resolveMotionTokens } from '@albedian/design-system';

import { suitReadoutPlaceOf, type SuitReadoutAsk, type SuitReadoutPlace, type SuitSide } from './suitReadoutPlace.js';

/**
 * suit-readout-place-one, the held form (the owner's yes to the suit screen's direction A, 1 Dec 03:04; the lead's
 * rulings of 03:04 and 03:13; MOTION's timing note and its correction): on the laptop the flight's readout leaves its
 * corner and arrives beside the craft drawn in the chase, where suitReadoutPlaceOf puts it. It is placed once there and
 * held: it does not follow the craft (the follow comes on top as its own commit).
 *
 * No new camera move. MOTION's two cases, all from the MOTION record's own tokens (resolveMotionTokens), t0 being the
 * frame the block's place changes:
 * 1. a hand-over (the flight's steering frame takes the craft from its arrival framing, or gives it back): the leave
 *    from t0 (the words out in wordsOutMs, then the frame in frameOutMs), the arrive as the hand-over settles
 *    (HANDOVER_EASE_S), readable wordsInDelayMs, a stagger and wordsInMs after;
 * 2. any other change (a craft first drawn, another craft, the window, a fall-back and back): the leave from t0, the
 *    arrive as soon as it is done.
 *
 * Back to today's corner (the lead's ruling), through the same leave and arrive: when no craft is drawn in the chase or
 * its box is not yet measured, the photo's view is open, Back to Moment is leaving, the details list is open, the keys
 * card covers the block, or the whole block has no room by the craft (the craft's long line is never dropped). At phone
 * width and under Reduce Motion it never leaves the corner (the owner's terms); nothing here runs there.
 */

/** Where the block is in its move: in its first corner, going, gone, coming into a place, or standing in one. */
export type SuitReadoutPhase = 'corner' | 'leaving' | 'away' | 'arriving' | 'placed';

/** What the readout's classes say (RevealPhoto renders them; React owns the className). */
export interface SuitReadoutShown {
  /** Under `by-craft` the block stands at the place written on it (WEB-UX's custom properties), not in the corner. */
  byCraft: boolean;
  phase: SuitReadoutPhase;
  /**
   * MOTION's 04:05 note, the lead's 04:06 line: the craft whose lines (its name in the head, its long line) the block may
   * show. They join it only where it will stand: at the arrive (by the craft or in the corner), or in the corner once it
   * is known to stay there; never the corner block it is about to leave, where they flashed at full and faded.
   */
  linesFor?: string | null;
  /**
   * The craft whose lines the frame loop holds back now: the craft chosen, not yet let in. The readout shows a craft's lines
   * unless they are held: just picked, its lines mount still in their words-in wait, unseen, and the loop's next frame
   * holds them back well before they show, and before any leave starts (MOTION: a leave starts the words from full).
   */
  linesHeld?: string | null;
}

/** Today's corner, at rest, never moved. */
export const SUIT_READOUT_CORNER: SuitReadoutShown = { byCraft: false, phase: 'corner' };

/** MOTION's leave and arrive, from the resolved tokens (the 270 ms dissolve where Reduce Motion is asked mid-flight). */
export function suitReadoutTiming(reduced: boolean): { leaveMs: number; arriveMs: number } {
  const m = resolveMotionTokens(reduced);
  return { leaveMs: m.wordsOutMs + m.frameOutMs, arriveMs: Math.max(m.frameInMs, m.wordsInDelayMs + m.staggerMs + m.wordsInMs) };
}

/**
 * The block's classes for a shown state, each after a space, for the readout's className (MOTION's): `place-out` from the
 * leave's first frame until the arrive (its animations end out of sight and hold there), `place-in` from the arrive until
 * the next leave (taking it off would start the shade's own entrance again).
 */
export function suitReadoutClasses(shown: SuitReadoutShown): string {
  const by = shown.byCraft ? ' by-craft' : '';
  if (shown.phase === 'leaving' || shown.phase === 'away') return `${by} place-out`;
  if (shown.phase === 'arriving' || shown.phase === 'placed') return `${by} place-in`;
  return by;
}

/** The controller's memory between frames. */
export interface SuitReadoutState {
  shown: SuitReadoutShown;
  /** When the current phase began (performance.now, ms). */
  sinceMs: number;
  /** Where it is going or stands: beside the craft or in the corner. */
  target: 'craft' | 'corner';
  /** Its place beside the craft, when it stands there. */
  place: SuitReadoutPlace | null;
  /** The side chosen at the first place, kept for the flight (the lead's ruling). */
  side: SuitSide | null;
  /** What the place was found for (the craft and the window); a new one places it again. */
  key: string;
  /**
   * Set where the block went to the corner for want of room (no place on either side, or the keys card over it): it
   * stays there, though still free to stand by the craft, until the room changes (`roomKey`), so it never goes and comes
   * back in a loop.
   */
  roomless: boolean;
  roomKey: string;
}

export function suitReadoutStart(nowMs: number): SuitReadoutState {
  return { shown: SUIT_READOUT_CORNER, sinceMs: nowMs, target: 'corner', place: null, side: null, key: '', roomless: false, roomKey: '' };
}

/** One frame's say. */
export interface SuitReadoutFrame {
  nowMs: number;
  /** Whether the block may stand by the craft now (a craft drawn in the chase, measured, and none of the fall-backs). */
  eligible: boolean;
  /** When the craft's hand-over to the chase settles, while it is going on (null once settled, or none). */
  handoverEndsAtMs: number | null;
  /** The craft and the window the place is for; when it changes the block is placed again. */
  key: string;
  /** The key with what the block keeps out of (the keys card open or not); a corner taken for want of room waits on it. */
  roomKey: string;
  /**
   * Version two's guard (the lead's 03:53 ruling): false the frame the block standing by the craft breaks a rule with
   * what stands on the window now (suitPlaceHolds: its foot within 28 px of the controls, over the craft or a keep-out,
   * its tag in the star's glare). It leaves that frame, and is placed again where every rule holds, or the corner.
   */
  holds?: boolean;
  /** Reduce Motion, for the leave's and the arrive's times. */
  reduced?: boolean;
  /**
   * The ask for the place as laid out now, measured under `by-craft` (the block's size there is its own); 'unready'
   * while the class has not yet reached the page.
   */
  measure: () => SuitReadoutAsk | 'unready' | null;
}

function into(state: SuitReadoutState, shown: SuitReadoutShown, nowMs: number, over: Partial<SuitReadoutState> = {}): SuitReadoutState {
  return { ...state, ...over, shown, sinceMs: nowMs };
}

/**
 * One frame of the held form: the state after this frame. The place stands in `state.place` while the block is by the
 * craft (arriving or placed); the caller writes it on the block and draws the hairline from it.
 */
export function stepSuitReadout(state: SuitReadoutState, frame: SuitReadoutFrame): SuitReadoutState {
  const { nowMs, eligible } = frame;
  const { leaveMs, arriveMs } = suitReadoutTiming(frame.reduced === true);
  const since = nowMs - state.sinceMs;
  const want: 'craft' | 'corner' = eligible ? 'craft' : 'corner';
  const shown = state.shown;
  switch (shown.phase) {
    case 'corner':
    case 'placed': {
      if (shown.byCraft) {
        // a rule broken where it stands: leave, and be placed again by the box as drawn now, or the corner
        if (frame.holds === false) return into(state, { ...shown, phase: 'leaving' }, nowMs, { target: 'craft', key: frame.key });
        return !eligible || frame.key !== state.key ? into(state, { ...shown, phase: 'leaving' }, nowMs, { target: want, key: frame.key }) : state;
      }
      // in the corner: a craft drawn in the chase sends the block to it, unless the corner was taken for want of room
      // that has not changed since
      const refused = state.roomless && frame.roomKey === state.roomKey;
      return eligible && !refused ? into(state, { ...shown, phase: 'leaving' }, nowMs, { target: 'craft', key: frame.key, roomless: false }) : state;
    }
    case 'leaving':
      // the leave plays out whole wherever it goes next, so no frame jumps
      if (since < leaveMs) return state.roomless || want === state.target ? state : { ...state, target: want };
      return into(state, { ...shown, phase: 'away' }, nowMs, state.roomless ? { target: 'corner' } : { target: want, key: frame.key });
    case 'away': {
      // out of sight: the class may switch here, never earlier (MOTION)
      if (want === 'corner' || state.target === 'corner') return into(state, { byCraft: false, phase: 'arriving' }, nowMs, { target: 'corner', place: null });
      // by the craft once any hand-over has settled (case 1), else now (case 2); the class first, so the block is
      // measured at its own size there
      if (frame.handoverEndsAtMs !== null && nowMs < frame.handoverEndsAtMs) return state;
      if (!shown.byCraft) return { ...state, shown: { ...shown, byCraft: true }, key: frame.key };
      const ask = frame.measure();
      if (ask === 'unready') return state;
      const place = ask ? suitReadoutPlaceOf({ ...ask, side: state.side }) : null;
      if (!place) return into(state, { byCraft: false, phase: 'arriving' }, nowMs, { target: 'corner', place: null, roomless: true, roomKey: frame.roomKey });
      return into(state, { byCraft: true, phase: 'arriving' }, nowMs, { target: 'craft', place, side: place.side, key: frame.key, roomless: false });
    }
    case 'arriving':
      // the guard and each fall-back hold through the arrive too: the frame one breaks, it leaves
      if (shown.byCraft && (frame.holds === false || !eligible || frame.key !== state.key)) return into(state, { ...shown, phase: 'leaving' }, nowMs, { target: frame.holds === false && eligible ? 'craft' : want, key: frame.key });
      if (since < arriveMs) return state;
      return into(state, { ...shown, phase: 'placed' }, nowMs);
  }
  return state;
}

/** What decides where the craft's lines may join the block this frame (suitCraftLines). */
export interface SuitLinesSay {
  /** The craft chosen now, or null. */
  craftId: string | null;
  /** Whether the block may stand by the craft now. */
  eligible: boolean;
  /** A craft chosen and not yet drawn in the chase, with nothing else holding the block in the corner: it will leave. */
  pending: boolean;
  /** The corner taken for want of room, and that room unchanged: it stays. */
  refused: boolean;
}

/**
 * The shown state with its `linesFor` (MOTION's 04:05 cure): the craft chosen now at an arrive, or in the corner at rest
 * once the block is known to stay there (no craft to go to, no room, a fall-back); else as it was.
 */
export function suitCraftLines(was: SuitReadoutShown, next: SuitReadoutShown, say: SuitLinesSay): SuitReadoutShown {
  const arrived = next.phase === 'arriving' && was.phase !== 'arriving';
  const staying = !next.byCraft && (next.phase === 'corner' || next.phase === 'placed') && ((!say.eligible && !say.pending) || say.refused);
  const linesFor = arrived || staying ? say.craftId : (was.linesFor ?? null);
  const linesHeld = say.craftId !== null && say.craftId !== linesFor ? say.craftId : null;
  return next.linesFor === linesFor && next.linesHeld === linesHeld ? next : { ...next, linesFor, linesHeld };
}

/** The flight's stay at the hover, for the held form's place-again (version two, three). */
export interface SuitStay {
  /** Steering has taken the craft since the flight last settled at the hover. */
  steered: boolean;
  /** How many times the flight has settled at the hover (a new count places the block again). */
  settles: number;
  wasFloor: boolean;
  /** This stay at the hover has had its one place-again. */
  settledThisStay: boolean;
}

/**
 * One frame of the stay (version three, LOOK's eye on version two): a settling at the hover counts once a stay, however
 * the floor's own test (made every frame, the distance within HOVER_WITHIN_FLOORS of the floor) flickers as the orbit
 * goes round; a stay ends only when steering takes the craft. Steering marks the flight steered until it is given back
 * and stands at the floor again.
 */
export function stepSuitStay(s: SuitStay, now: { selfFlown: boolean; atFloor: boolean }): SuitStay {
  if (!now.selfFlown) return { steered: true, settles: s.settles, wasFloor: now.atFloor, settledThisStay: false };
  const counts = now.atFloor && !s.wasFloor && !s.settledThisStay;
  return { steered: now.atFloor ? false : s.steered, settles: counts ? s.settles + 1 : s.settles, wasFloor: now.atFloor, settledThisStay: s.settledThisStay || counts };
}
