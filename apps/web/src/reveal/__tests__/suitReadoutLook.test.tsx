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
import { CameraFlightSpeedLine } from '../../spatial/flight/CameraFlightSpeedLine.js';

// suit-readout-look-one (the owner's yes to the suit screen's direction A at about three on 1 December; the lead's 03:04
// line; LOOK's board-A-again and stage A2; SPATIAL's sizing): on the laptop the flight's readout is headed by its
// Simulated tag and the craft's name, moved out of the craft's lines, then the star's name, the two distances, the speed
// line under the distances, then the craft's long line. A class the place unit switches on (by-craft) gives the block a
// soft local shade in place of the corner's and lets SPATIAL place it by two custom properties; with the class off it
// stands in today's corner in the new order. The phone is unchanged.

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
const motionCss = fs.readFileSync(path.resolve(here, '../../styles/motion.css'), 'utf8');
const VIEW = { w: 1440, h: 900 };
const READOUT = '[data-testid="flight-readout"]';
const flight = { name: 'Rigel', toStarLy: 1, fromEarthLy: 859.4 };
const SUIT_LINE = 'No real travel time: a spacesuit is worn near a spacecraft, never flown between stars.';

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
  vi.restoreAllMocks();
});
const noop = () => {};
const q = (selector: string) => container.querySelector(selector);
function show(session: ObservationSession, props: Partial<Parameters<typeof RevealPhoto>[0]> = {}) {
  act(() => {
    root.render(createElement(RevealPhoto, { session, onSelectFinding: noop, onHome: noop, viewportWidthPx: VIEW.w, viewportHeightPx: VIEW.h, ...props }));
  });
}
const flying = (predicted = false) => {
  const session = poseSession(sample('plate_calibrated') as ObservationSolution);
  const findings = session.observationSolution!.findings.map((f) => (predicted && f.title === 'Rigel' ? { ...f, evidenceClass: 'predicted' as const } : f));
  const rigel = findings.find((f) => f.title === 'Rigel')!;
  return { ...session, observationSolution: { ...session.observationSolution!, findings }, selectedFindingId: rigel.id, spatialView: { ...session.spatialView, transitionPhase: 'at_space' } } as ObservationSession;
};
const pick = (craftId: string) => {
  act(() => (q('[data-testid="craft-picker"] > button') as HTMLButtonElement).click());
  act(() => (q(`[role="option"][data-craft="${craftId}"]`) as HTMLButtonElement).click());
};
const pressSky = () => {
  const sky = q('[data-testid="flight-sky"]')!;
  act(() => {
    sky.dispatchEvent(new MouseEvent('pointerdown', { clientX: 400, clientY: 300 }));
    sky.dispatchEvent(new MouseEvent('pointerup', { clientX: 400, clientY: 300 }));
  });
};

/** The readout's parts in DOM order, each by its place in the order the lead's line gives. */
function parts(): string[] {
  return [...q(READOUT)!.children].map((el) => {
    if (el.classList.contains('flight-readout__head')) return 'head';
    if (el.getAttribute('data-testid') === 'flight-predicted-tag') return 'predicted';
    if (el.tagName === 'H1') return 'star';
    if (el.classList.contains('flight-readout__stats')) return 'distances';
    if (el.classList.contains('flight-readout__nodistance')) return 'no distance';
    if (el.classList.contains('flight-readout__view')) return 'view';
    if (el.getAttribute('data-testid') === 'steer-speed') return 'speed';
    if (el.getAttribute('data-testid') === 'pilot-trip') return 'long line';
    if (el.getAttribute('data-testid') === 'drag-hint') return 'hint';
    return `other: ${el.outerHTML.slice(0, 60)}`;
  });
}
/**
 * The parts without the speed line, which shows only once the flight tells a speed (through the approach it does here);
 * where it shows, it stands right after the distances.
 */
function order(): string[] {
  const all = parts();
  const at = all.indexOf('speed');
  if (at !== -1) expect(['distances', 'no distance', 'view']).toContain(all[at - 1]);
  return all.filter((part) => part !== 'speed');
}
/** The head line's parts: the tag's class, then each word's text. */
const head = () => [...q(`${READOUT} > .flight-readout__head`)!.children].map((el) => el.getAttribute('data-evidence-class') ?? el.textContent);

describe('the laptop readout in the new order (suit-readout-look-one)', () => {
  it("is headed by the Simulated tag and the suit's name, then the star, the distances and the suit's long line", () => {
    show(flying(), { flight });
    pick('astronaut-emu');
    expect(order()).toEqual(['head', 'star', 'distances', 'long line']);
    expect(head()).toEqual(['simulated', 'Extravehicular Mobility Unit']);
    expect(q(`${READOUT} h1`)!.textContent).toBe('Rigel');
    // The craft's name has left the craft's lines: the long line is the suit's sentence alone
    expect(q('[data-testid="pilot-trip"]')!.textContent).toBe(SUIT_LINE);
  });

  it('keeps the Simulated tag first in the DOM, before every word the block says', () => {
    show(flying(), { flight });
    pick('astronaut-emu');
    const readout = q(READOUT)!;
    const tag = readout.querySelector('[data-evidence-class="simulated"]')!;
    expect(readout.querySelector('[data-evidence-class]')).toBe(tag);
    expect(readout.textContent!.startsWith(`${tag.textContent}Extravehicular Mobility UnitRigel`)).toBe(true);
    const walker = document.createTreeWalker(readout, NodeFilter.SHOW_TEXT);
    const first = walker.nextNode();
    expect(tag.contains(first)).toBe(true);
  });

  it("sets the speed line under the distances, above the craft's long line, while the person steers", () => {
    show(flying(), { flight });
    pick('voyager-1');
    pressSky();
    expect(parts()).toEqual(['head', 'star', 'distances', 'speed', 'long line']);
    expect(q('[data-testid="steer-speed"]')!.textContent).toMatch(/^this flight: [0-9.,]+ (km|au|ly) each second$/);
  });

  it("keeps a craft's trip whole under its name's new place: Voyager 1's years and lines, its name in the head", () => {
    show(flying(), { flight });
    pick('voyager-1');
    expect(head()).toEqual(['simulated', 'Voyager 1']);
    const trip = q('[data-testid="pilot-trip"]')!;
    expect(trip.textContent).not.toContain('Voyager 1');
    expect(trip.firstElementChild!.tagName).toBe('B');
    expect(trip.textContent).toContain('to Rigel at its real speed, 17.0 km/s');
    expect(trip.textContent).toContain('Speed: NASA, 17.0 km/s relative to the Sun');
  });

  it('heads the block with the tag alone in Your view, and with the drawn craft\'s name in Fly on your own, which has no trip', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      show(flying(), { flight });
      expect(head()).toEqual(['simulated']);
      expect(order()).toEqual(['head', 'star', 'distances']);
      pick('astronaut-emu');
      show(flying(), { flight, freeFlight: true });
      // (readout-words-ease-one: the old words go out on words out before Fly on your own's words come in)
      act(() => void vi.advanceTimersByTime(100));
      expect(head()).toEqual(['simulated', 'Extravehicular Mobility Unit']);
      // (free-flight-no-star-name-one: no star's name in free flight, the view's own line in its place)
      expect(order()).toEqual(['head', 'view']);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a predicted star's own tag by its name, after the head line", () => {
    show(flying(true), { flight });
    pick('astronaut-emu');
    expect(order()).toEqual(['head', 'predicted', 'star', 'distances', 'long line']);
    expect(q('[data-testid="flight-predicted-tag"] [data-evidence-class]')!.getAttribute('data-evidence-class')).toBe('predicted');
  });

  it('carries the id the place unit moves, and no by-craft class until that unit switches it', () => {
    show(flying(), { flight });
    expect(q(READOUT)!.id).toBe('flight-readout');
    expect(q(READOUT)!.className).toBe('flight-readout');
    show(flying(), { flight, returning: true });
    expect(q(READOUT)!.className).toBe('flight-readout is-leaving');
  });
});

describe("the trip's lines in UIUX's look on the laptop (UIUX-suit-readout-READY.md items 3 and 5)", () => {
  const INK_66 = 'rgba(244, 243, 239, 0.66)';
  it("sets every line of a spacecraft's trip and a suit's sentence at 18 px on 24, ink 66 percent, 4 px apart", () => {
    show(flying(), { flight });
    pick('voyager-1');
    const trip = q('[data-testid="pilot-trip"]') as HTMLElement;
    expect([trip.style.marginTop, trip.style.paddingTop, trip.style.gap, trip.style.maxWidth]).toEqual(['14px', '12px', '4px', '']);
    expect((trip.querySelector('b > small') as HTMLElement).style.fontSize).toBe('18px');
    const lines = [...trip.querySelectorAll<HTMLElement>(':scope > span, :scope > p')];
    expect(lines.map((line) => line.textContent!.slice(0, 12))).toEqual(['to Rigel at ', 'Speed: NASA,']);
    for (const line of lines) expect([line.style.fontSize, line.style.lineHeight, line.style.color, line.style.margin], line.textContent ?? '').toEqual(['18px', '24px', INK_66, '0px']);
    pick('astronaut-emu');
    const sentence = q('[data-testid="pilot-trip"] > p') as HTMLElement;
    expect(sentence.textContent).toBe(SUIT_LINE);
    expect([sentence.style.fontSize, sentence.style.lineHeight, sentence.style.color]).toEqual(['18px', '24px', INK_66]);
  });

  it('sets the predicted tag 16 px under the head line, and the speed line by its class, with no inline look', () => {
    show(flying(true), { flight });
    expect((q('[data-testid="flight-predicted-tag"]') as HTMLElement).style.margin).toBe('16px 0px 0px');
    pick('voyager-1');
    pressSky();
    const speed = q('[data-testid="steer-speed"]') as HTMLElement;
    expect(speed.className).toBe('flight-readout__speed');
    expect(speed.getAttribute('style')).toBeNull();
  });

  it("sets the camera flight's own speed line by the same class, with no inline look", () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    act(() => root.render(createElement(CameraFlightSpeedLine, { toStarLy: 10 })));
    now.mockReturnValue(2000);
    act(() => root.render(createElement(CameraFlightSpeedLine, { toStarLy: 9 })));
    const speed = q('[data-testid="steer-speed"]') as HTMLElement;
    expect(speed.textContent).toMatch(/^this flight: [0-9.,]+ (km|au|ly) each second$/);
    expect(speed.className).toBe('flight-readout__speed');
    expect(speed.getAttribute('style')).toBeNull();
  });
});

describe('the phone is unchanged', () => {
  it("keeps the craft's name in its lines, no head line and no id", () => {
    show(flying(), { flight });
    pick('astronaut-emu');
    show(flying(), { flight, phone: true });
    expect(q(`${READOUT} > .flight-readout__head`)).toBeNull();
    expect(q(READOUT)!.id).toBe('');
    expect(q('[data-testid="pilot-trip"] > span')!.textContent).toBe('Extravehicular Mobility Unit');
    expect(q('[data-testid="pilot-trip"]')!.textContent).toBe(`Extravehicular Mobility Unit${SUIT_LINE}`);
  });
});

/** The declarations of the top-level rules that name this selector exactly, merged in order. */
function declsOf(css: string, selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  postcss.parse(css).walkRules((rule) => {
    if (rule.parent?.type !== 'root') return;
    if (!rule.selectors.map((s) => s.replace(/\s+/g, ' ').trim()).includes(selector)) return;
    rule.walkDecls((d) => void (found[d.prop] = d.value.replace(/\s+/g, ' ')));
  });
  return found;
}

describe('the by-craft look (reveal.css and motion.css)', () => {
  it('lets the place unit set the block by two custom properties, from the window\'s top left, only under by-craft', () => {
    expect(declsOf(revealCss, '.flight-readout.by-craft:not(.is-phone)')).toEqual({
      left: '0',
      top: '0',
      right: 'auto',
      transform: 'translate3d(var(--by-craft-x, 0px), var(--by-craft-y, 0px), 0)',
    });
    // With the class off the corner is today's, and nothing reads the two properties
    expect(declsOf(revealCss, '.flight-readout')).toMatchObject({ position: 'absolute', right: '32px', top: '118px' });
    expect(revealCss.match(/var\(--by-craft-[xy]/g)).toHaveLength(2);
  });

  it("gives the corner's shade way to a soft local shade on the block itself under by-craft", () => {
    const corner = declsOf(revealCss, '.flight-readout:not(.is-phone)::before');
    expect(corner).toMatchObject({ right: '-32px', top: '-118px' });
    const local = declsOf(revealCss, '.flight-readout.by-craft:not(.is-phone)::before');
    expect(local).toMatchObject({ left: '-90px', right: '-90px', top: '-80px', bottom: '-80px', width: 'auto', height: 'auto' });
    expect(local.background).toMatch(/^radial-gradient\(ellipse closest-side, rgba\(0, 0, 0, 0\.5\) 30%, rgba\(0, 0, 0, 0\) 100%\)$/);
  });

  it("never drops the craft's long line, its layer's own limit or source (the lead's 03:13 ruling)", () => {
    const hiding: string[] = [];
    postcss.parse(revealCss).walkRules((rule) => {
      const hides = rule.nodes.some((n) => n.type === 'decl' && ((n.prop === 'display' && n.value === 'none') || (n.prop === 'visibility' && n.value === 'hidden')));
      if (hides) rule.selectors.filter((s) => s.includes('pilot-trip') || s.includes('by-craft')).forEach((s) => hiding.push(s));
    });
    expect(hiding).toEqual([]);
    expect(revealCss).not.toContain('no-long-line');
  });

  // UIUX-suit-readout-READY.md items 1, 3 and 4, in both places: 368 wide; the star's name at 300; every word that is not
  // a tag, a name or a figure 18 px on 24 at ink 66 percent; the drag hint at full ink; 16 px under the head line
  it("sets UIUX's sizes and inks on the laptop readout, and none on the phone's", () => {
    expect(declsOf(revealCss, '.flight-readout:not(.is-phone)')).toMatchObject({ width: '368px' });
    expect(declsOf(revealCss, '.flight-readout__head')).toEqual({ display: 'flex', 'align-items': 'center', gap: '10px' });
    expect(declsOf(revealCss, '.flight-readout__craft')).toEqual({ 'min-width': '0', font: '400 18px / 24px var(--look-font-sans)', color: 'var(--look-ink-2)' });
    expect(declsOf(revealCss, '.flight-readout:not(.is-phone) > .flight-readout__head + h1')).toEqual({ 'margin-top': '16px' });
    expect(declsOf(revealCss, '.flight-readout:not(.is-phone) h1')).toEqual({ 'font-weight': '300' });
    expect(declsOf(revealCss, '.flight-readout:not(.is-phone) .flight-readout__stat small')).toEqual({ 'font-size': '18px' });
    for (const words of ['.flight-readout__stat span', '.flight-readout__nodistance', '.flight-readout__view'])
      expect(declsOf(revealCss, `.flight-readout:not(.is-phone) ${words}`), words).toEqual({ 'font-size': '18px', 'line-height': '24px', color: 'var(--look-ink-2)' });
    expect(declsOf(revealCss, '.flight-readout__speed')).toEqual({ margin: '12px 0 0', 'font-size': '18px', 'line-height': '24px', color: 'var(--look-ink-2)' });
    expect(declsOf(revealCss, '.flight-readout:not(.is-phone) .flight-readout__hint')).toEqual({ 'font-size': '18px', 'line-height': '24px' });
    expect(declsOf(revealCss, '.flight-readout__hint')).toMatchObject({ color: 'var(--look-ink)' });
  });

  it('keeps the Simulated tag at full from the first frame in its head line, the craft\'s name coming in with the words', () => {
    expect(declsOf(motionCss, '.flight-readout > .flight-readout__head')).toEqual({ animation: 'none' });
    expect(declsOf(motionCss, '.flight-readout__head > :not([data-evidence-class])').animation).toBe(declsOf(motionCss, '.flight-readout > *').animation);
  });
});

// The craft's words seam (the lead's 04:09 line, on MOTION-suit-readout-held-timing-NOTE.md's flash at the pick): SPATIAL's
// state says when the craft's name and long line may join the laptop block (only where it will stand); this unit renders
// them through one seam, true without that unit, as above
describe("the craft's words seam for the place unit", () => {
  const source = fs.readFileSync(path.resolve(here, '../RevealPhoto.tsx'), 'utf8');
  it("gates the head line's craft name and the laptop's long line on one seam, which the place unit sets from its frame loop", () => {
    expect(source).toContain('const readoutCraftWords: boolean = !craft || suitReadout.linesHeld !== craft.id;');
    // (version three, the lead's 07:14 line: held, both stand in the block unseen, so it is placed for its whole height)
    expect(source).toContain('{craft && (readoutCraftWords ? <span className="flight-readout__craft">{craft.name}</span> : <span className="flight-readout__craft" data-held="" aria-hidden>{craft.name}</span>)}');
    expect(source).toMatch(/\{tripShown && craft && picked && \(\s*<PilotTrip [^>]*held=\{!phone && !readoutCraftWords\} \/>/);
  });
});
