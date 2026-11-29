// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement, type CSSProperties } from 'react';
import fc from 'fast-check';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONVERTED_DISCLOSURES, DISCLOSURES, UploadJobSchema, orientedSize, type DisplayOrientation, type SourceAsset, type UploadJob } from '@albedian/contracts';
import {
  copyUndrawable,
  drawnPhotoOf,
  exactDisplayCopy,
  originalUndrawable,
  resetDrawnPhotos,
  turnedImageStyle,
  useDrawnPhoto,
  type DrawnPhoto,
} from '../drawnPhoto.js';
import { sourcePhotoDisplayRect, sourcePixelToViewport } from '../../components/sourcePhotoRect.js';

// heic-display-one (UIUX-stagewords-READY.md 1a and 1b, ruled yes at 08:00 on 29 Nov; LEAD ANSWER 16:31): a still the
// browser cannot decode is drawn from the service's exact display copy; where there is none, 1b's sentence stands

const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../tests/fixtures');
const media = JSON.parse(fs.readFileSync(path.join(fixtures, 'media_contract.json'), 'utf8')) as {
  valid: { MediaVariant: Array<Record<string, unknown>> };
};
const template = media.valid.MediaVariant.find((v) => v.kind === 'display_copy')!;
const sha = String(template.sourceSha256);
const vid = String(template.id);
const TURNED: DisplayOrientation = { quarterTurnsClockwise: 1, mirrored: false };

const asset = (over: Partial<SourceAsset> = {}): SourceAsset =>
  ({
    id: `src_${sha.slice(0, 16)}`,
    sha256: sha,
    uri: `/api/ingest/${sha}/original`,
    mediaKind: 'image',
    mimeType: 'image/heic',
    width: 3024,
    height: 4032,
    displayOrientation: TURNED,
    ...over,
  }) as SourceAsset;

// The display copy's job records, made from the job contract's own restoration records (tests/fixtures/job_contract.json)
// with the display copy's kind, request and stages; the first case below holds each to the contract
const jobs = (JSON.parse(fs.readFileSync(path.join(fixtures, 'job_contract.json'), 'utf8')) as { valid: UploadJob[] }).valid;
const JOB_ID = 'job_0000000000000000000000d1';
const COPY_STAGES = [
  { stage: 'decode', unit: 'frames', done: 1, total: 1 },
  { stage: 'encode', unit: 'frames', done: 1, total: 1 },
  { stage: 'write', unit: 'bytes', done: 100, total: 100 },
  { stage: 'verify', unit: 'frames', done: 1, total: 1 },
];
function job(state: UploadJob['state'], extra: Record<string, unknown> = {}): UploadJob {
  if (state === 'running') {
    const { cancelRequestedAtUTC: _c, ...running } = structuredClone(jobs.find((j) => j.kind === 'display_copy' && j.state === 'running')!);
    return { ...running, id: JOB_ID, sourceAssetSha256: sha, ...extra } as UploadJob;
  }
  const from = structuredClone(jobs.find((j) => j.kind === 'restoration' && j.state === state && !('cancelRequestedAtUTC' in j))!);
  const stages = state === 'failed' ? COPY_STAGES.slice(0, 1) : COPY_STAGES;
  return { ...from, id: JOB_ID, sourceAssetSha256: sha, kind: 'display_copy', request: { kind: 'display_copy' }, stages, ...extra } as UploadJob;
}

type Answer = { status: number; body: unknown };
let answers: Record<string, Answer>;
let calls: Array<{ url: string; method: string; body: string | undefined }>;

function stubServer(over: Record<string, Answer> = {}) {
  answers = {
    [`POST /api/media/${sha}/restore`]: { status: 202, body: job('running') },
    [`GET /api/ingest/jobs/${JOB_ID}`]: { status: 200, body: job('succeeded', { variantId: vid }) },
    [`GET /api/media/${sha}/variants/${vid}`]: { status: 200, body: { variant: template, graph: {}, attempt: {} } },
    ...over,
  };
}

beforeEach(() => {
  resetDrawnPhotos();
  stubServer();
  calls = [];
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });
    const answer = answers[`${method} ${url}`];
    if (!answer) return new Response(JSON.stringify({ detail: 'not found' }), { status: 404 });
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'content-type': 'application/json' } });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Lets the resolver's requests and its one poll of the job run to their end. */
async function settle() {
  for (let i = 0; i < 5; i++) {
    await vi.advanceTimersByTimeAsync(1000);
  }
}

describe('the drawn photo (heic-display-one)', () => {
  it('holds its job records to the job contract', () => {
    for (const record of [job('running'), job('succeeded', { variantId: vid }), job('failed', { error: 'The file could not be decoded.' }), job('rejected')]) {
      expect(UploadJobSchema.safeParse(record).error?.issues ?? []).toEqual([]);
    }
  });

  it('draws the original, and asks for nothing, while the browser decodes it', async () => {
    expect(drawnPhotoOf(asset())).toEqual({ kind: 'original' });
    await settle();
    expect(calls).toEqual([]);
  });

  it('asks for the display copy once the decode fails, black meanwhile, then draws the copy turned as the original is', async () => {
    originalUndrawable(asset());
    expect(drawnPhotoOf(asset())).toEqual({ kind: 'waiting' });
    // A second view failing on the same photo, and the same photo by its other address, ask for nothing more
    originalUndrawable(asset({ uri: 'blob:local' }));
    await settle();
    expect(calls.filter((c) => c.method === 'POST')).toEqual([{ url: `/api/media/${sha}/restore`, method: 'POST', body: '{"kind":"display_copy"}' }]);
    expect(drawnPhotoOf(asset())).toEqual({ kind: 'copy', src: `/api/media/${sha}/variants/${vid}/file`, orientation: TURNED });
    expect(drawnPhotoOf(asset({ uri: 'blob:local' }))).toEqual(drawnPhotoOf(asset()));
  });

  it('takes the asset unturned when it names no turn, as the copy then names none', async () => {
    const { displayOrientation: _, ...unturned } = template;
    stubServer({ [`GET /api/media/${sha}/variants/${vid}`]: { status: 200, body: { variant: unturned } } });
    const still = asset({ displayOrientation: undefined });
    originalUndrawable(still);
    await settle();
    expect(drawnPhotoOf(still)).toEqual({ kind: 'copy', src: `/api/media/${sha}/variants/${vid}/file`, orientation: { quarterTurnsClockwise: 0, mirrored: false } });
  });

  it('leaves a clip to its own path: no copy is asked for', async () => {
    const clip = asset({ mediaKind: 'video', mimeType: 'video/quicktime' });
    originalUndrawable(clip);
    await settle();
    expect(calls).toEqual([]);
    expect(drawnPhotoOf(clip)).toEqual({ kind: 'original' });
  });

  it.each([
    ['the job failed', { [`GET /api/ingest/jobs/${JOB_ID}`]: { status: 200, body: job('failed', { error: 'The file could not be decoded.' }) } }],
    ['the job was rejected', { [`GET /api/ingest/jobs/${JOB_ID}`]: { status: 200, body: job('rejected') } }],
    ['the start was refused', { [`POST /api/media/${sha}/restore`]: { status: 422, body: { detail: 'no' } } }],
    ['the variant cannot be read', { [`GET /api/media/${sha}/variants/${vid}`]: { status: 500, body: { detail: 'no' } } }],
  ])('says 1b\'s sentence where no copy comes: %s', async (_name, over) => {
    stubServer(over as Record<string, Answer>);
    originalUndrawable(asset());
    await settle();
    expect(drawnPhotoOf(asset())).toEqual({ kind: 'none' });
  });

  it("says 1b's sentence when the copy itself cannot be drawn", async () => {
    originalUndrawable(asset());
    await settle();
    copyUndrawable(asset());
    expect(drawnPhotoOf(asset())).toEqual({ kind: 'none' });
  });

  it('says 1b\'s sentence when no answer comes at all', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    originalUndrawable(asset());
    await settle();
    expect(drawnPhotoOf(asset())).toEqual({ kind: 'none' });
  });

  it('tells each view as it changes', async () => {
    const seen: DrawnPhoto[] = [];
    const Probe = () => {
      seen.push(useDrawnPhoto(asset()));
      return null;
    };
    const host = document.createElement('div');
    const root: Root = createRoot(host);
    act(() => root.render(createElement(Probe)));
    act(() => originalUndrawable(asset()));
    await act(async () => {
      await settle();
    });
    expect(seen.map((s) => s.kind)).toEqual(['original', 'waiting', 'copy']);
    act(() => root.unmount());
  });
});

describe("1a's rule: only an exact display copy of this photo is drawn", () => {
  const still = asset();
  it('takes the copy of this photo, of its size and turn, re-encoded without loss', () => {
    expect(exactDisplayCopy(template, still)?.id).toBe(vid);
  });
  it.each([
    // A whole record of another photo, so only the rule's own hash check can refuse it
    ['another photo', { sourceSha256: 'a'.repeat(64), sourceAssetId: `src_${'a'.repeat(16)}`, uri: `/api/media/${'a'.repeat(64)}/variants/${vid}/file` }],
    ['a restoration', { kind: 'restoration', disclosure: DISCLOSURES.restoration }],
    ['a converted copy', { disclosure: CONVERTED_DISCLOSURES[0] }],
    ['another width', { width: 3023 }],
    ['another height', { height: 4031 }],
    ['another turn', { displayOrientation: { quarterTurnsClockwise: 3, mirrored: false } }],
    ['a mirrored turn', { displayOrientation: { quarterTurnsClockwise: 1, mirrored: true } }],
    ['no turn where the photo has one', { displayOrientation: undefined }],
    ['a record the contract refuses', { mimeType: 'image/heic' }],
  ])('refuses %s', (_name, over) => {
    expect(exactDisplayCopy({ ...template, ...over }, still)).toBeNull();
  });
  it('refuses a copy kept without a profile nothing could read', () => {
    const colour = template.colour as { assumptions: Array<Record<string, string>> } & Record<string, unknown>;
    const unread = {
      ...colour,
      transfer: 'srgb',
      primaries: 'bt709',
      assumptions: [
        { field: 'transfer', assumed: 'srgb', reason: "The file's ICC profile could not be read, so sRGB is assumed." },
        { field: 'primaries', assumed: 'bt709', reason: "The file's ICC profile could not be read, so sRGB is assumed." },
      ],
    };
    expect(exactDisplayCopy({ ...template, colour: { ...colour, transfer: 'srgb', primaries: 'bt709' } }, still)?.id).toBe(vid);
    expect(exactDisplayCopy({ ...template, colour: unread }, still)).toBeNull();
  });
});

describe('the copy turned into the upright box', () => {
  const box = { leftPx: 10, topPx: 20, widthPx: 300, heightPx: 400 };
  it('fills the box unturned with no transform', () => {
    expect(turnedImageStyle(box, { quarterTurnsClockwise: 0, mirrored: false })).toMatchObject({
      left: '10px', top: '20px', width: '300px', height: '400px', transform: undefined, imageOrientation: 'none',
    });
  });
  it('lays a quarter-turned copy on its side, centred, so once turned it fills the box', () => {
    expect(turnedImageStyle(box, TURNED)).toMatchObject({
      left: '-40px', top: '70px', width: '400px', height: '300px', transform: 'rotate(90deg)', imageOrientation: 'none',
    });
    expect(turnedImageStyle(box, { quarterTurnsClockwise: 3, mirrored: true })).toMatchObject({ transform: 'rotate(270deg) scaleX(-1)', width: '400px' });
    expect(turnedImageStyle(box, { quarterTurnsClockwise: 2, mirrored: false })).toMatchObject({ transform: 'rotate(180deg)', width: '300px', left: '10px' });
  });
});

describe('every mark on the same pixel of the turned copy as of the original', () => {
  const SEED = process.env.ALBEDIAN_FC_SEED ? Number(process.env.ALBEDIAN_FC_SEED) : undefined;
  const px = (value: unknown) => Number(String(value).replace('px', ''));
  /** Where a stored pixel's centre of the copy lands once the browser applies the style's box and transform. */
  function drawnAt(style: CSSProperties, storedW: number, storedH: number, x: number, y: number) {
    const left = px(style.left);
    const top = px(style.top);
    const w = px(style.width);
    const h = px(style.height);
    // The element's own point, from its centre (CSS turns about the centre by default)
    let dx = ((x + 0.5) / storedW) * w - w / 2;
    let dy = ((y + 0.5) / storedH) * h - h / 2;
    // transform: rotate(a) scaleX(-1) applies the scale to the point first, then the turn (y runs down the page)
    const transform = String(style.transform ?? '');
    if (transform.includes('scaleX(-1)')) dx = -dx;
    const turns = Number(/rotate\((\d+)deg\)/.exec(transform)?.[1] ?? 0) / 90;
    for (let i = 0; i < turns; i++) [dx, dy] = [-dy, dx];
    return { xPx: left + w / 2 + dx, yPx: top + h / 2 + dy };
  }
  it('holds for every turn and mirror, every size and pixel', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 3 }),
        fc.boolean(),
        fc.integer({ min: 2, max: 6000 }),
        fc.integer({ min: 2, max: 6000 }),
        fc.double({ min: 0, max: 0.999, noNaN: true }),
        fc.double({ min: 0, max: 0.999, noNaN: true }),
        fc.integer({ min: 200, max: 2000 }),
        fc.integer({ min: 200, max: 2000 }),
        (q, mirrored, w, h, fx, fy, viewW, viewH) => {
          const orientation = { quarterTurnsClockwise: q as 0 | 1 | 2 | 3, mirrored };
          const x = Math.floor(fx * w);
          const y = Math.floor(fy * h);
          const shown = orientedSize(w, h, orientation);
          const rect = sourcePhotoDisplayRect(shown.widthPx, shown.heightPx, viewW, viewH);
          const mark = sourcePixelToViewport(x, y, w, h, viewW, viewH, undefined, orientation);
          const at = drawnAt(turnedImageStyle(rect, orientation), w, h, x, y);
          expect(at.xPx).toBeCloseTo(mark.xPx, 6);
          expect(at.yPx).toBeCloseTo(mark.yPx, 6);
        }
      ),
      { seed: SEED, numRuns: 400 }
    );
  });
});

describe('the original stays the source of every solve, download and size line', () => {
  it('leaves the photo as it is: the copy is only a picture the views draw', async () => {
    const still = Object.freeze(asset()) as SourceAsset;
    const before = JSON.stringify(still);
    originalUndrawable(still);
    await settle();
    expect(drawnPhotoOf(still).kind).toBe('copy');
    expect(JSON.stringify(still)).toBe(before);
  });

  it('is read only by the views that draw the photo: never by the session, its variants, voice or a download', () => {
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
    const roots = ['apps/web/src', 'packages'].map((p) => path.join(repo, p));
    const importers: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'node_modules' && entry.name !== '__tests__' && entry.name !== 'dist') walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name) && /from '[^']*drawnPhoto(\.js)?'/.test(fs.readFileSync(full, 'utf8'))) {
          importers.push(path.relative(repo, full));
        }
      }
    };
    roots.forEach(walk);
    expect(importers.sort()).toEqual([
      'apps/web/src/components/CelestialTargetCard.tsx',
      'apps/web/src/components/SourcePhotoStage.tsx',
      'apps/web/src/reveal/RevealPhoto.tsx',
      'apps/web/src/spatial/flight/ConeLayer.tsx',
    ]);
  });
});
