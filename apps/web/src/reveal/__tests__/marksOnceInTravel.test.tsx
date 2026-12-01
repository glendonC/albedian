// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession, ObservationSolution } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';

// back-travel-marks-once-one (the lead's 09:14 line; MOTION-b2-catch-up-sizing-NOTE.md): through Back to Moment's
// travel the viewport renews the session every frame, and RevealPhoto ran the whole marks pass over every finding each
// time (a quarter of each render, so the travel ran at about thirty a second), though nothing the pass reads had
// changed. Now the per-finding part of the pass (projectRevealFindings) is worked again only when what it reads changes:
// the solution, the picked finding, the photo and its crop, the view's mode and overlays, the clip's time, the window,
// the deep-sky table and the shown part. The arrival's per-frame shift is still applied to the picked mark every frame,
// as before. No behaviour changes.

const pass = vi.hoisted(() => ({ calls: 0, projections: 0 }));
// Each finding's place over the photo, the pass's own work per finding, wherever it is called from
vi.mock('../../components/CelestialMarkerOverlay.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../components/CelestialMarkerOverlay.js')>();
  return {
    ...original,
    projectFindingToViewport: (...args: Parameters<typeof original.projectFindingToViewport>) => {
      pass.projections += 1;
      return original.projectFindingToViewport(...args);
    },
  };
});
vi.mock('../revealMarks.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../revealMarks.js')>();
  return {
    ...original,
    projectRevealFindings: (...args: Parameters<typeof original.projectRevealFindings>) => {
      pass.calls += 1;
      return original.projectRevealFindings(...args);
    },
  };
});
vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  const { createElement: h, useEffect } = await import('react');
  return {
    ...original,
    RealSkyLayer: (props: { onDrawn?: (drawn: boolean) => void; onGlowDrawn?: (drawn: boolean) => void; there?: boolean }) => {
      useEffect(() => {
        props.onDrawn?.(true);
        props.onGlowDrawn?.(props.there === true);
      }, [props.onDrawn, props.onGlowDrawn, props.there]);
      return h('div', { className: 'real-sky', 'data-testid': 'real-sky' });
    },
  };
});

import { projectRevealFindings, revealMarks } from '../revealMarks.js';
import { RevealPhoto } from '../RevealPhoto.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  pass.calls = 0;
  pass.projections = 0;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});
const base = () => {
  const s = poseSession(sample('plate_calibrated') as ObservationSolution);
  const rigel = s.observationSolution!.findings.find((f) => f.title === 'Rigel')!;
  return { ...s, selectedFindingId: rigel.id } as ObservationSession;
};
const flight = { name: 'Rigel', toStarLy: 1, fromEarthLy: 859.43 };
function show(session: ObservationSession, props: Partial<Parameters<typeof RevealPhoto>[0]> = {}) {
  act(() => {
    root.render(createElement(RevealPhoto, { session, onSelectFinding: () => {}, onHome: () => {}, viewportWidthPx: 1440, viewportHeightPx: 900, ...props }));
  });
}
/** One frame of the travel: the viewport's renewed session, the same solution, photo and crop, a new view. */
const frameOf = (s: ObservationSession, k: number): ObservationSession => ({ ...s, spatialView: { ...s.spatialView, transitionPhase: k % 2 === 0 ? 'phase_b_sky_to_space' : 'phase_a_photo_to_sky' } }) as ObservationSession;

describe('the marks pass over every finding runs once through a travel (back-travel-marks-once-one)', () => {
  it('works the per-finding pass once over twenty frames of Back to Moment\'s travel, where it ran every frame', () => {
    const s = base();
    show(s, { flight, returning: true });
    const [first, placed] = [pass.calls, pass.projections];
    expect(first).toBeGreaterThan(0);
    expect(placed).toBeGreaterThan(0);
    for (let k = 1; k <= 20; k += 1) show(frameOf(s, k), { flight, returning: true });
    expect(pass.calls - first).toBe(0);
    // and no finding is placed over the photo again on any of those frames
    expect(pass.projections - placed).toBe(0);
  });

  it('works it again when, and only when, one thing it reads changes: the crop, the picked finding, the window, the clip', () => {
    const s = base();
    const other = s.observationSolution!.findings.find((f) => f.title === 'Betelgeuse')!;
    const cropped = { ...s, cropTransform: { ...s.cropTransform, zoom: (s.cropTransform?.zoom ?? 1) * 1.5 } } as ObservationSession;
    // Each step changes one input from the step before, and the same render again changes none
    const steps: Array<[string, ObservationSession, Partial<Parameters<typeof RevealPhoto>[0]>]> = [
      ['the crop', cropped, {}],
      ['the picked finding', { ...cropped, selectedFindingId: other.id } as ObservationSession, {}],
      ['the window\'s width', { ...cropped, selectedFindingId: other.id } as ObservationSession, { viewportWidthPx: 1280 }],
      ['the window\'s height', { ...cropped, selectedFindingId: other.id } as ObservationSession, { viewportWidthPx: 1280, viewportHeightPx: 820 }],
      ['the clip playing', { ...cropped, selectedFindingId: other.id, isPlaying: true } as ObservationSession, { viewportWidthPx: 1280, viewportHeightPx: 820 }],
      ['the clip\'s time', { ...cropped, selectedFindingId: other.id, isPlaying: true, currentSourceTimeSec: (s.currentSourceTimeSec ?? 0) + 2 } as ObservationSession, { viewportWidthPx: 1280, viewportHeightPx: 820 }],
    ];
    show(s);
    for (const [what, session, props] of steps) {
      const calls = pass.calls;
      show(session, props);
      expect(pass.calls, what).toBe(calls + 1);
      show({ ...session } as ObservationSession, props);
      expect(pass.calls, `${what}, then the same again`).toBe(calls + 1);
    }
  });
});

describe('revealMarks with the pass handed in says exactly what it said before', () => {
  const s = base();
  const cases: Array<[string, Parameters<typeof revealMarks>[3]]> = [
    ['at rest', {}],
    ['with the arrival\'s shift on the picked star', { pickedShiftPx: [37, -21] }],
    ['at phone width, a part shown', { phone: true, shownPx: { leftPx: 0, topPx: 150, widthPx: 390, heightPx: 400 } }],
  ];
  for (const [name, options] of cases)
    it(name, () => {
      const w = options?.phone ? 390 : 1440;
      const h = options?.phone ? 844 : 900;
      const projected = projectRevealFindings(s, w, h, { deepSky: null, shownPx: options?.shownPx ?? null });
      expect(revealMarks(s, w, h, { ...options, projected })).toEqual(revealMarks(s, w, h, options));
    });

  it('leaves a picked deep-sky object where the solve puts it, unshifted, as the pass always has', () => {
    const rigel = s.observationSolution!.findings.find((f) => f.title === 'Rigel')!;
    const cluster = { ...rigel, id: 'finding-openngc-test', title: 'NGC 1981', evidenceClass: 'predicted' as const, sourceDetection: undefined, catalogRef: { ...rigel.catalogRef!, objectType: 'deep_sky' as const } };
    const withCluster = { ...s, selectedFindingId: cluster.id, observationSolution: { ...s.observationSolution!, findings: [...s.observationSolution!.findings, cluster] } } as ObservationSession;
    const still = revealMarks(withCluster, 1440, 900, {});
    const options = { pickedShiftPx: [37, -21] as const };
    const moved = revealMarks(withCluster, 1440, 900, { ...options, projected: projectRevealFindings(withCluster, 1440, 900, {}) });
    expect(moved).toEqual(revealMarks(withCluster, 1440, 900, options));
    const at = (marks: ReturnType<typeof revealMarks>) => marks.find((m) => m.finding.id === cluster.id)!;
    expect(at(moved).deepSky).not.toBeNull();
    expect([at(moved).xPx, at(moved).yPx]).toEqual([at(still).xPx, at(still).yPx]);
  });

  it('moves only the picked star by the shift, as the pass always has', () => {
    const still = revealMarks(s, 1440, 900, {});
    const moved = revealMarks(s, 1440, 900, { pickedShiftPx: [37, -21], projected: projectRevealFindings(s, 1440, 900, {}) });
    for (const mark of moved) {
      const was = still.find((m) => m.finding.id === mark.finding.id)!;
      expect([mark.xPx - was.xPx, mark.yPx - was.yPx]).toEqual(mark.picked ? [37, -21] : [0, 0]);
    }
  });
});
