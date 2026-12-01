import fs from 'node:fs';
import path from 'node:path';
import { ObservationSolutionSchema, type CelestialFinding, type ObservationSession } from '@albedian/contracts';
import { describe, expect, it } from 'vitest';
import { BODY_PLACE_PHRASES, EQUATORIAL_PHRASES, HEIGHT_PHRASES, HELD_PLACE_PHRASES, buildActionContext, parseUtteranceToAction } from '../index';
import { createSyntheticCalibratedSession } from '../testing/syntheticSessions';

/**
 * answers-true-three (LEAD ANSWER 17:41 on 1 Dec, FIELD's walk of main 387f7434f; scope (b) ruled 18:12): "How high is
 * the Moon?" about a Moon the photo's sky holds was refused as "I did not understand "high"", while the same words
 * about a Moon below the horizon went to the answer route. How high any one thing the sky holds was, a star too, and
 * its azimuth, coordinates, right ascension or declination, is the route's question: the route answers each with its
 * own sentence on main ("the Moon was about 32 degrees above the horizon", "Rigel was 50.2 degrees up, at azimuth
 * 198.4 degrees"). Where it is and how far keep their describe card, and a command, a second name or a word no list
 * holds keeps its refusal.
 */
const parse = (text: string, session: ObservationSession) => parseUtteranceToAction(text, buildActionContext(session), session);

const base = createSyntheticCalibratedSession();
const solution = base.observationSolution!;

/** A body the predicted sky placed in this photo's sky, as the ephemeris writes its finding, with its height and azimuth. */
function placed(name: string): CelestialFinding {
  return {
    id: `finding-predicted-${name.toLowerCase()}`, observationSolutionId: solution.id, evidenceClass: 'predicted', title: name,
    subtitle: `Predicted ${name} · test data`, skyPosition: { raDeg: 40, decDeg: 10, uncertaintyArcsec: 30, altDeg: 32.2, azDeg: 224.3 },
    evidence: {
      id: `ev-ephem-${name.toLowerCase()}`, evidenceClass: 'predicted', verificationMethod: 'Synthetic test position: no ephemeris was computed',
      sourceAssetSha256: solution.sourceSha256, limitations: ['Synthetic test data'], verifiedByIndependentHoldout: false,
    },
  };
}

// The synthetic sky's stars hold no height (as a photo whose file gives no place); here Rigel holds its own, as the solve
// stores it where the file gives its place
const withHeight = solution.findings.map((f) => (f.id === 'finding_rigel' ? { ...f, skyPosition: { ...f.skyPosition!, altDeg: 50.2, azDeg: 198.4 } } : f));
const sky = { ...base, observationSolution: { ...solution, findings: [...withHeight, placed('Moon'), placed('Sun'), placed('Jupiter')] } } as ObservationSession;
const heightless = { ...base, observationSolution: { ...solution, findings: [...solution.findings, { ...placed('Moon'), skyPosition: { raDeg: 40, decDeg: 10, uncertaintyArcsec: 30 } }] } } as ObservationSession;

// The backend's own predicted sky of a Moon, Saturn and Uranus above the horizon (tests/fixtures/python_contract_solutions.json)
const ROOT = path.resolve(__dirname, '../../../..');
const HORIZON = ObservationSolutionSchema.parse(
  (JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/python_contract_solutions.json'), 'utf8')) as Record<string, unknown>).horizon_predicted_only
);
const horizon = { ...base, machines: { ...base.machines, calibration: 'predicted_only' }, observationSolution: HORIZON, selectedFindingId: null, focusedFindingId: null } as ObservationSession;

describe('@albedian/observation voice parser: how high a thing the sky holds was, and where in its coordinates', () => {
  it('starts from skies that hold the bodies asked about', () => {
    expect(sky.observationSolution!.findings.map((f) => f.title)).toEqual(expect.arrayContaining(['Moon', 'Sun', 'Jupiter']));
    expect(HORIZON.findings.map((f) => f.title)).toEqual(['Moon', 'Saturn', 'Uranus']);
  });

  it.each([
    'How high is the Moon?',
    'how high is the sun',
    'How high is Jupiter?',
    'What is the altitude of the Sun?',
    "what's the moon's altitude",
    'HOW HIGH IS THE MOON?',
    'How high is Rigel?',
    "What Is Rigel's Altitude?",
    "what is rigel's azimuth",
    'what are the coordinates of rigel',
    "what is the moon's azimuth",
  ])('%s goes to the answer route as the question it is', (text) => {
    const result = parse(text, sky);
    expect(result.refusal, text).toBeUndefined();
    expect(result.error, text).toBeUndefined();
    expect(result.action).toMatchObject({ type: 'question.ask' });
  });

  it.each(['How high is the Moon?', 'how high is saturn?', 'What is the altitude of Uranus?', "what is saturn's azimuth", "what are the moon's coordinates"])(
    '%s goes to the route on the backend\'s own predicted sky too',
    (text) => {
      const result = parse(text, horizon);
      expect(result.refusal, text).toBeUndefined();
      expect(result.action?.type).toBe('question.ask');
    }
  );

  it('reads the body by the name said, whatever its finding is titled', () => {
    const titled = { ...placed('Moon'), title: 'Moon (Predicted Ephemeris)' };
    const session = { ...base, observationSolution: { ...solution, findings: [...solution.findings, titled] } } as ObservationSession;
    expect(parse('How high is the Moon?', session).action?.type).toBe('question.ask');
  });

  it('keeps the refusal of a star this sky lacks, named beside a thing it holds', () => {
    for (const text of ['how high are the moon and vega', 'how high is the moon, vega', 'how high is the moon from vega', "what is rigel's azimuth from vega"]) {
      const result = parse(text, sky);
      expect(result.action, text).toBeUndefined();
      expect(result.refusal?.kind, text).toBe('not_in_this_sky');
    }
  });

  it('keeps the describe card for where a held body is and how far it is, as on main', () => {
    for (const [text, id] of [['where is the moon?', 'finding-predicted-moon'], ['how far is the moon?', 'finding-predicted-moon'], ['how far away is Jupiter', 'finding-predicted-jupiter']] as const) {
      expect(parse(text, sky).action, text).toMatchObject({ type: 'finding.describe', findingId: id });
    }
  });

  it('keeps a command about a held body as the command it is', () => {
    expect(parse('select the moon', sky).action).toMatchObject({ type: 'finding.select', findingId: 'finding-predicted-moon' });
  });

  it('keeps the refusal where the height is asked beside a command, a second name or a word no list holds', () => {
    for (const text of ['how high is the moon, take me there', 'select the moon how high', 'how high are the moon and jupiter', 'how high is the moon zqaaa',
      'what is the azimuth of rigel and the moon', "select rigel's coordinates", 'how high is rigel zqaaa']) {
      const result = parse(text, sky);
      expect(result.action?.type, text).not.toBe('question.ask');
      expect(result.refusal, text).toBeDefined();
    }
  });

  it('keeps the refusal where the view marked the sky unresolved', () => {
    const result = parseUtteranceToAction('How high is the Moon?', { ...buildActionContext(sky), calibrationState: 'unresolved' }, sky);
    expect(result.action?.type).not.toBe('question.ask');
    expect(result.refusal).toBeDefined();
  });

  it('keeps the describe card for where a held star is and how far it is, as on main', () => {
    for (const text of ['where is rigel?', 'how far is rigel?']) {
      expect(parse(text, sky).action, text).toMatchObject({ type: 'finding.describe', findingId: 'finding_rigel' });
    }
  });

  // The coordinates of a thing this sky does not hold keep main's refusal (AUDIT's verdict on answers-true-two): only
  // a held thing's are the route's to answer
  // Of a finding that holds no height (no place in the file, or a point the solve measured), the route says its right
  // ascension and declination: asked those, it answers as asked; asked its height or azimuth it would answer another
  // question, so main's refusal stands
  it.each(['How high is Rigel?', "what is rigel's altitude", "what is rigel's azimuth", 'how high is the moon', "what is the moon's azimuth"])(
    '%s about a thing that holds no height keeps its refusal',
    (text) => {
      const result = parse(text, heightless);
      expect(result.action, text).toBeUndefined();
      expect(result.refusal?.kind, text).toBe('not_understood');
    }
  );

  // AUDIT-C's verdict answers-true-three-words (LEAD ANSWER 19:07 on 1 Dec): of a finding that holds its height the
  // route says the height and azimuth, never the right ascension or declination asked, so main's refusal of those
  // words stands there, one test per kind; of one that holds no height the route says them, as asked
  it.each([
    'what is the declination of rigel',
    "what is rigel's right ascension",
    'Right Ascension of Rigel?',
    "what are rigel's right ascension and declination",
    'declination of the moon',
    'what is the right ascension of jupiter',
  ])('%s about a thing that holds its height keeps its refusal', (text) => {
    const result = parse(text, sky);
    expect(result.action, text).toBeUndefined();
    expect(result.refusal?.kind, text).toBe('not_understood');
  });

  it.each(["what is the moon's right ascension", 'declination of saturn'])('%s keeps its refusal on the backend\'s own predicted sky', (text) => {
    expect(parse(text, horizon).refusal?.kind, text).toBe('not_understood');
  });

  it.each(["what are rigel's coordinates", 'what is the right ascension of rigel', 'declination of the moon'])(
    '%s about a thing that holds no height goes to the route, which says them',
    (text) => {
      expect(parse(text, heightless).action?.type, text).toBe('question.ask');
    }
  );

  it('asks both the height and the azimuth of the finding, and of each finding the name stands for', () => {
    const rigel = solution.findings.find((f) => f.id === 'finding_rigel')!;
    const half = (at: Partial<NonNullable<CelestialFinding['skyPosition']>>) =>
      ({ ...base, observationSolution: { ...solution, findings: solution.findings.map((f) => (f.id === rigel.id ? { ...f, skyPosition: { ...f.skyPosition!, ...at } } : f)) } }) as ObservationSession;
    for (const [session, text] of [[half({ altDeg: 50.2 }), 'How high is Rigel?'], [half({ azDeg: 198.4 }), "what is rigel's azimuth"]] as const) {
      expect(parse(text, session).refusal?.kind, text).toBe('not_understood');
    }
    // Two findings under one name, one of them with no height: neither is the route's to answer
    const first = solution.findings[0]!;
    const named = (id: string, at: object) => ({ ...first, id, title: 'Moon', skyPosition: { ...first.skyPosition!, ...at } }) as CelestialFinding;
    for (const pair of [[named('finding-moon-a', { altDeg: 30, azDeg: 100 }), named('finding-moon-b', {})], [named('finding-moon-b', {}), named('finding-moon-a', { altDeg: 30, azDeg: 100 })]]) {
      const session = { ...base, observationSolution: { ...solution, findings: [...solution.findings, ...pair] } } as ObservationSession;
      expect(parse('how high is the moon', session).refusal?.kind).toBe('not_understood');
      expect(parse('declination of the moon', session).refusal?.kind).toBe('not_understood');
    }
  });

  it('reads the coordinate words for a held thing only', () => {
    expect(HELD_PLACE_PHRASES).toEqual([...BODY_PLACE_PHRASES, 'azimuth', 'coordinates', 'right ascension', 'declination']);
    expect(HEIGHT_PHRASES).toEqual(['how high', 'altitude', 'azimuth']);
    expect(EQUATORIAL_PHRASES).toEqual(['right ascension', 'declination']);
    const result = parse("what is vega's azimuth", sky);
    expect(result.action).toBeUndefined();
    expect(result.refusal?.kind).toBe('not_in_this_sky');
  });
});
