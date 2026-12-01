import React from 'react';
import { EvidenceTag, LookIcon } from '../look/index.js';
import { isPredictedFigureWarning, isSunPhaseWarning } from './revealStatus.js';

/**
 * card-notes-two (UIUX-card-notes-READY.md item 11): the Sun's sentence whose band is daytime or civil twilight, read
 * from its own words as sky_phase writes them. On a no-match screen it is the reason, not a detail (on rp-c-09 the one
 * line that says the photo was taken in daylight), so it stays in view while every other warning folds.
 */
export function isDaylightSunWarning(warning: string): boolean {
  return isSunPhaseWarning(warning) && /: (daytime|civil twilight), by the /.test(warning);
}

/**
 * The daylight Sun sentence kept in view on a no-match screen (item 11): the column's own sentence look (StatusWarning,
 * with the Predicted tag directly over it where the column does not lead with one), set 12 px under the outcome sentence
 * and above the actions at 13 px in ink 66 percent (reveal.css .reveal-status__day).
 */
export const StatusDaySun: React.FC<{ warning: string; columnTagged: boolean }> = ({ warning, columnTagged }) => (
  <div className="reveal-status__day">
    <StatusWarning warning={warning} columnTagged={columnTagged} />
  </div>
);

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
      {/* card-notes-three (UIUX-card-notes-READY.md item 15): the words one inline run inside the sentence's block, so a
          line box can be drawn behind each line of it alone */}
      <span>
        <span className="reveal-status__words">{warning}</span>
      </span>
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
        <span>
          <span className="reveal-status__words">{warning}</span>
        </span>
      </li>
    );
  }
  return (
    <li className="is-predicted">
      <EvidenceTag evidenceClass="predicted" />
      <span className="reveal-status__warns-line">
        <LookIcon name="info" />
        <span>
          <span className="reveal-status__words">{warning}</span>
        </span>
      </span>
    </li>
  );
};
