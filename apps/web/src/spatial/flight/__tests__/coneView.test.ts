// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { orientedSize, orientStoredPoint, type ObservationSession } from '@albedian/contracts';
import { pinholeScreenOf, unitVectorToRaDec, worldToPixelWCS, type Vec3 } from '@albedian/camera-rig';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { placeFinding } from '../flightFrame.js';
import { pinholeOfView } from '../starView.js';
import {
  CONE_LENGTH_WITHOUT_DISTANCES_PC,
  CONE_LINES,
  CONE_ORBIT_START,
  PHONE_CONE_CENTRE_Y_PX,
  PHOTO_AT_NEAREST,
  coneDrawable,
  coneGeometryOf,
  conePose,
  coneReadout,
  coneSceneOf,
  coneStarView,
  dragConeOrbit,
  pinchWheelDelta,
  zoomConeOrbit,
} from '../coneView.js';

// ALBEDIAN_FC_SEED pins the seed for the lane's 20-seed runs; unset, fast-check draws one per run.
const SEED = process.env.ALBEDIAN_FC_SEED ? Number(process.env.ALBEDIAN_FC_SEED) : undefined;
const RUNS = { numRuns: 120, ...(SEED !== undefined ? { seed: SEED } : {}) };

const W = 1440;
const H = 900;
const LY = 3.261563777;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function photo(): ObservationSession {
  const base = createSyntheticCalibratedSession();
  return {
    ...base,
    sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 1920, height: 1080, durationMs: 0 },
    spatialView: { ...base.spatialView, mode: 'source_2d' },
  } as ObservationSession;
}
function there(): ObservationSession {
  const session = photo();
  const star = session.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc)!;
  return dispatchAlbedianAction(session, { type: 'space.enter', requestId: 'go', expectedViewRevision: session.viewRevision, findingId: star.id, distancePolicy: 'measured_or_estimated' }).session;
}
/** The synthetic session with its matched stars moved onto its own photo, so the cone holds them (typed test data). */
function thereWithStarsOnPhoto(): ObservationSession {
  const session = there();
  const { wcs } = session.observationSolution!;
  const findings = session.observationSolution!.findings.map((f, i) => {
    if (f.evidenceClass !== 'catalog_matched') return f;
    const d = f.inferredDistancePc?.median;
    const sky = { raDeg: wcs!.crvalRaDeg + ((i % 5) - 2) * 4, decDeg: wcs!.crvalDecDeg + ((i % 3) - 1) * 3 };
    return { ...f, skyPosition: sky, cartesianParsecICRS: undefined, ...(d ? { inferredDistancePc: { ...f.inferredDistancePc!, median: 10 + 30 * i, lower: 9 + 30 * i, upper: 11 + 30 * i } } : {}) };
  });
  return { ...session, observationSolution: { ...session.observationSolution!, findings } } as ObservationSession;
}

beforeEach(() => {
  (globalThis as unknown as Record<string, unknown>).WebGL2RenderingContext = class {};
});
afterEach(() => {
  delete (globalThis as unknown as Record<string, unknown>).WebGL2RenderingContext;
});

describe('coneGeometryOf: the cone from the solve and the matched stars (D28 items 2 and 3)', () => {
  it('reaches the farthest matched star\'s cross-section, the photo at three quarters of the nearest\'s', () => {
    const session = thereWithStarsOnPhoto();
    const g = coneGeometryOf(session)!;
    const placed = session.observationSolution!.findings
      .filter((f) => f.evidenceClass === 'catalog_matched')
      .map((f) => placeFinding(f))
      .flatMap((p) => (p.kind === 'at_distance' ? [p] : []));
    expect(placed.length).toBeGreaterThan(1);
    const depths = placed.map((p) => dot(p.positionPc, g.axis));
    expect(g.lengthPc).toBeCloseTo(Math.max(...depths), 9);
    expect(g.photoDepthPc).toBeCloseTo(PHOTO_AT_NEAREST * Math.min(...depths), 9);
    // No matched star lies between the photo and Earth
    for (const d of depths) expect(d).toBeGreaterThan(g.photoDepthPc);
    expect(g.nearestPc).toBeCloseTo(Math.min(...placed.map((p) => p.distancePc)), 9);
    expect(g.farthestPc).toBeCloseTo(Math.max(...placed.map((p) => p.distancePc)), 9);
    expect(Math.abs(dot(g.axis, g.top))).toBeLessThan(1e-12);
  });

  it('counts a matched star inside exactly when the solve puts it on the photo', () => {
    const session = there();
    const { wcs, findings } = session.observationSolution!;
    const { width, height } = session.sourceAsset!;
    const onPhoto = findings.filter((f) => f.evidenceClass === 'catalog_matched').filter((f) => {
      const p = placeFinding(f);
      const { raDeg, decDeg } = unitVectorToRaDec(p.kind === 'at_distance' ? p.positionPc : p.direction);
      const px = worldToPixelWCS(raDeg, decDeg, wcs!);
      return px.visible && px.uPx >= -0.5 && px.uPx <= width - 0.5 && px.vPx >= -0.5 && px.vPx <= height - 0.5;
    });
    expect(coneGeometryOf(session)!.insideCount).toBe(onPhoto.length);
  });

  it('counts a matched star with no usable distance inside too, while its distances come from the others alone', () => {
    const session = thereWithStarsOnPhoto();
    const all = coneGeometryOf(session)!;
    const matched = session.observationSolution!.findings.filter((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc);
    expect(all.insideCount).toBeGreaterThan(1);
    // The nearest matched star loses its distance: it is still one of the photo's stars inside, on the sky sphere
    const nearest = matched.reduce((a, b) => (a.inferredDistancePc!.median <= b.inferredDistancePc!.median ? a : b));
    const findings = session.observationSolution!.findings.map((f) =>
      f.id === nearest.id ? { ...f, inferredDistancePc: undefined, cartesianParsecICRS: undefined, catalogRef: f.catalogRef ? { ...f.catalogRef, bailerJonesDistancePc: undefined } : undefined } : f
    );
    expect(placeFinding(findings.find((f) => f.id === nearest.id)!).kind).toBe('sky_sphere');
    const g = coneGeometryOf({ ...session, observationSolution: { ...session.observationSolution!, findings } } as ObservationSession)!;
    expect(g.insideCount).toBe(all.insideCount);
    expect(g.farthestPc).toBe(all.farthestPc);
    expect(g.nearestPc).toBeGreaterThan(all.nearestPc!);
  });

  it('draws a cone of a stated drawing length when no matched star has a distance, and claims no distance', () => {
    const session = there();
    const findings = session.observationSolution!.findings.map((f) => ({ ...f, inferredDistancePc: undefined, cartesianParsecICRS: undefined, catalogRef: f.catalogRef ? { ...f.catalogRef, bailerJonesDistancePc: undefined } : undefined }));
    const g = coneGeometryOf({ ...session, observationSolution: { ...session.observationSolution!, findings } } as ObservationSession)!;
    expect(g.lengthPc).toBe(CONE_LENGTH_WITHOUT_DISTANCES_PC);
    expect(g.nearestPc).toBeNull();
    expect(g.farthestPc).toBeNull();
    expect(coneReadout(g).farthestLy).toBeNull();
    expect(coneReadout(g).nearestLine).toBeNull();
  });
});

describe('coneStarView at phone width: the cone upright (D30 item 7)', () => {
  it('rolls the camera a quarter turn so the cone stands upright, Earth at its foot and the far end above, the middle at D30\'s height', () => {
    const session = thereWithStarsOnPhoto();
    const g = coneGeometryOf(session)!;
    const view = coneStarView(session, CONE_ORBIT_START, 390, 844, true)!;
    const pin = pinholeOfView(view);
    const at = (depth: number) => {
      const p: Vec3 = [g.axis[0] * depth - view.observerPc[0], g.axis[1] * depth - view.observerPc[1], g.axis[2] * depth - view.observerPc[2]];
      return pinholeScreenOf(pin, p)!;
    };
    const earth = at(0);
    const mid = at(0.5 * g.lengthPc);
    const far = at(g.lengthPc);
    expect(PHONE_CONE_CENTRE_Y_PX).toBe(271);
    expect(mid.xPx).toBeCloseTo(195, 6);
    expect(mid.yPx).toBeCloseTo(PHONE_CONE_CENTRE_Y_PX, 6);
    // Upright: the axis runs up the screen, Earth below the far end, both near the middle across
    expect(earth.yPx).toBeGreaterThan(far.yPx + 150);
    expect(Math.abs(earth.xPx - far.xPx)).toBeLessThan(0.25 * Math.abs(earth.yPx - far.yPx));
    // Earth just above the readout, the far end under the top bar
    expect(earth.yPx).toBeLessThan(482);
    expect(far.yPx).toBeGreaterThan(104);
    // The laptop's view is unchanged: the axis runs across
    const laptop = coneStarView(session, CONE_ORBIT_START, W, H)!;
    const lp = pinholeOfView(laptop);
    const le = pinholeScreenOf(lp, [-laptop.observerPc[0], -laptop.observerPc[1], -laptop.observerPc[2]])!;
    expect(Math.abs(le.yPx - H / 2)).toBeLessThan(Math.abs(le.xPx - W / 2));
  });
});

describe('conePose and coneStarView: beside the cone, turning round Earth (D28 items 7 and 8)', () => {
  it('starts with the cone\'s middle at the window\'s centre and the whole cone in view', () => {
    const session = thereWithStarsOnPhoto();
    const g = coneGeometryOf(session)!;
    const view = coneStarView(session, CONE_ORBIT_START, W, H)!;
    const pin = pinholeOfView(view);
    const mid: Vec3 = [g.axis[0] * g.lengthPc * 0.5 - view.observerPc[0], g.axis[1] * g.lengthPc * 0.5 - view.observerPc[1], g.axis[2] * g.lengthPc * 0.5 - view.observerPc[2]];
    const s = pinholeScreenOf(pin, mid)!;
    expect(s.xPx).toBeCloseTo(W / 2, 6);
    expect(s.yPx).toBeCloseTo(H / 2, 6);
    const scene = coneSceneOf(session, view, g)!;
    // Earth and the photo's frame on screen; the far end in front (the decided picture lets it run past the edge)
    for (const p of [scene.apexFromCamera, ...scene.photoFromCamera]) {
      const q = pinholeScreenOf(pin, p)!;
      expect(q).not.toBeNull();
      expect(q.xPx).toBeGreaterThanOrEqual(0);
      expect(q.xPx).toBeLessThanOrEqual(W);
      expect(q.yPx).toBeGreaterThanOrEqual(0);
      expect(q.yPx).toBeLessThanOrEqual(H);
    }
    for (const p of scene.farFromCamera) expect(pinholeScreenOf(pin, p)).not.toBeNull();
  });

  it('keeps Earth at the same place on screen however it is turned or brought closer', () => {
    const session = thereWithStarsOnPhoto();
    const g = coneGeometryOf(session)!;
    const earthAt = (orbit: typeof CONE_ORBIT_START) => {
      const view = coneStarView(session, orbit, W, H)!;
      const o = view.observerPc;
      return pinholeScreenOf(pinholeOfView(view), [-o[0], -o[1], -o[2]])!;
    };
    const start = earthAt(CONE_ORBIT_START);
    fc.assert(
      fc.property(fc.double({ min: -360, max: 360, noNaN: true }), fc.double({ min: -85, max: 85, noNaN: true }), fc.double({ min: 0.05, max: 4, noNaN: true }), (az, el, zoom) => {
        const e = earthAt({ azimuthDeg: az, elevationDeg: el, zoom });
        expect(Math.abs(e.xPx - start.xPx)).toBeLessThan(1e-6);
        expect(Math.abs(e.yPx - start.yPx)).toBeLessThan(1e-6);
      }),
      RUNS
    );
    // A tilt moves the camera round Earth, keeping its distance; a turn does too
    const level = conePose(g, CONE_ORBIT_START);
    const tilted = conePose(g, { azimuthDeg: 0, elevationDeg: 30, zoom: 1 });
    const r = (p: Vec3) => Math.hypot(p[0], p[1], p[2]);
    expect(r(tilted.positionPc)).toBeCloseTo(r(level.positionPc), 9);
    expect(Math.abs(dot(tilted.positionPc, g.top) - dot(level.positionPc, g.top))).toBeGreaterThan(0.1 * g.lengthPc);
    // The pose's axes stay orthonormal
    const pose = conePose(g, { azimuthDeg: 40, elevationDeg: -30, zoom: 0.5 });
    expect(Math.abs(dot(pose.rows.x, pose.rows.y))).toBeLessThan(1e-12);
    expect(Math.abs(dot(pose.rows.y, pose.rows.z))).toBeLessThan(1e-12);
  });

  it('turns with a drag, never over the top, and zooms by a factor within limits', () => {
    const s = CONE_ORBIT_START;
    expect(dragConeOrbit(s, 40, 0).azimuthDeg).toBeCloseTo(-10, 12);
    expect(dragConeOrbit(s, 0, 10000).elevationDeg).toBe(85);
    expect(dragConeOrbit(s, 0, -10000).elevationDeg).toBe(-85);
    expect(zoomConeOrbit(s, 100).zoom).toBeCloseTo(Math.exp(0.1), 12);
    expect(zoomConeOrbit(s, 1e6).zoom).toBe(4);
    expect(zoomConeOrbit(s, -1e6).zoom).toBe(0.05);
    // D30 item 7: two fingers spread to twice their distance come twice as close; brought together, go back
    expect(zoomConeOrbit(s, pinchWheelDelta(100, 200)).zoom).toBeCloseTo(0.5, 12);
    expect(zoomConeOrbit(s, pinchWheelDelta(200, 100)).zoom).toBeCloseTo(2, 12);
    expect(pinchWheelDelta(150, 150)).toBe(0);
  });
});

describe('coneSceneOf: the photo upright on its cross-section', () => {
  it('maps the photo upright as the page shows it', () => {
    const session = there();
    const turned = { ...session, sourceAsset: { ...session.sourceAsset!, displayOrientation: { quarterTurnsClockwise: 1, mirrored: false } } } as ObservationSession;
    const g = coneGeometryOf(turned)!;
    const scene = coneSceneOf(turned, coneStarView(turned, CONE_ORBIT_START, W, H)!, g, 4)!;
    // The stored top left corner turned a quarter clockwise is the upright image's top right
    expect(scene.plane.uvs[0]).toBeCloseTo(1, 6);
    expect(scene.plane.uvs[1]).toBeCloseTo(1, 6);
  });

  it("maps the photo's display copy, stored as the camera wrote it, by the stored frame's own coordinates (heic-display-one)", () => {
    const session = there();
    const turned = { ...session, sourceAsset: { ...session.sourceAsset!, displayOrientation: { quarterTurnsClockwise: 1, mirrored: false } } } as ObservationSession;
    const g = coneGeometryOf(turned)!;
    const view = coneStarView(turned, CONE_ORBIT_START, W, H)!;
    const upright = coneSceneOf(turned, view, g, 4)!;
    const stored = coneSceneOf(turned, view, g, 4, 'stored')!;
    // The same vertices; the stored top left corner is the copy's own top left
    expect([...stored.plane.positions]).toEqual([...upright.plane.positions]);
    expect(stored.plane.uvs[0]).toBeCloseTo(0, 6);
    expect(stored.plane.uvs[1]).toBeCloseTo(1, 6);
    // Each vertex takes the same pixel of the photo either way: the stored point turned is the upright one
    const asset = turned.sourceAsset!;
    const shown = orientedSize(asset.width, asset.height, asset.displayOrientation);
    for (let k = 0; k < stored.plane.uvs.length / 2; k++) {
      const p = orientStoredPoint(stored.plane.uvs[2 * k]! * asset.width, (1 - stored.plane.uvs[2 * k + 1]!) * asset.height, asset.width, asset.height, asset.displayOrientation);
      expect(p.xPx / shown.widthPx).toBeCloseTo(upright.plane.uvs[2 * k]!, 6);
      expect(1 - p.yPx / shown.heightPx).toBeCloseTo(upright.plane.uvs[2 * k + 1]!, 6);
    }
    // An unturned photo maps the same either way
    const plain = coneSceneOf(session, coneStarView(session, CONE_ORBIT_START, W, H)!, coneGeometryOf(session)!, 4)!;
    const plainStored = coneSceneOf(session, coneStarView(session, CONE_ORBIT_START, W, H)!, coneGeometryOf(session)!, 4, 'stored')!;
    [...plainStored.plane.uvs].forEach((uv, i) => expect(uv).toBeCloseTo(plain.plane.uvs[i]!, 6));
  });
});

describe('coneReadout and CONE_LINES: the record\'s words (D28 items 6 and 7)', () => {
  it('counts the stars inside and states the farthest and nearest in whole light years', () => {
    const g = { axis: [0, 0, 1] as Vec3, top: [0, 1, 0] as Vec3, lengthPc: 480, photoDepthPc: 9, nearestPc: 40 / LY, farthestPc: 1563 / LY, insideCount: 43 };
    expect(coneReadout(g)).toEqual({ inside: '43', farthestLy: '1,563', nearestLine: 'The nearest is 40 ly away.' });
    expect(CONE_LINES.view).toBe("Your photo's view: the part of the sky your photo holds, from its solve, out to its farthest matched star with a measured distance.");
  });
});

// cone-pill-no-pose-one: the photo's view can be drawn only from a photo and its solution's own WCS; the pill and the
// cone's measures read the same rule
describe('where the photo\'s view can be drawn (coneDrawable)', () => {
  it('needs both the photo and its solution\'s WCS, and the cone\'s measures follow it', () => {
    const session = createSyntheticCalibratedSession() as ObservationSession;
    expect(coneDrawable(session)).toBe(true);
    expect(coneGeometryOf(session)).not.toBeNull();
    const noWcs = { ...session, observationSolution: { ...session.observationSolution!, wcs: undefined } } as ObservationSession;
    const noPhoto = { ...session, sourceAsset: undefined } as ObservationSession;
    for (const s of [noWcs, noPhoto]) {
      expect(coneDrawable(s)).toBe(false);
      expect(coneGeometryOf(s)).toBeNull();
    }
  });
});
