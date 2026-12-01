// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import postcss from 'postcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOTION_TOKENS, resolveMotionTokens } from '@albedian/design-system';
import { HomeScreen } from '../HomeScreen.js';
import { HOME_SCREEN } from './homeEntry.js';

// upload-frame-out-one (LEAD ANSWER 1 Dec 04:36; MOTION-READY-web section 2, steps 2 and 3, "drop frame and the home
// --mo-frame-out together; +100ms: the photo appears in its reveal place --mo-frame-in"; LOOK's trace of film ten's cut
// at 0:14.1, LOOK-cuts-trace-NOTE.md): at the upload the home was taken off in one frame (SpatialObservatoryViewport,
// upload-no-black-one's leave) and the photo framed in from black. The home now leaves whole on its own frame out, above
// the working screen while the photo frames in beneath it; inert, hidden from assistive technology and taking no drop
// while it goes. The sample's press keeps its ruled leave at once (sample-press-line-one, sampleReveal.test.tsx).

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
const homeCss = fs.readFileSync(path.resolve(here, '../../styles/home.css'), 'utf8');
const revealCss = fs.readFileSync(path.resolve(here, '../../styles/reveal.css'), 'utf8');

const WORKING = '[data-testid="working-screen"]';
const LEAVING = '[data-testid="home-screen-leaving"]';
const REFUSAL = 'not a JPEG, PNG, TIFF, HEIC, QuickTime or MP4 file';

let container: HTMLDivElement;
let root: Root;
let decodes: Array<{ src: string; end: () => void }>;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  let made = 0;
  Object.defineProperty(URL, 'createObjectURL', { value: () => `blob:chosen-${++made}`, configurable: true, writable: true });
  decodes = [];
});
afterEach(() => {
  vi.useRealTimers();
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (URL as unknown as Record<string, unknown>).createObjectURL;
  delete (HTMLImageElement.prototype as unknown as Record<string, unknown>).decode;
  delete (window as unknown as Record<string, unknown>).matchMedia;
});

/** jsdom's Image has no decode of its own: this one holds each until the test ends it. */
function holdDecodes() {
  Object.defineProperty(HTMLImageElement.prototype, 'decode', {
    configurable: true,
    value(this: HTMLImageElement) {
      return new Promise<void>((resolve) => decodes.push({ src: this.src, end: () => resolve() }));
    },
  });
}
const decodeOf = (src: string) => decodes.find((d) => d.src === src)!;
/** The person asked for reduced motion (the app reads it through matchMedia). */
function reduceMotion() {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  });
}

const q = (selector: string) => container.querySelector(selector);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const never = () => new Promise<Response>(() => {});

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
  const input = container.querySelector<HTMLInputElement>(`${HOME_SCREEN} [data-testid="home-file-input"]`)!;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  act(() => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
const settle = () => act(async () => await new Promise((r) => setTimeout(r, 10)));
/** One drop of a photo on the window, as a browser sends it. */
function dropPhoto() {
  const event = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], files: [fileOf('dropped.jpg', 'image/jpeg', 4)] } });
  act(() => {
    window.dispatchEvent(event);
  });
}
/** Lets fake time run `ms` inside act, so the timers React's effects set fire. */
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe('upload-frame-out-one: the home leaves on its own frame out at the upload', () => {
  it('stays whole above the working screen, leaving, once the chosen photo is decoded, then is taken off after its frame out', async () => {
    holdDecodes();
    await renderApp([never]);
    chooseOnHome(fileOf('night.jpg', 'image/jpeg', 4));
    await settle();
    expect(q(LEAVING)).toBeNull();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => decodeOf('blob:chosen-1').end());
    // The working screen is there beneath, and the home is no longer the home: it is leaving, whole
    expect(q(WORKING)).not.toBeNull();
    expect(q(HOME_SCREEN)).toBeNull();
    const leaving = q(LEAVING)!;
    expect(leaving.className).toBe('home-screen is-leaving');
    expect(leaving.hasAttribute('inert')).toBe(true);
    expect(leaving.getAttribute('aria-hidden')).toBe('true');
    expect(leaving.querySelector('.home-sky')).not.toBeNull();
    expect(leaving.querySelector('.look-logo')).not.toBeNull();
    // It goes when its frame out is done, not before
    pass(MOTION_TOKENS.frameOutMs - 1);
    expect(q(LEAVING)).not.toBeNull();
    pass(2);
    expect(q(LEAVING)).toBeNull();
    expect(q(WORKING)).not.toBeNull();
  });

  it('leaves the same way for a clip, at its choice', async () => {
    holdDecodes();
    await renderApp([never]);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    chooseOnHome(fileOf('night.mp4', 'video/mp4', 4));
    expect(q(WORKING)).not.toBeNull();
    expect(q(LEAVING)!.className).toBe('home-screen is-leaving');
    pass(MOTION_TOKENS.frameOutMs + 1);
    expect(q(LEAVING)).toBeNull();
  });

  it('leaves in the 270 ms dissolve under reduced motion', async () => {
    reduceMotion();
    holdDecodes();
    await renderApp([never]);
    chooseOnHome(fileOf('night.jpg', 'image/jpeg', 4));
    await settle();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => decodeOf('blob:chosen-1').end());
    const dissolve = resolveMotionTokens(true).frameOutMs;
    expect(dissolve).toBe(MOTION_TOKENS.dissolveMs);
    pass(dissolve - 1);
    expect(q(LEAVING)).not.toBeNull();
    pass(2);
    expect(q(LEAVING)).toBeNull();
  });

  it('takes no drop while it leaves: the photo dropped then is not sent', async () => {
    holdDecodes();
    const calls = await renderApp([never, never]);
    chooseOnHome(fileOf('night.jpg', 'image/jpeg', 4));
    await settle();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => decodeOf('blob:chosen-1').end());
    expect(q(LEAVING)).not.toBeNull();
    dropPhoto();
    vi.useRealTimers();
    await settle();
    expect(calls.filter((c) => c === 'POST /api/ingest')).toHaveLength(1);
  });

  it('is taken back as the home, not leaving, when the server refuses the photo after its decode', async () => {
    holdDecodes();
    let refuse = () => {};
    const refused = new Promise<Response>((resolve) => (refuse = () => resolve(json({ detail: REFUSAL }, 415))));
    await renderApp([() => refused]);
    chooseOnHome(fileOf('night.jpg', 'image/jpeg', 4));
    await settle();
    await act(async () => decodeOf('blob:chosen-1').end());
    expect(q(LEAVING)).not.toBeNull();
    await act(async () => refuse());
    await settle();
    expect(q(LEAVING)).toBeNull();
    expect(q(HOME_SCREEN)!.className).toBe('home-screen');
    expect(q('.home-refusal__reason')!.textContent).toBe('Not a JPEG, PNG, TIFF, HEIC, QuickTime or MP4 file.');
  });
});

describe('upload-frame-out-one: the home as a component, leaving', () => {
  const noop = () => {};
  function renderHome(props: Partial<Parameters<typeof HomeScreen>[0]> = {}) {
    act(() => {
      root.render(createElement(HomeScreen, { soundOn: false, onToggleSound: noop, onFileChosen: noop, ...props }));
    });
  }

  it('is the home, with its own test id and nothing inert, until it leaves', () => {
    renderHome();
    const home = q(HOME_SCREEN)!;
    expect(home.className).toBe('home-screen');
    expect(home.hasAttribute('inert')).toBe(false);
    expect(home.hasAttribute('aria-hidden')).toBe(false);
  });

  it('leaving: its class, its own test id, inert and hidden, and no file taken from a drop', () => {
    const chosen = vi.fn();
    renderHome({ leaving: true, onFileChosen: chosen });
    expect(q(HOME_SCREEN)).toBeNull();
    const home = q(LEAVING)!;
    expect(home.className).toBe('home-screen is-leaving');
    expect(home.hasAttribute('inert')).toBe(true);
    expect(home.getAttribute('aria-hidden')).toBe('true');
    dropPhoto();
    expect(chosen).not.toHaveBeenCalled();
  });

  it('takes a drop again once taken back', () => {
    const chosen = vi.fn();
    renderHome({ leaving: true, onFileChosen: chosen });
    renderHome({ leaving: false, onFileChosen: chosen });
    dropPhoto();
    expect(chosen).toHaveBeenCalledTimes(1);
  });
});

describe('upload-frame-out-one: the stylesheet', () => {
  function declarationsOf(css: string, selector: string): Record<string, string> {
    const found: Record<string, string> = {};
    let rules = 0;
    postcss.parse(css).walkRules((rule) => {
      if (rule.selector !== selector || rule.parent?.type !== 'root') return;
      rules += 1;
      rule.walkDecls((decl) => {
        found[decl.prop] = decl.value.replace(/\s+/g, ' ');
      });
    });
    expect(rules, selector).toBe(1);
    return found;
  }

  it('moves the leaving home by the motion record\'s frame out and takes no pointer', () => {
    expect(declarationsOf(homeCss, '.home-screen.is-leaving')).toEqual({
      'pointer-events': 'none',
      animation: 'look-mo-frame-out var(--look-mo-dur-frame-out) var(--look-mo-ease-frame-out) both',
    });
  });

  it('stands the home above the working screen and its backdrop, so the photo frames in beneath it', () => {
    const home = Number(declarationsOf(homeCss, '.home-screen')['z-index']);
    expect(home).toBeGreaterThan(Number(declarationsOf(revealCss, '.work-screen')['z-index']));
    expect(home).toBeGreaterThan(Number(declarationsOf(revealCss, '.work-backdrop')['z-index']));
  });
});
