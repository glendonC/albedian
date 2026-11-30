import { act } from 'react';
import { vi } from 'vitest';
import { HANDOVER_EASE_S } from '../FlightCraftLayer.js';

/**
 * craft-handover-ease-one: the steered craft drawn as it stands once its change of hands has settled. Where the craft
 * was drawn at rest before, the first steered draw hands it over and eases from where it was; this draws it once, then
 * again HANDOVER_EASE_S later on the clock the layer reads (performance.now), so the steered framing itself is what a
 * test reads.
 */
export function drawSettled<S>(draw: (s: S) => void, s: S): void {
  const t0 = performance.now();
  act(() => draw(s));
  const clock = vi.spyOn(performance, 'now').mockReturnValue(t0 + HANDOVER_EASE_S * 1000 + 1);
  try {
    act(() => draw(s));
  } finally {
    clock.mockRestore();
  }
}
