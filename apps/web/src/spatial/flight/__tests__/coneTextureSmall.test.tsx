// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { resetDrawnPhotos } from '../../../reveal/drawnPhoto.js';

// cone-texture-small-one (SPATIAL's walk of the flight, 30 Nov, break five): opening Sample photo's view held a frame about
// 130 ms, most of it one texSubImage2D of the photo's full pixels (80 ms in the profile, both sizes). The cone draws the
// photo small, so a photo larger than CONE_TEXTURE_MAX_PX is decoded off the frame and drawn into a canvas no larger,
// which is the texture that uploads; a photo already that small keeps its own texture, at once. jsdom has no WebGL 2 or 2D
// canvas, so three.js's renderer and loader and the canvas's context are stood in for.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const gl = vi.hoisted(() => ({ loads: [] as Array<{ url: string; done: (texture: unknown) => void }>, scenes: [] as unknown[] }));
vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  class Renderer {
    setPixelRatio() {}
    setClearColor() {}
    setSize() {}
    render(scene: unknown) {
      gl.scenes.push(scene);
    }
    dispose() {}
  }
  class Loader {
    load(url: string, done: (texture: unknown) => void) {
      gl.loads.push({ url, done });
    }
  }
  return { ...actual, WebGLRenderer: Renderer, TextureLoader: Loader };
});

const { ConeLayer, CONE_TEXTURE_MAX_PX, coneTextureSize } = await import('../ConeLayer.js');
const { CONE_ORBIT_START, coneGeometryOf, coneStarView } = await import('../coneView.js');
const THREE = await import('three');

function there(): ObservationSession {
  const base = createSyntheticCalibratedSession();
  const session = { ...base, sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', width: 4032, height: 3024, durationMs: 0 }, spatialView: { ...base.spatialView, mode: 'source_2d' } } as ObservationSession;
  const star = session.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc)!;
  return dispatchAlbedianAction(session, { type: 'space.enter', requestId: 'go', expectedViewRevision: session.viewRevision, findingId: star.id, distancePolicy: 'measured_or_estimated' }).session;
}

let container: HTMLDivElement;
let root: Root;
const drawn: Array<{ canvas: HTMLCanvasElement; args: unknown[] }> = [];
beforeEach(() => {
  gl.loads.length = 0;
  gl.scenes.length = 0;
  drawn.length = 0;
  resetDrawnPhotos();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const canvas = this;
    return { drawImage: (...args: unknown[]) => drawn.push({ canvas, args }) } as never;
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  resetDrawnPhotos();
  vi.restoreAllMocks();
});

function draw(session: ObservationSession) {
  const view = coneStarView(session, CONE_ORBIT_START, 1440, 900)!;
  const geometry = coneGeometryOf(session)!;
  act(() => root.render(createElement(ConeLayer, { session, view, geometry, keepOut: [], onDrag: () => {}, onWheel: () => {} })));
}
const map = () => {
  const scene = gl.scenes.at(-1) as InstanceType<typeof THREE.Scene>;
  const mesh = scene.children.find((child) => child instanceof THREE.Mesh) as InstanceType<typeof THREE.Mesh>;
  return { visible: mesh.visible, map: (mesh.material as InstanceType<typeof THREE.MeshBasicMaterial>).map };
};
/** A loaded texture whose picture is `w` by `h`, its decode resolving when the test says. */
function loaded(w: number, h: number) {
  let decoded!: () => void;
  const image = { naturalWidth: w, naturalHeight: h, decode: () => new Promise<void>((r) => (decoded = r)) };
  const texture = new THREE.Texture(image as never);
  return { texture, image, decode: () => decoded() };
}

describe('the cone draws the photo from a texture no larger than it needs (cone-texture-small-one)', () => {
  it('the size: the same for a photo within the bound, else scaled whole to it on the longest side', () => {
    expect(coneTextureSize(1920, 1080)).toEqual([1920, 1080]);
    expect(coneTextureSize(4032, 3024)).toEqual([CONE_TEXTURE_MAX_PX, 1536]);
    expect(coneTextureSize(3024, 4032)).toEqual([1536, CONE_TEXTURE_MAX_PX]);
    expect(coneTextureSize(0, 1080)).toBeNull();
  });

  it("a phone's twelve-megapixel photo: decoded first, then drawn into a 2048 by 1536 canvas, which is the cone's texture", async () => {
    draw(there());
    const big = loaded(4032, 3024);
    act(() => gl.loads[0]!.done(big.texture));
    // nothing drawn from the full photo while it decodes: no picture yet, none in its place
    expect(drawn).toEqual([]);
    expect(map().visible).toBe(false);
    await act(async () => {
      big.decode();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(drawn).toHaveLength(1);
    expect(drawn[0]!.args).toEqual([big.image, 0, 0, 2048, 1536]);
    expect([drawn[0]!.canvas.width, drawn[0]!.canvas.height]).toEqual([2048, 1536]);
    const now = map();
    expect(now.visible).toBe(true);
    expect(now.map).toBeInstanceOf(THREE.CanvasTexture);
    expect((now.map as InstanceType<typeof THREE.CanvasTexture>).image).toBe(drawn[0]!.canvas);
    expect(now.map!.colorSpace).toBe(THREE.SRGBColorSpace);
  });

  it('a photo within the bound keeps its own texture, shown at once', () => {
    draw(there());
    const small = loaded(1920, 1080);
    act(() => gl.loads[0]!.done(small.texture));
    expect(drawn).toEqual([]);
    expect(map().visible).toBe(true);
    expect(map().map).toBe(small.texture);
  });
});
