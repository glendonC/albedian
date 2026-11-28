// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { choosePhotoOnHome } from '../../components/__tests__/homeEntry.js';
import { SourcePhotoStage } from '../../components/SourcePhotoStage.js';
import type { Arrival } from '../arrival.js';

vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  return { ...original, RealSkyLayer: () => null };
});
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
      return [];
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

const { SpatialObservatoryViewport } = await import('../../components/SpatialObservatoryViewport.js');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// working-photo-frame-in-one (MOTION-READY-web.md section 2, "Home to working to reveal", step 3: the photo appears in its
// reveal place on --mo-frame-in; MOTION's wait-phone-one item 4 and the lead's point at the line stamped 16:24 on 27 Nov:
// at the phone's width the photo popped in whole at 267 ms with no entrance). Measured before this unit at both widths:
// the photo's first drawn frame stood at full opacity (phone 126 ms, laptop 394 ms). The working screen's photo is now not
// drawn until its picture has loaded, then frames in on the photo alone, so the stage's black stays over the scene.

const here = path.dirname(fileURLToPath(import.meta.url));
const motionCss = fs.readFileSync(path.resolve(here, '../../styles/motion.css'), 'utf8');
const tokensCss = fs.readFileSync(path.resolve(here, '../../styles/look-tokens.css'), 'utf8');

function photo(uri = 'blob:photo', kind: 'image' | 'video' = 'image'): ObservationSession {
  const base = createSyntheticCalibratedSession();
  return {
    ...base,
    sourceAsset: { ...base.sourceAsset!, mediaKind: kind, mimeType: kind === 'image' ? 'image/jpeg' : 'video/mp4', uri, width: 3024, height: 4032, durationMs: kind === 'image' ? 0 : 4000 },
    spatialView: { ...base.spatialView, mode: 'source_2d' },
  } as ObservationSession;
}

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ variants: [], attempts: [] }), { status: 200 }));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (window as unknown as Record<string, unknown>).matchMedia;
  vi.restoreAllMocks();
});
const q = <T extends HTMLElement = HTMLElement>(s: string) => container.querySelector<T>(s);
const stage = (session: ObservationSession, extra: Record<string, unknown> = {}) =>
  act(() => root.render(createElement(SourcePhotoStage, { session, viewportWidthPx: 390, viewportHeightPx: 844, bare: true, ...extra })));
const loaded = (el: HTMLElement, event = 'load') => act(() => el.dispatchEvent(new Event(event)));

describe('working-photo-frame-in-one: the working screen\'s photo frames in once its picture has loaded', () => {
  it('draws nothing of the photo until its picture has loaded, then frames it in on the photo alone', () => {
    stage(photo(), { frameInOnLoad: true });
    const img = q<HTMLImageElement>('[data-testid="source-photo-stage"] img')!;
    expect(img.style.visibility).toBe('hidden');
    expect(img.className).toBe('');
    loaded(img);
    expect(img.style.visibility).toBe('');
    expect(img.className).toBe('is-entering');
    // The stage keeps its black over the scene: it is never faded itself
    expect(q('[data-testid="source-photo-stage"]')!.className).toBe('alb-source-stage');
  });

  it('hides a new picture again until it has loaded, then frames it in anew', () => {
    stage(photo('blob:first'), { frameInOnLoad: true });
    loaded(q('[data-testid="source-photo-stage"] img')!);
    stage(photo('blob:second'), { frameInOnLoad: true });
    const img = q<HTMLImageElement>('[data-testid="source-photo-stage"] img')!;
    expect(img.style.visibility).toBe('hidden');
    expect(img.className).toBe('');
    loaded(img);
    expect(img.className).toBe('is-entering');
  });

  it('keeps a failed job\'s 55 percent, which the frame-in ends on', () => {
    stage(photo(), { frameInOnLoad: true, dimmed: true });
    const img = q<HTMLImageElement>('[data-testid="source-photo-stage"] img')!;
    loaded(img);
    expect(img.style.opacity).toBe('0.55');
    expect(img.className).toBe('is-entering');
  });

  it('frames a clip in once its first frame has loaded', () => {
    stage(photo('blob:clip', 'video'), { frameInOnLoad: true });
    const video = q<HTMLVideoElement>('[data-testid="source-photo-stage"] video')!;
    expect(video.style.visibility).toBe('hidden');
    loaded(video, 'loadeddata');
    expect(video.style.visibility).toBe('');
    expect(video.className).toBe('is-entering');
  });

  it('leaves every other stage as it was: drawn from the start, with no entrance of its own', () => {
    stage(photo());
    const img = q<HTMLImageElement>('[data-testid="source-photo-stage"] img')!;
    expect(img.style.visibility).toBe('');
    loaded(img);
    expect(img.className).toBe('');
  });

  it('frames in on the record\'s frame-in, the 270 ms dissolve under reduced motion', () => {
    let rules = 0;
    postcss.parse(motionCss).walkRules((rule) => {
      if (rule.selector.replace(/\s+/g, ' ') !== '.alb-source-stage > img.is-entering, .alb-source-stage > video.is-entering') return;
      rules += 1;
      const decls: Record<string, string> = {};
      rule.walkDecls((d) => {
        decls[d.prop] = d.value;
      });
      expect(decls).toEqual({ animation: 'look-mo-frame-in var(--look-mo-dur-frame-in) var(--look-mo-ease-frame-in) both' });
    });
    expect(rules).toBe(1);
    expect(tokensCss).toMatch(/--look-mo-dur-frame-in: 400ms;/);
    expect(tokensCss).toMatch(/prefers-reduced-motion: reduce[\s\S]*--look-mo-dur-frame-in: 270ms;/);
  });
});

describe('working-photo-frame-in-one: the viewport frames in the working screen\'s photo, at the phone\'s width and the laptop\'s', () => {
  const arrival: Arrival = { fileName: 'night.jpg', byteSize: 2_382_523, stored: true, widthPx: 3024, heightPx: 4032, job: null, failure: null } as Arrival;
  const noop = () => {};
  const props = (session: ObservationSession, extra: Record<string, unknown>) => ({
    session,
    setSession: noop,
    selectedFinding: null,
    discoveredMedia: [],
    activeDiscoveredId: null,
    setActiveDiscoveredId: noop,
    activeDiscoveredItem: null,
    uploadedMediaUrl: 'blob:photo',
    setUploadedMediaUrl: noop,
    commandText: '',
    setCommandText: noop,
    onRunUtterance: noop,
    onSelectFinding: noop,
    onPushToTalk: noop,
    ...extra,
  });
  function open(extra: Record<string, unknown>) {
    act(() => root.render(createElement(SpatialObservatoryViewport, props(photo(), { uploadedMediaUrl: null, ...extra }) as never)));
    choosePhotoOnHome(container);
    act(() => root.render(createElement(SpatialObservatoryViewport, props(photo(), extra) as never)));
  }

  for (const phone of [true, false]) {
    it(`${phone ? 'phone' : 'laptop'}: the working screen's photo is hidden until loaded, then frames in; the reveal's photo draws as before`, () => {
      if (phone) (window as unknown as Record<string, unknown>).matchMedia = (query: string) => ({ matches: query.includes('max-width: 720px'), addEventListener: () => {}, removeEventListener: () => {} });
      open({ arrival });
      expect(q('[data-testid="working-screen"]')).not.toBeNull();
      const img = q<HTMLImageElement>('[data-testid="source-photo-stage"] img')!;
      expect(img.style.visibility).toBe('hidden');
      loaded(img);
      expect(img.className).toBe('is-entering');
      // The reveal after the job: its own stage, drawn from the start with no entrance of its own
      act(() => root.render(createElement(SpatialObservatoryViewport, props(photo(), { arrival: null }) as never)));
      const reveal = q<HTMLImageElement>('[data-testid="source-photo-stage"] img')!;
      expect(reveal.style.visibility).toBe('');
      expect(reveal.className).toBe('');
    });
  }
});
