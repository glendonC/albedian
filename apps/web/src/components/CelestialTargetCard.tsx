import { undrawableNotice } from './SourcePhotoStage.js';
import { OWN_PHOTO, type PhotoNames } from '../reveal/sampleWords.js';
import React, { useEffect, useRef, useState } from 'react';
import { hasVerifiedWcs, type CelestialFinding, type EvidenceClass, type ObservationSession } from '@albedian/contracts';
import {
  formatDistanceWithUncertainty,
  getEpistemicBadgeDescriptor,
  PARSEC_TO_LIGHT_YEAR,
} from '@albedian/evidence';
import {
  DISTANCE_RAIL_LY,
  LUMINOSITY_RAIL_SUN,
  RUWE_CAUTION_ABOVE,
  SUN_TEFF_K,
  TEMPERATURE_RAIL_K,
  astrophysicsOf,
  blackbodyGradientCss,
  cropPlacement,
  distanceMethodLabel,
  formatSignificant,
  offScaleNote,
  placeIntervalOnLogRail,
  placeOnLogRail,
  type IntervalPlacement,
  type LogRail,
  type ScanInterval,
} from './scanScales.js';
import { findingCanEnterSpace } from './askSuggestions.js';
import { deepSkyRowOf, isDeepSky, useDeepSkyTable } from '../reveal/deepSky.js';
import { constellationFullName, isCatalogDistanceMethod, starCardFacts } from '../reveal/starCardFacts.js';
import { decodedFrameMatches, orientedSize, useViewportSize } from './sourcePhotoRect.js';
import { copyUndrawable, originalUndrawable, turnedImageStyle, useDrawnPhoto } from '../reveal/drawnPhoto.js';
import { projectFindingToViewport } from './CelestialMarkerOverlay.js';
import {
  CAPTIONS_CHANGE_EVENT,
  LANDSCAPE_PHONE_QUERY,
  PHONE_QUERY,
  cancelSheetSettles,
  readCaptionsHeightPx,
  readSafeAreaInsetsPx,
  runAfterSheetSettles,
  setSheetShift,
  sheetShiftPx,
  type PhoneLayout,
} from './phoneSheet.js';

export interface CelestialTargetCardProps {
  session: ObservationSession;
  selectedFinding: CelestialFinding | null;
  onRunUtterance: (
    utterance: string,
    modality?: 'voice' | 'text' | 'pointer'
  ) => void;
  onPushToTalk: () => void;
  /** The uploaded photo as shown, for the pixel crop; a clip or no photo draws no crop. */
  sourceImageUrl?: string | null;
  /** Closes the sheet by clearing the selection: its Close button, Esc in the photo view, or a tap on empty sky. */
  onClose?: () => void;
  /** The photo's names (sample-reveal-one: "the sample photo" on a sample night, UIUX-sample-reveal-READY.md item 2). */
  photoNames?: PhotoNames;
}

const CROP_BOX_PX = 72;
const CROP_SOURCE_PX = 12;

/** Which phone layout applies, upright or sideways, kept current as the screen rotates or resizes. */
function usePhoneLayout(): PhoneLayout | null {
  const query = (q: string) =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(q) : null;
  const read = (): PhoneLayout | null =>
    query(PHONE_QUERY)?.matches ? 'portrait' : query(LANDSCAPE_PHONE_QUERY)?.matches ? 'landscape' : null;
  const [layout, setLayout] = useState<PhoneLayout | null>(read);
  useEffect(() => {
    const lists = [query(PHONE_QUERY), query(LANDSCAPE_PHONE_QUERY)].filter((m): m is MediaQueryList => m !== null);
    const onChange = () => setLayout(read());
    setLayout(read());
    lists.forEach((m) => m.addEventListener('change', onChange));
    return () => lists.forEach((m) => m.removeEventListener('change', onChange));
  }, []);
  return layout;
}

/** A pointer that went down and up within this distance is a tap, not a drag. */
const TAP_SLOP_PX = 6;

/** One line for the photo's solve, as the receipt words it: its status, its class, and verified or not. */
function solveStatusLine(session: ObservationSession): string | null {
  const solution = session.observationSolution;
  if (!solution) return null;
  const verified = solution.status === 'calibrated' && hasVerifiedWcs(solution);
  const predictedCapable = solution.status === 'predicted_only' || solution.status === 'approximate';
  const code = getEpistemicBadgeDescriptor(verified ? 'catalog_matched' : predictedCapable ? 'predicted' : 'observed').shortCode;
  const status = solution.status.replace(/_/g, ' ');
  const q = solution.quality;
  return verified && q
    ? `Photo solve: ${status} · ${code} · verified on ${q.heldOutInliers} of ${q.heldOutPairCount} held-out stars`
    : `Photo solve: ${status} · ${code} · not verified`;
}

const formatNumber = (value: number, digits: number) =>
  value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const formatTick = (value: number) =>
  value < 1 ? String(value) : value.toLocaleString('en-US', { maximumFractionDigits: 0 });

const percent = (fraction: number) => `${(fraction * 100).toFixed(2)}%`;

/** Each evidence class's glyph class, written whole so the stylesheet guard finds it in a string. */
const SCAN_GLYPH_CLASS: Readonly<Record<EvidenceClass, string>> = {
  observed: 'alb-scan-glyph alb-scan-glyph--observed',
  catalog_matched: 'alb-scan-glyph alb-scan-glyph--catalog_matched',
  predicted: 'alb-scan-glyph alb-scan-glyph--predicted',
  simulated: 'alb-scan-glyph alb-scan-glyph--simulated',
};

/** The evidence class as a shape (the same grammar as the photo markers), coloured by the HUD evidence tokens. */
export const ScanGlyph: React.FC<{ evidenceClass: EvidenceClass; testId?: string }> = ({ evidenceClass, testId }) => (
  <svg
    className={SCAN_GLYPH_CLASS[evidenceClass]}
    data-testid={testId}
    data-evidence-class={evidenceClass}
    viewBox="0 0 16 16"
    width="14"
    height="14"
    aria-hidden="true"
  >
    {evidenceClass === 'observed' && (
      <>
        <circle cx="8" cy="8" r="5.5" />
        <circle cx="8" cy="8" r="1.4" className="alb-scan-glyph-fill" />
      </>
    )}
    {evidenceClass === 'catalog_matched' && (
      <>
        <circle cx="8" cy="8" r="4.5" />
        <path d="M8 0.8V3.5M8 12.5V15.2M0.8 8H3.5M12.5 8H15.2" />
      </>
    )}
    {evidenceClass === 'predicted' && <circle cx="8" cy="8" r="5.5" strokeDasharray="2.2 2" />}
    {evidenceClass === 'simulated' && <path d="M1.5 5V1.5H5M11 1.5H14.5V5M14.5 11V14.5H11M5 14.5H1.5V11" />}
  </svg>
);

const SectionHead: React.FC<{
  evidenceClass: EvidenceClass;
  label: string;
  glyphTestId?: string;
  value?: React.ReactNode;
}> = ({ evidenceClass, label, glyphTestId, value }) => (
  <div className="alb-scan-sec-head">
    <span className="alb-scan-kicker">
      <ScanGlyph evidenceClass={evidenceClass} testId={glyphTestId} />
      {label}
    </span>
    {value !== undefined && <span className="alb-scan-value">{value}</span>}
  </div>
);

/** A log rail with its ticks, an optional 16th to 84th band and the median marker. */
const LogRailView: React.FC<{
  rail: LogRail;
  placement: IntervalPlacement;
  testId: string;
  unit: string;
  tickLabel: (value: number, index: number) => string;
}> = ({ rail, placement, testId, unit, tickLabel }) => {
  const { lower, upper, median } = placement;
  return (
    <div className="alb-scan-rail" data-testid={testId}>
      <div className="alb-scan-rail-line" aria-hidden="true">
        {rail.ticks.map((tick) => (
          <span key={tick} className="alb-scan-tick" style={{ left: percent(placeOnLogRail(tick, rail)?.fraction ?? 0) }} />
        ))}
        {lower && upper && (
          <span
            className="alb-scan-band"
            data-testid={`${testId}-band`}
            data-lower-off-scale={lower.offScale ?? undefined}
            data-upper-off-scale={upper.offScale ?? undefined}
            style={{ left: percent(lower.fraction), width: percent(upper.fraction - lower.fraction) }}
          />
        )}
        <span
          className="alb-scan-marker"
          data-testid={`${testId}-marker`}
          data-off-scale={median.offScale ?? undefined}
          style={{ left: percent(median.fraction) }}
        />
      </div>
      <div className="alb-scan-tick-labels" aria-hidden="true">
        {rail.ticks.map((tick, index) => (
          <span key={tick} className="alb-scan-tick-label" style={{ left: percent(placeOnLogRail(tick, rail)?.fraction ?? 0) }}>
            {tickLabel(tick, index)}
          </span>
        ))}
      </div>
      {offScaleNote(placement, rail, unit) && (
        <p className="alb-scan-off-scale" data-testid={`${testId}-off-scale`}>
          {offScaleNote(placement, rail, unit)}
        </p>
      )}
    </div>
  );
};

/** The photo stage's own words for a still this browser cannot draw (SourcePhotoStage.tsx). */
const cannotDisplayMessage = (mimeType: string | undefined) => undrawableNotice({ mediaKind: 'image', mimeType, videoCodec: '' });

const rangeText = (interval: ScanInterval, digits: number, unit: string) =>
  interval.lower !== undefined && interval.upper !== undefined
    ? `${formatNumber(interval.lower, digits)} to ${formatNumber(interval.upper, digits)}${unit}`
    : null;

/**
 * Moment 05 star scan card in the HUD black glass.
 *
 * Scientific honesty rules:
 * - Always displays the authoritative `EvidenceClass` badge and disclosure from `@albedian/evidence`.
 * - Renders only quantities present on `selectedFinding`; absent catalog fields (`spectralType`,
 *   `colorIndexBpRp`, `properMotionRaMasYr`, the astrophysics block) stay omitted rather than guessed.
 * - The pixel crop is the uploaded photo's own pixels around the measured centroid.
 * - Enables `Go there` (and its G key) only when `evidenceClass === 'catalog_matched'` and `canEnter3DSpace` is true.
 */
export const CelestialTargetCard: React.FC<CelestialTargetCardProps> = ({
  session,
  selectedFinding,
  onRunUtterance,
  onPushToTalk,
  sourceImageUrl,
  onClose,
  photoNames = OWN_PHOTO,
}) => {
  const distInfo = formatDistanceWithUncertainty(selectedFinding?.inferredDistancePc);
  const canEnterSpace = findingCanEnterSpace(selectedFinding, session.observationSolution);
  const deepSky = useDeepSkyTable(Boolean(selectedFinding && isDeepSky(selectedFinding)));
  const [cropMismatchUrl, setCropMismatchUrl] = useState<string | null>(null);
  // heic-display-one: the original while the browser decodes it, else the service's exact display copy (drawnPhoto.ts)
  const drawnPhoto = useDrawnPhoto(session.sourceAsset);
  const goThere = useRef<() => void>(() => {});
  const flightPending = useRef(false);
  goThere.current = () => {
    if (!selectedFinding || !canEnterSpace) return;
    // One flight per press: a second press while the photo settles does nothing
    if (flightPending.current) return;
    flightPending.current = true;
    // The flight anchors on the marker's own pixel: the photo settles back first, so the flight starts where the star is seen
    const title = selectedFinding.title;
    runAfterSheetSettles(() => {
      flightPending.current = false;
      onRunUtterance(`Take me to ${title}`, 'pointer');
    });
  };
  const closeRef = useRef(onClose);
  // Closing while the photo settles cancels the pending Go there: no flight starts once the sheet is closed
  closeRef.current = onClose
    ? () => {
        cancelSheetSettles();
        flightPending.current = false;
        onClose();
      }
    : undefined;
  const inSourceView = (session.machines?.navigation ?? 'source') === 'source';

  // Esc closes the sheet in the photo view; in 3D Esc belongs to Back to Moment
  useEffect(() => {
    if (!selectedFinding || !inSourceView || !onClose) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== 'Escape') return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
      event.preventDefault();
      closeRef.current?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedFinding, inSourceView, onClose]);

  // A tap on empty sky (not a marker, not any HUD element, not the end of a drag) closes the sheet
  useEffect(() => {
    if (!selectedFinding || !inSourceView || !onClose) return undefined;
    let down: { x: number; y: number } | null = null;
    const onDown = (event: PointerEvent) => {
      down = { x: event.clientX, y: event.clientY };
    };
    const onUp = (event: PointerEvent) => {
      const start = down;
      down = null;
      if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > TAP_SLOP_PX) return;
      const target = event.target as Element | null;
      if (target?.closest?.('[data-hud-interactive="true"], button, a, input, textarea, select')) return;
      closeRef.current?.();
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
    };
  }, [selectedFinding, inSourceView, onClose]);

  useEffect(() => {
    if (!canEnterSpace) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      if (event.key !== 'g' && event.key !== 'G') return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      // g-from-button-one: fields own G; a focused button owns only its own Space and Enter, so G goes there from it
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
      event.preventDefault();
      goThere.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canEnterSpace]);

  // On a phone the sheet covers part of the photo: move the photo so the selected star stays visible beside it
  const phoneLayout = usePhoneLayout();
  const view = useViewportSize();
  // Sideways the captions stack over the voice element in the left column: the star stays clear of them too
  const [captionsHeightPx, setCaptionsHeightPx] = useState(readCaptionsHeightPx);
  useEffect(() => {
    const onChange = () => setCaptionsHeightPx(readCaptionsHeightPx());
    onChange();
    window.addEventListener(CAPTIONS_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(CAPTIONS_CHANGE_EVENT, onChange);
  }, []);
  const projected =
    phoneLayout && selectedFinding && inSourceView
      ? projectFindingToViewport(selectedFinding, session, view.widthPx, view.heightPx)
      : null;
  const shift =
    phoneLayout && projected?.visible
      ? sheetShiftPx(
          projected.xPx,
          projected.yPx,
          view.widthPx,
          view.heightPx,
          phoneLayout,
          phoneLayout === 'landscape' ? captionsHeightPx : 0,
          // Sideways the sheet and the voice element sit inside the safe area, beside a notch or above the home bar
          phoneLayout === 'landscape' ? readSafeAreaInsetsPx() : undefined
        )
      : { x: 0, y: 0 };
  useEffect(() => {
    setSheetShift({ x: shift.x, y: shift.y });
    return () => setSheetShift({ x: 0, y: 0 });
  }, [shift.x, shift.y]);

  if (!selectedFinding) return null;

  const evidenceClass = selectedFinding.evidenceClass;
  const badge = getEpistemicBadgeDescriptor(evidenceClass);
  const navState = session.machines?.navigation ?? 'source';
  const showBackToMoment = navState !== 'source';

  const det = selectedFinding.sourceDetection;
  const cat = selectedFinding.catalogRef;
  const astro = astrophysicsOf(cat);
  const limitations = selectedFinding.evidence?.limitations ?? [];
  const residualPx = selectedFinding.evidence.pixelResidualPx;

  const asset = session.sourceAsset;
  const crop =
    det && sourceImageUrl && asset?.mediaKind === 'image'
      ? cropPlacement(det, { width: asset.width, height: asset.height }, asset.displayOrientation, CROP_BOX_PX, CROP_SOURCE_PX)
      : null;
  // The crop says it cannot be shown only where no exact display copy comes (1b), as the stage does
  const cropFailed = Boolean(sourceImageUrl) && drawnPhoto.kind === 'none';
  const cropMismatch = Boolean(sourceImageUrl) && cropMismatchUrl === sourceImageUrl;
  const checkDecodedFrame = (img: HTMLImageElement) => {
    if (!asset || !sourceImageUrl) return;
    const upright = orientedSize(asset.width, asset.height, asset.displayOrientation);
    // The copy is decoded as stored: its upright shape is the stored one turned
    const quarter = drawnPhoto.kind === 'copy' && drawnPhoto.orientation.quarterTurnsClockwise % 2 === 1;
    const [w, h] = quarter ? [img.naturalHeight, img.naturalWidth] : [img.naturalWidth, img.naturalHeight];
    const matches = decodedFrameMatches(w, h, upright.widthPx, upright.heightPx);
    setCropMismatchUrl(matches ? null : sourceImageUrl);
  };

  const distancePc = selectedFinding.inferredDistancePc;
  const hasCatalogDistance = Boolean(distancePc && distInfo.canEnter3DSpace && isCatalogDistanceMethod(distancePc.method));
  const distancePlacement =
    hasCatalogDistance && distancePc
      ? placeIntervalOnLogRail(
          {
            median: distancePc.median * PARSEC_TO_LIGHT_YEAR,
            lower: distancePc.lower * PARSEC_TO_LIGHT_YEAR,
            upper: distancePc.upper * PARSEC_TO_LIGHT_YEAR,
          },
          DISTANCE_RAIL_LY
        )
      : null;

  const temperature = astro?.temperatureK ?? null;
  const temperaturePlacement = temperature ? placeIntervalOnLogRail(temperature, TEMPERATURE_RAIL_K) : null;
  const sunPlacement = placeOnLogRail(SUN_TEFF_K, TEMPERATURE_RAIL_K);
  const luminosity = astro?.luminositySolar ?? null;
  const luminosityPlacement = luminosity ? placeIntervalOnLogRail(luminosity, LUMINOSITY_RAIL_SUN) : null;
  const ruwe = astro?.ruwe ?? null;
  const catalogSource = cat ? `${cat.provider}` : 'Catalog';
  const cardFacts = starCardFacts(selectedFinding, isDeepSky(selectedFinding) ? deepSkyRowOf(selectedFinding, deepSky) : null);
  const subtitle = cat ? cardFacts.subLine : selectedFinding.subtitle;
  const fullConstellation = cat ? constellationFullName(cat.constellation) : null;
  const catalogLineParts = [
    fullConstellation,
    cat?.apparentMagnitude !== undefined ? `Mag ${cat.apparentMagnitude.toFixed(2)}` : null,
  ].filter((part): part is string => part !== null);

  return (
    <aside
      className="alb-target-card"
      data-hud-interactive="true"
      data-testid="celestial-target-card"
      aria-label={`Selected target: ${cardFacts.title}`}
    >
      <div className="alb-scan-body">
      {onClose && (
        <button type="button" className="alb-scan-close" data-testid="target-card-close" aria-label="Close" onClick={() => closeRef.current?.()}>
          Close <kbd className="alb-key-only">Esc</kbd>
        </button>
      )}
      <header className="alb-scan-head">
        <span className="alb-scan-kicker">
          <ScanGlyph evidenceClass={evidenceClass} testId="target-card-glyph" />
          <span
            className="alb-scan-class"
            data-testid="target-card-evidence-badge"
            data-evidence-class={evidenceClass}
          >
            <span className="alb-target-card-shortcode">{badge.shortCode}</span>{' '}
            <span>{badge.label}</span>
          </span>
        </span>
        <h2 className="alb-scan-name" data-testid="target-card-title">
          {cardFacts.title}
        </h2>
        {subtitle !== null && (
          <div className="alb-scan-sub" data-testid="target-card-subtitle">
            {subtitle}
          </div>
        )}
        <p className="alb-scan-disclosure" data-testid="target-card-disclosure">
          {badge.disclosure}
        </p>
        {solveStatusLine(session) && (
          <p className="alb-scan-solve" data-testid="target-card-solve-status">
            {solveStatusLine(session)}
          </p>
        )}
      </header>

      {det && (
        <section className="alb-scan-sec" data-testid="target-card-pixel-row">
          <SectionHead evidenceClass="observed" label={`In ${photoNames.the}`} glyphTestId="target-card-pixel-row-glyph" />
          <div className="alb-scan-photo">
            {crop && sourceImageUrl && !cropFailed && !cropMismatch && (
              <div
                className="alb-scan-crop"
                data-testid="target-card-pixel-crop"
                role="img"
                aria-label={`The star in ${photoNames.the}, ${CROP_SOURCE_PX} by ${CROP_SOURCE_PX} pixels around its measured centre`}
              >
                {drawnPhoto.kind === 'copy' ? (
                  // The copy, stored as the camera wrote it, turned inside the upright crop's own box (drawnPhoto.ts)
                  <img
                    src={drawnPhoto.src}
                    alt=""
                    draggable={false}
                    style={turnedImageStyle(
                      { leftPx: crop.left, topPx: crop.top, widthPx: crop.width, heightPx: crop.height },
                      drawnPhoto.orientation
                    )}
                    onLoad={(e) => checkDecodedFrame(e.currentTarget)}
                    onError={() => copyUndrawable(asset!)}
                  />
                ) : drawnPhoto.kind === 'original' ? (
                  <img
                    src={sourceImageUrl}
                    alt=""
                    draggable={false}
                    style={{
                      left: `${crop.left.toFixed(2)}px`,
                      top: `${crop.top.toFixed(2)}px`,
                      width: `${crop.width.toFixed(2)}px`,
                      height: `${crop.height.toFixed(2)}px`,
                    }}
                    onLoad={(e) => checkDecodedFrame(e.currentTarget)}
                    onError={() => originalUndrawable(asset!)}
                  />
                ) : null}
                <span className="alb-scan-crop-cross" aria-hidden="true" />
              </div>
            )}
            {crop && cropFailed && (
              <p className="alb-scan-crop-unavailable" data-testid="target-card-pixel-crop-unavailable">
                {cannotDisplayMessage(asset?.mimeType)}
              </p>
            )}
            <dl className="alb-scan-facts">
              <dt>SNR {det.snr.toFixed(1)}</dt>
              <dd>signal to noise</dd>
              <dt>{det.fwhmPx.toFixed(2)} px</dt>
              <dd>star width (FWHM)</dd>
              {residualPx !== undefined && selectedFinding.evidence.verifiedByIndependentHoldout === true && (
                <>
                  <dt>{residualPx.toFixed(2)} px</dt>
                  <dd>off its solved spot (held out)</dd>
                </>
              )}
              <dt>
                ({det.xPx.toFixed(1)}, {det.yPx.toFixed(1)})
              </dt>
              <dd>centre in {photoNames.the}, px</dd>
            </dl>
          </div>
        </section>
      )}

      <section className="alb-scan-sec" data-testid="target-card-distance-row">
        <SectionHead
          evidenceClass={evidenceClass}
          label="Distance"
          value={
            hasCatalogDistance && distancePc ? (
              <>
                {formatSignificant(distancePc.median * PARSEC_TO_LIGHT_YEAR)} ly{' '}
                <small>{formatSignificant(distancePc.median)} pc</small>
              </>
            ) : (
              'Distance Unconstrained'
            )
          }
        />
        {distancePlacement && (
          <LogRailView
            rail={DISTANCE_RAIL_LY}
            placement={distancePlacement}
            testId="distance-rail"
            unit=" ly"
            tickLabel={(tick, index) => (index === 0 ? `${formatTick(tick)} ly` : formatTick(tick))}
          />
        )}
        {distancePc && hasCatalogDistance ? (
          <p className="alb-scan-source" data-testid="distance-rail-source">
            {distanceMethodLabel(distancePc.method).name} · {distanceMethodLabel(distancePc.method).range}:{' '}
            {formatSignificant(distancePc.lower * PARSEC_TO_LIGHT_YEAR)} to{' '}
            {formatSignificant(distancePc.upper * PARSEC_TO_LIGHT_YEAR)} ly
          </p>
        ) : (
          <p className="alb-scan-source">{distInfo.uncertaintyText}</p>
        )}
      </section>

      {temperature && temperaturePlacement && (
        <section className="alb-scan-sec" data-testid="temperature-strip">
          <SectionHead
            evidenceClass="catalog_matched"
            label="Surface temperature"
            value={`${formatNumber(temperature.median, 0)} K`}
          />
          <div className="alb-scan-strip">
            <div className="alb-scan-strip-bar" data-testid="temperature-strip-bar" style={{ background: blackbodyGradientCss() }} />
            {sunPlacement && (
              <span className="alb-scan-sun" data-testid="temperature-strip-sun" style={{ left: percent(sunPlacement.fraction) }}>
                Sun
              </span>
            )}
            <span
              className="alb-scan-marker alb-scan-marker--strip"
              data-testid="temperature-strip-marker"
              data-off-scale={temperaturePlacement.median.offScale ?? undefined}
              style={{ left: percent(temperaturePlacement.median.fraction) }}
            />
          </div>
          {offScaleNote(temperaturePlacement, TEMPERATURE_RAIL_K, ' K') && (
            <p className="alb-scan-off-scale" data-testid="temperature-strip-off-scale">
              {offScaleNote(temperaturePlacement, TEMPERATURE_RAIL_K, ' K')}
            </p>
          )}
          <div className="alb-scan-strip-ends" aria-hidden="true">
            <span>{formatTick(TEMPERATURE_RAIL_K.min)} K</span>
            <span>{formatTick(TEMPERATURE_RAIL_K.max)} K</span>
          </div>
          <p className="alb-scan-source">
            {catalogSource}
            {rangeText(temperature, 0, ' K') ? ` · ${rangeText(temperature, 0, ' K')}` : ''}
            {' · strip is Planck times CIE 1931, computed'}
          </p>
        </section>
      )}

      {luminosity && luminosityPlacement && (
        <section className="alb-scan-sec" data-testid="luminosity-rail">
          <SectionHead
            evidenceClass="catalog_matched"
            label="Luminosity"
            value={
              <>
                {formatNumber(luminosity.median, 2)} <small>× Sun</small>
              </>
            }
          />
          <LogRailView
            rail={LUMINOSITY_RAIL_SUN}
            placement={luminosityPlacement}
            testId="luminosity-rail"
            unit=" × Sun"
            tickLabel={(tick) => formatTick(tick)}
          />
          <p className="alb-scan-source">
            {catalogSource}
            {rangeText(luminosity, 2, ' × Sun') ? ` · ${rangeText(luminosity, 2, ' × Sun')}` : ''}
          </p>
        </section>
      )}

      {ruwe !== null && ruwe > RUWE_CAUTION_ABOVE && (
        <p className="alb-scan-caution" data-testid="target-card-ruwe-caution">
          Gaia's position fit for this star is loose (RUWE {ruwe.toFixed(2)}). Read the distance with care.
        </p>
      )}

      {cat && (
        <section className="alb-scan-sec alb-scan-catalog" data-testid="target-card-catalog-row">
          <div className="alb-scan-catalog-id">
            {cat.provider} ({cat.releaseVersion}) · {cat.catalogSourceId}
          </div>
          {catalogLineParts.length > 0 && (
            <div className="alb-scan-catalog-line">
              {catalogLineParts.join(' · ')}
            </div>
          )}
          {cat.spectralType && (
            <div className="alb-scan-catalog-line" data-testid="target-card-spectral-type">
              Spectral type: {cat.spectralType}
            </div>
          )}
          {cat.colorIndexBpRp !== undefined && (
            <div className="alb-scan-catalog-line" data-testid="target-card-bprp">
              BP-RP: {cat.colorIndexBpRp.toFixed(2)}
            </div>
          )}
          {cat.properMotionRaMasYr !== undefined && cat.properMotionDecMasYr !== undefined && (
            <div className="alb-scan-catalog-line" data-testid="target-card-proper-motion">
              Proper motion: ({cat.properMotionRaMasYr.toFixed(2)}, {cat.properMotionDecMasYr.toFixed(2)}) mas/yr
            </div>
          )}
          <div className="alb-scan-source" data-testid="target-card-citation">
            {cat.citation}
          </div>
        </section>
      )}

      {limitations.length > 0 && (
        <section className="alb-scan-sec" data-testid="target-card-limitations">
          <div className="alb-scan-kicker">Limits and provenance</div>
          <ul className="alb-scan-limits">
            {limitations.map((lim) => (
              <li key={lim}>{lim}</li>
            ))}
          </ul>
        </section>
      )}

      </div>

      <footer className="alb-scan-actions">
        <button
          type="button"
          className="alb-scan-action"
          data-testid="target-card-go-there"
          disabled={!canEnterSpace}
          onClick={() => goThere.current()}
        >
          Go there {canEnterSpace && <kbd className="alb-key-only">G</kbd>}
        </button>
        <button type="button" className="alb-scan-action" data-testid="target-card-ask" onClick={onPushToTalk}>
          Ask out loud <kbd className="alb-key-only">Space</kbd>
        </button>
        {showBackToMoment && (
          <button
            type="button"
            className="alb-scan-action alb-scan-action--end"
            data-testid="target-card-back"
            onClick={() => onRunUtterance('Take me back', 'pointer')}
          >
            Back to moment <kbd className="alb-key-only">Esc</kbd>
          </button>
        )}
      </footer>
    </aside>
  );
};
