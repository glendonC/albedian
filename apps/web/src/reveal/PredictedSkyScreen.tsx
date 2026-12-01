import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { answerFindings, type CelestialFinding, type ObservationSession } from '@albedian/contracts';
import { getMarkerVisualSpec, resolveMotionTokens } from '@albedian/design-system';
import { EvidenceTag, IconButton, Logo } from '../look/index.js';
import { useViewportSize } from '../components/sourcePhotoRect.js';
import { blockLeaveMs, reducedMotion, useLeaving } from '../hooks/useLeaving.js';
import type { CameraSkyPose } from '../spatial/cosmosRenderer.js';
import { deepSkyRowOf, isDeepSky, useDeepSkyTable } from './deepSky.js';
import { phoneFacts, predictedSkyWords } from './predictedSky.js';
import { StarCard } from './StarCard.js';
import { AnswerPanel, type ShownAnswer } from './AnswerPanel.js';
import { fadeOf } from './keepClear.js';
import { predictedSkyMarks, skyLeaderPath, type Box } from './predictedSkyMarks.js';
import { PREDICTED_SKY_MARKS_NAME, useMarkGroup } from './markKeys.js';

/** The star card's seven staggered lines (top, name, sub, numbers, source, actions, notes; motion.css). */
const STAR_CARD_LINES = 7;

/** The places on screen D33's marks keep clear of (ruled 13:10): the status column, the Sound circle, the foot's buttons. */
function clearOf(status: HTMLElement | null): Box[] {
  // On the phone: the readout, its foot at y 756 (F2), and the close circle
  // The Credits link joins them (keepclear-answer-views-one, 21:07)
  return [status, document.querySelector('.reveal-nav .sound-control'), document.querySelector('.ask-bar'), document.querySelector('.predsky-top'), document.querySelector('.reveal-credits')]
    .filter((el): el is Element => el !== null)
    .flatMap((el) => {
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) return [];
      // The status column and the Sound circle carry the ruled fade on the laptop: a name clears its reach (20:12)
      const fade = fadeOf(el);
      return [{ x0: r.left, x1: r.right, y0: r.top, y1: r.bottom, ...(fade ? { fade } : {}) }];
    });
}
import { isSideways } from './phoneSlot.js';
import { restStatusRisesPastTop, shortCardSheetTopPx } from './shortCard.js';
import '../styles/look-tokens.css';
import '../styles/look.css';
import '../styles/reveal.css';
import '../styles/motion.css';

/**
 * D33 on the laptop (UIUX-predsky-READY.md items 1, 5 and 6): the approved There screen's frame over the app's sky (the
 * logo top left; the Sound circle, Back to Moment and Ask out loud are the viewport's), and the status column: the
 * Predicted tag, the heading, the disclosure with "Not lined up with your photo.", a hairline, then the time, the
 * place and the catalogues. None of the old panel's lines appear. Item 4: D20's amber rings and names on the predicted
 * stars brighter than magnitude 3.2, placed where the renderer's camera draws them, followed frame by frame. The
 * horizon and the cardinal letters are the renderer's (SPATIAL's file; asked in WEB-UX-predsky-2-FILES.md).
 */
export const PredictedSkyScreen: React.FC<{
  session: ObservationSession;
  onHome: () => void;
  skyPose?: () => CameraSkyPose | null;
  phone?: boolean;
  /** A name pressed: picks its star, whose D14 card then opens (ruled 13:25). */
  onSelect?: (findingId: string) => void;
  onGoThere?: (findingId: string) => void;
  onCloseCard?: () => void;
  /** predsky-starless-one: whether the dome shows the starless glow (its line says so only then). */
  starless?: boolean;
  /**
   * The answer to the last question, or a command's refusal (refusal-on-predsky-one, UIUX-predsky-READY.md's addition for
   * the lead's ask stamped 22:56): in the card's place on this sky's card surface, or in the card sheet's place at phone
   * width; an open card gives its place to it, and the star it names keeps its lit mark and its leader line.
   */
  answer?: ShownAnswer | null;
  onCloseAnswer?: () => void;
}> = ({ session, onHome, skyPose, phone = false, onSelect, onGoThere, onCloseCard, starless = false, answer = null, onCloseAnswer }) => {
  const words = predictedSkyWords(session, starless);
  // The renderer's camera, followed frame by frame; a new pose only when it changed
  const [pose, setPose] = useState<CameraSkyPose | null>(null);
  useEffect(() => {
    if (!skyPose) return undefined;
    let frame = 0;
    let last = '';
    const follow = () => {
      const now = skyPose();
      const key = now ? JSON.stringify(now) : '';
      if (key !== last) {
        last = key;
        setPose(now);
      }
      frame = window.requestAnimationFrame(follow);
    };
    follow();
    return () => window.cancelAnimationFrame(frame);
  }, [skyPose]);
  const size = useViewportSize();
  const status = useRef<HTMLDivElement>(null);
  const picked = session.observationSolution?.findings.find((f) => f.id === session.selectedFindingId && f.evidenceClass === 'predicted') ?? null;
  const leaveMotion = resolveMotionTokens(reducedMotion());
  const cardLeaveMs = phone ? Math.max(blockLeaveMs(STAR_CARD_LINES, leaveMotion), leaveMotion.sheetMs) : blockLeaveMs(STAR_CARD_LINES, leaveMotion);
  const [heldStar, setHeldStar] = useState<CelestialFinding | null>(picked);
  useEffect(() => {
    if (picked) setHeldStar(picked);
  }, [picked]);
  const cardStar = picked ?? heldStar;
  // An open card gives its place to the answer, as on the reveal
  const card = useLeaving(picked !== null && answer === null, cardLeaveMs);
  // The star the answer names is lit as a picked star is, with its leader line to the answer; a refusal lights none
  const litId = answer?.answer ? (answerFindings(answer.answer)[0] ?? null) : null;
  const shownId = answer ? litId : (picked?.id ?? null);
  // On the phone the status steps above the answer as above the card sheet, whose place it takes
  const phoneAboveCard = phone && (card.mounted || answer !== null);
  // predsky-sideways-status-one (UIUX-predsky-READY.md, DECIDED-BY-LEAD 00:44 on 27 Nov): held on its side with no card,
  // the status shows the card state's own content (the two tags and the Milky Way line) in the card state's own column,
  // 16 px above Back to Moment on D19's fade; the title, the disclosure sentences and the facts stand upright as today
  // Version two (AUDIT-C's D6): held on its side means wider than tall as well (sideways-landscape-guard-one)
  const sideways = phone && isSideways(size.widthPx, size.heightPx);
  // short-upright-two U1 (UIUX-predsky-READY.md, DECIDED-BY-LEAD at the line stamped 12:39 on 27 Nov; AUDIT-C's O22): upright
  // with no card, where the whole status would rise above the top bar's foot plus 8 px it takes the sideways form, the two
  // tags and the Milky Way line by its foot 16 px above Back to Moment on D19's fade, and returns whole when the window has
  // room. Decided from the whole status as laid out, once per window and words: undecided, the status stands whole
  const facts = phone ? phoneFacts(words) : words.facts;
  const restUpright = phone && !sideways && !phoneAboveCard;
  const restKey = `${size.widthPx}x${size.heightPx}|${words.heading}|${words.phase ?? ''}|${words.note}|${words.milkyWay}|${facts.join('|')}`;
  const [restForm, setRestForm] = useState<{ key: string; tagsOnly: boolean } | null>(null);
  const restTagsOnly = restUpright && restForm !== null && restForm.key === restKey && restForm.tagsOnly;
  const cardContent = phoneAboveCard || sideways || restTagsOnly;
  // short-card-status-one (UIUX-predsky-READY.md's line for short upright windows, DECIDED-BY-LEAD 03:59 on 27 Nov): with
  // a card open the status never rises above the top bar's foot plus 8 px; where 16 px above the sheet would put it
  // higher, the sheet gives the room, its top 16 px under the status's foot (shortCard.ts), read from the status's height
  const [statusH, setStatusH] = useState(0);
  useLayoutEffect(() => {
    const h = status.current?.offsetHeight ?? 0;
    setStatusH((prev) => (prev === h ? prev : h));
  });
  const sheetTop = phone && card.mounted && answer === null && !sideways && statusH > 0 ? shortCardSheetTopPx(size.heightPx, statusH) : null;
  useLayoutEffect(() => {
    if (!restUpright || (restForm !== null && restForm.key === restKey)) return;
    setRestForm({ key: restKey, tagsOnly: restStatusRisesPastTop(size.heightPx, status.current?.offsetHeight ?? 0) });
  });
  // short-upright-two U2 (UIUX-predsky-READY.md, AUDIT-C's O23): upright, whenever the card's body is taller than the sheet
  // shows, Go there is pinned at the sheet's foot as held sideways and in the short case, the body scrolling inside above
  // it; when the body fits, nothing changes. Read from the body as laid out (pinned, the row is 6 px taller, so a body
  // that overflows by less stays pinned rather than flickering)
  const [bodyPinned, setBodyPinned] = useState(false);
  useLayoutEffect(() => {
    const body = phone && !sideways && card.mounted && answer === null ? document.querySelector<HTMLElement>('.predsky .reveal-card.is-phone .reveal-card__scroll') : null;
    const overflows = body !== null && body.scrollHeight > body.clientHeight + 0.5;
    setBodyPinned((prev) => (prev === overflows ? prev : overflows));
  });
  const deepSky = useDeepSkyTable(session.observationSolution?.findings.some(isDeepSky) === true);
  // The open card's box (ruled 17:05): rings and names under it are left out, the picked star's own mark stays.
  // Read untransformed offset geometry first so phone sheet-in translateY at frame 0 still clears the settled 469..814 px card area.
  const [cardBox, setCardBox] = useState<Box | null>(null);
  useLayoutEffect(() => {
    const cardEl = card.mounted ? document.querySelector<HTMLElement>('.predsky .reveal-card') : null;
    const r = cardEl?.getBoundingClientRect();
    const box =
      cardEl && cardEl.offsetWidth > 0 && cardEl.offsetHeight > 0
        ? { x0: cardEl.offsetLeft, x1: cardEl.offsetLeft + cardEl.offsetWidth, y0: cardEl.offsetTop, y1: cardEl.offsetTop + cardEl.offsetHeight }
        : r && r.width > 0 && r.height > 0
          ? { x0: r.left, x1: r.right, y0: r.top, y1: r.bottom }
          : null;
    setCardBox(box);
  }, [card.mounted, cardStar?.id, phone, size.widthPx, size.heightPx, sheetTop]);
  // The answer's box: rings and names under it are left out while it stands, as under the card (ruled 17:05)
  const [answerBox, setAnswerBox] = useState<Box | null>(null);
  useLayoutEffect(() => {
    const el = answer ? document.querySelector<HTMLElement>('.predsky .reveal-answer') : null;
    const r = el?.getBoundingClientRect();
    setAnswerBox(
      el && el.offsetWidth > 0 && el.offsetHeight > 0
        ? { x0: el.offsetLeft, x1: el.offsetLeft + el.offsetWidth, y0: el.offsetTop, y1: el.offsetTop + el.offsetHeight }
        : r && r.width > 0 && r.height > 0
          ? { x0: r.left, x1: r.right, y0: r.top, y1: r.bottom }
          : null
    );
  }, [answer, phone, size.widthPx, size.heightPx]);
  // Names at 11 px on the phone, 13 on the laptop
  const fontPx = phone ? 11 : 13;
  // The status column's box as laid out: read again after layout, so the names keep clear of the column and its fade from
  // the first frame and whenever the column moves (predsky-sideways-status-one; the record's item 4)
  const [, setStatusLaidOut] = useState('');
  useLayoutEffect(() => {
    const r = status.current?.getBoundingClientRect();
    const key = r ? `${r.left},${r.top},${r.right},${r.bottom}` : '';
    setStatusLaidOut((prev) => (prev === key ? prev : key));
  });
  const clear = [...clearOf(status.current), ...(card.mounted && cardBox ? [cardBox] : []), ...(answer && answerBox ? [answerBox] : [])];
  const marks = predictedSkyMarks(session.observationSolution, pose, size.widthPx, size.heightPx, fontPx, clear, shownId);
  const pickedMark = shownId !== null && !phone ? (marks.find((m) => m.id === shownId) ?? null) : null;
  const leaderNow = pickedMark ? skyLeaderPath(pickedMark, size.widthPx, fontPx) : null;
  const [heldLeader, setHeldLeader] = useState<string | null>(leaderNow);
  useEffect(() => {
    if (shownId !== null) setHeldLeader(leaderNow);
  }, [shownId, leaderNow]);
  const leaderD = leaderNow ?? heldLeader;
  const leader = useLeaving(leaderNow !== null, cardLeaveMs);
  const namesGroup = useMarkGroup(
    marks.flatMap((mark) => (mark.name === null ? [] : [mark.id])),
    shownId,
    PREDICTED_SKY_MARKS_NAME
  );
  return (
    <div
      className={sheetTop !== null ? 'predsky is-phone is-card-short' : bodyPinned ? 'predsky is-phone is-card-pinned' : phone ? 'predsky is-phone' : 'predsky'}
      style={sheetTop !== null ? ({ '--predsky-sheet-top': `${sheetTop}px` } as React.CSSProperties) : undefined}
      data-testid="predicted-sky"
      data-evidence-class="predicted"
    >
      {!phone && leader.mounted && leaderD !== null && (
        <svg className={leader.leaving ? 'reveal-leader is-predicted is-leaving' : 'reveal-leader is-predicted'} data-testid="predicted-sky-leader" aria-hidden="true" focusable="false">
          <path pathLength={1} d={leaderD} />
        </svg>
      )}
      <svg className="align-layer__rings" data-testid="predicted-sky-rings" aria-hidden="true" focusable="false">
        {marks.map((mark) => (
          <circle key={mark.id} cx={mark.xPx} cy={mark.yPx} r={mark.r} />
        ))}
      </svg>
      {/* marks-one-tab-stop-one (UIUX-marks-keys-READY.md part one): the names are one Tab stop, the arrows moving between
          them brightest first, as predictedSkyMarks gives them; the group holds no box of its own, so each name stands
          where it stood */}
      <div className="predsky-names" {...namesGroup.groupProps}>
        {marks.map((mark) =>
          mark.name === null ? null : (
            <button
              type="button"
              key={`name:${mark.id}`}
              className={mark.nameOnLeft ? 'align-layer__name predsky-name is-left' : 'align-layer__name predsky-name'}
              // Heard as the reveal's marks are: the name, its evidence class and whether it is picked
              aria-label={getMarkerVisualSpec({ evidenceClass: 'predicted', title: mark.name, isSelected: mark.id === shownId, isFocused: false, isHovered: false }).ariaDescription}
              aria-pressed={mark.id === shownId}
              data-mark-id={mark.id}
              tabIndex={namesGroup.tabStop === mark.id ? 0 : -1}
              onClick={() => onSelect?.(mark.id)}
              style={mark.nameOnLeft ? { right: `${size.widthPx - (mark.xPx - mark.r - 4)}px`, top: `${mark.yPx}px` } : { left: `${mark.xPx + mark.r + 4}px`, top: `${mark.yPx}px` }}
            >
              {mark.name}
            </button>
          )
        )}
      </div>
      {phone ? (
        // The approved phone There frame: the close circle top left
        <div className="predsky-top">
          <IconButton label="Close" icon="x" size="phone" onClick={onHome} />
        </div>
      ) : (
        <button type="button" className="reveal-word" data-testid="predicted-sky-home" onClick={onHome}>
          <Logo sizePx={21} />
        </button>
      )}
      <div
        ref={status}
        className={phoneAboveCard ? 'reveal-status predsky-status is-above-card' : sideways ? 'reveal-status predsky-status is-sideways' : 'reveal-status predsky-status'}
        data-testid="reveal-status"
        data-moment="predicted-sky"
        role="status"
      >
        {/* The 14:55 ruling: the stars' Predicted tag, then the Milky Way's Simulated tag, both at full from the first frame;
            when the phone StarCard rises or leaves below, both tags and ESO's line step 16 px above the sheet */}
        <div className="predsky-status__tags">
          <EvidenceTag evidenceClass="predicted" />
          <EvidenceTag evidenceClass="simulated" />
        </div>
        {!cardContent && <p className="predsky-status__lead">{words.heading}</p>}
        {/* predicted-sky-faces-body-one (items 8 and 11): a day or civil twilight photo's own sentence, under the heading */}
        {!cardContent && words.phase !== null && <p className="predsky-status__phase">{words.phase}</p>}
        {!cardContent && <p className="predsky-status__note">{words.note}</p>}
        <p className="predsky-status__sky">{words.milkyWay}</p>
        {!cardContent && (
          <div className="predsky-status__facts">
            {facts.map((fact) => (
              <p key={fact}>{fact}</p>
            ))}
          </div>
        )}
      </div>
      {card.mounted && cardStar && (
        <StarCard
          key={cardStar.id}
          finding={cardStar}
          deepSky={isDeepSky(cardStar) ? deepSkyRowOf(cardStar, deepSky) : null}
          originalPixels={false}
          onToggleOriginalPixels={() => {}}
          onGoThere={() => onGoThere?.(cardStar.id)}
          onPredictedSky
          onClose={() => onCloseCard?.()}
          leaving={card.leaving}
          phone={phone}
          inSky
        />
      )}
      {answer && <AnswerPanel key={`${answer.heard}|${answer.sentence}`} shown={answer} solution={session.observationSolution} onClose={() => onCloseAnswer?.()} phone={phone} sky />}
    </div>
  );
};
