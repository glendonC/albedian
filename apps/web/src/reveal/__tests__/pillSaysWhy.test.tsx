// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import postcss from 'postcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession, ObservationSolution } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { ViewPills } from '../../look/index.js';
import { REVEAL_ARRIVAL_MS, RevealPhoto } from '../RevealPhoto.js';

// pill-says-why-one (UIUX-judge-walk-NOTE.md C1, RULED by the lead at 05:02 on 30 Nov): a press on the dim 3D pill
// before any star is picked shows the press hint beside the brightest named star's ring, in the hint's own place and
// type, reading "Press a star to fly to it in 3D."; it leaves on the next press anywhere; it is shown on each such
// press, not kept off by the hint's used flag. The pill stays dim until a star is picked, takes the press
// (aria-disabled in place of disabled), and its spoken name is "3D, press a star first".

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const here = path.dirname(fileURLToPath(import.meta.url));
const lookCss = fs.readFileSync(path.resolve(here, '../../styles/look.css'), 'utf8');
const HINT = '[data-testid="reveal-hint"]';
const ASKED = 'Press a star to fly to it in 3D.';
const FIRST = 'Press a star to open it.';

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.useFakeTimers();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const q = (selector: string) => container.querySelector(selector);
const calibrated = () => poseSession(sample('plate_calibrated'));
function show(session: ObservationSession, extra: Record<string, unknown> = {}) {
  act(() => {
    root.render(createElement(RevealPhoto, { session, onSelectFinding: () => {}, onHome: () => {}, viewportWidthPx: 1440, viewportHeightPx: 900, ...extra }));
  });
}
const arrive = () => act(() => vi.advanceTimersByTime(REVEAL_ARRIVAL_MS));
const pressAnywhere = () => act(() => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })));
const hintAt = () => {
  const hint = q(HINT) as HTMLElement | null;
  return hint ? [hint.className, hint.style.left, hint.style.top] : null;
};

describe('the press hint at a press of the dim 3D pill', () => {
  it("stands again in the first hint's own place and type, whatever its used flag, until the next press anywhere", () => {
    const session = calibrated();
    show(session);
    arrive();
    const firstPlace = hintAt();
    expect(q(HINT)!.textContent).toBe(FIRST);
    // Used on the device: the first hint is gone for good
    window.localStorage.setItem('albedian.hint.pressStar', 'used');
    act(() => root.unmount());
    root = createRoot(container);
    show(session, { threeDAsk: 0 });
    arrive();
    expect(q(HINT)).toBeNull();
    // A press of the dim pill: the hint stands again, in the same place and class, with its 3D words
    show(session, { threeDAsk: 1 });
    expect(q(HINT)!.textContent).toBe(ASKED);
    expect(q(HINT)!.tagName).toBe('P');
    expect(hintAt()).toEqual(firstPlace);
    // Not on a timer
    act(() => vi.advanceTimersByTime(60_000));
    expect(q(HINT)!.textContent).toBe(ASKED);
    // The next press anywhere: gone
    pressAnywhere();
    expect(q(HINT)).toBeNull();
    // Shown on each such press
    show(session, { threeDAsk: 2 });
    expect(q(HINT)!.textContent).toBe(ASKED);
    // A key pressed anywhere is a press too
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' })));
    expect(q(HINT)).toBeNull();
  });

  it('takes the first hint\'s words while it still stands, and gives them back after the next press', () => {
    const session = calibrated();
    show(session, { threeDAsk: 0 });
    arrive();
    const place = hintAt();
    show(session, { threeDAsk: 1 });
    expect(q(HINT)!.textContent).toBe(ASKED);
    expect(hintAt()).toEqual(place);
    pressAnywhere();
    expect(q(HINT)!.textContent).toBe(FIRST);
    // The first hint's own rule is untouched: not used until a star is picked
    expect(window.localStorage.getItem('albedian.hint.pressStar')).toBeNull();
  });

  it('does not stand for an ask made before this reveal mounted', () => {
    window.localStorage.setItem('albedian.hint.pressStar', 'used');
    show(calibrated(), { threeDAsk: 3 });
    arrive();
    expect(q(HINT)).toBeNull();
  });

  it('leaves when a star is picked and does not come back with the star let go', () => {
    window.localStorage.setItem('albedian.hint.pressStar', 'used');
    const session = calibrated();
    show(session, { threeDAsk: 0 });
    arrive();
    show(session, { threeDAsk: 1 });
    expect(q(HINT)!.textContent).toBe(ASKED);
    const rigel = session.observationSolution!.findings.find((f) => f.title === 'Rigel')!;
    show({ ...session, selectedFindingId: rigel.id } as ObservationSession, { threeDAsk: 1 });
    expect(q(HINT)).toBeNull();
    show(session, { threeDAsk: 1 });
    expect(q(HINT)).toBeNull();
  });
});

describe('the reveal says whether the hint has a star to stand beside', () => {
  it('is ready once arrived with a named matched star, not while arriving, not with a star picked, and not once gone', () => {
    const ready = vi.fn();
    const session = calibrated();
    show(session, { onPressHintReady: ready });
    expect(ready).toHaveBeenLastCalledWith(false);
    arrive();
    expect(ready).toHaveBeenLastCalledWith(true);
    // The used flag does not matter: the hint can still stand for an ask
    window.localStorage.setItem('albedian.hint.pressStar', 'used');
    show(session, { onPressHintReady: ready });
    expect(ready).toHaveBeenLastCalledWith(true);
    const rigel = session.observationSolution!.findings.find((f) => f.title === 'Rigel')!;
    show({ ...session, selectedFindingId: rigel.id } as ObservationSession, { onPressHintReady: ready });
    expect(ready).toHaveBeenLastCalledWith(false);
    show(session, { onPressHintReady: ready });
    expect(ready).toHaveBeenLastCalledWith(true);
    act(() => root.unmount());
    expect(ready).toHaveBeenLastCalledWith(false);
    root = createRoot(container);
  });

  it('is not ready on a no-match reveal, where no matched star carries a name', () => {
    const ready = vi.fn();
    show(poseSession({ ...sample('horizon_predicted_only') } as ObservationSolution), { onPressHintReady: ready, onShowPredictedSky: () => {} });
    arrive();
    expect(ready).not.toHaveBeenCalledWith(true);
  });
});

describe('a dim view pill', () => {
  it('is dim but takes the press, with its spoken name; a disabled view is as before', () => {
    const onSelect = vi.fn();
    act(() => {
      root.render(
        createElement(ViewPills, {
          label: 'View',
          views: [
            { id: 'photo', label: 'Your photo' },
            { id: 'sky', label: 'Real sky', disabled: true },
            { id: '3d', label: '3D', dim: true, spoken: '3D, press a star first' },
          ],
          current: 'photo',
          onSelect,
        })
      );
    });
    const [photo, sky, three] = [...container.querySelectorAll<HTMLButtonElement>('button')];
    expect(three!.textContent).toBe('3D');
    expect(three!.disabled).toBe(false);
    expect(three!.getAttribute('aria-disabled')).toBe('true');
    expect(three!.getAttribute('aria-label')).toBe('3D, press a star first');
    act(() => three!.click());
    expect(onSelect).toHaveBeenCalledWith('3d');
    expect(sky!.disabled).toBe(true);
    expect(sky!.getAttribute('aria-disabled')).toBeNull();
    expect(sky!.getAttribute('aria-label')).toBeNull();
    expect(photo!.getAttribute('aria-disabled')).toBeNull();
  });

  it('looks as a disabled pill does: the same dim and cursor, no hover wash, no press scale', () => {
    const rulesWith = (selector: string) => {
      const found: string[][] = [];
      postcss.parse(lookCss).walkRules((rule) => {
        if (rule.selectors.includes(selector)) found.push(rule.nodes.filter((n) => n.type === 'decl').map((d) => `${(d as postcss.Declaration).prop}: ${(d as postcss.Declaration).value}`));
      });
      return found;
    };
    expect(rulesWith(".look-views__item[aria-disabled='true']")).toEqual(rulesWith('.look-views__item:disabled'));
    expect(rulesWith('.look-views__item:disabled')).toEqual([['cursor: default', 'opacity: 0.44']]);
    expect(rulesWith(".look-views__item:hover:not(:disabled):not([aria-disabled='true']):not(.is-current)")).toHaveLength(1);
    expect(rulesWith(".look-views__item:active:not(:disabled):not([aria-disabled='true'])")).toHaveLength(1);
    expect(rulesWith('.look-views__item:hover:not(:disabled):not(.is-current)')).toHaveLength(0);
    expect(rulesWith('.look-views__item:active:not(:disabled)')).toHaveLength(0);
  });
});
