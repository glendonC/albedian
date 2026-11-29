import React, { useRef } from 'react';
import { steeringSpeedLine } from './steering.js';

/**
 * speed-line-whole-one (MOTION's stack-measure.md item 2, UIUX's F4a; the lead's yes of 29 Nov): through Go there's
 * camera flight, before the star layer flies and reports, the laptop's speed line tells the distance the readout itself
 * falls each second, from one drawn readout to the next (its own to-the-star figure, light years, over the clock's time
 * between them), in D26 item 7's words and look. Its first frame has no fall to measure, so it shows none; a render with
 * the readout unchanged keeps the last fall.
 */
export const CameraFlightSpeedLine: React.FC<{ toStarLy: number | null }> = ({ toStarLy }) => {
  const last = useRef<{ atMs: number; ly: number; lyPerS: number | null } | null>(null);
  if (toStarLy === null || !Number.isFinite(toStarLy)) {
    last.current = null;
  } else {
    const nowMs = performance.now();
    const was = last.current;
    if (!was) last.current = { atMs: nowMs, ly: toStarLy, lyPerS: null };
    else if (toStarLy !== was.ly && nowMs > was.atMs) last.current = { atMs: nowMs, ly: toStarLy, lyPerS: Math.abs(toStarLy - was.ly) / ((nowMs - was.atMs) / 1000) };
  }
  const lyPerS = last.current?.lyPerS ?? null;
  if (lyPerS === null) return null;
  return (
    <p data-testid="steer-speed" style={{ margin: '10px 0 0', fontSize: 13, color: 'rgba(244, 243, 239, 0.66)' }}>
      {steeringSpeedLine(lyPerS / 3.261563777)}
    </p>
  );
};
