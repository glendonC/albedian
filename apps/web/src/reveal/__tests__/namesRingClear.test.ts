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
import { pressedMark, type Box } from '../markPress.js';
import { revealMarks, type RevealMark } from '../revealMarks.js';
import { RevealPhoto } from '../RevealPhoto.js';

vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  return { ...original, RealSkyLayer: () => null };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// names-ring-clear-one (N5 in UIUX-first-use-wow-READY.md, DECIDED-BY-LEAD at the line stamped 17:23 on 29 Nov, on
// FIELD's note that on the sample night Altair's name is drawn over Tarazed's ring, so a press on Tarazed's ring opened
// Altair): the name rules N1 and N2 stand and nothing drawn changes; a press inside a star's own ring belongs to that
// star, also where a brighter neighbour's name is drawn across it; a press on a name anywhere outside another star's ring
// still opens the name's star; keyboard order and the accessible names unchanged.
//
// The night is the public sample rp-b-16 as the reveal reads it (fixtures/rpb16NightMarks.json) with each name's width
// as Chrome lays it out in the app with Geist loaded (fixtures/rpb16NameWidths.json), at FIELD's laptop size (1512 by
// 900), the built check's (1440 by 900) and two phone sizes.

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
/** A name's box as reveal.css lays it out about its mark's centre (the names-drawn-width-one measure). */
function nameBoxAt(at: { xPx: number; yPx: number }, name: string, o: { phone: boolean; picked: boolean; deepSky: boolean; left: boolean }): Box {
  const size = o.picked ? 15 : o.phone ? 11 : 13;
  const gap = o.picked ? 25 : o.deepSky ? 12 : o.phone ? 16 : 19;
  const width = drawnWidth(o.phone)(name, o.picked);
  const x0 = o.left ? at.xPx - gap - width : at.xPx + gap;
  return { x0, x1: x0 + width, y0: at.yPx - size / 2, y1: at.yPx + size / 2 };
}
const nameBox = (phone: boolean) => (m: RevealMark): Box | null =>
  m.name === null ? null : nameBoxAt(m, m.name, { phone, picked: m.picked, deepSky: m.deepSky !== null, left: m.nameOnLeft });
/** A mark's own ring as drawn with its ticks (MarkGlyph): a star 12 px on the laptop and 9 at phone width, else 7 at most. */
const ringReach = (phone: boolean) => (m: RevealMark) => (m.kind === 'catalog' ? (phone ? 9 : 12) : 7);
/** The square that holds a mark's ring: a point outside it is outside the ring. */
const ringBox = (phone: boolean) => (m: RevealMark): Box => {
  const r = ringReach(phone)(m);
  return { x0: m.xPx - r, x1: m.xPx + r, y0: m.yPx - r, y1: m.yPx + r };
};
const holds = (b: Box, p: { xPx: number; yPx: number }) => p.xPx >= b.x0 && p.xPx <= b.x1 && p.yPx >= b.y0 && p.yPx <= b.y1;
/** The first point across a name's middle line, a pixel apart, that lies outside every ring. */
function clearOfRings(name: Box, marks: readonly RevealMark[], phone: boolean): { xPx: number; yPx: number } {
  const yPx = (name.y0 + name.y1) / 2;
  for (let xPx = name.x0 + 0.5; xPx < name.x1; xPx += 1) if (!marks.some((m) => holds(ringBox(phone)(m), { xPx, yPx }))) return { xPx, yPx };
  throw new Error('no point of the name lies clear of every ring');
}
const meets = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

const SIZES = [
  { w: 1512, h: 900, phone: false },
  { w: 1440, h: 900, phone: false },
  { w: 390, h: 844, phone: true },
  { w: 402, h: 714, phone: true },
] as const;
const LAPTOPS = SIZES.filter((s) => !s.phone);
const marksAt = ({ w, h, phone }: (typeof SIZES)[number]) => revealMarks(session, w, h, { phone, deepSky: TABLE, nameWidthPx: drawnWidth(phone), scrollTopPx: 0 });
const byTitle = (marks: RevealMark[], title: string) => {
  const mark = marks.find((m) => m.finding.title === title);
  if (!mark) throw new Error(`${title} is not marked`);
  return mark;
};
const press = (marks: RevealMark[], phone: boolean, at: { xPx: number; yPx: number }) =>
  pressedMark(marks, at, nameBox(phone), ringReach(phone))?.finding.title ?? null;

describe('names-ring-clear-one: a press inside a star\'s own ring opens that star (N5)', () => {
  for (const size of LAPTOPS) {
    it(`draws Altair's name across Tarazed's ring at ${size.w} by ${size.h}, the overlap N5 rules`, () => {
      const marks = marksAt(size);
      const altair = byTitle(marks, 'Altair');
      const tarazed = byTitle(marks, 'Tarazed');
      expect(altair.name).toBe('Altair');
      expect(meets(nameBox(false)(altair)!, ringBox(false)(tarazed))).toBe(true);
    });

    it(`opens Tarazed at its ring's centre and Altair at its own ring and on its name clear of any ring at ${size.w} by ${size.h}`, () => {
      const marks = marksAt(size);
      const altair = byTitle(marks, 'Altair');
      const tarazed = byTitle(marks, 'Tarazed');
      expect(press(marks, false, tarazed)).toBe('Tarazed');
      // Inside Tarazed's ring where Altair's name is drawn across it
      const name = nameBox(false)(altair)!;
      const ring = ringBox(false)(tarazed);
      const across = { xPx: (Math.max(name.x0, ring.x0) + Math.min(name.x1, ring.x1)) / 2, yPx: (Math.max(name.y0, ring.y0) + Math.min(name.y1, ring.y1)) / 2 };
      expect(Math.hypot(across.xPx - tarazed.xPx, across.yPx - tarazed.yPx)).toBeLessThanOrEqual(ringReach(false)(tarazed));
      expect(holds(name, across)).toBe(true);
      expect(press(marks, false, across)).toBe('Tarazed');
      expect(press(marks, false, altair)).toBe('Altair');
      expect(press(marks, false, { xPx: altair.xPx - 6, yPx: altair.yPx })).toBe('Altair');
      // On Altair's name, clear of every ring (its leading end lies in Tarazed's ring)
      expect(holds(ringBox(false)(tarazed), { xPx: name.x0 + 0.5, yPx: (name.y0 + name.y1) / 2 })).toBe(true);
      expect(press(marks, false, clearOfRings(name, marks, false))).toBe('Altair');
    });
  }

  for (const size of SIZES) {
    it(`opens every mark of the night at its own ring's centre at ${size.w} by ${size.h}`, () => {
      const marks = marksAt(size);
      expect(marks.filter((m) => m.name !== null).length).toBeGreaterThan(0);
      for (const mark of marks) expect(press(marks, size.phone, mark), mark.finding.title).toBe(mark.finding.title);
    });

    it(`opens a name's own star on every point of it clear of another ring and another name at ${size.w} by ${size.h}`, () => {
      const marks = marksAt(size);
      let tried = 0;
      for (const mark of marks) {
        const box = nameBox(size.phone)(mark);
        if (box === null) continue;
        for (let x = box.x0; x <= box.x1; x += 2) {
          for (let y = box.y0; y <= box.y1; y += 2) {
            const p = { xPx: x, yPx: y };
            const others = marks.filter((m) => m !== mark);
            if (others.some((m) => holds(ringBox(size.phone)(m), p) || (nameBox(size.phone)(m) !== null && holds(nameBox(size.phone)(m)!, p)))) continue;
            tried += 1;
            expect(press(marks, size.phone, p), `${mark.name} at ${x}, ${y}`).toBe(mark.finding.title);
          }
        }
      }
      expect(tried).toBeGreaterThan(0);
    });
  }
});

describe('names-ring-clear-one: in the reveal', () => {
  for (const size of LAPTOPS) {
    it(`opens Tarazed on a press at its ring's centre, whichever button takes it, at ${size.w} by ${size.h}; keys and names unchanged`, async () => {
      forgetDeepSkyTable();
      vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === DEEP_SKY_CATALOG_URL ? new Response(TABLE_FILE) : new Response('', { status: 404 }))));
      // A layout engine stands in for jsdom's: fonts in, each name its width as Chrome drew it, and each drawn name laid
      // out about its mark as reveal.css lays it (the marks' layer at the window's corner, so a client point is a layer point)
      const fonts = Object.assign(new EventTarget(), { status: 'loaded', ready: Promise.resolve() });
      Object.defineProperty(document, 'fonts', { configurable: true, get: () => fonts });
      const rect = HTMLElement.prototype.getBoundingClientRect;
      const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (!this.classList.contains('reveal-mark__name')) return rect.call(this);
        const owner = this.parentElement!;
        const picked = owner.classList.contains('is-picked');
        const phone = this.closest('.reveal-photo')?.classList.contains('is-phone') ?? false;
        const name = this.textContent ?? '';
        if (owner.tagName !== 'BUTTON') return new DOMRect(0, 0, drawnWidth(phone)(name, picked), 13);
        const at = { xPx: parseFloat(owner.style.left), yPx: parseFloat(owner.style.top) };
        const b = nameBoxAt(at, name, { phone, picked, deepSky: owner.classList.contains('is-deepsky'), left: owner.classList.contains('is-left') });
        return new DOMRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
      });
      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);
      const opened: string[] = [];
      try {
        await act(async () => {
          root.render(
            createElement(RevealPhoto, { session, onSelectFinding: (id: string) => opened.push(id), onHome: () => {}, viewportWidthPx: size.w, viewportHeightPx: size.h })
          );
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
        const findings = session.observationSolution!.findings;
        const idOf = (title: string) => findings.find((f) => f.title === title)!.id;
        const button = (title: string) => container.querySelector<HTMLButtonElement>(`[data-testid="reveal-mark-${idOf(title)}"]`)!;
        const altair = button('Altair');
        const tarazed = button('Tarazed');
        const centre = (el: HTMLElement) => ({ xPx: parseFloat(el.style.left), yPx: parseFloat(el.style.top) });
        const t = centre(tarazed);
        // The press lands on Altair's name drawn across the ring (the browser's target there) or on Tarazed's own button
        const altairName = altair.querySelector('.reveal-mark__name')!.getBoundingClientRect();
        expect(t.xPx >= altairName.left && t.xPx <= altairName.right && t.yPx >= altairName.top && t.yPx <= altairName.bottom).toBe(true);
        const click = (el: Element, p: { xPx: number; yPx: number }, detail = 1) =>
          act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail, clientX: p.xPx, clientY: p.yPx })));
        click(altair.querySelector('.reveal-mark__name')!, t);
        click(tarazed, t);
        // On Altair's name 11 px above Tarazed's centre, inside the ring's 12 px reach: Tarazed; on the name's top edge,
        // past the reach: Altair
        expect(t.yPx - 11).toBeGreaterThanOrEqual(altairName.top);
        expect(t.yPx - altairName.top).toBeGreaterThan(12);
        click(altair.querySelector('.reveal-mark__name')!, { xPx: t.xPx, yPx: t.yPx - 11 });
        click(altair.querySelector('.reveal-mark__name')!, { xPx: t.xPx, yPx: altairName.top });
        // Altair's own centre, and a point on Altair's name clear of any ring
        const a = centre(altair);
        click(altair, a);
        const marks = revealMarks(session, size.w, size.h, { phone: false, deepSky: TABLE, nameWidthPx: drawnWidth(false), scrollTopPx: 0 });
        const box = { x0: altairName.left, y0: altairName.top, x1: altairName.right, y1: altairName.bottom };
        click(altair.querySelector('.reveal-mark__name')!, clearOfRings(box, marks, false));
        // A key press on the focused Altair carries no pointer: Altair, as before, though its point is Tarazed's centre
        click(altair, t, 0);
        expect(opened).toEqual([idOf('Tarazed'), idOf('Tarazed'), idOf('Tarazed'), idOf('Altair'), idOf('Altair'), idOf('Altair'), idOf('Altair')]);
        // Keyboard order and the accessible names: the drawn order (predicted first, then the rest), each its own name
        const order = [...marks.filter((m) => m.kind === 'predicted'), ...marks.filter((m) => m.kind !== 'predicted')].map((m) => `reveal-mark-${m.finding.id}`);
        expect([...container.querySelectorAll('.reveal-mark')].map((el) => el.getAttribute('data-testid'))).toEqual(order);
        expect(altair.getAttribute('aria-label')).toContain('Altair');
        expect(tarazed.getAttribute('aria-label')).toContain('Tarazed');
        // marks-one-tab-stop-one (RULED 12:09 on 30 Nov) changed the Tab order since: the marks are one Tab stop, each
        // reached by the arrows, so both stay pressable and the layer holds exactly one stop
        expect(altair.hasAttribute('inert')).toBe(false);
        expect(tarazed.hasAttribute('inert')).toBe(false);
        expect([...container.querySelectorAll<HTMLButtonElement>('.reveal-mark')].filter((el) => el.tabIndex === 0)).toHaveLength(1);
      } finally {
        act(() => root.unmount());
        container.remove();
        spy.mockRestore();
        delete (document as { fonts?: unknown }).fonts;
        vi.unstubAllGlobals();
      }
    });
  }
});
