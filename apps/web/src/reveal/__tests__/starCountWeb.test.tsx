// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnswerStatement, ObservationSession, ObservationSolution } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { unmatchedSentence } from '../../services/skyLayerWords.js';
import { statementLine } from '../answerWords.js';
import { evidenceCounts, revealStatus } from '../revealStatus.js';
import { RevealPhoto } from '../RevealPhoto.js';

// star-count-web-one (UIUX-starcount-READY.md, cut B, DECIDED-BY-LEAD at the lines stamped 16:45 to 16:47 on 29 Nov; not
// the owner's own yes): a number a person reads counts what the words beside it name. On the owner's field photos about
// one measured point in twelve has a catalog star under it, so a count of measured points beside the Observed tag read
// as stars. F1: the reveal's legend leaves the Observed row out whole, on the laptop and the phone, and the phone's second
// row is not drawn when nothing is left in it; F2: the no-match line takes its approved form with no number; F5: the two
// count warnings (C14, C25) leave the screen and stay in the solution's record. Every measured point stays a finding.
vi.mock('../RealSkyLayer.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('../RealSkyLayer.js')>()), RealSkyLayer: () => null }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const base = sample('plate_calibrated') as ObservationSolution;
/** n copies, each with its own id, of the calibrated sample's own finding of that class (valid by the contract as written). */
const finding = (evidenceClass: string, n: number) => {
  const template = [...base.findings, ...(sample('horizon_predicted_only') as ObservationSolution).findings].find((f) => f.evidenceClass === evidenceClass);
  if (!template) throw new Error(`the samples have no ${evidenceClass} finding`);
  return Array.from({ length: n }, (_, i) => ({ ...template, id: `finding-${evidenceClass}-${i}`, title: `${template.title} ${i}` }));
};
/** For the count alone, which reads only each finding's class: any finding given that class. */
const loose = (evidenceClass: string, n: number) => Array.from({ length: n }, (_, i) => ({ ...base.findings[0]!, id: `loose-${evidenceClass}-${i}`, evidenceClass })) as ReturnType<typeof finding>;
/** A field photo's shape: many measured points, few named stars (1,423 and 12, as UIUX's record counts). */
const field = (extra: ReturnType<typeof finding> = []) =>
  ({ ...base, findings: [...finding('observed', 1423), ...finding('catalog_matched', 12), ...extra] }) as ObservationSolution;

const EVEN = "This photo's sky is so even that the smallest steps in its brightness can pass for points of light, so some of the points counted are those steps, not stars.";
const EVEN_RECORD = "The detector takes one brightness step as the sky's noise, so the count's false rate is not controlled.";
const BLACK = "This photo's sky is so close to black that its faintest noise is cut off, so some of the points counted may be that noise, not stars.";
const BLACK_RECORD = "On such a sky the detector finds more points on pure noise than its stated rate, so the count's false rate is not controlled.";
const CLIP_EVEN = EVEN.replace("This photo's", "This clip's");
const CLIP_BLACK = BLACK.replace("This photo's", "This clip's");

describe('F1: the legend counts no measured points', () => {
  it('leaves the Observed row out of a field photo with 1,423 measured points and 12 named stars, the named count kept', () => {
    expect(evidenceCounts(field())).toEqual([{ evidenceClass: 'catalog_matched', count: 12, text: '12' }]);
  });

  it('keeps every other row in the approved order, and none when only measured points are left', () => {
    const rows = evidenceCounts(field([...loose('simulated', 2), ...loose('predicted', 45)]));
    expect(rows.map((row) => [row.evidenceClass, row.text])).toEqual([
      ['catalog_matched', '12'],
      ['predicted', '45'],
      ['simulated', '2'],
    ]);
    expect(evidenceCounts({ ...base, findings: finding('observed', 31371) } as ObservationSolution)).toEqual([]);
  });

  it('changes nothing in the record: every measured point stays a finding, observed', () => {
    const solution = field();
    evidenceCounts(solution);
    expect(solution.findings.filter((f) => f.evidenceClass === 'observed')).toHaveLength(1423);
  });
});

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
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
const q = (s: string) => container.querySelector(s);
const show = (session: ObservationSession, phone: boolean, w: number, h: number) =>
  act(() => root.render(createElement(RevealPhoto, { session, onSelectFinding: () => {}, onHome: () => {}, phone, viewportWidthPx: w, viewportHeightPx: h })));

describe('F1 on screen', () => {
  it('draws the laptop legend with the named count and no Observed tag or number', () => {
    show(poseSession(field()), false, 1440, 900);
    const legend = q('[data-testid="reveal-legend"]')!;
    expect([...legend.querySelectorAll('.reveal-legend__row')].map((row) => row.textContent)).toEqual(['12Catalog matched']);
    expect(legend.querySelector('[data-evidence-class="observed"]')).toBeNull();
    expect(legend.textContent).not.toContain('1,423');
  });

  it("draws the phone's named count alone, with no second row when nothing is left in it", () => {
    show(poseSession(field()), true, 390, 844);
    const counts = q('.reveal-phone-counts')!;
    expect(counts.querySelector('.reveal-phone-counts__big')!.textContent).toBe('12Catalog matched');
    expect(counts.querySelector('.reveal-phone-counts__more')).toBeNull();
    expect(counts.querySelector('[data-evidence-class="observed"]')).toBeNull();
    expect(counts.textContent).not.toContain('1,423');
  });

  it("keeps the phone's second row for the classes left in it", () => {
    show(poseSession(field(finding('predicted', 45))), true, 390, 844);
    const more = q('.reveal-phone-counts__more')!;
    expect([...more.querySelectorAll('.reveal-phone-counts__item')].map((item) => item.textContent)).toEqual(['45Predicted']);
  });
});

describe('F2: the no-match line with no number', () => {
  const detected = (n: number | undefined) => ({ ...base, status: 'predicted_only', quality: { ...base.quality!, detectedCandidateCount: n } }) as ObservationSolution;

  it('says the points of light could not be matched, with no count, from six points up', () => {
    for (const n of [6, 40, 1586, 31371]) expect(unmatchedSentence(detected(n))).toBe('The points of light could not be matched to stars.');
    expect(unmatchedSentence(detected(undefined))).toBe('The points of light could not be matched to stars.');
  });

  it('keeps "Too few points of light to match to stars." under six', () => {
    for (const n of [0, 1, 5]) expect(unmatchedSentence(detected(n))).toBe('Too few points of light to match to stars.');
  });

  it("shows the line on the phone's no-match reveal with no number", () => {
    const b = sample('horizon_predicted_only') as ObservationSolution;
    show(poseSession({ ...b, quality: { ...b.quality!, detectedCandidateCount: 1586 } } as ObservationSolution), true, 390, 844);
    const lead = q('[data-testid="reveal-status"] .reveal-status__lead')!;
    expect(lead.textContent).toBe('The points of light could not be matched to stars.');
    expect(q('[data-testid="reveal-status"]')!.textContent).not.toMatch(/1,586|1586/);
  });
});

describe('F5: the count warnings leave the screen and stay in the record', () => {
  const withWarnings = (warnings: string[], kind: 'image' | 'video' = 'image') => {
    const solution = { ...base, warnings } as ObservationSolution;
    return { session: poseSession(solution, kind) as ObservationSession, solution };
  };

  it('shows neither count warning, in either sentence, for a photo or a clip', () => {
    for (const [warnings, kind] of [
      [[`${EVEN} ${EVEN_RECORD}`, `${BLACK} ${BLACK_RECORD}`], 'image'],
      [[EVEN, BLACK], 'image'],
      [[`${CLIP_EVEN} ${EVEN_RECORD}`, `${CLIP_BLACK} ${BLACK_RECORD}`], 'video'],
    ] as const) {
      const { session, solution } = withWarnings([...warnings], kind);
      expect(revealStatus(session).warnings).toEqual([]);
      expect(solution.warnings).toEqual(warnings);
    }
  });

  it('keeps every other warning on screen as before, in its own order', () => {
    const zone = 'The file names no time zone for its capture time. It was read as UTC.';
    const { session } = withWarnings(['First warning.', `${EVEN} ${EVEN_RECORD}`, zone, BLACK, 'Second warning.']);
    expect(revealStatus(session).warnings).toEqual(['First warning.', 'The file names no time zone for its capture time.', 'Second warning.']);
  });

  it('draws no count warning on the laptop reveal', () => {
    const { session } = withWarnings(['First warning.', `${EVEN} ${EVEN_RECORD}`]);
    show(session, false, 1440, 900);
    // card-notes-one: the column's warnings one press away
    act(() => (container.querySelector('[data-testid="status-notes-caret"]') as HTMLButtonElement).click());
    expect(container.textContent).toContain('First warning.');
    expect(container.textContent).not.toContain('points counted');
  });
});

// The lead's rule at the line stamped 17:00 on 29 Nov (on PLATFORM's question for star-count-voice-one): where an answer
// still carries the count of measured points (no star named), it keeps that statement with its Observed tag, since an
// answer carries what it rests on, and the panel draws its line with its tag and its source and no number
describe('the answer panel draws the count of measured points with no number', () => {
  const count = (quantity: 'detected_source_count' | 'matched_star_count', path: string, amount: number) =>
    ({
      subject: { kind: 'solution' },
      quantity,
      value: { kind: 'number', amount, unit: 'count' },
      // A matched count is catalog matched evidence (voice-matched-class-one), the points the solver measured observed
      evidenceClass: quantity === 'matched_star_count' ? 'catalog_matched' : 'observed',
      source: { kind: 'solution_field', path: ['quality', path] },
    }) as unknown as AnswerStatement;

  it("writes the measured points' line as its source alone, however many", () => {
    for (const n of [0, 6, 1586, 31371]) expect(statementLine(count('detected_source_count', 'detectedCandidateCount', n), base)).toBe("this photo's solve");
  });

  it('keeps the number on every other count, the named stars among them', () => {
    expect(statementLine(count('matched_star_count', 'matchedInlierCount', 12), base)).toBe("12 · this photo's solve");
  });
});
