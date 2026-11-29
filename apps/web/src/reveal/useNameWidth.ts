import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { NameWidth } from './revealMarks.js';

/** The measuring place's own look: laid out, never seen, never pressed, and clipping what it holds. */
export const NAME_MEASURE_STYLE = {
  position: 'absolute',
  left: 0,
  top: 0,
  width: 0,
  height: 0,
  overflow: 'hidden',
  visibility: 'hidden',
  pointerEvents: 'none',
} as const;

/**
 * names-drawn-width-one (WEB-UX's QUESTION, DECIDED-BY-LEAD at the line stamped 06:05 on 29 Nov): each name's width as
 * the reveal draws it, for the name rules N1 and N2 (UIUX-first-use-wow-READY.md) in place of the estimate. A name is
 * laid out once in a mark of the reveal's own classes inside the measuring place, which stands in the reveal, so its
 * type, size, weight and letter spacing are the stylesheet's (reveal.css .reveal-mark__name, at phone width too), read
 * and taken away at once. None (the estimate) where nothing is laid out: no fonts to load (no layout engine), no
 * measuring place yet or the reveal not yet at the width it is drawn at (a first render, measured again before it is
 * painted), or a width of none. Measured again when a font finishes loading: Geist is swapped in, and until then the
 * type standing in for it is what is drawn.
 */
export function useNameWidth(phone: boolean): { hostRef: React.RefObject<HTMLSpanElement | null>; measurable: boolean; nameWidth: NameWidth } {
  const hostRef = useRef<HTMLSpanElement | null>(null);
  const widths = useRef(new Map<string, number>());
  const missed = useRef(false);
  const takenWhileLoading = useRef(false);
  const [, setVersion] = useState(0);
  /** The measuring place, when it stands in the reveal as this render draws it (its phone class is the last render's until this one is in the page). */
  const readyHost = useCallback(() => {
    const host = hostRef.current;
    return host !== null && host.closest('.reveal-photo')?.classList.contains('is-phone') === phone ? host : null;
  }, [phone]);
  const fonts = typeof document === 'undefined' ? undefined : document.fonts;
  const measurable = fonts !== undefined;

  const again = useCallback(() => {
    widths.current.clear();
    missed.current = false;
    takenWhileLoading.current = false;
    setVersion((v) => v + 1);
  }, []);
  // Asked before the measuring place was in the page, or laid out while a font was loading that has since come in
  useLayoutEffect(() => {
    if (fonts && ((missed.current && readyHost()) || (takenWhileLoading.current && fonts.status === 'loaded'))) again();
  });
  useEffect(() => {
    if (!fonts) return;
    fonts.addEventListener('loadingdone', again);
    return () => fonts.removeEventListener('loadingdone', again);
  }, [fonts, again]);

  const nameWidth = useCallback<NameWidth>(
    (name, picked) => {
      if (!fonts) return null;
      const host = readyHost();
      if (!host) {
        missed.current = true;
        return null;
      }
      const key = `${phone ? 'phone' : 'laptop'} ${picked ? 'picked' : 'name'} ${name}`;
      const kept = widths.current.get(key);
      if (kept !== undefined) return kept;
      const mark = document.createElement('span');
      mark.className = picked ? 'reveal-mark is-catalog is-picked' : 'reveal-mark is-catalog';
      const label = document.createElement('span');
      label.className = 'reveal-mark__name';
      label.textContent = name;
      mark.appendChild(label);
      host.appendChild(mark);
      const width = label.getBoundingClientRect().width;
      host.removeChild(mark);
      if (!(width > 0)) return null;
      if (fonts.status === 'loading') takenWhileLoading.current = true;
      widths.current.set(key, width);
      return width;
    },
    [fonts, phone, readyHost]
  );
  return { hostRef, measurable, nameWidth };
}
