// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UploadJob } from '@albedian/contracts';
import { RestorePhoneWait, RestoreSteps } from '../RestoreParts.js';

// phone-clip-row-one (UIUX-clipphone-row-READY.md, ruling FOUR; LEAD 13:31 on 1 Dec): a clip's steps work at the same
// time and its decode spans almost the whole job, so the phone's one row, the first step at work, read "Opened 28 of 328"
// with no count moving for 13 to 43 s while Restoring was at 11 of 328, unseen (RESTORE-CLIP-clip-walk-NOTE.md, B2).
// As amended by the lead at 13:58 on RESTORE-CLIP's measure: the row is Restoring while it is at work, since it counts
// each frame as a worker finishes it while Opened and Encoding move in the pool's runs of 48 (longest still 12 s on the
// walk's record against 97 s for the furthest step and 38 s for the first), else the furthest step at work; each step
// with its own count, bar and stood-still seconds; it never steps back; a still and the laptop's rows are as before.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Stage = UploadJob['stages'][number];
const frames = (stage: string, done: number, total: number | null): Stage => ({ stage, unit: 'frames', done, total }) as Stage;
const bytes = (done: number): Stage => ({ stage: 'write', unit: 'bytes', done, total: null }) as Stage;
const job = (stages: Stage[], state: UploadJob['state'] = 'running', id = 'job_5a4b3c2d1e0f9a8b7c6d7e6f'): UploadJob =>
  ({ id, kind: 'restoration', state, stages }) as unknown as UploadJob;
// The walk's 4K clip at 375 px, its job's own record at 12:53:47 while the row read "Opened 28 of 328"
const walk4k = (opened = 28, restored = 11) =>
  job([frames('decode', opened, 328), frames('measure', 8, 8), frames('restore', restored, 328), frames('encode', 0, 328)]);
// The walk's public 1080p clip on the laptop, record by record as its rows read them (328 frames)
const clip1080 = (decode: number, restore: number, encode: number) =>
  [frames('decode', decode, 328), frames('measure', 8, 8), frames('restore', restore, 328), frames('encode', encode, 328)];
const WALK: UploadJob[] = [
  job([]),
  job([frames('measure', 7, 8)]),
  job([frames('measure', 8, 8), frames('decode', 0, 328), frames('restore', 0, 328), frames('encode', 0, 328)]),
  job(clip1080(21, 0, 0)),
  job(clip1080(52, 6, 0)),
  job(clip1080(52, 42, 0)),
  job(clip1080(100, 60, 48)),
  job(clip1080(148, 103, 96)),
  job(clip1080(328, 310, 288)),
  job(clip1080(328, 328, 320)),
  job([...clip1080(328, 328, 328), bytes(29_400_965)]),
  job([...clip1080(328, 328, 328), bytes(29_400_965), frames('verify', 96, 328)]),
];

describe("the phone's one row while a clip restores", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  const draw = (j: UploadJob) => act(() => root.render(createElement(RestorePhoneWait, { job: j, onCancel: () => {}, clip: true })));
  const shown = () => {
    const row = container.querySelector('.work-phone-row');
    return row === null
      ? null
      : {
          word: row.querySelector('b')!.textContent,
          value: row.querySelector('.work-phone-row__v')?.textContent ?? null,
          since: row.querySelector('.work-phone-row__since')?.textContent ?? null,
          bar: (row.querySelector('.work-phone-row__bar b') as HTMLElement | null)?.style.width ?? null,
        };
  };

  it("shows Restoring's own count and bar where the first step at work read Opened 28 of 328", () => {
    draw(walk4k());
    expect(shown()).toEqual({ word: 'Restoring', value: '11 of 328', since: null, bar: '3.354%' });
    expect(container.querySelectorAll('.work-phone-row')).toHaveLength(1);
  });

  it('shows Restoring while it is at work, though Encoding is further on, as the count that moves frame by frame', () => {
    draw(job(clip1080(100, 60, 48)));
    expect(shown()).toEqual({ word: 'Restoring', value: '60 of 328', since: null, bar: '18.293%' });
    // The 1080p walk's end: Restoring 319 while Encoding stood at 288 for 97 s waiting on the last run
    draw(job(clip1080(328, 319, 288)));
    expect(shown()).toEqual({ word: 'Restoring', value: '319 of 328', since: null, bar: '97.256%' });
  });

  it('shows the furthest step at work once Restoring is not at work', () => {
    // Restoring done, Encoding's last run being written
    draw(job(clip1080(328, 328, 320)));
    expect(shown()).toEqual({ word: 'Encoding', value: '320 of 328', since: null, bar: '97.561%' });
    // Of two steps at work with Restoring done, the further: Encoding before Saving's bytes, Saving shown
    draw(job([...clip1080(328, 328, 320), bytes(1_000_000)]));
    expect(shown()!.word).toBe('Saving');
  });

  it('never steps back once a later step has shown, through the walk record by record', () => {
    const words: string[] = [];
    for (const record of WALK) {
      draw(record);
      words.push(`${shown()!.word} ${shown()!.value}`);
      act(() => vi.advanceTimersByTime(1_000));
    }
    expect(words).toEqual([
      'Opened 0 s',
      'Measured 7 of 8',
      'Opened 0 of 328',
      'Opened 21 of 328',
      'Restoring 6 of 328',
      'Restoring 42 of 328',
      'Restoring 60 of 328',
      'Restoring 103 of 328',
      'Restoring 310 of 328',
      'Encoding 320 of 328',
      'Saving 29.4 MB',
      'Checking 96 of 328',
    ]);
  });

  it("puts the stood-still seconds beside the shown step's count, timed from that step's start, while Opened moves", () => {
    draw(walk4k(28, 11));
    for (let second = 1; second <= 12; second += 1) {
      act(() => vi.advanceTimersByTime(1_000));
      draw(walk4k(28 + second, 11));
    }
    expect(shown()).toEqual({ word: 'Restoring', value: '11 of 328', since: '12 s', bar: '3.354%' });
    // Once there, the seconds stay beside the count for the rest of that step when it moves again, as on the laptop
    act(() => vi.advanceTimersByTime(1_000));
    draw(walk4k(41, 12));
    expect(shown()).toEqual({ word: 'Restoring', value: '12 of 328', since: '13 s', bar: '3.659%' });
  });

  it("keeps a still's row as before, the one step in hand", () => {
    const still = job([frames('decode', 1, 1), frames('measure', 1, 1), frames('restore', 0, 1)]);
    draw(still);
    expect(shown()!.word).toBe('Restoring');
    expect(container.querySelectorAll('.work-phone-row')).toHaveLength(1);
  });

  it("keeps Queued as before", () => {
    draw(job([], 'queued'));
    expect(shown()!.word).toBe('Queued');
  });

  it("keeps the laptop's rows as before: every step at work drawn as being worked", () => {
    act(() => root.render(createElement(RestoreSteps, { job: walk4k() })));
    const now = [...container.querySelectorAll('.work-step.is-now')].map((step) => step.querySelector('.work-step__word')!.textContent);
    expect(now).toEqual(['Opened', 'Restoring']);
  });
});
