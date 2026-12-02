import { sourceRow, type AnswerStatement, type AnswerUnit, type ObservationSolution } from '@albedian/contracts';

/**
 * A value in its stored unit, written out once as C7 decides (UIUX-words-DECIDED-BY-LEAD.md): parsecs, astronomical
 * units, "magnitude {v}" with the word first, kelvin, degrees, arcseconds, pixels, "{v} of 1", a count as the number
 * alone, "{v} times". Three figures, as every number the app shows; a count in full.
 */
export function valueWords(amount: number, unit: AnswerUnit): string {
  // Three figures at most, with no zeros added after the last one: a catalog's 0.03 is not 0.0300
  const shown = Number(amount.toPrecision(3));
  const v = shown.toLocaleString('en-US', { maximumSignificantDigits: 3 });
  // One of a unit, as the number shown reads, is said in the singular: "1 astronomical unit" (answers-true-three,
  // FIELD's walk of main 387f7434f, LEAD ANSWER 17:41 on 1 Dec)
  const s = Math.abs(shown) === 1 ? '' : 's';
  switch (unit) {
    case 'pc':
      return `${v} parsec${s}`;
    case 'au':
      return `${v} astronomical unit${s}`;
    case 'mag':
      return `magnitude ${v}`;
    case 'K':
      return `${v} kelvin`;
    case 'deg':
      return `${v} degree${s}`;
    case 'arcsec':
      return `${v} arcsecond${s}`;
    case 'px':
      return `${v} pixel${s}`;
    case 'fraction':
      return `${v} of 1`;
    case 'count':
      return Math.round(amount).toLocaleString('en-US');
    case 'ratio':
      return `${v} times`;
  }
}

/**
 * What a statement rests on, in two or three words (C7): a catalog row by its catalog's name, and "parallax" for a
 * distance measured by one ("Hipparcos 2007 parallax"); the ephemeris as "ERFA ephemeris"; the solve as "this photo's
 * solve"; a value measured in the photo as "this photo's pixels". None where no words are decided (a pose's), or where
 * the statement and the row it names disagree.
 */
function sourceWords(statement: AnswerStatement, solution: ObservationSolution | undefined): string | null {
  const source = statement.source;
  if (source.kind === 'ephemeris') return 'ERFA ephemeris';
  if (source.kind === 'catalog') return source.release;
  if (source.kind !== 'solution_field') return null;
  const row = sourceRow(source, statement.quantity);
  if (typeof row === 'string') return null;
  // The solver's own measures, and its count of stars matched to the catalog (catalog matched, voice-matched-class-one)
  if (row.rule === 'solve' || row.rule === 'match') return "this photo's solve";
  if (row.rule === 'pose') return null;
  // A finding's own field: the statement must name the finding the path reaches
  const [root, index] = source.path;
  if (root !== 'findings' || typeof index !== 'number') return null;
  const finding = solution?.findings[index];
  if (!finding || statement.subject.kind !== 'finding' || finding.id !== statement.subject.findingId) return null;
  if (row.rule === 'measured') return "this photo's pixels";
  if (row.rule === 'own_class') return finding.evidenceClass === 'predicted' ? 'ERFA ephemeris' : "this photo's solve";
  // A catalog row by its catalog's name, with "parallax" for a distance its parallax measured
  const release = finding.catalogRef?.releaseVersion;
  if (!release) return null;
  const parallax = source.path[2] === 'catalogRef' && source.path[3] === 'bailerJonesDistancePc' && finding.catalogRef?.bailerJonesDistancePc?.method === 'geometric_parallax';
  return parallax ? `${release} parallax` : release;
}

/**
 * The small line under an answer, beside a statement's evidence tag, in the approved form "value unit · source"
 * (ask, approved 2026-11-12: "7.68 parsecs · Hipparcos 2007 parallax"; every other kind as C7 decides). None for a
 * text value, or where its source has no words; nothing is written that the statement and the row it names do not
 * carry. The count of measured points is written as its source alone (star-count-web-one, the lead's line stamped 17:00
 * on 29 Nov, UIUX-starcount-READY.md): most measured points are glow and noise, so its number read as stars; an answer
 * still carries the statement it rests on, with its Observed tag, and its line names where it comes from.
 */
export function statementLine(statement: AnswerStatement, solution: ObservationSolution | undefined): string | null {
  if (statement.value.kind !== 'number') return null;
  const source = sourceWords(statement, solution);
  if (source === null) return null;
  if (statement.quantity === 'detected_source_count') return source;
  return `${LINE_NAMES[statement.quantity] ?? ''}${valueWords(statement.value.amount, statement.value.unit)} · ${source}`;
}

/**
 * The lines that say their name before the value, as C7 writes "magnitude {v}": a place's right ascension and
 * declination, which an answer about where a thing was shows under the height and azimuth its sentence says, so each
 * line says which it is (answers-coordinates-named-one, LEAD ANSWER 13:38 on 2 Dec, FIELD's walk of main e1d40c796:
 * "187 degrees" and "-63.1 degrees" read as two more heights). No other line takes a name.
 */
const LINE_NAMES: Partial<Record<AnswerStatement['quantity'], string>> = {
  right_ascension: 'Right ascension ',
  declination: 'Declination ',
};
