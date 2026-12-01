import { useCallback, useRef } from 'react';

/**
 * keys-fade-with-words-one (the lead's 03:44 line, RULED C at 03:53, on LOOK-press-fade-step-NOTE.md): a corner fade sized
 * from its block's box grew or shrank in one frame when lines joined or left the block, while the words themselves eased.
 * The fade's height now reads this length instead of the box, and the length eases with the words (motion.css): in over
 * words in after their delay, out over words out, ending exactly at the box, as today's fade ends.
 */
export const FADE_HEIGHT = '--fade-h';

/**
 * The length registered once where the browser can, so its change eases rather than flips; inherited, since the fade is
 * the block's ::before. Registered here, not by an @property rule, as the stylesheets' class guard reads none (as
 * registerRealSkyShadeLeft). Where it cannot be registered the fade steps, as it always has.
 */
export function registerFadeHeight(): void {
  if (typeof CSS === 'undefined' || typeof CSS.registerProperty !== 'function') return;
  try {
    CSS.registerProperty({ name: FADE_HEIGHT, syntax: '<length>', inherits: true, initialValue: '0px' });
  } catch {
    // Already registered: this module evaluated a second time, as in a hot reload
  }
}
registerFadeHeight();

/**
 * A stable ref for a block whose corner fade eases with its words. Attached, it writes the block's height at once, with
 * no ease; each later change of height (told by a ResizeObserver, after layout and before paint) is written with
 * data-fade grow or shrink, which picks the ease. Detached, it takes both off and stops watching.
 */
export function useEasedFade(): (el: HTMLElement | null) => void {
  const watched = useRef<{ el: HTMLElement; observer: ResizeObserver } | null>(null);
  return useCallback((el: HTMLElement | null) => {
    const was = watched.current;
    if (was && was.el !== el) {
      was.observer.disconnect();
      was.el.style.removeProperty(FADE_HEIGHT);
      was.el.removeAttribute('data-fade');
      watched.current = null;
    }
    // With no ResizeObserver nothing is written, and the fade keeps its box, stepping as it always has
    if (!el || watched.current || typeof ResizeObserver === 'undefined') return;
    let last = el.offsetHeight;
    el.style.setProperty(FADE_HEIGHT, `${last}px`);
    el.removeAttribute('data-fade');
    const observer = new ResizeObserver(() => {
      const now = el.offsetHeight;
      if (now === last) return;
      el.setAttribute('data-fade', now > last ? 'grow' : 'shrink');
      last = now;
      el.style.setProperty(FADE_HEIGHT, `${now}px`);
    });
    observer.observe(el);
    watched.current = { el, observer };
  }, []);
}
