// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ObservationSolution } from '@albedian/contracts';
import { lookEvidenceDescription } from '@albedian/design-system';
import { POSE, poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { LOOK_ICON_PATHS } from '../../look/index.js';
import { RevealPhoto } from '../RevealPhoto.js';
import { isPredictedFigureWarning, isSunPhaseWarning, onScreenWarning } from '../revealStatus.js';

// moon-line-predicted-one (AUDIT-C's evidence sweep of the film's draft nine, verdicts/evidence-sweep-film-nine.md; the
// lead's order of 01:08 on 1 Dec): the Moon's height sentence, the pose refusal MOON_NOT_UP, says where the Moon stood
// at the file's time and place, a figure the ephemeris worked out and never measured on the picture, so predicted
// (AGENTS.md section 1). It was drawn with no tag in the reveal's column, the no-match column and PhoneNoMatch, where
// only the Sun's sentence was tagged. The Predicted tag now stands over it exactly as over the Sun's: the same tag, the
// same pair, the sentence keeping its own look; no second tag in a column that already leads with Predicted. UIUX's
// list (UIUX-warning-tags-NOTE.md, 01:11, taken as given) adds the Sun up by day and the Sun too low, by their starts.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const here = path.dirname(fileURLToPath(import.meta.url));
const pose = fs.readFileSync(path.resolve(here, '../../../../../services/science/pose_estimate.py'), 'utf8');
const sunPose = fs.readFileSync(path.resolve(here, '../../../../../services/science/sun_pose.py'), 'utf8');

/** A pose refusal as pose_estimate.py writes it: "_NOT_LINED_UP + ..." filled from the file's own constants. */
function refusal(name: string): string {
  const notLinedUp = /^_NOT_LINED_UP = "([^"]*)"/m.exec(pose)![1]!;
  const minAlt = Number(/^MIN_MOON_ALT_DEG = ([\d.]+)/m.exec(pose)![1]!);
  const match = new RegExp(`^${name} = \\(?\\s*_NOT_LINED_UP \\+ f?"([^"]*)"`, 'm').exec(pose)!;
  // {MIN_MOON_ALT_DEG:g} as Python's g writes 5.0: 5
  return notLinedUp + match[1]!.replace('{MIN_MOON_ALT_DEG:g}', String(minAlt));
}
const MOON = refusal('MOON_NOT_UP');
/** pose_estimate.py DAYTIME, whole (one sentence). */
const DAYTIME = (() => {
  const notLinedUp = /^_NOT_LINED_UP = "([^"]*)"/m.exec(pose)![1]!;
  const parts = /^DAYTIME = \(\s*_NOT_LINED_UP \+ "([^"]*)"\s*\)/m.exec(pose)!;
  return notLinedUp + parts[1]!;
})();
/** sun_pose.py SUN_LOW as the service writes it, two sentences, the second with its figure. */
const SUN_LOW = (() => {
  const prefix = /^FAMILY_PREFIX = "([^"]*)"/m.exec(sunPose)![1]!;
  const minAlt = Number(/^MIN_SUN_ALT_DEG = ([-\d.]+)/m.exec(sunPose)![1]!);
  const m = /^SUN_LOW = \(\s*FAMILY_PREFIX \+ "([^"]*)"\s*f"([^"]*)"\s*\)/m.exec(sunPose)!;
  return prefix + m[1]! + m[2]!.replace('{MIN_SUN_ALT_DEG:g}', String(minAlt));
})();
/** sun_pose.py's other refusals, whole. */
function sunRefusal(name: string): string {
  const prefix = /^FAMILY_PREFIX = "([^"]*)"/m.exec(sunPose)![1]!;
  const m = new RegExp(`^${name} = \\(?\\s*FAMILY_PREFIX \\+ "([^"]*)"(?:\\s*"([^"]*)")?`, 'm').exec(sunPose)!;
  return prefix + m[1]! + (m[2] ?? '');
}
const SUN = 'The Sun was about 36 degrees below the horizon: night, by the USNO definitions (more than 18 degrees below), when scattered sunlight is fainter than starlight.';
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
});
const q = (selector: string) => container.querySelector(selector);
function show(name: string, warnings: string[], extra: Record<string, unknown> = {}) {
  act(() => {
    root.render(
      createElement(RevealPhoto, {
        session: poseSession({ ...sample(name), warnings } as ObservationSolution),
        onSelectFinding: () => {},
        onHome: () => {},
        viewportWidthPx: 1440,
        viewportHeightPx: 900,
        onShowPredictedSky: () => {},
        ...extra,
      }),
    );
  });
  openWarnings();
}
/** card-notes-one: the solved photo's warnings are one press away; open them as a person would, to read their tags. */
function openWarnings() {
  for (const caret of container.querySelectorAll('[data-testid="status-notes-caret"][aria-expanded="false"]')) act(() => (caret as HTMLButtonElement).click());
}
const predictedTags = (scope: Element) => [...scope.querySelectorAll('.look-tag[data-evidence-class="predicted"]')];
function expectPredictedTag(tag: Element) {
  expect(tag.tagName).toBe('SPAN');
  expect(tag.className).toBe('look-tag look-tag--predicted');
  expect(tag.textContent).toBe('Predicted');
  expect(tag.getAttribute('title')).toBe(lookEvidenceDescription('predicted'));
}
function expectSentence(row: Element, words: string) {
  expect(row.textContent).toBe(words);
  expect(row.querySelector('svg.look-i path')!.getAttribute('d')).toBe(LOOK_ICON_PATHS.info);
  expect(row.querySelector('[data-evidence-class]')).toBeNull();
}

describe('the warnings that hold a body\'s place worked out by the ephemeris are told by their starts', () => {
  it('tells the Moon\'s height, the Sun up by day and the Sun too low, as the services write them and as the screen shows them', () => {
    expect(MOON).toBe('The sky is not lined up over the picture: the Moon was not more than 5 degrees above the horizon, too low to line it up with.');
    expect(DAYTIME).toBe("The sky is not lined up over the picture: the Sun was above the horizon at the frame's moment, and by day a bright spot may be the Sun.");
    expect(SUN_LOW.startsWith("The sky is not lined up over the picture: the Sun was too low at the photo's time to line it up with. It was not more than ")).toBe(true);
    for (const warning of [MOON, DAYTIME, SUN_LOW]) {
      expect(isPredictedFigureWarning(warning), warning).toBe(true);
      expect(isPredictedFigureWarning(onScreenWarning(warning)), warning).toBe(true);
    }
    // On screen the Sun too low is its first sentence alone
    expect(onScreenWarning(SUN_LOW)).toBe("The sky is not lined up over the picture: the Sun was too low at the photo's time to line it up with.");
    // The Moon's threshold read as any number the file may set
    expect(isPredictedFigureWarning(MOON.replace('5 degrees', '7.5 degrees'))).toBe(true);
    // The Sun's band sentence is still told as before, and these are not band sentences
    expect(isPredictedFigureWarning(SUN)).toBe(true);
    for (const warning of [MOON, DAYTIME, SUN_LOW]) expect(isSunPhaseWarning(warning)).toBe(false);
  });

  it("tells none of the pose files' other refusals so, nor the two that compare the picture with the prediction, nor a near miss", () => {
    for (const other of [refusal('NO_PROFILE'), refusal('MIRRORED'), refusal('NO_FRAMES'), sunRefusal('SUN_MIRRORED'), sunRefusal('NO_FOCAL'), sunRefusal('NO_SUN')]) {
      expect(other.startsWith('The sky is not lined up over the picture: '), other).toBe(true);
      expect(isPredictedFigureWarning(other), other).toBe(false);
    }
    for (const near of [
      ` ${MOON}`,
      'The sky is not lined up over the picture: the Moon was not found in the frame.',
      'The Moon was not more than 5 degrees above the horizon.',
      // The camera's clock and the skyline: a measured half beside the predicted one (UIUX: no tag)
      'The Sun stands about 12 degrees above the skyline in the picture, but was 20 degrees up at the recorded time.',
      OTHER,
    ])
      expect(isPredictedFigureWarning(near), near).toBe(false);
  });
});

describe("the Predicted tag over the Moon's height sentence", () => {
  it('stands directly over it in the calibrated column, as over the Sun\'s, the other warnings untagged', () => {
    show('plate_calibrated', [OTHER, MOON, SUN]);
    const status = q('[data-testid="reveal-status"]')!;
    const tags = predictedTags(status);
    expect(tags).toHaveLength(2);
    // card-notes-one: open, the warnings are the list after the hairline, each tagged item a tag over its sentence's row
    const items = [...status.querySelectorAll('ul.reveal-status__warns > li')];
    expect(items.map((li) => li.className)).toEqual(['', 'is-predicted', 'is-predicted']);
    for (const item of items.slice(1)) {
      expect(item.children).toHaveLength(2);
      expectPredictedTag(item.firstElementChild!);
      expect(item.lastElementChild!.className).toBe('reveal-status__warns-line');
    }
    expectSentence(items[1]!.lastElementChild!, MOON);
    // Every warning in its order and words; the other one stands alone, untagged
    expect(items.map((li) => li.textContent)).toEqual([OTHER, `Predicted${MOON}`, `Predicted${SUN}`]);
  });

  it('stands over it in the no-match column, its item tagged as the Sun\'s is', () => {
    show('horizon_predicted_only', [OTHER, MOON, SUN]);
    const status = q('.reveal-status.is-unmatched')!;
    const items = [...status.querySelectorAll('ul.reveal-status__warns > li')];
    expect(items.map((li) => li.className)).toEqual(['', 'is-predicted', 'is-predicted']);
    const moon = items[1]!;
    expectPredictedTag(moon.firstElementChild!);
    expect(moon.lastElementChild!.className).toBe('reveal-status__warns-line');
    expectSentence(moon.lastElementChild!, MOON);
    expect(predictedTags(status)).toHaveLength(2);
  });

  it('stands over the Sun up by day and the Sun too low in the no-match column, the latter as its first sentence', () => {
    show('horizon_predicted_only', [DAYTIME, OTHER, SUN_LOW]);
    const status = q('.reveal-status.is-unmatched')!;
    const items = [...status.querySelectorAll('ul.reveal-status__warns > li')];
    expect(items.map((li) => li.className)).toEqual(['is-predicted', '', 'is-predicted']);
    expectSentence(items[0]!.lastElementChild!, DAYTIME);
    expectSentence(items[2]!.lastElementChild!, onScreenWarning(SUN_LOW));
    for (const i of [0, 2]) expectPredictedTag(items[i]!.firstElementChild!);
  });

  it("stands over it in the phone's no-match list", () => {
    show('horizon_predicted_only', [MOON, OTHER], { phone: true, viewportWidthPx: 390, viewportHeightPx: 844 });
    const status = q('[data-testid="reveal-phone-scroll"] [data-testid="reveal-status"]')!;
    const items = [...status.querySelectorAll('ul.reveal-status__warns > li')];
    expect(items.map((li) => li.className)).toEqual(['is-predicted', '']);
    expectPredictedTag(items[0]!.firstElementChild!);
    expectSentence(items[0]!.lastElementChild!, MOON);
    expectSentence(items[1]!, OTHER);
  });

  it('draws no second tag in a column that already leads with the Predicted tag: the estimate', () => {
    act(() => {
      root.render(
        createElement(RevealPhoto, {
          session: poseSession({ ...POSE, warnings: [...(POSE.warnings ?? []), MOON] } as ObservationSolution),
          onSelectFinding: () => {},
          onHome: () => {},
          viewportWidthPx: 1440,
          viewportHeightPx: 900,
          onShowPredictedSky: () => {},
        }),
      );
    });
    openWarnings();
    const status = q('[data-testid="reveal-status"]')!;
    expect(status.firstElementChild!.getAttribute('data-evidence-class')).toBe('predicted');
    expect(predictedTags(status)).toHaveLength(1);
    expect([...status.querySelectorAll('ul.reveal-status__warns > li')].map((w) => w.textContent)).toContain(MOON);
    expect(q('ul.reveal-status__warns > li.is-predicted')).toBeNull();
  });
});
