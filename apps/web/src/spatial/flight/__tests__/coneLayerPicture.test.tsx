// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationSession } from '@albedian/contracts';
import { dispatchAlbedianAction } from '@albedian/observation';
import { createSyntheticCalibratedSession } from '@albedian/observation/testing';
import { madeDisplayCopy } from '../../../reveal/__tests__/displayCopyServer.js';
import { resetDrawnPhotos } from '../../../reveal/drawnPhoto.js';

// heic-display-one: the cone's photo is the picture the stage draws: the original, or where the browser cannot decode it
// the photo's exact display copy, mapped by its stored frame. jsdom has no WebGL 2, so three.js's renderer and loader are
// stood in for here; the scene the layer builds is its own.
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

const { ConeLayer } = await import('../ConeLayer.js');
const { CONE_ORBIT_START, coneGeometryOf, coneStarView, coneSceneOf } = await import('../coneView.js');
const THREE = await import('three');

function there(): ObservationSession {
  const base = createSyntheticCalibratedSession();
  const session = {
    ...base,
    sourceAsset: { ...base.sourceAsset!, mediaKind: 'image', mimeType: 'image/heic', width: 1920, height: 1080, durationMs: 0, displayOrientation: { quarterTurnsClockwise: 1, mirrored: false } },
    spatialView: { ...base.spatialView, mode: 'source_2d' },
  } as ObservationSession;
  const star = session.observationSolution!.findings.find((f) => f.evidenceClass === 'catalog_matched' && f.inferredDistancePc)!;
  return dispatchAlbedianAction(session, { type: 'space.enter', requestId: 'go', expectedViewRevision: session.viewRevision, findingId: star.id, distancePolicy: 'measured_or_estimated' }).session;
}

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  gl.loads.length = 0;
  gl.scenes.length = 0;
  resetDrawnPhotos();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  resetDrawnPhotos();
});

function draw(session: ObservationSession) {
  const view = coneStarView(session, CONE_ORBIT_START, 1440, 900)!;
  const geometry = coneGeometryOf(session)!;
  act(() => root.render(createElement(ConeLayer, { session, view, geometry, keepOut: [], onDrag: () => {}, onWheel: () => {} })));
  return { view, geometry };
}
const plane = () => {
  const scene = gl.scenes.at(-1) as InstanceType<typeof THREE.Scene>;
  return scene.children.find((child) => child instanceof THREE.Mesh) as InstanceType<typeof THREE.Mesh>;
};

describe("ConeLayer: the photo's picture on its cross-section", () => {
  it('draws the original upright, and nothing in its place until its picture has loaded', () => {
    const session = there();
    const { view, geometry } = draw(session);
    expect(gl.loads.map((l) => l.url)).toEqual([session.sourceAsset!.uri]);
    expect(plane().visible).toBe(false);
    act(() => gl.loads[0]!.done(new THREE.Texture()));
    expect(plane().visible).toBe(true);
    const uvs = (plane().geometry.getAttribute('uv') as InstanceType<typeof THREE.BufferAttribute>).array;
    expect([...uvs]).toEqual([...coneSceneOf(session, view, geometry)!.plane.uvs]);
  });

  it("draws the photo's display copy by its stored frame where the browser cannot decode the original", async () => {
    const session = there();
    const copyUrl = await madeDisplayCopy(session.sourceAsset!);
    const { view, geometry } = draw(session);
    expect(gl.loads.map((l) => l.url)).toEqual([copyUrl]);
    act(() => gl.loads[0]!.done(new THREE.Texture()));
    expect(plane().visible).toBe(true);
    const uvs = (plane().geometry.getAttribute('uv') as InstanceType<typeof THREE.BufferAttribute>).array;
    expect([...uvs]).toEqual([...coneSceneOf(session, view, geometry, undefined, 'stored')!.plane.uvs]);
    expect([...uvs]).not.toEqual([...coneSceneOf(session, view, geometry)!.plane.uvs]);
  });
});
