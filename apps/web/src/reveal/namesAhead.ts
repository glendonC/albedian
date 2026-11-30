import { useEffect } from 'react';
import type { CelestialFinding, ObservationSession } from '@albedian/contracts';
import { buildActionContext, parseUtteranceToAction } from '@albedian/observation';

/**
 * goflight-names-ready-one (LEAD ANSWER to WEB-UX, 30 Nov 01:25, and the yes on the FILES note at 01:55, on LOOK's
 * goflight-press-cause): four fifths of Go there's first click was the voice parser's first read of the photo's names,
 * which it then keeps for that findings list (packages/observation/src/voiceParser.ts, spokenNamesOf). The reveal has
 * the parser make that read once its whole arrival is in, in idle time, never inside a press, so the first press finds
 * it kept. This moves the work off the press to a quieter moment; it does not make the work less.
 */

/** A request with no target. Any request reaches the parser's read of the names before any of its rules. */
export const READ_AHEAD_WORDS = 'take me to';

/** The findings lists whose names have been read ahead. */
const readAhead = new WeakSet<readonly CelestialFinding[]>();

/**
 * Has the parser read the names of this session's findings list, once for the list, and drops its answer: the parse
 * sends no action and touches no session, so its one effect is the parser's own kept read. True when it read.
 */
export function readNamesAhead(session: ObservationSession): boolean {
  const findings = session.observationSolution?.findings;
  if (!findings || readAhead.has(findings)) return false;
  readAhead.add(findings);
  parseUtteranceToAction(READ_AHEAD_WORDS, buildActionContext(session), session);
  return true;
}

/**
 * Once `ready`, the names of the session's findings list are read after the next frame has painted, in the browser's
 * idle time; where a browser has no idle callback (Safari), on the next turn of its loop. So the frame that `ready`
 * brings (the reveal's arrived state, its press hint) is on screen before the read holds the page. Asked again only for
 * a new findings list; dropped when the reveal leaves or the list changes before the read has run.
 */
export function useNamesReadAhead(session: ObservationSession, ready: boolean): void {
  const findings = session.observationSolution?.findings;
  useEffect(() => {
    if (!ready || !findings || readAhead.has(findings)) return;
    // The kept read depends on the findings list alone, so the session of the render that asked serves
    const read = () => void readNamesAhead(session);
    let drop = () => {};
    // Asked from the frame's own callback, the idle time or the next turn comes after that frame's paint
    const frame = window.requestAnimationFrame(() => {
      if (typeof window.requestIdleCallback === 'function') {
        const handle = window.requestIdleCallback(read);
        drop = () => window.cancelIdleCallback(handle);
      } else {
        const timer = window.setTimeout(read, 0);
        drop = () => window.clearTimeout(timer);
      }
    });
    return () => {
      window.cancelAnimationFrame(frame);
      drop();
    };
  }, [ready, findings]);
}
