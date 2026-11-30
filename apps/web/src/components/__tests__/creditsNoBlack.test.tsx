// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOME_SCREEN } from './homeEntry.js';
import { HomeScreen } from '../HomeScreen.js';

// credits-no-black-one (LEAD ANSWER 30 Nov 05:02, on MOTION's walk of main c875489c2): Credits stood in the home's
// place by taking the home off screen at the press, so its black page framed in over black (0.1 s under Reduce Motion,
// 0.2 s in normal motion, every pixel under luma 8 on the laptop), and on Back the home came back beneath it with its
// Milky Way not yet drawn (a dip to luma 2.7). The home now stays beneath a page, inert and hidden from assistive
// technology, so the page frames in and out over it.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const q = (selector: string) => container.querySelector<HTMLElement>(selector);
const noop = () => {};
const byText = (text: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === text || b.getAttribute('aria-label') === text) as HTMLButtonElement;
const press = (button: HTMLButtonElement) => act(() => button.click());
function renderHome(phoneAddress?: string) {
  act(() => {
    root.render(createElement(HomeScreen, { soundOn: false, onToggleSound: noop, onFileChosen: noop, phoneAddress }));
  });
}
/** The page is drawn over the home: both fixed at the same z-index, the later in the document stands above. */
const pageOverHome = (page: HTMLElement) => (q(HOME_SCREEN)!.compareDocumentPosition(page) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe('credits-no-black-one: a page over the home, never over black', () => {
  it('opens Credits over the home, which stays beneath it with its Milky Way, inert and hidden from assistive technology', () => {
    renderHome();
    press(byText('Credits'));
    const home = q(HOME_SCREEN)!;
    expect(home).not.toBeNull();
    expect(home.querySelector('.home-sky')).not.toBeNull();
    expect(home.hasAttribute('inert')).toBe(true);
    expect(home.getAttribute('aria-hidden')).toBe('true');
    expect(pageOverHome(q('[data-testid="credits-page"]')!)).toBe(true);
  });

  it('gives the home back whole, no longer inert, once the page has left', () => {
    vi.useFakeTimers();
    renderHome();
    press(byText('Credits'));
    press(byText('Back'));
    act(() => vi.advanceTimersByTime(2000));
    expect(q('[data-testid="credits-page"]')).toBeNull();
    const home = q(HOME_SCREEN)!;
    expect(home.hasAttribute('inert')).toBe(false);
    expect(home.hasAttribute('aria-hidden')).toBe(false);
  });

  it("keeps the home beneath Connect phone's page the same way", () => {
    renderHome('192.168.1.20');
    press(byText('Connect phone'));
    expect(q(HOME_SCREEN)!.hasAttribute('inert')).toBe(true);
    expect(pageOverHome(q('[data-testid="connect-phone-page"]')!)).toBe(true);
  });
});
