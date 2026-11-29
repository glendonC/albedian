import { useSyncExternalStore, type CSSProperties } from 'react';
import { DISCLOSURES, MediaVariantSchema, type DisplayOrientation, type MediaVariant, type SourceAsset } from '@albedian/contracts';
import { followJob, readVariantRecord, startDisplayCopy, variantFileUrl } from '../services/apiClient.js';

/**
 * What every view draws of the upload's photo (heic-display-one; UIUX-stagewords-READY.md 1a and 1b, DECIDED-BY-LEAD
 * at 08:00 on 29 Nov; LEAD ANSWER to EXPORT at 16:31). The original, as long as the browser decodes it. Where a view's
 * decode of the original fails (Chrome draws no HEIC, the iPhone's own format), the service's display copy is asked
 * for once for the whole page: the original's own pixels as the service decodes them for every solve and restoration,
 * re-encoded without loss as a PNG and checked sample by sample before it is kept. While it is made nothing is drawn
 * and nothing is said (1b: black, as any photo not yet loaded). An exact copy (1a's rule, `exactDisplayCopy`) is drawn
 * as any photo, with no word: stored as the camera wrote it, it is turned upright by the photo's own orientation, as
 * the browser turns the original by its tag. Where no exact copy comes, 1b's sentence stands, as before. The original
 * stays the source of every solve, download and size line: the copy never enters the session, its variants or
 * anything voice reads; only the views' pictures take its address. A clip keeps its own path.
 */
export type DrawnPhoto =
  | { kind: 'original' }
  | { kind: 'waiting' }
  | { kind: 'copy'; src: string; orientation: DisplayOrientation }
  | { kind: 'none' };

type Photo = Pick<SourceAsset, 'sha256' | 'mediaKind' | 'width' | 'height' | 'displayOrientation'>;

const ORIGINAL: DrawnPhoto = { kind: 'original' };
const WAITING: DrawnPhoto = { kind: 'waiting' };
const NONE: DrawnPhoto = { kind: 'none' };
const UNTURNED: DisplayOrientation = { quarterTurnsClockwise: 0, mirrored: false };
/** The assumption of a copy kept without the original's profile, which nothing could read (services/media/variants.py). */
const UNREAD_PROFILE = "The file's ICC profile could not be read, so sRGB is assumed.";

const turnOf = (orientation: DisplayOrientation | undefined): DisplayOrientation => orientation ?? UNTURNED;
const sameTurn = (a: DisplayOrientation, b: DisplayOrientation) => a.quarterTurnsClockwise === b.quarterTurnsClockwise && a.mirrored === b.mirrored;

/**
 * 1a's rule: the served record as a display copy exact to this photo, or null. A display copy of this photo's hash, a
 * PNG of its stored width and height and its turn, with the plain display copy disclosure (so not converted through
 * its profile to sRGB) and not kept without a profile nothing could read. Anything else is not this case.
 */
export function exactDisplayCopy(raw: unknown, asset: Pick<Photo, 'sha256' | 'width' | 'height' | 'displayOrientation'>): MediaVariant | null {
  const parsed = MediaVariantSchema.safeParse(raw);
  if (!parsed.success) return null;
  const v = parsed.data;
  const exact =
    v.kind === 'display_copy' &&
    v.sourceSha256 === asset.sha256 &&
    v.mimeType === 'image/png' &&
    v.width === asset.width &&
    v.height === asset.height &&
    v.disclosure === DISCLOSURES.display_copy &&
    !v.colour.assumptions.some((assumption) => assumption.reason === UNREAD_PROFILE) &&
    sameTurn(turnOf(v.displayOrientation), turnOf(asset.displayOrientation));
  return exact ? v : null;
}

// One entry per photo, by its hash: a photo reached by its upload's local address and by the stored original's is one
// photo, so the copy is asked for once and every view draws the same
const drawn = new Map<string, DrawnPhoto>();
const listeners = new Set<() => void>();

function put(sha256: string, value: DrawnPhoto): void {
  drawn.set(sha256, value);
  for (const listener of [...listeners]) listener();
}

/** What the views draw of this photo now. */
export function drawnPhotoOf(asset: Pick<Photo, 'sha256'> | undefined): DrawnPhoto {
  return (asset && drawn.get(asset.sha256)) ?? ORIGINAL;
}

async function askForCopy(asset: Photo): Promise<DrawnPhoto> {
  try {
    const started = await startDisplayCopy(asset.sha256);
    const ended = await followJob(started, () => {});
    if (ended.state !== 'succeeded' || ended.variantId === undefined) return NONE;
    const copy = exactDisplayCopy(await readVariantRecord(asset.sha256, ended.variantId), asset);
    return copy === null ? NONE : { kind: 'copy', src: variantFileUrl(asset.sha256, copy.id), orientation: turnOf(asset.displayOrientation) };
  } catch {
    return NONE;
  }
}

/** A view could not decode the original still: the copy is asked for, once for this photo. A clip is left as it is. */
export function originalUndrawable(asset: Photo): void {
  if (asset.mediaKind !== 'image' || drawn.has(asset.sha256)) return;
  put(asset.sha256, WAITING);
  void askForCopy(asset).then((value) => {
    if (drawn.get(asset.sha256) === WAITING) put(asset.sha256, value);
  });
}

/** A view could not draw the copy either: 1b's sentence. */
export function copyUndrawable(asset: Pick<Photo, 'sha256'>): void {
  if (drawn.get(asset.sha256)?.kind === 'copy') put(asset.sha256, NONE);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What the views draw of this photo, kept current. */
export function useDrawnPhoto(asset: Pick<Photo, 'sha256'> | undefined): DrawnPhoto {
  const sha256 = asset?.sha256;
  return useSyncExternalStore(subscribe, () => drawnPhotoOf(sha256 === undefined ? undefined : { sha256 }));
}

/** For tests: forget every photo. */
export function resetDrawnPhotos(): void {
  drawn.clear();
}

/**
 * The copy's box and turn inside the photo's upright box (left, top, width and height as the page lays out the
 * original): laid on its side for a quarter turn, centred, so once turned (mirrored first, then turned clockwise, as
 * the contract's orientation reads) it fills the box exactly. The copy has no tag of its own to turn it by.
 */
export function turnedImageStyle(
  box: { leftPx: number; topPx: number; widthPx: number; heightPx: number },
  orientation: DisplayOrientation
): CSSProperties {
  const { leftPx, topPx, widthPx: w, heightPx: h } = box;
  const quarter = orientation.quarterTurnsClockwise % 2 === 1;
  const transform =
    orientation.quarterTurnsClockwise === 0 && !orientation.mirrored
      ? undefined
      : `rotate(${orientation.quarterTurnsClockwise * 90}deg)${orientation.mirrored ? ' scaleX(-1)' : ''}`;
  return quarter
    ? { left: `${leftPx + (w - h) / 2}px`, top: `${topPx + (h - w) / 2}px`, width: `${h}px`, height: `${w}px`, transform, imageOrientation: 'none' }
    : { left: `${leftPx}px`, top: `${topPx}px`, width: `${w}px`, height: `${h}px`, transform, imageOrientation: 'none' };
}
