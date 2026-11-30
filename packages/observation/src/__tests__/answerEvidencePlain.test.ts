import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { EvidenceClass, ObservationSession } from '@albedian/contracts';
import { getEpistemicBadgeDescriptor } from '@albedian/evidence';
import { EVIDENCE_TAG_WORDS, dispatchAlbedianAction } from '../reducer';
import { createSyntheticCalibratedSession } from '../testing/syntheticSessions';

/**
 * answer-evidence-plain-one (AUDIT-C's read of mark-spoken-plain-one; the lead's order 30 Nov 10:35): the reducer's
 * answer about a finding, picked or described, names its class by the tag's own word on screen, the four words of
 * UIUX-enginewords-READY.md section 6, and never the badge's long label.
 */
const CLASSES: readonly EvidenceClass[] = ['observed', 'catalog_matched', 'predicted', 'simulated'];
const LONG_LABELS = CLASSES.map((c) => getEpistemicBadgeDescriptor(c).label).filter((label) => !Object.values(EVIDENCE_TAG_WORDS).includes(label));

/** The calibrated sample with its first finding given `evidenceClass`. */
function sessionWith(evidenceClass: EvidenceClass): { session: ObservationSession; findingId: string } {
  const base = createSyntheticCalibratedSession();
  const findings = base.observationSolution!.findings.map((f, i) => (i === 0 ? ({ ...f, evidenceClass } as typeof f) : f));
  return { session: { ...base, observationSolution: { ...base.observationSolution!, findings } }, findingId: findings[0]!.id };
}

describe("an answer about a finding names its class by the tag's own word", () => {
  it("keeps the four words the tags show on screen (design-system look.ts LOOK_EVIDENCE)", () => {
    const look = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../design-system/src/look.ts'), 'utf8');
    for (const c of CLASSES) {
      const word = new RegExp(`^\\s*${c}: \\{ word: '([^']+)'`, 'm').exec(look)?.[1];
      expect(word, c).toBeDefined();
      expect(EVIDENCE_TAG_WORDS[c], c).toBe(word);
    }
    expect(Object.keys(EVIDENCE_TAG_WORDS).sort()).toEqual([...CLASSES].sort());
  });

  it.each(CLASSES)('picking a %s finding says its tag word, never the long label', (evidenceClass) => {
    const { session, findingId } = sessionWith(evidenceClass);
    const picked = dispatchAlbedianAction(session, { type: 'finding.select', requestId: 'pick_1', expectedViewRevision: session.viewRevision, findingId });
    expect(picked.outcome.status).toBe('completed');
    const said = picked.outcome.status === 'completed' ? picked.outcome.spokenFeedback : '';
    const banner = picked.session.lastStatusBanner ?? '';
    const shown = picked.outcome.status === 'completed' ? picked.outcome.visualStatus : '';
    expect(said).toContain(`. ${EVIDENCE_TAG_WORDS[evidenceClass]}. `);
    expect(banner).toContain(` · ${EVIDENCE_TAG_WORDS[evidenceClass]} · `);
    expect(shown).toBe(banner);
    for (const label of LONG_LABELS) {
      expect(said).not.toContain(label);
      expect(banner).not.toContain(label);
    }
  });

  it.each(CLASSES)('describing a %s finding\'s evidence says "Evidence:" and its tag word, never the long label', (evidenceClass) => {
    const { session, findingId } = sessionWith(evidenceClass);
    const told = dispatchAlbedianAction(session, { type: 'finding.describe', requestId: 'desc_1', expectedViewRevision: session.viewRevision, findingId, fields: ['evidence'] });
    expect(told.outcome.status).toBe('completed');
    const said = told.outcome.status === 'completed' ? told.outcome.spokenFeedback : '';
    expect(told.session.lastStatusBanner).toBe(said);
    expect(said).toContain(`Evidence: ${EVIDENCE_TAG_WORDS[evidenceClass]}. ${getEpistemicBadgeDescriptor(evidenceClass).disclosure}`);
    for (const label of LONG_LABELS) expect(said).not.toContain(label);
  });
});
