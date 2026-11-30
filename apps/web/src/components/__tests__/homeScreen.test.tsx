// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { HOME_SCREEN, choosePhotoOnHome } from './homeEntry.js';
import { MOTION_TOKENS } from '@albedian/design-system';

const stub = vi.hoisted(() => ({ soundOn: false }));

vi.mock('../../spatial/SparkPortalRenderer.js', () => ({
  SparkPortalRenderer: class {
    setObserverCoordinates() {}
    setShowcaseMode() {}
    transitionToShowcaseScene() {}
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
  observatoryAudio: {
    toggle: vi.fn(() => (stub.soundOn = !stub.soundOn)),
    setMasterVolume: vi.fn(),
    setScaleRegime: vi.fn(),
    playDetentClick: vi.fn(),
  },
}));
vi.mock('../../audio/SkyAudioFeed.js', () => ({ skyAudio: { follow: vi.fn(), setEvidenceClass: vi.fn() } }));
vi.mock('../CoalescingBar.js', () => ({ CoalescingBar: () => null }));

const { HomeScreen } = await import('../HomeScreen.js');
const { HOME_BACKDROP, HOME_SHADE, homeBackdropChanges, homeBackdropStyle, homeShadeStyle } = await import('../homeBackdrop.js');
const { SpatialObservatoryViewport } = await import('../SpatialObservatoryViewport.js');
const { observatoryAudio } = await import('../../audio/ObservatoryAudioEngine.js');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, '../../..');
const homeCss = fs.readFileSync(path.resolve(here, '../../styles/home.css'), 'utf8');

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  stub.soundOn = false;
  vi.mocked(observatoryAudio.toggle).mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

const noop = () => {};
const q = (selector: string) => container.querySelector(selector);
const buttonNamed = (name: string) =>
  [...container.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name);

function renderHome(props: Partial<Parameters<typeof HomeScreen>[0]> = {}) {
  act(() => {
    root.render(createElement(HomeScreen, { soundOn: false, onToggleSound: noop, onFileChosen: noop, ...props }));
  });
}

describe('HomeScreen: the approved home, word for word', () => {
  it('shows the logo at 132 px, Upload, Credits and the sound circle, and no other word', () => {
    renderHome();
    const home = q(HOME_SCREEN)!;
    const logo = home.querySelector('.look-logo') as HTMLElement;
    expect(logo.getAttribute('aria-label')).toBe('Albedian');
    expect(logo.style.getPropertyValue('--look-logo-fs')).toBe('132px');
    const upload = home.querySelector('button.look-main')!;
    expect(upload.textContent).toBe('Upload');
    expect(upload.classList.contains('look-size-home')).toBe(true);
    expect(upload.querySelector('svg.look-i')!.classList.contains('look-turn')).toBe(false);
    expect(home.querySelector('button.look-second')!.textContent).toBe('Credits');
    expect(buttonNamed('Sound')!.classList.contains('look-icon')).toBe(true);
    // Credits, the logo's word, Upload and ESO's credit for the Milky Way, in the page's order: nothing else is written
    expect(home.textContent).toBe('CreditsalbedianUploadMilky Way: ESO/S. Brunier');
    expect(home.querySelectorAll('button.look-main')).toHaveLength(1);
  });

  it('opens its own picker for photos and clips, and hands the chosen file on once', () => {
    const onFileChosen = vi.fn();
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    renderHome({ onFileChosen });
    const input = q('[data-testid="home-file-input"]') as HTMLInputElement;
    expect(input.type).toBe('file');
    expect(input.accept).toBe('image/*,video/*');
    act(() => (q('button.look-main') as HTMLButtonElement).click());
    expect(click).toHaveBeenCalledTimes(1);
    const file = choosePhotoOnHome(container);
    expect(onFileChosen).toHaveBeenCalledTimes(1);
    expect(onFileChosen).toHaveBeenCalledWith(file);
  });

  it('tells its listener once when Upload is pressed', () => {
    const onUploadPressed = vi.fn();
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    renderHome({ onUploadPressed });
    act(() => (q('button.look-main') as HTMLButtonElement).click());
    expect(onUploadPressed).toHaveBeenCalledTimes(1);
  });

  it('draws its sky from the shipped panorama, framed as the mockup frames it', () => {
    renderHome();
    const sky = q('.home-sky') as HTMLElement;
    expect(sky.style.backgroundImage).toBe('url("/textures/eso_milkyway_panorama.jpg")');
    expect(sky.style.backgroundSize).toBe('156.25% auto');
    expect(sky.style.backgroundPosition).toBe('87.89% 43.95%');
    expect(sky.getAttribute('aria-hidden')).toBe('true');
  });

  it('chooses nothing when the picker closes with no file', () => {
    const onFileChosen = vi.fn();
    renderHome({ onFileChosen });
    const input = q('[data-testid="home-file-input"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [], configurable: true });
    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(onFileChosen).not.toHaveBeenCalled();
  });

  it('empties the picker after each choice, so a browser counts the same file chosen again as a new choice', () => {
    const onFileChosen = vi.fn();
    renderHome({ onFileChosen });
    const input = q('[data-testid="home-file-input"]') as HTMLInputElement;
    // A browser fires no change for a value it already holds; the home empties it, which this records
    const written: string[] = [];
    Object.defineProperty(input, 'value', { configurable: true, get: () => '', set: (v: string) => void written.push(v) });
    const file = new File([new Uint8Array([0xff, 0xd8])], 'again.jpg', { type: 'image/jpeg' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(written).toEqual(['']);
    expect(onFileChosen).toHaveBeenCalledWith(file);
  });

  it('says whether sound is on, toggles it, and marks itself as the audio control', () => {
    const onToggleSound = vi.fn();
    renderHome({ soundOn: true, onToggleSound });
    const sound = buttonNamed('Sound')!;
    expect(sound.getAttribute('aria-pressed')).toBe('true');
    expect(sound.getAttribute('data-audio-control')).toBe('toggle');
    act(() => sound.click());
    expect(onToggleSound).toHaveBeenCalledTimes(1);
    renderHome({ soundOn: false });
    expect(buttonNamed('Sound')!.getAttribute('aria-pressed')).toBe('false');
  });

  // The motion record (MOTION-READY-web.md, "Credits page"): out, the page's words go (words out) and the page with them
  // (frame out, 300 ms), over the home, which is back at once beneath it
  it('opens Credits in place of the home and comes back to it, focus on Credits again', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    vi.useFakeTimers();
    try {
      renderHome();
      act(() => (q('button.look-second') as HTMLButtonElement).click());
      // credits-no-black-one: the home stays beneath the page, inert and hidden from assistive technology
      expect(q(HOME_SCREEN)!.hasAttribute('inert')).toBe(true);
      const page = q('[data-testid="credits-page"]');
      expect(page).not.toBeNull();
      act(() => buttonNamed('Back')!.click());
      expect(q(HOME_SCREEN)).not.toBeNull();
      expect(document.activeElement).toBe(q(`${HOME_SCREEN} .home-top .look-second`));
      // The same page, not read again, leaving over the home and taking no input
      expect(q('[data-testid="credits-page"]')).toBe(page);
      expect(page!.classList.contains('is-leaving')).toBe(true);
      expect(page!.hasAttribute('inert')).toBe(true);
      act(() => vi.advanceTimersByTime(MOTION_TOKENS.frameOutMs - 1));
      expect(q('[data-testid="credits-page"]')).not.toBeNull();
      act(() => vi.advanceTimersByTime(1));
      expect(q('[data-testid="credits-page"]')).toBeNull();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe('the home backdrop: the panorama the app ships, framed as the mockup frames it', () => {
  it('is the shipped file, whose provenance record names its source and credit', () => {
    expect(HOME_BACKDROP.url).toBe('/textures/eso_milkyway_panorama.jpg');
    expect(fs.existsSync(path.join(webRoot, 'public', HOME_BACKDROP.url))).toBe(true);
    const record = JSON.parse(fs.readFileSync(path.join(webRoot, 'public/textures/PROVENANCE.json'), 'utf8'));
    const file = record.files.find((f: { path: string }) => f.path === 'eso_milkyway_panorama.jpg');
    expect(file.sources).toEqual(['eso0932a']);
    const source = record.sources.find((s: { id: string }) => s.id === 'eso0932a');
    expect(source.credit).toBe('ESO/S. Brunier');
  });

  // One table for the framing: a crop at the panorama's left edge, at its right edge, and the mockup's own
  const FRAMES: ReadonlyArray<[label: string, widthFraction: number, left: number, top: number, x: string, y: string]> = [
    ['at the left edge', 0.64, 0, 0, '0%', '0%'],
    ['at the right and bottom edges', 0.64, 0.36, 0.2, '100%', '100%'],
    ['as the mockup', 0.64, 0.3164, 0.0879, '87.89%', '43.95%'],
  ];
  it.each(FRAMES)('places a crop %s', (_label, widthFraction, left, top, x, y) => {
    const style = homeBackdropStyle({ ...HOME_BACKDROP, widthFraction, left, top });
    expect(style.backgroundSize).toBe('156.25% auto');
    expect(style.backgroundPosition).toBe(`${x} ${y}`);
    expect(style.backgroundImage).toBe(`url("${HOME_BACKDROP.url}")`);
  });

  it('frames the region the mockup shows, matched against the panorama', () => {
    expect(HOME_BACKDROP).toMatchObject({ widthFraction: 0.64, left: 0.3164, top: 0.0879, aspect: 1.6 });
  });

  it('keeps the frame covering the window at any shape, and shades it toward the bottom as the mockup does', () => {
    const sky = /\.home-sky\s*\{([^}]*)\}/.exec(homeCss)?.[1] ?? '';
    expect(sky.replace(/\s+/g, ' ')).toContain('width: max(100vw, calc(100vh * 1.6))');
    expect(sky.replace(/\s+/g, ' ')).toContain('height: max(100vh, calc(100vw / 1.6))');
    // The shade is the mockup's, drawn from one constant the panorama's credit also words its change from
    expect(HOME_SHADE).toEqual([
      [0.82, 0],
      [0.2, 46],
      [0, 70],
    ]);
    expect(homeShadeStyle().backgroundImage).toBe(
      'linear-gradient(to top, rgba(0, 0, 0, 0.82) 0%, rgba(0, 0, 0, 0.2) 46%, rgba(0, 0, 0, 0) 70%)'
    );
    const shade = /\.home-shade\s*\{([^}]*)\}/.exec(homeCss)?.[1] ?? '';
    expect(shade).not.toMatch(/background/);
  });

  it('draws the shade from that constant on the home', () => {
    renderHome();
    expect((q('.home-shade') as HTMLElement).style.backgroundImage).toBe(homeShadeStyle().backgroundImage);
  });

  it("words the panorama's change from the numbers that crop and shade it", () => {
    expect(homeBackdropChanges()).toBe(
      'On the home a part of it is shown, at most 64 percent of its width and 80 percent of its height (a window of another shape than 1.6 shows less of one of them), darkened toward the bottom, up to 82 percent black.'
    );
    expect(homeBackdropChanges({ ...HOME_BACKDROP, widthFraction: 0.5 }, [[0.6, 0], [0, 50]])).toBe(
      'On the home a part of it is shown, at most 50 percent of its width and 63 percent of its height (a window of another shape than 1.6 shows less of one of them), darkened toward the bottom, up to 60 percent black.'
    );
    // The frame's own shape is in the words, and the height follows from the width, the shape and the panorama's 2 to 1
    expect(homeBackdropChanges({ ...HOME_BACKDROP, aspect: 2 })).toContain('64 percent of its width and 64 percent of its height (a window of another shape than 2 shows');
    // The darkest stop is named, wherever it sits
    expect(homeBackdropChanges(HOME_BACKDROP, [[0.3, 0], [0.7, 20], [0, 60]])).toContain('up to 70 percent black');
  });

  it('moves nothing of its own: the backdrop has no animation, and the stylesheet moves only by the motion record', () => {
    const css = homeCss.replace(/\/\*[\s\S]*?\*\//g, '');
    // no keyframes and no transition of its own: no scene cycle, no warp, no drift behind the home
    expect(css).not.toMatch(/@keyframes|\btransition\b/);
    for (const selector of ['.home-screen', '.home-sky', '.home-shade']) {
      const body = new RegExp(`(?:^|\\})\\s*\\${selector}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
      expect(body, selector).not.toMatch(/\banimation\b/);
    }
    // every animation it has is one of the shared arrival keyframes of the MOTION record (look.css)
    const names = [...css.matchAll(/\banimation:\s*([\w-]+)/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name).toMatch(/^look-mo-(?:frame|words)-(?:in|out)$/);
  });

  // home-credit-one (UIUX-homecredit-READY.md, ruled by the lead 00:44 on 27 Nov): ESO asks that the image credit be
  // shown clearly to all users, unaltered, never hidden or parted from the image, and active online
  it("carries ESO's credit on its Milky Way: one line, ESO's words unaltered, a link to ESO's page for the image in a new tab", () => {
    renderHome();
    const home = q(HOME_SCREEN)!;
    const credits = [...home.querySelectorAll('a')];
    expect(credits).toHaveLength(1);
    const credit = credits[0]!;
    expect(credit.className).toBe('home-credit');
    expect(credit.textContent).toBe('Milky Way: ESO/S. Brunier');
    expect(credit.getAttribute('href')).toBe('https://www.eso.org/public/images/eso0932a/');
    expect(credit.getAttribute('target')).toBe('_blank');
    expect(credit.getAttribute('rel')).toBe('noopener noreferrer');
    expect(credit.closest('[aria-hidden="true"]')).toBeNull();
    expect(credit.querySelector('svg')).toBeNull();
  });

  it('sets the credit in Geist 12 at ink 66 percent on one line, in the corner each width leaves free', async () => {
    const postcss = (await import('postcss')).default;
    const decls = (selector: string, media?: string) => {
      const found: Record<string, string> = {};
      postcss.parse(homeCss).walkRules((rule) => {
        const parent = rule.parent as { type?: string; name?: string; params?: string };
        const inMedia = parent?.type === 'atrule' ? `@${parent.name} ${parent.params}` : undefined;
        if (inMedia !== media || !rule.selectors.includes(selector)) return;
        rule.walkDecls((d) => void (found[d.prop] = d.value));
      });
      return found;
    };
    // The laptop: the trailing foot, its middle on Upload's row (56 + 24 from the bottom), its right edge at 32
    expect(decls('.home-credit')).toEqual({
      position: 'absolute',
      right: '32px',
      bottom: '72px',
      'z-index': '2',
      'font-family': 'var(--look-font-sans)',
      'font-size': '12px',
      'line-height': '16px',
      'white-space': 'nowrap',
      color: 'var(--look-ink-2)',
      'text-decoration': 'none',
    });
    expect(decls('.home-credit:hover')).toEqual({ color: 'var(--look-ink)' });
    expect(decls('.home-credit:focus-visible')).toEqual({ outline: 'var(--look-focus-width) solid var(--look-ink)', 'outline-offset': 'var(--look-focus-offset)' });
    // The phone: the leading top, its middle on the Credits pill's row (34), left 16, opposite Credits
    expect(decls('.home-credit', '@media (max-width: 720px)')).toEqual({ left: '16px', right: 'auto', top: '26px', bottom: 'auto' });
  });

  // home-credit-narrow-one (UIUX-home-credit-narrow-NOTE.md, RULED by the lead at 05:40 on 30 Nov): while Connect phone
  // shows in the top row at phone width, the row's free span (16 to 80 px) is short of the credit's 144, so the credit
  // keeps the leading side and steps down one line: left 16, top 60 (8 px under the top row's 52 px foot); without
  // Connect phone it stays as built (top 26, opposite Credits); the laptop is unchanged
  it('steps the credit down one line at phone width while Connect phone shows in the top row, and only then', async () => {
    renderHome({ phoneAddress: 'http://192.0.2.10:5173/' });
    expect(q('.home-top')!.textContent).toContain('Connect phone');
    expect(q('a.home-credit')!.className).toBe('home-credit is-under-row');
    renderHome({ phoneAddress: null });
    expect(q('.home-top')!.textContent).not.toContain('Connect phone');
    expect(q('a.home-credit')!.className).toBe('home-credit');
    const postcss = (await import('postcss')).default;
    const decls = (selector: string, media?: string) => {
      const found: Record<string, string> = {};
      postcss.parse(homeCss).walkRules((rule) => {
        const parent = rule.parent as { type?: string; name?: string; params?: string };
        const inMedia = parent?.type === 'atrule' ? `@${parent.name} ${parent.params}` : undefined;
        if (inMedia !== media || !rule.selectors.includes(selector)) return;
        rule.walkDecls((d) => void (found[d.prop] = d.value));
      });
      return found;
    };
    expect(decls('.home-credit.is-under-row', '@media (max-width: 720px)')).toEqual({ top: '60px' });
    // The top row's foot: its top 16 and the 36 px pill, so 60 is 8 under it
    expect(decls('.home-top', '@media (max-width: 720px)')).toMatchObject({ top: '16px' });
    // Nothing at the laptop's width
    expect(decls('.home-credit.is-under-row')).toEqual({});
  });

  it("measures the credit's width onto the home, so a refused upload's message ends 22 px before it", () => {
    // refusal-credit-gap-one (UIUX-homecredit-READY.md, its last addition): the credit stays whole where it is and the
    // refusal's widest edge stands 22 px before it, the credit's width read from the credit itself
    const real = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('home-credit') ? ({ width: 143.6, height: 16 } as DOMRect) : real.call(this);
    });
    renderHome();
    expect((q(HOME_SCREEN) as HTMLElement).style.getPropertyValue('--home-credit-w')).toBe('144px');
  });

  it("keeps the browser's own file field out of sight: Upload is the only way to it", () => {
    expect((/\.home-file-input\s*\{([^}]*)\}/.exec(homeCss)?.[1] ?? '').replace(/\s+/g, ' ').trim()).toBe('display: none;');
  });
});

describe('the viewport opens on the home', () => {
  const session = { sourceAsset: { observerLocation: null } } as unknown as ObservationSession;
  function renderViewport(extra: Record<string, unknown> = {}) {
    act(() => {
      root.render(
        createElement(SpatialObservatoryViewport, {
          session,
          setSession: noop,
          selectedFinding: null,
          discoveredMedia: [],
          activeDiscoveredId: null,
          setActiveDiscoveredId: noop,
          activeDiscoveredItem: null,
          uploadedMediaUrl: null,
          setUploadedMediaUrl: noop,
          commandText: '',
          setCommandText: noop,
          onRunUtterance: noop,
          onSelectFinding: noop,
          onPushToTalk: noop,
          ...extra,
        })
      );
    });
  }

  it('shows the home first, with no header, no app controls and no description of the hidden 3D scene', () => {
    renderViewport();
    expect(q(HOME_SCREEN)).not.toBeNull();
    expect(q('.alb-lusion-header')).toBeNull();
    expect(q('[data-testid="voice-command-hud"]')).toBeNull();
    expect(q('.alb-layer-disclosure-toggle')).toBeNull();
    expect(q('[data-testid="enter-observatory-btn"]')).toBeNull();
  });

  it('leaves the home at once when a photo is chosen, and hands the file to the app', () => {
    const onFileChosen = vi.fn();
    renderViewport({ onFileChosen });
    const file = choosePhotoOnHome(container);
    expect(q(HOME_SCREEN)).toBeNull();
    expect(q('.alb-lusion-header')).not.toBeNull();
    // Over the photo on the laptop, the approved ask bar takes the old bar's place (unit-1g-b)
    expect(q('[data-testid="ask-bar"]')).not.toBeNull();
    expect(onFileChosen).toHaveBeenCalledWith(file);
  });

  it('leaves the home at once when a photo is dropped on the window, and takes no drop once past it', () => {
    const onFileChosen = vi.fn();
    renderViewport({ onFileChosen });
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'dropped.jpg', { type: 'image/jpeg' });
    const dropOnWindow = () => {
      const event = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], files: [file] } });
      act(() => {
        window.dispatchEvent(event);
      });
      return event;
    };
    expect(dropOnWindow().defaultPrevented).toBe(true);
    expect(q(HOME_SCREEN)).toBeNull();
    expect(q('.alb-lusion-header')).not.toBeNull();
    expect(onFileChosen).toHaveBeenCalledTimes(1);
    expect(onFileChosen).toHaveBeenCalledWith(file);
    // Past the home the drop overlay has no record, so the app takes no drop there
    expect(dropOnWindow().defaultPrevented).toBe(false);
    expect(onFileChosen).toHaveBeenCalledTimes(1);
  });

  it("returns to the home from the app's logo", () => {
    renderViewport();
    choosePhotoOnHome(container);
    act(() => (q('[data-testid="reveal-home"]') as HTMLButtonElement).click());
    expect(q(HOME_SCREEN)).not.toBeNull();
  });

  it('turns the observatory sound on and off from the home and says so', () => {
    renderViewport();
    act(() => buttonNamed('Sound')!.click());
    expect(observatoryAudio.toggle).toHaveBeenCalledTimes(1);
    expect(buttonNamed('Sound')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('plays no sound on Upload, since no record holds one, and tells the listener', () => {
    const onTriggerUpload = vi.fn();
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    vi.mocked(observatoryAudio.playDetentClick).mockClear();
    renderViewport({ onTriggerUpload });
    act(() => (q('button.look-main') as HTMLButtonElement).click());
    expect(observatoryAudio.playDetentClick).not.toHaveBeenCalled();
    expect(onTriggerUpload).toHaveBeenCalledTimes(1);
  });
});

describe('the app starts an upload from the home', () => {
  it('creates the photo URL and sends the chosen file to /api/ingest', async () => {
    const { App } = await import('../../App.js');
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/media/discover') return new Response(JSON.stringify({ items: [] }), { status: 200 });
      return new Response(JSON.stringify({ detail: 'test refuses' }), { status: 415 });
    });
    vi.stubGlobal('fetch', fetchMock);
    // jsdom has no object URLs: one is lent for this test and taken back after it
    const createObjectURL = vi.fn(() => 'blob:home-test');
    const before = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true, writable: true });
    try {
      await act(async () => {
        root.render(createElement(App));
      });
      const file = choosePhotoOnHome(container);
      expect(createObjectURL).toHaveBeenCalledWith(file);
      expect(q(HOME_SCREEN)).toBeNull();
      // The working screen shows at once, with the chosen file's own bytes as the browser counts them
      expect(q('[data-testid="working-screen"] .work-size')!.textContent).toBe('0.000004 MB');
      expect(q('[data-testid="voice-command-hud"]')).toBeNull();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    } finally {
      if (before) Object.defineProperty(URL, 'createObjectURL', before);
      else delete (URL as unknown as Record<string, unknown>).createObjectURL;
      vi.unstubAllGlobals();
    }
  });
});
