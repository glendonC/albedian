// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CRAFTS } from '../../spatial/flight/crafts.js';
import { PilotTrip } from '../../spatial/flight/PilotPieces.js';

// words-on-flight-two, its first part (DECIDED-BY-LEAD at the line stamped 17:00 on 29 Nov, on WEB-UX's question
// words-on-flight-under: "the fine line takes the design system's ruled faint ink, no new look"; UIUX-phone3d-READY.md
// W2's last line): the trip's fine line measured 4.06 over black at PilotPieces.tsx's own faint ink 0.44, under the bar
// with or without the rim; the design system's faint ink is 0.48 since kind one (UIUX-words-over-photo-READY.md), the
// least that measures 4.5 to 1 over the field, so the one faint ink constant in PilotPieces.tsx becomes that token.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const here = path.dirname(fileURLToPath(import.meta.url));
const pieces = fs.readFileSync(path.resolve(here, '../../spatial/flight/PilotPieces.tsx'), 'utf8');
const tokens = fs.readFileSync(path.resolve(here, '../../styles/look-tokens.css'), 'utf8');
const FAINT = 'var(--look-ink-3, rgba(244, 243, 239, 0.48))';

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

describe("words-on-flight-two: the trip's fine line in the design system's faint ink", () => {
  it('writes the faint ink as the token, its fallback the token\'s own value, and no 0.44 ink is left in PilotPieces.tsx', () => {
    expect(tokens).toContain('--look-ink-3: rgba(244, 243, 239, 0.48);');
    expect(pieces).not.toMatch(/0\.44\)/);
    expect(pieces).toContain(`'${FAINT}'`);
  });

  for (const phone of [true, false]) {
    it(`draws the trip's fine lines in it ${phone ? 'on the phone' : 'on the laptop'}`, () => {
      act(() => root.render(createElement(PilotTrip, { craft: CRAFTS['voyager-1']!, starName: 'Acrux', starDistancePc: 322 / 3.261563777, flightSeconds: 1.5, phone })));
      const fine = [...container.querySelectorAll<HTMLElement>('[data-testid="pilot-trip"] p')];
      expect(fine.length).toBeGreaterThan(0);
      for (const line of fine) expect(line.style.color, line.textContent ?? '').toBe(FAINT);
    });
  }
});
