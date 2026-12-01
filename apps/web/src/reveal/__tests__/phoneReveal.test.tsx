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
import { EARLY_SOURCE_WORDS } from '../earlyPose.js';
import { revealMarks } from '../revealMarks.js';
import { RevealPhoto } from '../RevealPhoto.js';
import { cornerPaths } from '../cornerPaths.js';
import { phoneRealSkyShade } from '../RealSkyLayer.js';
import { phoneSlotCrop } from '../phoneSlot.js';

// The Real sky layer draws with WebGL 2, which jsdom has not: a stand-in reports it drew, and keeps what it was given
const sky = vi.hoisted(() => ({ phone: undefined as boolean | undefined, there: undefined as boolean | undefined }));
vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  const { createElement: h, useEffect } = await import('react');
  return {
    ...original,
    RealSkyLayer: (props: { onDrawn?: (drawn: boolean) => void; phone?: boolean; there?: boolean }) => {
      sky.phone = props.phone;
      sky.there = props.there;
      useEffect(() => {
        props.onDrawn?.(true);
      }, [props.onDrawn]);
      return h('div', { className: 'real-sky', 'data-testid': 'real-sky' });
    },
  };
});

// The reveal at phone width (reveal, approved 2026-11-12, iPhone 1; reference .cache/uiux/reveal-b01/out/rbp-photo.jpg,
// rules #rbp-photo in .cache/uiux/reveal-b01/screen/rbp-photo.html): smaller marks named only brighter than magnitude
// 2 or picked, and under the photo the catalog matched count large with its tag, then the others.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.resolve(here, '../../styles/reveal.css'), 'utf8');
const VIEW = { w: 390, h: 844 };
const calibrated = (over: Partial<ObservationSolution> = {}) => poseSession({ ...sample('plate_calibrated'), ...over } as ObservationSolution);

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
const all = (selector: string) => [...container.querySelectorAll(selector)];
function show(session: ObservationSession) {
  act(() => {
    root.render(createElement(RevealPhoto, { session, onSelectFinding: () => {}, onHome: () => {}, phone: true, viewportWidthPx: VIEW.w, viewportHeightPx: VIEW.h }));
  });
}
function declarationsOf(selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  let n = 0;
  postcss.parse(css).walkRules((rule) => {
    if (rule.selector.replace(/\s+/g, ' ') !== selector || rule.parent?.type !== 'root') return;
    n += 1;
    rule.walkDecls((decl) => {
      found[decl.prop] = decl.value.replace(/\s+/g, ' ');
    });
  });
  expect(n, selector).toBe(1);
  return found;
}

describe('revealMarks at phone width', () => {
  it('names only a named star brighter than magnitude 2, as the design lane\'s phone pages do, or the picked one', () => {
    const solution = sample('plate_calibrated');
    // Betelgeuse at 0.45 stays named; Aldebaran made 2.5, named on the laptop (under 3.2) and not on the phone
    const tuned = {
      ...solution,
      findings: solution.findings.map((f) => (f.title === 'Aldebaran' ? { ...f, catalogRef: { ...f.catalogRef!, apparentMagnitude: 2.5 } } : f)),
    } as ObservationSolution;
    const session = poseSession(tuned);
    const names = (marks: ReturnType<typeof revealMarks>) => Object.fromEntries(marks.map((m) => [m.finding.title, m.name]));
    expect(names(revealMarks(session, 1440, 900))['Aldebaran']).toBe('Aldebaran');
    expect(names(revealMarks(session, VIEW.w, VIEW.h, { phone: true }))['Aldebaran']).toBeNull();
    const aldebaran = tuned.findings.find((f) => f.title === 'Aldebaran')!;
    expect(names(revealMarks({ ...session, selectedFindingId: aldebaran.id }, VIEW.w, VIEW.h, { phone: true }))['Aldebaran']).toBe('Aldebaran');
  });
});

describe('RevealPhoto at phone width: an answer (ask, approved 2026-11-12, iPhone)', () => {
  it('puts the answer under the photo in place of the counts', () => {
    act(() => {
      root.render(
        createElement(RevealPhoto, {
          session: calibrated(),
          onSelectFinding: () => {},
          onHome: () => {},
          phone: true,
          viewportWidthPx: VIEW.w,
          viewportHeightPx: VIEW.h,
          answer: { heard: 'Is that a plane?', sentence: "Nothing in this photo's data answers that.", answer: null },
        })
      );
    });
    expect(q('[data-testid="reveal-answer"]')!.className).toBe('reveal-answer is-phone');
    expect(q('.reveal-phone-counts')).toBeNull();
  });
});

describe('Real sky at phone width (reveal, approved 2026-11-12, iPhone 2; #p-real)', () => {
  it('draws the layer for the phone, the corners on the slot, the Simulated note under it and no counts', () => {
    // Slotted as the viewport slots it
    const base = calibrated();
    const asset = base.sourceAsset!;
    const slotted = { ...base, cropTransform: { ...base.cropTransform, ...phoneSlotCrop(asset.width, asset.height, VIEW.w, VIEW.h) } } as ObservationSession;
    act(() => {
      root.render(createElement(RevealPhoto, { session: slotted, onSelectFinding: () => {}, onHome: () => {}, phone: true, realSky: true, viewportWidthPx: VIEW.w, viewportHeightPx: VIEW.h }));
    });
    expect(sky.phone).toBe(true);
    expect(all('svg.photo-corners path').map((p) => p.getAttribute('d'))).toEqual(cornerPaths({ leftPx: 0, topPx: 118, widthPx: 390, heightPx: 520 }));
    const status = q('[data-testid="reveal-status"]')!;
    expect(status.className).toBe('reveal-status is-phone');
    expect(status.querySelector('.look-tag')!.getAttribute('data-evidence-class')).toBe('simulated');
    expect(status.querySelector('.reveal-status__line')!.textContent).toMatch(/^ESO's photograph of this part of the sky, placed by your photo's solve to within \d+′\. Not light your camera recorded\.$/);
    expect(q('.reveal-phone-counts')).toBeNull();
  });

  it('shades the window above and below the slot as the page does, none over the photo', () => {
    expect(phoneRealSkyShade(844)).toBe(
      'linear-gradient(to bottom, rgba(0, 0, 0, 0.7) 0px, rgba(0, 0, 0, 0.3) 112px, rgba(0, 0, 0, 0) 150px, rgba(0, 0, 0, 0) 600px, rgba(0, 0, 0, 0.55) 660px, rgba(0, 0, 0, 0.78) 844px)'
    );
    expect(phoneRealSkyShade(900)).toBe(
      'linear-gradient(to bottom, rgba(0, 0, 0, 0.7) 0px, rgba(0, 0, 0, 0.3) 112px, rgba(0, 0, 0, 0) 150px, rgba(0, 0, 0, 0) 600px, rgba(0, 0, 0, 0.55) 660px, rgba(0, 0, 0, 0.78) 900px)'
    );
  });

  it('draws no corners and no status over the photo itself at phone width', () => {
    show(calibrated());
    expect(q('svg.photo-corners')).toBeNull();
    expect(q('[data-testid="reveal-status"]')).toBeNull();
  });
});

describe('there at phone width (fly, approved 2026-11-12, iPhone; #p-there)', () => {
  it('shows the readout under the photo with its Simulated tag and no name, only the picked mark, and no status or corners', () => {
    const session = calibrated();
    const rigel = session.observationSolution!.findings.find((f) => f.title === 'Rigel')!;
    act(() => {
      root.render(
        createElement(RevealPhoto, {
          session: { ...session, selectedFindingId: rigel.id },
          onSelectFinding: () => {},
          onHome: () => {},
          phone: true,
          flight: { name: 'Rigel', toStarLy: 1, fromEarthLy: 859.4 },
          viewportWidthPx: VIEW.w,
          viewportHeightPx: VIEW.h,
        })
      );
    });
    const readout = q('[data-testid="flight-readout"]')!;
    expect(readout.className).toBe('flight-readout is-phone');
    expect(readout.querySelector('.look-tag')!.getAttribute('data-evidence-class')).toBe('simulated');
    // The view says what it is (AGENTS.md 1.2): D27's first sentence in view, the sources behind the circle (D30)
    expect(readout.querySelector('.flight-readout__note')!.textContent).toBe('Drawn or computed by the app; not measured in the source recording.');
    expect(readout.querySelector('[data-testid="details-circle"]')!.getAttribute('aria-label')).toBe('More details');
    expect(all('.flight-readout__stat span').map((s) => s.textContent)).toEqual(['to Rigel', 'from Earth']);
    expect(sky.phone).toBe(true);
    expect(sky.there).toBe(true);
    expect(all('button.reveal-mark').length).toBe(1);
    expect(q('[data-testid="reveal-status"]')).toBeNull();
    expect(q('svg.photo-corners')).toBeNull();
    expect(q('[data-testid="star-card"]')).toBeNull();
    expect(q('.reveal-phone-counts')).toBeNull();
  });

  it('shades the window there as the page does: clear to 78 px before the slot\'s foot, darker under it', () => {
    expect(phoneRealSkyShade(844, { there: true })).toBe(
      'linear-gradient(to bottom, rgba(0, 0, 0, 0.7) 0px, rgba(0, 0, 0, 0.3) 112px, rgba(0, 0, 0, 0) 150px, rgba(0, 0, 0, 0) 560px, rgba(0, 0, 0, 0.6) 640px, rgba(0, 0, 0, 0.85) 844px)'
    );
  });
});

// The no-match reveal at phone width (no-match, approved 2026-11-18, iPhone; #ump-photo), its warnings in one list
// under Show predicted sky, reached by scrolling the whole screen (the lead's answer 23:50, INTERIM)
describe('the no-match reveal at phone width', () => {
  const unmatched = () => {
    const base = sample('horizon_predicted_only');
    return poseSession({ ...base, warnings: ['First warning.', 'Second warning.'], quality: { ...base.quality!, detectedCandidateCount: 31371 } } as ObservationSolution);
  };
  afterEach(() => {
    delete document.documentElement.dataset.phoneScroll;
    document.documentElement.style.removeProperty('--phone-scroll');
  });

  it('puts the sentence, Show predicted sky at the phone size, then the warnings, in one scrolling screen with no counts', () => {
    let opened = 0;
    act(() => {
      root.render(createElement(RevealPhoto, { session: unmatched(), onSelectFinding: () => {}, onHome: () => {}, phone: true, viewportWidthPx: VIEW.w, viewportHeightPx: VIEW.h, onShowPredictedSky: () => (opened += 1) }));
    });
    const screen = q('[data-testid="reveal-phone-scroll"]')!;
    const status = screen.querySelector('[data-testid="reveal-status"]')!;
    expect(status.className).toBe('reveal-status is-unmatched is-phone');
    expect(status.querySelector('.reveal-phone-lead .reveal-status__lead')!.textContent).toBe('The points of light could not be matched to stars.');
    const button = status.querySelector('.reveal-phone-go button.look-main') as HTMLButtonElement;
    expect(button.textContent).toBe('Show predicted sky');
    expect(button.className).toContain('look-size-phone');
    // card-notes-two: the warnings one press away behind the caret circle after the screen's last action
    expect(status.querySelector('.reveal-status__warns')).toBeNull();
    act(() => (status.querySelector('[data-testid="status-notes-caret"]') as HTMLButtonElement).click());
    expect([...status.querySelectorAll('.reveal-status__warns li')].map((li) => li.textContent)).toEqual(['First warning.', 'Second warning.']);
    expect(q('.reveal-phone-counts')).toBeNull();
    act(() => button.click());
    expect(opened).toBe(1);
  });

  it('moves the photo with the screen as it scrolls, and lets it go when the screen leaves', () => {
    act(() => {
      root.render(createElement(RevealPhoto, { session: unmatched(), onSelectFinding: () => {}, onHome: () => {}, phone: true, viewportWidthPx: VIEW.w, viewportHeightPx: VIEW.h }));
    });
    expect(document.documentElement.dataset.phoneScroll).toBe('');
    const screen = q('[data-testid="reveal-phone-scroll"]') as HTMLElement;
    screen.scrollTop = 120;
    act(() => {
      screen.dispatchEvent(new Event('scroll'));
    });
    expect(document.documentElement.style.getPropertyValue('--phone-scroll')).toBe('120px');
    act(() => root.render(createElement('div')));
    expect(document.documentElement.dataset.phoneScroll).toBeUndefined();
    expect(document.documentElement.style.getPropertyValue('--phone-scroll')).toBe('');
  });

  it('steps PhoneNoMatch and PhoneAlignRefused aside while an answer is open on an unmatched phone photo or clip, anchoring AnswerPanel 16 px above the Predicted alignment lead over kept rings', () => {
    const answer = { heard: 'where is Sirius?', sentence: "Nothing in this clip's data answers that.", answer: null };
    // Unmatched photo with open answer: PhoneNoMatch steps aside, AnswerPanel shows cleanly
    act(() => {
      root.render(createElement(RevealPhoto, { session: unmatched(), onSelectFinding: () => {}, onHome: () => {}, phone: true, viewportWidthPx: VIEW.w, viewportHeightPx: VIEW.h, answer }));
    });
    expect(q('[data-testid="reveal-answer"]')!.className).toBe('reveal-answer is-phone');
    expect(q('[data-testid="reveal-phone-scroll"]')).toBeNull();
    expect(q('.reveal-phone-lead')).toBeNull();
    expect(q('.restore-phone-go')).toBeNull();

    // Unmatched clip with open answer: PhoneNoMatch steps aside too
    const unmatchedClip = poseSession({ ...sample('horizon_predicted_only') } as ObservationSolution, 'video');
    act(() => {
      root.render(createElement(RevealPhoto, { session: unmatchedClip, onSelectFinding: () => {}, onHome: () => {}, phone: true, viewportWidthPx: VIEW.w, viewportHeightPx: VIEW.h, answer }));
    });
    expect(q('[data-testid="reveal-answer"]')!.className).toBe('reveal-answer is-phone');
    expect(q('[data-testid="reveal-phone-scroll"]')).toBeNull();
    expect(q('.restore-phone-go')).toBeNull();

    // Closing the answer brings PhoneNoMatch back
    act(() => {
      root.render(createElement(RevealPhoto, { session: unmatchedClip, onSelectFinding: () => {}, onHome: () => {}, phone: true, viewportWidthPx: VIEW.w, viewportHeightPx: VIEW.h, answer: null }));
    });
    expect(q('[data-testid="reveal-phone-scroll"]')).not.toBeNull();

    // Over a kept refused alignment before restoration (PhoneAlignRefused), both photo and clip step PhoneAlignRefused aside,
    // mount [data-testid="reveal-phone-estimate"] (Predicted + alignment source line), anchor AnswerPanel 16 px above it,
    // and keep Line it up again at 772
    const origBcr = HTMLElement.prototype.getBoundingClientRect;
    let estTop = 701;
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('data-testid') === 'reveal-phone-estimate') {
        const bottom = estTop + 55;
        return { left: 24, top: estTop, right: 366, bottom, width: 342, height: 55, x: 24, y: estTop, toJSON: () => ({}) } as DOMRect;
      }
      return origBcr.call(this);
    });
    try {
      const photoSession = unmatched();
      const photoAligned = {
        sha256: photoSession.sourceAsset!.sha256,
        pose: { azDeg: 150, altDeg: 30, rollDeg: 0, fovXDeg: 60, aspect: 4 / 3 },
        from: { kind: 'brightest' as const, name: 'Fomalhaut' },
      };
      act(() => {
        root.render(
          createElement(RevealPhoto, {
            session: photoSession,
            onSelectFinding: () => {},
            onHome: () => {},
            phone: true,
            viewportWidthPx: VIEW.w,
            viewportHeightPx: VIEW.h,
            alignedFrom: photoAligned,
            answer,
          })
        );
      });
      expect(q('[data-testid="reveal-phone-scroll"]')).toBeNull();
      expect(q('.reveal-status.is-unmatched.is-phone.is-refused')).toBeNull();
      const photoEst = all('[data-testid="reveal-phone-estimate"]');
      expect(photoEst).toHaveLength(1);
      expect(photoEst[0]!.className).toBe('reveal-phone-estimate');
      expect(photoEst[0]!.querySelector('.look-tag[data-evidence-class="predicted"]')).not.toBeNull();
      expect(photoEst[0]!.querySelector('.reveal-phone-estimate__source')!.textContent).toBe(EARLY_SOURCE_WORDS.alignment);
      expect((q('[data-testid="reveal-answer"]') as HTMLElement).style.bottom).toBe(`${VIEW.h - 701 + 16}px`);
      expect(q('.restore-phone-go button')!.textContent).toBe('Line it up again');

      // Closing the answer on the photo unmounts reveal-phone-estimate and brings PhoneAlignRefused back
      act(() => {
        root.render(
          createElement(RevealPhoto, {
            session: photoSession,
            onSelectFinding: () => {},
            onHome: () => {},
            phone: true,
            viewportWidthPx: VIEW.w,
            viewportHeightPx: VIEW.h,
            alignedFrom: photoAligned,
            answer: null,
          })
        );
      });
      expect(q('[data-testid="reveal-phone-estimate"]')).toBeNull();
      expect(q('.restore-phone-go')).toBeNull();
      expect(q('.reveal-status.is-unmatched.is-phone.is-refused .look-tag[data-evidence-class="predicted"]')).not.toBeNull();

      // Unmatched clip over kept refused alignment + open answer: reveal-phone-estimate carries is-clip (above D16's player at y 638)
      estTop = 583;
      const clipAligned = {
        sha256: unmatchedClip.sourceAsset!.sha256,
        pose: { azDeg: 150, altDeg: 30, rollDeg: 0, fovXDeg: 60, aspect: 16 / 9 },
        from: { kind: 'brightest' as const, name: 'Fomalhaut' },
      };
      act(() => {
        root.render(
          createElement(RevealPhoto, {
            session: unmatchedClip,
            onSelectFinding: () => {},
            onHome: () => {},
            phone: true,
            viewportWidthPx: VIEW.w,
            viewportHeightPx: VIEW.h,
            alignedFrom: clipAligned,
            answer,
          })
        );
      });
      expect(q('[data-testid="reveal-phone-scroll"]')).toBeNull();
      expect(q('.align-refused__block')).toBeNull();
      const clipEst = all('[data-testid="reveal-phone-estimate"]');
      expect(clipEst).toHaveLength(1);
      expect(clipEst[0]!.className).toBe('reveal-phone-estimate is-clip');
      expect(clipEst[0]!.querySelector('.look-tag[data-evidence-class="predicted"]')).not.toBeNull();
      expect(clipEst[0]!.querySelector('.reveal-phone-estimate__source')!.textContent).toBe(EARLY_SOURCE_WORDS.alignment);
      expect((q('[data-testid="reveal-answer"]') as HTMLElement).style.bottom).toBe(`${VIEW.h - 583 + 16}px`);
      expect(q('.restore-phone-go button')!.textContent).toBe('Line it up again');

      // Closing the answer on the clip brings PhoneAlignRefused's align-refused__block back
      act(() => {
        root.render(
          createElement(RevealPhoto, {
            session: unmatchedClip,
            onSelectFinding: () => {},
            onHome: () => {},
            phone: true,
            viewportWidthPx: VIEW.w,
            viewportHeightPx: VIEW.h,
            alignedFrom: clipAligned,
            answer: null,
          })
        );
      });
      expect(q('[data-testid="reveal-phone-estimate"]')).toBeNull();
      expect(q('.align-refused__block')).not.toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('RevealPhoto at phone width', () => {
  it('draws each mark smaller, the approved phone ring with its ticks, and no logo, status, corners or line', () => {
    show(calibrated());
    expect(q('.reveal-photo')!.className).toBe('reveal-photo is-phone');
    const mark = q('button.reveal-mark') as HTMLButtonElement;
    expect(mark.querySelector('circle')!.getAttribute('r')).toBe('4.5');
    expect(mark.querySelector('path')!.getAttribute('d')).toBe('M0 -9V-7.5M0 7.5V9M-9 0H-7.5M7.5 0H9');
    expect(q('[data-testid="reveal-home"]')).toBeNull();
    expect(q('[data-testid="reveal-status"]')).toBeNull();
    expect(q('svg.photo-corners')).toBeNull();
    expect(q('[data-testid="reveal-leader"]')).toBeNull();
  });

  // star-count-web-one (UIUX-starcount-READY.md F1): no count of measured points, and no second row with nothing in it
  it('puts the catalog matched count large with its tag, and no second row when no other class is counted', () => {
    show(calibrated());
    const big = q('.reveal-phone-counts__big')!;
    expect(big.querySelector('b')!.textContent).toMatch(/^\d/);
    expect(big.querySelector('.look-tag')!.getAttribute('data-evidence-class')).toBe('catalog_matched');
    expect(q('.reveal-phone-counts__more')).toBeNull();
    expect(q('.reveal-phone-counts [data-evidence-class="observed"]')).toBeNull();
    expect(q('.reveal-legend')).toBeNull();
  });

  it('opens the phone card for a picked star (reveal, approved, iPhone 3), the counts giving way to it', () => {
    const session = calibrated();
    show({ ...session, selectedFindingId: session.observationSolution!.findings.find((f) => f.title === 'Rigel')!.id });
    expect(q('[data-testid="star-card"]')!.className).toBe('reveal-card is-phone');
    expect(q('.reveal-card__name')!.textContent).toBe('Rigel');
    // D18 (UIUX-phonecard-QUESTION.md, INTERIM): the tag and close stay at the top; all else scrolls inside the card
    expect(q('.reveal-card > .reveal-card__top')).not.toBeNull();
    const inner = q('.reveal-card > .reveal-card__scroll > .reveal-card__in')!;
    expect(inner.querySelector('.reveal-card__name')).not.toBeNull();
    expect(inner.querySelector('.reveal-card__acts')).not.toBeNull();
    // card-notes-one: the notes one press away, behind the caret circle at the end of the action row
    expect(inner.querySelector('.reveal-card__notes')).toBeNull();
    act(() => (inner.querySelector('[data-testid="card-notes-caret"]') as HTMLButtonElement).click());
    expect(inner.querySelector('.reveal-card__notes')).not.toBeNull();
    expect(q('.reveal-mark.is-picked')).not.toBeNull();
    expect(q('.reveal-phone-counts')).toBeNull();
  });
});

describe("the phone reveal's rules are the approved page's", () => {
  it('sets the counts and the names as #rbp-photo does', () => {
    expect(declarationsOf('.reveal-phone-counts__big')).toEqual({ position: 'absolute', left: '24px', top: 'calc(100% - 184px)', margin: '0', display: 'flex', 'align-items': 'center', gap: '14px' });
    expect(declarationsOf('.reveal-phone-counts__big b')).toEqual({ font: '300 40px / 1 var(--look-font-sans)', 'letter-spacing': '-0.045em', 'font-variant-numeric': 'tabular-nums' });
    expect(declarationsOf('.reveal-phone-counts__more')).toEqual({ position: 'absolute', left: '24px', top: 'calc(100% - 130px)', margin: '0', display: 'flex', gap: '16px', 'align-items': 'center', font: '400 15px / 1 var(--look-font-sans)', 'letter-spacing': '-0.01em', 'font-variant-numeric': 'tabular-nums' });
    expect(declarationsOf('.reveal-phone-counts__item b')).toEqual({ 'font-weight': '400', 'margin-right': '8px' });
    expect(declarationsOf('.reveal-photo.is-phone .reveal-mark__name')).toEqual({ left: 'calc(50% + 16px)', 'font-size': '11px' });
    expect(declarationsOf('.reveal-photo.is-phone .reveal-mark.is-left .reveal-mark__name')).toEqual({ left: 'auto', right: 'calc(50% + 16px)' });
  });

  it('sets the phone answer as #p-answer does, and Ask out loud alone at the phone size at 772', () => {
    // A longer answer grows upward from where the picture's one-line answer ends, 764 px down, so it never runs under
    // Ask out loud at 772 (the lead's answer 23:50 to WEB-UX-unit-phone-1-QUESTION.md, option A, INTERIM)
    // D19, decided by the lead (UIUX-phoneanswer-DECIDED-BY-LEAD.md): its foot 16 pt above Ask out loud, at y 756; a longer
    // answer rises over the photo's lower edge, which darkens behind it to 82 percent black over 44 pt
    expect(declarationsOf('.reveal-answer.is-phone')).toEqual({ left: '24px', right: '24px', top: 'auto', bottom: '88px', width: 'auto' });
    expect(declarationsOf('.reveal-answer.is-phone::before')).toEqual({
      content: "''",
      position: 'absolute',
      left: '-24px',
      right: '-24px',
      top: '-44px',
      bottom: '0',
      'z-index': '-1',
      background: 'linear-gradient(to bottom, rgba(0, 0, 0, 0) 0, rgba(0, 0, 0, 0.82) 44px)',
      'pointer-events': 'none',
    });
    expect(declarationsOf('.reveal-answer.is-phone .reveal-answer__q')).toEqual({ 'font-size': '13px', margin: '0 0 8px' });
    expect(declarationsOf('.reveal-answer.is-phone .reveal-answer__s')).toEqual({ font: '300 22px / 1.15 var(--look-font-sans)', 'letter-spacing': '-0.03em' });
    expect(declarationsOf('.reveal-answer.is-phone .reveal-answer__st')).toEqual({ display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '8px', 'margin-top': '12px', 'padding-top': '0', 'border-top': '0' });
    expect(declarationsOf('.reveal-answer.is-phone .reveal-answer__v')).toEqual({ 'font-size': '12px' });
    expect(declarationsOf('.ask-bar.is-phone')).toEqual({ top: 'calc(100% - 72px)', bottom: 'auto' });
    expect(declarationsOf('.ask-bar.is-phone .look-main, .ask-bar.is-phone .look-second')).toEqual({ '--look-h': 'var(--look-h-phone)', '--look-fs': 'var(--look-fs-phone)' });
  });

  it('sets the phone card as #p-pick does: 12 from the sides, 30 from the foot, its type and buttons at the phone sizes', () => {
    // D18 (INTERIM): the approved height, its top at 469 in 844, the cautions scrolling inside its lower part, which fades;
    // by its foot (phone-card-foot-one), the same 345 up to the room under the bar
    expect(declarationsOf('.reveal-card.is-phone')).toEqual({
      left: '12px',
      right: '12px',
      top: 'auto',
      bottom: '30px',
      height: 'min(345px, calc(100% - 148px))',
      width: 'auto',
      display: 'flex',
      'flex-direction': 'column',
      overflow: 'hidden',
      padding: '22px 20px 0',
      'border-radius': '28px',
      background: '#111112',
      border: '1px solid var(--look-hair)',
    });
    expect(declarationsOf('.reveal-card.is-phone .reveal-card__scroll')).toEqual({
      position: 'relative',
      flex: '1',
      'min-height': '0',
      'overflow-y': 'auto',
      'overscroll-behavior': 'contain',
      '-webkit-mask-image': 'linear-gradient(to bottom, #000 0, #000 calc(100% - 28px), transparent 100%)',
      'mask-image': 'linear-gradient(to bottom, #000 0, #000 calc(100% - 28px), transparent 100%)',
    });
    expect(declarationsOf('.reveal-card.is-phone .reveal-card__in')).toEqual({ 'padding-bottom': '28px' });
    expect(declarationsOf('.reveal-card.is-phone .reveal-card__name')).toEqual({ margin: '16px 0 0', 'font-size': '46px' });
    expect(declarationsOf('.reveal-card.is-phone .reveal-card__sub')).toEqual({ margin: '8px 0 0' });
    expect(declarationsOf('.reveal-card.is-phone .reveal-card__numbers')).toEqual({ gap: '12px', 'margin-top': '20px', 'padding-top': '16px' });
    expect(declarationsOf('.reveal-card.is-phone .reveal-card__number b')).toEqual({ 'font-size': '26px' });
    expect(declarationsOf('.reveal-card.is-phone .reveal-card__number b small')).toEqual({ 'font-size': '14px' });
    expect(declarationsOf('.reveal-card.is-phone .reveal-card__label')).toEqual({ 'margin-top': '6px' });
    expect(declarationsOf('.reveal-card.is-phone .reveal-card__source')).toEqual({ margin: '14px 0 0', 'padding-top': '0', 'border-top': '0' });
    expect(declarationsOf('.reveal-card.is-phone .reveal-card__acts')).toEqual({ 'margin-top': '20px', 'flex-wrap': 'wrap' });
    expect(declarationsOf('.reveal-card.is-phone .reveal-card__acts .look-main, .reveal-card.is-phone .reveal-card__acts .look-second')).toEqual({
      '--look-h': 'var(--look-h-phone)',
      '--look-fs': 'var(--look-fs-phone)',
    });
  });

  it('sets the Real sky note as #p-real does', () => {
    // phone-textsize-tag-one (UIUX-phone-textsize-READY.md item 1, the tag rule): the note stands by its foot from the
    // window's own foot, where it stands today at 390 by 844 (its top at 660: the 28 px tag, 12 px, three 21 px lines,
    // so its foot at 763, 81 px above the window's), so at a browser's larger text its words wrap upward with the
    // Simulated tag whole inside the window
    expect(declarationsOf('.reveal-status.is-phone')).toEqual({ left: '24px', right: '24px', top: 'auto', bottom: '81px', width: 'auto', font: '400 14px / 1.5 var(--look-font-sans)' });
    expect(844 - 81 - (28 + 12 + 3 * 21)).toBe(660);
    // The no-match column keeps its own place: it is a scrolling column, not a block by its foot
    expect(declarationsOf('.reveal-status.is-unmatched.is-phone')).toMatchObject({ position: 'relative', top: 'auto', bottom: 'auto' });
  });

  it('sets the readout there as #p-there does', () => {
    // Anchored by its foot at bottom 148, above D30's pill row, growing upward; D27's first sentence under the tag row
    expect(declarationsOf('.flight-readout.is-phone')).toEqual({ left: '24px', right: '24px', top: 'auto', bottom: '148px', width: 'auto' });
    expect(declarationsOf('.flight-readout__note')).toEqual({ margin: '8px 0 14px', 'max-width': '330px', 'font-size': '13px', 'line-height': '1.45', color: 'var(--look-ink-3)' });
    expect(declarationsOf('.flight-readout.is-phone h1')).toEqual({ display: 'none' });
    expect(declarationsOf('.flight-readout.is-phone .look-tag')).toEqual({ 'margin-bottom': '0' });
    expect(declarationsOf('.flight-readout.is-phone .flight-readout__stats')).toEqual({ gap: '12px', 'margin-top': '0', 'padding-top': '0', 'border-top': '0' });
    expect(declarationsOf('.flight-readout.is-phone .flight-readout__stat b')).toEqual({ 'font-weight': '300', 'font-size': '40px' });
    expect(declarationsOf('.flight-readout.is-phone .flight-readout__stat small')).toEqual({ 'font-size': '15px' });
    expect(declarationsOf('.flight-readout.is-phone .flight-readout__stat span')).toEqual({ 'margin-top': '6px' });
  });

  it('sets the no-match screen as #ump-photo does, its warnings under the button, the photo moving with it', () => {
    expect(declarationsOf('.reveal-phone-scroll')).toEqual({ position: 'fixed', inset: '0', 'container-type': 'size', 'overflow-y': 'auto', 'overscroll-behavior': 'contain', 'pointer-events': 'auto' });
    expect(declarationsOf('.reveal-status.is-unmatched.is-phone')).toEqual({ position: 'relative', left: 'auto', right: 'auto', top: 'auto', bottom: 'auto', width: 'auto', padding: 'calc(100cqh - 190px) 24px 40px' });
    expect(declarationsOf('.reveal-phone-lead')).toEqual({ 'min-height': '118px' });
    expect(declarationsOf('.reveal-status.is-phone .reveal-status__lead')).toEqual({ margin: '0', font: '300 22px / 1.2 var(--look-font-sans)' });
    expect(declarationsOf('.reveal-phone-go')).toEqual({ display: 'flex', 'justify-content': 'center' });
    expect(declarationsOf('.reveal-status.is-phone .reveal-status__warns')).toEqual({ margin: '24px 0 0' });
    expect(declarationsOf(':root[data-phone-scroll] .alb-source-stage > img, :root[data-phone-scroll] .alb-source-stage > video')).toEqual({ translate: '0 calc(-1 * var(--phone-scroll, 0px))' });
  });

  it('puts the close circle and the views in the top row, 20 px in, 60 px down', () => {
    expect(declarationsOf('.reveal-phone-top')).toEqual({ position: 'fixed', left: '20px', right: '20px', top: '60px', height: '44px', 'z-index': '35', display: 'flex', 'align-items': 'center', 'justify-content': 'space-between' });
    expect(declarationsOf('.reveal-phone-top .look-views__item')).toEqual({ padding: '0 14px' });
  });
});
