import type { ObservationSession } from '@albedian/contracts';
import { describe, expect, it } from 'vitest';
import { BODY_PLACE_PHRASES, buildActionContext, parseUtteranceToAction } from '../index';
import { createSyntheticCalibratedSession } from '../testing/syntheticSessions';

/**
 * answers-true-two (LEAD ANSWER 13:17 on 1 Dec, FILES yes for this parser): where a Sun, a Moon or a planet the
 * predicted sky places was, or how far, asked of a worked out sky that does not hold it (it was below the horizon) on a
 * file with its capture time and place, is the answer route's question: the route answers from the ephemeris, as the
 * screen's own sentence places the Sun ("Where is the Sun?" said "The Sun was not found in this photo's sky." beside the
 * screen's "The Sun was about 43 degrees below the horizon"). A command, another kind of question, a star this sky
 * lacks, a planet the predicted sky never places, and a file with no time or place keep their refusals.
 */
const parse = (text: string, session: ObservationSession) => parseUtteranceToAction(text, buildActionContext(session), session);

const sky = createSyntheticCalibratedSession();
const bodies = new Set(['Moon', 'Sun', 'Saturn']);

describe('@albedian/observation voice parser: a question about a body this sky did not place', () => {
  it('starts from a worked out sky with a time and a place, and no Moon, Sun or Saturn', () => {
    const solution = sky.observationSolution!;
    expect(typeof solution.observedAtUTC).toBe('string');
    expect(solution.observerLocation).toBeDefined();
    expect(solution.findings.some((f) => bodies.has(f.title))).toBe(false);
  });

  it.each(['where is the sun?', 'Where is the Moon?', 'how high is the sun', 'how far is the moon?', 'how far away is Saturn?', "what's the moon's altitude"])(
    '%s goes to the answer route as a question',
    (text) => {
      const result = parse(text, sky);
      expect(result.refusal).toBeUndefined();
      expect(result.action?.type).toBe('question.ask');
    }
  );

  it.each([
    ['fly to the sun', 'sun', 'the Sun'],
    ['take me to the moon', 'moon', 'the Moon'],
    ['select saturn', 'saturn', 'Saturn'],
    ['how bright is the moon?', 'moon', 'the Moon'],
    ['what is the sun', 'sun', 'the Sun'],
  ])('%s keeps its refusal', (text, said, name) => {
    const result = parse(text, sky);
    expect(result.action).toBeUndefined();
    expect(result.refusal).toEqual({ kind: 'not_in_this_sky', said, name });
  });

  it('keeps the refusal for a star this sky lacks, and for a body named beside one', () => {
    for (const text of ['where is Vega?', 'where are the moon and vega']) {
      const result = parse(text, sky);
      expect(result.action).toBeUndefined();
      expect(result.refusal?.kind).toBe('not_in_this_sky');
    }
  });

  // AUDIT's verdict answers-true-two (LEAD ANSWER 15:00 on 1 Dec): no sentence says the azimuth, right ascension,
  // declination or coordinates of a body the solve did not place, so the route keeps main's refusal and so does this,
  // whatever the case they are typed in
  it.each([
    "what is the moon's azimuth",
    "what is the sun's right ascension",
    'what is the declination of saturn',
    "what are the moon's coordinates",
    'where is the moon, and its azimuth?',
    "What is the Moon's Azimuth?",
  ])('%s keeps its refusal', (text) => {
    const result = parse(text, sky);
    expect(result.action).toBeUndefined();
    expect(result.refusal?.kind).toBe('not_in_this_sky');
  });

  it('keeps the refusal where the question names anything else beside the body, so the route never answers another question', () => {
    const held = sky.observationSolution!.findings.find((f) => f.id === 'finding_rigel')!.title;
    for (const text of [`how far is ${held} from the moon?`, 'the distance from zqaaa to the sun', 'how far is the moon from the moon?', 'how far is the moon from the sun?']) {
      const result = parse(text, sky);
      expect(result.action, text).toBeUndefined();
      expect(result.refusal?.kind, text).toBe('not_in_this_sky');
    }
  });

  it('keeps the sentence that the app does not predict Mercury or Neptune', () => {
    for (const [text, name] of [['where is mercury?', 'Mercury'], ['how far is neptune', 'Neptune']] as const) {
      expect(parse(text, sky).refusal).toEqual({ kind: 'not_predicted', said: name.toLowerCase(), name });
    }
  });

  it('keeps the refusal where the file gives no time or no place', () => {
    const { observedAtUTC: _time, ...timeless } = sky.observationSolution!;
    const { observerLocation: _place, ...placeless } = sky.observationSolution!;
    for (const solution of [timeless, placeless]) {
      const session = { ...sky, observationSolution: solution } as ObservationSession;
      const result = parse('where is the sun?', session);
      expect(result.action).toBeUndefined();
      expect(result.refusal?.kind).toBe('not_in_this_sky');
    }
  });

  it('keeps its own refusal of a question that names nothing, with nothing in view', () => {
    const session = { ...sky, selectedFindingId: null, focusedFindingId: null } as ObservationSession;
    for (const text of ['how far is it?', 'where is that?']) {
      const result = parse(text, session);
      expect(result.action).toBeUndefined();
      expect(result.refusal?.kind).toBe('nothing_in_view');
    }
  });

  it('keeps the sky not worked out where the solve did not work it out', () => {
    const session = { ...sky, observationSolution: { ...sky.observationSolution!, status: 'unresolved' } } as ObservationSession;
    const result = parse('where is the sun?', session);
    expect(result.action).toBeUndefined();
    expect(result.refusal?.kind).toBe('sky_not_worked_out');
  });

  it('reads the route phrases for where a thing was and how far it is', () => {
    expect(BODY_PLACE_PHRASES).toContain('where is');
    expect(BODY_PLACE_PHRASES).toContain('how far');
    for (const phrase of ['azimuth', 'coordinates', 'right ascension', 'declination']) expect(BODY_PLACE_PHRASES).not.toContain(phrase);
  });
});
