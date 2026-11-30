// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { dispatchAlbedianAction } from '@albedian/observation';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';

// marks-one-tab-stop-one (UIUX-marks-keys-READY.md part one, RULED 12:09 on 30 Nov): the predicted sky's names are one
// Tab stop too, a role="toolbar" named "Predicted sky" (Show predicted sky's own words), the arrows moving between the
// names in the order predictedSkyMarks gives them, brightest first. The names here are a stand-in list in that order,
// since the renderer's pose is not drawn in jsdom: a named star, an unnamed one between, then three named ones.
const shown = vi.hoisted(() => ({
  marks: [
    { id: 'p-sirius', xPx: 300, yPx: 200, r: 14, name: 'Sirius', nameOnLeft: false },
    { id: 'p-unnamed', xPx: 340, yPx: 260, r: 8, name: null, nameOnLeft: false },
    { id: 'p-canopus', xPx: 500, yPx: 300, r: 14, name: 'Canopus', nameOnLeft: false },
    { id: 'p-rigel', xPx: 700, yPx: 220, r: 14, name: 'Rigel', nameOnLeft: true },
    { id: 'p-procyon', xPx: 900, yPx: 400, r: 14, name: 'Procyon', nameOnLeft: false },
  ],
}));
vi.mock('../predictedSkyMarks.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../predictedSkyMarks.js')>();
  return { ...original, predictedSkyMarks: () => shown.marks };
});
const { PredictedSkyScreen } = await import('../PredictedSkyScreen.js');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
  document.body.innerHTML = '';
});

const POSE = { cameraWorldQuaternion: [0, 0, 0, 1], icrsWorldQuaternion: [0, 0, 0, 1], fovDeg: 60, aspect: 1440 / 900, limitingMagnitude: 6 } as const;
function sky(selectedFindingId: string | null = null): ObservationSession {
  const start = poseSession(sample('horizon_predicted_only'));
  const opened = dispatchAlbedianAction(start, { type: 'sky.show', requestId: 'req_sky', expectedViewRevision: start.viewRevision, mode: 'predicted', observationSolutionId: start.observationSolution!.id }).session;
  // The stand-in names take the sample's own predicted stars' ids where it has them (three), so a picked one is a finding of the session
  const ids = opened.observationSolution!.findings.filter((f) => f.evidenceClass === 'predicted').map((f) => f.id);
  shown.marks = shown.marks.map((mark, i) => ({ ...mark, id: ids[i] ?? mark.id }));
  return { ...opened, selectedFindingId: selectedFindingId === null ? null : shown.marks.find((m) => m.name === selectedFindingId)!.id } as ObservationSession;
}
const show = (session: ObservationSession) => act(() => root.render(createElement(PredictedSkyScreen, { session, onHome: () => {}, skyPose: () => POSE })));
const names = () => [...container.querySelectorAll<HTMLButtonElement>('.predsky-name')];
const group = () => container.querySelector<HTMLElement>('.predsky-names')!;
const inTabOrder = () => names().filter((b) => b.tabIndex >= 0).map((b) => b.textContent);
function press(key: string) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => void (document.activeElement ?? document.body).dispatchEvent(event));
  return event;
}

describe('marks-one-tab-stop-one: the predicted sky\'s names are one Tab stop', () => {
  it('is one toolbar named Predicted sky, the brightest name its one stop, and each name where it stood', () => {
    show(sky());
    expect(group().getAttribute('role')).toBe('toolbar');
    expect(group().getAttribute('aria-label')).toBe('Predicted sky');
    expect(names().map((b) => b.textContent)).toEqual(['Sirius', 'Canopus', 'Rigel', 'Procyon']);
    expect(inTabOrder()).toEqual(['Sirius']);
    // The group holds no box of its own: the names keep their places over the sky
    expect(group().getAttribute('style')).toBeNull();
    expect(names()[2]!.style.right).not.toBe('');
  });

  it('moves by the arrows in that order, wrapping, Home and End to the ends, and enters on the picked name', () => {
    show(sky());
    act(() => names()[0]!.focus());
    const walked = ['ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowUp'].map((key) => {
      expect(press(key).defaultPrevented).toBe(true);
      return document.activeElement?.textContent;
    });
    expect(walked).toEqual(['Canopus', 'Rigel', 'Procyon', 'Sirius', 'Procyon', 'Rigel']);
    press('End');
    expect(document.activeElement?.textContent).toBe('Procyon');
    press('Home');
    expect(document.activeElement?.textContent).toBe('Sirius');
    expect(press('Enter').defaultPrevented).toBe(false);
    show(sky('Canopus'));
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(inTabOrder()).toEqual(['Canopus']);
  });

  it('is no group on a sky with no names', () => {
    const kept = shown.marks;
    shown.marks = [];
    try {
      show(sky());
      expect(group().getAttribute('role')).toBeNull();
      expect(group().hasAttribute('data-marks-group')).toBe(false);
    } finally {
      shown.marks = kept;
    }
  });
});
