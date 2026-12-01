// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import postcss from 'postcss';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CelestialFinding, ObservationSession, ObservationSolution } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { LOOK_ICON_PATHS } from '../../look/index.js';
import { RevealPhoto } from '../RevealPhoto.js';
import { StarCard } from '../StarCard.js';
import { starCardFacts } from '../starCardFacts.js';

// card-notes-one (UIUX-card-notes-READY.md, the lead's ruling TWO, 1 Dec 13:17): the star card's notes and the reveal
// column's warning sentences one press away, behind the flight column's caret circle as built, closed on every new card
// and column, never on a timer; open, in place under the action row, the list with its hairline, each line 13 px at ink
// 66 percent; and G1's corner-anchored gradient under the column's words wherever they stand over the photo.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.resolve(here, '../../styles/reveal.css'), 'utf8');
const session = poseSession(sample('plate_calibrated'));
const betelgeuse = session.observationSolution!.findings.find((f) => f.title === 'Betelgeuse')!;
const withNotes = (finding: CelestialFinding, limitations: string[]): CelestialFinding => ({ ...finding, evidence: { ...finding.evidence, limitations } });
const SUN = "The Sun was about 23 degrees below the horizon: night, by the US Naval Observatory's definitions (more than 18 degrees below), when scattered sunlight is fainter than starlight.";
const OTHER = 'A possible match was found, but the stars held back to check it did not land where it put them, so it was not kept.';
const withWarnings = (name: string, warnings: string[]) => poseSession({ ...sample(name), warnings } as ObservationSolution);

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
const noop = () => {};
const q = (selector: string) => container.querySelector(selector);
const all = (selector: string) => [...container.querySelectorAll(selector)];
const press = (el: Element) => {
  act(() => {
    (el as HTMLButtonElement).click();
  });
};
function showCard(finding: CelestialFinding, props: Partial<Parameters<typeof StarCard>[0]> = {}) {
  act(() => {
    root.render(createElement(StarCard, { finding, originalPixels: false, onToggleOriginalPixels: noop, onGoThere: noop, onClose: noop, ...props }));
  });
}
function showReveal(s: ObservationSession, props: Record<string, unknown> = {}) {
  act(() => {
    root.render(createElement(RevealPhoto, { session: s, onSelectFinding: noop, onHome: noop, viewportWidthPx: 1440, viewportHeightPx: 900, onShowPredictedSky: noop, ...props }));
  });
}
/** Every declaration of the rule whose selector list is exactly `selector`. */
function declarationsOf(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  postcss.parse(css).walkRules((rule) => {
    if (rule.selector !== selector) return;
    rule.walkDecls((d) => {
      out[d.prop] = d.value;
    });
  });
  return out;
}
/** The caret circle as the flight column's (D30 item 2): its names, its state and Phosphor's caret, down while closed. */
function expectCaret(button: Element, open: boolean) {
  expect(button.tagName).toBe('BUTTON');
  expect(button.getAttribute('type')).toBe('button');
  expect(button.classList.contains('look-icon')).toBe(true);
  expect(button.getAttribute('aria-label')).toBe(open ? 'Fewer details' : 'More details');
  expect(button.getAttribute('aria-expanded')).toBe(String(open));
  const svg = button.querySelector('svg.look-i')!;
  expect(svg.getAttribute('aria-hidden')).toBe('true');
  expect((svg as SVGElement).style.transform).toBe(open ? '' : 'rotate(180deg)');
}

describe('the star card: its notes one press away (items 1 to 5)', () => {
  it('keeps the notes closed on a new card, the caret circle the last item of the action row', () => {
    showCard(withNotes(betelgeuse, ['First limit.', 'Second limit.']));
    expect(q('.reveal-card__notes')).toBeNull();
    const acts = q('.reveal-card__acts')!;
    const items = [...acts.children];
    expect(items.map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Go there', 'Original pixels', 'More details']);
    const caret = items[2]!;
    expect(caret.getAttribute('data-testid')).toBe('card-notes-caret');
    expect(caret.classList.contains('reveal-notes-caret')).toBe(true);
    expectCaret(caret, false);
    // Tab reaches it after the last button: it is the card's last button in document order
    expect(all('.reveal-card button').at(-1)).toBe(caret);
  });

  it('opens the notes in place under the row, word for word with the info icon, and a second press closes them', () => {
    showCard(withNotes(betelgeuse, ['First limit.', 'Second limit.']));
    press(q('[data-testid="card-notes-caret"]')!);
    const notes = q('.reveal-card__notes')!;
    expect(notes.previousElementSibling).toBe(q('.reveal-card__acts'));
    const lines = [...notes.querySelectorAll('li')];
    expect(lines.map((n) => n.textContent)).toEqual(['First limit.', 'Second limit.']);
    for (const line of lines) expect(line.querySelector('svg.look-i path')!.getAttribute('d')).toBe(LOOK_ICON_PATHS.info);
    expectCaret(q('[data-testid="card-notes-caret"]')!, true);
    press(q('[data-testid="card-notes-caret"]')!);
    expect(q('.reveal-card__notes')).toBeNull();
    expectCaret(q('[data-testid="card-notes-caret"]')!, false);
  });

  it('stays as the person leaves it while the card stands, and closes again on every new card', () => {
    const rigel = session.observationSolution!.findings.find((f) => f.title !== 'Betelgeuse' && f.title !== undefined)!;
    showCard(withNotes(betelgeuse, ['First limit.']));
    press(q('[data-testid="card-notes-caret"]')!);
    showCard(withNotes(betelgeuse, ['First limit.']));
    expect(q('.reveal-card__notes')).not.toBeNull();
    showCard(withNotes(rigel, ['Its own limit.']));
    expect(q('.reveal-card__notes')).toBeNull();
    expectCaret(q('[data-testid="card-notes-caret"]')!, false);
  });

  it('draws no circle on a card with no notes, and the circle alone in the row on a card with no action', () => {
    showCard(withNotes(betelgeuse, []));
    expect(q('[data-testid="card-notes-caret"]')).toBeNull();
    expect(all('.reveal-card__acts button').map((b) => b.textContent)).toEqual(['Go there', 'Original pixels']);
    // D33's predicted sky: a star with no flight, opened from a name, has neither action
    showCard(withNotes({ ...betelgeuse, evidenceClass: 'predicted', sourceDetection: undefined } as CelestialFinding, ['A limit.']), { inSky: true });
    const acts = q('.reveal-card__acts')!;
    expect([...acts.children].map((b) => b.getAttribute('data-testid'))).toEqual(['card-notes-caret']);
    // with no note at all (starCardFacts writes a predicted star's own caution, so a catalog star stands in), no row
    const bare = withNotes(betelgeuse, []);
    expect(starCardFacts(bare).notes).toEqual([]);
    showCard(bare, { inSky: true, onGoThere: noop });
    expect(all('.reveal-card__acts button').map((b) => b.textContent)).toEqual(starCardFacts(bare).canGoThere ? ['Go there'] : []);
    expect(q('[data-testid="card-notes-caret"]')).toBeNull();
  });

  it('keeps every figure with its glyph in view while the notes are closed', () => {
    showCard(withNotes(betelgeuse, ['First limit.']));
    const numbers = all('.reveal-card__number');
    expect(numbers.length).toBeGreaterThan(0);
    for (const n of numbers) expect(n.querySelector('.look-glyph')).not.toBeNull();
    expect(q('.reveal-card__top .look-tag')).not.toBeNull();
  });

  it('sets the open lines at 13 px in ink 66 percent, the circle as the flight column draws it but in the row', () => {
    expect(declarationsOf('.reveal-card__notes li')).toEqual({ '--look-ic': '13px', display: 'flex', gap: '7px', 'font-size': '13px', 'line-height': '1.45', color: 'var(--look-ink-2)' });
    expect(declarationsOf('.reveal-notes-caret')).toEqual({
      flex: 'none',
      width: '36px',
      height: '36px',
      'justify-content': 'center',
      'border-color': 'rgba(244, 243, 239, 0.3)',
      'pointer-events': 'auto',
      '--look-ic': '15px',
    });
  });
});

describe("the reveal's column: its warnings one press away (items 6 and 7)", () => {
  it('keeps the warnings closed, the outcome lines and Restore in view, and the circle after Restore', () => {
    showReveal(withWarnings('plate_calibrated', [OTHER, SUN]), { onRestore: noop, restoration: { phase: 'idle' } });
    const column = q('[data-testid="reveal-status"]')!;
    expect(column.getAttribute('data-moment')).toBe('photo');
    expect(column.querySelector('.reveal-status__warns')).toBeNull();
    expect(column.querySelector('.reveal-status__warning')).toBeNull();
    expect(column.textContent).not.toContain(OTHER);
    expect(column.querySelectorAll('.reveal-status__line').length).toBeGreaterThan(0);
    const row = column.querySelector('.reveal-status__act-row')!;
    expect([...row.children].map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Restore', 'More details']);
    expectCaret(row.children[1]!, false);
    expect(row.children[1]!.getAttribute('data-testid')).toBe('status-notes-caret');
  });

  it('opens the hairline and the list in place under the row, the Sun sentence with its Predicted tag over it', () => {
    showReveal(withWarnings('plate_calibrated', [OTHER, SUN]), { onRestore: noop, restoration: { phase: 'idle' } });
    press(q('[data-testid="status-notes-caret"]')!);
    const column = q('[data-testid="reveal-status"]')!;
    const list = column.querySelector('ul.reveal-status__warns')!;
    expect(list.previousElementSibling).toBe(column.querySelector('.reveal-status__act'));
    const items = [...list.querySelectorAll(':scope > li')];
    expect(items.map((li) => li.textContent)).toEqual([OTHER, `Predicted${SUN}`]);
    expect(items[1]!.classList.contains('is-predicted')).toBe(true);
    expect(items[1]!.querySelector('.look-tag[data-evidence-class="predicted"]')).not.toBeNull();
    expectCaret(q('[data-testid="status-notes-caret"]')!, true);
    press(q('[data-testid="status-notes-caret"]')!);
    expect(column.querySelector('.reveal-status__warns')).toBeNull();
  });

  it('stands the circle alone in the row\'s place when the column has no action, and draws none with no warning', () => {
    showReveal(withWarnings('plate_calibrated', [OTHER]));
    const act = q('[data-testid="reveal-status"] .reveal-status__act')!;
    expect([...act.children].map((b) => b.getAttribute('data-testid'))).toEqual(['status-notes-caret']);
    showReveal(withWarnings('plate_calibrated', []), { onRestore: noop, restoration: { phase: 'idle' } });
    expect(q('[data-testid="status-notes-caret"]')).toBeNull();
    expect(all('[data-testid="reveal-status"] .reveal-status__act button').map((b) => b.textContent)).toEqual(['Restore']);
  });

  it('closes again on a new photo', () => {
    showReveal(withWarnings('plate_calibrated', [OTHER]));
    press(q('[data-testid="status-notes-caret"]')!);
    expect(q('.reveal-status__warns')).not.toBeNull();
    const other = withWarnings('plate_calibrated', [OTHER]);
    showReveal({ ...other, sourceAsset: { ...other.sourceAsset!, sha256: 'f'.repeat(64) } });
    expect(q('.reveal-status__warns')).toBeNull();
  });

  it("closes again when the column's moment is left, as the flight column's lines close when the flight ends", () => {
    const s = withWarnings('plate_calibrated', [OTHER]);
    showReveal(s);
    press(q('[data-testid="status-notes-caret"]')!);
    expect(q('.reveal-status__warns')).not.toBeNull();
    showReveal(s, { flight: { name: 'Betelgeuse', toStarLy: 1, fromEarthLy: 548 } });
    expect(q('[data-testid="reveal-status"]')!.getAttribute('data-moment')).toBe('there');
    showReveal(s);
    expect(q('[data-testid="reveal-status"]')!.getAttribute('data-moment')).toBe('photo');
    expect(q('.reveal-status__warns')).toBeNull();
    expectCaret(q('[data-testid="status-notes-caret"]')!, false);
  });

  it('sets the open warnings at 13 px in ink 66 percent, and the circle 10 px after the last button', () => {
    expect(declarationsOf(".reveal-status[data-moment='photo'] .reveal-status__warns li")).toEqual({ 'font-size': '13px', color: 'var(--look-ink-2)' });
    expect(declarationsOf('.reveal-status__act-row')).toEqual({ display: 'flex', 'align-items': 'center', gap: '10px' });
  });
});

// The lead, 13:31 on 1 Dec (item 8): the no-match column's fold waits for UIUX's word on a day photo (rp-c-09, whose
// daylight only a warning says); until then its warnings stay in view as they are, on the laptop and the phone
describe('the no-match column and the phone\'s no-match screen: unchanged until UIUX rules item 8', () => {
  const noMatch = (warnings: string[]) => withWarnings('horizon_predicted_only', warnings);
  it('keeps the no-match warnings in view after the hairline, with no circle, at their own 12 px', () => {
    showReveal(noMatch([OTHER, SUN]), { onRestore: noop, restoration: { phase: 'idle' } });
    const column = q('[data-testid="reveal-status"]')!;
    expect(column.getAttribute('data-moment')).toBe('unmatched');
    expect([...column.querySelectorAll('.reveal-status__warns > li')].map((li) => li.textContent)).toEqual([OTHER, `Predicted${SUN}`]);
    expect(q('[data-testid="status-notes-caret"]')).toBeNull();
    expect(declarationsOf('.reveal-status__warns li')['font-size']).toBe('12px');
  });

  it("keeps the phone's no-match warnings in view, with no circle", () => {
    act(() => {
      root.render(createElement(RevealPhoto, { session: noMatch([OTHER, SUN]), onSelectFinding: noop, onHome: noop, viewportWidthPx: 390, viewportHeightPx: 844, phone: true, restoration: { phase: 'idle' }, onRestore: noop, onShowPredictedSky: noop } as unknown as Parameters<typeof RevealPhoto>[0]));
    });
    const screen = q('[data-testid="reveal-phone-scroll"]')!;
    expect([...screen.querySelectorAll('.reveal-status__warns > li')].map((li) => li.textContent)).toEqual([OTHER, `Predicted${SUN}`]);
    expect(screen.querySelector('[data-testid="status-notes-caret"]')).toBeNull();
  });
});

describe("words over a bright photo: G1's gradient under the reveal's column (item 9)", () => {
  const G1 =
    'radial-gradient(ellipse 100% 100% at 0 0, rgba(0, 0, 0, 0.82) 0%, rgba(0, 0, 0, 0.7) 11%, rgba(0, 0, 0, 0.55) 23%, rgba(0, 0, 0, 0.4) 35%, rgba(0, 0, 0, 0.27) 47%, rgba(0, 0, 0, 0.25) 49%, rgba(0, 0, 0, 0.12) 64%, rgba(0, 0, 0, 0.03) 81%, rgba(0, 0, 0, 0) 100%)';
  it("lays the flight column's corner gradient, Apple TV's stops, under the photo's and the no-match column", () => {
    expect(declarationsOf(".reveal-status[data-moment='photo']:not(.is-phone),\n.reveal-status[data-moment='unmatched']:not(.is-phone)")).toEqual({ isolation: 'isolate' });
    expect(declarationsOf(".reveal-status[data-moment='photo']:not(.is-phone)::before")).toEqual({
      content: "''",
      position: 'absolute',
      left: '-36px',
      top: '-70px',
      width: 'calc(2.828 * (100% + 36px))',
      height: 'calc(2.828 * (100% + 70px))',
      'z-index': '-1',
      'pointer-events': 'none',
      background: G1,
    });
    expect(declarationsOf(".reveal-status[data-moment='unmatched']:not(.is-phone)::before")).toEqual({
      content: "''",
      position: 'absolute',
      left: '-36px',
      top: '-74px',
      width: 'calc(2.828 * (100% + 36px))',
      height: 'calc(2.828 * (100% + 74px))',
      'z-index': '-1',
      'pointer-events': 'none',
      background: G1,
    });
    // the same stops as the flight column's, so the two read as one fade
    expect(declarationsOf(".reveal-status[data-moment='there']::before").background).toBe(G1);
  });
});
