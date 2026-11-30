import { describe, expect, it } from 'vitest';
import type { ObservationSession, SkyView } from '@albedian/contracts';
import { dispatchAlbedianAction, flightHasSource } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { flightSourceOf } from '../flightFrame.js';

// old-screens-unreachable-one: the reducer refuses a flight with no camera to leave from by flightHasSource, and the app
// draws a flight from flightSourceOf; one must never let through a flight the other cannot draw, or the old screens come
// back. Over every kind of sky, with and without the predicted sky's view on the request: the reducer flies exactly when
// the app then has a camera to fly from.

const VIEW: SkyView = { cameraQuaternionIcrs: [0.5, -0.5, 0.5, 0.5], fovVerticalDeg: 45 };
const calibrated = createSyntheticCalibratedSession();
const wcs = calibrated.observationSolution!.wcs;

/** The calibrated sample's solution as another kind of sky, its matched stars kept as predicted where none is matched. */
function sky(status: string, opts: { wcs?: boolean; pose?: boolean; predicted?: boolean }): ObservationSession {
  const s = calibrated.observationSolution!;
  const { wcs: _w, poseEstimate: _p, ...rest } = s as typeof s & { poseEstimate?: unknown };
  const findings = opts.predicted ? s.findings.map((f) => ({ ...f, evidenceClass: f.evidenceClass === 'catalog_matched' ? 'predicted' : f.evidenceClass })) : s.findings;
  return {
    ...calibrated,
    observationSolution: { ...rest, status, findings, ...(opts.wcs ? { wcs } : {}), ...(opts.pose ? { poseEstimate: {} } : {}) },
  } as unknown as ObservationSession;
}

// Each sky, and whether it flies without and with the predicted sky's view on the request (go-there-predicted-1 and -2)
const SKIES: Array<[string, ObservationSession, readonly [boolean, boolean]]> = [
  ['a verified solve', calibrated, [true, true]],
  ['a calibrated status with no WCS', sky('calibrated', { predicted: true }), [false, true]],
  ['a pose estimate with its WCS', sky('approximate', { wcs: true, pose: true, predicted: true }), [true, true]],
  ['a pose estimate with no WCS', sky('approximate', { pose: true, predicted: true }), [false, false]],
  // (its WCS the sample's verified one: verified WCS counts only on a calibrated solve, and a sky view only where there is none)
  ['an approximate sky with a WCS and no pose', sky('approximate', { wcs: true, predicted: true }), [false, false]],
  ['a predicted sky (no WCS, no pose)', sky('predicted_only', { predicted: true }), [false, true]],
];

describe('the reducer flies exactly when the app has a camera to fly from (old-screens-unreachable-one)', () => {
  for (const [name, session, flies] of SKIES) {
    for (const skyView of [undefined, VIEW]) {
      it(`${name}, ${skyView ? 'with' : 'without'} the predicted sky's view on the request`, () => {
        const star = session.observationSolution!.findings.find((f) => (f.evidenceClass === 'catalog_matched' || f.evidenceClass === 'predicted') && f.inferredDistancePc && f.skyPosition && f.catalogRef)!;
        const { session: after, outcome } = dispatchAlbedianAction(session, { type: 'space.enter', requestId: 'go', expectedViewRevision: session.viewRevision, findingId: star.id, distancePolicy: 'measured_or_estimated', ...(skyView ? { skyView } : {}) });
        const flew = outcome.status === 'completed';
        expect(flew).toBe(flies[skyView ? 1 : 0]);
        expect(flew).toBe(flightHasSource(session.observationSolution!, skyView));
        // the app's own reading of the session the reducer leaves: a camera exactly when it flew
        expect(flightSourceOf(after) !== null).toBe(flew);
      });
    }
  }
});
