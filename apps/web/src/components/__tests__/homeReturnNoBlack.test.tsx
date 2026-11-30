// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IngestReceipt, ObservationSolution, SolveJob } from '@albedian/contracts';
import { HOME_SCREEN } from './homeEntry.js';
import { HOME_BACKDROP } from '../homeBackdrop.js';

// home-return-no-black-one (LEAD ANSWER 30 Nov 05:02, on MOTION's walk of main c875489c2): pressing the home on the
// reveal put the home on screen before its Milky Way was decoded, so one near-black frame stood between them (luma 6.2
// and 7.5 of 255 on the laptop, both motions). A press back to the home now waits for the panorama's decode, the screen
// left standing until then.

vi.mock('../../spatial/SparkPortalRenderer.js', () => ({
  SparkPortalRenderer: class {
    setObserverCoordinates() {}
    clearObserverCoordinates() {}
    setShowcaseMode() {}
    transitionToShowcaseScene() {}
    showSkyView() {}
    setDrawing() {}
    holdClock() {}
    nudgeMovement() {}
    nudgeLook() {}
    dragLook() {}
    zoomByWheel() {}
    resize() {}
    dispose() {}
    getRenderLayers() {
      return null;
    }
    getCameraSkyPose() {
      return null;
    }
  },
}));
vi.mock('../../audio/ObservatoryAudioEngine.js', () => ({
  observatoryAudio: { toggle: vi.fn(() => false), setMasterVolume: vi.fn(), setScaleRegime: vi.fn(), playDetentClick: vi.fn() },
}));
vi.mock('../../audio/SkyAudioFeed.js', () => ({ skyAudio: { follow: vi.fn(), setEvidenceClass: vi.fn() } }));
vi.mock('../../components/CoalescingBar.js', () => ({ CoalescingBar: () => null }));

const { App } = await import('../../App.js');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const here = path.dirname(fileURLToPath(import.meta.url));
const sha256 = 'e'.repeat(64);
const assetId = `src_${sha256.slice(0, 16)}`;
const solutionId = `sol_${sha256.slice(0, 16)}`;
const receipt: IngestReceipt = {
  sourceAsset: {
    id: assetId,
    title: 'night.jpg',
    mediaKind: 'image',
    sha256,
    uri: `/api/ingest/${sha256}/original`,
    byteSize: 2_382_523,
    mimeType: 'image/jpeg',
    width: 4032,
    height: 3024,
    durationMs: 0,
    videoCodec: 'mjpeg',
    audioStreams: [],
    privacyClass: 'private',
    immutable: true,
  },
  hints: {},
  alreadyStored: false,
};
const succeeded: SolveJob = {
  id: `job_${sha256.slice(0, 16)}`,
  sourceAssetSha256: sha256,
  state: 'succeeded',
  createdAtUTC: '2026-01-19T05:31:00Z',
  startedAtUTC: '2026-01-19T05:31:01Z',
  finishedAtUTC: '2026-01-19T05:31:02Z',
  stages: [{ stage: 'store', unit: 'bytes', done: 2_382_523, total: 2_382_523 }],
  solutionId,
};
const samples = JSON.parse(fs.readFileSync(path.resolve(here, '../../../../../tests/fixtures/python_contract_solutions.json'), 'utf8')) as Record<string, ObservationSolution>;
const base = samples['plate_calibrated']!;
const solution: ObservationSolution = {
  ...base,
  id: solutionId,
  sourceAssetId: assetId,
  sourceSha256: sha256,
  findings: base.findings.map((f) => ({
    ...f,
    observationSolutionId: solutionId,
    sourceDetection: f.sourceDetection ? { ...f.sourceDetection, assetId } : undefined,
    evidence: { ...f.evidence, sourceAssetSha256: sha256, wcsSolutionId: solutionId },
  })),
};

let container: HTMLDivElement;
let root: Root;
/** Every image decode asked for, by its address, each held until the test ends or fails it. */
let decodes: Array<{ src: string; end: () => void; fail: () => void }>;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:chosen-1', configurable: true, writable: true });
  decodes = [];
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (URL as unknown as Record<string, unknown>).createObjectURL;
  delete (HTMLImageElement.prototype as unknown as Record<string, unknown>).decode;
});

/** jsdom's Image has no decode of its own: from here on each is held until the test ends or fails it. */
function holdDecodes() {
  Object.defineProperty(HTMLImageElement.prototype, 'decode', {
    configurable: true,
    value(this: HTMLImageElement) {
      return new Promise<void>((resolve, reject) => decodes.push({ src: this.src, end: () => resolve(), fail: () => reject(new Error('EncodingError')) }));
    },
  });
}
const panorama = () => {
  const found = decodes.filter((d) => d.src.endsWith(HOME_BACKDROP.url));
  if (found.length !== 1) throw new Error(`expected one decode of the home's panorama, found ${found.length}: ${decodes.map((d) => d.src).join(', ')}`);
  return found[0]!;
};

const q = (selector: string) => container.querySelector(selector);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const never = () => new Promise<Response>(() => {});
const WORKING = '[data-testid="working-screen"]';
const REVEAL = '[data-testid="reveal-photo"]';

/** The app on a server answering the upload, the solve and the solution from the given queues. */
async function renderApp(routes: { ingest: Array<() => Promise<Response>>; solve?: Array<() => Promise<Response>>; solution?: Array<() => Promise<Response>> }) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/media/discover') return json({ items: [] });
      if (url === '/api/samples') return json({ detail: 'not found' }, 404);
      if (url.endsWith('/variants')) return json({ variants: [] });
      const queue = url === '/api/ingest' ? routes.ingest : url.endsWith('/solve?wait=false') ? routes.solve : url.endsWith('/solution') ? routes.solution : undefined;
      const next = queue?.shift();
      if (!next) throw new Error(`no answer planned for ${url}`);
      return next();
    })
  );
  await act(async () => {
    root.render(createElement(App));
  });
}
function chooseOnHome() {
  const file = new File([new Uint8Array(4)], 'night.jpg', { type: 'image/jpeg' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new Uint8Array(4).buffer });
  const input = container.querySelector<HTMLInputElement>('[data-testid="home-file-input"]')!;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  act(() => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
async function waitUntil(check: () => void) {
  for (let waited = 0; ; waited += 10) {
    await act(async () => await new Promise((r) => setTimeout(r, 10)));
    try {
      return check();
    } catch (error) {
      if (waited >= 2000) throw error;
    }
  }
}
const press = (selector: string) => act(() => (q(selector) as HTMLButtonElement).click());
const settle = () => act(async () => await new Promise((r) => setTimeout(r, 10)));

describe('home-return-no-black-one: back to the home once its Milky Way is decoded', () => {
  it('keeps the reveal on screen after the home is pressed until the panorama is decoded, then shows the home', async () => {
    await renderApp({ ingest: [async () => json(receipt, 201)], solve: [async () => json(succeeded, 201)], solution: [async () => json(solution)] });
    chooseOnHome();
    await waitUntil(() => expect(q('[data-testid="reveal-home"]')).not.toBeNull());
    holdDecodes();
    press('[data-testid="reveal-home"]');
    await settle();
    expect(q(REVEAL)).not.toBeNull();
    expect(q(HOME_SCREEN)).toBeNull();
    await act(async () => panorama().end());
    expect(q(HOME_SCREEN)).not.toBeNull();
    expect(q(REVEAL)).toBeNull();
  });

  it('keeps the working screen after its home is pressed until the panorama is decoded', async () => {
    await renderApp({ ingest: [never] });
    chooseOnHome();
    expect(q(WORKING)).not.toBeNull();
    holdDecodes();
    press('[data-testid="working-home"]');
    await settle();
    expect(q(WORKING)).not.toBeNull();
    expect(q(HOME_SCREEN)).toBeNull();
    await act(async () => panorama().end());
    expect(q(HOME_SCREEN)).not.toBeNull();
    expect(q(WORKING)).toBeNull();
  });

  it('still comes home when the panorama cannot be decoded', async () => {
    await renderApp({ ingest: [never] });
    chooseOnHome();
    holdDecodes();
    press('[data-testid="working-home"]');
    await settle();
    await act(async () => panorama().fail());
    expect(q(HOME_SCREEN)).not.toBeNull();
  });

  it('comes home at once where the browser has no decode, as before', async () => {
    await renderApp({ ingest: [never] });
    chooseOnHome();
    press('[data-testid="working-home"]');
    expect(q(HOME_SCREEN)).not.toBeNull();
    expect(q(WORKING)).toBeNull();
  });

  it('brings the home back at once with a refusal, the working screen gone with it', async () => {
    await renderApp({ ingest: [async () => json({ detail: 'not a JPEG, PNG, TIFF, HEIC, QuickTime or MP4 file' }, 415)] });
    holdDecodes();
    chooseOnHome();
    await act(async () => decodes.find((d) => d.src === 'blob:chosen-1')?.end());
    await waitUntil(() => expect(q('.home-refusal__reason')).not.toBeNull());
    expect(q(WORKING)).toBeNull();
    expect(decodes.filter((d) => d.src.endsWith(HOME_BACKDROP.url))).toEqual([]);
  });
});
