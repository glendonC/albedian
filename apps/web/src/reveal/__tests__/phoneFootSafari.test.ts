import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

// phone-foot-safari-one (UIUX-phone-foot-safari-NOTE.md and item 2b of UIUX-phone-textsize-READY.md, RULED by the lead
// at 07:43 on 30 Nov): every phone block still placed at a fixed top of the 844 px design frame stands instead from the
// window's own foot at its distance from that foot today, as item 2's Ask out loud already does (top: calc(100% - 72px)),
// so at 390 by 844 nothing moves and in Safari's shorter window, under its floating bar, each rises clear of the bar.
// The scrolling no-match screens read the window's height through their scroll as a size container (100cqh); a padding
// given in percent would read the width. The working screen's lower photo fade follows the photo slot's foot, which
// rises in a shorter window and stays at 638 in a taller one (phoneSlotIn).

const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.resolve(here, '../../styles/reveal.css'), 'utf8');

/** The one root rule with this selector, its declarations. */
function rule(selector: string): Record<string, string> {
  const found: Record<string, string>[] = [];
  postcss.parse(css).walkRules((r) => {
    if (r.parent?.type !== 'root' || r.selector.replace(/\s+/g, ' ') !== selector) return;
    const decls: Record<string, string> = {};
    r.walkDecls((d) => void (decls[d.prop] = d.value.replace(/\s+/g, ' ')));
    found.push(decls);
  });
  expect(found, selector).toHaveLength(1);
  return found[0]!;
}

/** A length as it lays out in a window `h` px tall: 100% and 100cqh are the window's height (the box is the window). */
function at(value: string, h: number): number {
  const expr = value
    .replace(/min\(100(?:%|cqh), 844px\)/g, String(Math.min(h, 844)))
    .replace(/100cqh|100%/g, String(h))
    .replace(/px/g, '')
    .replace(/^calc\((.*)\)$/, '$1');
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*(?:([+-])\s*(\d+(?:\.\d+)?))?\s*$/.exec(expr);
  if (!m) throw new Error(`not a foot length: ${value}`);
  const a = Number(m[1]);
  return m[2] === undefined ? a : m[2] === '+' ? a + Number(m[3]) : a - Number(m[3]);
}

const FRAME = 844;
const SAFARI = 744; // about 100 px less above iPhone Safari's floating bar (WEB-UX's simulator walk)
const TALL = 932;

// [selector, property, today's place in the 844 frame (a top, or for `bottom` the distance from the top)]
const TOPS: ReadonlyArray<readonly [string, 'top' | 'padding-top' | 'bottom' | 'height', number]> = [
  // the no-match screen and a clip's no-match
  ['.reveal-status.is-unmatched.is-phone', 'padding-top', 654],
  ['.reveal-status.is-unmatched.is-phone.is-clip:not(.is-refused)', 'padding-top', 772],
  // the refused state after Solve from here
  ['.reveal-status.is-unmatched.is-phone.is-refused > .look-tag', 'top', 614],
  ['.reveal-status.is-unmatched.is-phone.is-refused > .reveal-status__lead', 'top', 654],
  ['.reveal-status.is-unmatched.is-phone.is-refused > .align-refused__kept', 'top', 712],
  ['.reveal-status.is-unmatched.is-phone.is-refused > .reveal-phone-go', 'top', 772],
  ['.reveal-status.is-unmatched.is-phone.is-refused > .reveal-phone-more', 'top', 832],
  // aligning
  ['.align-phone__tag', 'top', 614],
  ['.align-phone__lead', 'top', 654],
  ['.align-phone__help', 'top', 700],
  ['.align-phone__solve', 'top', 772],
  // the working screen
  ['.work-phone-row', 'top', 668],
  ['.work-phone-go', 'top', 772],
  ['.work-phone-why', 'bottom', 654],
  ['.work-phone-early__tag', 'top', 614],
  ['.work-phone-early__from', 'top', 724],
  // restoring
  ['.restore-phone-note', 'top', 662],
  ['.restore-phone-go', 'top', 772],
  ['.restore-phone-why', 'bottom', 654],
  ['.restore-phone-lead', 'bottom', 654],
  ['.restore-phone-versions', 'top', 828],
  ['.restore-phone-wait.is-clip .work-phone-row', 'top', 590],
  ['.restore-phone-lead.is-clip', 'bottom', 576],
  ['.restore-phone-stopped.is-clip .work-phone-row.is-stopped', 'top', 590],
  ['.restore-phone-stopped.is-clip .restore-phone-why', 'bottom', 576],
];

/** Where the block's edge stands from the window's top in a window `h` tall. */
function placeAt(selector: string, prop: (typeof TOPS)[number][1], h: number): number {
  const decls = rule(selector);
  // The padding's first value, the top: a calc() whole, or one length
  if (prop === 'padding-top') return at(/^(calc\([^)]*\)|\S+)/.exec(decls.padding!)![1]!, h);
  if (prop === 'bottom') return h - at(decls.bottom!, h);
  return at(decls[prop]!, h);
}

describe('the phone blocks stand from the window\'s foot (phone-foot-safari-one)', () => {
  it('leaves every block where it is at 390 by 844', () => {
    for (const [selector, prop, top] of TOPS) expect(placeAt(selector, prop, FRAME), selector).toBe(top);
  });

  it("raises every block by the window's shortfall in Safari's shorter window, so each clears its bar", () => {
    for (const [selector, prop, top] of TOPS) expect(placeAt(selector, prop, SAFARI), selector).toBe(top - (FRAME - SAFARI));
    // Show predicted sky on the no-match screen: the sentence's lead block (118) under the padding, so the button at
    // the foot less 72, Ask out loud's own place
    expect(placeAt('.reveal-status.is-unmatched.is-phone', 'padding-top', SAFARI) + 118).toBe(SAFARI - 72);
    expect(rule('.reveal-phone-lead')['min-height']).toBe('118px');
  });

  it('moves every block down with the foot in a taller window, as Ask out loud does', () => {
    for (const [selector, prop, top] of TOPS) expect(placeAt(selector, prop, TALL), selector).toBe(top + (TALL - FRAME));
    expect(at(rule('.ask-bar.is-phone').top!, TALL)).toBe(TALL - 72);
  });

  it("keeps the refused screen's scroll 126 px past the window, as its 970 px was past 844", () => {
    expect(at(rule('.reveal-status.is-unmatched.is-phone.is-refused').height!, FRAME)).toBe(970);
    expect(at(rule('.reveal-status.is-unmatched.is-phone.is-refused').height!, SAFARI)).toBe(SAFARI + 126);
  });

  it("reads the scrolling screens' height through their scroll as a size container", () => {
    expect(rule('.reveal-phone-scroll')['container-type']).toBe('size');
    for (const selector of ['.reveal-status.is-unmatched.is-phone', '.reveal-status.is-unmatched.is-phone.is-refused > .reveal-phone-go']) {
      expect(JSON.stringify(rule(selector)), selector).toContain('100cqh');
      expect(JSON.stringify(rule(selector)), selector).not.toContain('100%');
    }
    // The sideways column keeps its own padding
    expect(rule('.reveal-phone-scroll.is-column .reveal-status.is-unmatched.is-phone').padding).toBe('0 0 44px');
  });

  // phone-foot-clip-tall-one (UIUX-phone-foot-safari-built-NOTE.md, the lead's line of 08:49): on a clip the no-match
  // lead and the refused block are drawn over the clip slot's foot with their 44 px fade, and that foot stays at 638 in
  // a window taller than 844 (bottom: max(206px, calc(100% - 638px))), so they follow it, not the window's foot
  it("keeps a clip's no-match lead and refused block on the clip slot's foot: rising with a shorter window, at 638 in a taller one", () => {
    for (const selector of ['.reveal-status.is-unmatched.is-phone.is-clip .reveal-phone-lead', '.align-refused__block']) {
      const top = rule(selector).top!;
      expect(at(top, FRAME), selector).toBe(638);
      expect(at(top, SAFARI), selector).toBe(538);
      expect(at(top, TALL), selector).toBe(638);
      expect(top, selector).toContain('100cqh');
    }
  });

  it("keeps the working screen's photo fade on the photo slot's foot: rising with a shorter window, at 594 in a taller one", () => {
    const fade = rule('.work-phone-fade').top!;
    expect(at(fade, FRAME)).toBe(594);
    expect(at(fade, SAFARI)).toBe(494);
    expect(at(fade, TALL)).toBe(594);
  });

  it('keeps no block of these screens at a fixed top of the 844 frame', () => {
    const screens = /restore-phone|work-phone|align-phone|align-refused__block|\.is-unmatched\.is-phone/;
    const left: string[] = [];
    postcss.parse(css).walkRules((r) => {
      if (r.parent?.type !== 'root' || !screens.test(r.selector) || /is-column/.test(r.selector)) return;
      r.walkDecls((d) => {
        const v = d.value.replace(/\s+/g, ' ');
        if ((d.prop === 'top' || d.prop === 'padding' || d.prop === 'height') && /^(\d{3,})px\b/.test(v) && Number(/^(\d+)/.exec(v)![1]) >= 400) left.push(`${r.selector} ${d.prop}: ${v}`);
        if (d.prop === 'bottom' && /calc\(100% - \d+px\)/.test(v)) left.push(`${r.selector} ${d.prop}: ${v}`);
      });
    });
    expect(left).toEqual([]);
  });
});
