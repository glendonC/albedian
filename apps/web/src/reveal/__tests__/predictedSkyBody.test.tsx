// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import postcss from 'postcss';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CelestialFinding, ObservationSession, ObservationSolution } from '@albedian/contracts';
import { dispatchAlbedianAction } from '@albedian/observation';
import { POSE, poseSession, sample } from '../../components/__tests__/poseSessions.js';
import type { CameraSkyPose } from '../../spatial/cosmosRenderer.js';
import { startPose } from '../alignPose.js';
import { PREDICTED_SKY_OPEN_ACROSS_DEG, PREDICTED_SKY_OPEN_ALT_DEG, predictedSkyStart, predictedSkyWords } from '../predictedSky.js';
import { placeSkyMarks, predictedSkyMarks, SKY_NAMED_RING_PX } from '../predictedSkyMarks.js';
import { PredictedSkyScreen } from '../PredictedSkyScreen.js';

// predicted-sky-faces-body-one (LEAD ANSWER 13:17 on 1 Dec; UIUX-predsky-body-READY.md): a Moon photo's predicted sky
// faced away from the Moon and never named it (rp-c-03), a day photo's showed a starry night with no Sun and no word
// of daylight (rp-c-09). With no heading in the file the sky opens facing the Moon when it is up, else the Sun when it
// is up, else as today; Line it up yourself starts as today. The Sun, the Moon and the four bright planets carry D33's
// predicted ring and their own names, placed before every star; Uranus never. On a day or civil twilight photo the
// column's own sentence for it stands under the heading. A body reaches the web as the solve writes it
// (services/science/predicted_sky.py): predicted, titled by its plain name, with no catalog reference and so no magnitude.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.resolve(here, '../../styles/reveal.css'), 'utf8');
const template = POSE.findings.find((f) => f.id.startsWith('finding-predicted-star-'))!;

interface Place {
  id: string;
  title: string;
  alt: number;
  az: number;
  /** A star's magnitude; none for a body, as the solve writes one. */
  mag?: number;
}
const finding = (t: Place, raDeg = 10, decDeg = -80): CelestialFinding =>
  ({
    ...template,
    id: t.id,
    title: t.title,
    skyPosition: { ...template.skyPosition!, raDeg, decDeg, altDeg: t.alt, azDeg: t.az },
    catalogRef: t.mag === undefined ? undefined : { ...template.catalogRef!, objectType: 'star', apparentMagnitude: t.mag, commonName: t.title },
  }) as CelestialFinding;

/** The pose sample with these findings and warnings, opened into its predicted sky. */
function skyOf(places: Place[], warnings: string[] = []): ObservationSession {
  const base = poseSession(sample('horizon_predicted_only'));
  const session = { ...base, observationSolution: { ...base.observationSolution!, findings: places.map((p) => finding(p)), warnings } as ObservationSolution } as ObservationSession;
  return dispatchAlbedianAction(session, { type: 'sky.show', requestId: 'test-sky-show', expectedViewRevision: session.viewRevision, mode: 'predicted', observationSolutionId: session.observationSolution!.id }).session;
}

const CAPELLA: Place = { id: 'finding-predicted-star-hip-24608', title: 'Capella', alt: 30, az: 300, mag: 0.08 };
const MOON_UP: Place = { id: 'finding-predicted-moon', title: 'Moon', alt: 4.7, az: 125 };
const SUN_UP: Place = { id: 'finding-predicted-sun', title: 'Sun', alt: 10.3, az: 286 };

describe('predicted-sky-faces-body-one: where the predicted sky opens', () => {
  it('faces the Moon when it is up: on the laptop at the open height and field as today', () => {
    const session = skyOf([CAPELLA, MOON_UP]);
    expect(predictedSkyStart(session, false)).toEqual({ azDeg: 125, altDeg: PREDICTED_SKY_OPEN_ALT_DEG.laptop, acrossDeg: PREDICTED_SKY_OPEN_ACROSS_DEG.laptop });
  });

  // The lead's ruling at 14:00 on 1 Dec (WEB-UX-predsky-body-phone-QUESTION.md): at the phone's 26 degrees a body lower
  // than about 12 degrees stood under the status column and was not drawn (rp-c-03's Moon at 4.7, rp-c-09's Sun at 10.3),
  // so facing a body the phone opens with it above the column. At the body's own height (the middle of the window) the day
  // sentence's taller column still covered the Sun, and a shorter window covers the middle; so the body stands a quarter
  // of the way down the window, upright or sideways, the horizon under it and the ground D33 draws below that
  const across = PREDICTED_SKY_OPEN_ACROSS_DEG.phone;
  /** Where a body straight ahead stands, from the window's top, in a window this size opened at this height. */
  const yOf = (bodyAltDeg: number, openAltDeg: number, w: number, h: number) => {
    const R = Math.PI / 180;
    const tanHalfHigh = Math.tan((across / 2) * R) * (h / w);
    return (h / 2) * (1 - Math.tan((bodyAltDeg - openAltDeg) * R) / tanHalfHigh);
  };
  it('on the phone opens with the faced body a quarter of the way down the window, upright or sideways, at any height', () => {
    for (const [w, h] of [[390, 844], [390, 740], [390, 637], [844, 390]] as const) {
      for (const body of [MOON_UP, SUN_UP, { ...MOON_UP, alt: 61 }]) {
        const start = predictedSkyStart(skyOf([CAPELLA, body]), true, { widthPx: w, heightPx: h })!;
        expect(start.azDeg, `${body.title} ${w}x${h}`).toBe(body.az);
        expect(start.acrossDeg).toBe(across);
        expect(yOf(body.alt, start.altDeg, w, h), `${body.title} ${w}x${h}`).toBeCloseTo(h / 4, 6);
      }
    }
    // With no window given, the design's 390 by 844
    expect(predictedSkyStart(skyOf([CAPELLA, MOON_UP]), true)).toEqual(predictedSkyStart(skyOf([CAPELLA, MOON_UP]), true, { widthPx: 390, heightPx: 844 }));
  });

  it('on the phone facing a star opens at 26 degrees as today, and the laptop keeps its open height whatever the body', () => {
    expect(predictedSkyStart(skyOf([CAPELLA, { ...MOON_UP, alt: -3 }]), true, { widthPx: 390, heightPx: 844 })).toEqual({ azDeg: 300, altDeg: PREDICTED_SKY_OPEN_ALT_DEG.phone, acrossDeg: across });
    expect(predictedSkyStart(skyOf([CAPELLA, SUN_UP]), false, { widthPx: 1512, heightPx: 900 })!.altDeg).toBe(PREDICTED_SKY_OPEN_ALT_DEG.laptop);
  });

  it('faces the Sun when the Moon is not up and the Sun is, and the Moon when both are', () => {
    expect(predictedSkyStart(skyOf([CAPELLA, { ...MOON_UP, alt: -3 }, SUN_UP]), false)!.azDeg).toBe(286);
    expect(predictedSkyStart(skyOf([CAPELLA, SUN_UP]), false)!.azDeg).toBe(286);
    expect(predictedSkyStart(skyOf([CAPELLA, SUN_UP, MOON_UP]), false)!.azDeg).toBe(125);
  });

  it('opens as today, on the brightest star, with neither up; a planet is never faced', () => {
    expect(predictedSkyStart(skyOf([CAPELLA, { ...MOON_UP, alt: -3 }, { ...SUN_UP, alt: -20 }]), false)!.azDeg).toBe(300);
    expect(predictedSkyStart(skyOf([CAPELLA, { id: 'finding-predicted-venus', title: 'Venus', alt: 20, az: 200 }]), false)!.azDeg).toBe(300);
  });

  it('faces only a predicted body: a matched finding titled Moon is not one', () => {
    const matched = { ...finding(MOON_UP), evidenceClass: 'catalog_matched' } as CelestialFinding;
    const session = skyOf([CAPELLA]);
    const withMatched = { ...session, observationSolution: { ...session.observationSolution!, findings: [...session.observationSolution!.findings, matched] } } as ObservationSession;
    expect(predictedSkyStart(withMatched, false)!.azDeg).toBe(300);
  });

  it('leaves Line it up yourself starting as today, from the brightest star, with the Moon or the Sun up', () => {
    expect(startPose(skyOf([CAPELLA, MOON_UP]))!.from).toMatchObject({ kind: 'brightest', name: 'Capella' });
    expect(startPose(skyOf([CAPELLA, MOON_UP]))!.pose.azDeg).toBe(300);
    expect(startPose(skyOf([CAPELLA, SUN_UP]))!.pose.azDeg).toBe(300);
  });
});

describe("predicted-sky-faces-body-one: a body's mark", () => {
  const W = 1440;
  const H = 900;
  // The camera at the identity looks along ICRS -z, the south celestial pole (as predictedSkyMarks.test.tsx has it)
  const POLE: CameraSkyPose = { cameraWorldQuaternion: [0, 0, 0, 1], icrsWorldQuaternion: [0, 0, 0, 1], fovDeg: 60, aspect: W / H, limitingMagnitude: 6 };
  const solution = (findings: CelestialFinding[]): ObservationSolution => ({ ...POSE, findings });
  const body = (title: string, decDeg: number, raDeg = 10) => finding({ id: `finding-predicted-${title.toLowerCase()}`, title, alt: 20, az: 100 }, raDeg, decDeg);
  const star = (title: string, mag: number, decDeg: number, raDeg = 10) => finding({ id: `finding-predicted-star-${title.toLowerCase()}`, title, alt: 20, az: 100, mag }, raDeg, decDeg);

  it('rings and names the Sun, the Moon, Venus, Mars, Jupiter and Saturn by their own names, at the named ring; never Uranus', () => {
    // Round the pole, 10 degrees from it and 51 degrees apart in right ascension, so no two names meet
    const bodies = ['Uranus', 'Saturn', 'Moon', 'Mars', 'Sun', 'Venus', 'Jupiter'].map((title, i) => body(title, -80, i * 51.4));
    const marks = predictedSkyMarks(solution(bodies), POLE, W, H);
    expect(marks.map((m) => m.name).sort()).toEqual(['Jupiter', 'Mars', 'Moon', 'Saturn', 'Sun', 'Venus']);
    for (const mark of marks) expect(mark.r).toBe(SKY_NAMED_RING_PX);
  });

  it('places the bodies before every star, however bright, the Sun and the Moon first', () => {
    const marks = predictedSkyMarks(solution([star('Sirius', -1.46, -85), body('Jupiter', -80), body('Moon', -86, 180), star('Canopus', -0.74, -82, 180)]), POLE, W, H);
    expect(marks.map((m) => m.name)).toEqual(['Moon', 'Jupiter', 'Sirius', 'Canopus']);
  });

  it("keeps the Moon's name on its side over a star ring there, on the sky as drawn", () => {
    // The Moon where the pole's circle puts it furthest right; a star 2 degrees further from the pole lies about 30 px
    // right of it, its ring inside the Moon's name box
    const xOf = (raDeg: number) => predictedSkyMarks(solution([body('Moon', -80, raDeg)]), POLE, W, H)[0]?.xPx ?? -Infinity;
    const ra = Array.from({ length: 72 }, (_, i) => i * 5).reduce((best, r) => (xOf(r) > xOf(best) ? r : best), 0);
    const marks = predictedSkyMarks(solution([body('Moon', -80, ra), star('Faint', 3, -78, ra)]), POLE, W, H);
    const [moon, faint] = marks;
    expect(faint!.xPx - moon!.xPx).toBeGreaterThan(SKY_NAMED_RING_PX + 4);
    expect(faint!.xPx - moon!.xPx).toBeLessThan(SKY_NAMED_RING_PX + 4 + 'Moon'.length * 13 * 0.56);
    expect(Math.abs(faint!.yPx - moon!.yPx)).toBeLessThan(6);
    expect(moon).toMatchObject({ name: 'Moon', nameOnLeft: false });
  });

  it('takes a planet that carries a catalog reference by its magnitude: 3.2 or brighter only', () => {
    const planet = (title: string, magnitude: number) =>
      ({ ...body(title, -84), catalogRef: { ...template.catalogRef!, objectType: 'planet', apparentMagnitude: magnitude, commonName: title } }) as CelestialFinding;
    expect(predictedSkyMarks(solution([planet('Neptune', 7.8)]), POLE, W, H)).toEqual([]);
    expect(predictedSkyMarks(solution([planet('Mercury', -0.4)]), POLE, W, H).map((m) => m.name)).toEqual(['Mercury']);
  });

  it("keeps a body's name on its side over a star's ring there: it yields only to the screen's keep-clear places", () => {
    // A star ring 30 px right of the Moon lies in its name's box; the Moon's name stays right, the star's ring stays drawn
    const marks = placeSkyMarks([{ id: 'moon', name: 'Moon', xPx: 600, yPx: 400, body: true }, { id: 'star', name: null, xPx: 630, yPx: 400 }], W, H, 13);
    expect(marks.map((m) => [m.id, m.name, m.nameOnLeft])).toEqual([['moon', 'Moon', false], ['star', null, false]]);
    // A star's name in the same place gives way, as before
    const starFirst = placeSkyMarks([{ id: 'a', name: 'Altair', xPx: 600, yPx: 400 }, { id: 'b', name: null, xPx: 630, yPx: 400 }], W, H, 13);
    expect(starFirst[0]).toMatchObject({ name: 'Altair', nameOnLeft: true });
    // Under the status column a body has no ring and no name, as a star
    const status = { x0: 36, x1: 336, y0: 70, y1: 304 };
    expect(placeSkyMarks([{ id: 'moon', name: 'Moon', xPx: 120, yPx: 180, body: true }], W, H, 13, [status])).toEqual([]);
    // Beside the column its name does not cross into it: right of the column's edge it goes right, or is not drawn
    const hemmed = placeSkyMarks([{ id: 'moon', name: 'Moon', xPx: 360, yPx: 260, body: true }, { id: 'b', name: null, xPx: 385, yPx: 260 }], W, H, 13, [status]);
    expect(hemmed[0]).toMatchObject({ id: 'moon', name: 'Moon', nameOnLeft: false });
  });
});

describe("predicted-sky-faces-body-one: a day photo's words", () => {
  const DAY = "The Sun was up, about 10 degrees above the horizon: daytime, by the US Naval Observatory's definitions, so any stars above the horizon were outshone by daylight.";
  const CIVIL =
    "The Sun was about 3 degrees below the horizon: civil twilight, by the US Naval Observatory's definitions (its centre 50 arcminutes to 6 degrees below), when sunlight scattered in the upper atmosphere still lights the sky.";
  const NAUTICAL = "The Sun was about 9 degrees below the horizon: nautical twilight, by the US Naval Observatory's definitions (6 to 12 degrees below), when the horizon is still visible.";
  const NIGHT = "The Sun was about 51 degrees below the horizon: night, by the US Naval Observatory's definitions (more than 18 degrees below), when scattered sunlight is fainter than starlight.";

  it("takes the column's own sentence word for word for a day or civil twilight, and none for the darker phases", () => {
    expect(predictedSkyWords(skyOf([CAPELLA], [DAY])).phase).toBe(DAY);
    expect(predictedSkyWords(skyOf([CAPELLA], [CIVIL])).phase).toBe(CIVIL);
    expect(predictedSkyWords(skyOf([CAPELLA], [NAUTICAL])).phase).toBeNull();
    expect(predictedSkyWords(skyOf([CAPELLA], [NIGHT])).phase).toBeNull();
    expect(predictedSkyWords(skyOf([CAPELLA])).phase).toBeNull();
  });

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
  const show = (session: ObservationSession, phone = false) => act(() => root.render(createElement(PredictedSkyScreen, { session, onHome: () => {}, phone })));
  const lines = () => [...container.querySelectorAll('.predsky-status > p')].map((p) => [p.className, p.textContent]);

  it('stands the sentence directly under the heading, the disclosure after it, under the one Predicted tag, laptop and phone', () => {
    for (const phone of [false, true]) {
      show(skyOf([CAPELLA, SUN_UP], [DAY]), phone);
      const shown = lines();
      expect(shown.slice(0, 3).map(([cls]) => cls)).toEqual(['predsky-status__lead', 'predsky-status__phase', 'predsky-status__note']);
      expect(shown[1]![1]).toBe(DAY);
      expect([...container.querySelectorAll('.predsky-status .look-tag')].map((t) => t.getAttribute('data-evidence-class'))).toEqual(['predicted', 'simulated']);
    }
  });

  // AUDIT-C's verdict on the first commit (its one survivor): in the phone's card state the status shows only the two
  // tags and the Milky Way line, so the day sentence leaves with the heading and the disclosure, as they do
  it("leaves the sentence out with the heading in the phone's card state, a star's card open", () => {
    const session = skyOf([CAPELLA, SUN_UP], [DAY]);
    show({ ...session, selectedFindingId: CAPELLA.id }, true);
    expect(container.querySelector('.predsky .reveal-card')).not.toBeNull();
    expect(container.querySelector('.predsky-status__lead')).toBeNull();
    expect(container.querySelector('.predsky-status__note')).toBeNull();
    expect(container.querySelector('.predsky-status__phase')).toBeNull();
    // With no card it stands under the heading (a fresh screen: a closed card keeps the card state through its leave)
    act(() => root.render(createElement('div')));
    show(session, true);
    expect(container.querySelector('.predsky-status__phase')!.textContent).toBe(DAY);
  });

  it('shows no sentence on a night photo', () => {
    show(skyOf([CAPELLA], [NIGHT]));
    expect(container.querySelector('.predsky-status__phase')).toBeNull();
    expect(lines()[1]![0]).toBe('predsky-status__note');
  });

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

  it("sets it 12 px under the heading in D33's sentence style, 13 px at ink 66 percent, the disclosure 8 px under it", () => {
    expect(declarationsOf('.predsky-status__phase')).toEqual({ margin: '12px 0 0', 'font-size': '13px', 'line-height': '1.45', color: 'var(--look-ink-2)' });
    expect(declarationsOf('.predsky-status__phase + .predsky-status__note')).toEqual({ 'margin-top': '8px' });
  });
});
