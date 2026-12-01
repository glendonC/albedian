import { describe, expect, it } from 'vitest';
import type { CelestialFinding, ObservationSession, ObservationSolution } from '@albedian/contracts';
import { pixelToWorldWCS } from '@albedian/camera-rig';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { sessionPhotoRect } from '../../components/sourcePhotoRect.js';
import { parseDeepSkyTable } from '../deepSky.js';
import { phoneMarkRect, phoneSlotCrop } from '../phoneSlot.js';
import { revealMarks } from '../revealMarks.js';

// names-in-shown-part-one (WEB-UX's walk of main 5fe7afd71, 1 Dec): at phone width a landscape photo covers the slot and
// runs past the window's sides, and a name was kept inside the whole photo, so rp-b-22's "Wild Duck Cluster" ran 44 px
// past the window's right edge and read "Wild Duc". The phone's marks already keep to the part shown
// (phone-marks-in-slot-one: "no ring or name stands where no picture is"); their names now keep to it too, a star's and
// a deep-sky object's, on either side. The photo is the calibrated fixture, 960 by 540, at the design's 390 by 844.

const W = 390;
const H = 844;
const PHOTO = { width: 960, height: 540 };
const base = sample('plate_calibrated');
const template = base.findings.find((f) => f.title === 'Betelgeuse')!;
const wcs = base.wcs!;

const TABLE = parseDeepSkyTable({
  format: 'albedian.deep-sky-catalog',
  formatVersion: 1,
  release: 'OpenNGC v20260501',
  columns: ['name', 'type', 'raDeg', 'decDeg', 'constellation', 'bMag', 'vMag', 'commonNames'],
  rows: [
    ['NGC3532', 'OCl', 166.4, -58.8, 'Car', 3.28, 3.0, ['Wishing Well Cluster']],
    ['NGC5139', 'GCl', 201.7, -47.5, 'Cen', 6.12, 5.33, ['Omega Centauri']],
  ],
})!;

function sessionOf(findings: CelestialFinding[], pickedId: string | null = null): ObservationSession {
  const session = poseSession(base);
  return {
    ...session,
    selectedFindingId: pickedId,
    sourceAsset: { ...session.sourceAsset!, width: PHOTO.width, height: PHOTO.height, displayOrientation: { quarterTurnsClockwise: 0, mirrored: false } },
    cropTransform: { ...session.cropTransform, ...phoneSlotCrop(PHOTO.width, PHOTO.height, W, H) },
    observationSolution: { ...session.observationSolution!, findings } as ObservationSolution,
  } as ObservationSession;
}

const rect = sessionPhotoRect(sessionOf([]), W, H)!;
const shown = phoneMarkRect(rect, W, H);
const scale = rect.widthPx / PHOTO.width;
/** The photo pixel drawn at a window point. */
const photoAt = (xPx: number, yPx: number) => ({ u: (xPx - rect.leftPx) / scale - 0.5, v: (yPx - rect.topPx) / scale - 0.5 });
const midY = shown.topPx + shown.heightPx / 2;

function star(title: string, xPx: number, magnitude: number): CelestialFinding {
  const { u, v } = photoAt(xPx, midY);
  return {
    ...template,
    id: `finding-${title.toLowerCase()}`,
    title,
    sourceDetection: { ...template.sourceDetection!, xPx: u, yPx: v },
    catalogRef: { ...template.catalogRef!, commonName: title, catalogSourceId: `HIP ${Math.round(xPx)}`, apparentMagnitude: magnitude },
  } as CelestialFinding;
}

function deep(name: string, title: string, xPx: number): CelestialFinding {
  const { u, v } = photoAt(xPx, midY);
  const sky = pixelToWorldWCS(u, v, wcs);
  return {
    ...template,
    id: `finding-openngc-${name}`,
    title,
    evidenceClass: 'predicted',
    sourceDetection: undefined,
    inferredDistancePc: undefined,
    skyPosition: { ...template.skyPosition!, raDeg: sky.raDeg, decDeg: sky.decDeg },
    catalogRef: {
      id: `openngc-${name}`,
      provider: 'OpenNGC',
      releaseVersion: 'OpenNGC v20260501',
      catalogSourceId: name,
      commonName: title,
      objectType: 'deep_sky',
      coordinateEpoch: 'J2000.0',
      raDeg: sky.raDeg,
      decDeg: sky.decDeg,
      apparentMagnitude: 3,
    },
    evidence: { ...template.evidence!, evidenceClass: 'predicted' },
  } as CelestialFinding;
}

const marksOf = (findings: CelestialFinding[], pickedId: string | null = null) =>
  revealMarks(sessionOf(findings, pickedId), W, H, { phone: true, deepSky: TABLE, shownPx: shown });
const byTitle = (findings: CelestialFinding[], pickedId: string | null = null) => Object.fromEntries(marksOf(findings, pickedId).map((m) => [m.finding.title, m]));

describe('names-in-shown-part-one: at phone width a name keeps to the part of the photo shown', () => {
  it('the fixture is the case walked: the photo runs past both sides of the window, the part shown is the window', () => {
    expect(rect.leftPx).toBeLessThan(-100);
    expect(rect.leftPx + rect.widthPx).toBeGreaterThan(W + 100);
    expect([shown.leftPx, shown.leftPx + shown.widthPx]).toEqual([0, W]);
  });

  it("a star's name near the window's right edge goes to its left, and in the middle stays on its right", () => {
    const edge = byTitle([star('Achernar', W - 40, 0.5)]).Achernar!;
    expect(edge.xPx).toBeCloseTo(W - 40, 0);
    expect(edge).toMatchObject({ name: 'Achernar', nameOnLeft: true });
    expect(byTitle([star('Achernar', W / 2, 0.5)]).Achernar).toMatchObject({ name: 'Achernar', nameOnLeft: false });
  });

  it("the picked star's name near the window's right edge goes to its left", () => {
    const picked = star('Achernar', W - 40, 0.5);
    expect(byTitle([picked], picked.id).Achernar).toMatchObject({ picked: true, name: 'Achernar', nameOnLeft: true });
  });

  it("a deep-sky name that would run past the window's right edge is drawn on its left (the walk's Wild Duc)", () => {
    const cluster = byTitle([deep('NGC3532', 'Wishing Well Cluster', W - 50)])['Wishing Well Cluster']!;
    expect(cluster.xPx).toBeGreaterThan(W - 60);
    expect(cluster).toMatchObject({ deepSky: expect.any(String), name: 'Wishing Well Cluster', nameOnLeft: true });
  });

  it("a deep-sky name with its right side taken, near the window's left edge, is not drawn off the window", () => {
    // A star 20 px to its right takes its right side; its left side would start left of the window
    const marks = byTitle([deep('NGC5139', 'Omega Centauri', 24), star('Kappa Centauri', 44, 3.1)]);
    expect(marks['Omega Centauri']).toMatchObject({ deepSky: expect.any(String), name: null });
  });

  it('a part shown that starts inside the window keeps names to its own right edge, not the width from the window', () => {
    // A made part 60 px in and 260 wide: its right edge at 320. A star 30 px inside it would put its name past 320
    const part = { leftPx: 60, topPx: shown.topPx, widthPx: 260, heightPx: shown.heightPx };
    const inPart = (findings: CelestialFinding[]) =>
      Object.fromEntries(revealMarks(sessionOf(findings), W, H, { phone: true, deepSky: TABLE, shownPx: part }).map((m) => [m.finding.title, m]));
    expect(inPart([star('Achernar', 290, 0.5)]).Achernar).toMatchObject({ name: 'Achernar', nameOnLeft: true });
    expect(inPart([star('Achernar', 150, 0.5)]).Achernar).toMatchObject({ name: 'Achernar', nameOnLeft: false });
    // Its name ends at about 290, inside 320 but past 260, the part's width alone
    expect(inPart([star('Achernar', 225, 0.5)]).Achernar).toMatchObject({ name: 'Achernar', nameOnLeft: false });
    // Its right side taken, its left side would start at about 52: inside the window, outside the part, so not drawn
    expect(inPart([deep('NGC5139', 'Omega Centauri', 150), star('Kappa Centauri', 170, 3.1)])['Omega Centauri']).toMatchObject({ name: null });
  });
});
