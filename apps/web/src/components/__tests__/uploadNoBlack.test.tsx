// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOME_SCREEN } from './homeEntry.js';

// upload-no-black-one (LEAD ANSWER 30 Nov 05:02, on MOTION's walk of main c875489c2): choosing a photo on the home left
// it at once for the working screen's black, which stood alone until the photo was decoded and framed in (every pixel
// under luma 8 for 0.3 s on the laptop, in both motions). The home now stays until the chosen photo is decoded, as a
// sample's press waits for its own; the upload itself is sent at the choice.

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

const WORKING = '[data-testid="working-screen"]';
const REFUSAL = 'not a JPEG, PNG, TIFF, HEIC, QuickTime or MP4 file';

let container: HTMLDivElement;
let root: Root;
/** Every photo decode asked for, by the address it decodes, each held until the test ends it. */
let decodes: Array<{ src: string; end: () => void; fail: () => void }>;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  let made = 0;
  Object.defineProperty(URL, 'createObjectURL', { value: () => `blob:chosen-${++made}`, configurable: true, writable: true });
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

/** jsdom's Image has no decode of its own: this one holds each until the test ends or fails it. */
function holdDecodes() {
  Object.defineProperty(HTMLImageElement.prototype, 'decode', {
    configurable: true,
    value(this: HTMLImageElement) {
      return new Promise<void>((resolve, reject) => decodes.push({ src: this.src, end: () => resolve(), fail: () => reject(new Error('EncodingError')) }));
    },
  });
}
const decodeOf = (src: string) => {
  const found = decodes.find((d) => d.src === src);
  if (!found) throw new Error(`no decode asked for ${src} among ${decodes.map((d) => d.src).join(', ')}`);
  return found;
};

const q = (selector: string) => container.querySelector(selector);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const never = () => new Promise<Response>(() => {});

/** The app on a server whose answers to the upload come from the given queue, in order; returns the calls made. */
async function renderApp(ingest: Array<() => Promise<Response>>) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/media/discover') return json({ items: [] });
      if (url === '/api/samples') return json({ detail: 'not found' }, 404);
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      const next = url === '/api/ingest' ? ingest.shift() : undefined;
      if (!next) throw new Error(`no answer planned for ${url}`);
      return next();
    })
  );
  await act(async () => {
    root.render(createElement(App));
  });
  return calls;
}
function fileOf(name: string, type: string, bytes: number): File {
  const file = new File([new Uint8Array(bytes)], name, { type });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new Uint8Array(bytes).buffer });
  return file;
}
function chooseOnHome(file: File) {
  const input = container.querySelector<HTMLInputElement>('[data-testid="home-file-input"]')!;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  act(() => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
const settle = () => act(async () => await new Promise((r) => setTimeout(r, 10)));
const homeShown = () => q(HOME_SCREEN) !== null && q(WORKING) === null && q('.work-backdrop') === null;
const workingShown = () => q(HOME_SCREEN) === null && q(WORKING) !== null;

describe('upload-no-black-one: the home stays until the chosen photo is decoded', () => {
  it('keeps the home over the chosen photo until its decode ends, the upload already sent, then shows the working screen', async () => {
    holdDecodes();
    const calls = await renderApp([never]);
    chooseOnHome(fileOf('night.jpg', 'image/jpeg', 4));
    await settle();
    expect(homeShown()).toBe(true);
    expect(calls).toContain('POST /api/ingest');
    await act(async () => decodeOf('blob:chosen-1').end());
    expect(workingShown()).toBe(true);
    expect(q('.work-size')!.textContent).toBe('0.000004 MB');
  });

  it('leaves the home when the photo cannot be decoded, as the working screen shows what the browser can', async () => {
    holdDecodes();
    await renderApp([never]);
    chooseOnHome(fileOf('night.heic', 'image/heic', 4));
    await settle();
    expect(homeShown()).toBe(true);
    await act(async () => decodeOf('blob:chosen-1').fail());
    expect(workingShown()).toBe(true);
  });

  it('leaves the home for the photo chosen last: an earlier choice\'s decode ending changes nothing', async () => {
    holdDecodes();
    await renderApp([never, never]);
    chooseOnHome(fileOf('first.jpg', 'image/jpeg', 4));
    chooseOnHome(fileOf('second.jpg', 'image/jpeg', 8));
    await settle();
    await act(async () => decodeOf('blob:chosen-1').end());
    expect(homeShown()).toBe(true);
    await act(async () => decodeOf('blob:chosen-2').end());
    expect(workingShown()).toBe(true);
    expect(q('.work-size')!.textContent).toBe('0.000008 MB');
  });

  it('keeps the home with its refusal when the server refuses the photo before its decode ends', async () => {
    holdDecodes();
    await renderApp([async () => json({ detail: REFUSAL }, 415)]);
    chooseOnHome(fileOf('night.jpg', 'image/jpeg', 4));
    await settle();
    expect(q('.home-refusal__reason')!.textContent).toBe('Not a JPEG, PNG, TIFF, HEIC, QuickTime or MP4 file.');
    await act(async () => decodeOf('blob:chosen-1').end());
    expect(homeShown()).toBe(true);
    expect(q('.home-refusal__reason')).not.toBeNull();
  });

  it('leaves at once for a clip, which has no decode to wait for', async () => {
    holdDecodes();
    await renderApp([never]);
    chooseOnHome(fileOf('night.mp4', 'video/mp4', 4));
    expect(workingShown()).toBe(true);
    expect(decodes).toEqual([]);
  });

  it('leaves at once where the browser has no decode, as before', async () => {
    await renderApp([never]);
    chooseOnHome(fileOf('night.jpg', 'image/jpeg', 4));
    expect(workingShown()).toBe(true);
  });
});
