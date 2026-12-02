// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import postcss from 'postcss';
import { compareLabelLeft, compareLabelTop, LOGO_FOOT_PX, RestoreSteps, STATUS_RIGHT_PX } from '../RestoreParts.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { orientedSize, type CelestialFinding, type ObservationSession, type ObservationSolution, type UploadJob } from '@albedian/contracts';
import { poseSession, sample, starsOf } from '../../components/__tests__/poseSessions.js';
import { REVEAL_ARRIVAL_MS, RevealPhoto } from '../RevealPhoto.js';
import { restorationRows, type Restoration } from '../restoration.js';
import { resetDrawnPhotos } from '../drawnPhoto.js';
import { madeDisplayCopy } from './displayCopyServer.js';

// The restoration screen (UIUX-restoration-READY.md, D10, approved 2026-11-18): Restore under the status lines; the
// job's steps in the counts' place with Cancel above them; once done, the restored picture over the original in the
// photo's own frame, cut at a line that arrives at the middle, moves with a press or a drag, and goes to either edge
// from "Original" and "Restored"; the fixed sentence in the status place. No marks over the compare (D15 unanswered).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.resolve(here, '../../styles/reveal.css'), 'utf8');
const jobs = (JSON.parse(fs.readFileSync(path.resolve(here, '../../../../../tests/fixtures/job_contract.json'), 'utf8')) as { valid: UploadJob[] }).valid;
const succeeded = structuredClone(jobs.find((job) => job.kind === 'restoration' && job.state === 'succeeded')!);
// A still's restoration as the runner reports it: one frame, so nothing to count
const still = (stages: number, state: UploadJob['state'] = 'running'): UploadJob => {
  const { finishedAtUTC: _f, attemptId: _a, variantId: _v, ...rest } = succeeded;
  return {
    ...rest,
    state,
    stages: succeeded.stages.slice(0, stages).map((s) => (s.unit === 'bytes' ? { ...s, done: 1_200_000, total: 1_200_000 } : { ...s, done: 1, total: 1 })),
  } as UploadJob;
};
const calibrated = () => poseSession({ ...sample('plate_calibrated') } as ObservationSolution);

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
const q = (selector: string) => container.querySelector(selector);
const all = (selector: string) => [...container.querySelectorAll(selector)];
/** The restored picture's first frame drawn: its image loaded (jsdom loads none by itself). */
const drawRestored = () => act(() => void q('.restore-compare__pic img')!.dispatchEvent(new Event('load')));
function show(restoration: Restoration, extra: Record<string, unknown> = {}) {
  act(() => {
    root.render(
      createElement(RevealPhoto, {
        session: calibrated(),
        onSelectFinding: () => {},
        onHome: () => {},
        viewportWidthPx: 1440,
        viewportHeightPx: 900,
        restoration,
        onRestore: () => {},
        onCancelRestore: () => {},
        ...extra,
      })
    );
  });
}
function declarationsOf(selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  let n = 0;
  postcss.parse(css).walkRules((rule) => {
    if (rule.selector.replace(/\s+/g, ' ') !== selector || rule.parent?.type !== 'root') return;
    n += 1;
    rule.walkDecls((decl) => {
      found[decl.prop] = decl.value.replace(/\s+/g, ' ');
    });
  });
  expect(n, selector).toBe(1);
  return found;
}


/**
 * Waits until the compare's line stands at `value`: it moves there after two animation frames, whose time grows with
 * the machine's load, so no fixed sleep is long enough. Fails after two seconds with where the line stood.
 */
async function untilSplit(compare: () => HTMLElement, value: string) {
  for (let waited = 0; compare().style.getPropertyValue('--split') !== value; waited += 10) {
    if (waited >= 2000) throw new Error(`the line stood at ${compare().style.getPropertyValue('--split')}, not ${value}`);
    await act(async () => await new Promise((r) => setTimeout(r, 10)));
  }
}

describe("restorationRows: the job's own steps in order", () => {
  it('names a still\'s four rows, marks what finished, what works and what has not started, with no numbers', () => {
    // A still's four rows (still-rows-four-one, UIUX's case A): Encoding and Checking are not drawn for a still
    expect(restorationRows(still(2)).map((r) => [r.word, r.state, r.value])).toEqual([
      ['Opened', 'done', null],
      ['Measured', 'done', null],
      ['Restoring', 'now', null],
      ['Saving', 'next', null],
    ]);
    // Before its first report a job cannot be told from a clip's by its record alone, so the reveal says it is a still
    // (LEAD ANSWER to EXPORT 04:42 on 30 Nov): four rows from the press, Queued included, never six then four
    expect(restorationRows(still(0), true).map((r) => r.state)).toEqual(['now', 'next', 'next', 'next']);
    expect(restorationRows(still(0, 'queued'), true).map((r) => r.state)).toEqual(['next', 'next', 'next', 'next']);
    expect(restorationRows(still(1), true).map((r) => r.state)).toEqual(['done', 'now', 'next', 'next']);
    expect(restorationRows(still(1)).map((r) => r.state)).toEqual(['done', 'now', 'next', 'next']);
    // Unsaid, a record with no stage reads as six rows, as on main
    expect(restorationRows(still(0, 'queued')).map((r) => r.state)).toEqual(['next', 'next', 'next', 'next', 'next', 'next']);
    expect(restorationRows(succeeded).every((r) => r.state === 'done')).toBe(true);
  });

  it('counts a clip\'s frames as done of total with a bar, Saving in megabytes so far, and marks where a stopped job stopped', () => {
    const clip = { ...still(0), stages: [{ stage: 'decode', unit: 'frames', done: 36, total: 36 }, { stage: 'measure', unit: 'frames', done: 12, total: 36 }] } as UploadJob;
    const rows = restorationRows(clip);
    expect(rows[0]).toMatchObject({ state: 'done', value: '36' });
    expect(rows[1]).toMatchObject({ state: 'now', value: '12 of 36', fraction: 12 / 36 });
    const clipStages = ['decode', 'measure', 'restore', 'encode'].map((stage) => ({ stage, unit: 'frames', done: 36, total: 36 }));
    const saving = { ...still(0), stages: [...clipStages, { stage: 'write', unit: 'bytes', done: 2_400_000, total: null }] } as UploadJob;
    expect(restorationRows(saving)[4]).toMatchObject({ state: 'now', value: '2.4 MB' });
    // A still has nothing to count: Saving, its last row, shows no megabytes either (D10)
    const stillSaving = { ...still(0), stages: [...still(4).stages, { stage: 'verify', unit: 'frames', done: 1, total: 1 }, { stage: 'write', unit: 'bytes', done: 2_400_000, total: 4_800_000 }] } as UploadJob;
    expect(restorationRows(stillSaving)[3]).toMatchObject({ word: 'Saving', state: 'now', value: null });
    expect(restorationRows(still(6)).map((r) => r.value)).toEqual([null, null, null, null]);
    // Canceled while it encoded: the stop falls on Restoring, the row in hand
    expect(restorationRows({ ...still(3), state: 'canceled', finishedAtUTC: still(3).startedAtUTC } as UploadJob).map((r) => r.state)).toEqual([
      'done', 'done', 'failed', 'next',
    ]);
  });

  // photo-rows-order-one (DECIDED-BY-LEAD 17:46 on 29 Nov, UIUX's line at the foot of the restoration record): a still's
  // job sends each step's end as it ends, Checking (the gate on the picture read back) before Saving (photo-steps-one), so
  // a still's rows stand in that order and each is ticked only when the job says that step ended
  const stillJob = (stages: Array<[string, number, number]>, state: UploadJob['state'] = 'running'): UploadJob =>
    ({
      ...still(0, state),
      ...(state === 'running' ? {} : { finishedAtUTC: still(0).startedAtUTC }),
      ...(state === 'rejected' || state === 'failed' ? { attemptId: 'att_7e6f5a4b3c2d1e0f' } : {}),
      stages: stages.map(([stage, done, total]) => ({ stage, unit: stage === 'write' ? 'bytes' : 'frames', done, total })),
    }) as UploadJob;
  const rowsOf = (job: UploadJob) => restorationRows(job).map((r) => [r.word, r.state]);
  // still-rows-four-one (LEAD ANSWER to EXPORT 04:32 on 30 Nov, UIUX's case A in UIUX-second-attempt-rows-NOTE.md): a
  // still draws four rows; Restoring is the row in hand from the measure's end until the check ends, so the restore, the
  // encode, the check and any second attempt all read as Restoring, which is true of each
  const STILL_WORDS = ['Opened', 'Measured', 'Restoring', 'Saving'];
  const ended = (n: number): Array<[string, number, number]> =>
    (['decode', 'measure', 'restore', 'encode', 'verify'] as const).slice(0, n).map((stage) => [stage, 1, 1] as [string, number, number]);

  it("draws a still's four rows, Opened, Measured, Restoring and Saving, never Encoding or Checking, and a clip's six as before", () => {
    expect(restorationRows(stillJob(ended(1))).map((r) => r.word)).toEqual(STILL_WORDS);
    expect(restorationRows(stillJob(ended(4))).map((r) => r.word)).toEqual(STILL_WORDS);
    expect(restorationRows(stillJob([...ended(5), ['write', 4_800_000, 4_800_000]], 'succeeded')).map((r) => r.word)).toEqual(STILL_WORDS);
    expect(restorationRows(stillJob(ended(5), 'rejected')).map((r) => r.word)).toEqual(STILL_WORDS);
    expect(restorationRows(clipAt(328, 300, 290)).map((r) => r.word)).toEqual(['Opened', 'Measured', 'Restoring', 'Encoding', 'Saving', 'Checking']);
  });

  it('holds Restoring in hand from the measure\'s end until the check ends, then Saving, each ticked only on its end', () => {
    // Opened, then Measured begun
    expect(rowsOf(stillJob([...ended(1), ['measure', 0, 1]]))).toEqual([['Opened', 'done'], ['Measured', 'now'], ['Restoring', 'next'], ['Saving', 'next']]);
    // The measure ended: Restoring in hand through the restore, the encode and the check
    const restoring = [['Opened', 'done'], ['Measured', 'done'], ['Restoring', 'now'], ['Saving', 'next']];
    expect(rowsOf(stillJob(ended(2)))).toEqual(restoring);
    expect(rowsOf(stillJob([...ended(2), ['restore', 0, 1]]))).toEqual(restoring);
    expect(rowsOf(stillJob(ended(3)))).toEqual(restoring);
    expect(rowsOf(stillJob(ended(4)))).toEqual(restoring);
    expect(rowsOf(stillJob([...ended(4), ['verify', 0, 1]]))).toEqual(restoring);
    // The check ended and the store write still runs: Saving is the row being worked, never ticked before its end
    expect(rowsOf(stillJob(ended(5)))).toEqual([['Opened', 'done'], ['Measured', 'done'], ['Restoring', 'done'], ['Saving', 'now']]);
    expect(rowsOf(stillJob([...ended(5), ['write', 4_800_000, 4_800_000]]))).toEqual(STILL_WORDS.map((word) => [word, 'done']));
    expect(rowsOf(stillJob([...ended(5), ['write', 4_800_000, 4_800_000]], 'succeeded'))).toEqual(STILL_WORDS.map((word) => [word, 'done']));
  });

  it('marks where a stopped still stopped: a stop in the encode or the check, a refusal included, falls on Restoring', () => {
    expect(rowsOf(stillJob(ended(5), 'rejected'))).toEqual([['Opened', 'done'], ['Measured', 'done'], ['Restoring', 'failed'], ['Saving', 'next']]);
    expect(rowsOf(stillJob([...ended(3), ['encode', 0, 1]], 'failed'))).toEqual([['Opened', 'done'], ['Measured', 'done'], ['Restoring', 'failed'], ['Saving', 'next']]);
    expect(rowsOf(stillJob([...ended(4), ['verify', 0, 1]], 'failed'))).toEqual([['Opened', 'done'], ['Measured', 'done'], ['Restoring', 'failed'], ['Saving', 'next']]);
    expect(rowsOf(stillJob(ended(4), 'canceled'))).toEqual([['Opened', 'done'], ['Measured', 'done'], ['Restoring', 'failed'], ['Saving', 'next']]);
    expect(rowsOf(stillJob([...ended(1), ['measure', 0, 1]], 'failed'))).toEqual([['Opened', 'done'], ['Measured', 'failed'], ['Restoring', 'next'], ['Saving', 'next']]);
    expect(rowsOf(stillJob(ended(5), 'interrupted'))).toEqual([['Opened', 'done'], ['Measured', 'done'], ['Restoring', 'done'], ['Saving', 'failed']]);
    // Stopped after every step had ended: it stopped at its last row, as on main
    expect(rowsOf(stillJob([...ended(5), ['write', 4_800_000, 4_800_000]], 'canceled'))).toEqual([
      ['Opened', 'done'], ['Measured', 'done'], ['Restoring', 'done'], ['Saving', 'failed'],
    ]);
  });

  it("times Restoring's seconds once from its start, not again when the encode or the check reports", () => {
    vi.useFakeTimers();
    try {
      const steps = (job: UploadJob) => act(() => root.render(createElement(RestoreSteps, { job })));
      const now = () => [...container.querySelectorAll('.restore-steps [aria-current="step"]')].map((row) => [row.querySelector('.work-step__word')?.textContent, row.querySelector('.work-step__value')?.textContent]);
      steps(stillJob(ended(2)));
      expect(now()).toHaveLength(1);
      expect(now()[0]![1]).toBe('0 s');
      act(() => vi.advanceTimersByTime(5_000));
      steps(stillJob(ended(3)));
      expect(now()[0]![1]).toBe('5 s');
      act(() => vi.advanceTimersByTime(4_000));
      steps(stillJob(ended(4)));
      expect(now()[0]![1]).toBe('9 s');
      // A second attempt runs inside the check: still Restoring, still counting from its start
      act(() => vi.advanceTimersByTime(63_000));
      steps(stillJob([...ended(4), ['verify', 0, 1]]));
      expect(now()[0]![1]).toBe('1 min 12 s');
      expect(container.textContent).toContain('Restoring');
      expect(container.textContent).not.toContain('Encoding');
      expect(container.textContent).not.toContain('Checking');
      // The check ended: Saving in hand, timed from its own start
      steps(stillJob(ended(5)));
      expect(now()[0]![1]).toBe('0 s');
      expect(now()[0]![0]).toContain('Saving');
    } finally {
      vi.useRealTimers();
    }
  });

  // FIELD's walk of 22 Nov (FIELD-cliprows-BREAK-NOTE.md), ruled by the lead 04:27: a clip runs decode, restore and
  // encode together, the server listing each from the start; a row takes its tick only on its own full count (or once
  // the job has finished), a partial count is the step being worked with its count and bar, so several rows may be
  // worked at once, and a row with no count yet reads next. A photo's rows are unchanged (the tests above).
  const clipAt = (decode: number, restore: number, encode: number, state: UploadJob['state'] = 'running') =>
    ({
      ...still(0, state),
      stages: [
        { stage: 'decode', unit: 'frames', done: decode, total: 328 },
        { stage: 'measure', unit: 'frames', done: 8, total: 8 },
        { stage: 'restore', unit: 'frames', done: restore, total: 328 },
        { stage: 'encode', unit: 'frames', done: encode, total: 328 },
      ],
    }) as UploadJob;
  const shape = (job: UploadJob) => restorationRows(job).map((r) => [r.word, r.state, r.value, r.fraction]);

  it("ticks a running clip's step only on its own full count, the ones counting worked together, the rest next", () => {
    // The record FIELD read a minute in: decode 20, restore and encode not started
    expect(shape(clipAt(20, 0, 0))).toEqual([
      ['Opened', 'now', '20 of 328', 20 / 328],
      ['Measured', 'done', '8', null],
      ['Restoring', 'next', null, null],
      ['Encoding', 'next', null, null],
      ['Saving', 'next', null, null],
      ['Checking', 'next', null, null],
    ]);
    // And two minutes in: all three counting at once
    expect(shape(clipAt(36, 16, 16))).toEqual([
      ['Opened', 'now', '36 of 328', 36 / 328],
      ['Measured', 'done', '8', null],
      ['Restoring', 'now', '16 of 328', 16 / 328],
      ['Encoding', 'now', '16 of 328', 16 / 328],
      ['Saving', 'next', null, null],
      ['Checking', 'next', null, null],
    ]);
    // Every frame read: Opened takes its tick while the others count on
    expect(shape(clipAt(328, 300, 299)).slice(0, 4)).toEqual([
      ['Opened', 'done', '328', null],
      ['Measured', 'done', '8', null],
      ['Restoring', 'now', '300 of 328', 300 / 328],
      ['Encoding', 'now', '299 of 328', 299 / 328],
    ]);
  });

  it('marks each step a stopped clip left partway as where it stopped, and nothing it finished or never began', () => {
    expect(shape(clipAt(36, 16, 16, 'canceled')).map(([word, state]) => [word, state])).toEqual([
      ['Opened', 'failed'],
      ['Measured', 'done'],
      ['Restoring', 'failed'],
      ['Encoding', 'failed'],
      ['Saving', 'next'],
      ['Checking', 'next'],
    ]);
    // Stopped before any frame was counted: where it stopped is the first step not finished
    expect(restorationRows(clipAt(0, 0, 0, 'canceled')).map((r) => r.state)).toEqual(['failed', 'done', 'next', 'next', 'next', 'next']);
    // Refused by the gate after Saving: Checking, as before
    const gated = { ...clipAt(328, 328, 328, 'rejected'), stages: [...clipAt(328, 328, 328).stages, { stage: 'write', unit: 'bytes', done: 9_000_000, total: 9_000_000 }, { stage: 'verify', unit: 'frames', done: 40, total: 328 }] } as UploadJob;
    expect(restorationRows(gated).map((r) => r.state)).toEqual(['done', 'done', 'done', 'done', 'done', 'failed']);
  });

  it('keeps an active step on a running clip across 0-done stage hand-offs, and marks Measured when stopped during sample measure', () => {
    // jobs.py:471: measure initializes at 0 of 8 before decode is entered
    const measureStart = { ...still(0), stages: [{ stage: 'measure', unit: 'frames', done: 0, total: 8 }] } as UploadJob;
    expect(shape(measureStart)).toEqual([
      ['Opened', 'next', null, null],
      ['Measured', 'now', '0 of 8', 0],
      ['Restoring', 'next', null, null],
      ['Encoding', 'next', null, null],
      ['Saving', 'next', null, null],
      ['Checking', 'next', null, null],
    ]);
    // Stopped during measure at 0 of 8: Measured is marked failed, not Opened
    expect(shape({ ...measureStart, state: 'canceled', finishedAtUTC: measureStart.startedAtUTC } as UploadJob)[1]).toEqual([
      'Measured', 'failed', '0 of 8', 0,
    ]);
    // jobs.py:480: measure is 8 of 8 while measure_clip solves noise and lift before decode starts
    const measureDone = { ...still(0), stages: [{ stage: 'measure', unit: 'frames', done: 8, total: 8 }] } as UploadJob;
    expect(shape(measureDone)[0]).toEqual(['Opened', 'now', null, null]);
    // jobs.py:485: decode, restore and encode initialize at 0 of 328 before frame 0 finishes decoding
    expect(shape(clipAt(0, 0, 0))[0]).toEqual(['Opened', 'now', '0 of 328', 0]);
    expect(shape(clipAt(0, 0, 0)).map(([, state]) => state)).toEqual(['now', 'done', 'next', 'next', 'next', 'next']);
    // jobs.py:511 and 519: after Saving finishes, during check_stored_clip (uncounted) and verify 0 of 328
    const writtenStages = [...clipAt(328, 328, 328).stages, { stage: 'write', unit: 'bytes', done: 9_000_000, total: 9_000_000 }];
    expect(shape({ ...still(0), stages: writtenStages } as UploadJob)[5]).toEqual(['Checking', 'now', null, null]);
    expect(shape({ ...still(0), stages: [...writtenStages, { stage: 'verify', unit: 'frames', done: 0, total: 328 }] } as UploadJob)[5]).toEqual([
      'Checking', 'now', '0 of 328', 0,
    ]);
    // Once all six clip stages reach their full counts while running, every row stays done
    expect(
      restorationRows({ ...still(0), stages: [...writtenStages, { stage: 'verify', unit: 'frames', done: 328, total: 328 }] } as UploadJob).every(
        (r) => r.state === 'done',
      ),
    ).toBe(true);
  });
});

describe('the restoration on the reveal (laptop)', () => {
  it('offers "Restore" under the status lines, and asks once pressed', () => {
    const onRestore = vi.fn();
    show({ phase: 'idle' }, { onRestore });
    const button = q('.reveal-status .reveal-status__act button') as HTMLButtonElement;
    expect(button.textContent).toBe('Restore');
    act(() => button.click());
    expect(onRestore).toHaveBeenCalledTimes(1);
  });

  it("shows the job's steps in the counts' place with Cancel above them while it works, and no Restore", () => {
    const onCancelRestore = vi.fn();
    show({ phase: 'working', job: still(2) }, { onCancelRestore });
    expect(all('.restore-steps .work-step__word').map((w) => w.textContent)).toEqual(['Opened', 'Measured', 'Restoring', 'Saving']);
    // From the press: a queued still and one just started, before any report, draw the same four rows
    for (const job of [still(0, 'queued'), still(0)]) {
      show({ phase: 'working', job }, { onCancelRestore });
      expect(all('.restore-steps .work-step__word').map((w) => w.textContent)).toEqual(['Opened', 'Measured', 'Restoring', 'Saving']);
    }
    // A clip's queued job keeps its six rows
    show({ phase: 'working', job: still(0, 'queued') }, { onCancelRestore, session: poseSession({ ...sample('plate_calibrated') } as ObservationSolution, 'video') });
    expect(all('.restore-steps .work-step__word').map((w) => w.textContent)).toEqual(['Opened', 'Measured', 'Restoring', 'Encoding', 'Saving', 'Checking']);
    expect(q('.reveal-legend')).toBeNull();
    // No Restore: card-notes-one's caret circle for the warnings may stand alone in the action row's place
    expect(q('.reveal-status__act .look-second')).toBeNull();
    const cancel = q('.restore-why button') as HTMLButtonElement;
    expect(cancel.textContent).toBe('Cancel');
    act(() => cancel.click());
    act(() => cancel.click());
    expect(onCancelRestore).toHaveBeenCalledTimes(1);
    expect(cancel.className).toContain('is-asked');
  });

  it('says a refusal above the stopped steps, the photo unchanged under it, with no Try again and no Restore', () => {
    const refused = { ...still(6), state: 'rejected', finishedAtUTC: still(6).startedAtUTC, attemptId: 'att_7e6f5a4b3c2d1e0f' } as UploadJob;
    show({ phase: 'stopped', job: refused, sentence: 'The restoration changed how bright a star is, so it was not kept.', subline: 'Your photo is unchanged.', canTryAgain: false });
    expect(q('.restore-why')!.className).toBe('work-why restore-why is-refused');
    expect(q('.restore-why p')!.textContent).toBe('The restoration changed how bright a star is, so it was not kept.');
    expect(q('.restore-why .restore-why__sub')!.textContent).toBe('Your photo is unchanged.');
    expect(q('.restore-why button')).toBeNull();
    expect(q('.reveal-status__act .look-second')).toBeNull();
  });

  it('says why it stopped above the stopped steps, with Try again, which asks again', () => {
    const onRestore = vi.fn();
    show({ phase: 'stopped', job: { ...still(3), state: 'canceled', finishedAtUTC: still(3).startedAtUTC } as UploadJob, sentence: 'Canceled', subline: null, canTryAgain: true }, { onRestore });
    expect(q('.restore-why p')!.textContent).toBe('Canceled');
    const again = [...container.querySelectorAll('.restore-why button')].find((b) => b.textContent === 'Try again') as HTMLButtonElement;
    act(() => again.click());
    expect(onRestore).toHaveBeenCalledTimes(1);
    expect(all('.restore-steps .work-step.is-failed')).toHaveLength(1);
  });

  it("lays the restored picture over the original in the photo's frame, cut at the line, with the fixed sentence and no marks", () => {
    show({ phase: 'done', job: succeeded, variantUrl: '/api/media/x/variants/var_7e6f5a4b3c2d1e0f/file', orientation: { quarterTurnsClockwise: 0, mirrored: false } });
    const compare = q('[data-testid="restore-compare"]') as HTMLElement;
    expect(compare.style.left).toBe(q('svg.photo-corners') ? compare.style.left : compare.style.left);
    expect((compare.querySelector('.restore-compare__pic img') as HTMLImageElement).getAttribute('src')).toBe('/api/media/x/variants/var_7e6f5a4b3c2d1e0f/file');
    expect(compare.querySelector('.restore-compare__line')).not.toBeNull();
    // restored-disclosure-one: the sentence stands from the restored picture's first drawn frame, not before
    expect(q('.reveal-status__note')).toBeNull();
    drawRestored();
    expect(q('.reveal-status__note')!.textContent).toBe("Restored from the original's own pixels with deterministic filters. Nothing was generated.");
    // D15: the matched stars' marks stay over the compare, where they are on "Your photo"
    expect(q('[data-testid="reveal-marks"]')).not.toBeNull();
    // The counts stay, as the approved compare draws them
    expect(q('.reveal-legend')).not.toBeNull();
  });

  it("draws no warnings circle under the restored compare, where the fixed sentence holds the status place (card-notes-two, AUDIT-C's gap)", () => {
    show({ phase: 'idle' }, { onRestore: () => {} });
    expect(q('[data-testid="status-notes-caret"]')).not.toBeNull();
    show({ phase: 'done', job: succeeded, variantUrl: '/api/media/x/variants/var_7e6f5a4b3c2d1e0f/file', orientation: { quarterTurnsClockwise: 0, mirrored: false } });
    drawRestored();
    expect(q('.reveal-status__note')).not.toBeNull();
    expect(q('[data-testid="status-notes-caret"]')).toBeNull();
    expect(q('.reveal-status__warns')).toBeNull();
  });

  it('starts the line at the right edge and sends it to the middle; Original sends it right, Restored left; a press moves it there', async () => {
    show({ phase: 'done', job: succeeded, variantUrl: '/v.png', orientation: { quarterTurnsClockwise: 0, mirrored: false } });
    const compare = q('[data-testid="restore-compare"]') as HTMLElement;
    await untilSplit(() => compare, '50%');
    expect(compare.style.getPropertyValue('--split')).toBe('50%');
    act(() => ([...container.querySelectorAll('.restore-compare__label')].find((b) => b.textContent === 'Original') as HTMLButtonElement).click());
    expect(compare.style.getPropertyValue('--split')).toBe('100%');
    act(() => ([...container.querySelectorAll('.restore-compare__label')].find((b) => b.textContent === 'Restored') as HTMLButtonElement).click());
    expect(compare.style.getPropertyValue('--split')).toBe('0%');
    compare.getBoundingClientRect = () => ({ left: 100, top: 0, width: 400, height: 900, right: 500, bottom: 900, x: 100, y: 0, toJSON: () => ({}) });
    act(() => {
      compare.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 200 }));
    });
    expect(compare.style.getPropertyValue('--split')).toBe('25%');
    act(() => {
      compare.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 400 }));
    });
    expect(compare.className).toContain('is-drag');
    expect(compare.style.getPropertyValue('--split')).toBe('75%');
    act(() => {
      compare.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 400 }));
    });
    expect(compare.className).not.toContain('is-drag');
  });
});

describe('Restore on the no-match reveal (the lead, 06:39: every upload can be restored)', () => {
  const unmatched = () => poseSession({ ...sample('horizon_predicted_only') } as ObservationSolution);
  it('puts Restore under Show predicted sky, and asks once pressed', () => {
    const onRestore = vi.fn();
    show({ phase: 'idle' }, { session: unmatched(), onRestore });
    const status = q('.reveal-status.is-unmatched')!;
    const kids = [...status.children].map((el) => el.className || el.tagName);
    expect(kids.indexOf('reveal-status__act')).toBe(kids.findIndex((k) => String(k).includes('look-main')) + 1);
    const button = status.querySelector('.reveal-status__act button') as HTMLButtonElement;
    expect(button.textContent).toBe('Restore');
    act(() => button.click());
    expect(onRestore).toHaveBeenCalledTimes(1);
  });

  it('once restored there, the fixed sentence leads the status and the warnings stay under it', () => {
    show({ phase: 'done', job: succeeded, variantUrl: '/v.png', orientation: { quarterTurnsClockwise: 0, mirrored: false } }, { session: unmatched() });
    expect(q('.reveal-status.is-unmatched .reveal-status__note')).toBeNull();
    drawRestored();
    const status = q('.reveal-status.is-unmatched')!;
    expect(status.querySelector('.reveal-status__note')!.textContent).toBe("Restored from the original's own pixels with deterministic filters. Nothing was generated.");
    expect(status.querySelector('.reveal-status__lead')).toBeNull();
    // No Restore; card-notes-two's caret circle for the warnings stands alone in the row's place
    expect(status.querySelector('.reveal-status__act .look-second')).toBeNull();
    expect(q('[data-testid="restore-compare"]')).not.toBeNull();
  });
});

describe('D15: marks over the compare and zooming both pictures together (UIUX-restoration-zoom-DECIDED-BY-LEAD.md)', () => {
  // A photo far larger than its frame, so its real pixels lie well beyond the whole view (the sample is 960 by 540)
  const big = () => {
    const session = calibrated();
    return { ...session, sourceAsset: { ...session.sourceAsset!, width: 9600, height: 5400 } };
  };
  const done = () => show({ phase: 'done', job: succeeded, variantUrl: '/v.png', orientation: { quarterTurnsClockwise: 0, mirrored: false } }, { session: big() });
  const compare = () => q('[data-testid="restore-compare"]') as HTMLElement;
  const layers = () => [...compare().querySelectorAll('.restore-compare__layer')] as HTMLElement[];
  const place = () => {
    compare().getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 600, right: 400, bottom: 600, x: 0, y: 0, toJSON: () => ({}) });
  };
  const wheel = (deltaY: number, clientX = 200, clientY = 300) =>
    act(() => {
      compare().dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY, clientX, clientY }));
    });
  // restore-compare-open-one: the compare opens at its largest zoom; a case that zooms from the whole photo goes there
  // first with Esc
  const toWhole = () => {
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(layers()[0]!.style.transform).toBe('translate(0px, 0px) scale(1)');
  };

  it('draws the original under the restored picture in the compare, both in a zoom layer of their own', () => {
    done();
    expect(layers()).toHaveLength(2);
    const original = compare().querySelector('.restore-compare__original img') as HTMLImageElement;
    expect(original.getAttribute('src')).toBe(big().sourceAsset.uri);
  });

  it('zooms both together about the pointer with the wheel, no further than the real pixels, and the marks step aside', () => {
    done();
    place();
    wheel(-300);
    const [a, b] = layers().map((layer) => layer.style.transform);
    expect(a).toBe(b);
    expect(a).toMatch(/^translate\(-?[\d.]+px, -?[\d.]+px\) scale\(([\d.]+)\)$/);
    const zoom = Number(/scale\(([\d.]+)\)/.exec(a!)![1]);
    expect(zoom).toBeGreaterThan(1);
    expect(q('[data-testid="reveal-marks"]')).toBeNull();
    for (let i = 0; i < 40; i += 1) wheel(-500);
    const most = Number(/scale\(([\d.]+)\)/.exec(layers()[0]!.style.transform)![1]);
    // No further than the photo's real pixels: its upright width over the frame's
    const asset = big().sourceAsset;
    const upright = orientedSize(asset.width, asset.height, asset.displayOrientation).widthPx;
    expect(most).toBeCloseTo(upright / parseFloat(compare().style.width), 6);
  });

  it('adds up a burst of wheel steps in one frame, as a trackpad sends them', () => {
    done();
    place();
    toWhole();
    act(() => {
      for (let i = 0; i < 4; i += 1) compare().dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100, clientX: 200, clientY: 300 }));
    });
    const zoom = Number(/scale\(([\d.]+)\)/.exec(layers()[0]!.style.transform)![1]);
    expect(zoom).toBeCloseTo(Math.exp(4 * 100 * 0.0015), 6);
  });

  it('pans both with a drag while zoomed, leaving the line, and moves the line with a press', () => {
    done();
    place();
    toWhole();
    wheel(-300);
    const before = layers()[0]!.style.transform;
    const split = compare().style.getPropertyValue('--split');
    act(() => {
      compare().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 200, clientY: 300 }));
      compare().dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 260, clientY: 330 }));
      compare().dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 260, clientY: 330 }));
    });
    expect(layers()[0]!.style.transform).not.toBe(before);
    expect(layers()[0]!.style.transform).toBe(layers()[1]!.style.transform);
    expect(compare().style.getPropertyValue('--split')).toBe(split);
    act(() => {
      compare().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 300 }));
      compare().dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 100, clientY: 300 }));
    });
    expect(compare().style.getPropertyValue('--split')).toBe('25%');
  });

  it('stops a drag at the picture\'s edges, so the frame never shows past it', () => {
    done();
    place();
    wheel(-300);
    const drag = (dx: number, dy: number) =>
      act(() => {
        compare().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 200, clientY: 300 }));
        compare().dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 200 + dx, clientY: 300 + dy }));
        compare().dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 200 + dx, clientY: 300 + dy }));
      });
    const parts = () => /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(layers()[0]!.style.transform)!.slice(1).map(Number);
    drag(3000, 3000);
    expect(parts().slice(0, 2)).toEqual([0, 0]);
    drag(-6000, -6000);
    const [tx, ty, z] = parts();
    expect(tx).toBeCloseTo(parseFloat(compare().style.width) * (1 - z!), 6);
    expect(ty).toBeCloseTo(parseFloat(compare().style.height) * (1 - z!), 6);
  });

  it('returns to the whole photo on Esc, or on a second press of the current label', async () => {
    done();
    place();
    // The line arrives at the middle first
    await untilSplit(compare, '50%');
    wheel(-300);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(layers()[0]!.style.transform).toBe('translate(0px, 0px) scale(1)');
    expect(q('[data-testid="reveal-marks"]')).not.toBeNull();
    wheel(-300);
    const original = [...container.querySelectorAll('.restore-compare__label')].find((b) => b.textContent === 'Original') as HTMLButtonElement;
    act(() => original.click());
    expect(compare().style.getPropertyValue('--split')).toBe('100%');
    expect(layers()[0]!.style.transform).not.toBe('translate(0px, 0px) scale(1)');
    act(() => original.click());
    expect(layers()[0]!.style.transform).toBe('translate(0px, 0px) scale(1)');

    // Secondary mouse button does not jump --split; Escape and second label press update zoomRef synchronously for immediate wheel ticks
    act(() => {
      compare().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 2, clientX: 100 }));
    });
    expect(compare().style.getPropertyValue('--split')).toBe('100%');

    wheel(-400);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      compare().dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100, clientX: 200, clientY: 300 }));
    });
    const afterEscAndOneStep = Number(/scale\(([\d.]+)\)/.exec(layers()[0]!.style.transform)![1]);
    expect(afterEscAndOneStep).toBeCloseTo(Math.exp(100 * 0.0015), 6);

    wheel(-400);
    act(() => {
      original.click();
      compare().dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100, clientX: 200, clientY: 300 }));
    });
    const afterLabelResetAndOneStep = Number(/scale\(([\d.]+)\)/.exec(layers()[0]!.style.transform)![1]);
    expect(afterLabelResetAndOneStep).toBeCloseTo(Math.exp(100 * 0.0015), 6);
  });

  it('does not zoom or swallow wheel scroll when maxZoom is 1, and re-clamps zoom when the frame grows to real pixels', () => {
    show({ phase: 'done', job: succeeded, variantUrl: '/v.png', orientation: { quarterTurnsClockwise: 0, mirrored: false } });
    place();
    const unzoomableWheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -300, clientX: 200, clientY: 300 });
    act(() => {
      compare().dispatchEvent(unzoomableWheel);
    });
    expect(unzoomableWheel.defaultPrevented).toBe(false);
    expect(layers()[0]!.style.transform).toBe('translate(0px, 0px) scale(1)');

    // Zoom in on a large photo, then widen the viewport so the frame exceeds the photo's real pixels (maxZoom <= 1)
    done();
    place();
    const zoomWheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -300, clientX: 200, clientY: 300 });
    act(() => {
      compare().dispatchEvent(zoomWheel);
    });
    expect(zoomWheel.defaultPrevented).toBe(true);
    expect(layers()[0]!.style.transform).not.toBe('translate(0px, 0px) scale(1)');
    expect(q('[data-testid="reveal-marks"]')).toBeNull();

    show(
      { phase: 'done', job: succeeded, variantUrl: '/v.png', orientation: { quarterTurnsClockwise: 0, mirrored: false } },
      { session: calibrated(), viewportWidthPx: 2560, viewportHeightPx: 1440 },
    );
    expect(layers()[0]!.style.transform).toBe('translate(0px, 0px) scale(1)');
    expect(q('[data-testid="reveal-marks"]')).not.toBeNull();
  });

  it('shows the photo bare while Original pixels is pressed: no compare', () => {
    show({ phase: 'done', job: succeeded, variantUrl: '/v.png', orientation: { quarterTurnsClockwise: 0, mirrored: false } }, { originalPixels: true });
    expect(q('[data-testid="restore-compare"]')).toBeNull();
  });
});

describe('restore-compare-open-one (UIUX-restore-compare-open-READY.md, ruling THREE): the compare opens where its change can be seen', () => {
  // A photo far larger than its frame, as in D15's cases: its largest zoom (its real pixels) is well above whole
  const big = (solution: ObservationSolution = sample('plate_calibrated') as ObservationSolution) => {
    const session = poseSession(solution);
    return { ...session, sourceAsset: { ...session.sourceAsset!, width: 9600, height: 5400 } };
  };
  const done = (session: ObservationSession, extra: Record<string, unknown> = {}) =>
    show({ phase: 'done', job: succeeded, variantUrl: '/v.png', orientation: { quarterTurnsClockwise: 0, mirrored: false } }, { session, ...extra });
  const compare = () => q('[data-testid="restore-compare"]') as HTMLElement;
  const layers = () => [...compare().querySelectorAll('.restore-compare__layer')] as HTMLElement[];
  const parts = () => /^translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\) scale\(([\d.e-]+)\)$/.exec(layers()[0]!.style.transform)!.slice(1).map(Number);
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  };
  // The fixtures' solve is for a 960 by 540 frame, so its marks spread over the photo only at that size; in a 640 by
  // 400 window that photo is drawn at two thirds of its real pixels, so its largest zoom is one and a half
  const small = { viewportWidthPx: 640, viewportHeightPx: 400 };
  /** Where the reveal draws the matched marks of `session` with no compare over it, in the window's pixels. */
  const matchedMarks = (session: ObservationSession, extra: Record<string, unknown> = {}) => {
    show({ phase: 'idle' } as Restoration, { session, ...extra });
    return all('.reveal-mark.is-catalog').map((m) => ({ x: parseFloat((m as HTMLElement).style.left), y: parseFloat((m as HTMLElement).style.top) }));
  };
  /** The zoom the compare opens at: its largest, centred on (cx, cy) in the frame's pixels, held inside the photo. */
  const opening = (cx: number, cy: number, asset = big().sourceAsset) => {
    const w = parseFloat(compare().style.width);
    const h = parseFloat(compare().style.height);
    const z = orientedSize(asset.width, asset.height, asset.displayOrientation).widthPx / w;
    return { w, h, z, tx: Math.min(0, Math.max(w * (1 - z), w / 2 - cx * z)), ty: Math.min(0, Math.max(h * (1 - z), h / 2 - cy * z)) };
  };

  it('opens at its largest zoom, centred on the median place of the matched marks, the marks stepped aside', () => {
    const session = poseSession(sample('plate_calibrated') as ObservationSolution);
    const marks = matchedMarks(session, small);
    expect(marks.length).toBeGreaterThan(2);
    done(session, small);
    const left = parseFloat(compare().style.left);
    const top = parseFloat(compare().style.top);
    const cx = median(marks.map((m) => m.x)) - left;
    const cy = median(marks.map((m) => m.y)) - top;
    const want = opening(cx, cy, session.sourceAsset!);
    expect(want.z).toBeGreaterThan(1);
    // Centred, not held at an edge, so the centre itself is what is read
    expect(want.tx).toBeCloseTo(want.w / 2 - cx * want.z, 6);
    expect(want.ty).toBeCloseTo(want.h / 2 - cy * want.z, 6);
    expect(want.tx).toBeLessThan(0);
    expect(want.ty).toBeLessThan(0);
    const [tx, ty, z] = parts();
    expect(z).toBeCloseTo(want.z, 6);
    expect(tx).toBeCloseTo(want.tx, 6);
    expect(ty).toBeCloseTo(want.ty, 6);
    // Both pictures together, and the marks aside while zoomed (D15)
    expect(layers()[1]!.style.transform).toBe(layers()[0]!.style.transform);
    expect(q('[data-testid="reveal-marks"]')).toBeNull();
  });

  it('takes the matched marks alone: a predicted mark drawn elsewhere does not move where it opens', () => {
    // A predicted star, picked, is drawn through the verified solve away from the matched three
    const solution = sample('plate_calibrated') as ObservationSolution;
    // A predicted star as the fixtures write one (the pose sample's), placed inside this photo's sky
    const star = starsOf(sample('pose_moon_level_head'))[0]!;
    const predicted = { ...star, observationSolutionId: solution.id, skyPosition: { ...star.skyPosition, raDeg: 70, decDeg: -5 } } as CelestialFinding;
    const session = { ...poseSession({ ...solution, findings: [...solution.findings, predicted] }), selectedFindingId: predicted.id };
    show({ phase: 'idle' } as Restoration, { session, ...small });
    expect(all('.reveal-mark.is-predicted')).toHaveLength(1);
    const marks = all('.reveal-mark.is-catalog').map((m) => ({ x: parseFloat((m as HTMLElement).style.left), y: parseFloat((m as HTMLElement).style.top) }));
    expect(marks).toHaveLength(3);
    done(session, small);
    const cx = median(marks.map((m) => m.x)) - parseFloat(compare().style.left);
    const cy = median(marks.map((m) => m.y)) - parseFloat(compare().style.top);
    const want = opening(cx, cy, session.sourceAsset!);
    expect(want.tx).toBeCloseTo(want.w / 2 - cx * want.z, 6);
    expect(want.ty).toBeCloseTo(want.h / 2 - cy * want.z, 6);
    const [tx, ty, z] = parts();
    expect(z).toBeCloseTo(want.z, 6);
    expect(tx).toBeCloseTo(want.tx, 6);
    expect(ty).toBeCloseTo(want.ty, 6);
  });

  // compare-open-hint-one (FIELD's walk of main f020c9d4b): "Press a star to open it." stood over the compare opened
  // zoomed, where the marks step aside and no star can be pressed; it stands again with them on the whole photo
  it('stands no press hint while it is open zoomed, and gives it back with the marks on the whole photo', () => {
    window.localStorage.clear();
    vi.useFakeTimers();
    try {
      const hint = () => q('[data-testid="reveal-hint"]');
      show({ phase: 'idle' } as Restoration, { session: big() });
      act(() => vi.advanceTimersByTime(REVEAL_ARRIVAL_MS));
      expect(hint()).not.toBeNull();
      done(big());
      expect(parts()[2]).toBeGreaterThan(1);
      expect(q('[data-testid="reveal-marks"]')).toBeNull();
      expect(hint()).toBeNull();
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      expect(q('[data-testid="reveal-marks"]')).not.toBeNull();
      expect(hint()).not.toBeNull();
      // Zoomed again with the wheel, then the compare gone while zoomed (a restore asked again and working): the hint
      // stands with the marks
      act(() => {
        compare().dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -300, clientX: 200, clientY: 300 }));
      });
      expect(parts()[2]).toBeGreaterThan(1);
      expect(hint()).toBeNull();
      show({ phase: 'working', job: still(1) }, { session: big() });
      expect(q('[data-testid="restore-compare"]')).toBeNull();
      expect(hint()).not.toBeNull();
    } finally {
      vi.useRealTimers();
      window.localStorage.clear();
    }
  });

  it('opens on the photo\'s middle when no matched mark is drawn', () => {
    const solution = sample('plate_calibrated') as ObservationSolution;
    const noMatched = { ...solution, findings: solution.findings.filter((f) => f.evidenceClass !== 'catalog_matched') };
    expect(matchedMarks(big(noMatched))).toEqual([]);
    done(big(noMatched));
    const want = opening(parseFloat(compare().style.width) / 2, parseFloat(compare().style.height) / 2);
    const [tx, ty, z] = parts();
    expect(z).toBeCloseTo(want.z, 6);
    expect(tx).toBeCloseTo(want.tx, 6);
    expect(ty).toBeCloseTo(want.ty, 6);
  });

  it('returns to the whole photo on Esc, the marks back, and on a second visit opens the same way again', async () => {
    done(big());
    const first = layers()[0]!.style.transform;
    expect(first).not.toBe('translate(0px, 0px) scale(1)');
    await untilSplit(compare, '50%');
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(layers()[0]!.style.transform).toBe('translate(0px, 0px) scale(1)');
    expect(q('[data-testid="reveal-marks"]')).not.toBeNull();
    // Leaving the compare (Original pixels shows the photo bare) and coming back is a second visit
    done(big(), { originalPixels: true });
    expect(q('[data-testid="restore-compare"]')).toBeNull();
    done(big());
    expect(layers()[0]!.style.transform).toBe(first);
  });

  it('returns to the whole photo on a second press of the current label', async () => {
    done(big());
    await untilSplit(compare, '50%');
    const original = [...container.querySelectorAll('.restore-compare__label')].find((b) => b.textContent === 'Original') as HTMLButtonElement;
    act(() => original.click());
    expect(compare().style.getPropertyValue('--split')).toBe('100%');
    expect(layers()[0]!.style.transform).not.toBe('translate(0px, 0px) scale(1)');
    act(() => original.click());
    expect(layers()[0]!.style.transform).toBe('translate(0px, 0px) scale(1)');
  });

  it('takes the median place of the marks, in the frame\'s own pixels, or the frame\'s middle with none', async () => {
    const { compareOpenAt } = await import('../RestoreParts.js');
    const frame = { leftPx: 100, topPx: 40, widthPx: 800, heightPx: 450 };
    // Odd: the middle value of each axis on its own, not the middle mark
    expect(compareOpenAt([{ xPx: 900, yPx: 50 }, { xPx: 120, yPx: 400 }, { xPx: 300, yPx: 60 }], frame)).toEqual({ xPx: 200, yPx: 20 });
    // Even: halfway between the two middle values
    expect(compareOpenAt([{ xPx: 100, yPx: 40 }, { xPx: 500, yPx: 90 }, { xPx: 300, yPx: 70 }, { xPx: 900, yPx: 490 }], frame)).toEqual({ xPx: 300, yPx: 40 });
    expect(compareOpenAt([], frame)).toEqual({ xPx: 400, yPx: 225 });
  });

  it('opens whole where the largest zoom is whole: a photo drawn at its real pixels or larger, and a clip', async () => {
    // The sample's own 960 by 540 photo in a 1440 by 900 window is drawn above its real pixels
    show({ phase: 'done', job: succeeded, variantUrl: '/v.png', orientation: { quarterTurnsClockwise: 0, mirrored: false } });
    expect(layers()[0]!.style.transform).toBe('translate(0px, 0px) scale(1)');
    expect(q('[data-testid="reveal-marks"]')).not.toBeNull();
    // A clip's compare does not zoom (D34), whatever point it is given
    const { RestoreCompare } = await import('../RestoreParts.js');
    const rect = { leftPx: 0, topPx: 100, widthPx: 800, heightPx: 450 };
    act(() => root.render(createElement(RestoreCompare, { rect, src: '/v.mp4', originalSrc: '/o.mp4', maxZoom: 4, openAt: { xPx: 100, yPx: 100 }, clipParent: null })));
    expect(layers()[0]!.style.transform).toBe('translate(0px, 0px) scale(1)');
    // A still given no point opens whole, as the phone's compare does
    act(() => root.render(createElement(RestoreCompare, { key: 'still', rect, src: '/v.png', originalSrc: '/o.png', maxZoom: 4 })));
    expect(layers()[0]!.style.transform).toBe('translate(0px, 0px) scale(1)');
    // Given a point, at its largest zoom about it, held inside the photo
    act(() => root.render(createElement(RestoreCompare, { key: 'open', rect, src: '/v.png', originalSrc: '/o.png', maxZoom: 4, openAt: { xPx: 100, yPx: 100 } })));
    expect(layers()[0]!.style.transform).toBe('translate(0px, -175px) scale(4)');
    act(() => root.render(createElement(RestoreCompare, { key: 'mid', rect, src: '/v.png', originalSrc: '/o.png', maxZoom: 4, openAt: { xPx: 400, yPx: 225 } })));
    expect(layers()[0]!.style.transform).toBe('translate(-1200px, -675px) scale(4)');
  });
});

describe('a turned photo (the verdict on unit-restore-2)', () => {
  it("draws the original side from the photo's display copy, turned upright, where the browser cannot decode the original", async () => {
    const base = calibrated();
    const asset = { ...base.sourceAsset!, mimeType: 'image/heic', displayOrientation: { quarterTurnsClockwise: 1, mirrored: false } } as NonNullable<typeof base.sourceAsset>;
    const copyUrl = await madeDisplayCopy(asset);
    show({ phase: 'done', job: succeeded, variantUrl: '/v.png', orientation: { quarterTurnsClockwise: 1, mirrored: false } }, { session: { ...base, sourceAsset: asset } });
    const compare = q('[data-testid="restore-compare"]') as HTMLElement;
    const w = parseFloat(compare.style.width);
    const h = parseFloat(compare.style.height);
    const original = compare.querySelector('.restore-compare__original img') as HTMLImageElement;
    expect(original.getAttribute('src')).toBe(copyUrl);
    // Laid as stored in a box of its stored shape and turned, as the restored picture over it is
    expect([original.style.width, original.style.height, original.style.left, original.style.top]).toEqual([`${h}px`, `${w}px`, `${(w - h) / 2}px`, `${(h - w) / 2}px`]);
    expect(original.style.transform).toBe('rotate(90deg)');
    expect(original.style.imageOrientation).toBe('none');
    const restored = compare.querySelector('.restore-compare__pic img') as HTMLImageElement;
    expect([original.style.width, original.style.height, original.style.transform]).toEqual([restored.style.width, restored.style.height, restored.style.transform]);
    resetDrawnPhotos();
  });

  it("turns the restored picture as its variant record says, in a box of its stored shape, so it lies over the upright original", () => {
    const pic = (orientation: { quarterTurnsClockwise: number; mirrored: boolean }) => {
      show({ phase: 'done', job: succeeded, variantUrl: '/v.png', orientation });
      const compare = q('[data-testid="restore-compare"]') as HTMLElement;
      return { box: compare, img: compare.querySelector('.restore-compare__pic img') as HTMLImageElement };
    };
    const upright = pic({ quarterTurnsClockwise: 0, mirrored: false });
    const w = parseFloat(upright.box.style.width);
    const h = parseFloat(upright.box.style.height);
    expect(upright.img.style.width).toBe(`${w}px`);
    expect(upright.img.style.transform).toBe('');
    const quarter = pic({ quarterTurnsClockwise: 1, mirrored: false }).img;
    expect(quarter.style.width).toBe(`${h}px`);
    expect(quarter.style.height).toBe(`${w}px`);
    expect(quarter.style.left).toBe(`${(w - h) / 2}px`);
    expect(quarter.style.top).toBe(`${(h - w) / 2}px`);
    expect(quarter.style.transform).toBe('rotate(90deg)');
    expect(pic({ quarterTurnsClockwise: 2, mirrored: true }).img.style.transform).toBe('rotate(180deg) scaleX(-1)');
    expect(pic({ quarterTurnsClockwise: 3, mirrored: true }).img.style.transform).toBe('rotate(270deg) scaleX(-1)');
  });
});

describe("the restoration's rules are the approved page's", () => {
  it('sets the compare, its line, its glide and its labels as CMP_CSS does, and still with reduced motion', async () => {
    expect(declarationsOf('.restore-compare')).toMatchObject({ position: 'absolute', overflow: 'hidden', cursor: 'grab', 'touch-action': 'none', 'pointer-events': 'auto' });
    expect(declarationsOf('.restore-compare.is-drag')).toEqual({ cursor: 'grabbing' });
    // The cut is on an upright box, so it cuts the turned picture along the frame's own width
    expect(declarationsOf('.restore-compare__pic')).toEqual({ position: 'absolute', inset: '0', overflow: 'hidden', 'clip-path': 'inset(0 0 0 var(--split))' });
    expect(declarationsOf('.restore-compare__pic img')).toEqual({ position: 'absolute', display: 'block', 'object-fit': 'fill', 'max-width': 'none' });
    // Each picture's zoom layer fills the frame and scales from its corner; the original fills its layer
    expect(declarationsOf('.restore-compare__layer')).toEqual({ position: 'absolute', inset: '0', 'transform-origin': '0 0' });
    expect(declarationsOf('.restore-compare__original')).toEqual({ position: 'absolute', inset: '0', overflow: 'hidden' });
    expect(declarationsOf('.restore-compare__original img')).toEqual({ position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', 'object-fit': 'fill' });
    expect(declarationsOf('.restore-compare__line')).toEqual({ position: 'absolute', top: '0', bottom: '0', left: 'var(--split)', width: '1px', 'margin-left': '-0.5px', background: 'rgba(244, 243, 239, 0.85)' });
    expect(declarationsOf('.restore-compare:not(.is-drag) .restore-compare__pic')).toEqual({ transition: 'clip-path 0.4s cubic-bezier(0.08, 0.62, 0.1, 0.98)' });
    expect(declarationsOf('.restore-compare:not(.is-drag) .restore-compare__line')).toEqual({ transition: 'left 0.4s cubic-bezier(0.08, 0.62, 0.1, 0.98)' });
    expect(css.replace(/\s+/g, ' ')).toContain('@media (prefers-reduced-motion: reduce) { .restore-compare__pic, .restore-compare__line { transition: none !important; } }');
    expect(declarationsOf('.restore-compare__label')).toEqual({
      position: 'absolute',
      top: 'var(--compare-label-top, 24px)',
      '--look-h': '28px',
      '--look-fs': '13px',
      padding: '0 12px',
      background: 'rgba(10, 10, 12, 0.55)',
      '-webkit-backdrop-filter': 'blur(14px)',
      'backdrop-filter': 'blur(14px)',
    });
    expect(declarationsOf('.restore-compare__label.is-left')).toEqual({ left: 'var(--compare-label-left, 24px)' });
    // C19 item 2: where the frame's top reaches the logo, both labels move down together to 12 px under its foot
    expect(LOGO_FOOT_PX).toBe(51);
    expect(compareLabelTop(45)).toBeNull();
    expect(compareLabelTop(39)).toBeNull();
    expect(compareLabelTop(38)).toBe(25);
    expect(compareLabelTop(0)).toBe(63);
    expect(compareLabelTop(-40)).toBe(103);
    // On the compare itself: the frame at the window's top moves both labels to 63 px; the 1440 by 900 frame keeps 24
    const { RestoreCompare } = await import('../RestoreParts.js');
    const at = (topPx: number) => {
      act(() => root.render(createElement(RestoreCompare, { rect: { leftPx: 0, topPx, widthPx: 800, heightPx: 600 }, src: '/v.png', originalSrc: '/o.png' })));
      return (container.querySelector('[data-testid="restore-compare"]') as HTMLElement).style.getPropertyValue('--compare-label-top');
    };
    expect(at(0)).toBe('63px');
    expect(at(45)).toBe('');
    expect(declarationsOf('.restore-compare__label.is-right')).toEqual({ right: '24px' });
  });

  // download-at-once's second commit (FIELD's walk of main e1d40c796): a wide photo's frame starts under the status
  // column, so its Original label, 24 px inside the frame, stood on the Restored sentence; there it stands 24 px clear of
  // the column instead, as it stands 24 px inside the frame elsewhere
  it('keeps the Original label 24 px clear of the status column, at a landscape and a portrait shape', async () => {
    expect(declarationsOf('.reveal-status')).toMatchObject({ left: '36px', width: '300px' });
    expect(STATUS_RIGHT_PX).toBe(336);
    expect(compareLabelLeft(45)).toBe(315);
    expect(compareLabelLeft(0)).toBe(360);
    expect(compareLabelLeft(-60)).toBe(420);
    expect(compareLabelLeft(335)).toBe(25);
    expect(compareLabelLeft(336)).toBeNull();
    expect(compareLabelLeft(420)).toBeNull();
    const { RestoreCompare } = await import('../RestoreParts.js');
    const leftOf = (rect: { leftPx: number; topPx: number; widthPx: number; heightPx: number }, extra: Record<string, unknown> = {}) => {
      act(() => root.render(createElement(RestoreCompare, { rect, src: '/v.png', originalSrc: '/o.png', ...extra })));
      return (container.querySelector('[data-testid="restore-compare"]') as HTMLElement).style.getPropertyValue('--compare-label-left');
    };
    // A landscape photo at 1440 by 900 (3 by 2, 1350 wide from x 45): the label from x 360, 24 px past the column's edge
    expect(leftOf({ leftPx: 45, topPx: 0, widthPx: 1350, heightPx: 900 })).toBe('315px');
    // A portrait photo (2 by 3, 600 wide from x 420): its own 24 px, clear of the column already
    expect(leftOf({ leftPx: 420, topPx: 0, widthPx: 600, heightPx: 900 })).toBe('');
    // The phone's slot keeps its 16 px (no column beside it)
    expect(leftOf({ leftPx: -200, topPx: 118, widthPx: 790, heightPx: 520 }, { slot: { leftPx: 0, topPx: 118, widthPx: 390, heightPx: 520 } })).toBe('');
  });

  it('puts Restore 16 px under the status lines, Cancel where Try again sits, and the sentence as the cautions are set', () => {
    // Now a column, as Line it up yourself sits 10 px over Restore there (D24); one button alone is placed as before
    expect(declarationsOf('.reveal-status__act')).toMatchObject({ 'margin-top': '16px', 'pointer-events': 'auto' });
    expect(declarationsOf('.restore-why')).toEqual({ 'pointer-events': 'auto' });
    // A refusal: the sentence, then the photo unchanged at 14 px in the second ink, 10 px apart (#rx-refused .why)
    expect(declarationsOf('.restore-why.is-refused')).toEqual({ gap: '10px' });
    expect(declarationsOf('.restore-why .restore-why__sub')).toEqual({ margin: '0', 'font-size': '14px', 'line-height': '1.45', color: 'var(--look-ink-2)', 'letter-spacing': '-0.005em' });
    expect(declarationsOf('.reveal-status__note')).toEqual({ '--look-ic': '13px', display: 'flex', gap: '7px', margin: '0 0 18px', 'font-size': '12px', 'line-height': '1.45', color: 'var(--look-ink-3)' });
    // download-at-once: the sentence's room is set as the sentence is, line for line, and not seen
    expect(declarationsOf('.reveal-status__room')).toEqual({ ...declarationsOf('.reveal-status__note'), visibility: 'hidden' });
    expect(declarationsOf('.reveal-status__room .look-i')).toEqual(declarationsOf('.reveal-status__note .look-i'));
  });
});

describe('Download (D10 and D22; the lead, 07:25: GET .../variants/{variantId}/export)', () => {
  const DOWNLOAD_PATH =
    'M224,144v64a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V144a8,8,0,0,1,16,0v56H208V144a8,8,0,0,1,16,0Zm-101.66,5.66a8,8,0,0,0,11.32,0l40-40a8,8,0,0,0-11.32-11.32L136,124.69V32a8,8,0,0,0-16,0v92.69L93.66,98.34a8,8,0,0,0-11.32,11.32Z';
  const CHECK_PATH = 'M229.66,77.66l-128,128a8,8,0,0,1-11.32,0l-56-56a8,8,0,0,1,11.32-11.32L96,188.69,218.34,66.34a8,8,0,0,1,11.32,11.32Z';
  const done: Restoration = { phase: 'done', job: succeeded, variantUrl: '/v.png', orientation: { quarterTurnsClockwise: 0, mirrored: false } };
  const download = () => [...container.querySelectorAll('.reveal-status button')].find((b) => b.textContent === 'Download') as HTMLButtonElement | undefined;

  it("sits under the fixed sentence as the screen's main button, the download icon in its circle", () => {
    show(done);
    drawRestored();
    const note = q('.reveal-status__note')!;
    const button = download()!;
    expect(note.nextElementSibling).toBe(button);
    expect(button.className).toBe('look-main look-size-compact');
    expect(button.querySelector('.look-main__circle path')!.getAttribute('d')).toBe(DOWNLOAD_PATH);
  });

  // download-check-one (UIUX-export-READY.md, "After Download is pressed"): the one change on screen is the circle's
  // arrow turned to a check (downloadCheck.test.tsx)
  it("saves the export route's zip through the browser's own download, and changes nothing on screen but its circle's icon", () => {
    const sha = calibrated().sourceAsset!.sha256;
    const saved: Array<{ href: string; download: string; inPage: boolean }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push({ href: this.getAttribute('href')!, download: this.getAttribute('download')!, inPage: document.body.contains(this) });
    });
    show(done);
    const before = container.innerHTML;
    act(() => download()!.click());
    expect(saved).toEqual([{ href: `/api/media/${sha}/variants/${succeeded.variantId}/export`, download: '', inPage: true }]);
    expect(document.querySelectorAll('a[download]')).toHaveLength(0);
    expect(container.innerHTML).toBe(before.replace(DOWNLOAD_PATH, CHECK_PATH));
    vi.restoreAllMocks();
  });

  it('is offered only on a ready restoration: not while asking, working, stopped, or with Original pixels pressed', () => {
    show({ phase: 'idle' });
    expect(download()).toBeUndefined();
    show({ phase: 'working', job: still(1) });
    expect(download()).toBeUndefined();
    show({ phase: 'stopped', job: { ...still(1, 'failed'), finishedAtUTC: '2026-11-18T10:00:00Z', error: 'internal' } as UploadJob, sentence: 'The restoration stopped on an internal error.', subline: null, canTryAgain: true } as Restoration);
    expect(download()).toBeUndefined();
    show(done, { originalPixels: true });
    expect(download()).toBeUndefined();
  });

  it('is offered on the no-match reveal too, under its sentence', () => {
    show(done, { session: poseSession({ ...sample('horizon_predicted_only') } as ObservationSolution) });
    drawRestored();
    expect(q('.reveal-status.is-unmatched .reveal-status__note')!.nextElementSibling).toBe(download()!);
  });

  // download-at-once (VIDEO's break on main 8985b91ed, 2 Dec): pressed the moment it stood after a fresh restore,
  // Download saved nothing, because the sentence came with the restored picture's first drawn frame above it and moved
  // it 53 px down under the press (.units/download-at-once). The sentence's room is kept, unseen, from the moment the
  // compare stands, so Download stands where it stays and the sentence comes into that room
  for (const [where, session] of [
    ['a matched photo', calibrated],
    ['the no-match reveal', () => poseSession({ ...sample('horizon_predicted_only') } as ObservationSolution)],
  ] as const) {
    it(`stands where it stays on ${where}: the sentence's room kept unseen above it until the restored picture is drawn`, () => {
      show(done, { session: session() });
      const status = q('.reveal-status')!;
      const button = download()!;
      const at = [...status.children].indexOf(button);
      const room = q('.reveal-status__room')!;
      expect(q('.reveal-status__note')).toBeNull();
      expect(room.getAttribute('aria-hidden')).toBe('true');
      expect(room.textContent).toBe("Restored from the original's own pixels with deterministic filters. Nothing was generated.");
      expect(room.querySelector('.look-i')).not.toBeNull();
      expect(room.nextElementSibling).toBe(button);
      drawRestored();
      expect(q('.reveal-status__room')).toBeNull();
      // A new element, so the sentence words in as it mounts (motion.css), as before
      expect(room.isConnected).toBe(false);
      expect(q('.reveal-status__note')!.nextElementSibling).toBe(button);
      // The same button in the same place: never put back, never moved down a row
      expect(download()).toBe(button);
      expect([...status.children].indexOf(button)).toBe(at);
    });
  }

  it('keeps no room where no restored picture is drawn: with Original pixels pressed, or none to draw', () => {
    show(done, { originalPixels: true });
    expect(q('.reveal-status__room')).toBeNull();
    show({ ...done, noCopy: true } as Restoration);
    expect(q('[data-testid="restore-compare"]')).toBeNull();
    expect(download()).toBeDefined();
    expect(q('.reveal-status__room')).toBeNull();
    expect(q('.reveal-status__note')).toBeNull();
  });
});

// restorewhy-warns-1 (UIUX/built-main-76ae.md Drift 2; refusedwrap-1's 24 px precedence): while restoring is shown on
// the laptop and .reveal-status__warns comes within 24 px of .restore-why, .reveal-status__warns gives way while keeping
// the heading, actions, and any Predicted tag in view, and returns as soon as there is 24 px of room or restoring ends.
describe('the no-match warnings list gives way to .restore-why within 24 px on the laptop (restorewhy-warns-1)', () => {
  const box = (left: number, top: number, right: number, bottom: number) =>
    ({ left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top, toJSON: () => ({}) }) as DOMRect;

  it('hides .reveal-status__warns when within 24 px of .restore-why while restoring, keeps lead and tag visible, and restores at 24 px or idle', () => {
    const baseUnmatched = sample('horizon_predicted_only');
    const fourWarnings = [
      'A possible match was found, but the stars held back to check it did not land where it put them, so it was not kept.',
      "This photo's sky is so close to black that its faintest noise is cut off, so some of the points counted may be that noise, not stars.",
      'The sky is not lined up over the picture: the Moon was not more than 5 degrees above the horizon.',
      'The Sun was about 36 degrees below the horizon: night, by the USNO definitions (more than 18 degrees below), when scattered sunlight is fainter than starlight.',
    ];
    const session = poseSession({ ...baseUnmatched, poseEstimate: undefined, warnings: fourWarnings } as ObservationSolution);
    const refusedJob = { ...still(2, 'failed'), state: 'rejected', finishedAtUTC: still(2).startedAtUTC } as UploadJob;
    const stoppedC36: Restoration = {
      phase: 'stopped',
      job: refusedJob,
      sentence: "This photo's sky is so close to black that its faintest noise is cut off, so it was not restored.",
      subline: 'Your photo is unchanged.',
      canTryAgain: false,
    };

    const geometry = { warnsBottom: 585, whyLeft: 36, whyRight: 336, whyTop: 521 };
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('reveal-status__warns')) return box(36, 301, 336, geometry.warnsBottom);
      if (this.classList.contains('restore-why')) return box(geometry.whyLeft, geometry.whyTop, geometry.whyRight, 638);
      return box(0, 0, 0, 0);
    });

    const warnsShown = () => {
      const el = q('.reveal-status__warns') as HTMLElement | null;
      return el !== null && el.style.visibility !== 'hidden';
    };

    try {
      // Overlapping (585 vs 521, as on rp-b-06 at 1440x900): warnings give way, while lead and .restore-why stay visible
      show(stoppedC36, { session });
      // card-notes-two: the warnings opened, as a person opens them, so the list is there to give way
      act(() => (q('[data-testid="status-notes-caret"]') as HTMLButtonElement).click());
      expect(warnsShown()).toBe(false);
      expect((q('.reveal-status__lead') as HTMLElement).style.visibility).toBe('');
      expect(q('.restore-why p')!.textContent).toContain('so close to black');

      // Exact 24 px gap (497 + 24 === 521): warnings return
      geometry.warnsBottom = 497;
      act(() => window.dispatchEvent(new Event('resize')));
      expect(warnsShown()).toBe(true);

      // 23 px gap (498 + 24 > 521): warnings give way again
      geometry.warnsBottom = 498;
      act(() => window.dispatchEvent(new Event('resize')));
      expect(warnsShown()).toBe(false);

      // Horizontally disjoint: warnings stay visible
      geometry.whyLeft = 400;
      geometry.whyRight = 700;
      act(() => window.dispatchEvent(new Event('resize')));
      expect(warnsShown()).toBe(true);

      // Back in the same column, idle (not restoring): warnings stay visible
      geometry.whyLeft = 36;
      geometry.whyRight = 336;
      geometry.warnsBottom = 585;
      show({ phase: 'idle' }, { session, onRestore: () => {} });
      expect(warnsShown()).toBe(true);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
