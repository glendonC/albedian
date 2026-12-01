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
import { isDaylightSunWarning } from '../StatusWarning.js';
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

  it("closes again on Real sky, its moment left as for a flight (AUDIT-C's gap)", () => {
    const s = withWarnings('plate_calibrated', [OTHER]);
    showReveal(s);
    press(q('[data-testid="status-notes-caret"]')!);
    expect(q('.reveal-status__warns')).not.toBeNull();
    showReveal(s, { realSky: true });
    showReveal(s);
    expect(q('[data-testid="reveal-status"]')!.getAttribute('data-moment')).toBe('photo');
    expect(q('.reveal-status__warns')).toBeNull();
    expectCaret(q('[data-testid="status-notes-caret"]')!, false);
  });

  it('sets the open warnings at 13 px in ink 66 percent, and the circle 10 px after the last button', () => {
    expect(declarationsOf('.reveal-status__act-row')).toEqual({ display: 'flex', 'align-items': 'center', gap: '10px' });
  });
});

// card-notes-two (UIUX-card-notes-READY.md item 11, the lead's 13:46 line): on a no-match screen the Sun's sentence stays
// in view when its band is daytime or civil twilight (on rp-c-09 the one line that says the photo was taken in
// daylight), with its Predicted tag directly under the outcome sentence, 12 px under it, 13 px at ink 66 percent, above
// the actions; every other warning folds as item 7 says. On a solved photo it folds with the rest.
const SUN_DAY = "The Sun was up, about 10 degrees above the horizon: daytime, by the US Naval Observatory's definitions, so any stars above the horizon were outshone by daylight.";
const SUN_CIVIL = "The Sun was about 1 degree below the horizon: civil twilight, by the US Naval Observatory's definitions (its centre 50 arcminutes to 6 degrees below), when sunlight scattered in the upper atmosphere still lights the sky.";
const SUN_HORIZON = "The Sun was on the horizon, rising or setting: daytime, by the US Naval Observatory's definitions, so the stars listed were above the horizon but outshone by daylight.";
const SUN_NAUTICAL = "The Sun was about 9 degrees below the horizon: nautical twilight, by the US Naval Observatory's definitions (6 to 12 degrees below), when the horizon can still be seen.";

describe('which Sun sentence stays in view on a no-match screen (item 11)', () => {
  it('knows the daytime and civil twilight bands by their own words, and no other band or warning', () => {
    for (const w of [SUN_DAY, SUN_CIVIL, SUN_HORIZON]) expect(isDaylightSunWarning(w), w).toBe(true);
    for (const w of [
      SUN,
      SUN_NAUTICAL,
      OTHER,
      'The sky is not lined up over the picture: the brightest glare is too wide to be the Sun\'s.',
      `${SUN_DAY} `.replace('daytime', 'dusk'),
      // a band's words in a sentence that is not the Sun's
      "The Moon was about 40 percent lit: daytime, by the US Naval Observatory's definitions.",
    ])
      expect(isDaylightSunWarning(w), w).toBe(false);
  });
});

describe('the no-match column and the phone\'s no-match screen: the warnings one press away (items 7 and 11)', () => {
  const noMatch = (warnings: string[]) => withWarnings('horizon_predicted_only', warnings);
  const phone = (warnings: string[]) =>
    act(() => {
      root.render(createElement(RevealPhoto, { session: noMatch(warnings), onSelectFinding: noop, onHome: noop, viewportWidthPx: 390, viewportHeightPx: 844, phone: true, restoration: { phase: 'idle' }, onRestore: noop, onShowPredictedSky: noop } as unknown as Parameters<typeof RevealPhoto>[0]));
    });

  it('folds every warning by night, the circle after the last action, the 24 px sentence and every action in view', () => {
    showReveal(noMatch([OTHER, SUN]), { onRestore: noop, restoration: { phase: 'idle' } });
    const column = q('[data-testid="reveal-status"]')!;
    expect(column.getAttribute('data-moment')).toBe('unmatched');
    expect(column.querySelector('.reveal-status__lead')!.nextElementSibling!.classList.contains('reveal-status__day')).toBe(false);
    expect(column.querySelector('.reveal-status__warns')).toBeNull();
    expect(column.textContent).not.toContain(OTHER);
    const buttons = [...column.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(buttons.slice(-2)).toEqual(['Restore', 'More details']);
    expect(column.querySelector('.reveal-status__act-row')!.lastElementChild!.getAttribute('data-testid')).toBe('status-notes-caret');
    press(q('[data-testid="status-notes-caret"]')!);
    expect([...column.querySelectorAll('.reveal-status__warns > li')].map((li) => li.textContent)).toEqual([OTHER, `Predicted${SUN}`]);
  });

  it('keeps a daytime Sun sentence in view under the outcome sentence with its tag, above the actions, and folds the rest', () => {
    showReveal(noMatch([OTHER, SUN_DAY]), { onRestore: noop, restoration: { phase: 'idle' } });
    const column = q('[data-testid="reveal-status"]')!;
    const day = column.querySelector('.reveal-status__lead')!.nextElementSibling!;
    expect(day.className).toBe('reveal-status__day');
    expect(day.textContent).toBe(`Predicted${SUN_DAY}`);
    expect(day.querySelector('.look-tag[data-evidence-class="predicted"]')).not.toBeNull();
    // above the actions
    expect(day.compareDocumentPosition(column.querySelector('button')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(column.querySelector('.reveal-status__warns')).toBeNull();
    expect(column.textContent).not.toContain(OTHER);
    press(q('[data-testid="status-notes-caret"]')!);
    expect([...column.querySelectorAll('.reveal-status__warns > li')].map((li) => li.textContent)).toEqual([OTHER]);
  });

  it('keeps a civil twilight Sun sentence in view too, and draws no circle when it is the only warning', () => {
    showReveal(noMatch([SUN_CIVIL]));
    const column = q('[data-testid="reveal-status"]')!;
    expect(column.querySelector('.reveal-status__day')!.textContent).toBe(`Predicted${SUN_CIVIL}`);
    expect(q('[data-testid="status-notes-caret"]')).toBeNull();
    expect(column.querySelector('.reveal-status__warns')).toBeNull();
    // Show predicted sky alone: no row is wrapped for a circle that is not there
    expect(column.querySelector('.reveal-status__act-row')).toBeNull();
  });

  it('puts the circle after Show predicted sky when that is the column\'s only action', () => {
    showReveal(noMatch([OTHER]));
    const row = q('[data-testid="reveal-status"] .reveal-status__act-row')!;
    expect([...row.children].map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Show predicted sky', 'More details']);
  });

  it('folds a daytime Sun sentence with the rest on a solved photo', () => {
    showReveal(withWarnings('plate_calibrated', [OTHER, SUN_DAY]));
    expect(q('.reveal-status__day')).toBeNull();
    expect(q('[data-testid="reveal-status"]')!.textContent).not.toContain(SUN_DAY);
    press(q('[data-testid="status-notes-caret"]')!);
    expect([...container.querySelectorAll('.reveal-status__warns > li')].map((li) => li.textContent)).toEqual([OTHER, `Predicted${SUN_DAY}`]);
  });

  it("folds the phone screen's warnings after its last action, a daytime Sun sentence kept under the sentence", () => {
    phone([OTHER, SUN_DAY]);
    const screen = q('[data-testid="reveal-phone-scroll"]')!;
    const lead = screen.querySelector('.reveal-phone-lead')!;
    expect(lead.lastElementChild!.className).toBe('reveal-status__day');
    expect(lead.lastElementChild!.textContent).toBe(`Predicted${SUN_DAY}`);
    expect(screen.querySelector('.reveal-status__warns')).toBeNull();
    const caret = screen.querySelector('[data-testid="status-notes-caret"]')!;
    expectCaret(caret, false);
    expect(caret.previousElementSibling!.textContent).toBe('Restore');
    press(caret);
    expect([...screen.querySelectorAll('.reveal-status__warns > li')].map((li) => li.textContent)).toEqual([OTHER]);
  });

  it("folds every phone warning by night, and closes again on a new photo", () => {
    phone([OTHER, SUN]);
    const screen = q('[data-testid="reveal-phone-scroll"]')!;
    expect(screen.querySelector('.reveal-status__day')).toBeNull();
    expect(screen.querySelector('.reveal-status__warns')).toBeNull();
    press(screen.querySelector('[data-testid="status-notes-caret"]')!);
    expect([...screen.querySelectorAll('.reveal-status__warns > li')].map((li) => li.textContent)).toEqual([OTHER, `Predicted${SUN}`]);
    const other = noMatch([OTHER, SUN]);
    act(() => {
      root.render(createElement(RevealPhoto, { session: { ...other, sourceAsset: { ...other.sourceAsset!, sha256: 'e'.repeat(64) } }, onSelectFinding: noop, onHome: noop, viewportWidthPx: 390, viewportHeightPx: 844, phone: true, restoration: { phase: 'idle' }, onRestore: noop, onShowPredictedSky: noop } as unknown as Parameters<typeof RevealPhoto>[0]));
    });
    expect(q('.reveal-status__warns')).toBeNull();
  });

  it('sets the kept sentence 12 px under the outcome sentence at 13 px in ink 66 percent, and every open warning so', () => {
    expect(declarationsOf('.reveal-status__lead:has(+ .reveal-status__day)')).toEqual({ 'margin-bottom': '12px' });
    expect(declarationsOf('.reveal-status__day')).toEqual({ margin: '0 0 18px' });
    expect(declarationsOf('.reveal-phone-lead .reveal-status__day')).toEqual({ margin: '12px 0 0' });
    expect(declarationsOf('.reveal-status__day .reveal-status__warning-tagged,\n.reveal-status__day .reveal-status__warning')).toEqual({ margin: '0' });
    expect(declarationsOf('.reveal-status__day .reveal-status__warning')).toEqual({ 'font-size': '13px', color: 'var(--look-ink-2)' });
    expect(declarationsOf('.reveal-status__warns li')).toEqual({ '--look-ic': '13px', display: 'flex', gap: '7px', 'font-size': '13px', 'line-height': '1.45', color: 'var(--look-ink-2)' });
  });
});

// card-notes-two (UIUX-card-notes-READY.md items 12 and 14): every no-match warning line that stands over the
// photograph, the one kept in view and the list opened, wears words-on-flight-one's thin dark rim (W1); on the phone the
// lines on the sheet's own black need nothing, so only a clip's rising sentence block, which stands over the clip, does
const W1 = '1px 0 #000, -1px 0 #000, 0 1px #000, 0 -1px #000, 1px 1px #000, -1px -1px #000, 1px -1px #000, -1px 1px #000, 0 0 2px #000';
describe('the no-match warning lines over the photograph: the rim the app gives small words over imagery (items 12, 14)', () => {
  it("rims a phone clip's kept sentence, W1 and W2", () => {
    expect(declarationsOf('.reveal-status.is-unmatched.is-phone.is-clip .reveal-phone-lead .reveal-status__day .reveal-status__warning')).toEqual({
      'text-shadow': `${W1}, 0 0 3px #000`,
    });
  });
});

// card-notes-three (UIUX-card-notes-READY.md items 15 to 17): a no-match warning line over the photograph still under
// 4.5 after W2 (rp-c-09's daylight sentence 2.45, rp-c-03's opened line 4.05) stands on its own black line boxes, no
// wider than each line, the rim dropped there. A page cannot measure each line's ground, so on the laptop every no-match
// warning line over the photograph, the kept sentence and the opened list, takes the line boxes
describe('the no-match warning lines over the photograph on their own black line boxes (items 15 to 17)', () => {
  it('puts each warning\'s words in one inline run, its text unchanged, in the list and in the kept sentence', () => {
    showReveal(withWarnings('horizon_predicted_only', [OTHER, SUN_DAY]), { onRestore: noop, restoration: { phase: 'idle' } });
    const kept = q('.reveal-status__day .reveal-status__words')!;
    expect(kept.tagName).toBe('SPAN');
    expect(kept.textContent).toBe(SUN_DAY);
    expect(kept.children).toHaveLength(0);
    press(q('[data-testid="status-notes-caret"]')!);
    const words = all('.reveal-status__warns .reveal-status__words');
    expect(words.map((w) => w.textContent)).toEqual([OTHER]);
    expect(all('.reveal-status__warns > li').map((li) => li.textContent)).toEqual([OTHER]);
  });

  it('draws solid black behind each line only, cloned at every break, the least padding, and no rim on those lines', () => {
    expect(
      declarationsOf(".reveal-status.is-unmatched:not(.is-phone) .reveal-status__day .reveal-status__words,\n.reveal-status.is-unmatched:not(.is-phone) .reveal-status__warns .reveal-status__words")
    ).toEqual({
      background: '#000',
      padding: '2px 4px',
      '-webkit-box-decoration-break': 'clone',
      'box-decoration-break': 'clone',
    });
    // item 17: the boxes read as lines, not a panel: at 13 px on 1.45 the padded boxes overlapped by 2.2 px (measured at
    // 1512 by 900), so those lines stand 23 px apart, the photo showing about 2 px between them; the icon kept level
    const lines = ".reveal-status.is-unmatched:not(.is-phone) .reveal-status__day .reveal-status__warning,\n.reveal-status.is-unmatched:not(.is-phone) .reveal-status__warns li";
    expect(declarationsOf(lines)).toEqual({ 'line-height': '23px' });
    expect(
      declarationsOf(".reveal-status.is-unmatched:not(.is-phone) .reveal-status__day .reveal-status__warning .look-i,\n.reveal-status.is-unmatched:not(.is-phone) .reveal-status__warns li .look-i")
    ).toEqual({ 'margin-top': '5px' });
    // the laptop's lines carry no rim at all now; only the phone clip's kept sentence keeps it (above)
    let rimmedLaptop = 0;
    postcss.parse(css).walkRules((rule) => {
      if (/is-unmatched:not\(\.is-phone\)/.test(rule.selector)) rule.walkDecls('text-shadow', () => void (rimmedLaptop += 1));
    });
    expect(rimmedLaptop).toBe(0);
  });
});

// From WEB-UX's handover of the card's part (5314b8579), the two cases this file lacked
describe('the star card, as WEB-UX checked it', () => {
  it('is closed on a card opened again', () => {
    showCard(withNotes(betelgeuse, ['First limit.']));
    press(q('[data-testid="card-notes-caret"]')!);
    act(() => root.render(null));
    showCard(withNotes(betelgeuse, ['First limit.']));
    expect(q('.reveal-card__notes')).toBeNull();
    expectCaret(q('[data-testid="card-notes-caret"]')!, false);
  });

  it('is the same at phone width', () => {
    showCard(withNotes(betelgeuse, ['First limit.']), { phone: true });
    expect(q('.reveal-card.is-phone .reveal-card__acts')!.lastElementChild!.getAttribute('data-testid')).toBe('card-notes-caret');
    expect(q('.reveal-card__notes')).toBeNull();
    press(q('[data-testid="card-notes-caret"]')!);
    expect(all('.reveal-card__notes li').map((li) => li.textContent)).toEqual(['First limit.']);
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
