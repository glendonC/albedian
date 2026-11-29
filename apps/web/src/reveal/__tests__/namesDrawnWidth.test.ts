// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { ObservationSolutionSchema, type ObservationSession, type SampleAsset } from '@albedian/contracts';
import { buildSessionFromSampleAsset } from '../../services/apiClient.js';
import { DEEP_SKY_CATALOG_URL, forgetDeepSkyTable, parseDeepSkyTable } from '../deepSky.js';
import { markRingPx, pressedMark, type Box } from '../markPress.js';
import { revealMarks, type RevealMark } from '../revealMarks.js';
import { RevealPhoto } from '../RevealPhoto.js';

vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  return { ...original, RealSkyLayer: () => null };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// names-drawn-width-one (WEB-UX's QUESTION, DECIDED-BY-LEAD at the line stamped 06:05 on 29 Nov): the two name rules as
// recorded (UIUX-first-use-wow-READY.md N1 and N2) run on each name's drawn width in place of the estimate of 0.56 em a
// letter. On the sample night at 1440 by 900 the estimate made Altair's name 43.7 px where it is drawn 30.7, so N1 refused
// Tarazed's right side and its name stood on its left over Altair's ring, and a press on Altair, the brightest star of
// the night and the first a person presses, opened Tarazed (D4 opens a pressed name's star).
//
// The night is the public sample rp-b-16 as the reveal reads it (fixtures/rpb16NightMarks.json: its asset and kept solve,
// reduced to the marks it draws) with each name's width as Chrome lays it out in the app with Geist loaded
// (fixtures/rpb16NameWidths.json).

const here = path.dirname(fileURLToPath(import.meta.url));
const NIGHT = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/rpb16NightMarks.json'), 'utf8')) as { asset: SampleAsset; solution: unknown };
const WIDTHS = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/rpb16NameWidths.json'), 'utf8')) as { drawnWidths: Record<string, [number, number, number]> };
const TABLE_FILE = fs.readFileSync(path.join(here, '../../../public/catalog/deepsky/openngc.json'), 'utf8');
const TABLE = parseDeepSkyTable(JSON.parse(TABLE_FILE));
const session: ObservationSession = buildSessionFromSampleAsset(NIGHT.asset, ObservationSolutionSchema.parse(NIGHT.solution));

/** A name's drawn width: laptop 13 px, phone 11 px, picked 15 px medium (reveal.css .reveal-mark__name). */
const drawnWidth = (phone: boolean) => (name: string, picked: boolean) => {
  const widths = WIDTHS.drawnWidths[name];
  if (!widths) throw new Error(`no drawn width measured for ${name}`);
  return widths[picked ? 2 : phone ? 1 : 0];
};

/**
 * A drawn name's box as reveal.css lays it out: its gap from the mark's centre (19 px, 16 at phone width, 25 picked, 12
 * for a deep-sky object), its drawn width, and its line of the type's own size centred on the mark (line height 1).
 */
function drawnNameBox(mark: RevealMark, phone: boolean): Box | null {
  if (mark.name === null) return null;
  const size = mark.picked ? 15 : phone ? 11 : 13;
  const gap = mark.picked ? 25 : mark.deepSky !== null ? 12 : phone ? 16 : 19;
  const width = drawnWidth(phone)(mark.name, mark.picked);
  const x0 = mark.nameOnLeft ? mark.xPx - gap - width : mark.xPx + gap;
  return { x0, x1: x0 + width, y0: mark.yPx - size / 2, y1: mark.yPx + size / 2 };
}
/** A star's drawn ring: 24 px across on the laptop, 18 at phone width (the hint-place-one again measure). */
const ringOf = (mark: RevealMark, phone: boolean): Box => {
  const r = phone ? 9 : 12;
  return { x0: mark.xPx - r, x1: mark.xPx + r, y0: mark.yPx - r, y1: mark.yPx + r };
};
const meets = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

const SIZES = [
  { w: 1440, h: 900, phone: false },
  { w: 390, h: 844, phone: true },
] as const;
const marksAt = ({ w, h, phone }: (typeof SIZES)[number]) => revealMarks(session, w, h, { phone, deepSky: TABLE, nameWidthPx: drawnWidth(phone), scrollTopPx: 0 });
const byTitle = (marks: RevealMark[], title: string) => {
  const mark = marks.find((m) => m.finding.title === title);
  if (!mark) throw new Error(`${title} is not marked`);
  return mark;
};

describe('the sample night on each name\'s drawn width (names-drawn-width-one)', () => {
  it('reads the night as the reveal does: Altair, Tarazed and Alshain matched on its verified solve', () => {
    const marks = marksAt(SIZES[0]);
    expect(marks.filter((m) => m.kind === 'catalog').length).toBe(43);
    for (const title of ['Altair', 'Tarazed', 'Alshain']) expect(byTitle(marks, title).kind).toBe('catalog');
  });

  it('puts Tarazed\'s name on its right on the laptop, over no ring', () => {
    const marks = marksAt(SIZES[0]);
    const tarazed = byTitle(marks, 'Tarazed');
    expect(tarazed.name).toBe('Tarazed');
    expect(tarazed.nameOnLeft).toBe(false);
    const box = drawnNameBox(tarazed, false)!;
    expect(marks.filter((m) => m !== tarazed && meets(box, ringOf(m, false))).map((m) => m.finding.title)).toEqual([]);
  });

  it('leaves Altair\'s ring clear of every other star\'s name on the laptop', () => {
    const marks = marksAt(SIZES[0]);
    const altair = byTitle(marks, 'Altair');
    const over = marks.filter((m) => m !== altair && m.name !== null && meets(drawnNameBox(m, false)!, ringOf(altair, false)));
    expect(over.map((m) => m.name)).toEqual([]);
  });

  for (const size of SIZES) {
    it(`opens Altair on a press at Altair's own centre at ${size.w} by ${size.h}`, () => {
      const marks = marksAt(size);
      const altair = byTitle(marks, 'Altair');
      const pressed = pressedMark(marks, { xPx: altair.xPx, yPx: altair.yPx }, (m) => drawnNameBox(m, size.phone), (m) => markRingPx(m, size.phone));
      expect(pressed?.finding.title).toBe('Altair');
    });
  }

  it('keeps every drawn star name inside the photo and off every brighter star\'s name by more than 8 px (N1)', () => {
    for (const size of SIZES) {
      const marks = marksAt(size);
      const named = marks
        .filter((m) => m.kind === 'catalog' && m.name !== null)
        .sort((a, b) => (a.finding.catalogRef?.apparentMagnitude ?? 99) - (b.finding.catalogRef?.apparentMagnitude ?? 99));
      named.forEach((mark, i) => {
        const box = drawnNameBox(mark, size.phone)!;
        for (const brighter of named.slice(0, i)) {
          const other = drawnNameBox(brighter, size.phone)!;
          const into = meets(box, other) ? Math.min(Math.min(box.x1, other.x1) - Math.max(box.x0, other.x0), Math.min(box.y1, other.y1) - Math.max(box.y0, other.y0)) : 0;
          expect(into, `${mark.name} into ${brighter.name}`).toBeLessThanOrEqual(8);
        }
      });
    }
  });
});

describe('the reveal hands each name as laid out to the name rules (names-drawn-width-one)', () => {
  it('draws Tarazed\'s name on its right on the sample night at 1440 by 900, where the estimate drew it on its left', async () => {
    forgetDeepSkyTable();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === DEEP_SKY_CATALOG_URL ? new Response(TABLE_FILE) : new Response('', { status: 404 }))));
    // A layout engine stands in for jsdom's: fonts in, and each name its width as Chrome drew it in the reveal
    const fonts = Object.assign(new EventTarget(), { status: 'loaded', ready: Promise.resolve() });
    Object.defineProperty(document, 'fonts', { configurable: true, get: () => fonts });
    const rect = HTMLElement.prototype.getBoundingClientRect;
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (!this.classList.contains('reveal-mark__name')) return rect.call(this);
      const phone = this.closest('.reveal-photo')?.classList.contains('is-phone') ?? false;
      return new DOMRect(0, 0, drawnWidth(phone)(this.textContent ?? '', this.parentElement!.classList.contains('is-picked')), 13);
    });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(RevealPhoto, { session, onSelectFinding: () => {}, onHome: () => {}, viewportWidthPx: 1440, viewportHeightPx: 900 }));
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      const tarazed = session.observationSolution!.findings.find((f) => f.title === 'Tarazed')!;
      const mark = container.querySelector(`[data-testid="reveal-mark-${tarazed.id}"]`)!;
      expect(mark.querySelector('.reveal-mark__name')?.textContent).toBe('Tarazed');
      expect(mark.classList.contains('is-left')).toBe(false);
    } finally {
      act(() => root.unmount());
      container.remove();
      spy.mockRestore();
      delete (document as { fonts?: unknown }).fonts;
      vi.unstubAllGlobals();
    }
  });
});
