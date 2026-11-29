import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act } from 'react';
import { vi } from 'vitest';
import type { DisplayOrientation, SourceAsset } from '@albedian/contracts';
import { originalUndrawable, resetDrawnPhotos } from '../drawnPhoto.js';

/**
 * heic-display-one, for the views' tests: the service's answers for one photo's display copy (the media and job
 * contracts' own fixture records, made this photo's), and the copy made as a view's failed decode asks for it.
 */
const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../tests/fixtures');
const media = JSON.parse(fs.readFileSync(path.join(fixtures, 'media_contract.json'), 'utf8')) as { valid: { MediaVariant: Array<Record<string, unknown>> } };
const jobs = (JSON.parse(fs.readFileSync(path.join(fixtures, 'job_contract.json'), 'utf8')) as { valid: Array<Record<string, unknown>> }).valid;

/** Makes the display copy of `asset` as the page would once a view fails to decode it; resolves with the copy's address. */
export async function madeDisplayCopy(asset: SourceAsset): Promise<string> {
  resetDrawnPhotos();
  const sha = asset.sha256;
  const template = media.valid.MediaVariant.find((v) => v.kind === 'display_copy')!;
  const id = String(template.id);
  const copy = {
    ...template,
    sourceSha256: sha,
    sourceAssetId: `src_${sha.slice(0, 16)}`,
    uri: `/api/media/${sha}/variants/${id}/file`,
    width: asset.width,
    height: asset.height,
    displayOrientation: asset.displayOrientation as DisplayOrientation | undefined,
  };
  if (copy.displayOrientation === undefined) delete (copy as Record<string, unknown>).displayOrientation;
  const { cancelRequestedAtUTC: _c, ...running } = structuredClone(jobs.find((j) => j.kind === 'display_copy' && j.state === 'running')!);
  const done = {
    ...structuredClone(jobs.find((j) => j.kind === 'restoration' && j.state === 'succeeded')!),
    id: running.id,
    sourceAssetSha256: sha,
    kind: 'display_copy',
    request: { kind: 'display_copy' },
    stages: [
      { stage: 'decode', unit: 'frames', done: 1, total: 1 },
      { stage: 'encode', unit: 'frames', done: 1, total: 1 },
      { stage: 'write', unit: 'bytes', done: 100, total: 100 },
      { stage: 'verify', unit: 'frames', done: 1, total: 1 },
    ],
    variantId: id,
  };
  const answers: Record<string, unknown> = {
    [`POST /api/media/${sha}/restore`]: { ...running, sourceAssetSha256: sha },
    [`GET /api/ingest/jobs/${String(running.id)}`]: done,
    [`GET /api/media/${sha}/variants/${id}`]: { variant: copy },
  };
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = answers[`${init?.method ?? 'GET'} ${url}`];
    return new Response(JSON.stringify(body ?? { detail: 'not found' }), { status: body ? 200 : 404 });
  });
  try {
    act(() => originalUndrawable(asset));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
  return `/api/media/${sha}/variants/${id}/file`;
}
