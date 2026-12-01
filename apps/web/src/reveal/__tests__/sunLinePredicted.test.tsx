// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import postcss from 'postcss';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ObservationSession, ObservationSolution } from '@albedian/contracts';
import { lookEvidenceDescription } from '@albedian/design-system';
import { POSE, poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { LOOK_ICON_PATHS } from '../../look/index.js';
import { RevealPhoto } from '../RevealPhoto.js';
import { isSunPhaseWarning } from '../revealStatus.js';

// sun-line-predicted-one (AUDIT-C's evidence sweep of c875489c2, miss one; the lead's order of 04:32 on 30 Nov): the
// Sun's sentence is a figure the ephemeris computed from the photo's time and place (services/science/predicted_sky.py
// sky_phase), so predicted (AGENTS.md section 1). Wherever the reveal draws it, the Predicted tag stands directly over
// it, drawn as every tag on the reveal is (EvidenceTag), and the sentence keeps its own look: its info icon, its words.
// A column that already leads with the Predicted tag (the estimate; the refused alignment) draws no second one.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.resolve(here, '../../styles/reveal.css'), 'utf8');
const science = fs.readFileSync(path.resolve(here, '../../../../../services/science/predicted_sky.py'), 'utf8');

// sky_phase's five bands as it writes them (predicted_sky.py), with a whole degree in the singular and the horizon case
const SUN = {
  night:
    'The Sun was about 23 degrees below the horizon: night, by the USNO definitions (more than 18 degrees below), when scattered sunlight is fainter than starlight.',
  astronomical:
    'The Sun was about 15 degrees below the horizon: astronomical twilight, by the USNO definitions (12 to 18 degrees below), when scattered sunlight is not yet fainter than starlight.',
  nautical: 'The Sun was about 9 degrees below the horizon: nautical twilight, by the USNO definitions (6 to 12 degrees below), when the horizon can still be seen.',
  civil:
    'The Sun was about 1 degree below the horizon: civil twilight, by the USNO definitions (its centre 50 arcminutes to 6 degrees below), when sunlight scattered in the upper atmosphere still lights the sky.',
  day: 'The Sun was up, about 30 degrees above the horizon: daytime, by the USNO definitions, so the stars listed were above the horizon but outshone by daylight.',
  horizon:
    'The Sun was on the horizon, rising or setting: daytime, by the USNO definitions, so the stars listed were above the horizon but outshone by daylight.',
  // UIUX-judge-walk-NOTE.md C3 (proposed): the definitions named in full
  renamed:
    "The Sun was about 23 degrees below the horizon: night, by the US Naval Observatory's definitions (more than 18 degrees below), when scattered sunlight is fainter than starlight.",
};
const OTHER = 'A possible match was found, but the stars held back to check it did not land where it put them, so it was not kept.';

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
  delete document.documentElement.dataset.phoneScroll;
  document.documentElement.style.removeProperty('--phone-scroll');
});
const q = (selector: string) => container.querySelector(selector);
function show(session: ObservationSession, extra: Record<string, unknown> = {}) {
  act(() => {
    root.render(createElement(RevealPhoto, { session, onSelectFinding: () => {}, onHome: () => {}, viewportWidthPx: 1440, viewportHeightPx: 900, onShowPredictedSky: () => {}, ...extra }));
  });
  openWarnings();
}
/** card-notes-one: the solved photo's warnings are one press away; open them as a person would, to read the Sun's tag. */
function openWarnings() {
  for (const caret of container.querySelectorAll('[data-testid="status-notes-caret"][aria-expanded="false"]')) act(() => (caret as HTMLButtonElement).click());
}
const withWarnings = (name: string, warnings: string[]) => poseSession({ ...sample(name), warnings } as ObservationSolution);
// The tag itself (its glyph inside carries the class too)
const predictedTags = (scope: Element) => [...scope.querySelectorAll('.look-tag[data-evidence-class="predicted"]')];

/** The Predicted tag exactly as EvidenceTag draws it everywhere on the reveal: its class, its glyph, its word, its title. */
function expectPredictedTag(tag: Element) {
  expect(tag.tagName).toBe('SPAN');
  expect(tag.className).toBe('look-tag look-tag--predicted');
  expect(tag.textContent).toBe('Predicted');
  expect(tag.getAttribute('title')).toBe(lookEvidenceDescription('predicted'));
  expect(tag.querySelector('svg')).not.toBeNull();
}

/** The sentence keeps its own look: the info icon, then its words whole. */
function expectSentence(row: Element, words: string) {
  expect(row.textContent).toBe(words);
  expect(row.querySelector('svg.look-i path')!.getAttribute('d')).toBe(LOOK_ICON_PATHS.info);
  expect(row.querySelector('[data-evidence-class]')).toBeNull();
}

function declarationsOf(selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  let rules = 0;
  postcss.parse(css).walkRules((rule) => {
    if (rule.selector.replace(/\s+/g, ' ') !== selector || rule.parent?.type !== 'root') return;
    rules += 1;
    rule.walkDecls((decl) => {
      found[decl.prop] = decl.value.replace(/\s+/g, ' ');
    });
  });
  expect(rules, selector).toBe(1);
  return found;
}

describe("the Sun's sentence is told apart by its own words", () => {
  it("knows each of sky_phase's bands, the singular degree and the horizon", () => {
    for (const sentence of Object.values(SUN)) expect(isSunPhaseWarning(sentence), sentence).toBe(true);
  });

  it('tells no other warning so, the Sun refusals and the clock check among them', () => {
    for (const other of [
      OTHER,
      'The sky is not lined up over the picture: the Sun was too low at the photo\'s time to line it up with.',
      'The Sun stands about 12 degrees above the skyline in the picture, but was 20 degrees up at the recorded time.',
      'The Sun was not found in this photo\'s sky.',
      'The Moon was about 40 percent lit: night, by the USNO definitions.',
      'The Sun was about 23 degrees below the horizon: dusk, by the USNO definitions.',
      'The Sun was about 23 degrees below the horizon: night by the USNO definitions.',
      ` ${SUN.night}`,
    ])
      expect(isSunPhaseWarning(other), other).toBe(false);
  });

  it("matches every Sun sentence the science service writes (predicted_sky.py, read as source)", () => {
    const lines = science.split('\n').filter((line) => line.includes('f"The Sun was '));
    expect(lines.length).toBe(5);
    // Each f-string's opening, its place filled as sky_phase fills it
    for (const line of lines) {
      const opening = line.slice(line.indexOf('f"') + 2).replace(/\{(where|below)\}/, 'about 5 degrees below the horizon');
      expect(isSunPhaseWarning(opening), line).toBe(true);
    }
  });
});

describe('the Predicted tag over the Sun sentence on the laptop', () => {
  it('stands directly over it in the calibrated column, the other warnings and the counts untagged', () => {
    show(withWarnings('plate_calibrated', [OTHER, SUN.night]));
    const status = q('[data-testid="reveal-status"]')!;
    const tags = predictedTags(status);
    expect(tags).toHaveLength(1);
    expectPredictedTag(tags[0]!);
    // card-notes-one: open, the warnings are the list after the hairline, as the no-match column's: the Sun's item a
    // tag over its sentence's row
    const items = [...status.querySelectorAll('ul.reveal-status__warns > li')];
    // Every warning stays in its order and words; only the Sun's carries a tag
    expect(items.map((li) => li.textContent)).toEqual([OTHER, `Predicted${SUN.night}`]);
    expect(items[0]!.className).toBe('');
    expect(items[1]!.className).toBe('is-predicted');
    expect(items[1]!.firstElementChild).toBe(tags[0]);
    const line = items[1]!.lastElementChild!;
    expect(line.className).toBe('reveal-status__warns-line');
    expectSentence(line, SUN.night);
    // The column's own lead is unchanged: no tag before the calibrated lines
    expect(status.firstElementChild!.className).toBe('reveal-status__line');
  });

  it('stands over each band wherever it falls among the warnings', () => {
    show(withWarnings('plate_calibrated', [SUN.civil, OTHER]));
    const items = [...q('ul.reveal-status__warns')!.children];
    expect(items[0]!.className).toBe('is-predicted');
    expectSentence(items[0]!.lastElementChild!, SUN.civil);
    expect(items[1]!.textContent).toBe(OTHER);
  });

  it('draws no tag where no Sun sentence is', () => {
    show(withWarnings('plate_calibrated', [OTHER]));
    expect(predictedTags(q('[data-testid="reveal-status"]')!)).toHaveLength(0);
    expect(q('.reveal-status__warning-tagged')).toBeNull();
  });

  it('stands over it in the no-match column, its item first in the list after the hairline', () => {
    show(withWarnings('horizon_predicted_only', [OTHER, SUN.night]));
    const status = q('.reveal-status.is-unmatched')!;
    expect(status.firstElementChild!.className).toBe('reveal-status__lead');
    const tags = predictedTags(status);
    expect(tags).toHaveLength(1);
    expectPredictedTag(tags[0]!);
    const items = [...status.querySelectorAll('ul.reveal-status__warns > li')];
    expect(items.map((li) => li.textContent)).toEqual([OTHER, `Predicted${SUN.night}`]);
    expect(items[0]!.className).toBe('');
    const sunItem = items[1]!;
    expect(sunItem.className).toBe('is-predicted');
    expect(sunItem.firstElementChild).toBe(tags[0]);
    const line = sunItem.lastElementChild!;
    expect(line.className).toBe('reveal-status__warns-line');
    expectSentence(line, SUN.night);
  });

  it("tags the fixture's own Sun sentence as the science service wrote it", () => {
    show(poseSession(sample('horizon_predicted_only')));
    const item = q('ul.reveal-status__warns > li.is-predicted')!;
    expect(isSunPhaseWarning(item.lastElementChild!.textContent!)).toBe(true);
    expectPredictedTag(item.firstElementChild!);
  });

  it('draws no second tag in a column that already leads with the Predicted tag: the estimate', () => {
    const session = poseSession({ ...POSE, warnings: [...(POSE.warnings ?? []), SUN.night] } as ObservationSolution);
    show(session);
    const status = q('[data-testid="reveal-status"]')!;
    expect(status.firstElementChild!.getAttribute('data-evidence-class')).toBe('predicted');
    expect(predictedTags(status)).toHaveLength(1);
    expect([...status.querySelectorAll('ul.reveal-status__warns > li')].map((w) => w.textContent)).toContain(SUN.night);
    expect(q('ul.reveal-status__warns > li.is-predicted')).toBeNull();
  });

  it('draws no second tag in a column that already leads with the Predicted tag: the refused alignment', () => {
    const plain = withWarnings('horizon_predicted_only', [SUN.night]);
    const session = {
      ...plain,
      sourceAsset: { ...plain.sourceAsset!, width: 3024, height: 4032, displayOrientation: undefined, cameraMetadata: { focalLength35mmMm: 26 } },
    } as ObservationSession;
    const kept = { sha256: session.sourceAsset!.sha256, pose: { azDeg: 120, altDeg: 40, rollDeg: 10, fovXDeg: 45, aspect: 4 / 3 }, from: { kind: 'brightest' as const, name: 'Fomalhaut' } };
    show(session, { alignedFrom: kept });
    const status = q('.reveal-status.is-unmatched')!;
    expect(status.firstElementChild!.getAttribute('data-evidence-class')).toBe('predicted');
    expect(predictedTags(status)).toHaveLength(1);
    const item = status.querySelector('ul.reveal-status__warns > li')!;
    expect(item.className).toBe('');
    expectSentence(item, SUN.night);
  });
});

describe('the Predicted tag over the Sun sentence on the phone', () => {
  it("stands over it in the phone's no-match list", () => {
    act(() => {
      root.render(
        createElement(RevealPhoto, {
          session: withWarnings('horizon_predicted_only', [SUN.night, OTHER]),
          onSelectFinding: () => {},
          onHome: () => {},
          phone: true,
          viewportWidthPx: 390,
          viewportHeightPx: 844,
          onShowPredictedSky: () => {},
        }),
      );
    });
    openWarnings();
    const status = q('[data-testid="reveal-phone-scroll"] [data-testid="reveal-status"]')!;
    const tags = predictedTags(status);
    expect(tags).toHaveLength(1);
    expectPredictedTag(tags[0]!);
    const items = [...status.querySelectorAll('ul.reveal-status__warns > li')];
    expect(items.map((li) => li.className)).toEqual(['is-predicted', '']);
    expect(items[0]!.firstElementChild).toBe(tags[0]);
    expectSentence(items[0]!.lastElementChild!, SUN.night);
    expectSentence(items[1]!, OTHER);
  });
});

// UIUX-sun-line-tag-NOTE.md (RULED 05:50): the tag's top 18 px under whatever is above it in the column, or at the
// hairline's own 16 px when it is the list's first item; 12 px under the tag, the sentence exactly as today
describe("the pair's layout is the reveal's own tag over its sentence", () => {
  const px = (value: string) => Number(value.replace(/px$/, ''));
  it('stands the tag 18 px under the line or warning above it in the column, the sentence 12 px under the tag', () => {
    expect(declarationsOf('.reveal-status .look-tag')).toEqual({ 'margin-bottom': '12px' });
    expect(declarationsOf('.reveal-status__warning')['margin']).toBe('12px 0 0');
    expect(declarationsOf('.reveal-status__line')).toEqual({ margin: '0' });
    expect(declarationsOf('.reveal-status__warning-tagged')).toEqual({ margin: '18px 0 0' });
    expect(declarationsOf('.reveal-status__warning-tagged .reveal-status__warning')).toEqual({ 'margin-top': '0' });
  });

  it("stands it 18 px under the item above in the list (the list's gap and the item's own margin), at the hairline's 16 px when first", () => {
    const list = declarationsOf('.reveal-status__warns');
    const li = declarationsOf('.reveal-status__warns li');
    const tagged = declarationsOf('.reveal-status__warns li.is-predicted');
    expect(tagged).toEqual({ display: 'block', 'margin-top': '9px' });
    expect(px(list.gap!) + px(tagged['margin-top']!)).toBe(18);
    expect(declarationsOf('.reveal-status__warns li.is-predicted:first-child')).toEqual({ 'margin-top': '0' });
    expect(list.padding).toBe('16px 0 0');
    expect(declarationsOf('.reveal-status__warns-line')).toEqual({ display: li.display, gap: li.gap });
  });
});
