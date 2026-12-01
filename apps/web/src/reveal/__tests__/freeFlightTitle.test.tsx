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
import { RevealPhoto } from '../RevealPhoto.js';

// free-flight-no-star-name-one (FIELD's BREAK F1, FIELD-fly265-NOTE.md; UIUX's ruling of 04:07, the foot of
// UIUX-pilot-READY.md; the lead's 04:05 line): in free flight the readout kept the star's name as its title over the
// camera's own distance from Earth, so a person read "Sirius / 22.1 ly from Earth" where Sirius's card says 8.60 ly.
// The rule in the code, a number under a target's name is that target's or none, and UIUX's item 6 (free flight has no
// target) both forbid it. Now in free flight there is no title: the star's name and the two numbers leave, and the
// approved no-distance line stands in their place, word for word, at full ink, with no hairline; the section is named
// Your view. On the laptop (the corner and by the craft) and on the phone. No new words.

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

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const here = path.dirname(fileURLToPath(import.meta.url));
const revealCss = fs.readFileSync(path.resolve(here, '../../styles/reveal.css'), 'utf8');
const READOUT = '[data-testid="flight-readout"]';

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  // (readout-words-ease-one holds the laptop's old words for words out at Fly on your own; each show below waits it out)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const q = (selector: string) => container.querySelector(selector) as HTMLElement | null;
/** Rigel picked and flown to, as revealPhoto.test.tsx's flights: the readout's numbers are the flight's own. */
const rigel = (predicted = false) => {
  const s = poseSession(sample('plate_calibrated') as ObservationSolution);
  const findings = s.observationSolution!.findings.map((f) => (predicted && f.title === 'Rigel' ? { ...f, evidenceClass: 'predicted' as const } : f));
  const id = findings.find((f) => f.title === 'Rigel')!.id;
  return { ...s, observationSolution: { ...s.observationSolution!, findings }, selectedFindingId: id } as ObservationSession;
};
function show(props: Partial<Parameters<typeof RevealPhoto>[0]> = {}, session = rigel()) {
  act(() => {
    root.render(createElement(RevealPhoto, { session, onSelectFinding: () => {}, onHome: () => {}, viewportWidthPx: 1440, viewportHeightPx: 900, flight: { name: 'Rigel', toStarLy: 1, fromEarthLy: 859.43 }, ...props }));
  });
  act(() => void vi.advanceTimersByTime(300));
}
const view = () => q(`${READOUT} .flight-readout__view`);

for (const phone of [false, true])
  describe(`free flight names no star${phone ? ', at phone width' : ''}`, () => {
    const at = phone ? { phone: true, viewportWidthPx: 390, viewportHeightPx: 844 } : {};

    it("puts no star's name over the camera's own distance: no title, no figures, the view's line in their place", () => {
      show({ ...at, freeFlight: true });
      const readout = q(READOUT)!;
      expect(readout.querySelector('h1')).toBeNull();
      expect(readout.querySelector('.flight-readout__stats')).toBeNull();
      expect(readout.textContent).not.toContain('Rigel');
      // The camera's own distance: the flight's on the phone; on the laptop the star layer's, which tells its camera
      // once steering starts (at Earth here, so a small unit)
      expect(view()!.textContent).toMatch(/^Your view is [0-9.,]+ (ly|au|km) from Earth\.$/);
      if (phone) expect(view()!.textContent).toBe('Your view is 859 ly from Earth.');
      expect(view()!.classList.contains('is-free')).toBe(true);
      expect(readout.getAttribute('aria-label')).toBe('Your view');
    });

    // (the flight's own numbers drive the readout where no star layer has told its camera: the phone here)
    if (phone)
    it("keeps the line on the camera's distance as the flight goes, in the readout's three figures and units", () => {
      show({ ...at, freeFlight: true });
      show({ ...at, freeFlight: true, flight: { name: 'Rigel', toStarLy: 1, fromEarthLy: 4.3218 } });
      expect(view()!.textContent).toBe('Your view is 4.32 ly from Earth.');
      show({ ...at, freeFlight: true, flight: { name: 'Rigel', toStarLy: 1, fromEarthLy: 0.00002 } });
      expect(view()!.textContent).toMatch(/^Your view is [0-9.,]+ (au|km) from Earth\.$/);
    });

    it('gives the name and its numbers back when the flight is given back, and is named by the star again', () => {
      show({ ...at, freeFlight: true });
      show({ ...at, freeFlight: false });
      expect(q(`${READOUT} h1`)!.textContent).toBe('Rigel');
      expect(q(`${READOUT} .flight-readout__view`)).toBeNull();
      expect(q(READOUT)!.getAttribute('aria-label')).toBe('Rigel');
    });

    it("draws no Predicted tag where there is no star's name for it to stand by", () => {
      show({ ...at }, rigel(true));
      expect(q('[data-testid="flight-predicted-tag"]')).not.toBeNull();
      show({ ...at, freeFlight: true }, rigel(true));
      expect(q('[data-testid="flight-predicted-tag"]')).toBeNull();
      expect(q(`${READOUT} [data-evidence-class="simulated"]`)).not.toBeNull();
    });
  });

describe('a number under a target\'s name is that target\'s or none (flight-readout-nodistance-one), in every mode', () => {
  /** Under the readout's name, the figures and what each is said to be. */
  const underName = () => {
    const name = q(`${READOUT} h1`)?.textContent ?? null;
    const figures = [...container.querySelectorAll(`${READOUT} .flight-readout__stat`)].map((s) => s.querySelector('span')!.textContent);
    return { name, figures };
  };
  it("names the target over its own distance in a flight to it, no target over the camera's alone in free flight", () => {
    show();
    expect(underName()).toEqual({ name: 'Rigel', figures: ['to Rigel', 'from Earth'] });
    show({ freeFlight: true });
    expect(underName()).toEqual({ name: null, figures: [] });
    expect(view()!.textContent).toMatch(/^Your view is /);
  });
});

describe("the free flight line's look (reveal.css)", () => {
  const declsOf = (selector: string) => {
    const found: Record<string, string> = {};
    postcss.parse(revealCss).walkRules((rule) => {
      if (rule.parent?.type !== 'root' || !rule.selectors.map((s) => s.replace(/\s+/g, ' ').trim()).includes(selector)) return;
      rule.walkDecls((d) => void (found[d.prop] = d.value.replace(/\s+/g, ' ')));
    });
    return found;
  };
  it('stands at full ink with no hairline, 22 px under what is above it, 16 px under the laptop head line', () => {
    expect(declsOf('.flight-readout .flight-readout__view.is-free')).toEqual({ 'margin-top': '22px', 'padding-top': '0', 'border-top': '0', color: 'var(--look-ink)' });
    expect(declsOf('.flight-readout:not(.is-phone) > .flight-readout__head + .flight-readout__view.is-free')).toEqual({ 'margin-top': '16px' });
    // It must come after the laptop's ink 66 rule for the view line, which has the same weight
    const at = (selector: string) => revealCss.indexOf(`${selector} {`);
    expect(at('.flight-readout .flight-readout__view.is-free')).toBeGreaterThan(revealCss.indexOf('.flight-readout:not(.is-phone) .flight-readout__view'));
  });
});
