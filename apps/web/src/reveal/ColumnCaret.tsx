import React from 'react';

/** The caret's path, as the phone readout's caret circle draws it (Phosphor's caret-up, as PilotPieces.tsx's CARET_UP). */
const COLUMN_CARET_UP = 'M213.66,165.66a8,8,0,0,1-11.32,0L128,91.31,53.66,165.66a8,8,0,0,1-11.32-11.32l80-80a8,8,0,0,1,11.32,0l80,80A8,8,0,0,1,213.66,165.66Z';

/**
 * flight-column-one (UIUX-flight-READY.md's addition for the lead's ask stamped 01:02; DECIDED-BY-LEAD 01:05): the tag's
 * caret circle on the laptop's flight column, the approved icon-only circle as the phone readout's (D30 item 2). It
 * opens the column's other lines in place under the first sentence, so it says expanded, not a dialog. The column opens
 * downward, so the caret points down while closed and up while open (the phone's points up, toward its sheet).
 * card-notes-one (UIUX-card-notes-READY.md items 2 and 7): the same circle, as built, opens the star card's notes and
 * the reveal column's warnings in place under their action row, where it stands as the row's last item; only its
 * place differs (`className`) and the name a test finds it by.
 */
export const ColumnCaret: React.FC<{ open: boolean; onToggle: () => void; className?: string; testId?: string }> = ({
  open,
  onToggle,
  className = 'reveal-status__caret',
  testId = 'column-caret',
}) => (
  <button
    type="button"
    className={`look-icon${open ? ' is-on' : ''} ${className}`}
    data-testid={testId}
    aria-label={open ? 'Fewer details' : 'More details'}
    aria-expanded={open}
    onClick={onToggle}
  >
    <svg className="look-i" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" style={open ? undefined : { transform: 'rotate(180deg)' }}>
      <path d={COLUMN_CARET_UP} />
    </svg>
  </button>
);
