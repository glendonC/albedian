import { useState } from 'react';
import type React from 'react';

/**
 * marks-one-tab-stop-one (UIUX-marks-keys-READY.md part one, RULED by the lead 12:09 on 30 Nov): a layer of marks a
 * person presses to open a card is one Tab stop, Google Maps' pattern for its markers and WAI-ARIA's toolbar with a
 * roving tabindex. One mark of the group has tabindex 0, the rest -1; the arrow keys move between them in the order the
 * marks arrive, wrapping as the view pills do, Home and End to the ends; Enter and Space stay the button's own press,
 * and Tab leaves the group. Each mark carries its id in `data-mark-id`.
 */

/** The arrows that step on, and the ones that step back. */
const ON = new Set(['ArrowRight', 'ArrowDown']);
const BACK = new Set(['ArrowLeft', 'ArrowUp']);

/** The mark a key moves to from `fromId` in `order`, or null for a key the group does not take. */
export function markKeyTarget(order: readonly string[], fromId: string, key: string): string | null {
  if (order.length === 0) return null;
  if (key === 'Home') return order[0]!;
  if (key === 'End') return order[order.length - 1]!;
  const step = ON.has(key) ? 1 : BACK.has(key) ? -1 : 0;
  if (step === 0) return null;
  const at = order.indexOf(fromId);
  if (at < 0) return order[0]!;
  return order[(at + step + order.length) % order.length]!;
}

/**
 * The group's one Tab stop (1c): while focus is in the group, the mark that has it, so Tab and Shift+Tab leave from
 * there; else the picked mark; else the mark last focused while the screen stood; else the first in the order.
 */
export function markTabStop(order: readonly string[], pickedId: string | null, lastId: string | null, inside: boolean): string | null {
  if (order.length === 0) return null;
  const has = (id: string | null): id is string => id !== null && order.includes(id);
  if (inside && has(lastId)) return lastId;
  if (has(pickedId)) return pickedId;
  if (has(lastId)) return lastId;
  return order[0]!;
}

/** The reveal's group's name (1f): the legend's own words, "In this clip" on a clip. */
export function revealMarksName(mediaKind: string | undefined): string {
  return mediaKind === 'video' ? 'In this clip' : 'In this photo';
}

/** The predicted sky's group's name (1f), from Show predicted sky's own words. */
export const PREDICTED_SKY_MARKS_NAME = 'Predicted sky';

/** The name of the group of marks on the screen now, for the keyboard help's row; none on a screen with no marks. */
export function marksGroupOnScreen(): string | null {
  return document.querySelector('[data-marks-group]')?.getAttribute('aria-label') ?? null;
}

/**
 * One group's keys and Tab stop over `order` (each mark's id, in the order the marks arrive). The group's props go on
 * the element holding the marks, and only while it holds one: a screen with no marks has no group.
 */
export function useMarkGroup(order: readonly string[], pickedId: string | null, name: string) {
  const [lastId, setLastId] = useState<string | null>(null);
  const [inside, setInside] = useState(false);
  const tabStop = markTabStop(order, pickedId, lastId, inside);
  const markOf = (target: EventTarget | null) => (target instanceof Element ? target.getAttribute('data-mark-id') : null);
  const onFocus = (event: React.FocusEvent<HTMLElement>) => {
    const id = markOf(event.target);
    if (id === null) return;
    setLastId(id);
    setInside(true);
  };
  const onBlur = (event: React.FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    setInside(false);
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const from = markOf(event.target);
    if (from === null) return;
    const to = markKeyTarget(order, from, event.key);
    if (to === null) return;
    // The key is the group's: no other handler (the 3D view's look keys, which skip a prevented key) takes it
    event.preventDefault();
    const mark = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-mark-id]')].find((el) => el.getAttribute('data-mark-id') === to);
    mark?.focus();
  };
  const groupProps =
    order.length > 0 ? { role: 'toolbar', 'aria-label': name, 'data-marks-group': '', onFocus, onBlur, onKeyDown } : {};
  return { tabStop, groupProps };
}
