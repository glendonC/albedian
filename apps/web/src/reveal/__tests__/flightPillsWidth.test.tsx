// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession, ObservationSolution } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { RevealPhoto } from '../RevealPhoto.js';
import { phonePillsFit } from '../phonePillsRow.js';
import { CraftPicker, PHONE_PILL_NAME } from '../../spatial/flight/PilotPieces.js';
import type { Craft } from '../../spatial/flight/crafts.js';
import { CRAFT_CHOICES } from '../../spatial/flight/pilotReadout.js';

// flight-pills-width-one (UIUX-phone3d-READY.md P1 and P2, DECIDED-BY-LEAD at the lead's line stamped 06:24 on 29 Nov):
// on the phone the craft pill takes the craft's own source's short name where it gives one, and where a full name with
// no short form does not fit beside the photo-view pill the row stacks by the records' own rule.

vi.mock('../../spatial/flight/FlightStarsLayer.js', async () => {
  const { createElement: h } = await import('react');
  return { FlightStarsLayer: () => h('div', { 'data-testid': 'flight-stars' }) };
});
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
      return h('div', { 'data-testid': 'real-sky' });
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The record's measures [tested in the UIUX worktree, main 3d9b8f0fc]: the craft pill is its name plus 74.0 px, the
// photo-view pill its name plus 42.1 px; the row from left 24 to the window's edge less 24; Geist 400 16 px.
const CRAFT_PILL_EXTRA_PX = 74.0;
const VIEW_PILL_EXTRA_PX = 42.1;
const VIEW_NAME_PX = { "Your photo's view": 124.7, "Sample photo's view": 147.4 } as const;
const PHONE_WIDTHS_PX = [375, 390, 402] as const;
const rowPx = (windowPx: number) => windowPx - 24 - 24;

// P1's table: entry, full name in the hangar, pill name, the pill name's width in the pill's font
const P1: ReadonlyArray<readonly [string, string, string, number]> = [
  ['jwst', 'James Webb Space Telescope', 'Webb', 41.5],
  ['astronaut-emu', 'Extravehicular Mobility Unit', 'EMU', 34.3],
  ['hubble', 'Hubble Space Telescope', 'Hubble', 51.0],
  ['apollo-lm', 'Apollo Lunar Module', 'LM', 22.2],
  ['aces', 'Advanced Crew Escape Suit', 'ACES', 40.7],
  ['shuttle', 'Space Shuttle', 'Shuttle', 51.4],
  ['iss', 'International Space Station', 'ISS', 24.1],
  ['spitzer', 'Spitzer Space Telescope', 'Spitzer', 51.0],
  ['mro', 'Mars Reconnaissance Orbiter', 'MRO', 35.6],
  ['deep-space-1', 'Deep Space 1', 'DS1', 27.0],
  ['mars-global-surveyor', 'Mars Global Surveyor', 'MGS', 34.8],
  ['near-shoemaker', 'NEAR Shoemaker', 'NEAR', 41.7],
  ['mark-iii', 'Mark III spacesuit', 'Mark III', 52.7],
];
// P2: the crafts whose own page gives no shorter name keep their full name
const P2_IDS = ['new-horizons', 'mercury-suit', 'gemini-suit', 'parker-solar-probe', 'messenger', 'van-allen-probes', 'deep-impact', 'viking-lander', 'apollo-soyuz', 'perseverance', 'mars-odyssey', 'voyager-2', 'pioneer-10', 'osiris-rex', 'clementine'];

describe('P1: the phone pill names', () => {
  it('names the thirteen crafts the record lists by their sources\' short names, and no other craft', () => {
    expect(Object.entries(PHONE_PILL_NAME).sort()).toEqual(P1.map(([id, , name]) => [id, name]).sort());
  });

  it('gives each short name to the hangar entry whose full name the record quotes', () => {
    for (const [id, full] of P1) expect(CRAFT_CHOICES.find((c) => c.id === id)?.name).toBe(full);
  });

  it.each(PHONE_WIDTHS_PX)('fits every short name beside either photo-view pill at %i px', (w) => {
    for (const [, , , textPx] of P1) {
      for (const viewPx of Object.values(VIEW_NAME_PX)) {
        expect(phonePillsFit(rowPx(w), textPx + CRAFT_PILL_EXTRA_PX, viewPx + VIEW_PILL_EXTRA_PX)).toBe(true);
      }
    }
  });
});

describe('The pill row fits within 1 px, else it stacks', () => {
  it('stands the sample night\'s row whole at 390 (0.3 px over) and stacks it at 375, as the record measures', () => {
    const yourView = 68.8 + CRAFT_PILL_EXTRA_PX;
    const sampleView = VIEW_NAME_PX["Sample photo's view"] + VIEW_PILL_EXTRA_PX;
    expect(phonePillsFit(rowPx(390), yourView, sampleView)).toBe(true);
    expect(phonePillsFit(rowPx(402), yourView, sampleView)).toBe(true);
    expect(phonePillsFit(rowPx(375), yourView, sampleView)).toBe(false);
  });

  it('holds the bound at exactly 1 px over and 10 px between the pills', () => {
    expect(phonePillsFit(342, 160, 173)).toBe(true);
    expect(phonePillsFit(342, 160, 173.01)).toBe(false);
    expect(phonePillsFit(342, 100, 233)).toBe(true);
    expect(phonePillsFit(342, 100, 233.01)).toBe(false);
  });

  it.each(PHONE_WIDTHS_PX)('stacks the widest full name (a pill of 292.9 px) at %i px', (w) => {
    expect(phonePillsFit(rowPx(w), 292.9, VIEW_NAME_PX["Your photo's view"] + VIEW_PILL_EXTRA_PX)).toBe(false);
    expect(292.9).toBeLessThanOrEqual(rowPx(w));
  });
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
  vi.restoreAllMocks();
});

const q = (s: string) => document.querySelector(s);
const pillText = () => q('.look-second--with-circle')!.textContent;

describe('The craft pill on the phone', () => {
  const show = (id: string, phone: boolean) =>
    act(() => root.render(createElement(CraftPicker, { craft: { id } as Craft, onPick: () => {}, phone })));

  it('shows each P1 craft by its short name on the phone and by its full name on the laptop', () => {
    for (const [id, full, short] of P1) {
      show(id, true);
      expect(pillText()).toBe(short);
      show(id, false);
      expect(pillText()).toBe(full);
    }
  });

  it('keeps the full name of every craft whose own page gives no shorter one', () => {
    for (const id of P2_IDS) {
      const full = CRAFT_CHOICES.find((c) => c.id === id)!.name;
      show(id, true);
      expect(pillText()).toBe(full);
    }
  });
});

function rigelThere(): ObservationSession {
  const session = poseSession({ ...sample('plate_calibrated') } as ObservationSolution);
  const rigel = session.observationSolution!.findings.find((f) => f.title === 'Rigel')!;
  return { ...session, selectedFindingId: rigel.id } as ObservationSession;
}

// The layout's widths as a browser lays them out: the row from left 24 to the edge less 24, the craft pill, the
// photo-view pill (jsdom lays nothing out, so each is given)
function laidOut(windowPx: number, craftPillPx: number, viewPillPx: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const width = this.matches('[data-testid="flight-pills"]')
      ? rowPx(windowPx)
      : this.matches('.flight-pills > .look-second--with-circle, .flight-pills > * > .look-second--with-circle')
        ? craftPillPx
        : this.matches('[data-testid="cone-pill"]')
          ? viewPillPx
          : 0;
    return { top: 0, bottom: width > 0 ? 44 : 0, left: 24, right: 24 + width, width, height: width > 0 ? 44 : 0, x: 24, y: 0, toJSON: () => ({}) } as DOMRect;
  });
}

function showPhone(windowW: number, windowH: number, more: Partial<ComponentProps<typeof RevealPhoto>> = {}) {
  act(() => {
    root.render(
      createElement(RevealPhoto, {
        session: rigelThere(),
        onSelectFinding: () => {},
        onHome: () => {},
        viewportWidthPx: windowW,
        viewportHeightPx: windowH,
        phone: true,
        flight: { name: 'Rigel', toStarLy: 1, fromEarthLy: 859.4 },
        ...more,
      })
    );
  });
}

const host = () => q('.flight-pills-host')!;
const yourPhotoView = VIEW_NAME_PX["Your photo's view"] + VIEW_PILL_EXTRA_PX;

describe('P2: the upright phone row stacks where it does not fit', () => {
  it.each([
    [375, 812],
    [390, 844],
    [402, 874],
    [402, 650],
  ])('stands one row for a short name and stacks for a long full name at %i by %i', (w, h) => {
    laidOut(w, 34.3 + CRAFT_PILL_EXTRA_PX, yourPhotoView);
    showPhone(w, h);
    expect(host().hasAttribute('data-upright-stacked')).toBe(false);
    act(() => root.unmount());
    root = createRoot(container);
    vi.restoreAllMocks();
    laidOut(w, 292.9, yourPhotoView);
    showPhone(w, h);
    expect(host().hasAttribute('data-upright-stacked')).toBe(true);
  });

  it('stacks in the photo view as well, where the phone row keeps the craft pill', () => {
    laidOut(390, 292.9, yourPhotoView);
    showPhone(390, 844);
    act(() => (q('[data-testid="cone-pill"]') as HTMLElement).click());
    expect(q('[data-testid="cone-readout"]')).not.toBeNull();
    expect(host().hasAttribute('data-upright-stacked')).toBe(true);
  });

  it('leaves the row whole where nothing is laid out (no width read)', () => {
    showPhone(390, 844);
    expect(host().hasAttribute('data-upright-stacked')).toBe(false);
  });

  // Widths that would not stand side by side in the row, so only the guard keeps these two whole
  it('leaves the sideways row to its own rule', () => {
    laidOut(844, 700, yourPhotoView);
    showPhone(844, 390);
    expect(host().hasAttribute('data-upright-stacked')).toBe(false);
  });

  it('never stacks the laptop\'s row', () => {
    laidOut(1440, 1300, yourPhotoView);
    showPhone(1440, 900, { phone: false });
    expect(host().hasAttribute('data-upright-stacked')).toBe(false);
  });
});

const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.resolve(here, '../../styles/reveal.css'), 'utf8');
const rule = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};

describe('P2: the stack\'s place (reveal.css)', () => {
  it('puts the photo-view pill on the row\'s line at 712 in 844 and the craft pill 8 px above it at its own width', () => {
    expect(rule('.flight-pills.is-phone')).toContain('top: calc(100% - 132px);');
    const stacked = rule('.flight-pills-host[data-upright-stacked] .flight-pills.is-phone');
    // 132 + 44 (the craft pill) + 8 (the gap): the craft pill's top at 660 in 844, the photo-view pill's at 712
    expect(stacked).toContain('top: calc(100% - 184px);');
    expect(stacked).toContain('flex-direction: column;');
    expect(stacked).toContain('align-items: flex-start;');
    expect(stacked).toContain('gap: 8px;');
  });

  it('raises the readout\'s foot by the craft pill and the gap (52 px) to keep its 16 px', () => {
    expect(rule('.flight-readout.is-phone')).toContain('bottom: 148px;');
    expect(rule('.reveal-photo:has(.flight-pills-host[data-upright-stacked]) .flight-readout.is-phone')).toContain('bottom: 200px;');
  });
});
