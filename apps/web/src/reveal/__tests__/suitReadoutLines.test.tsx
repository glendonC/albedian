// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession, ObservationSolution } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import type { SuitReadoutShown } from '../../spatial/flight/suitReadout.js';

// suit-readout-place-one, MOTION's 04:05 cure and the lead's 04:06 line: on the laptop the craft's lines (its name in the
// readout's head, its long line) join the readout only once the flight's frame loop says where the block will stand
// (linesHeld, suitReadout.ts); at the pick they never join the corner block that is about to leave, where they flashed
// at full and faded. At phone width nothing changes. The stars layer is a stand-in here that hands the test the hook.

const hook: { tell: ((shown: SuitReadoutShown) => void) | null } = { tell: null };
vi.mock('../../spatial/flight/FlightStarsLayer.js', async () => {
  const { createElement: h } = await import('react');
  return {
    FlightStarsLayer: (props: { onSuitReadout?: (shown: SuitReadoutShown) => void }) => {
      hook.tell = props.onSuitReadout ?? null;
      return h('div', { 'data-testid': 'flight-stars' });
    },
  };
});
vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  const { createElement: h, useEffect } = await import('react');
  return {
    ...original,
    RealSkyLayer: (props: { onDrawn?: (drawn: boolean) => void; onGlowDrawn?: (drawn: boolean) => void; there?: boolean }) => {
      useEffect(() => {
        props.onDrawn?.(true);
        props.onGlowDrawn?.(props.there === true);
      }, [props.onDrawn, props.onGlowDrawn, props.there]);
      return h('div', { className: 'real-sky', 'data-testid': 'real-sky' });
    },
  };
});

const { RevealPhoto } = await import('../RevealPhoto.js');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const flight = { name: 'Rigel', toStarLy: 1, fromEarthLy: 859.4 };
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  hook.tell = null;
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});
const q = (selector: string) => container.querySelector(selector);
const flying = (): ObservationSession => {
  const session = poseSession(sample('plate_calibrated') as ObservationSolution);
  const rigel = session.observationSolution!.findings.find((f) => f.title === 'Rigel')!;
  return { ...session, selectedFindingId: rigel.id, spatialView: { ...session.spatialView, transitionPhase: 'at_space' } } as ObservationSession;
};
function show(width: number, height: number, phone = false) {
  act(() => {
    root.render(createElement(RevealPhoto, { session: flying(), onSelectFinding: () => {}, onHome: () => {}, viewportWidthPx: width, viewportHeightPx: height, flight, phone }));
  });
}
const pick = (craftId: string) => {
  act(() => (q('[data-testid="craft-picker"] > button') as HTMLButtonElement).click());
  act(() => (q(`[role="option"][data-craft="${craftId}"]`) as HTMLButtonElement).click());
};
// the craft's name and long line as seen and read out: held back, they stand in the block unseen (version three)
const craftName = () => q('[data-testid="flight-readout"] .flight-readout__craft:not([data-held])')?.textContent ?? null;
const heldName = () => q('[data-testid="flight-readout"] .flight-readout__craft[data-held]');
const longLine = () => q('[data-testid="pilot-trip"]:not([data-held])');
const heldLine = () => q('[data-testid="pilot-trip"][data-held]');

describe('the craft\'s lines join the readout only where the block will stand (MOTION, 04:05)', () => {
  it('laptop: the craft\'s lines are not seen while the frame loop holds them back (kept in the block unseen), and come at the arrive', () => {
    show(1440, 900);
    expect(hook.tell).not.toBeNull();
    pick('astronaut-emu');
    // the pick's own render: the lines mount still in their words-in wait, unseen (the loop has not spoken yet)
    expect(longLine()).not.toBeNull();
    // the loop's next frame holds them back, before any leave starts: they are taken out of sight
    act(() => hook.tell!({ byCraft: false, phase: 'corner', linesFor: null, linesHeld: 'astronaut-emu' }));
    expect(craftName()).toBeNull();
    expect(longLine()).toBeNull();
    // version three (the lead's 07:14 line): still in the block, unseen and not read out, so it is placed for its whole height
    expect(heldName()?.textContent).toBe('Extravehicular Mobility Unit');
    expect(heldName()?.getAttribute('aria-hidden')).toBe('true');
    expect(heldLine()).not.toBeNull();
    expect(heldLine()?.getAttribute('aria-hidden')).toBe('true');
    // and stay out through the leave
    act(() => hook.tell!({ byCraft: false, phase: 'leaving', linesFor: null, linesHeld: 'astronaut-emu' }));
    expect(craftName()).toBeNull();
    // a hold for another craft does not hold this one's
    act(() => hook.tell!({ byCraft: true, phase: 'away', linesFor: null, linesHeld: 'voyager-1' }));
    expect(craftName()).toBe('Extravehicular Mobility Unit');
    // the arrive by the craft: let in
    act(() => hook.tell!({ byCraft: true, phase: 'arriving', linesFor: 'astronaut-emu', linesHeld: null }));
    expect(craftName()).toBe('Extravehicular Mobility Unit');
    expect(longLine()).not.toBeNull();
    expect(heldName()).toBeNull();
    expect(heldLine()).toBeNull();
  });

  it('phone: the lines show as today, from the pick', () => {
    // picked as the look's own test picks it, then held at phone width, where the flight's frame loop has no say
    show(1440, 900);
    pick('astronaut-emu');
    show(390, 844, true);
    expect(hook.tell).toBeNull();
    expect(longLine()).not.toBeNull();
  });
});
