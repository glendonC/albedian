// @vitest-environment jsdom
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

// clip-first-frame-one (AUDIT-C's O31 on working-photo-frame-in-one): on iPhone Safari a clip element made with no
// gesture loads its metadata only, so the working screen's clip stayed hidden, waiting for a first frame that never came,
// until it played. Probed in this lane's simulator (iOS 26.5, one fresh page per way; the report
// .lead/kiro/reports/WEB-UX/clip-first-frame-one.md): the element as built, a seek to 0.001 s and a seek to 0.2 s never
// load a frame; the address with the media fragment #t=0.001 loads the clip's own first frame (readyState 4) with no play
// or pause event. So the working screen asks for
// the first frame by that fragment.
//
// clip-reveal-frame-one (the same report's last section, the lead's yes at 06:05 on 29 Nov): a clip reopened after its job
// goes to the reveal, whose stage asked for the clock's frame by a seek alone, which Safari never loads, so the clip was
// black under its marks until Play. The probe's way G (#t=0.2 with the clock at 0.2) loads the clock's frame. So every
// other stage asks for the clock's frame by the fragment at the clip's first draw, and keeps that address while the
// element lives: a seek or a stop moves the clock, and a new address would load the clip again.

function clip(uri = 'blob:clip', kind: 'image' | 'video' = 'video', clockSec = 0, mode: ObservationSession['spatialView']['mode'] = 'source_2d'): ObservationSession {
  const base = createSyntheticCalibratedSession();
  return {
    ...base,
    currentSourceTimeSec: clockSec,
    sourceAsset: { ...base.sourceAsset!, mediaKind: kind, mimeType: kind === 'image' ? 'image/jpeg' : 'video/quicktime', uri, width: 1920, height: 1080, durationMs: kind === 'image' ? 0 : 4000 },
    spatialView: { ...base.spatialView, mode },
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
const video = () => q<HTMLVideoElement>('[data-testid="source-photo-stage"] video')!;

describe("clip-first-frame-one: the working screen's clip asks for its own first frame", () => {
  it('asks for the first frame by the media fragment #t=0.001 on the working screen, then frames in once it has loaded', () => {
    stage(clip('blob:http://127.0.0.1:5181/chosen'), { frameInOnLoad: true });
    expect(video().getAttribute('src')).toBe('blob:http://127.0.0.1:5181/chosen#t=0.001');
    expect(video().style.visibility).toBe('hidden');
    act(() => video().dispatchEvent(new Event('loadeddata')));
    expect(video().style.visibility).toBe('');
    expect(video().className).toBe('is-entering');
  });

  it("asks the same of a clip opened at its upload's served address", () => {
    stage(clip('/api/media/clip/file'), { frameInOnLoad: true });
    expect(video().getAttribute('src')).toBe('/api/media/clip/file#t=0.001');
  });

  it('leaves an address that already names a fragment as it is', () => {
    stage(clip('/api/media/clip/file#t=2'), { frameInOnLoad: true });
    expect(video().getAttribute('src')).toBe('/api/media/clip/file#t=2');
  });


  it("keeps a photo's address as it is on the working screen", () => {
    stage(clip('blob:http://127.0.0.1:5181/photo', 'image'), { frameInOnLoad: true });
    expect(q<HTMLImageElement>('[data-testid="source-photo-stage"] img')!.getAttribute('src')).toBe('blob:http://127.0.0.1:5181/photo');
  });
});

describe("clip-reveal-frame-one: every other stage's clip asks for the clock's frame at its first draw", () => {
  it('asks for the frame the clock names by the media fragment', () => {
    stage(clip('blob:http://127.0.0.1:5181/chosen', 'video', 1.25));
    expect(video().getAttribute('src')).toBe('blob:http://127.0.0.1:5181/chosen#t=1.25');
  });

  it('asks for the first frame by #t=0.001 with the clock at the start, where #t=0 loads nothing on iPhone Safari', () => {
    stage(clip('/api/media/clip/file', 'video', 0));
    expect(video().getAttribute('src')).toBe('/api/media/clip/file#t=0.001');
  });

  it('keeps the address it was first drawn from while the clock moves, so a seek or a stop never loads the clip again', () => {
    stage(clip('blob:clip', 'video', 1.25));
    const first = video();
    stage(clip('blob:clip', 'video', 3.5));
    expect(video()).toBe(first);
    expect(video().getAttribute('src')).toBe('blob:clip#t=1.25');
  });

  it('asks for the clock then when the clip is drawn again, back from the sky or 3D', () => {
    stage(clip('blob:clip', 'video', 1.25));
    stage(clip('blob:clip', 'video', 2, 'catalog_3d'));
    expect(video()).toBeNull();
    stage(clip('blob:clip', 'video', 2.75));
    expect(video().getAttribute('src')).toBe('blob:clip#t=2.75');
  });

  it('asks for the new clip\'s clock when another clip takes its place', () => {
    stage(clip('blob:one', 'video', 1.25));
    stage(clip('blob:two', 'video', 0.5));
    expect(video().getAttribute('src')).toBe('blob:two#t=0.5');
  });

  it('leaves an address with a fragment of its own, and a photo\'s, as they are', () => {
    stage(clip('/api/media/clip/file#t=2', 'video', 1.25));
    expect(video().getAttribute('src')).toBe('/api/media/clip/file#t=2');
    stage(clip('blob:http://127.0.0.1:5181/photo', 'image', 1.25));
    expect(q<HTMLImageElement>('[data-testid="source-photo-stage"] img')!.getAttribute('src')).toBe('blob:http://127.0.0.1:5181/photo');
  });
});

describe("clip-first-frame-one: the viewport's working screen asks for the clip's first frame, at the phone's width and the laptop's", () => {
  const arrival: Arrival = { fileName: 'night.mov', byteSize: 2_382_523, stored: true, widthPx: 1920, heightPx: 1080, job: null, failure: null } as Arrival;
  const noop = () => {};
  const props = (session: ObservationSession, extra: Record<string, unknown>) => ({
    session,
    setSession: noop,
    selectedFinding: null,
    discoveredMedia: [],
    activeDiscoveredId: null,
    setActiveDiscoveredId: noop,
    activeDiscoveredItem: null,
    uploadedMediaUrl: 'blob:clip',
    setUploadedMediaUrl: noop,
    commandText: '',
    setCommandText: noop,
    onRunUtterance: noop,
    onSelectFinding: noop,
    onPushToTalk: noop,
    ...extra,
  });

  for (const phone of [true, false]) {
    it(`${phone ? 'phone' : 'laptop'}: the working screen's clip carries the first frame's fragment; the reveal's clip after it the clock's (clip-reveal-frame-one)`, () => {
      if (phone) (window as unknown as Record<string, unknown>).matchMedia = (query: string) => ({ matches: query.includes('max-width: 720px'), addEventListener: () => {}, removeEventListener: () => {} });
      act(() => root.render(createElement(SpatialObservatoryViewport, props(clip(), { uploadedMediaUrl: null, arrival }) as never)));
      choosePhotoOnHome(container);
      act(() => root.render(createElement(SpatialObservatoryViewport, props(clip(), { arrival }) as never)));
      expect(q('[data-testid="working-screen"]')).not.toBeNull();
      expect(video().getAttribute('src')).toBe('blob:clip#t=0.001');
      act(() => root.render(createElement(SpatialObservatoryViewport, props(clip('blob:clip', 'video', 1.5), { arrival: null }) as never)));
      expect(video().getAttribute('src')).toBe('blob:clip#t=1.5');
    });
  }
});
