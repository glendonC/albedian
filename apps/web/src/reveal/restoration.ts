import { useCallback, useEffect, useRef, useState } from 'react';
import { FAILURE_SENTENCES, type DisplayOrientation, type UploadJob } from '@albedian/contracts';
import {
  CANCELED_WORD,
  cancelJob,
  failureReason,
  followJob,
  readRefusal,
  readStandingRefusal,
  readVariantShown,
  startRestoration,
  variantFileUrl,
} from '../services/apiClient.js';
import { megabytes } from './arrival.js';

/**
 * What the restoration shows (UIUX-restoration-READY.md, D10), from its job's own record: nothing asked yet, the job's
 * steps while it works, the compare once it succeeded, or why it stopped. Canceled and interrupted say what D2 says
 * (INTERIM); a refused restoration has no words in any record yet, so it stops with none.
 */
export type Restoration =
  | { phase: 'idle' }
  | { phase: 'asking' }
  | { phase: 'working'; job: UploadJob }
  // noCopy: its record says no copy met its gate; firstNeed: a clip with no copy served and no note, never drawn here
  // until the versions list has its copy made at first need (playback-firstneed)
  | { phase: 'done'; job: UploadJob; variantUrl: string; orientation: DisplayOrientation; noCopy?: boolean; firstNeed?: boolean; littleGrain?: boolean }
  | { phase: 'stopped'; job: UploadJob | null; sentence: string | null; subline: string | null; canTryAgain: boolean };

const UNTURNED: DisplayOrientation = { quarterTurnsClockwise: 0, mirrored: false };

/** Under a refusal: the photo or clip itself was never touched (UIUX-restore-stop-QUESTION.md, decided by the lead 06:11; UIUX-clipphone-READY.md). */
export const UNCHANGED = 'Your photo is unchanged.';
export const CLIP_UNCHANGED = 'Your clip is unchanged.';

const NOT_RESTORED_ENDING = ', so it was not restored.';

/** Deterministic pre-restoration refusals in FAILURE_SENTENCES (C20 and C36, UIUX-nearblackrestore-READY.md) [verified]. */
export function preRestorationRefusalsOf(sentences: readonly string[] = FAILURE_SENTENCES): ReadonlySet<string> {
  return new Set(sentences.filter((sentence) => sentence.endsWith(NOT_RESTORED_ENDING)));
}
const PRE_RESTORATION_REFUSALS = preRestorationRefusalsOf();
export const unchangedSentence = (mediaKind?: 'image' | 'video'): string => (mediaKind === 'video' ? CLIP_UNCHANGED : UNCHANGED);

/**
 * One plain sentence per refusal reason (UIUX-restore-stop-QUESTION.md, decided by the lead 06:11). A reason it does
 * not know, or a count of points it lacks, gives none: a reason code is never shown as words. Unconfirmed points say
 * the gate's own reason, "did not match" (restore-refusal-true-one, UIUX's ruling of 08:34 on 1 Dec): a refused point
 * may hold light the restore made or light it took from the photo's own star (RESTORE-PHOTO's walk: 86 of 196 taken).
 */
export function refusalSentence(reason: string, unconfirmedPoints: number | null, mediaKind?: 'image' | 'video'): string | null {
  const noun = mediaKind === 'video' ? 'clip' : 'photo';
  switch (reason) {
    case 'unconfirmed_points':
      if (unconfirmedPoints === null) return null;
      return unconfirmedPoints === 1
        ? `The restoration did not match your ${noun} at 1 point of light, so it was not kept.`
        : `The restoration did not match your ${noun} at ${unconfirmedPoints} points of light, so it was not kept.`;
    case 'star_flux_changed':
      return 'The restoration changed how bright a star is, so it was not kept.';
    case 'frame_times_differ':
      return "The restored clip's frame times did not match your clip's, so it was not kept.";
    case 'audio_differs':
      return "The restored clip's sound did not match your clip's, so it was not kept.";
    case 'copy_differs':
      return `The copy did not match your ${noun}'s pixels exactly, so it was not kept.`;
    default:
      return null;
  }
}

const stopped = (job: UploadJob | null, sentence: string | null): Restoration => ({ phase: 'stopped', job, sentence, subline: null, canTryAgain: true });
const refused = (job: UploadJob, sentence: string | null, mediaKind?: 'image' | 'video'): Restoration => ({
  phase: 'stopped',
  job,
  sentence,
  subline: unchangedSentence(mediaKind),
  canTryAgain: false,
});

export function restorationOf(job: UploadJob, sha256: string, mediaKind?: 'image' | 'video'): Restoration {
  switch (job.state) {
    case 'queued':
    case 'running':
      return { phase: 'working', job };
    case 'succeeded':
      return job.variantId !== undefined
        ? { phase: 'done', job, variantUrl: variantFileUrl(sha256, job.variantId), orientation: UNTURNED }
        : stopped(job, null);
    case 'canceled':
      return stopped(job, CANCELED_WORD);
    case 'interrupted':
      return stopped(job, job.error ?? null);
    case 'failed':
      return job.error !== undefined && PRE_RESTORATION_REFUSALS.has(job.error)
        ? refused(job, job.error, mediaKind)
        : stopped(job, job.error ?? null);
    case 'rejected':
      // Deterministic: the same upload would be refused the same way, so no Try again and no Restore again
      return refused(job, null, mediaKind);
  }
}

/**
 * The restoration of the photo on screen: \`start\` asks for it (or joins the one running, or returns the stored one),
 * follows its job once a second, and \`cancel\` asks the server to stop it. A new photo forgets it all and stops
 * following.
 */
export function useRestoration(
  sha256: string | null,
  options: { pollMs?: number; orientation?: DisplayOrientation; mediaKind?: 'image' | 'video' } = {}
) {
  const [restoration, setRestoration] = useState<Restoration>({ phase: 'idle' });
  const following = useRef<AbortController | null>(null);
  const pollMs = options.pollMs;
  const mediaKind = options.mediaKind;
  // How the photo itself is turned: the variant's own record says how it is, and this stands in when it cannot be read
  const fallback = options.orientation ?? UNTURNED;
  const kindNow = useRef(mediaKind);
  kindNow.current = mediaKind;

  useEffect(() => {
    setRestoration({ phase: 'idle' });
    // refused-on-visit-one (the lead's ruling (a) at 08:45 on 1 Dec): a refusal that stands is shown at once as at its
    // job's end, its words, the upload unchanged and no Try again, so no Restore runs two minutes to make it again; only
    // while nothing was asked meanwhile, and never on another photo
    let live = sha256 !== null;
    if (sha256 !== null) {
      readStandingRefusal(sha256)
        .then((standing) => {
          if (!live || standing === null) return;
          // A measured refusal (refused-on-visit-two) is shown as its job's end shows it, and only when that end is a
          // refusal with no Try again; any other failure leaves Restore offered
          const view =
            standing.rejection === null
              ? restorationOf(standing.job, sha256, kindNow.current)
              : refused(standing.job, refusalSentence(standing.rejection, standing.unconfirmedPointCount, kindNow.current), kindNow.current);
          if (view.phase !== 'stopped' || view.canTryAgain) return;
          setRestoration((now) => (now.phase === 'idle' ? view : now));
        })
        .catch(() => {});
    }
    return () => {
      live = false;
      following.current?.abort();
      following.current = null;
    };
  }, [sha256]);

  const start = useCallback(() => {
    if (!sha256) return;
    following.current?.abort();
    const stop = new AbortController();
    following.current = stop;
    setRestoration({ phase: 'asking' });
    void (async () => {
      try {
        const job = await startRestoration(sha256);
        if (stop.signal.aborted) return;
        // The compare waits for the variant's turn, and a gate refusal waits for its attempt's reason, so neither flashes half-read
        const shown = (record: UploadJob) => {
          const view = restorationOf(record, sha256, mediaKind);
          if (!stop.signal.aborted && view.phase !== 'done' && !(record.state === 'rejected' && record.attemptId !== undefined)) {
            setRestoration(view);
          }
        };
        shown(job);
        const ended = job.state === 'queued' || job.state === 'running' ? await followJob(job, shown, { pollMs, signal: stop.signal }) : job;
        if (stop.signal.aborted) return;
        const view = restorationOf(ended, sha256, mediaKind);
        if (view.phase === 'done') {
          // A restored clip plays from its playback copy where its route serves it (clip-display-copy), else its file
          const shown = await readVariantShown(sha256, ended.variantId!).catch(() => ({ orientation: fallback, playbackUrl: null, noCopy: false, littleGrain: false }));
          if (!stop.signal.aborted) {
            const firstNeed = mediaKind === 'video' && shown.playbackUrl === null && !shown.noCopy;
            setRestoration({
              ...view,
              orientation: shown.orientation,
              variantUrl: shown.playbackUrl ?? view.variantUrl,
              ...(shown.noCopy ? { noCopy: true } : {}),
              // little-grain-note-one: its attempt says the restore moved little of the picture
              ...(shown.littleGrain ? { littleGrain: true } : {}),
              ...(firstNeed ? { firstNeed: true } : {}),
            });
          }
          return;
        }
        if (ended.state === 'rejected' && ended.attemptId !== undefined) {
          const refusal = await readRefusal(sha256, ended.attemptId).catch(() => null);
          const sentence = refusal ? refusalSentence(refusal.rejection, refusal.unconfirmedPointCount, mediaKind) : null;
          if (!stop.signal.aborted) setRestoration(refused(ended, sentence, mediaKind));
          return;
        }
        setRestoration(view);
      } catch (err) {
        if (!stop.signal.aborted) setRestoration(stopped(null, failureReason(err)));
      }
    })();
  }, [sha256, pollMs, fallback, mediaKind]);

  const cancel = useCallback(async () => {
    if (restoration.phase !== 'working') return;
    await cancelJob(restoration.job.id);
  }, [restoration]);

  return { restoration, start, cancel };
}

/** The restoration job's steps in order, with their approved words (UIUX-restoration-READY.md, D10). */
export const RESTORE_STEPS = ['decode', 'measure', 'restore', 'encode', 'write', 'verify'] as const;
export const RESTORE_STEP_WORDS: Readonly<Record<(typeof RESTORE_STEPS)[number], string>> = {
  decode: 'Opened',
  measure: 'Measured',
  restore: 'Restoring',
  encode: 'Encoding',
  write: 'Saving',
  verify: 'Checking',
};

/**
 * A still's own order (photo-rows-order-one, DECIDED-BY-LEAD 17:46 on 29 Nov): its job checks the restored picture read
 * back before it saves it, and sends each step's end as it ends (photo-steps-one): decode, measure, restore, encode,
 * verify, write.
 */
export const STILL_RESTORE_STEPS = ['decode', 'measure', 'restore', 'encode', 'verify', 'write'] as const;

/**
 * A still's four rows (still-rows-four-one, LEAD ANSWER to EXPORT 04:32 on 30 Nov, UIUX's case A in
 * UIUX-second-attempt-rows-NOTE.md): Opened, Measured, Restoring, Saving. Encoding and Checking are not drawn for a
 * still, since the web cannot tell attempt 1's check from a second attempt's restore; Restoring stands for the restore,
 * the encode, the check and any second attempt, which is true of each, so it ends when the check ends.
 */
export const STILL_ROWS: ReadonlyArray<{ stage: (typeof RESTORE_STEPS)[number]; endsWith: (typeof STILL_RESTORE_STEPS)[number] }> = [
  { stage: 'decode', endsWith: 'decode' },
  { stage: 'measure', endsWith: 'measure' },
  { stage: 'restore', endsWith: 'verify' },
  { stage: 'write', endsWith: 'write' },
];

export interface RestoreRow {
  stage: (typeof RESTORE_STEPS)[number];
  word: string;
  state: 'done' | 'now' | 'next' | 'failed';
  /** The row's count as written, or null for none: a still has one frame and nothing to count. */
  value: string | null;
  /** done over total for the bar of the row being worked or stopped at; null draws no bar. */
  fraction: number | null;
}

const STOPPED: ReadonlySet<string> = new Set(['failed', 'canceled', 'interrupted', 'rejected']);
const grouped = (n: number) => n.toLocaleString('en-US');
type Entry = UploadJob['stages'][number];
const full = (entry: Entry) => entry.total !== null && entry.done >= entry.total;

/**
 * A clip's rows (the lead's ruling of 04:27 on 22 Nov, recorded beside D10 and D34): each step by its own count. A step
 * takes its tick only on its own full count, or once the job has finished; a step partly counted is being worked, its
 * count and bar as before, so several may be worked at once, and on a stopped job it is where the job stopped; a step
 * with no count yet reads next. A stopped job that left no step partway stopped at the first step it had not finished.
 * Saving has no total once the playback copy is made inside it (services/media/jobs.py), so it takes its tick once a
 * later step has reported (clip-checking-row-one, DECIDED-BY-LEAD 12:06 on 27 Nov): the server lists Checking only
 * after the stored file is written.
 */
function countedRows(entries: ReadonlyMap<string, Entry>, succeeded: boolean, stopped: boolean, working: boolean): RestoreRow[] {
  const laterReported = (index: number) => RESTORE_STEPS.slice(index + 1).some((name) => entries.has(name));
  const finished = (entry: Entry, index: number) => full(entry) || (entry.unit === 'bytes' && entry.total === null && laterReported(index));
  const counting = (name: (typeof RESTORE_STEPS)[number], state: RestoreRow['state'], entry: Entry | null): RestoreRow => {
    const word = RESTORE_STEP_WORDS[name];
    if (entry === null) return { stage: name, word, state, value: null, fraction: null };
    if (entry.unit === 'bytes') return { stage: name, word, state, value: megabytes(entry.done), fraction: null };
    if (entry.total === null || entry.total <= 1) return { stage: name, word, state, value: null, fraction: null };
    return { stage: name, word, state, value: `${grouped(entry.done)} of ${grouped(entry.total)}`, fraction: entry.done / entry.total };
  };
  const rows = RESTORE_STEPS.map((name, index): RestoreRow => {
    const entry = entries.get(name) ?? null;
    if (succeeded || (entry !== null && finished(entry, index))) {
      const value = entry === null ? null : entry.unit === 'bytes' ? megabytes(entry.done) : entry.total !== null && entry.total > 1 ? grouped(entry.total) : null;
      return { stage: name, word: RESTORE_STEP_WORDS[name], state: 'done', value, fraction: null };
    }
    if (entry === null || entry.done === 0) return counting(name, 'next', null);
    return counting(name, stopped ? 'failed' : working ? 'now' : 'next', entry);
  });
  if ((stopped || working) && !rows.some((row) => row.state === (stopped ? 'failed' : 'now'))) {
    const reported = rows.findIndex((row) => row.state !== 'done' && entries.has(row.stage));
    const unpaid = reported >= 0 ? reported : rows.findIndex((row) => row.state !== 'done');
    const at = unpaid >= 0 ? unpaid : stopped ? RESTORE_STEPS.length - 1 : -1;
    if (at >= 0) {
      rows[at] = counting(RESTORE_STEPS[at]!, stopped ? 'failed' : 'now', entries.get(RESTORE_STEPS[at]!) ?? null);
    }
  }
  return rows;
}

/**
 * One row per step, read from the job's record as the working screen reads a solve's (arrival.ts): done once a later
 * step reported or its own count is full; the row being worked only for a running job; a stopped job marks where it
 * stopped. Frames are counted as "done of total" only when there is more than one; Saving shows megabytes so far.
 */
export function restorationRows(job: UploadJob, stillSaid = false): RestoreRow[] {
  const entries = new Map<string, Entry>();
  for (const entry of job.stages) entries.set(entry.stage, entry);
  const succeeded = job.state === 'succeeded';
  const stopped = STOPPED.has(job.state);
  const working = job.state === 'running';
  let last = -1;
  RESTORE_STEPS.forEach((name, index) => {
    if (entries.has(name)) last = index;
  });
  const lastEntry = last >= 0 ? entries.get(RESTORE_STEPS[last]!)! : null;
  const lastFull = lastEntry !== null && full(lastEntry);
  const final = RESTORE_STEPS.length - 1;
  // A still has one frame and nothing to count: its rows carry no numbers, Saving included (D10). Its record says so only
  // from its first report, so the reveal, which knows its photo's kind, says it from the press (`stillSaid`,
  // still-rows-four-one: Queued included, never six rows then four)
  const still = stillSaid || job.stages.some((entry) => entry.unit === 'frames' && entry.total === 1);
  // A clip runs decode, restore and encode together, the server listing each from the start, so a later step's report
  // says nothing about an earlier one (FIELD's walk of 22 Nov; the lead's ruling 04:27)
  if (!still && job.stages.some((entry) => entry.unit === 'frames' && entry.total !== null && entry.total > 1)) {
    return countedRows(entries, succeeded, stopped, working);
  }
  // A still's four rows (still-rows-four-one): each ticked only when the job says the step it ends with ended; the row
  // in hand is the first not ended, so Restoring holds from the measure's end until the check ends, and keeps its stage
  // throughout, so its seconds are timed once from its start (useElapsedRows). A stopped still stopped there; a refusal,
  // the check's own verdict, falls on Restoring
  if (still) {
    const ended = (name: string) => succeeded || (entries.has(name) && full(entries.get(name)!));
    const open = STILL_ROWS.findIndex((row) => !ended(row.endsWith));
    const refused = job.state === 'rejected' && ended('verify');
    const restoring = STILL_ROWS.findIndex((row) => row.stage === 'restore');
    const atStill = succeeded ? -1 : stopped ? (refused ? restoring : open >= 0 ? open : STILL_ROWS.length - 1) : working ? open : -1;
    return STILL_ROWS.map((row, index): RestoreRow => ({
      stage: row.stage,
      word: RESTORE_STEP_WORDS[row.stage],
      state: index === atStill ? (stopped ? 'failed' : 'now') : ended(row.endsWith) ? 'done' : 'next',
      value: null,
      fraction: null,
    }));
  }
  let at = -1;
  if (!succeeded && (stopped || working)) {
    if (!lastFull) at = Math.max(0, last);
    else if (last < final) at = last + 1;
    else at = stopped ? final : -1;
  }
  return RESTORE_STEPS.map((name, index): RestoreRow => {
    const entry = entries.get(name) ?? null;
    const row = (state: RestoreRow['state'], value: string | null = null, fraction: number | null = null): RestoreRow => ({
      stage: name,
      word: RESTORE_STEP_WORDS[name],
      state,
      value,
      fraction,
    });
    const done = succeeded || (at >= 0 ? index < at : index < last || (index === last && lastFull));
    if (still) return row(index === at ? (stopped ? 'failed' : 'now') : done ? 'done' : 'next');
    if (index === at) {
      if (entry !== null && entry.unit === 'bytes') return row(stopped ? 'failed' : 'now', megabytes(entry.done));
      const counted = entry !== null && entry.total !== null && entry.total > 1;
      return counted
        ? row(stopped ? 'failed' : 'now', `${grouped(entry.done)} of ${grouped(entry.total!)}`, entry.done / entry.total!)
        : row(stopped ? 'failed' : 'now');
    }
    if (!done) return row('next');
    if (entry === null) return row('done');
    if (entry.unit === 'bytes') return row('done', megabytes(entry.done));
    if (entry.total === null || entry.total <= 1) return row('done');
    if (entry.done < entry.total) return row('done', `${grouped(entry.done)} of ${grouped(entry.total)}`);
    return row('done', grouped(entry.total));
  });
}
