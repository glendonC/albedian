import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import dracoWrapperUrl from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url';
import dracoWasmUrl from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url';
import type { Vec3, WcsCameraRows } from '@albedian/camera-rig';
import type { FlightCamera } from './flightFrame.js';
import { craftModelUrl, type Craft } from './crafts.js';
import { NO_LIFT, craftFrameRadiusM, craftHeadingOf, craftSceneOf, easeClearLift, fitFramingClearOf, fitFramingToBand, laptopCraftFraming, liftOf, lifted, phoneBandOf, type CraftFraming, type DrawnLift, type ScreenBox } from './craftScene.js';
import { addEdgeLight, craftFrameLighting, createEdgeLightUniforms, type EdgeLightUniforms } from './craftEdgeLight.js';
import { markFillOcclusion } from './craftFillOcclusion.js';
import { poseWeights, posesOf, posesReport, sceneWithClips, setPoses, type CraftPoses } from './craftPoses.js';
import { ALIVE_TAU, aliveFraming, aliveRotation, chaseAxes, diameterPerHeight, rotatedAboutCentre, screenBoxOfParts, type AliveSignals, type CraftPart } from './craftAlive.js';
import { rowsBetween } from './backFromFlight.js';
import { brightestSkyDirection, CRAFT_SKY_SIZE, CRAFT_SKY_URL, environmentRotationRows, keyLight, skyIntegralOfPixels, type CraftSkyLight, type LightCandidate, type SkyRim } from './craftLight.js';
import { loadPanoramaRegistration } from '../sky/skyRegistration.js';
import { arrivedFlightCamera } from './arrival.js';
import { skyPictureSourceOf } from '../sky/skyPicture.js';

/**
 * pilot-1: a NASA model drawn in the photo's own view during the flight through the stars, a few metres ahead of the
 * camera at the framing point and turned toward the star flown to. Its own canvas sits over the star layer. No words
 * and no movement of its own: it moves only because the flight's camera does.
 *
 * craft-light-one (ruled 15:34 and 16:08 on 24 Nov): lit by the brightest real source where the camera is (beside the
 * star flown to, that star, in its catalog tint; near Earth, the Sun), its only fill the sky's own light (the starless
 * glow scaled to the catalog's summed starlight), tone mapped with ACES and exposed for the side the camera sees at
 * middle grey (craftLight.ts). Nothing lights it that is not there.
 * craft-light-two (DECIDED-BY-LEAD on LOOK's pictures): the sky fills at four to one whatever the star, the Milky Way's
 * brightest sky is a second light at half the key, and the meter counts every light (craftLighting).
 *
 * craft-cache-one (DECIDED-BY-LEAD 15:59): one renderer and one model loader for the whole flight, each parsed model kept
 * by its address so a switch back draws at once, the oldest beyond MODEL_CACHE_SIZE and every one on leaving disposed
 * (geometry, materials, textures). The picture of a craft is unchanged.
 *
 * craft-switch-motion-1 (MOTION-READY-web.md section eight, ruled 12:41 and 12:43): switching craft, the outgoing craft
 * frames out from the press (look-mo-frame-out) while still drawn from the camera every frame, copied into its own
 * canvas after its render; the incoming one frames in (look-mo-frame-in) from the first frame its model is drawn; the
 * two overlap and neither waits. Under Reduce Motion the tokens make both the 270 ms dissolve.
 */

type CraftState = 'loading' | 'drawn' | 'failed';

const NO_CANDIDATES: readonly LightCandidate[] = [];

/** How many parsed models one flight keeps: the craft shown and the two before it (each up to about 18 MB on a phone). */
export const MODEL_CACHE_SIZE = 3;

/** A model loader for one flight: one Draco decoder (its workers and wasm kept warm) and one glTF loader. */
export interface ModelLoader {
  load(url: string): Promise<THREE.Group>;
  dispose(): void;
}

/** Loads NASA models (Draco compressed as NASA publishes them), the decoder from three's own files as Vite serves them. */
export function createModelLoader(): ModelLoader {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((asked) => (asked.endsWith('draco_wasm_wrapper.js') ? dracoWrapperUrl : asked.endsWith('draco_decoder.wasm') ? dracoWasmUrl : asked));
  const draco = new DRACOLoader(manager);
  draco.setDecoderPath('/draco/');
  const loader = new GLTFLoader(manager);
  loader.setDRACOLoader(draco);
  // craft-alive-two: the scene with its file's animations kept on it, where the suit's three poses are
  return { load: (url) => loader.loadAsync(url).then(sceneWithClips), dispose: () => draco.dispose() };
}

/** The renderer's part the layer uses: three's WebGLRenderer, or a test's stand-in. */
export interface CraftRenderer {
  setPixelRatio(ratio: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  setClearColor(color: number, alpha: number): void;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  clear(): void;
  dispose(): void;
  /** Set on three's renderer (ACES and the metered exposure); a stand-in may leave them be. */
  toneMapping?: THREE.ToneMapping;
  toneMappingExposure?: number;
  /** craft-compile-one: three's own asynchronous compile, and one texture's upload; a stand-in may have neither. */
  compileAsync?(scene: THREE.Object3D, camera: THREE.Camera, targetScene?: THREE.Scene | null): Promise<unknown>;
  initTexture?(texture: THREE.Texture): void;
}

const makeWebGlRenderer = (canvas: HTMLCanvasElement): CraftRenderer => new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true });

/** The textures a model's materials hold, each once. */
function texturesOf(model: THREE.Object3D): THREE.Texture[] {
  const found = new Set<THREE.Texture>();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!material) continue;
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) found.add(value);
    }
  });
  return [...found];
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * craft-compile-one (DECIDED-BY-LEAD 22:31: a craft's first load never stops the page): what a new model needs on the
 * GPU is made before it is shown, so no frame waits for it: its programs compiled by three's own asynchronous compile
 * against the flight's scene (its lights and environment, so the programs are the ones its draws use; the browser's
 * parallel compile where it has one), then its textures uploaded one a frame. A renderer without these (a test's
 * stand-in) shows it at once, as before; a compile that fails leaves the first draw to compile, as before.
 */
function readyOnGpu(g: CraftGpu, model: THREE.Object3D): Promise<void> {
  const r = g.renderer;
  if (!r.compileAsync && !r.initTexture) return Promise.resolve();
  let ready = g.ready.get(model);
  if (!ready) {
    ready = (async () => {
      if (r.compileAsync) await r.compileAsync(model, g.camera, g.scene).catch(() => undefined);
      if (r.initTexture) {
        for (const texture of texturesOf(model)) {
          await nextFrame();
          r.initTexture(texture);
        }
      }
      await nextFrame();
    })();
    g.ready.set(model, ready);
  }
  return ready;
}

/** Frees what a model holds on the GPU: its geometry, its materials and their textures. */
export function disposeModel(model: THREE.Object3D): void {
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!material) continue;
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
      material.dispose();
    }
  });
}

interface CachedModel {
  readonly model: THREE.Group;
  readonly centre: [number, number, number];
  readonly radius: number;
  readonly size: Vec3;
  /** craft-ao-fill-one: how many of the model's meshes are drawn with the sky fill's occlusion, of how many, as "n/m". */
  readonly fillAo: string;
  /** craft-alive-two: the suit's three poses when its file carries them (craftPoses.ts), else none. */
  readonly poses: CraftPoses | null;
  /** craft-phone-frame-one: each of its meshes' own box in the model's units, as loaded. */
  readonly parts: readonly CraftPart[];
}

interface CraftGpu {
  /** craft-alive-shoulder-one: where the craft drawn last stands on screen, CSS pixels. */
  lastBox?: { x0: number; y0: number; x1: number; y1: number } | null;
  /** craft-phone-frame-two: the framed size the craft drawn last was drawn at, CSS pixels across. */
  lastDiameterPx?: number | null;
  /** craft-alive-two: the poses the craft drawn last was drawn in (posesReport). */
  lastPoses?: string;
  renderer: CraftRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  holder: THREE.Group;
  key: THREE.DirectionalLight;
  /** craft-light-two: the second light, from the Milky Way's brightest sky. */
  galaxy: THREE.DirectionalLight;
  /** chase-light-one: the edge light every model of this renderer shares (craftEdgeLight.ts). */
  edge: EdgeLightUniforms;
  /** The sky the craft takes its fill from, loading once a flight: its light summed over the sphere and where it is brightest, or none. */
  sky: Promise<CraftSkyLight | null>;
  /** That light once a craft is drawn with it; none until then (no fill, no second light). */
  skyLight: CraftSkyLight | null;
  /** The model drawn now and the craft it is drawn as, none while the incoming one loads. */
  shown: Shown | null;
  /** The craft framing out after a switch, drawn into its own canvas until its frame-out ends. */
  leaving: Shown | null;
  /** craft-compile-one: each model made ready on this renderer once, before it is first shown. */
  ready: WeakMap<THREE.Object3D, Promise<void>>;
}

interface Shown {
  readonly cached: CachedModel;
  readonly craft: Craft;
  /** The model's address, which keeps it in the cache while it is on screen. */
  readonly url: string;
  readonly frameRadius: number;
  /** craft-star-clear-steer-one version two: the clearance's lift as drawn last, and when (performance.now, ms). */
  clearLift?: DrawnLift;
  /** craft-band-ease-one: the arrival's own clearance lift as drawn last (easeClearLift's state, apart from the steered one). */
  arrivalLift?: { clearLift?: DrawnLift };
  /** craft-handover-ease-one: the framing, axes and heading the craft was last drawn with, and whether steered. */
  lastDrawn?: HandedPose & { steered: boolean };
  /** craft-handover-ease-one: where the craft stood when its framing changed hands, eased out from `atMs`. */
  handover?: HandedPose & { atMs: number };
}

/** craft-handover-ease-one: what the craft is drawn from: its framing, its model's forward and up, and the way it flies. */
interface HandedPose {
  framing: CraftFraming;
  forward: Vec3;
  up: Vec3;
  heading: Vec3;
  /**
   * suit-handover-lean-one (AUDIT-D's flight measure on main 5fe7afd71): the pose the chase adds about the craft's own
   * axes (aliveRotation, row-major), none at rest. The suit leans 20 degrees even at rest speed, so it goes over with the
   * rest of the hand-over; on main it came in whole on the chase's first frame (the suit hopped 34 px).
   */
  rotation: readonly number[] | null;
}

/** A rotation's rows as axes (none is no turn), for rowsBetween. */
const rotationRows = (m: readonly number[] | null): WcsCameraRows =>
  m ? { x: [m[0]!, m[1]!, m[2]!], y: [m[3]!, m[4]!, m[5]!], z: [m[6]!, m[7]!, m[8]!] } : { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/** suit-handover-lean-one: the rotation `share` of the way from `a` to `b` along the shortest turn; none where both are none. */
function rotationBetween(a: readonly number[] | null, b: readonly number[] | null, share: number): readonly number[] | null {
  if (!a && !b) return null;
  const r = rowsBetween(rotationRows(a), rotationRows(b), share);
  return [...r.x, ...r.y, ...r.z];
}

/**
 * craft-handover-ease-one (SPATIAL's walk of the flight, 30 Nov, break eight): where the flight is handed to the steering
 * frame the craft changes hands, from the page's framing seen at rest to the chase's framing seen from behind, and back;
 * on main it went in one frame (167 px and two thirds larger on the laptop, 66 px on the phone). The place, the size, the
 * way it faces and the way it flies now go over from where it was drawn, on a smoothstep over HANDOVER_EASE_S, so it never
 * hops; at once under Reduce Motion, as the clearance's lift.
 *
 * How long: the speed's own settling, three of its time constants (ALIVE_TAU.speed), so the craft settles in behind as
 * the flight comes up to its speed and the chase falls back with it. Three of the brake's (0.6 s) left the box of a craft
 * turning from side on to behind moving 4.7 px beyond its neighbours in one frame on the laptop (AUDIT-D's hop is 3 px);
 * at 1.2 s the most is 2.2 px.
 */
export const HANDOVER_EASE_S = 3 * ALIVE_TAU.speed;

/**
 * suit-readout-place-one: what the readout's place reads of the craft as last drawn: its box (CSS pixels, the placed
 * box for its framing, so it moves with the rise, the bank and the hand-over, not with each limb), whether it was drawn
 * in the chase, when its hand-over to the chase settles while one is going on, and which craft it is.
 */
export interface CraftDrawn {
  box: { left: number; top: number; right: number; bottom: number } | null;
  chase: boolean;
  handoverEndsAtMs: number | null;
  craftId: string | null;
}

/** The craft as `g` last drew it for the steering frame `s` (CraftDrawn). */
function craftDrawnOf(g: CraftGpu, s: Steer | undefined): CraftDrawn {
  const b = g.lastBox;
  const chase = Boolean(s?.alive && s.craftRows);
  const h = g.shown?.handover;
  return {
    box: b ? { left: b.x0, top: b.y0, right: b.x1, bottom: b.y1 } : null,
    chase,
    handoverEndsAtMs: chase && h ? h.atMs + HANDOVER_EASE_S * 1000 : null,
    craftId: g.shown?.craft.id ?? null,
  };
}

/** A craft's forward and up as a square set of axes (z forward, y up made square to it, x across), for one turn between two. */
function axesRows(forward: Vec3, up: Vec3): WcsCameraRows {
  const fn = Math.hypot(...forward) || 1;
  const z: Vec3 = [forward[0] / fn, forward[1] / fn, forward[2] / fn];
  const along = up[0] * z[0] + up[1] * z[1] + up[2] * z[2];
  const yRaw: Vec3 = [up[0] - z[0] * along, up[1] - z[1] * along, up[2] - z[2] * along];
  const yn = Math.hypot(...yRaw) || 1;
  const y: Vec3 = [yRaw[0] / yn, yRaw[1] / yn, yRaw[2] / yn];
  return { x: [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]], y, z };
}

/** The unit direction `share` of the way from `a` to `b`, along their plane; `b` where they stand opposite. */
function towardUnit(a: Vec3, b: Vec3, share: number): Vec3 {
  const v: Vec3 = [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share, a[2] + (b[2] - a[2]) * share];
  const n = Math.hypot(v[0], v[1], v[2]);
  return n > 1e-9 ? [v[0] / n, v[1] / n, v[2] / n] : b;
}

/**
 * The pose the craft is drawn from this frame: the one asked for, or, for HANDOVER_EASE_S after it changed hands (the
 * steering frame taking it or giving it back), eased there from the pose it was last drawn with.
 */
function handedOver(shown: Shown, steered: boolean, asked: HandedPose | null, reduced: boolean, nowMs: number): HandedPose | null {
  const last = shown.lastDrawn;
  if (asked && last && last.steered !== steered && !reduced) shown.handover = { framing: last.framing, forward: last.forward, up: last.up, heading: last.heading, rotation: last.rotation, atMs: nowMs };
  const h = shown.handover;
  if (!h || !asked || reduced) {
    if (reduced) shown.handover = undefined;
    return asked;
  }
  // smoothstep over HANDOVER_EASE_S: it leaves where the craft was drawn at rest and arrives at rest, so no frame leaps
  const t = Math.min(1, Math.max(0, nowMs - h.atMs) / 1000 / HANDOVER_EASE_S);
  if (t >= 1) {
    shown.handover = undefined;
    return asked;
  }
  const left = 1 - t * t * (3 - 2 * t);
  const lift = liftOf(asked.framing, h.framing);
  // the way it faces turned as one frame along the shortest rotation (forward and up together), never each alone; the
  // way it flies (toward the star at rest, along the chase's look while steered) turned with it
  const turned = rowsBetween(axesRows(h.forward, h.up), axesRows(asked.forward, asked.up), 1 - left);
  return {
    framing: lifted(asked.framing, { dx: lift.dx * left, dy: lift.dy * left, scale: Math.pow(lift.scale, left) }),
    forward: turned.z,
    up: turned.y,
    heading: towardUnit(h.heading, asked.heading, 1 - left),
    rotation: rotationBetween(h.rotation, asked.rotation, 1 - left),
  };
}

/**
 * phone-star-open-one: `shiftPx`, the steering frame's shift on the window beyond the camera's own (heldStar.ts).
 * floor-alive-one: `riseShare`, the suit's rise at the floor above its framing point, a share of the window's height.
 * craft-star-clear-steer-one: `clearOfPx`, on the phone the box about the star flown to that the craft keeps clear of
 * while the star is held at its resting point (markClearOf), CSS pixels as drawn.
 */
type Steer = { positionPc: Vec3; rows: WcsCameraRows; craftRows?: WcsCameraRows; alive?: AliveSignals; shiftPx?: readonly [number, number]; riseShare?: number; clearOfPx?: ScreenBox; reduced?: boolean };

interface CraftSkySource {
  readonly copy: HTMLCanvasElement;
  readonly integral: number;
  readonly rotation: THREE.Matrix4;
  /** craft-light-two: where the sky is brightest, the second light's source. */
  readonly galaxy: SkyRim | null;
}

/** The decoded sky, once a page: each flight builds its own environment from it but loads and sums it once. */
let craftSkySource: Promise<CraftSkySource> | null = null;

/**
 * The glow at the craft sky's size, decoded and shrunk off the main thread (createImageBitmap's resize), so building
 * the craft's sky costs Go there no 6000 px decode (AUDIT-D, 18:18); a browser without the resize options decodes it
 * off the main thread at full size and the canvas below shrinks it.
 */
export async function smallCraftSky(): Promise<ImageBitmap | HTMLImageElement> {
  // On a phone the glow's half-side copy, the file the glow itself is kept from there, so the page fetches one of them
  const response = await fetch(skyPictureSourceOf(CRAFT_SKY_URL));
  if (!response.ok) throw new Error('craft sky');
  const blob = await response.blob();
  try {
    return await createImageBitmap(blob, { resizeWidth: CRAFT_SKY_SIZE.width, resizeHeight: CRAFT_SKY_SIZE.height, resizeQuality: 'high' });
  } catch {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

async function decodeCraftSky(): Promise<CraftSkySource> {
  const [source, registration] = await Promise.all([smallCraftSky(), loadPanoramaRegistration()]);
  // The environment and the sum, both from one small copy of the same pixels (a fill needs no detail)
  const copy = document.createElement('canvas');
  copy.width = CRAFT_SKY_SIZE.width;
  copy.height = CRAFT_SKY_SIZE.height;
  const ctx = copy.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('craft sky');
  ctx.drawImage(source, 0, 0, copy.width, copy.height);
  if ('close' in source) source.close();
  const pixels = ctx.getImageData(0, 0, copy.width, copy.height).data;
  const integral = skyIntegralOfPixels(pixels, copy.width, copy.height);
  const galaxy = brightestSkyDirection(pixels, copy.width, copy.height, registration);
  const r = environmentRotationRows(registration);
  const rotation = new THREE.Matrix4().set(r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, 0, 0, 0, 1);
  return { copy, integral, rotation, galaxy };
}

/** The sky the craft takes its fill from: the starless glow, turned to where the registration puts it, as a PMREM. */
/** The decoded and summed sky, once a page; a failure is asked again next time. */
function craftSkySourceOnce(): Promise<CraftSkySource> {
  craftSkySource ??= decodeCraftSky().catch((error: unknown) => {
    craftSkySource = null;
    throw error;
  });
  return craftSkySource;
}

/**
 * craft-compile-one: the craft's sky decoded, copied and summed while the reveal is at rest (its copy into a canvas and
 * its sum were 19 to 25 ms of the first craft's pick), so the first craft of a flight only builds its environment.
 */
export function prepareCraftSky(): void {
  craftSkySourceOnce().catch(() => undefined);
}

async function loadCraftSky(renderer: THREE.WebGLRenderer, scene: THREE.Scene, alive: () => boolean): Promise<CraftSkyLight | null> {
  const { copy, integral, rotation, galaxy } = await craftSkySourceOnce();
  // craft-compile-one: the environment is built on a frame of its own, not in the task that mounts the layer at the pick
  await nextFrame();
  if (!alive()) return null;
  const tex = new THREE.CanvasTexture(copy);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(tex).texture;
  pmrem.dispose();
  tex.dispose();
  scene.environmentRotation.setFromRotationMatrix(rotation);
  return { integral, galaxy };
}

/**
 * One frame: the outgoing craft, if any, rendered and copied into its own canvas; then the craft shown (or a clear canvas
 * while it loads). True when the craft shown was drawn.
 */
function drawFrame(gpu: CraftGpu, camera: FlightCamera, candidates: readonly LightCandidate[], steer: Steer | undefined, framing: CraftFraming | undefined, glCanvas: HTMLCanvasElement | null, outCanvas: HTMLCanvasElement | null, phone = false, reduced = false): boolean {
  if (gpu.leaving && outCanvas && glCanvas) {
    if (drawCraft(gpu, gpu.leaving, camera, candidates, steer, framing, phone, reduced)) {
      if (outCanvas.width !== glCanvas.width) outCanvas.width = glCanvas.width;
      if (outCanvas.height !== glCanvas.height) outCanvas.height = glCanvas.height;
      const ctx = outCanvas.getContext('2d');
      ctx?.clearRect(0, 0, outCanvas.width, outCanvas.height);
      ctx?.drawImage(glCanvas, 0, 0);
    }
  }
  if (!gpu.shown) {
    gpu.holder.clear();
    gpu.renderer.clear();
    return false;
  }
  return drawCraft(gpu, gpu.shown, camera, candidates, steer, framing, phone, reduced);
}

/**
 * The parts a craft stands whole by: its meshes' own boxes, or its body's box for a craft framed by its body (the Van
 * Allen Probes, whose wire antennas run far off any screen by design), or its whole box where it has no mesh.
 */
function fitPartsOf(shown: Shown): readonly CraftPart[] {
  const c = shown.cached.centre;
  const r = shown.craft.frameByBodyRadiusM;
  const half: Vec3 = r ? [r, r, r] : [shown.cached.size[0] / 2, shown.cached.size[1] / 2, shown.cached.size[2] / 2];
  if (!r && shown.cached.parts.length > 0) return shown.cached.parts;
  return [{ min: [c[0] - half[0], c[1] - half[1], c[2] - half[2]], max: [c[0] + half[0], c[1] + half[1], c[2] + half[2]] }];
}

function drawCraft(gpu: CraftGpu, shown: Shown, flightCamera: FlightCamera, candidates: readonly LightCandidate[], steer?: Steer, framing?: CraftFraming, phone = false, reducedAsked = false): boolean {
  // phone-star-open-one: drawn through the steering frame's shift, as the stars are
  const camera = steer?.shiftPx ? arrivedFlightCamera(flightCamera, steer.shiftPx) : flightCamera;
  // craft-alive-one: while steered, the craft seen from behind along its line of flight, framed to a third of the
  // frame's height and falling back with speed, then leaning and banking about its own centre (craftAlive.ts)
  const alive = steer?.alive && steer.craftRows ? steer.alive : null;
  // craft-alive-shoulder-one (DECIDED-BY-LEAD 25 Nov 06:40): over the shoulder, sized by its height to a third of the
  // frame at rest and set at the chase's share of the width, the star ahead in the open side
  const axes = alive ? chaseAxes(shown.craft.flightForward, shown.craft.flightUp) : null;
  const framed = alive && axes ? aliveFraming(framing ?? laptopCraftFraming(camera), alive, { viewportWidthPx: camera.viewportWidthPx, diameterPerHeight: diameterPerHeight(shown.frameRadius, shown.cached.size, axes.up), phone }) : framing;
  // floor-alive-one: at the floor the suit rises and settles above its framing point, before the phone's band fits it
  const risenFraming = framed && steer?.riseShare ? { ...framed, yPx: framed.yPx - steer.riseShare * camera.viewportHeightPx } : framed;
  // craft-handover-ease-one: the change of hands eased from where the craft was drawn (handedOver)
  const steered = alive !== null;
  const forwardAsked = axes ? axes.forward : shown.craft.modelForward;
  const upAsked = axes ? axes.up : shown.craft.modelUp;
  const headingAsked = craftHeadingOf(camera, steer);
  const rotationAsked = alive && steer?.craftRows ? aliveRotation(shown.craft.kind, steer.craftRows, alive) : null;
  const handed = handedOver(shown, steered, risenFraming && headingAsked ? { framing: risenFraming, forward: forwardAsked, up: upAsked, heading: headingAsked, rotation: rotationAsked } : null, steer?.reduced === true, performance.now());
  const seen = { ...shown.craft, modelForward: handed ? handed.forward : forwardAsked, modelUp: handed ? handed.up : upAsked };
  const heading = handed ? handed.heading : headingAsked ?? undefined;
  let frameNow = handed ? handed.framing : risenFraming;
  // suit-handover-lean-one: the chase's added pose eased with the rest of the hand-over
  const rotation = handed ? handed.rotation : rotationAsked;
  const fitParts = fitPartsOf(shown);
  const place = (f: CraftFraming | undefined) => {
    const s = craftSceneOf(camera, seen, shown.cached.centre, shown.cached.radius, steer, f, shown.frameRadius, heading);
    if (!s) return null;
    const m = rotation ? rotatedAboutCentre(s.modelMatrix, shown.cached.centre, rotation) : s.modelMatrix;
    return { scene: s, modelMatrix: m, box: screenBoxOfParts(m, s.clipMatrix, fitParts, camera.viewportWidthPx, camera.viewportHeightPx) };
  };
  // craft-phone-frame-two (DECIDED-BY-LEAD 28 Nov 05:37): on the phone the craft takes its arrival place fitted to the
  // craft as drawn there, whole inside the window's sides and then clear of the star's mark at its resting point (up,
  // and smaller only where up is not enough), moving toward that place on the arrival's own share, so it never jumps
  const arrival = phone && !steer && frameNow?.arrival ? frameNow.arrival : null;
  if (arrival) {
    const restBand = phoneBandOf(arrival.to, camera.viewportWidthPx);
    const boxAt = (f: CraftFraming) => place(f)?.box ?? null;
    const whole = restBand ? fitFramingToBand(arrival.to, restBand, boxAt) : null;
    const fitted = restBand ? fitFramingClearOf(arrival.to, restBand, arrival.clearOfPx, boxAt) : null;
    // craft-band-ease-one (SPATIAL's walk of main 609df3106; the lead 14:31, the cause measured 14:55): the clearance's
    // lift above the star's mark beyond the band's own place, asked only while the craft's box as drawn reaches the mark's
    // clearance, went from 43 px to none in one frame as the turning model's box left it (the craft dropped 32 px at the
    // arrival's share). It eases in and out on the brake's own smoothing, as craft-star-clear-steer-one version two eases
    // it while steered; at once under Reduce Motion
    shown.arrivalLift ??= {};
    const lift = whole && fitted ? easeClearLift(shown.arrivalLift, liftOf(whole.framing, fitted.framing), performance.now(), reducedAsked, whole.framing.diameterPx) : NO_LIFT;
    const to = whole ? lifted(whole.framing, lift) : fitted ? fitted.framing : arrival.to;
    const s = arrival.share;
    const from = arrival.from;
    frameNow = { ...from, xPx: from.xPx + (to.xPx - from.xPx) * s, yPx: from.yPx + (to.yPx - from.yPx) * s, diameterPx: from.diameterPx + (to.diameterPx - from.diameterPx) * s };
  }
  let placed = place(frameNow);
  if (!placed) return false;
  // craft-phone-frame-one (DECIDED-BY-LEAD 27 Nov 17:48): on the phone the craft stands whole between the top bar and
  // the readout, at rest, at the arrival and while steered, measured from its parts' boxes as drawn (its pose included)
  const band = phone && frameNow ? phoneBandOf(frameNow, camera.viewportWidthPx) : null;
  let drawnFraming = frameNow;
  if (band && frameNow && placed.box) {
    const tried = new Map<CraftFraming, NonNullable<ReturnType<typeof place>>>();
    const boxAt = (f: CraftFraming) => {
      const at = place(f);
      if (at) tried.set(f, at);
      return at?.box ?? null;
    };
    // craft-star-clear-steer-one: while the star flown to is held at its resting point, clear of its mark as at the
    // arrival's resting place (up first, smaller only where up is not enough); the clearance fitted to the framing before
    // the suit's rise and the rise then added on top, so the rise is never taken up by the clearance (floor-alive-one)
    const clear = steer?.clearOfPx;
    const riseNow = steer?.riseShare ? steer.riseShare * camera.viewportHeightPx : 0;
    const plain = fitFramingToBand(frameNow, band, boxAt);
    const rested = clear && framed && riseNow ? fitFramingClearOf(framed, band, clear, boxAt) : null;
    const risen = rested ? { ...rested.framing, yPx: rested.framing.yPx - riseNow } : frameNow;
    const cleared = clear && plain ? fitFramingClearOf(risen, band, clear, boxAt) : null;
    // version two (AUDIT-D's verdict): the clearance's lift beyond the band's own place eased in and out on the brake's
    // own smoothing (ALIVE_TAU.brake), so it never hops where the box first reaches the star's mark or where the hold
    // ends; under Reduce Motion it stands at once. Whole in the band on every frame.
    const lift = easeClearLift(shown, plain && cleared ? liftOf(plain.framing, cleared.framing) : NO_LIFT, performance.now(), steer?.reduced === true, plain?.framing.diameterPx ?? 0);
    const fit = plain && (lift.dx !== 0 || lift.dy !== 0 || lift.scale !== 1) ? fitFramingToBand(lifted(plain.framing, lift), band, boxAt) : plain;
    const at = fit ? tried.get(fit.framing) : undefined;
    if (at && fit) {
      placed = at;
      drawnFraming = fit.framing;
    }
  }
  const { scene, modelMatrix } = placed;
  if (gpu.holder.children.length !== 1 || gpu.holder.children[0] !== shown.cached.model) {
    gpu.holder.clear();
    gpu.holder.add(shown.cached.model);
  }
  gpu.holder.matrix.fromArray(modelMatrix);
  // craft-handover-ease-one: where it was drawn, for a change of hands on a later frame to ease from
  if (drawnFraming && heading) shown.lastDrawn = { framing: drawnFraming, forward: seen.modelForward, up: seen.modelUp, heading, rotation, steered };
  gpu.lastBox = placed.box;
  gpu.lastDiameterPx = drawnFraming?.diameterPx ?? null;
  gpu.holder.matrixWorldNeedsUpdate = true;
  gpu.camera.projectionMatrix.fromArray(scene.clipMatrix);
  gpu.camera.projectionMatrixInverse.copy(gpu.camera.projectionMatrix).invert();
  // The key: the brightest real source where the camera stands, from its true direction, in its catalog tint
  const at = steer ? steer.positionPc : camera.observerPc;
  const key = keyLight(at, at, candidates);
  const toKey: Vec3 = key.direction.every(Number.isFinite) ? [key.direction[0], key.direction[1], key.direction[2]] : scene.toSun;
  const c = new THREE.Vector3(scene.modelMatrix[12], scene.modelMatrix[13], scene.modelMatrix[14]);
  gpu.key.color.setRGB(key.tint[0], key.tint[1], key.tint[2], THREE.LinearSRGBColorSpace);
  gpu.key.position.copy(c).addScaledVector(new THREE.Vector3(...toKey), 10 * shown.cached.radius + 1);
  gpu.key.target.position.copy(c);
  gpu.key.target.updateMatrixWorld();
  // craft-light-two: the sky's fill, the Milky Way's brightest sky as a second light, the meter counting both
  // chase-light-one: the edge light while the key is behind the craft
  // craft-fill-eight-one: the fill at the key's ratio, eight to one far from any star, sixteen where it shines as the Sun on Earth
  // craft-star-light-one (b): the star's strength on the one near-star curve, the second light falling to none and the
  // edge light growing to three times the key's share at the floor
  const { look, edge } = craftFrameLighting({ key, craftFromCameraM: [c.x, c.y, c.z], keyDirection: toKey, sky: gpu.skyLight });
  gpu.edge.uEdgeColor.value.setRGB(edge[0], edge[1], edge[2], THREE.LinearSRGBColorSpace);
  gpu.scene.environmentIntensity = look.environmentIntensity;
  gpu.renderer.toneMappingExposure = look.exposure;
  gpu.galaxy.intensity = look.galaxy ? look.galaxy.intensity : 0;
  if (look.galaxy) {
    const g = look.galaxy;
    gpu.galaxy.color.setRGB(g.tint[0], g.tint[1], g.tint[2], THREE.LinearSRGBColorSpace);
    gpu.galaxy.position.copy(c).addScaledVector(new THREE.Vector3(g.direction[0], g.direction[1], g.direction[2]), 10 * shown.cached.radius + 1);
    gpu.galaxy.target.position.copy(c);
    gpu.galaxy.target.updateMatrixWorld();
  }
  // craft-alive-two: the suit's poses blended by the same signals, on its bones before this render; while not steered
  // the stance its file was modelled in
  const weights = alive ? poseWeights(alive) : null;
  if (shown.cached.poses) setPoses(shown.cached.poses, weights);
  gpu.lastPoses = posesReport(shown.cached.poses, weights);
  gpu.renderer.render(gpu.scene, gpu.camera);
  return true;
}

export const FlightCraftLayer: React.FC<{
  camera: FlightCamera;
  /** The craft asked for; none (Your view) after one was shown, so it can frame out. */
  craft: Craft | null;
  /** Loads a model by address; the flight's own loader (NASA's files) by default. */
  load?: (url: string) => Promise<THREE.Group>;
  /** Makes the layer's one renderer; three's WebGLRenderer by default. */
  makeRenderer?: (canvas: HTMLCanvasElement) => CraftRenderer;
  /** While the person steers: the camera they turn and move. */
  steer?: Steer | null;
  /** Where the screen frames the craft; the laptop's (D26 item 2) by default. */
  framing?: CraftFraming;
  /** At phone width the hangar's far level is drawn. */
  phone?: boolean;
  /** craft-band-ease-one: Reduce Motion, for what the layer eases before a steering frame carries it (the arrival). */
  reduced?: boolean;
  /**
   * steer-frame-one: filled with this layer's draw for one steering frame, which the star layer's one frame loop calls
   * each frame with the camera of that frame (no React render per frame).
   */
  drawRef?: React.MutableRefObject<((steer: Steer) => void) | null>;
  /** suit-readout-place-one: filled on each drawn frame with what the readout's place reads (CraftDrawn). */
  drawnRef?: React.MutableRefObject<CraftDrawn | null>;
  /** Stars the key may come from besides the Sun: the star flown to (craftLight.ts lightCandidateOfFinding). */
  keyCandidates?: readonly LightCandidate[];
}> = ({ camera, craft, load, makeRenderer = makeWebGlRenderer, steer = null, framing, phone = false, reduced = false, drawRef, drawnRef, keyCandidates = NO_CANDIDATES }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const gpu = useRef<CraftGpu | null>(null);
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const steerRef = useRef(steer);
  steerRef.current = steer;
  const drawnRefRef = useRef(drawnRef);
  drawnRefRef.current = drawnRef;
  const framingRef = useRef(framing);
  framingRef.current = framing;
  const phoneRef = useRef(phone);
  phoneRef.current = phone;
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const candidatesRef = useRef(keyCandidates);
  candidatesRef.current = keyCandidates;
  const [state, setState] = useState<CraftState>('loading');
  const dpr = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1);
  // craft-lod-one: the framed craft's span in device pixels picks its level, once a mount, never switched in flight;
  // craft-frame-share-one: the laptop's framed size as the window frames it (laptopFrameShare)
  const [spanDevicePx] = useState(() => (framing?.diameterPx ?? laptopCraftFraming(camera).diameterPx) * dpr);
  // The flight's one loader and its parsed models, by address, oldest first
  const loader = useRef<ModelLoader | null>(null);
  const models = useRef(new Map<string, Promise<CachedModel>>());
  const loadRef = useRef(load);
  loadRef.current = load;
  // The outgoing craft's canvas, one per switch, and the incoming one's frame-in, restarted at each first drawn frame
  const outCanvas = useRef<HTMLCanvasElement>(null);
  const inFrame = useRef<HTMLDivElement>(null);
  const [leavingKey, setLeavingKey] = useState<number | null>(null);
  const switches = useRef(0);
  const [entering, setEntering] = useState(0);
  // craft-alive-shoulder-one: the layer says where the craft it drew last stands (x0,y0,x1,y1 in CSS pixels), and
  // craft-alive-held-keys: which pose it drew, the chase's (seen from behind, alive) or the rest's
  const root = useRef<HTMLDivElement>(null);
  const tellDrawn = (g: CraftGpu, s: Steer | undefined) => {
    const b = g.lastBox;
    if (b) root.current?.setAttribute('data-box', [b.x0, b.y0, b.x1, b.y1].map((v) => v.toFixed(1)).join(','));
    if (drawnRefRef.current) drawnRefRef.current.current = craftDrawnOf(g, s);
    if (typeof g.lastDiameterPx === 'number') root.current?.setAttribute('data-diameter', g.lastDiameterPx.toFixed(2));
    root.current?.setAttribute('data-pose', s?.alive && s.craftRows ? 'chase' : 'rest');
    if (g.shown) root.current?.setAttribute('data-fill-ao', g.shown.cached.fillAo);
    if (g.lastPoses) root.current?.setAttribute('data-poses', g.lastPoses);
  };
  const draw = (g: CraftGpu): boolean => {
    const s = steerRef.current ?? undefined;
    const drawn = drawFrame(g, cameraRef.current, candidatesRef.current, s, framingRef.current, canvas.current, outCanvas.current, phoneRef.current, reducedRef.current);
    if (drawn) tellDrawn(g, s);
    return drawn;
  };

  // One renderer, scene, camera, light and sky for the whole flight; on leaving, every model and the loader go too
  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    let renderer: CraftRenderer;
    try {
      renderer = makeRenderer(el);
    } catch {
      setState('failed');
      return undefined;
    }
    renderer.setPixelRatio(dpr);
    renderer.setSize(cameraRef.current.viewportWidthPx, cameraRef.current.viewportHeightPx, false);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    const cam = new THREE.Camera();
    cam.matrixAutoUpdate = false;
    const holder = new THREE.Group();
    holder.matrixAutoUpdate = false;
    scene.add(holder);
    const key = new THREE.DirectionalLight(0xffffff, 1);
    scene.add(key, key.target);
    const galaxy = new THREE.DirectionalLight(0xffffff, 0);
    scene.add(galaxy, galaxy.target);
    // A sky that fails (or a renderer that is not three's) leaves the craft lit by its key alone
    let alive = true;
    const sky = renderer instanceof THREE.WebGLRenderer ? loadCraftSky(renderer, scene, () => alive).catch(() => null) : Promise.resolve(null);
    gpu.current = { renderer, scene, camera: cam, holder, key, galaxy, edge: createEdgeLightUniforms(), sky, skyLight: null, shown: null, leaving: null, ready: new WeakMap() };
    const cache = models.current;
    return () => {
      alive = false;
      scene.environment?.dispose();
      gpu.current = null;
      for (const pending of cache.values()) void pending.then(({ model }) => disposeModel(model), () => {});
      cache.clear();
      loader.current?.dispose();
      loader.current = null;
      renderer.dispose();
    };
  }, [dpr, makeRenderer]);

  /**
   * Beyond the cache's size the models used longest ago go, their GPU memory freed; never one on screen, shown or framing
   * out (craft-cache-pin-one). At most two are on screen, so an older one can always go: the cache keeps its size, and
   * the model just asked for, the newest, is never reached.
   */
  const trimCache = (g: CraftGpu) => {
    const cache = models.current;
    const inUse = new Set([g.shown?.url, g.leaving?.url]);
    for (const [oldUrl, oldest] of [...cache]) {
      if (cache.size <= MODEL_CACHE_SIZE) break;
      if (inUse.has(oldUrl)) continue;
      cache.delete(oldUrl);
      void oldest.then(({ model }) => disposeModel(model), () => {});
    }
  };

  // A craft asked for: its model from the flight's cache, else loaded once and kept; the one shown before frames out
  useEffect(() => {
    let current = true;
    const g = gpu.current;
    if (!g) return undefined;
    if (g.shown && g.shown.craft.id !== craft?.id) {
      g.leaving = g.shown;
      g.shown = null;
      switches.current += 1;
      setLeavingKey(switches.current);
    }
    if (!craft) {
      setState('drawn');
      return undefined;
    }
    if (g.shown?.craft.id === craft.id) return undefined;
    const url = craftModelUrl(craft, phone, spanDevicePx);
    const cache = models.current;
    let pending = cache.get(url);
    if (pending) {
      // Most recently used last
      cache.delete(url);
    } else {
      const loadOne = loadRef.current ?? ((u: string) => (loader.current ??= createModelLoader()).load(u));
      pending = loadOne(url).then((model) => {
        model.traverse((o) => {
          o.frustumCulled = false;
        });
        // craft-ao-fill-one: the sky fill's occlusion where the model carries it, and chase-light-one: the edge light in
        // each standard material, both before the model's programs are made
        const occlusion = markFillOcclusion(model);
        addEdgeLight(model, g.edge);
        const box = new THREE.Box3().setFromObject(model);
        const sphere = box.getBoundingSphere(new THREE.Sphere());
        const size = box.getSize(new THREE.Vector3());
        // craft-phone-frame-one: each mesh's own box, in the same frame as the model's box
        const parts: CraftPart[] = [];
        model.traverse((o) => {
          if (!(o as THREE.Mesh).isMesh) return;
          const b = new THREE.Box3().setFromObject(o);
          if (!b.isEmpty()) parts.push({ min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] });
        });
        return { model, centre: [sphere.center.x, sphere.center.y, sphere.center.z] as [number, number, number], radius: sphere.radius, size: [size.x, size.y, size.z] as Vec3, fillAo: `${occlusion.occluded}/${occlusion.meshes}`, poses: posesOf(model), parts };
      });
    }
    cache.set(url, pending);
    trimCache(g);
    setState('loading');
    // The craft is drawn once both its model and the flight's sky are in
    // craft-compile-one: shown only once its programs and textures are made, so the frame-in is painted from its start
    Promise.all([pending, g.sky])
      .then(([cached, skyLight]) => readyOnGpu(g, cached.model).then(() => [cached, skyLight] as const))
      .then(
      ([cached, skyLight]) => {
        if (!current || gpu.current !== g) return;
        g.skyLight = skyLight;
        g.shown = { cached, craft, url, frameRadius: craftFrameRadiusM(craft, cached.size, cached.radius) };
        const drawn = draw(g);
        if (drawn) setEntering((n) => n + 1);
        setState(drawn ? 'drawn' : 'failed');
      },
      () => {
        cache.delete(url);
        if (current) setState('failed');
      }
    );
    return () => {
      current = false;
    };
  }, [craft, phone, dpr, makeRenderer]);

  // Every frame of the flight draws the craft again from where the camera stands, and the outgoing one while it goes
  useEffect(() => {
    const g = gpu.current;
    if (!g || (!g.shown && !g.leaving)) return;
    g.renderer.setSize(camera.viewportWidthPx, camera.viewportHeightPx, false);
    draw(g);
  }, [camera, steer, framing?.xPx, framing?.yPx, framing?.diameterPx, keyCandidates]);

  // The star layer's frame loop draws a steering frame through this
  useEffect(() => {
    if (!drawRef) return undefined;
    drawRef.current = (s) => {
      const g = gpu.current;
      if (g && (g.shown || g.leaving) && drawFrame(g, cameraRef.current, candidatesRef.current, s, framingRef.current, canvas.current, outCanvas.current, phoneRef.current, reducedRef.current)) tellDrawn(g, s);
    };
    return () => {
      drawRef.current = null;
    };
  });

  // The outgoing craft's canvas is drawn on its first frame
  useEffect(() => {
    const g = gpu.current;
    if (g && leavingKey !== null) draw(g);
  }, [leavingKey]);

  // The incoming craft frames in from its first drawn frame: the animation started again on that frame
  useEffect(() => {
    const el = inFrame.current;
    if (!el || entering === 0) return;
    el.classList.remove('is-entering');
    void el.offsetWidth;
    el.classList.add('is-entering');
  }, [entering]);

  const leaveDone = () => {
    const g = gpu.current;
    if (g) g.leaving = null;
    setLeavingKey(null);
  };

  return (
    <div ref={root} className="flight-craft" data-testid="flight-craft" data-craft={craft?.id ?? 'none'} data-state={state} data-framing={framing ? `${framing.xPx.toFixed(1)},${framing.yPx.toFixed(1)}` : undefined} aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      <div ref={inFrame} className="flight-craft__in" style={{ position: 'absolute', inset: 0 }}>
        <canvas ref={canvas} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />
      </div>
      {leavingKey !== null && (
        <canvas key={leavingKey} ref={outCanvas} className="flight-craft__out" data-testid="flight-craft-out" onAnimationEnd={leaveDone} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />
      )}
    </div>
  );
};
