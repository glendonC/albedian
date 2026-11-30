// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import postcss from 'postcss';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AskBar } from '../AskBar.js';

// askbar-scrim-leaves-one (LEAD ANSWER 30 Nov 06:49; SPATIAL's walk point 7 traced MOTION's dark box): at Back to Moment
// the laptop ask bar's words left, but its fade (reveal.css, 82 percent black behind the bar over Real sky and the there
// screen) stood as a dark box over the returning sky until the photo came back (luma 3 to 18 there against 41 at rest,
// 0.15 to 0.55 s after the press, on the built page). The fade now leaves with the bar's words, by its own animation in
// motion.css as fade-with-words-one has every fade move (nothing transitions it: columnFootFade.test.tsx).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const here = path.dirname(fileURLToPath(import.meta.url));
const reveal = fs.readFileSync(path.resolve(here, '../../styles/reveal.css'), 'utf8');
const motion = fs.readFileSync(path.resolve(here, '../../styles/motion.css'), 'utf8');

/** The declarations of every top-level rule in motion.css that names this selector, merged in order. */
function declsOf(selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  postcss.parse(motion).walkRules((rule) => {
    if (rule.parent?.type !== 'root' || !rule.selectors.map((s) => s.replace(/\s+/g, ' ').trim()).includes(selector)) return;
    rule.walkDecls((d) => void (found[d.prop] = d.value.replace(/\s+/g, ' ')));
  });
  return found;
}
/** The declarations of reveal.css's fade behind the laptop bar: the rule whose selector ends on its ::before. */
function fade(): Record<string, string> {
  const found: Record<string, string> = {};
  let rules = 0;
  postcss.parse(reveal).walkRules((rule) => {
    if (!rule.selector.replace(/\s+/g, ' ').endsWith(' .ask-bar:not(.is-phone)::before')) return;
    rules += 1;
    rule.walkDecls((decl) => void (found[decl.prop] = decl.value.replace(/\s+/g, ' ')));
  });
  expect(rules).toBe(1);
  return found;
}
const LEAVING = '.ask-bar.is-leaving:has(> .look-main)::before';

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
const noop = () => {};
function show(leaving: boolean) {
  act(() => {
    root.render(createElement(AskBar, { canListen: true, listening: false, words: null, onListen: noop, onSend: noop, onBack: noop, leaving }));
  });
}

describe("askbar-scrim-leaves-one: the bar's fade leaves with its words at Back to Moment", () => {
  it("takes the fade out while the bar leaves, on Back to Moment's own words out", () => {
    const words = declsOf('.ask-bar.is-leaving > .look-main').animation;
    expect(words).toBe('look-mo-words-out var(--look-mo-dur-words-out) var(--look-mo-ease-std) both');
    expect(declsOf(LEAVING)).toEqual({ animation: words });
  });

  it("follows the fade's entrance with Back to Moment, which would otherwise keep it standing", () => {
    const order: string[] = [];
    postcss.parse(motion).walkRules((rule) => {
      if (rule.parent?.type === 'root') order.push(rule.selector.replace(/\s+/g, ' '));
    });
    expect(order.indexOf(LEAVING)).toBeGreaterThan(order.indexOf('.ask-bar:has(> .look-main)::before'));
  });

  it('keeps it out while Real sky stands unshown and Back to Moment has gone: as Real sky leaves for the photo after the restore, and before it first draws', () => {
    expect(declsOf(':root:has(.real-sky:not(.is-shown)) .ask-bar:not(.is-phone):not(:has(> .look-main))::before')).toEqual({ opacity: '0' });
  });

  it('is the 82 percent black fade reveal.css draws, which moves only by motion.css', () => {
    const own = fade();
    expect(own.background).toBe('rgba(0, 0, 0, 0.82)');
    expect(own.opacity).toBeUndefined();
    expect(own.transition).toBeUndefined();
    expect(own.animation).toBeUndefined();
  });

  it('marks the bar as leaving while the flight returns, Back to Moment still in it, and only then', () => {
    show(false);
    expect(container.querySelector('.ask-bar')!.className).toBe('ask-bar');
    show(true);
    expect(container.querySelector('.ask-bar')!.className).toBe('ask-bar is-leaving');
    expect(container.querySelector('.ask-bar > .look-main')).not.toBeNull();
  });
});
