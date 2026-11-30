import { describe, expect, it } from 'vitest';
import { CelestialFindingSchema, type CelestialFinding } from '@albedian/contracts';
import { sample } from '../../components/__tests__/poseSessions.js';
import { starCardFacts } from '../starCardFacts.js';

// The picked star's card (reveal, approved 2026-11-12, laptop screen 3; numberglyph, cautions and original, decided
// the same night). Every word and number is the finding's own; a fact it does not have is left out, never filled in.

const betelgeuse = sample('plate_calibrated').findings.find((f) => f.title === 'Betelgeuse')!;
// A catalog matched star as the server writes one today (the public sample's Acrux, its numbers rounded here)
const acrux: CelestialFinding = CelestialFindingSchema.parse({
  ...betelgeuse,
  id: 'finding-hip-60718',
  title: 'Acrux',
  subtitle: 'Alpha1 Crucis · HR 4730 · 98.7 pc [94.0-103.9 pc]',
  evidenceClass: 'catalog_matched',
  sourceDetection: { ...betelgeuse.sourceDetection!, snr: 186.717 },
  inferredDistancePc: { lower: 93.98, median: 98.7188, upper: 103.9, method: 'geometric_parallax' },
  catalogRef: {
    ...betelgeuse.catalogRef!,
    id: 'hip-60718',
    provider: 'Hipparcos',
    releaseVersion: 'Hipparcos 2007',
    catalogSourceId: 'HIP 60718',
    commonName: 'Acrux',
    bayerDesignation: 'Alpha1 Crucis',
    constellation: 'Cru',
    citation: 'Catalog id, Hipparcos Hp magnitude and distance: Hipparcos 2007, van Leeuwen (2007) A&A 474, 653.',
  },
  evidence: {
    ...betelgeuse.evidence,
    catalogReferenceId: 'hip-60718',
    limitations: [
      "Distance is from the star's Hipparcos 2007 parallax, with the range its error allows; not measured from this photo.",
      "Its brightness is the catalog's own Hipparcos Hp measure, not the usual V magnitude.",
    ],
  },
});
const withRef = (over: Record<string, unknown>) => ({ ...acrux, catalogRef: { ...acrux.catalogRef!, ...over } }) as CelestialFinding;

describe('starCardFacts: a catalog matched star', () => {
  const facts = starCardFacts(acrux);

  it('carries its own evidence class, its name, and its designation with the constellation written in full', () => {
    expect(CelestialFindingSchema.parse(acrux).subtitle).toBe('Alpha1 Crucis · HR 4730 · 98.7 pc [94.0-103.9 pc]');
    expect(facts.evidenceClass).toBe('catalog_matched');
    expect(facts.title).toBe('Acrux');
    expect(facts.subLine).toBe('Alpha1 Crucis · Crux');
  });

  it('writes the catalog distance in light years to three figures for inverse parallax and both Bailer-Jones priors', () => {
    expect(facts.numbers[0]).toEqual({ value: '322', unit: 'ly', label: 'away from Earth', evidenceClass: 'catalog_matched' });
    const etaLupi = CelestialFindingSchema.parse({
      ...acrux,
      id: 'finding-gaia-dr3-6010394022995479936',
      title: 'Eta Lupi',
      subtitle: 'Eta Lupi · 131.6 pc [125.0-139.0 pc]',
      inferredDistancePc: { lower: 125.0, median: 131.6, upper: 139.0, method: 'geometric_bailer_jones_edr3' },
      catalogRef: {
        ...acrux.catalogRef!,
        id: 'gaia-dr3-6010394022995479936',
        provider: 'Gaia DR3',
        releaseVersion: 'Gaia DR3 (2022)',
        catalogSourceId: 'Gaia DR3 6010394022995479936',
        commonName: 'Eta Lupi',
        bayerDesignation: 'Eta Lupi',
        constellation: 'Lup',
        bailerJonesDistancePc: undefined,
      },
      evidence: { ...acrux.evidence, catalogReferenceId: 'gaia-dr3-6010394022995479936' },
    });
    const bjGeo = starCardFacts(etaLupi);
    expect(bjGeo.canGoThere).toBe(true);
    expect(bjGeo.numbers[0]).toEqual({ value: '429', unit: 'ly', label: 'away from Earth', evidenceClass: 'catalog_matched' });
  });

  it("maps OpenNGC's Serpens Caput (Se1) and Serpens Cauda (Se2) codes to Serpens on deep-sky cards", () => {
    const m5 = CelestialFindingSchema.parse({
      ...acrux,
      id: 'finding-openngc-ngc5904',
      title: 'NGC 5904',
      subtitle: 'Globular cluster in Serpens',
      evidenceClass: 'predicted',
      sourceDetection: undefined,
      inferredDistancePc: undefined,
      cartesianParsecICRS: undefined,
      catalogRef: {
        id: 'openngc-ngc5904',
        provider: 'OpenNGC',
        releaseVersion: 'OpenNGC 20231210',
        catalogSourceId: 'NGC5904',
        commonName: 'NGC 5904',
        constellation: 'Se1',
        objectType: 'deep_sky',
        coordinateEpoch: 'J2000.0',
        raDeg: 229.6384,
        decDeg: 2.081,
        apparentMagnitude: 5.65,
        citation: 'OpenNGC',
      },
      evidence: {
        id: 'ev-m5',
        evidenceClass: 'predicted',
        verificationMethod: 'Catalog centre placed through the verified WCS',
        limitations: ['Catalog centre only.'],
        verifiedByIndependentHoldout: false,
      },
    });
    const m16 = CelestialFindingSchema.parse({
      ...m5,
      id: 'finding-openngc-ngc6611',
      title: 'Eagle Nebula',
      catalogRef: { ...m5.catalogRef!, id: 'openngc-ngc6611', catalogSourceId: 'NGC6611', commonName: 'Eagle Nebula', constellation: 'Se2', apparentMagnitude: 6.0 },
    });
    expect(starCardFacts(m5, { type: 'GCl', vMag: 5.65, bMag: null }).subLine).toBe('Globular cluster · Serpens');
    expect(starCardFacts(m16, { type: 'Cl+N', vMag: 6.0, bMag: null }).subLine).toBe('Star cluster and nebula · Serpens');
  });

  it('writes the measured signal to noise as a whole number of times, as an observed value', () => {
    expect(facts.numbers[1]).toEqual({ value: '187', unit: '×', label: 'above the noise', evidenceClass: 'observed' });
    expect(facts.numbers).toHaveLength(2);
  });

  it('names the catalog release and the row, and can be flown to', () => {
    expect(facts.sourceLine).toBe('Hipparcos 2007 · HIP 60718');
    expect(facts.canGoThere).toBe(true);
  });

  it('keeps three figures at any distance: a near star with a decimal, a far one in whole light years with thousands grouped', () => {
    const at = (pc: number) => starCardFacts({ ...acrux, inferredDistancePc: { lower: pc, median: pc, upper: pc, method: 'geometric_parallax' } } as CelestialFinding).numbers[0]!.value;
    expect(at(1.3)).toBe('4.24');
    expect(at(7.68)).toBe('25.0');
    expect(at(98.7188)).toBe('322');
    expect(at(479.1)).toBe('1,560');
  });

  it("puts the finding's own limitations at the foot, word for word and in order", () => {
    expect(facts.notes).toEqual([
      "Distance is from the star's Hipparcos 2007 parallax, with the range its error allows; not measured from this photo.",
      "Its brightness is the catalog's own Hipparcos Hp measure, not the usual V magnitude.",
    ]);
  });

  it("writes the sample's own Vega as the approved picture does: 25.0 ly, 427 times, keeping full Latin constellation names on pinned stars", () => {
    const vega = CelestialFindingSchema.parse({
      ...acrux,
      id: 'finding-star-vega',
      title: 'Vega',
      subtitle: 'Alpha Lyrae · 3 Lyr · HR 7001 · 7.7 pc [7.7-7.7 pc]',
      sourceDetection: { ...acrux.sourceDetection!, snr: 426.7 },
      inferredDistancePc: { lower: 7.66, median: 7.68, upper: 7.7, method: 'geometric_parallax' },
      catalogRef: {
        ...acrux.catalogRef!,
        id: 'star-vega',
        commonName: 'Vega',
        catalogSourceId: 'HIP 91262',
        bayerDesignation: 'Alpha Lyrae',
        flamsteedNumber: 3,
        constellation: 'Lyra',
      },
      evidence: { ...acrux.evidence, catalogReferenceId: 'star-vega' },
    });
    const v = starCardFacts(vega);
    expect(v.subLine).toBe('Alpha Lyrae · Lyra');
    expect(v.numbers.map((n) => `${n.value} ${n.unit} ${n.label}`)).toEqual(['25.0 ly away from Earth', '427 × above the noise']);
    expect(v.sourceLine).toBe('Hipparcos 2007 · HIP 91262');
    expect(starCardFacts(betelgeuse).subLine).toBe('Alpha Orionis · Orion');
    expect(starCardFacts(withRef({ bayerDesignation: undefined, constellation: 'Canis Major' })).subLine).toBe('Canis Major');
  });

  it('falls back to flamsteedLongDesignation on Flamsteed-only proper-named stars such as Atlas, Electra and Maia', () => {
    const atlas = CelestialFindingSchema.parse({
      ...acrux,
      id: 'finding-hip-17847',
      title: 'Atlas',
      subtitle: '27 Tau · HR 1178 · 118.6 pc [113.8-123.9 pc]',
      evidenceClass: 'predicted',
      sourceDetection: undefined,
      catalogRef: {
        ...acrux.catalogRef!,
        id: 'hip-17847',
        catalogSourceId: 'HIP 17847',
        commonName: 'Atlas',
        bayerDesignation: undefined,
        flamsteedNumber: 27,
        constellation: 'Tau',
      },
      evidence: {
        id: 'ev-hip-17847',
        evidenceClass: 'predicted',
        catalogReferenceId: 'hip-17847',
        verificationMethod: 'Predicted for the given time and place; not measured in the image',
        limitations: ['Catalog position only.'],
        verifiedByIndependentHoldout: false,
      },
    });
    const electra = CelestialFindingSchema.parse({
      ...atlas,
      id: 'finding-hip-17499',
      title: 'Electra',
      subtitle: '17 Tau · HR 1142 · 124.2 pc [120.5-128.2 pc]',
      catalogRef: { ...atlas.catalogRef!, id: 'hip-17499', catalogSourceId: 'HIP 17499', commonName: 'Electra', flamsteedNumber: 17 },
      evidence: { ...atlas.evidence, id: 'ev-hip-17499', catalogReferenceId: 'hip-17499' },
    });
    const maia = CelestialFindingSchema.parse({
      ...acrux,
      id: 'finding-hip-17573',
      title: 'Maia',
      subtitle: '20 Tau · HR 1149 · 115.6 pc [111.4-120.1 pc]',
      catalogRef: {
        ...acrux.catalogRef!,
        id: 'hip-17573',
        catalogSourceId: 'HIP 17573',
        commonName: 'Maia',
        bayerDesignation: undefined,
        flamsteedNumber: 20,
        constellation: 'Taurus',
      },
      evidence: { ...acrux.evidence, id: 'ev-hip-17573', catalogReferenceId: 'hip-17573' },
    });
    expect(starCardFacts(atlas).subLine).toBe('27 Tauri · Taurus');
    expect(starCardFacts(electra).subLine).toBe('17 Tauri · Taurus');
    expect(starCardFacts(maia).subLine).toBe('20 Tauri · Taurus');
  });
});

describe('starCardFacts: a star with no name (INTERIM: UIUX-unnamed-QUESTION.md)', () => {
  const nameless = (provider: 'Gaia DR3' | 'Hipparcos', id: string) =>
    ({ ...withRef({ provider, catalogSourceId: id, commonName: id, bayerDesignation: undefined, constellation: 'Cen' }), title: id }) as CelestialFinding;

  it("titles it by its catalog's name and puts its number in that catalog with the constellation on the small line", () => {
    const facts = starCardFacts(nameless('Gaia DR3', 'Gaia DR3 6125166320994675456'));
    expect(facts.title).toBe('Gaia DR3');
    expect(facts.subLine).toBe('6125166320994675456 · Centaurus');
    // The title and the small line already say what the catalog line would
    expect(facts.sourceLine).toBeNull();
    const hip = starCardFacts(nameless('Hipparcos', 'HIP 71683'));
    expect(hip.title).toBe('Hipparcos');
    expect(hip.subLine).toBe('71683 · Centaurus');
  });

  it('keeps the number alone where the constellation has no full name, and changes nothing for a star with a name', () => {
    const facts = starCardFacts({ ...nameless('Gaia DR3', 'Gaia DR3 6125166320994675456'), catalogRef: { ...nameless('Gaia DR3', 'Gaia DR3 6125166320994675456').catalogRef!, constellation: 'Xyz' } } as CelestialFinding);
    expect(facts.subLine).toBe('6125166320994675456');
    expect(starCardFacts(acrux).title).toBe('Acrux');
    expect(starCardFacts(acrux).sourceLine).not.toBeNull();
  });
});

describe('starCardFacts: a predicted object (INTERIM: UIUX-predicted-pick-QUESTION.md)', () => {
  it("ends with the solve's own sentence for a prediction, once, and gives it to no other kind", () => {
    const sentence = 'Predicted for the given time and place; not measured in the image';
    const predicted = { ...acrux, evidenceClass: 'predicted', sourceDetection: undefined, evidence: { ...acrux.evidence, evidenceClass: 'predicted', verificationMethod: sentence, limitations: [] } } as unknown as CelestialFinding;
    expect(starCardFacts(predicted).notes).toEqual([`${sentence}.`]);
    expect(starCardFacts(predicted).numbers.map((n) => n.label)).toEqual(['away from Earth']);
    expect(starCardFacts(predicted).canGoThere).toBe(false);
    // Already among its limitations: not said twice
    const twice = { ...predicted, evidence: { ...predicted.evidence, limitations: [`${sentence}.`] } } as CelestialFinding;
    expect(starCardFacts(twice).notes).toEqual([`${sentence}.`]);
    expect(starCardFacts(acrux).notes.some((n) => n.startsWith('Predicted'))).toBe(false);
  });
});

describe('starCardFacts: what a finding does not have is left out', () => {
  it('leaves the designation out of the line under the name when it is the name, and keeps the constellation', () => {
    expect(starCardFacts({ ...withRef({ commonName: 'HIP 60718' }), title: 'Alpha1 Crucis' }).subLine).toBe('Crux');
    expect(starCardFacts({ ...withRef({ commonName: 'HIP 1366', catalogSourceId: 'HIP 1366', bayerDesignation: 'Theta Andromedae', flamsteedNumber: 24, constellation: 'And' }), title: 'Theta Andromedae' }).subLine).toBe('Andromeda');
    expect(starCardFacts({ ...withRef({ commonName: 'HIP 154', catalogSourceId: 'HIP 154', bayerDesignation: undefined, flamsteedNumber: 30, constellation: 'Psc' }), title: '30 Piscium' }).subLine).toBe('Pisces');
    expect(starCardFacts(withRef({ bayerDesignation: undefined })).subLine).toBe('Crux');
  });

  it('writes no line under the name for a constellation it has no full name for, rather than a code', () => {
    expect(starCardFacts(withRef({ bayerDesignation: undefined, constellation: 'Xyz' })).subLine).toBeNull();
    expect(starCardFacts(withRef({ bayerDesignation: undefined, flamsteedNumber: 27, constellation: 'Xyz' })).subLine).toBeNull();
    expect(starCardFacts(withRef({ constellation: 'Xyz' })).subLine).toBe('Alpha1 Crucis');
  });

  it('shows no distance without a catalog distance, and none from an ephemeris distance', () => {
    expect(starCardFacts({ ...acrux, inferredDistancePc: undefined }).numbers.map((n) => n.label)).toEqual(['above the noise']);
    const planet = { ...acrux, inferredDistancePc: { lower: 0.00002, median: 0.000021, upper: 0.000022, method: 'ephemeris' } } as unknown as CelestialFinding;
    expect(starCardFacts(planet).numbers.map((n) => n.label)).toEqual(['above the noise']);
  });

  it('shows no signal to noise for a finding that was not measured in the photo', () => {
    const predicted = { ...acrux, evidenceClass: 'predicted', sourceDetection: undefined } as CelestialFinding;
    const facts = starCardFacts(predicted);
    expect(facts.numbers).toEqual([{ value: '322', unit: 'ly', label: 'away from Earth', evidenceClass: 'predicted' }]);
    // A predicted star is never one the app flies to: its card offers Original pixels only
    expect(facts.canGoThere).toBe(false);
    expect(facts.evidenceClass).toBe('predicted');
  });

  it('cannot be flown to without a usable catalog distance', () => {
    expect(starCardFacts({ ...acrux, inferredDistancePc: undefined }).canGoThere).toBe(false);
  });

  it('has no source line and no numbers for a point with no catalog row and no measurement', () => {
    const bare = { ...acrux, evidenceClass: 'predicted', catalogRef: undefined, sourceDetection: undefined, inferredDistancePc: undefined } as CelestialFinding;
    const facts = starCardFacts(bare);
    expect(facts.subLine).toBeNull();
    expect(facts.sourceLine).toBeNull();
    expect(facts.numbers).toEqual([]);
  });

  it("adds Gaia's own caution after the limitations when its fit is loose, and not otherwise", () => {
    const loose = withRef({ astrophysics: { ruwe: 1.62 } });
    expect(starCardFacts(loose).notes.at(-1)).toBe("Gaia's position fit for this star is loose (RUWE 1.62). Read the distance with care.");
    expect(starCardFacts(loose).notes).toHaveLength(3);
    expect(starCardFacts(withRef({ astrophysics: { ruwe: 1.4 } })).notes).toHaveLength(2);
    expect(starCardFacts(acrux).notes).toHaveLength(2);
  });

  it('has no notes for a finding with no limitation', () => {
    expect(starCardFacts({ ...acrux, evidence: { ...acrux.evidence, limitations: [] } }).notes).toEqual([]);
  });
});

// C24 (UIUX-starplacewords-READY.md item 1): a predicted star's place caution shows its first sentence on the card; what
// its stated uncertainty adds stays in the solution's record
describe("starCardFacts: a predicted star's place caution", () => {
  const PLACE =
    "Placed in the sky for that moment and place, at sea level; near the horizon it sits a little low, since the air's bending of light is left out.";
  const ADDS =
    "Its stated uncertainty adds UT1 - UTC (up to 13.5 arcseconds), polar motion, its own parallax (left out of its place), the stored precision of its motion, and, for a row with no proper motion or radial velocity, the motion it may have, up to the fastest star in the tiles; the catalog's own position and motion errors are not in it.";
  it('shows the first sentence only, the others whole and in order', () => {
    const facts = starCardFacts({ ...acrux, evidence: { ...acrux.evidence, limitations: [`${PLACE} ${ADDS}`, "Its brightness is the catalog's own Hipparcos Hp measure, not the usual V magnitude."] } } as CelestialFinding);
    expect(facts.notes.slice(0, 2)).toEqual([PLACE, "Its brightness is the catalog's own Hipparcos Hp measure, not the usual V magnitude."]);
    expect(facts.notes.join(' ')).not.toContain('UT1');
  });
});

// C31 (UIUX-moonposewords-READY.md): StarCard cuts the observed glare's two-sentence limitation to its first sentence
describe("starCardFacts: C31's observed glare limitation", () => {
  const SHOWN = 'Measured on the picture: its place, area and width; its core is clipped, so it is at least as bright as measured.';
  const RECORD = 'Its flux and SNR are lower bounds where its brightest pixels are clipped.';
  it('cuts C31 to its first sentence on the card while leaving non-matching limitations whole', () => {
    const glare = {
      ...acrux,
      id: 'finding-observed-sun-glare',
      title: 'Bright glare',
      subtitle: 'Taken to be the Sun',
      evidenceClass: 'observed',
      catalogRef: undefined,
      inferredDistancePc: undefined,
      evidence: { ...acrux.evidence, evidenceClass: 'observed', limitations: [`${SHOWN} ${RECORD}`, 'Taken to be the Sun, not confirmed by stars.'] },
    } as CelestialFinding;
    expect(starCardFacts(glare).notes).toEqual([SHOWN, 'Taken to be the Sun, not confirmed by stars.']);
  });
});
