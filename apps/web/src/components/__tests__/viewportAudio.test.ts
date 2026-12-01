// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CelestialFinding, ObservationSession, RenderLayerSet } from '@albedian/contracts';
import { appMusicSelection } from '../../audio/music/selectionTone.js';
import {
  AUDIO_CREDIT_LINES,
  AUDIO_DISCLOSURE,
  AUDIO_DISCLOSURE_WITHOUT_MUSIC,
  AUDIO_NOTICES_URL,
  HeardMusic,
  appHeardMusic,
  appMusicAvailability,
  audioCreditLines,
  audioDisclosure,
} from '../../audio/audioCredits.js';
import { RECORDING } from '../../audio/music/directions.js';
import { appMusicSetting } from '../../audio/music/musicSetting.js';
import { appSoundtrackMoment } from '../../audio/music/soundtrackMoment.js';
import type { CameraSkyPose } from '../../spatial/cosmosRenderer.js';
import { webglRenderLayersFor } from '../../spatial/webglRenderLayers.js';
import { HOME_SCREEN, choosePhotoOnHome } from './homeEntry.js';

/**
 * The observatory viewport's audio wiring (render-6g's viewport half), on the real component: the
 * renderer and the audio engine are stand-ins, so the test sees what the viewport asks of them.
 * While audio is on, the viewport says what the sound is, credits the works the engine ships with
 * a link to their notices, and feeds the renderer's camera pose to the sky audio every frame; the
 * voices carry the evidence class of the star layer the renderer declares.
 *
 * Above phone width the control is the approved Sound circle (sound, the owner's yes of 2026-11-18 20:39;
 * .lead/uiux/UIUX-sound-READY.md); a phone keeps the old audio strip until its own unit.
 */

const stub = vi.hoisted(() => ({
  pose: {
    cameraWorldQuaternion: [0, 0, 0, 1],
    icrsWorldQuaternion: [-0.5, 0.5, 0.5, 0.5],
    fovDeg: 56,
    aspect: 1.6,
    limitingMagnitude: 6.5,
  } as const,
  layers: null as unknown,
  soundOn: false,
  onRegimeChange: null as ((regime: string) => void) | null,
  barValue: null as number | null,
}));

// Each test starts with nothing heard. audioCredits.ts keeps the pieces heard for the page's life, so a piece one test
// adds would show in a later test's credits; here the page-wide record forwards to one that every test renews.
const heard = vi.hoisted(() => ({ current: null as unknown as InstanceType<typeof import('../../audio/audioCredits.js').HeardMusic> }));
vi.mock('../../audio/audioCredits.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../audio/audioCredits.js')>();
  heard.current = new original.HeardMusic();
  const forwarding = {
    get: () => heard.current.get(),
    add: (piece: Parameters<typeof heard.current.add>[0]) => heard.current.add(piece),
    subscribe: (listener: () => void) => heard.current.subscribe(listener),
  };
  return { ...original, appHeardMusic: forwarding };
});

vi.mock('../../spatial/SparkPortalRenderer.js', () => ({
  SparkPortalRenderer: class {
    constructor(_host: HTMLElement, onRegimeChange?: (regime: string) => void) {
      stub.onRegimeChange = onRegimeChange ?? null;
    }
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
      return stub.layers;
    }
    getCameraSkyPose() {
      return stub.pose;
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

vi.mock('../../audio/SkyAudioFeed.js', () => ({
  skyAudio: { follow: vi.fn(), setEvidenceClass: vi.fn() },
}));

// The volume bar draws on a 2D canvas, which jsdom lacks; the stand-in keeps the value it is given
vi.mock('../CoalescingBar.js', () => ({
  CoalescingBar: (props: { value: number }) => {
    stub.barValue = props.value;
    return null;
  },
}));

const { SpatialObservatoryViewport } = await import('../SpatialObservatoryViewport.js');
const { skyAudio } = await import('../../audio/SkyAudioFeed.js');
const { observatoryAudio } = await import('../../audio/ObservatoryAudioEngine.js');

declare global {
  // React's flag for tests that drive updates through act()
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const noop = () => {};
const session = { sourceAsset: { observerLocation: null } } as unknown as ObservationSession;
const CISLUNAR_LAYERS = webglRenderLayersFor({ regime: 'cislunar' }) as RenderLayerSet;

let container: HTMLDivElement;
let root: Root;

function renderViewport(selectedFinding: CelestialFinding | null = null, { atHome = false } = {}): void {
  act(() => {
    root.render(
      createElement(SpatialObservatoryViewport, {
        session,
        setSession: noop,
        selectedFinding,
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
        onTriggerUpload: noop,
      })
    );
  });
  // The Audio control is in the app's header, past the home: a test starts there unless it asks for the home
  if (!atHome && container.querySelector(HOME_SCREEN)) choosePhotoOnHome(container);
}

/** A phone's window for the tests that follow in the same test; each test starts above phone width. */
function asPhone(): void {
  (window as unknown as Record<string, unknown>).matchMedia = (query: string) => ({ matches: query.includes('max-width: 720px'), addEventListener: noop, removeEventListener: noop });
}

/** The Sound circle above phone width; the old strip's Audio word on a phone. */
function audioButton(): HTMLButtonElement {
  const circle = container.querySelector<HTMLButtonElement>('.reveal-nav .sound-control button[aria-label="Sound"]');
  const button = circle ?? Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Audio');
  expect(button).toBeDefined();
  return button!;
}

const soundNote = () => container.querySelector('.reveal-nav .sound-control__pop p');
const volume = () => container.querySelector<HTMLElement>('.reveal-nav .sound-control__volume');

function clickAudio(): void {
  act(() => audioButton().click());
}

function frames(n: number): void {
  for (let i = 0; i < n; i++) act(() => vi.advanceTimersToNextFrame());
}

beforeEach(() => {
  heard.current = new HeardMusic();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
  stub.layers = CISLUNAR_LAYERS;
  stub.soundOn = false;
  vi.mocked(skyAudio.follow).mockClear();
  vi.mocked(skyAudio.setEvidenceClass).mockClear();
  stub.barValue = null;
  delete (window as unknown as Record<string, unknown>).matchMedia;
  vi.mocked(observatoryAudio.setMasterVolume).mockClear();
  vi.mocked(observatoryAudio.toggle).mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  delete (window as unknown as Record<string, unknown>).matchMedia;
});

describe('the Sound circle above phone width, after the home', () => {
  it('says what the sound is as its description while on and nothing while off, with no word, menu, credits or notices beside it', () => {
    renderViewport();
    expect(container.querySelectorAll('.reveal-nav')).toHaveLength(1);
    expect(container.querySelector('.reveal-nav')!.getAttribute('data-hud-interactive')).toBe('true');
    expect(audioButton().getAttribute('aria-pressed')).toBe('false');
    expect(soundNote()).toBeNull();
    expect(volume()).toBeNull();

    clickAudio();
    expect(audioButton().getAttribute('aria-pressed')).toBe('true');
    expect(soundNote()!.textContent).toBe(AUDIO_DISCLOSURE);
    expect(soundNote()!.getAttribute('role')).toBe('note');
    expect(audioButton().getAttribute('aria-describedby')).toBe(soundNote()!.id);
    // What main's header held is gone: the word, the striped bar's cluster, the Music menu, the credits, the link
    expect(Array.from(container.querySelectorAll('button')).some((b) => b.textContent === 'Audio')).toBe(false);
    expect(container.querySelector('.alb-lusion-header-right')).toBeNull();
    expect(stub.barValue).toBeNull();
    expect(container.querySelector('select[aria-label="Music"]')).toBeNull();
    expect(container.querySelector('.alb-audio-notes')).toBeNull();
    expect(container.querySelector(`a[href="${AUDIO_NOTICES_URL}"]`)).toBeNull();
    // The sound control says nothing but the sentence (the view pills beside it are their own part)
    expect(container.querySelector('.reveal-nav .sound-control')!.textContent).toBe(AUDIO_DISCLOSURE);

    clickAudio();
    expect(soundNote()).toBeNull();
    expect(audioButton().hasAttribute('aria-describedby')).toBe(false);
    expect(observatoryAudio.toggle).toHaveBeenCalledTimes(2);
  });

  it('starts the volume at the stored level and gives the engine each new one, sound staying on', () => {
    renderViewport();
    clickAudio();
    expect(volume()!.getAttribute('aria-valuenow')).toBe('42');
    expect(observatoryAudio.setMasterVolume).toHaveBeenLastCalledWith(0.42);
    act(() => {
      volume()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    });
    expect(volume()!.getAttribute('aria-valuenow')).toBe('52');
    expect(observatoryAudio.setMasterVolume).toHaveBeenLastCalledWith(0.52);
    expect(observatoryAudio.toggle).toHaveBeenCalledTimes(1);
    // Off and on again: the level is kept
    clickAudio();
    clickAudio();
    expect(volume()!.getAttribute('aria-valuenow')).toBe('52');
  });

  it('follows the Music setting and whether music can play, in the app\'s own sentences', () => {
    renderViewport();
    clickAudio();
    try {
      act(() => appMusicSetting.set('off'));
      expect(soundNote()!.textContent).toBe(audioDisclosure('off'));
      act(() => appMusicSetting.set('soundtrack'));
      act(() => appMusicAvailability.set('not_served'));
      expect(soundNote()!.textContent).toBe(AUDIO_DISCLOSURE_WITHOUT_MUSIC);
      act(() => appMusicAvailability.set('not_reachable'));
      expect(soundNote()!.textContent).toBe(audioDisclosure('soundtrack', 'not_reachable'));
    } finally {
      act(() => appMusicSetting.set('soundtrack'));
      act(() => appMusicAvailability.set('available'));
    }
  });

  it('marks the circle for the phone lifecycle, and only the circle', async () => {
    const { AUDIO_CONTROL_SELECTOR } = await import('../../audio/engine/audioLifecycle.js');
    renderViewport();
    clickAudio();
    // upload-frame-out-one: the home left from is inert while it leaves, its own Sound circle with it
    const marked = [...container.querySelectorAll(AUDIO_CONTROL_SELECTOR)].filter((e) => !e.closest('[data-testid="home-screen-leaving"]'));
    expect(marked).toHaveLength(1);
    expect(marked[0]).toBe(audioButton());
    expect(volume()!.closest(AUDIO_CONTROL_SELECTOR)).toBeNull();
  });

  it('is not on the home, which has its own Sound circle', () => {
    renderViewport(null, { atHome: true });
    expect(container.querySelector(HOME_SCREEN)).not.toBeNull();
    expect(container.querySelector('.reveal-nav')).toBeNull();
    expect(container.querySelector('.sound-control')).toBeNull();
  });

  it('is not on a phone, which keeps its old strip until its own unit', () => {
    asPhone();
    renderViewport();
    expect(container.querySelector('.reveal-nav')).toBeNull();
    expect(container.querySelector('.sound-control')).toBeNull();
    expect(container.querySelector('.alb-lusion-header-right')).not.toBeNull();
  });
});

describe('the viewport while audio is on', () => {
  it('on a phone, says what the sound is, credits the works the engine ships and links their notices', () => {
    asPhone();
    renderViewport();
    expect(document.getElementById('alb-audio-disclosure')).toBeNull();
    expect(audioButton().hasAttribute('aria-describedby')).toBe(false);
    expect(container.querySelector('a.alb-audio-notices')).toBeNull();

    clickAudio();
    const note = document.getElementById('alb-audio-disclosure');
    expect(note).not.toBeNull();
    expect(note!.getAttribute('role')).toBe('note');
    expect(note!.textContent).toBe(AUDIO_DISCLOSURE);
    expect(audioButton().getAttribute('aria-describedby')).toBe('alb-audio-disclosure');
    const credits = Array.from(container.querySelectorAll('.alb-audio-credits li'), (li) => li.textContent);
    expect(credits).toEqual([...AUDIO_CREDIT_LINES]);
    const notices = container.querySelector<HTMLAnchorElement>('a.alb-audio-notices');
    expect(notices).not.toBeNull();
    expect(notices!.getAttribute('href')).toBe(AUDIO_NOTICES_URL);
    expect(notices!.textContent).toBe('Notices');
    expect(notices!.getAttribute('target')).toBe('_blank');
    expect(notices!.getAttribute('rel')).toContain('noopener');

    clickAudio();
    expect(document.getElementById('alb-audio-disclosure')).toBeNull();
    expect(audioButton().hasAttribute('aria-describedby')).toBe(false);
    expect(container.querySelector('.alb-audio-credits')).toBeNull();
    expect(container.querySelector('a.alb-audio-notices')).toBeNull();
  });

  it("feeds the renderer's camera pose to the sky audio every frame, and stops when audio goes off", () => {
    renderViewport();
    frames(3);
    expect(skyAudio.follow).not.toHaveBeenCalled();

    clickAudio();
    frames(4);
    expect(skyAudio.follow).toHaveBeenCalledTimes(4);
    for (const [pose] of vi.mocked(skyAudio.follow).mock.calls) {
      expect(pose).toBe(stub.pose as unknown as CameraSkyPose);
    }

    clickAudio();
    vi.mocked(skyAudio.follow).mockClear();
    frames(4);
    expect(skyAudio.follow).not.toHaveBeenCalled();
  });

  it("gives the voices the declared star layer's evidence class, and none where the view declares none", () => {
    const starLayer = CISLUNAR_LAYERS.find((layer) => layer.kind === 'catalog_stars');
    expect(starLayer).toBeDefined();
    renderViewport();
    expect(skyAudio.setEvidenceClass).toHaveBeenLastCalledWith(starLayer!.evidenceClass);

    // Every declared view is simulated throughout, so a set built from the cislunar one with only its
    // star layer's class changed shows that the class is the star layer's, not another layer's
    stub.layers = CISLUNAR_LAYERS.map((layer) =>
      layer.kind === 'catalog_stars' ? { ...layer, evidenceClass: 'catalog_matched' as const } : layer
    );
    act(() => stub.onRegimeChange?.('cislunar'));
    expect(skyAudio.setEvidenceClass).toHaveBeenLastCalledWith('catalog_matched');

    // The sky view declares its layers too (webglRenderLayers.ts), so its voices carry its star layer's class
    stub.layers = webglRenderLayersFor({ regime: 'earth_capture' });
    expect(stub.layers).not.toBeNull();
    act(() => stub.onRegimeChange?.('earth_capture'));
    expect(skyAudio.setEvidenceClass).toHaveBeenLastCalledWith('simulated');
  });
});

describe('the music beside the Audio control', () => {
  it('on a phone, shows the stored volume on the Audio bar whether audio is on or off', () => {
    asPhone();
    renderViewport();
    expect(stub.barValue).toBe(0.42);
    clickAudio();
    expect(stub.barValue).toBe(0.42);
    clickAudio();
    expect(stub.barValue).toBe(0.42);
  });

  it("gives the soundtrack the moment, which the app's engine follows: arriving on the landing page, then looking around after Launch", () => {
    act(() => appSoundtrackMoment.set('travel'));
    renderViewport(null, { atHome: true });
    expect(appSoundtrackMoment.get()).toBe('arrive');
    expect(container.querySelector(HOME_SCREEN)).not.toBeNull();
    choosePhotoOnHome(container);
    expect(appSoundtrackMoment.get()).toBe('look_around');
  });

  it('on a phone, marks the Audio button for the phone lifecycle, which ignores a tap on it (and only on it)', async () => {
    const { AUDIO_CONTROL_SELECTOR } = await import('../../audio/engine/audioLifecycle.js');
    asPhone();
    renderViewport();
    // upload-frame-out-one: the home left from is inert while it leaves, its own Sound circle with it
    const marked = [...container.querySelectorAll(AUDIO_CONTROL_SELECTOR)].filter((e) => !e.closest('[data-testid="home-screen-leaving"]'));
    expect(marked).toHaveLength(1);
    expect(marked[0]).toBe(audioButton());
    // The volume bar's stand-in and the Music select are not marked: a tap there still resumes
    clickAudio();
    expect(container.querySelector('select[aria-label="Music"]')!.closest(AUDIO_CONTROL_SELECTOR)).toBeNull();
  });

  it('on a phone, shows the Music setting beside Audio while audio is on', () => {
    asPhone();
    renderViewport();
    expect(container.querySelector('select[aria-label="Music"]')).toBeNull();
    clickAudio();
    expect(container.querySelector('.alb-zzzz-inline-control select[aria-label="Music"]')).not.toBeNull();
    clickAudio();
    expect(container.querySelector('select[aria-label="Music"]')).toBeNull();
  });

  it('on a phone, says what the sound is for the Music setting: the soundtrack, a pinned piece, or no music', () => {
    asPhone();
    renderViewport();
    clickAudio();
    const note = () => document.getElementById('alb-audio-disclosure')!.textContent;
    expect(appMusicSetting.get()).toBe('soundtrack');
    expect(note()).toBe(audioDisclosure('soundtrack'));
    try {
      act(() => appMusicSetting.set('recording'));
      expect(note()).toBe(audioDisclosure('recording'));
      act(() => appMusicSetting.set('off'));
      expect(note()).toBe(audioDisclosure('off'));
    } finally {
      act(() => appMusicSetting.set('soundtrack'));
    }
  });

  it('on a phone, says no music plays and shows no Music control where none can play', () => {
    asPhone();
    renderViewport();
    clickAudio();
    try {
      act(() => appMusicAvailability.set('not_served'));
      expect(document.getElementById('alb-audio-disclosure')!.textContent).toBe(AUDIO_DISCLOSURE_WITHOUT_MUSIC);
      expect(container.querySelector('select[aria-label="Music"]')).toBeNull();
      // The music files cannot be reached: the page says so plainly
      act(() => appMusicAvailability.set('not_reachable'));
      expect(document.getElementById('alb-audio-disclosure')!.textContent).toBe(audioDisclosure('soundtrack', 'not_reachable'));
      expect(document.getElementById('alb-audio-disclosure')!.textContent).toContain('The music files are not reachable, so no music plays.');
      expect(container.querySelector('select[aria-label="Music"]')).toBeNull();
    } finally {
      act(() => appMusicAvailability.set('available'));
    }
    expect(container.querySelector('select[aria-label="Music"]')).not.toBeNull();
  });

  it('gives the music each newly selected finding, which the engine plays as a quiet note', () => {
    const finding = { id: 'f-sirius', evidenceClass: 'catalog_matched', sourceDetection: { xPx: 10, yPx: 10 } } as unknown as CelestialFinding;
    renderViewport();
    expect(appMusicSelection.get()).toBeNull();
    renderViewport(finding);
    expect(appMusicSelection.get()).toMatchObject({ id: 'f-sirius', evidenceClass: 'catalog_matched', temperatureK: null });
    renderViewport();
    expect(appMusicSelection.get()).toBeNull();
  });

  it('on a phone, credits each piece once it has been heard, and keeps it', () => {
    asPhone();
    renderViewport();
    clickAudio();
    act(() => appHeardMusic.add('recording'));
    const credits = () => Array.from(container.querySelectorAll('.alb-audio-credits li'), (li) => li.textContent);
    expect(credits()).toEqual([...audioCreditLines(appHeardMusic.get())]);
    expect(credits()).toContain(RECORDING.credit);
    clickAudio();
    clickAudio();
    expect(credits()).toContain(RECORDING.credit);
  });
});

describe('each test starts with nothing heard (web-audio-order-1)', () => {
  // In file order: the first test hears a piece; the second must not see it, whatever ran before
  it('hears a piece in one test', () => {
    act(() => appHeardMusic.add('recording'));
    expect(appHeardMusic.get()).toEqual(['recording']);
  });

  it('starts the next test with nothing heard, so the credits are the engine works alone', () => {
    expect(appHeardMusic.get()).toEqual([]);
    asPhone();
    renderViewport();
    clickAudio();
    expect(Array.from(container.querySelectorAll('.alb-audio-credits li'), (li) => li.textContent)).toEqual([...AUDIO_CREDIT_LINES]);
  });
});
