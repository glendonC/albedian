import React from 'react';
import { EvidenceTag, LookIcon } from '../look/index.js';
import { isPredictedFigureWarning } from './revealStatus.js';

/**
 * One of the solve's warnings as the reveal's status column draws it: the info icon and its words (cautions, decided
 * 2026-11-12). The Sun's sentence is a predicted figure (sun-line-predicted-one; AUDIT-C's evidence sweep of c875489c2,
 * miss one), and so are the Moon's height and the Sun up or too low (moon-line-predicted-one; isPredictedFigureWarning),
 * so the Predicted tag, drawn as every tag on the reveal is, stands directly over each, as a tag stands over its
 * sentence everywhere on the reveal, and the sentence keeps its own look. Where the column already leads with the
 * Predicted tag (`columnTagged`: the estimate, the aligning, early kept and refused states) no second tag is drawn.
 */
export const StatusWarning: React.FC<{ warning: string; columnTagged: boolean }> = ({ warning, columnTagged }) => {
  const line = (
    <p className="reveal-status__warning">
      <LookIcon name="info" />
      <span>{warning}</span>
    </p>
  );
  if (columnTagged || !isPredictedFigureWarning(warning)) return line;
  return (
    <div className="reveal-status__warning-tagged">
      <EvidenceTag evidenceClass="predicted" />
      {line}
    </div>
  );
};

/** The same, as an item of the warnings list after the hairline (the no-match column, the phone's no-match screen). */
export const StatusWarnItem: React.FC<{ warning: string; columnTagged: boolean }> = ({ warning, columnTagged }) => {
  if (columnTagged || !isPredictedFigureWarning(warning)) {
    return (
      <li>
        <LookIcon name="info" />
        <span>{warning}</span>
      </li>
    );
  }
  return (
    <li className="is-predicted">
      <EvidenceTag evidenceClass="predicted" />
      <span className="reveal-status__warns-line">
        <LookIcon name="info" />
        <span>{warning}</span>
      </span>
    </li>
  );
};
