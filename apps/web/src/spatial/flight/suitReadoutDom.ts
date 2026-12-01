import type { SuitReadoutState } from './suitReadout.js';

import { backpackOf, type PlaceBox, type SuitReadoutAsk } from './suitReadoutPlace.js';

/**
 * suit-readout-place-one: the page side of the held form. It reads what the place needs from the page as laid out (the
 * laptop's readout, `#flight-readout`, as WEB-UX's suit-readout-look-one gives it; the bottom controls; the disclosure
 * column and the views row; the keys card), writes the place on the readout as the two custom properties WEB-UX's
 * `.by-craft` rule reads (WEB-UX-to-SPATIAL-suit-readout-NOTE.md), and draws the hairline from the backpack.
 */

/** The laptop's readout, by the id WEB-UX gives it (none at phone width). */
export const SUIT_READOUT_ID = 'flight-readout';

/** The hairline as LOOK's A2 draws it: a faint line and a small dot at the backpack's edge. */
export const SUIT_HAIRLINE_STROKE = 'rgba(244, 243, 239, 0.22)';
export const SUIT_HAIRLINE_DOT_FILL = 'rgba(244, 243, 239, 0.7)';
export const SUIT_HAIRLINE_DOT_R_PX = 2.5;

function boxOf(el: Element | null | undefined): PlaceBox | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
}


/**
 * The first-use drag hint's line in the laptop readout (RevealPhoto's dragHintShown, at the floor until used): 18 px
 * words on a 24 px line, 12 px under the last line (UIUX-suit-readout-READY.md item 5). LOOK's flow at 1440 by 900 on
 * the follow's first build: the line joined at the floor, the block grew 36 px down, and its foot stood on the controls
 * for a frame, so the guard took it out (SPATIAL's take, 05:04).
 */
export const SUIT_READOUT_REST_LINE_PX = 24 + 12;

/** Whether the first-use drag hint may still join the readout: not yet used on this device (RevealPhoto's own key). */
export function restLineToCome(el: HTMLElement): boolean {
  if (el.querySelector('[data-testid="drag-hint"]')) return false;
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem('albedian.hint.dragLook') !== 'used';
  } catch {
    return true;
  }
}

/**
 * suit-readout-place-one version three (the lead's 07:14 line, AUDIT-D's slowed count): the craft's lines held back from
 * the block (PilotTrip held, RevealPhoto) stand out of its flow while it is in the corner (reveal.css), so neither the
 * corner block nor its fade grows; their height and the margin above them, for the place to count. None once they stand
 * in the flow (under by-craft, where offsetHeight has them) or are shown.
 */
export function heldLinesPx(el: HTMLElement): number {
  const held = el.querySelector<HTMLElement>(':scope > .pilot-trip[data-held]');
  if (!held || typeof getComputedStyle === 'undefined') return 0;
  const css = getComputedStyle(held);
  return css.position === 'absolute' ? held.offsetHeight + (parseFloat(css.marginTop) || 0) : 0;
}

/** The keys card's box while it is open, or null. */
export function keysCardBox(): PlaceBox | null {
  return boxOf(document.querySelector('.keys-help__card'));
}

export function boxesOverlap(a: PlaceBox, b: PlaceBox): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** Whether the readout's details list is open (the lead's ruling: the block goes back to the corner then). */
export function detailsOpen(el: HTMLElement): boolean {
  return el.querySelector('[data-testid="flight-details"]') !== null;
}

/**
 * The place's ask, measured under `.by-craft` (the block's own size there; a transform does not change offsetWidth or
 * offsetHeight), or 'unready' while the class has not reached the page.
 */
export function suitAskOf(el: HTMLElement, craftBox: PlaceBox, starPx: readonly [number, number] | null, glare: SuitReadoutAsk['glare'], windowWidthPx: number, windowHeightPx: number, reservePx = 0, anyClass = false): SuitReadoutAsk | 'unready' {
  if (!anyClass && !el.classList.contains('by-craft')) return 'unready';
  const widthPx = el.offsetWidth;
  // with room below for a line still to come (reservePx: the first-use drag hint, before the floor), so the block is
  // placed for its tallest form and its foot never steps into the controls' 28 px the frame the line joins
  // and the craft's lines held back while it stands in the corner, out of its flow (version three): counted, so it is placed
  // for its whole height before they join
  const heightPx = el.offsetHeight + Math.max(0, reservePx) + heldLinesPx(el);
  const at = el.getBoundingClientRect();
  // the head line's text: from its first part's start (the tag pill) to its last part's end (the craft's name)
  const headRow = el.querySelector('.flight-readout__head');
  const head = headRow?.getBoundingClientRect();
  const first = headRow?.firstElementChild?.getBoundingClientRect();
  const last = headRow?.lastElementChild?.getBoundingClientRect();
  const controls = ['flight-pills', 'ask-bar'].map((id) => boxOf(document.querySelector(`[data-testid="${id}"]`))).filter((b): b is PlaceBox => b !== null);
  const above = [boxOf(document.querySelector('[data-testid="reveal-status"]')), boxOf(document.querySelector('.reveal-nav'))].filter((b): b is PlaceBox => b !== null);
  // what the block keeps out of: the keys card and the craft picker's open list (LOOK's eye, 03:51)
  const keepOut = [keysCardBox(), boxOf(document.querySelector('[data-testid="craft-picker"] [role="listbox"]'))].filter((b): b is PlaceBox => b !== null);
  return {
    craftBox,
    starPx,
    side: null,
    widthPx,
    heightPx,
    headStartPx: first && first.width > 0 ? first.left - at.left : 0,
    headEndPx: last && last.width > 0 ? last.right - at.left : widthPx,
    headMiddlePx: head && head.height > 0 ? head.top - at.top + head.height / 2 : 0,
    tagBox: first && first.width > 0 ? { left: first.left - at.left, top: first.top - at.top, right: first.right - at.left, bottom: first.bottom - at.top } : { left: 0, top: 0, right: 0, bottom: 0 },
    windowWidthPx,
    windowHeightPx,
    controlsTopPx: Math.min(windowHeightPx, ...controls.map((b) => b.top)),
    above,
    keepOut,
    glare,
  };
}

/** The place written on the block (WEB-UX's `--by-craft-x` and `--by-craft-y`), or taken off it; only when it changes. */
export function writeSuitPlace(el: HTMLElement | null, at: readonly [number, number] | null): void {
  if (!el) return;
  const said = at ? `${at[0].toFixed(1)} ${at[1].toFixed(1)}` : '';
  if (el.dataset.suitPlace === said) return;
  if (at) {
    el.style.setProperty('--by-craft-x', `${at[0].toFixed(1)}px`);
    el.style.setProperty('--by-craft-y', `${at[1].toFixed(1)}px`);
    el.dataset.suitPlace = said;
  } else {
    el.style.removeProperty('--by-craft-x');
    el.style.removeProperty('--by-craft-y');
    delete el.dataset.suitPlace;
  }
}

/**
 * The hairline from the backpack to the head line while the block stands by the craft. It is the block's frame, as a
 * card's leader line is (MOTION): drawn in from the backpack with the shade (`data-place="in"`), drawn out with it after
 * the words (`"out"`), and none in the corner (motion.css). Its backpack end follows the craft's box as drawn this frame
 * (`box`, where there is one), held form or not: a line has no words to hop.
 */
export function drawSuitHairline(svg: SVGSVGElement | null, state: SuitReadoutState, box: PlaceBox | null): void {
  if (!svg) return;
  const p = state.place;
  const phase = state.shown.phase;
  const want = state.shown.byCraft && p ? (phase === 'arriving' || phase === 'placed' ? 'in' : 'out') : '';
  if (p && want) {
    const from = box ? backpackOf(box, p.side) : p.hairline.from;
    const line = svg.querySelector('line');
    const dot = svg.querySelector('circle');
    line?.setAttribute('x1', from[0].toFixed(1));
    line?.setAttribute('y1', from[1].toFixed(1));
    line?.setAttribute('x2', p.hairline.to[0].toFixed(1));
    line?.setAttribute('y2', p.hairline.to[1].toFixed(1));
    dot?.setAttribute('cx', from[0].toFixed(1));
    dot?.setAttribute('cy', from[1].toFixed(1));
  }
  if ((svg.getAttribute('data-place') ?? '') === want) return;
  if (want) svg.setAttribute('data-place', want);
  else svg.removeAttribute('data-place');
}
