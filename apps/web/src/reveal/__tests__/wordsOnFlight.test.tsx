// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import postcss, { type Rule } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession, ObservationSolution } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { RevealPhoto } from '../RevealPhoto.js';

// words-on-flight-one (UIUX-phone3d-READY.md W1, on WEB-UX's question words-on-flight; ruled at the take-over of 29 Nov;
// not the owner's own yes): on the phone's flight, upright and sideways, each line of the readout that stands over the
// sky without a body takes the thin dark rim round its letters alone that the legend's title has over the photograph
// (UIUX-words-over-photo-READY.md, the ruling stamped 00:40): D27's first sentence, the two numbers with "to {star}" and
// "from Earth", the trip's small lines, the rest hint and the steering line, the other source lines held sideways. The
// Simulated tag keeps its tinted body and takes no rim; no panel, no deeper scrim; the laptop's readout is unchanged.
// WebGL 2 is not in jsdom, so both drawn layers are stand-ins.
vi.mock('../../spatial/flight/FlightStarsLayer.js', async () => {
  const { createElement: h } = await import('react');
  return { FlightStarsLayer: () => h('div', { 'data-testid': 'flight-stars' }) };
});
vi.mock('../RealSkyLayer.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('../RealSkyLayer.js')>()), RealSkyLayer: () => null }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.resolve(here, '../../styles/reveal.css'), 'utf8');

/** The lines W1 names, as the readout draws them; the tag row (upright) and the tag line (sideways) are not among them. */
const RIMMED =
  '.flight-readout.is-phone :is(.flight-readout__note, .flight-readout__stat, .flight-readout__nodistance, .flight-readout__view, .flight-readout__hint, .flight-readout__details, .pilot-trip)';
/** The legend title's rule over the photograph at rest: the rim W1 gives the flight's lines. */
const TITLE = ":root:has(.reveal-photo):not(:has(.reveal-status:is([data-moment='real-sky'], [data-moment='there']), .flight-readout, .predsky)) .reveal-legend__word";

const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
/** Every rule in reveal.css, at any depth, with its selectors and declarations. */
function rules(): { selectors: string[]; decls: Record<string, string>; atRoot: boolean }[] {
  const out: { selectors: string[]; decls: Record<string, string>; atRoot: boolean }[] = [];
  postcss.parse(css).walkRules((rule: Rule) => {
    if (rule.parent?.type === 'rule') return;
    const decls: Record<string, string> = {};
    rule.walkDecls((d) => void (decls[d.prop] = flat(d.value)));
    out.push({ selectors: rule.selectors.map(flat), decls, atRoot: rule.parent?.type === 'root' });
  });
  return out;
}
/** A selector whose subject runs through the readout (the photo at rest's guard only names it inside :not(:has())). */
const inReadout = (s: string) => /^(\.reveal-photo\S* )?\.flight-readout/.test(s);
const titleRim = () => rules().find((r) => r.atRoot && r.selectors.length === 1 && r.selectors[0] === TITLE)!.decls['text-shadow'];

describe('words-on-flight-one: the rule', () => {
  it("gives the phone flight's lines the legend title's rim in one rule outside any media query, D27's sentence held sideways alone a grown one (W2)", () => {
    expect(titleRim()).toBe('1px 0 #000, -1px 0 #000, 0 1px #000, 0 -1px #000, 1px 1px #000, -1px -1px #000, 1px -1px #000, -1px 1px #000, 0 0 2px #000');
    const flight = rules().filter((r) => 'text-shadow' in r.decls && r.selectors.some((s) => inReadout(s) || s.includes('pilot-trip')));
    // and, by W2 (words-on-flight-two), D27's first sentence held sideways alone takes a softer rim grown past it
    expect(flight).toEqual([
      { selectors: [RIMMED], decls: { 'text-shadow': titleRim() }, atRoot: true },
      { selectors: [SIDEWAYS_NOTE], decls: { 'text-shadow': `${titleRim()}, 0 0 3px #000` }, atRoot: false },
    ]);
  });

  it('keeps every other rule off the readout and the tag: no rim on the laptop, no body or rim change on the tag', () => {
    for (const r of rules()) {
      for (const s of r.selectors) {
        if (inReadout(s) && 'text-shadow' in r.decls) expect(s.startsWith('.flight-readout.is-phone ')).toBe(true);
        if (inReadout(s) && /look-tag|evidence-class/.test(s)) {
          expect(Object.keys(r.decls).filter((p) => /background|text-shadow|color|border|filter|opacity/.test(p))).toEqual([]);
        }
      }
    }
  });

  it("draws no star name in the phone's readout, so the name's line needs no rim", () => {
    expect(rules().find((r) => r.atRoot && r.selectors.length === 1 && r.selectors[0] === '.flight-readout.is-phone h1')?.decls).toEqual({ display: 'none' });
  });
});

// words-on-flight-two part two (UIUX-phone3d-READY.md W2, ruled yes at the lead's line stamped 17:19 on 29 Nov; not the
// owner's own yes): on the phone's flight, upright and sideways, D27's first sentence takes the design system's next ink
// step, --look-ink-2 (0.66, the steering line's), with W1's rim; never full ink, never a body; the laptop unchanged.
const tokens = fs.readFileSync(path.resolve(here, '../../styles/look-tokens.css'), 'utf8');
const NOTE = '.flight-readout.is-phone .flight-readout__note';
const SIDEWAYS_NOTE = '.flight-readout.is-phone .flight-readout__line .flight-readout__note';
const SIDEWAYS_QUERY = '(max-height: 500px) and (pointer: coarse) and (orientation: landscape)';
describe("words-on-flight-two: D27's first sentence's ink on the phone's flight (W2)", () => {
  it('reads --look-ink-2 as the design system\'s 0.66 step and --look-ink-3 as its 0.48', () => {
    expect(tokens).toMatch(/--look-ink-2:\s*rgba\(244, 243, 239, 0\.66\);/);
    expect(tokens).toMatch(/--look-ink-3:\s*rgba\(244, 243, 239, 0\.48\);/);
  });

  it("gives the phone readout's first sentence --look-ink-2 in one rule outside any media query, the laptop's keeping --look-ink-3", () => {
    const inked = rules().filter((r) => 'color' in r.decls && r.selectors.some((s) => s.includes('flight-readout__note')));
    expect(inked).toEqual([
      { selectors: ['.flight-readout__note'], decls: expect.objectContaining({ color: 'var(--look-ink-3)' }), atRoot: true },
      { selectors: [NOTE], decls: { color: 'var(--look-ink-2)' }, atRoot: true },
    ]);
  });

  it("grows the rim of the sentence held sideways alone, by a 3 px blur under W1's rim, in the sideways query only", () => {
    const found: { media: string; shadow: string }[] = [];
    postcss.parse(css).walkRules((rule: Rule) => {
      if (rule.selectors.map(flat).join(', ') !== SIDEWAYS_NOTE) return;
      rule.walkDecls('text-shadow', (d) => {
        const media = rule.parent?.type === 'atrule' ? flat((rule.parent as unknown as { params: string }).params) : '';
        found.push({ media, shadow: flat(d.value) });
      });
    });
    expect(found).toEqual([{ media: SIDEWAYS_QUERY, shadow: `${titleRim()}, 0 0 3px #000` }]);
    // No hard stroke past W1's one pixel: every added shadow is a blur centred on the letters
    expect(found[0]!.shadow.slice(titleRim()!.length).split(',').filter(Boolean).every((part) => /^\s*0 0 \d+px #000$/.test(part))).toBe(true);
  });

  it('gives the sentence no body: no background, border, filter or opacity on any rule that names it', () => {
    for (const r of rules()) {
      if (!r.selectors.some((s) => s.includes('flight-readout__note'))) continue;
      expect(Object.keys(r.decls).filter((p) => /background|border|filter|box-shadow|opacity/.test(p)), r.selectors.join(', ')).toEqual([]);
    }
  });
});

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ variants: [], attempts: [] }), { status: 200 }));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

const q = (s: string) => document.querySelector(s);
const click = (el: Element | null) => act(() => (el as HTMLElement).click());

/** Rigel flown to and the flight at rest, so the rest hint stands where its record puts it. */
function show(w: number, h: number, more: Partial<ComponentProps<typeof RevealPhoto>> = {}) {
  const session = poseSession(sample('plate_calibrated') as ObservationSolution);
  const rigel = session.observationSolution!.findings.find((f) => f.title === 'Rigel')!;
  const at = { ...session, selectedFindingId: rigel.id, spatialView: { ...session.spatialView, transitionPhase: 'at_space' } } as ObservationSession;
  act(() =>
    root.render(
      createElement(RevealPhoto, {
        session: at,
        onSelectFinding: () => {},
        onHome: () => {},
        phone: w < 768 || h <= 500,
        flight: { name: 'Rigel', toStarLy: 1, fromEarthLy: 859.4 },
        viewportWidthPx: w,
        viewportHeightPx: h,
        ...more,
      })
    )
  );
}

/** Each non-empty run of text in the readout, by the element that draws it. */
function textsOf(readout: Element): { text: string; el: Element }[] {
  const out: { text: string; el: Element }[] = [];
  const walker = document.createTreeWalker(readout, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.textContent?.trim()) out.push({ text: n.textContent.trim(), el: n.parentElement! });
  }
  return out;
}

/** W1 at this state: every line is under the rim rule, the tag and all within it are not; the lines seen, for the case. */
function expectRimmedLines(): string[] {
  const readout = q('[data-testid="flight-readout"]')!;
  expect(readout.classList.contains('is-phone')).toBe(true);
  const tags = [...readout.querySelectorAll('.look-tag')];
  expect(tags).toHaveLength(1);
  expect(tags[0]!.getAttribute('data-evidence-class')).toBe('simulated');
  for (const el of [tags[0]!, ...tags[0]!.querySelectorAll('*')]) expect(el.closest(RIMMED), 'the tag').toBeNull();
  const lines: string[] = [];
  for (const { text, el } of textsOf(readout)) {
    // The tag's own words stand on its body; the name's h1 is not drawn on the phone (pinned above)
    if (el.closest('.look-tag') || el.closest('h1')) continue;
    expect(el.closest(RIMMED), text).not.toBeNull();
    lines.push(text);
  }
  return lines;
}

const UPRIGHT: [number, number][] = [
  [375, 812],
  [390, 844],
  [402, 874],
  [402, 650],
];
const SIDEWAYS: [number, number][] = [
  [874, 292],
  [844, 390],
];
const SENTENCE = 'Drawn or computed by the app; not measured in the source recording.';

describe.each([...UPRIGHT, ...SIDEWAYS])('words-on-flight-one at %i by %i', (w, h) => {
  it('rims each line at rest, the tag on its own body', () => {
    show(w, h);
    const lines = expectRimmedLines();
    expect(lines).toEqual(expect.arrayContaining([SENTENCE, 'to Rigel', 'from Earth']));
    expect(q('[data-testid="drag-hint"]')).not.toBeNull();
    expect(lines).toContain(q('[data-testid="drag-hint"]')!.textContent);
  });

  it("rims the trip's lines with a craft flying", () => {
    show(w, h);
    click(q('[data-testid="craft-picker"] > button'));
    click(q('[role="option"][data-craft="voyager-1"]'));
    const trip = q('[data-testid="pilot-trip"]')!;
    expect(trip).not.toBeNull();
    const lines = expectRimmedLines();
    for (const { text } of textsOf(trip)) expect(lines).toContain(text);
    expect(lines).toContain('Voyager 1');
  });

  it('rims the steering line while the person steers', () => {
    show(w, h, { phoneSteering: true, onPhoneSteer: () => {} });
    const lines = expectRimmedLines();
    expect(lines).toContain('Drag: orbit Rigel');
  });

  it('rims the no-distance lines in the numbers\' place', () => {
    show(w, h, { flight: { name: 'Rigel', toStarLy: null, fromEarthLy: 859.4 } });
    const lines = expectRimmedLines();
    expect(q('.flight-readout__nodistance')).not.toBeNull();
    expect(lines).toContain(q('.flight-readout__nodistance')!.textContent);
    expect(lines).toContain(q('.flight-readout__view')!.textContent);
  });
});

describe.each(SIDEWAYS)('words-on-flight-one held on its side at %i by %i', (w, h) => {
  it('rims the other source lines the caret opens in place', () => {
    show(w, h);
    click(q('[data-testid="details-circle"]'));
    const list = q('[data-testid="flight-details"]')!;
    expect(list).not.toBeNull();
    const lines = expectRimmedLines();
    for (const li of list.querySelectorAll('li')) expect(lines).toContain(li.textContent);
  });
});

describe("words-on-flight-one leaves the laptop's readout as it was", () => {
  it('puts nothing of the readout at 1440 by 900 under the rim rule', () => {
    show(1440, 900, { phone: false });
    const readout = q('[data-testid="flight-readout"]')!;
    expect(readout.classList.contains('is-phone')).toBe(false);
    for (const el of readout.querySelectorAll('*')) expect(el.closest(RIMMED)).toBeNull();
    expect(textsOf(readout).length).toBeGreaterThan(3);
  });
});
