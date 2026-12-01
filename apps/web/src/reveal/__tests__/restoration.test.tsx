// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAILURE_SENTENCES, INTERRUPTED_SENTENCE, type UploadJob } from '@albedian/contracts';
import { CLIP_UNCHANGED, UNCHANGED, preRestorationRefusalsOf, refusalSentence, restorationOf, useRestoration, type Restoration } from '../restoration.js';
import { NOTES, NOTE_LITTLE_GRAIN_PHOTO } from '@albedian/contracts';
import { readRestorations, readStandingRefusal } from '../../services/apiClient.js';

// What the restoration shows, from its job's own record (UIUX-restoration-READY.md, D10): the job's steps while it
// works, the compare once it succeeded, and why it stopped; canceled and interrupted as D2 says (INTERIM).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const fixtures = path.resolve(__dirname, '../../../../../tests/fixtures');
const jobs = (JSON.parse(fs.readFileSync(path.join(fixtures, 'job_contract.json'), 'utf8')) as { valid: UploadJob[] }).valid;
const restoration = (state: UploadJob['state']) => structuredClone(jobs.find((job) => job.kind === 'restoration' && job.state === state)!);
const succeeded = restoration('succeeded');
const sha256 = succeeded.sourceAssetSha256;
const running: UploadJob = (() => {
  const { finishedAtUTC: _f, attemptId: _a, variantId: _v, ...rest } = succeeded;
  return { ...rest, state: 'running', stages: succeeded.stages.slice(0, 2) } as UploadJob;
})();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('restorationOf: a job record to what the screen shows', () => {
  it('works while queued or running, compares once succeeded with its variant file, and says why it stopped', () => {
    expect(restorationOf(running, sha256)).toEqual({ phase: 'working', job: running });
    expect(restorationOf(succeeded, sha256)).toEqual({
      phase: 'done',
      job: succeeded,
      variantUrl: `/api/media/${sha256}/variants/${succeeded.variantId}/file`,
      orientation: { quarterTurnsClockwise: 0, mirrored: false },
    });
    expect(restorationOf(restoration('canceled'), sha256)).toMatchObject({ phase: 'stopped', sentence: 'Canceled' });
    expect(restorationOf(restoration('interrupted'), sha256)).toMatchObject({ phase: 'stopped', sentence: INTERRUPTED_SENTENCE });
    expect(restorationOf(restoration('failed'), sha256)).toMatchObject({ phase: 'stopped', sentence: restoration('failed').error });
    // Refused: its sentence comes from the attempt (read after), the photo unchanged, and no Try again
    expect(restorationOf(restoration('rejected'), sha256)).toMatchObject({ phase: 'stopped', sentence: null, subline: 'Your photo is unchanged.', canTryAgain: false });
    expect(restorationOf(restoration('rejected'), sha256, 'video')).toMatchObject({ phase: 'stopped', sentence: null, subline: 'Your clip is unchanged.', canTryAgain: false });
    expect(restorationOf(restoration('failed'), sha256)).toMatchObject({ canTryAgain: true, subline: null });
  });

  it('treats deterministic pre-restoration refusals in FAILURE_SENTENCES ending ", so it was not restored." as refusals, with no Try again', () => {
    const failed = restoration('failed');
    const preRefusals = FAILURE_SENTENCES.filter((s) => s.endsWith(', so it was not restored.'));
    expect(preRefusals).toEqual([
      "Your photo's colour profile cannot be carried into a restored copy, so it was not restored.",
      "This photo's sky is so close to black that its faintest noise is cut off, so it was not restored.",
      "This clip's sky is so close to black that its faintest noise is cut off, so it was not restored.",
    ]);
    for (const sentence of preRefusals) {
      expect(restorationOf({ ...failed, error: sentence }, sha256)).toEqual({
        phase: 'stopped',
        job: { ...failed, error: sentence },
        sentence,
        subline: 'Your photo is unchanged.',
        canTryAgain: false,
      });
      expect(restorationOf({ ...failed, error: sentence }, sha256, 'video')).toEqual({
        phase: 'stopped',
        job: { ...failed, error: sentence },
        sentence,
        subline: 'Your clip is unchanged.',
        canTryAgain: false,
      });
    }
    for (const sentence of FAILURE_SENTENCES.filter((s) => !s.endsWith(', so it was not restored.') && !s.includes('{'))) {
      expect(restorationOf({ ...failed, error: sentence }, sha256)).toMatchObject({
        phase: 'stopped',
        sentence,
        subline: null,
        canTryAgain: true,
      });
    }
    // Only sentences in FAILURE_SENTENCES count; an interrupted job never counts even if its error text matches
    expect(restorationOf({ ...failed, error: 'Not in contract, so it was not restored.' }, sha256)).toMatchObject({
      phase: 'stopped',
      subline: null,
      canTryAgain: true,
    });
    expect(restorationOf({ ...restoration('interrupted'), error: preRefusals[0]! }, sha256)).toMatchObject({
      phase: 'stopped',
      subline: null,
      canTryAgain: true,
    });
    // C36 (UIUX-nearblackrestore-READY.md) enters the set automatically once nearblack-0 lands in FAILURE_SENTENCES
    const c36 = "This photo's sky is so close to black that its faintest noise is cut off, so it was not restored.";
    expect(preRestorationRefusalsOf([...FAILURE_SENTENCES, c36]).has(c36)).toBe(true);
    expect(UNCHANGED).toBe('Your photo is unchanged.');
    expect(CLIP_UNCHANGED).toBe('Your clip is unchanged.');
  });
});

describe('refusalSentence: one plain sentence per refusal reason (UIUX-restore-stop-QUESTION.md, decided by the lead 06:11)', () => {
  it('words each reason, counting the points of light from the gate, one point singular, naming a clip on video', () => {
    // restore-refusal-true-one (UIUX's ruling of 08:34 on 1 Dec, the addition at the foot of UIUX-restore-stop-READY.md):
    // "did not match", the gate's own reason, true of a point whose light the restore made and of one whose light it took
    expect(refusalSentence('unconfirmed_points', 3)).toBe('The restoration did not match your photo at 3 points of light, so it was not kept.');
    expect(refusalSentence('unconfirmed_points', 1)).toBe('The restoration did not match your photo at 1 point of light, so it was not kept.');
    expect(refusalSentence('unconfirmed_points', 3, 'image')).toBe('The restoration did not match your photo at 3 points of light, so it was not kept.');
    expect(refusalSentence('unconfirmed_points', 3, 'video')).toBe('The restoration did not match your clip at 3 points of light, so it was not kept.');
    expect(refusalSentence('unconfirmed_points', 1, 'video')).toBe('The restoration did not match your clip at 1 point of light, so it was not kept.');
    expect(refusalSentence('unconfirmed_points', 102, 'image')).toBe('The restoration did not match your photo at 102 points of light, so it was not kept.');
    expect(refusalSentence('star_flux_changed', null)).toBe('The restoration changed how bright a star is, so it was not kept.');
    expect(refusalSentence('star_flux_changed', null, 'video')).toBe('The restoration changed how bright a star is, so it was not kept.');
    expect(refusalSentence('frame_times_differ', null)).toBe("The restored clip's frame times did not match your clip's, so it was not kept.");
    expect(refusalSentence('audio_differs', null)).toBe("The restored clip's sound did not match your clip's, so it was not kept.");
    expect(refusalSentence('copy_differs', null)).toBe("The copy did not match your photo's pixels exactly, so it was not kept.");
    expect(refusalSentence('copy_differs', null, 'image')).toBe("The copy did not match your photo's pixels exactly, so it was not kept.");
    expect(refusalSentence('copy_differs', null, 'video')).toBe("The copy did not match your clip's pixels exactly, so it was not kept.");
  });

  it('never shows a reason code as words: a reason it does not know, or a count it lacks, gives no sentence', () => {
    expect(refusalSentence('something_new', null)).toBeNull();
    expect(refusalSentence('unconfirmed_points', null)).toBeNull();
    expect(refusalSentence('unconfirmed_points', null, 'video')).toBeNull();
  });

  it('never says the restoration showed light that is not in the photo: a refused point may be light it took (RESTORE-PHOTO walk, 1 Dec)', () => {
    for (const kind of [undefined, 'image', 'video'] as const) {
      for (const count of [1, 2, 3, 24, 102]) {
        const sentence = refusalSentence('unconfirmed_points', count, kind)!;
        expect(sentence).not.toMatch(/showed|not in your/);
        expect(sentence).toMatch(/^The restoration did not match your (photo|clip) at \d+ points? of light, so it was not kept\.$/);
      }
    }
  });
});

describe('useRestoration', () => {
  let container: HTMLDivElement;
  let root: Root;
  let latest: ReturnType<typeof useRestoration>;
  const Probe = ({ sha, mediaKind }: { sha: string | null; mediaKind?: 'image' | 'video' }) => {
    latest = useRestoration(sha, { pollMs: 0, mediaKind });
    return null;
  };
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });
  const phase = (): Restoration['phase'] => latest.restoration.phase;
  /** Waits until the hook's state passes `check`, failing after two seconds with the phase it stood in. */
  const until = async (check: () => boolean) => {
    for (let waited = 0; !check(); waited += 10) {
      if (waited >= 2000) throw new Error(`the restoration stood at ${phase()}`);
      await act(async () => await new Promise((r) => setTimeout(r, 10)));
    }
  };

  it('is idle, then starts, works with each record, and compares once the job succeeds, turned as its variant record says', async () => {
    const answers = [json(running, 202), json(running), json(succeeded), json({ variant: { displayOrientation: { quarterTurnsClockwise: 1, mirrored: false } } })];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answers.shift()!);
    act(() => root.render(createElement(Probe, { sha: sha256 })));
    expect(phase()).toBe('idle');
    act(() => latest.start());
    await until(() => phase() === 'done');
    expect(phase()).toBe('done');
    expect(latest.restoration.phase === 'done' && latest.restoration.variantUrl).toBe(`/api/media/${sha256}/variants/${succeeded.variantId}/file`);
    expect(latest.restoration.phase === 'done' && latest.restoration.orientation).toEqual({ quarterTurnsClockwise: 1, mirrored: false });
  });

  it("compares a restored clip from its playback copy when the copy's route serves it, else from its file (clip-display-copy)", async () => {
    // Each case its own copy's address: a copy served once is kept as served for the page's life
    const copyUri = (n: number) => `/api/media/${sha256}/variants/var_${String(n).padStart(16, '0')}/playback`;
    for (const [status, n, shown] of [[206, 1, copyUri(1)], [404, 2, `/api/media/${sha256}/variants/${succeeded.variantId}/file`]] as const) {
      const copy = { uri: copyUri(n), sha256: 'a'.repeat(64), byteSize: 7206845, mimeType: 'video/mp4', codecs: 'avc1.640028', minPsnrDb: 48.83 };
      const answers = [json(running, 202), json(succeeded), json({ variant: { playbackCopy: copy } })];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
        String(input) === copy.uri ? new Response(status === 206 ? 'x' : '{}', { status, headers: { 'content-type': status === 206 ? 'video/mp4' : 'application/json' } }) : answers.shift()!
      );
      act(() => root.render(createElement(Probe, { sha: sha256, mediaKind: 'video' })));
      act(() => latest.start());
      await until(() => phase() === 'done');
      expect(latest.restoration.phase === 'done' && latest.restoration.variantUrl).toBe(shown);
      vi.restoreAllMocks();
    }
  });

  it("stops with the server's own sentence when the start is refused", async () => {
    // A new answer each time: the visit's read of the listing takes one first (refused-on-visit-one)
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ detail: 'Restoring a clip is not built yet.' }, 501));
    act(() => root.render(createElement(Probe, { sha: sha256 })));
    act(() => latest.start());
    await until(() => phase() === 'stopped');
    expect(latest.restoration).toEqual({ phase: 'stopped', job: null, sentence: 'Restoring a clip is not built yet.', subline: null, canTryAgain: true });
  });

  it('cancels the job it follows with one POST, and ends as the record says', async () => {
    const calls: string[] = [];
    let canceled = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.endsWith('/restore')) return json(running, 202);
      if (url.endsWith('/cancel')) {
        canceled = true;
        return json({ ...running, cancelRequestedAtUTC: running.startedAtUTC }, 202);
      }
      return json(canceled ? restoration('canceled') : running);
    });
    act(() => root.render(createElement(Probe, { sha: sha256 })));
    act(() => latest.start());
    await until(() => latest.restoration.phase === 'working' && latest.restoration.job !== null);
    expect(phase()).toBe('working');
    await act(async () => {
      await latest.cancel();
    });
    await until(() => phase() === 'stopped');
    expect(calls).toContain(`POST /api/ingest/jobs/${running.id}/cancel`);
    expect(latest.restoration).toMatchObject({ phase: 'stopped', sentence: 'Canceled' });
  });

  it("reads a refused job's attempt for its reason and count, and says it without flashing an empty stopped alert first, the photo unchanged, with no Try again", async () => {
    const refused = restoration('rejected');
    const calls: string[] = [];
    const seenStoppedSentences: Array<string | null> = [];
    let releaseVariants!: () => void;
    const gateHold = new Promise<void>((resolve) => {
      releaseVariants = resolve;
    });
    const WatchProbe = ({ sha }: { sha: string }) => {
      latest = useRestoration(sha, { pollMs: 0 });
      if (latest.restoration.phase === 'stopped') {
        seenStoppedSentences.push(latest.restoration.sentence);
      }
      return null;
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/restore')) return json(running, 202);
      if (url.endsWith('/variants')) {
        await gateHold;
        return json({
          variants: [],
          attempts: [{ id: refused.attemptId, status: 'rejected', rejection: 'unconfirmed_points', gate: { unconfirmedPointCount: 2, passed: false } }],
        });
      }
      return json(refused);
    });
    act(() => root.render(createElement(WatchProbe, { sha: sha256 })));
    act(() => latest.start());
    // The visit's own read of the listing comes first (refused-on-visit-one); the job's end reads it again
    await until(() => calls.filter((call) => call === `/api/media/${sha256}/variants`).length === 2);
    expect(phase()).toBe('working');
    expect(seenStoppedSentences).toEqual([]);
    act(() => releaseVariants());
    await until(() => phase() === 'stopped');
    expect(seenStoppedSentences).toEqual(['The restoration did not match your photo at 2 points of light, so it was not kept.']);
    expect(latest.restoration).toMatchObject({
      phase: 'stopped',
      sentence: 'The restoration did not match your photo at 2 points of light, so it was not kept.',
      subline: 'Your photo is unchanged.',
      canTryAgain: false,
    });

    // When /variants cannot be read or holds an unknown rejection code, the job still settles to stopped (refused) with sentence: null
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/restore')) return json(running, 202);
      if (url.endsWith('/variants')) return new Response('unavailable', { status: 503 });
      return json(refused);
    });
    act(() => root.render(createElement(Probe, { sha: 'c'.repeat(64) })));
    act(() => latest.start());
    await until(() => phase() === 'stopped');
    expect(latest.restoration).toEqual({
      phase: 'stopped',
      job: refused,
      sentence: null,
      subline: 'Your photo is unchanged.',
      canTryAgain: false,
    });
  });

  it('stops with no Try again and the upload unchanged when a job fails with a pre-restoration refusal, naming a clip on video', async () => {
    const profileNotCarried = FAILURE_SENTENCES.find((s) => s.endsWith(', so it was not restored.'))!;
    const preRefused = { ...restoration('failed'), error: profileNotCarried };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => (String(input).endsWith('/restore') ? json(running, 202) : json(preRefused)));
    act(() => root.render(createElement(Probe, { sha: sha256 })));
    act(() => latest.start());
    await until(() => phase() === 'stopped');
    expect(latest.restoration).toEqual({
      phase: 'stopped',
      job: preRefused,
      sentence: profileNotCarried,
      subline: 'Your photo is unchanged.',
      canTryAgain: false,
    });

    // On a video, both a gate refusal and a pre-restoration refusal say "Your clip is unchanged."
    const gateRefused = restoration('rejected');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/restore')) return json(gateRefused, 200);
      if (url.endsWith('/variants')) {
        return json({
          variants: [],
          attempts: [{ id: gateRefused.attemptId, status: 'rejected', rejection: 'frame_times_differ' }],
        });
      }
      return json(gateRefused);
    });
    act(() => root.render(createElement(Probe, { sha: 'a'.repeat(64), mediaKind: 'video' })));
    act(() => latest.start());
    await until(() => phase() === 'stopped' && latest.restoration.phase === 'stopped' && latest.restoration.sentence !== null);
    expect(latest.restoration).toEqual({
      phase: 'stopped',
      job: gateRefused,
      sentence: "The restored clip's frame times did not match your clip's, so it was not kept.",
      subline: 'Your clip is unchanged.',
      canTryAgain: false,
    });

    // On a video, unconfirmed_points and copy_differs also say "your clip" / "your clip's"
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/restore')) return json(gateRefused, 200);
      if (url.endsWith('/variants')) {
        return json({
          variants: [],
          attempts: [{ id: gateRefused.attemptId, status: 'rejected', rejection: 'unconfirmed_points', gate: { unconfirmedPointCount: 2, passed: false } }],
        });
      }
      return json(gateRefused);
    });
    act(() => root.render(createElement(Probe, { sha: 'b'.repeat(64), mediaKind: 'video' })));
    act(() => latest.start());
    await until(() => phase() === 'stopped' && latest.restoration.phase === 'stopped' && latest.restoration.sentence !== null);
    expect(latest.restoration).toEqual({
      phase: 'stopped',
      job: gateRefused,
      sentence: 'The restoration did not match your clip at 2 points of light, so it was not kept.',
      subline: 'Your clip is unchanged.',
      canTryAgain: false,
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/restore')) return json(gateRefused, 200);
      if (url.endsWith('/variants')) {
        return json({
          variants: [],
          attempts: [{ id: gateRefused.attemptId, status: 'rejected', rejection: 'copy_differs' }],
        });
      }
      return json(gateRefused);
    });
    act(() => root.render(createElement(Probe, { sha: 'c'.repeat(64), mediaKind: 'video' })));
    act(() => latest.start());
    await until(() => phase() === 'stopped' && latest.restoration.phase === 'stopped' && latest.restoration.sentence !== null);
    expect(latest.restoration).toEqual({
      phase: 'stopped',
      job: gateRefused,
      sentence: "The copy did not match your clip's pixels exactly, so it was not kept.",
      subline: 'Your clip is unchanged.',
      canTryAgain: false,
    });
  });

  it("keeps a photo restoration's little-grain note from its attempt as it finishes, and no note none (little-grain-note-one)", async () => {
    const finish = async (sha: string, shown: unknown) => {
      const answers = [json(running, 202), json(succeeded), json(shown)];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answers.shift()!);
      act(() => root.render(createElement(Probe, { sha, mediaKind: 'image' })));
      act(() => latest.start());
      await until(() => phase() === 'done');
      const done = latest.restoration.phase === 'done' ? latest.restoration : null;
      vi.restoreAllMocks();
      return done?.littleGrain === true;
    };
    expect(await finish('5'.repeat(64), { variant: {}, attempt: { measured: { notes: [NOTE_LITTLE_GRAIN_PHOTO] } } })).toBe(true);
    expect(await finish('6'.repeat(64), { variant: {}, attempt: { measured: { notes: [] } } })).toBe(false);
  });

  it('marks a clip just restored with no copy served and no note as waiting for its copy at first need, and only that (T19)', async () => {
    // AUDIT-C's T19 on playback-firstneed-web: before the versions list is read, the restoration itself says the clip
    // is not to be drawn yet (the lead's 22:19 ruling); a still, or a clip whose record notes no copy, is not marked so
    const finish = async (sha: string, mediaKind: 'image' | 'video' | undefined, shown: unknown) => {
      const answers = [json(running, 202), json(succeeded), json(shown)];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answers.shift()!);
      act(() => root.render(createElement(Probe, { sha, mediaKind })));
      act(() => latest.start());
      await until(() => phase() === 'done');
      const done = latest.restoration.phase === 'done' ? latest.restoration : null;
      vi.restoreAllMocks();
      return { firstNeed: done?.firstNeed === true, noCopy: done?.noCopy === true };
    };
    const bare = { variant: {}, attempt: { measured: { notes: [] } } };
    expect(await finish('1'.repeat(64), 'video', bare)).toEqual({ firstNeed: true, noCopy: false });
    expect(await finish('2'.repeat(64), 'video', { variant: {}, attempt: { measured: { notes: [NOTES[8]] } } })).toEqual({ firstNeed: false, noCopy: true });
    expect(await finish('3'.repeat(64), 'image', bare)).toEqual({ firstNeed: false, noCopy: false });
    expect(await finish('4'.repeat(64), undefined, bare)).toEqual({ firstNeed: false, noCopy: false });
  });

  it('forgets everything, and stops following, when the photo changes', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => (String(input).endsWith('/restore') ? json(running, 202) : json(running)));
    act(() => root.render(createElement(Probe, { sha: sha256 })));
    act(() => latest.start());
    await until(() => latest.restoration.phase === 'working' && latest.restoration.job !== null);
    expect(phase()).toBe('working');
    act(() => root.render(createElement(Probe, { sha: 'f'.repeat(64) })));
    expect(phase()).toBe('idle');
    // Nothing comes back: an absence has no state to wait on, so the old job's next reads are given time; a slower
    // machine only shortens what this sees, so it cannot fail for load
    await act(async () => await new Promise((r) => setTimeout(r, 20)));
    expect(phase()).toBe('idle');
  });
});

describe('useRestoration on a later visit: the refusal that stands (refused-on-visit-one, the lead ruled (a) at 08:45 on 1 Dec)', () => {
  let container: HTMLDivElement;
  let root: Root;
  let latest: ReturnType<typeof useRestoration>;
  const Probe = ({ sha, mediaKind }: { sha: string | null; mediaKind?: 'image' | 'video' }) => {
    latest = useRestoration(sha, { pollMs: 0, mediaKind });
    return null;
  };
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });
  const phase = (): Restoration['phase'] => latest.restoration.phase;
  const settle = async () => {
    for (let i = 0; i < 5; i += 1) await act(async () => await new Promise((r) => setTimeout(r, 10)));
  };
  const until = async (check: () => boolean) => {
    for (let waited = 0; !check(); waited += 10) {
      if (waited >= 2000) throw new Error(`the restoration stood at ${phase()}`);
      await act(async () => await new Promise((r) => setTimeout(r, 10)));
    }
  };
  const refusedJob = restoration('rejected');
  const attempt = { id: refusedJob.attemptId, jobId: refusedJob.id, status: 'rejected', rejection: 'unconfirmed_points', gate: { unconfirmedPointCount: 3, passed: false } };
  /** The variants route and the job route as the server answers them, with what each call asked; POST /restore is never wanted. */
  const serve = (listing: Record<string, unknown>, job: unknown = refusedJob, jobStatus = 200) => {
    const calls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.endsWith('/variants')) return json(listing);
      if (url.includes('/api/ingest/jobs/')) return json(job, jobStatus);
      return json({ detail: 'not served in this test' }, 500);
    });
    return calls;
  };
  const standing = { variants: [], attempts: [attempt], standingRefusal: { attemptId: attempt.id } };

  it("shows the stored refusal at once in the job's-end words, the photo unchanged, with its job's rows and no Try again, and starts nothing", async () => {
    const calls = serve(standing);
    act(() => root.render(createElement(Probe, { sha: sha256 })));
    await until(() => phase() === 'stopped');
    expect(latest.restoration).toEqual({
      phase: 'stopped',
      job: refusedJob,
      sentence: 'The restoration did not match your photo at 3 points of light, so it was not kept.',
      subline: 'Your photo is unchanged.',
      canTryAgain: false,
    });
    expect(calls.filter((call) => call.startsWith('POST'))).toEqual([]);
    expect(calls).toEqual([`GET /api/media/${sha256}/variants`, `GET /api/ingest/jobs/${refusedJob.id}`]);
  });

  it('names a clip as a clip', async () => {
    serve(standing);
    act(() => root.render(createElement(Probe, { sha: sha256, mediaKind: 'video' })));
    await until(() => phase() === 'stopped');
    expect(latest.restoration).toMatchObject({
      sentence: 'The restoration did not match your clip at 3 points of light, so it was not kept.',
      subline: 'Your clip is unchanged.',
      canTryAgain: false,
    });
  });

  it('stays idle, Restore offered as today, where no refusal stands or what it names cannot be read whole', async () => {
    const cases: Array<[string, Record<string, unknown>, unknown, number]> = [
      ['no refusal stands (an older revision, a newer ready one, none at all)', { variants: [], attempts: [attempt] }, refusedJob, 200],
      ['the key names an attempt not listed', { variants: [], attempts: [], standingRefusal: { attemptId: attempt.id } }, refusedJob, 200],
      ['the key is not the contract', { variants: [], attempts: [attempt], standingRefusal: { attemptId: 'var_7e6f5a4b3c2d1e0f' } }, refusedJob, 200],
      ['the key carries more than the contract', { ...standing, standingRefusal: { attemptId: attempt.id, rejection: 'unconfirmed_points' } }, refusedJob, 200],
      ['the attempt says no reason', { ...standing, attempts: [{ ...attempt, rejection: undefined }] }, refusedJob, 200],
      ['its job cannot be read', standing, { detail: 'no job' }, 404],
      ['its job is not that refusal', standing, { ...refusedJob, attemptId: 'att_0000000000000001' }, 200],
      ['its job did not end refused', standing, succeeded, 200],
    ];
    for (const [why, listing, job, status] of cases) {
      serve(listing, job, status);
      act(() => root.render(createElement(Probe, { sha: sha256 })));
      await settle();
      expect(phase(), why).toBe('idle');
      act(() => root.render(createElement(Probe, { sha: null })));
      vi.restoreAllMocks();
    }
  });

  // refused-on-visit-two (LEAD ANSWER to EXPORT 12:56 on 1 Dec, RESTORE-CLIP's walk B1): a measured refusal ends its job
  // failed with its own sentence and a kept failed attempt; the route names that attempt, and the visit shows it as the
  // job's end does, for a photo and for a clip
  const measured = [...preRestorationRefusalsOf()];
  const clipBlack = measured.find((s) => s.startsWith("This clip's"))!;
  const failedJob = (error: string): UploadJob => {
    const { attemptId: _a, ...rest } = restoration('failed');
    return { ...rest, request: { kind: 'restoration' }, error } as UploadJob;
  };
  const failedAttempt = (job: UploadJob, reason = job.error) => ({ id: 'att_5e5e5e5e5e5e5e5e', jobId: job.id, status: 'failed', failureReason: reason });
  const failedStanding = (job: UploadJob, attempt = failedAttempt(job)) => ({ variants: [], attempts: [attempt], standingRefusal: { attemptId: attempt.id } });

  it("shows a measured refusal that stands in its own words, the photo or the clip unchanged, with its job's rows and no Try again, and starts nothing", async () => {
    expect(measured).toHaveLength(3);
    for (const sentence of measured) {
      const mediaKind = sentence.startsWith("This clip's") ? 'video' : 'image';
      const job = failedJob(sentence);
      const calls = serve(failedStanding(job), job);
      act(() => root.render(createElement(Probe, { sha: sha256, mediaKind })));
      await until(() => phase() === 'stopped');
      expect(latest.restoration, sentence).toEqual({
        phase: 'stopped',
        job,
        sentence,
        subline: mediaKind === 'video' ? 'Your clip is unchanged.' : 'Your photo is unchanged.',
        canTryAgain: false,
      });
      expect(calls).toEqual([`GET /api/media/${sha256}/variants`, `GET /api/ingest/jobs/${job.id}`]);
      act(() => root.render(createElement(Probe, { sha: null })));
      vi.restoreAllMocks();
    }
  });

  it('shows a measured refusal whose job names its own attempt alike', async () => {
    const job = { ...failedJob(clipBlack), attemptId: 'att_5e5e5e5e5e5e5e5e' } as UploadJob;
    serve(failedStanding(job), job);
    act(() => root.render(createElement(Probe, { sha: sha256, mediaKind: 'video' })));
    await until(() => phase() === 'stopped');
    expect(latest.restoration).toMatchObject({ sentence: clipBlack, subline: 'Your clip is unchanged.', canTryAgain: false });
  });

  it('stays idle, Restore offered, where a failed job named is not that measured refusal', async () => {
    const job = failedJob(clipBlack);
    const timeLimit = 'The restoration stopped at its time limit.';
    const cases: Array<[string, Record<string, unknown>, unknown]> = [
      ['the job failed with no measured refusal', failedStanding(failedJob(timeLimit)), failedJob(timeLimit)],
      ['the attempt says another sentence', failedStanding(job, failedAttempt(job, measured[0])), job],
      ['the attempt is another job\'s', failedStanding(job, { ...failedAttempt(job), jobId: running.id.replace(/.$/, (c) => (c === '0' ? '1' : '0')) }), job],
      ['the attempt did not fail', failedStanding(job, { ...failedAttempt(job), status: 'ready' }), job],
      ['the job names another attempt', failedStanding(job), { ...job, attemptId: 'att_0000000000000001' }],
      ['the job did not end failed', failedStanding(job), { ...job, state: 'interrupted' }],
    ];
    for (const [why, listing, served] of cases) {
      serve(listing, served);
      act(() => root.render(createElement(Probe, { sha: sha256, mediaKind: 'video' })));
      await settle();
      expect(phase(), why).toBe('idle');
      act(() => root.render(createElement(Probe, { sha: null })));
      vi.restoreAllMocks();
    }
  });

  it('reads a measured refusal only from a job that ended failed with the attempt\'s own sentence', async () => {
    const job = failedJob(clipBlack);
    serve(failedStanding(job), job);
    expect(await readStandingRefusal(sha256)).toEqual({ job, rejection: null, unconfirmedPointCount: null });
    vi.restoreAllMocks();
    await act(async () => await new Promise((r) => setTimeout(r, 5)));
    // A job the server stopped, its attempt kept with the same sentence: not a failed ending, so none is read
    const interrupted = { ...restoration('interrupted'), request: { kind: 'restoration' } } as UploadJob;
    serve(failedStanding(interrupted), interrupted);
    expect(await readStandingRefusal(sha256)).toBeNull();
  });

  it("asks the listing once for the readers of one task, again in a later task, and a request that never answers holds up no later read", async () => {
    const asked: string[] = [];
    let hang = true;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      asked.push(String(input));
      if (hang) return new Promise<Response>(() => {});
      return json({ variants: [], attempts: [] });
    });
    const sha = '9'.repeat(64);
    void readRestorations(sha).catch(() => {});
    void readStandingRefusal(sha);
    expect(asked).toEqual([`/api/media/${sha}/variants`]);
    await act(async () => await new Promise((r) => setTimeout(r, 5)));
    hang = false;
    expect(await readRestorations(sha)).toEqual([]);
    expect(await readStandingRefusal(sha)).toBeNull();
    expect(asked).toEqual([`/api/media/${sha}/variants`, `/api/media/${sha}/variants`, `/api/media/${sha}/variants`]);
  });

  it('never covers what was asked meanwhile, nor shows an earlier photo\'s refusal on the next one', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The fixture's refused and running jobs share one id: the refusal here is an earlier job's, with its own
    const earlier = { ...refusedJob, id: refusedJob.id.replace(/.$/, (c) => (c === '0' ? '1' : '0')) };
    const earlierStanding = { ...standing, attempts: [{ ...attempt, jobId: earlier.id }] };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/variants')) {
        await held;
        return json(earlierStanding);
      }
      if (url.endsWith('/restore')) return json(running, 202);
      if (url.endsWith(earlier.id)) return json(earlier);
      // The restoration asked for stays at work: its follow is never answered, so nothing but the visit could move it
      return new Promise<Response>(() => {});
    });
    act(() => root.render(createElement(Probe, { sha: sha256 })));
    act(() => latest.start());
    await until(() => phase() === 'working');
    release();
    await settle();
    expect(phase()).toBe('working');
    act(() => root.unmount());

    let releaseNext!: () => void;
    const heldNext = new Promise<void>((resolve) => {
      releaseNext = resolve;
    });
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith(`/api/media/${sha256}/variants`)) {
        await heldNext;
        return json(standing);
      }
      if (url.endsWith('/variants')) return json({ variants: [], attempts: [] });
      return json(refusedJob);
    });
    root = createRoot(container);
    act(() => root.render(createElement(Probe, { sha: sha256 })));
    act(() => root.render(createElement(Probe, { sha: 'f'.repeat(64) })));
    releaseNext();
    await settle();
    expect(phase()).toBe('idle');
  });
});
