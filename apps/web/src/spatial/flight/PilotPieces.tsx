import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { resolveMotionTokens } from '@albedian/design-system';
import { reducedMotion } from '../../hooks/useLeaving.js';
import { EvidenceTag, LookIcon } from '../../look/index.js';
import { CRAFTS, type Craft } from './crafts.js';
import { CRAFT_CHOICES, CRAFT_GROUPS, CRAFT_PICKER_FOOT, YOUR_VIEW_CHOICE, pilotReadout, type CraftChoice } from './pilotReadout.js';

/**
 * D26 (decided 19 Nov, UIUX-pilot-READY.md) on the There screen: the craft picker (item 3) and the real trip under the
 * readout's two distances (items 4 and 5). Sizes, places and words are the record's; the pill and its circle are the
 * app's outlined second action. Movement: none of its own until MOTION's record names one.
 */

/** Phosphor's caret-up (MIT, credited with the app's icons), for the pill's circle. */
const CARET_UP = 'M213.66,165.66a8,8,0,0,1-11.32,0L128,91.31,53.66,165.66a8,8,0,0,1-11.32-11.32l80-80a8,8,0,0,1,11.32,0l80,80A8,8,0,0,1,213.66,165.66Z';

/** Phosphor's eye (MIT), the picker's "Your view" row (D30 item 5 and D35 item 4, from the design page's own icon). */
const EYE =
  'M247.31,124.76c-.35-.79-8.82-19.58-27.65-38.41C194.57,61.26,162.88,48,128,48S61.43,61.26,36.34,86.35C17.51,105.18,9,124,8.69,124.76a8,8,0,0,0,0,6.5c.35.79,8.82,19.57,27.65,38.4C61.43,194.74,93.12,208,128,208s66.57-13.26,91.66-38.34c18.83-18.83,27.3-37.61,27.65-38.4A8,8,0,0,0,247.31,124.76ZM128,192c-30.78,0-57.67-11.19-79.93-33.25A133.47,133.47,0,0,1,25,128,133.33,133.33,0,0,1,48.07,97.25C70.33,75.19,97.22,64,128,64s57.67,11.19,79.93,33.25A133.46,133.46,0,0,1,231.05,128C223.84,141.46,192.43,192,128,192Zm0-112a48,48,0,1,0,48,48A48.05,48.05,0,0,0,128,80Zm0,80a32,32,0,1,1,32-32A32,32,0,0,1,128,160Z';

const INK = 'var(--look-ink, #f4f3ef)';
const INK_66 = 'rgba(244, 243, 239, 0.66)';
// The design system's faint ink (look-tokens.css --look-ink-3, 0.48 since kind one; words-on-flight-two, DECIDED-BY-LEAD
// at the line stamped 17:00 on 29 Nov): the trip's fine line measured 4.06 over black at the old 0.44
const INK_3 = 'var(--look-ink-3, rgba(244, 243, 239, 0.48))';
const HAIR = 'rgba(244, 243, 239, 0.14)';

/**
 * The approved phone card sheet (D18; D30 items 4 and 5): left 12, right 12, bottom 28, radius 28, #111112, hairline.
 * It covers Back to Moment and the 44 px ask bar (top 772..816 on 844 px) cleanly, drawn over z-index 30 outside the
 * reveal's own layer.
 */
const PHONE_SHEET: React.CSSProperties = {
  position: 'fixed',
  left: 12,
  right: 12,
  bottom: 28,
  zIndex: 36,
  boxSizing: 'border-box',
  padding: '14px 14px 12px',
  borderRadius: 28,
  background: '#111112',
  border: `1px solid ${HAIR}`,
  color: INK,
  pointerEvents: 'auto',
};

/**
 * D30 item 3: the phone's pill names Webb "Webb"; the list keeps the full name. flight-pills-width-one
 * (UIUX-phone3d-READY.md P1, DECIDED-BY-LEAD at the lead's line stamped 06:24 on 29 Nov): each craft whose own source
 * page gives a short name takes it on the phone's pill, read there live on 29 Nov; the list, the readout and every other
 * place keep the full name, and a craft whose page gives none keeps its full name (P2: the row stacks instead).
 */
export const PHONE_PILL_NAME: Partial<Record<string, string>> = {
  jwst: 'Webb',
  'astronaut-emu': 'EMU',
  hubble: 'Hubble',
  'apollo-lm': 'LM',
  aces: 'ACES',
  shuttle: 'Shuttle',
  iss: 'ISS',
  spitzer: 'Spitzer',
  mro: 'MRO',
  'deep-space-1': 'DS1',
  'mars-global-surveyor': 'MGS',
  'near-shoemaker': 'NEAR',
  'mark-iii': 'Mark III',
};

const Caret: React.FC<{ down?: boolean; sizePx?: number }> = ({ down = false, sizePx }) => (
  <svg
    className="look-i"
    viewBox="0 0 256 256"
    fill="currentColor"
    aria-hidden="true"
    focusable="false"
    style={{ ...(down ? { transform: 'rotate(180deg)' } : {}), ...(sizePx ? { width: sizePx, height: sizePx } : {}) }}
  >
    <path d={CARET_UP} />
  </svg>
);

/** A phone sheet, drawn into the page's body so it stacks over the ask bar. */
const OverAskBar: React.FC<{ children: React.ReactNode }> = ({ children }) => (typeof document === 'undefined' ? <>{children}</> : createPortal(children, document.body));

/** D35 items 1 and 3: the kinds' headings, Geist 12 px at ink 44 percent, 14 px above and 6 below, not pressable. */
const heading: React.CSSProperties = { margin: '14px 10px 6px', font: '400 12px/1.3 var(--look-font-sans)', color: INK_3 };

/** D35 item 3: the list's last 28 px fading, to show it scrolls. */
const LIST_FADE = 'linear-gradient(to bottom, #000 0, #000 calc(100% - 28px), transparent 100%)';

const LAPTOP_LIST_MAX_PX = 470;
const LAPTOP_LIST_MIN_PX = 96;
const LAPTOP_STATUS_CLEAR_PX = 16;
const LAPTOP_VIEWPORT_RESERVE_PX = 480;

/**
 * D35 item 3 and the tag rule: on the laptop the picker's list is at most 470 px tall and shrinks so the panel's top
 * clears [data-testid="reveal-status"] by at least 16 px (or reserves 480 px for the status and foot when unmeasured).
 */
export function laptopPickerListMaxHeight(
  viewportHeightPx: number,
  measured?: { panelBottomPx: number; panelChromePx: number; statusBottomPx: number } | null,
): number {
  const raw = measured
    ? measured.panelBottomPx - (measured.statusBottomPx + LAPTOP_STATUS_CLEAR_PX) - measured.panelChromePx
    : viewportHeightPx - LAPTOP_VIEWPORT_RESERVE_PX;
  return Math.min(LAPTOP_LIST_MAX_PX, Math.max(LAPTOP_LIST_MIN_PX, Math.floor(raw)));
}

/** Laptop flight-pills bottom offset (32 px beside .ask-bar, or stepped 16 px above it), so CraftPicker re-measures. */
export const FlightPillsBottomContext = createContext<number>(32);

const TABBABLE =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  const tag = el?.tagName?.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el?.isContentEditable === true;
}

function trapSheetTab(event: KeyboardEvent, sheet: HTMLElement | null): void {
  if (!sheet) return;
  const focusables = Array.from(sheet.querySelectorAll<HTMLElement>(TABBABLE));
  if (focusables.length === 0) {
    event.preventDefault();
    sheet.focus();
    return;
  }
  const first = focusables[0]!;
  const last = focusables[focusables.length - 1]!;
  const active = document.activeElement as HTMLElement | null;
  if (event.shiftKey) {
    if (!active || active === sheet || active === first || !sheet.contains(active)) {
      event.preventDefault();
      last.focus();
    }
  } else if (!active || active === sheet || active === last || !sheet.contains(active)) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * craft-switch-motion-1: mounted while open, and while leaving until its own exit animation ends (a timer the fallback,
 * for a page whose animations never run).
 */
function useLeavingUntilEnd(open: boolean, fallbackMs: () => number): { mounted: boolean; leaving: boolean; done: () => void } {
  const [mounted, setMounted] = useState(open);
  const fallback = useRef(fallbackMs);
  fallback.current = fallbackMs;
  useEffect(() => {
    if (open) {
      setMounted(true);
      return undefined;
    }
    const timer = setTimeout(() => setMounted(false), fallback.current());
    return () => clearTimeout(timer);
  }, [open]);
  return { mounted: open || mounted, leaving: !open && mounted, done: () => setMounted(false) };
}

/** The list's lines in view, top first: section two's card rule times what the eye sees, so a long list goes as a card. */
function linesInView(list: HTMLElement | null): HTMLElement[] {
  if (!list) return [];
  const box = list.getBoundingClientRect();
  return [...list.querySelectorAll<HTMLElement>('.craft-picker__line')].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > box.top && r.top < box.bottom;
  });
}

export const CraftPicker: React.FC<{ craft: Craft | null; onPick: (craft: Craft | null) => void; phone?: boolean }> = ({ craft, onPick, phone = false }) => {
  const [open, setOpen] = useState(false);
  // MOTION-READY-web.md section eight: the picker opens and leaves as a card (the laptop) or a sheet (the phone)
  const inViewCount = useRef(0);
  const shown = useLeavingUntilEnd(open, () => {
    const m = resolveMotionTokens(reducedMotion());
    return (phone ? m.sheetMs : m.staggerMs * Math.max(0, inViewCount.current - 1) + m.wordsOutMs + m.frameOutMs) + 100;
  });
  const current = CRAFT_CHOICES.find((c) => c.id === (craft?.id ?? null)) ?? YOUR_VIEW_CHOICE;
  const list = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const phoneSheet = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pillsBottomPx = useContext(FlightPillsBottomContext);
  const [listMaxPx, setListMaxPx] = useState(() => laptopPickerListMaxHeight(typeof window === 'undefined' ? 900 : window.innerHeight || 900));
  useLayoutEffect(() => {
    if (!open || phone) return undefined;
    const measure = () => {
      const panelRect = panel.current?.getBoundingClientRect();
      const listRect = list.current?.getBoundingClientRect();
      const statusRect = document.querySelector('[data-testid="reveal-status"]')?.getBoundingClientRect();
      const viewH = typeof window === 'undefined' ? 900 : window.innerHeight || 900;
      const measured =
        panelRect && listRect && statusRect && panelRect.height > 0 && listRect.height >= 0 && statusRect.height > 0
          ? {
              panelBottomPx: panelRect.bottom,
              panelChromePx: Math.max(0, panelRect.height - listRect.height),
              statusBottomPx: statusRect.bottom,
            }
          : null;
      const next = laptopPickerListMaxHeight(viewH, measured);
      setListMaxPx((prev) => (prev === next ? prev : next));
    };
    measure();
    const statusEl = document.querySelector('[data-testid="reveal-status"]');
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro && statusEl) ro.observe(statusEl);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [open, phone, craft, pillsBottomPx]);
  // The rows in view word in top first after the panel frames in; leaving, they word out last first, then the panel
  useLayoutEffect(() => {
    if (phone || !shown.mounted) return;
    const list_ = list.current;
    if (!list_) return;
    if (open) {
      list_.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
      linesInView(list_).forEach((el, i) => el.style.setProperty('--i', String(i)));
    } else {
      const seen = linesInView(list_);
      inViewCount.current = seen.length;
      seen.forEach((el, i) => el.style.setProperty('--o', String(seen.length - 1 - i)));
      panel.current?.style.setProperty('--n', String(Math.max(0, seen.length - 1)));
    }
  }, [open, phone, shown.mounted]);
  // D35 item 3: the current row is scrolled into view when the panel opens; on the phone sheet focus moves inside the modal
  useEffect(() => {
    if (!open) return;
    const selected = list.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    selected?.scrollIntoView?.({ block: 'nearest' });
    if (phone) (selected ?? phoneSheet.current)?.focus();
  }, [open, phone]);
  // Capture-phase keyboard handling when open: Tab/Shift+Tab stays contained inside the phone modal sheet, Escape closes
  // the picker before Back to Moment hears it (yielding first to KeyboardHelp if its dialog is open), and ArrowUp/ArrowDown
  // move focus across [role="option"] rows without nudging the 3D camera behind it
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        document.querySelector('.keys-help [role="dialog"]')
      ) {
        return;
      }
      if (phone && event.key === 'Tab') {
        trapSheetTab(event, phoneSheet.current);
        return;
      }
      if (typing(event.target)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const options = [...(list.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])];
        if (options.length === 0) return;
        const activeIdx = options.indexOf(document.activeElement as HTMLButtonElement);
        const selectedIdx = options.findIndex((el) => el.getAttribute('aria-selected') === 'true');
        const baseIdx = activeIdx >= 0 ? activeIdx : selectedIdx >= 0 ? selectedIdx : 0;
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const nextIdx = activeIdx >= 0 ? Math.max(0, Math.min(options.length - 1, baseIdx + delta)) : baseIdx;
        const next = options[nextIdx];
        next?.focus();
        next?.scrollIntoView?.({ block: 'nearest' });
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, phone]);
  const choose = (choice: CraftChoice) => {
    onPick(choice.id ? (CRAFTS[choice.id] ?? null) : null);
    setOpen(false);
  };
  const rowOf = (choice: CraftChoice) => {
    const chosen = choice.id === (craft?.id ?? null);
    // D35 item 4: every picture on the same black tile, 44 by 44, radius 8, drawn whole; Your view carries Phosphor's eye
    const tile = choice.pictureUrl ? (
      <img src={choice.pictureUrl} alt="" width={44} height={44} style={{ width: 44, height: 44, flex: '0 0 44px', objectFit: 'contain', borderRadius: 8, background: '#000', display: 'block' }} />
    ) : (
      <span style={{ width: 44, height: 44, flex: '0 0 44px', borderRadius: 8, background: '#000', display: 'grid', placeItems: 'center', color: INK_66 }} aria-hidden="true">
        <svg viewBox="0 0 256 256" width={18} height={18} fill="currentColor" focusable="false">
          <path d={EYE} />
        </svg>
      </span>
    );
    return (
      <button
        key={choice.id ?? 'your-view'}
        type="button"
        role="option"
        aria-selected={chosen}
        data-craft={choice.id ?? 'none'}
        className="craft-picker__line"
        onClick={() => choose(choice)}
        style={{
          all: 'unset',
          boxSizing: 'border-box',
          display: 'grid',
          gridTemplateColumns: '44px 1fr auto 18px',
          alignItems: 'center',
          gap: 10,
          width: '100%',
          height: 52,
          padding: '0 10px 0 6px',
          borderRadius: phone ? 14 : 12,
          fontSize: 15,
          color: INK,
          background: chosen ? 'rgba(244, 243, 239, 0.08)' : undefined,
          cursor: 'pointer',
        }}
      >
        {tile}
        <span>{choice.name}</span>
        <span style={{ fontSize: 12, color: INK_3, fontVariantNumeric: 'tabular-nums' }}>{choice.detail}</span>
        <span style={{ width: 15, height: 15, color: INK }} aria-hidden="true">
          {chosen && <LookIcon name="check" />}
        </span>
      </button>
    );
  };
  const rows = (
    <div
      ref={list}
      role={phone ? 'listbox' : undefined}
      aria-label={phone ? 'Craft' : undefined}
      data-testid="craft-picker-list"
      style={{
        display: 'grid',
        gap: 2,
        alignContent: 'start',
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        minHeight: 0,
        // D35 item 3: at most 470 px of list on the laptop, clamped below reveal-status; on the phone from top 150 to its foot
        ...(phone ? { flex: '1 1 auto' } : { maxHeight: listMaxPx }),
        maskImage: LIST_FADE,
        WebkitMaskImage: LIST_FADE,
      }}
    >
      {rowOf(YOUR_VIEW_CHOICE)}
      {CRAFT_GROUPS.map((group) => (
        <div key={group.heading} role="group" aria-label={group.heading} style={{ display: 'grid', gap: 2 }}>
          <p aria-hidden="true" data-testid="craft-picker-heading" className="craft-picker__line" style={heading}>
            {group.heading}
          </p>
          {group.choices.map(rowOf)}
        </div>
      ))}
    </div>
  );
  return (
    <div className="craft-picker" data-testid="craft-picker" data-hud-interactive="true" style={{ position: 'relative', pointerEvents: 'auto' }}>
      {shown.mounted && phone && (
        <OverAskBar>
          <div
            ref={phoneSheet}
            role="dialog"
            aria-modal={true}
            aria-label="Craft"
            tabIndex={-1}
            data-testid="craft-picker-panel"
            className={['craft-picker__sheet', shown.leaving ? 'is-leaving' : null].filter(Boolean).join(' ')}
            inert={shown.leaving}
            onAnimationEnd={(e) => {
              if (shown.leaving && e.target === e.currentTarget) shown.done();
            }}
            data-hud-interactive="true"
            style={{ ...PHONE_SHEET, top: 150, display: 'flex', flexDirection: 'column' }}
          >
            {/* E (UIUX-tagphone-READY.md, decided 13:08): the readout's tag row carried at the sheet's top, as D30 item 5's
                details sheet does: the Simulated tag in the sheet's padding, 10 px above the list, no caret circle */}
            <div data-testid="craft-picker-tagrow" style={{ display: 'flex', alignItems: 'center', marginBottom: 10, flex: '0 0 auto' }}>
              <EvidenceTag evidenceClass="simulated" />
            </div>
            {rows}
            <p style={{ margin: '8px 10px 4px', fontSize: 11, lineHeight: 1.4, color: INK_3 }}>{CRAFT_PICKER_FOOT}</p>
          </div>
        </OverAskBar>
      )}
      {shown.mounted && !phone && (
        <div
          ref={panel}
          role="listbox"
          aria-label="Craft"
          data-testid="craft-picker-panel"
          className={['craft-picker__panel', shown.leaving ? 'is-leaving' : null].filter(Boolean).join(' ')}
          inert={shown.leaving}
          onAnimationEnd={(e) => {
            if (shown.leaving && e.target === e.currentTarget) shown.done();
          }}
          style={{
            position: 'absolute',
            left: 0,
            bottom: 'calc(100% + 10px)',
            width: 392,
            borderRadius: 18,
            background: 'rgba(16, 16, 18, 0.92)',
            border: `1px solid ${HAIR}`,
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            padding: 8,
            color: INK,
          }}
        >
          {rows}
          <p style={{ margin: '8px 10px 4px', fontSize: 11, lineHeight: 1.4, color: INK_3 }}>{CRAFT_PICKER_FOOT}</p>
        </div>
      )}
      <button
        ref={trigger}
        type="button"
        className={`look-second look-second--with-circle ${phone ? 'look-size-phone' : 'look-size-compact'}`}
        aria-expanded={open}
        aria-haspopup={phone ? 'dialog' : 'listbox'}
        onClick={() => setOpen((o) => !o)}
      >
        {(phone && current.id && PHONE_PILL_NAME[current.id]) || current.name}
        <span className="look-second__circle" aria-hidden="true">
          <Caret />
        </span>
      </button>
    </div>
  );
};

/**
 * Items 4 and 5: under the two distances after a hairline, the craft's real trip to the star, or why it has none. Named
 * false, the craft's name is left out: on the laptop it heads the readout (suit-readout-look-one).
 * Held (suit-readout-place-one version three, the lead's 07:14 line): in the page but not seen nor read out, so the laptop
 * readout is measured and placed by the craft for its whole height before these lines join it (reveal.css).
 */
export const PilotTrip: React.FC<{ craft: Craft; starName: string; starDistancePc: number; flightSeconds: number | null; phone?: boolean; named?: boolean; held?: boolean }> = ({ craft, starName, starDistancePc, flightSeconds, phone = false, named = true, held = false }) => {
  const r = pilotReadout(craft, starName, starDistancePc, flightSeconds);
  // On the phone the speed's source sits in the details sheet (D30 item 5)
  const [first, ...fine] = phone ? r.lines.filter((line) => line !== r.source) : r.lines;
  // suit-readout-look-one (UIUX-suit-readout-READY.md items 3 and 5): on the laptop every line of the trip is 18 px on 24 at
  // ink 66 percent, 4 px apart, 14 px above the hairline and 12 px under it; the phone is unchanged
  const line: React.CSSProperties = { margin: 0, fontSize: 18, lineHeight: '24px', color: INK_66 };
  return (
    <div
      className="pilot-trip"
      data-testid="pilot-trip"
      {...(held ? { 'data-held': '', 'aria-hidden': true } : {})}
      style={phone ? { marginTop: 14, paddingTop: 12, borderTop: `1px solid ${HAIR}`, display: 'grid', gap: 3 } : { marginTop: 14, paddingTop: 12, borderTop: `1px solid ${HAIR}`, display: 'grid', gap: 4 }}
    >
      {named && <span style={{ fontSize: 13, color: INK_66 }}>{r.name}</span>}
      {r.trip ? (
        <>
          <b style={{ font: phone ? '300 30px/1.05 var(--look-font-sans)' : '300 44px/1.05 var(--look-font-sans)', letterSpacing: '-0.035em', color: INK, fontVariantNumeric: phone ? 'tabular-nums' : undefined }}>
            {r.trip.value}
            <small style={{ fontSize: phone ? 14 : 18, marginLeft: phone ? 5 : 6, color: INK_66, letterSpacing: 0 }}>{r.trip.unit}</small>
          </b>
          {first && <span style={phone ? { fontSize: 13, color: INK_66 } : line}>{first}</span>}
          {fine.map((fineLine) => (
            <p key={fineLine} style={phone ? { margin: '4px 0 0', fontSize: 12, lineHeight: 1.45, color: INK_3 } : line}>
              {fineLine}
            </p>
          ))}
        </>
      ) : (
        r.none && <p style={phone ? { margin: '2px 0 0', fontSize: 14, lineHeight: 1.45, color: INK_66 } : line}>{r.none}</p>
      )}
    </div>
  );
};

/**
 * D30 item 2a: the 36 px icon-only circle at the tag row's right (the approved icon circle, its border at 30 percent),
 * a caret up that opens the details; pressed it says so and turns down.
 */
export const DetailsCircle: React.FC<{ open: boolean; onToggle: () => void }> = ({ open, onToggle }) => (
  <button
    type="button"
    className={`look-icon${open ? ' is-on' : ''}`}
    data-testid="details-circle"
    aria-label={open ? 'Fewer details' : 'More details'}
    aria-expanded={open}
    aria-haspopup={open ? undefined : 'dialog'}
    onClick={onToggle}
    style={{ width: 36, height: 36, justifyContent: 'center', borderColor: 'rgba(244, 243, 239, 0.3)', pointerEvents: 'auto' }}
  >
    <Caret down={open} sizePx={15} />
  </button>
);

/** The tag row the phone readout and its details sheet share: the Simulated tag, the details circle at the right. */
export const PhoneTagRow: React.FC<{ open: boolean; onToggle: () => void }> = ({ open, onToggle }) => (
  <div className="flight-readout__tagrow" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 36 }}>
    <EvidenceTag evidenceClass="simulated" />
    <DetailsCircle open={open} onToggle={onToggle} />
  </div>
);

/** D30 item 5: the whole disclosure as the phone card sheet, the tag row on top, each line at 13 px, ink 66 percent. */
export const DetailsSheet: React.FC<{ lines: readonly string[]; onClose: () => void }> = ({ lines, onClose }) => {
  const sheet = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    let escaped = false;
    (sheet.current?.querySelector<HTMLButtonElement>('[data-testid="details-circle"]') ?? sheet.current)?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        document.querySelector('.keys-help [role="dialog"]')
      ) {
        return;
      }
      if (event.key === 'Tab') {
        trapSheetTab(event, sheet.current);
        return;
      }
      if (event.key !== 'Escape' || typing(event.target)) return;
      event.preventDefault();
      escaped = true;
      close.current();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (escaped) {
        document.querySelector<HTMLButtonElement>('[data-testid="details-circle"]')?.focus();
      }
    };
  }, []);
  return (
    <OverAskBar>
      <div
        ref={sheet}
        role="dialog"
        aria-modal={true}
        aria-label="Details"
        tabIndex={-1}
        className="details-sheet"
        data-testid="details-sheet"
        data-hud-interactive="true"
        style={{ ...PHONE_SHEET, padding: '14px 18px 20px' }}
      >
        <PhoneTagRow open onToggle={onClose} />
        <ul style={{ listStyle: 'none', margin: '14px 0 0', padding: 0, display: 'grid', gap: 9 }}>
          {lines.map((line) => (
            <li key={line} style={{ fontSize: 13, lineHeight: 1.45, color: INK_66 }}>
              {line}
            </li>
          ))}
        </ul>
      </div>
    </OverAskBar>
  );
};
