import React, { useEffect, useRef, useState } from 'react';
import { EvidenceTag, MainAction, SecondAction } from '../look/index.js';
import type { RevealStatus } from './revealStatus.js';
import { StatusDaySun, StatusWarnItem, isDaylightSunWarning } from './StatusWarning.js';
import { ColumnCaret } from './ColumnCaret.js';

/**
 * The no-match reveal at phone width (no-match, approved 2026-11-18, iPhone; #ump-photo): the app's sentence under the
 * photo, Show predicted sky centred where Ask out loud sits when a predicted sky can open, and under it the warnings in
 * one list, reached by scrolling the whole screen; the photo moves up with it (the lead's answer 23:50, INTERIM).
 */
export const PhoneNoMatch: React.FC<{
  status: RevealStatus;
  onShowPredictedSky: () => void;
  onAlign?: () => void;
  onRestore?: () => void;
  clip?: boolean;
  inert?: boolean;
  assetKey?: string;
  /**
   * Held on its side (nomatch-sideways-one; UIUX-phone-sideways-READY.md item 8): the photo stands whole at the leading
   * margin and this screen is one column beside it, from the photo's trailing edge plus 24 px (this left edge), scrolling
   * inside itself; the photo stays put.
   */
  columnLeftPx?: number;
}> = ({
  status,
  onShowPredictedSky,
  onAlign,
  onRestore,
  clip = false,
  inert = false,
  assetKey,
  columnLeftPx,
}) => {
  const column = columnLeftPx !== undefined;
  const { screen, onScroll } = usePhoneScroll(assetKey, column);
  // card-notes-two (UIUX-card-notes-READY.md items 7, 4 and 11): a daytime or civil twilight Sun sentence stays in view
  // under the sentence; every other warning folds behind the flight column's caret circle after the screen's last
  // action; closed on every new photo, never on a timer
  const daySun = status.warnings.find(isDaylightSunWarning);
  const folded = status.warnings.filter((warning) => warning !== daySun);
  const [openFor, setOpenFor] = useState<string | null>(null);
  const open = openFor === (assetKey ?? '');
  const caret =
    folded.length > 0 ? (
      <ColumnCaret open={open} onToggle={() => setOpenFor(open ? null : (assetKey ?? ''))} className="reveal-notes-caret" testId="status-notes-caret" />
    ) : null;
  const last = onRestore ? 'restore' : onAlign ? 'align' : status.predictedSky ? 'predicted' : 'none';
  return (
    <div
      ref={screen}
      className={column ? 'reveal-phone-scroll is-column' : 'reveal-phone-scroll'}
      data-testid="reveal-phone-scroll"
      onScroll={onScroll}
      inert={inert}
      style={column ? { left: `${columnLeftPx}px` } : undefined}
    >
      <div
        className={clip ? 'reveal-status is-unmatched is-phone is-clip' : 'reveal-status is-unmatched is-phone'}
        data-testid="reveal-status"
        role="status"
      >
        <div className="reveal-phone-lead">
          {status.lines.map((line) => (
            <p key={line} className="reveal-status__lead">
              {line}
            </p>
          ))}
          {daySun !== undefined && <StatusDaySun warning={daySun} columnTagged={false} />}
        </div>
        {status.predictedSky && (
          <div className="reveal-phone-go">
            <MainAction label="Show predicted sky" size="phone" onClick={() => onShowPredictedSky()} />
            {last === 'predicted' && caret}
          </div>
        )}
        {/* Line it up yourself under Show predicted sky, reached by scrolling (D24, UIUX-align-READY.md point 1) */}
        {onAlign && (
          <div className="reveal-phone-go reveal-phone-go--more">
            <SecondAction label="Line it up yourself" size="phone" onClick={() => onAlign()} />
            {last === 'align' && caret}
          </div>
        )}
        {/* Restore after the screen's own actions, in the laptop's order (d38-2b; UIUX-nomatch-restore-READY.md, UIUX-align-READY.md point 1) */}
        {onRestore && (
          <div className="reveal-phone-go reveal-phone-go--restore">
            <SecondAction label="Restore" size="phone" onClick={() => onRestore()} />
            {last === 'restore' && caret}
          </div>
        )}
        {/* card-notes-two (UIUX-card-notes-READY.md item 7): with no action, the circle alone in the row's place */}
        {last === 'none' && caret !== null && <div className="reveal-phone-go">{caret}</div>}
        {caret !== null && open && (
          <ul className="reveal-status__warns">
            {folded.map((warning) => (
              <StatusWarnItem key={warning} warning={warning} columnTagged={false} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

/** The whole screen scrolls, and the photo (and the rings drawn on it) move up with it; a column beside the photo scrolls alone. */
function usePhoneScroll(assetKey?: string, column = false) {
  const screen = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (screen.current) screen.current.scrollTop = 0;
    if (column) return undefined;
    const root = document.documentElement;
    root.dataset.phoneScroll = '';
    root.style.removeProperty('--phone-scroll');
    return () => {
      delete root.dataset.phoneScroll;
      root.style.removeProperty('--phone-scroll');
    };
  }, [assetKey, column]);
  const onScroll = () => {
    if (column) return;
    document.documentElement.style.setProperty('--phone-scroll', `${screen.current?.scrollTop ?? 0}px`);
  };
  return { screen, onScroll };
}

/**
 * D24's refused state at phone width (UIUX-align-READY.md, drawn 18:01 as alp-refused): on the approved phone no-match
 * frame, the Predicted tag at 606 (the 17:56 tag places, with no entrance), "No stars matched near your alignment." at
 * 646, "Your alignment is kept, drawn as predicted." at 704, "Line it up again" centred at 772 where Solve from here
 * was, then Show predicted sky and Restore under it, reached by scrolling. The kept rings are drawn over the photo.
 */
export const PhoneAlignRefused: React.FC<{
  onAgain: () => void;
  onShowPredictedSky?: () => void;
  onRestore?: () => void;
  clip?: boolean;
  hideTag?: boolean;
  inert?: boolean;
  assetKey?: string;
}> = ({ onAgain, onShowPredictedSky, onRestore, clip = false, hideTag = false, inert = false, assetKey }) => {
  const { screen, onScroll } = usePhoneScroll(assetKey);
  const words = (
    <>
      {!hideTag && <EvidenceTag evidenceClass="predicted" />}
      <p className="reveal-status__lead">No stars matched near your alignment.</p>
      <p className="align-refused__kept">Your alignment is kept, drawn as predicted.</p>
    </>
  );
  return (
    <div
      ref={screen}
      className="reveal-phone-scroll"
      data-testid="reveal-phone-scroll"
      onScroll={onScroll}
      inert={inert}
      style={hideTag ? { overflow: 'hidden', pointerEvents: 'none' } : undefined}
    >
      <div
        className={
          clip
            ? 'reveal-status is-unmatched is-phone is-refused is-clip has-predicted'
            : 'reveal-status is-unmatched is-phone is-refused has-predicted'
        }
        data-testid="reveal-status"
        role="status"
      >
        {clip ? <div className="align-refused__block">{words}</div> : words}
        <div className="reveal-phone-go">
          <MainAction label="Line it up again" size="phone" onClick={() => onAgain()} />
        </div>
        {(onShowPredictedSky || onRestore) && (
          <div className="reveal-phone-more">
            {onShowPredictedSky && <SecondAction label="Show predicted sky" size="phone" onClick={() => onShowPredictedSky()} />}
            {onRestore && <SecondAction label="Restore" size="phone" onClick={() => onRestore()} />}
          </div>
        )}
      </div>
    </div>
  );
};
