// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ObservationSession, ObservationSolution } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { RevealPhoto } from '../RevealPhoto.js';

// back-craft-leaves-one (MOTION's measure of the first-time path on main 52ed7a77b, 1 Dec): Back to Moment with a craft
// picked kept the suit whole and large through the travel back, then dropped it in one frame as the photo came (a step
// of 14.3 after two held frames, where the travel's last frames changed 5 to 7). The craft now frames out from the
// press on the record's own outgoing-craft token (MOTION-READY-web.md section eight: look-mo-frame-out, 300 ms, inside
// the 440 ms travel; the tokens make it the 270 ms dissolve under Reduce Motion), keyed by the flight pills' host, which
// the reveal marks is-leaving at both sizes from the press of Back to Moment.

const css = readFileSync(resolvePath(dirname(fileURLToPath(import.meta.url)), '../../styles/motion.css'), 'utf8');
const rule = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
};
const SELECTOR = '.reveal-photo:has(.flight-pills-host.is-leaving) .flight-craft';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
const flight = { name: 'Rigel', toStarLy: 1, fromEarthLy: 859.43 };
const session = () => {
  const s = poseSession(sample('plate_calibrated') as ObservationSolution);
  const rigel = s.observationSolution!.findings.find((f) => f.title === 'Rigel')!;
  return { ...s, selectedFindingId: rigel.id } as ObservationSession;
};
function show(width: number, props: Partial<Parameters<typeof RevealPhoto>[0]> = {}) {
  act(() => {
    root.render(createElement(RevealPhoto, { session: session(), onSelectFinding: () => {}, onHome: () => {}, viewportWidthPx: width, viewportHeightPx: width < 768 ? 844 : 900, ...props }));
  });
}

describe('Back to Moment takes the craft out over its travel, never in one frame at its end (back-craft-leaves-one)', () => {
  it('frames the craft out on the record\'s own outgoing-craft token from the press', () => {
    expect(rule(SELECTOR)).toContain('animation: look-mo-frame-out var(--look-mo-dur-frame-out) var(--look-mo-ease-frame-out) both;');
    // The same token the craft switch's outgoing craft uses, so the two leaves are one movement
    expect(rule('.flight-craft__out')).toContain('animation: look-mo-frame-out var(--look-mo-dur-frame-out) var(--look-mo-ease-frame-out) both;');
  });

  it('keys it on what the reveal marks from the press: the flight pills\' host is-leaving, inside the reveal, at both sizes', () => {
    for (const width of [1440, 390]) {
      show(width, { flight });
      const host = container.querySelector('.reveal-photo .flight-pills-host');
      expect(host, `${width}`).not.toBeNull();
      expect(host!.classList.contains('is-leaving'), `${width} before the press`).toBe(false);
      expect(container.querySelector('.reveal-photo:has(.flight-pills-host.is-leaving)'), `${width} before the press`).toBeNull();
      show(width, { flight, returning: true });
      expect(container.querySelector('.reveal-photo .flight-pills-host')!.classList.contains('is-leaving'), `${width} after the press`).toBe(true);
    }
  });

  it('leaves the craft alone while there and at rest: no rule on the craft but the leave', () => {
    const craftRules = [...css.matchAll(/^([^\n{}]*\.flight-craft)\s*\{/gm)].map((m) => m[1]!.trim());
    expect(craftRules).toEqual([SELECTOR]);
  });
});
