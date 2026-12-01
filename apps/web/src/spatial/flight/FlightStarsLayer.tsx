import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CatalogReference, ObservationSession } from '@albedian/contracts';
import type { Vec3 } from '@albedian/camera-rig';
import { MOTION_TOKENS } from '@albedian/design-system';
import { CatalogStarTileLoader } from '../catalogStars/CatalogStarTileLoader.js';
import { STAR_CATALOG_BASE_URL } from '../catalogStars/field/fieldTypes.js';
import { catalogStarTint } from '../catalogStars/catalogStarTint.js';
import { usesBMinusV, type CatalogStarCoreTile, type CatalogStarDetailTile } from '../catalogStars/tileCodec.js';
import type { CatalogStarView } from '../catalogStars/tileLoaderTypes.js';
import { FLIGHT_DRAW_LIMIT_MAG, FLIGHT_LOAD_LIMIT_MAG, buildFlightTileArrays, flightCameraOf } from './flightFrame.js';
import { ARRIVAL_BLOOM_FRAGMENT, ARRIVAL_BLOOM_VERTEX, FLIGHT_STAR_FRAGMENT, FLIGHT_STAR_VERTEX, flightStarUniforms } from './flightStarShader.js';
import { nearerArrival, ownRowIdOf, ownRowIndexOf, rowMotionOf, rowPlaceAtEpoch, type OwnRowId } from './arrivalRow.js';
import { ROW_MATCH_RAD, arrivalBloomOf, arrivalStarAtRow, arrivalGlareRadiusPx, arrivalCraftFraming, arrivalProgress, arrivalShiftOf, arrivalStarOfTile, arrivalViewCone, arrivedFlightCamera, discTintOf, markClearOf, phoneWordsTopPx, type ArrivalBloom, type ArrivalStar } from './arrival.js';
import type * as THREE from 'three';
import { FlightCraftLayer, prepareCraftSky, type CraftDrawn, type CraftRenderer } from './FlightCraftLayer.js';
import { lightCandidateOfFinding, withDrawnStarColour, type LightCandidate } from './craftLight.js';
import { FlightDomeLayer, prepareFlightDome, type DomeView } from '../sky/FlightDomeLayer.js';
import { createFlightFinish, pickedRowOf, type FlightFinish } from './flightFinish.js';
import { laptopCraftFraming, type CraftFraming, type ScreenBox as CraftBox } from './craftScene.js';
import { craftFromSearch, type Craft } from './crafts.js';
import { ConeLayer } from './ConeLayer.js';
import { CONE_ORBIT_START, coneGeometryOf, coneStarView, dragConeOrbit, zoomConeOrbit, type ConeOrbit } from './coneView.js';
import { starViewOfFlight, starViewOfSteer, steerStartOf, type StarView } from './starView.js';
import { backPoseAt, backShareOf, rowsCarriedWith } from './backFromFlight.js';
import { STEER_START_SPEED_PC_S, SteerHands, steeringSpeedLine } from './steering.js';
import { ALIVE_AT_REST, ALIVE_TAU, aliveAsk, aliveFrame, capLead, maxLeadRad, paceAsk, stepAlive, type AliveSignals } from './craftAlive.js';
import { approachOrbitWeight, floorAliveWeight, floorOrbitRadPerS, floorRise } from './floorAlive.js';
import { HOVER_WITHIN_FLOORS, NEAR_STAR_TAU_S, READOUT_EVERY_MS, DEPARTURE_TAU_S, approachTauS, handoverShare, headingRows, nearStarFloorPc, nearStarOf, nearStarStep, onTheFloor, readoutDistance, startHandover, stepHandover, timeToHoverS, turnBetween, turnedRows, type NearStar } from './nearStar.js';
import { frameShiftAt, handoverShiftError, restPointPx, screenThrough } from './heldStar.js';
import { orbitAngles, orbitStep, orbitUpNext } from './orbit.js';
import { threeFigures } from '../../reveal/flightView.js';
import { changeSpeed, followRows, type SteerState, type WcsCameraRows } from '@albedian/camera-rig';
import { RING_RADIUS_PX, RING_RADIUS_PX_PHONE, RING_STROKE, flightRings, noDistanceStarsOnScreen, type ScreenBox } from './flightRings.js';
import { SUIT_READOUT_CORNER, SUIT_READOUT_LOOP_LOST_MS, stepSuitReadout, stepSuitStay, suitCraftLines, suitReadoutStart, type SuitReadoutShown, type SuitReadoutState } from './suitReadout.js';
import { SUIT_HAIRLINE_DOT_FILL, SUIT_HAIRLINE_DOT_R_PX, SUIT_HAIRLINE_STROKE, SUIT_READOUT_ID, SUIT_READOUT_REST_LINE_PX, detailsOpen, restLineToCome, drawSuitHairline, keysCardBox, suitAskOf, writeSuitPlace } from './suitReadoutDom.js';
import { suitPlaceHolds, suitReadoutPlaceOf } from './suitReadoutPlace.js';

/**
 * The flight's catalog stars (REQ-SCN-2), drawn over the There screen's panorama after Go there: Gaia DR3 and
 * Hipparcos 2007 stars to the load limit, each at its catalog distance seen from where the camera stands now (or on
 * the sky sphere when it has no usable distance), through the photo's own solve and frame. Nothing here is drawn
 * from the recording. The layer only draws: no words, no movement of its own (the camera's travel is the flight
 * animation's), and it blends over the panorama as light (screen), so the panorama stays as approved.
 */

type LayerState = 'loading' | 'drawn' | 'failed' | 'unavailable';

/** What the layer needs of a tile source: the catalog's tile loader, or a test's stand-in. */
export interface FlightTileSource {
  setView(view: CatalogStarView): void;
  dispose(): void;
  /**
   * star-row-in-time-one: the tiles a small view overlaps, fetched ahead of the view's queue and given to `onTile` as
   * they come; settles when all are in. A source without it has given every tile it holds once it has opened.
   */
  loadFirst?(view: CatalogStarView): Promise<unknown>;
  /** arrival-own-row-one: the tiles' epoch (the catalog loader's manifest, J2016.0), where each row stands. */
  readonly manifest?: { readonly epochJulianYear: number };
  /**
   * arrival-own-row-two: a tile's detail (each row's catalog id, index-aligned with its core rows), fetched once and kept;
   * the row a finding names by its catalog id is found by it. A source without it gives the nearest row only.
   */
  loadDetail?(layer: number, pix: number, order: number): Promise<CatalogStarDetailTile>;
}

export type OpenFlightTiles = (onTile: (tile: CatalogStarCoreTile) => void) => Promise<FlightTileSource>;

const openCatalogTiles: OpenFlightTiles = (onTile) =>
  CatalogStarTileLoader.open(STAR_CATALOG_BASE_URL, {
    onTileLoaded: onTile,
    onError: (error, key) => console.warn(`[flight stars] tile ${key.layer}/${key.pix} failed`, error),
  });

interface TileGpu {
  readonly tile: CatalogStarCoreTile;
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  referenceKey: string;
  skySphere: number;
  noDistanceOnScreen: number;
}

interface Gpu {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
  tiles: Map<string, TileGpu>;
  /**
   * arrival-star-1: the bloom's quad and its program, made at its first draw (undefined until then); null where it would
   * not build (the stars still draw).
   */
  bloom?: { program: WebGLProgram; vao: WebGLVertexArrayObject; uniforms: Record<string, WebGLUniformLocation | null> } | null;
  /** flight-stars-finish-one: the predicted sky's bloom and tone mapping for the flight's stars; none where three cannot take the context. */
  finish: FlightFinish | null;
  /** flight-draw-once-one: how many frames the layer has drawn, so a frame scheduled for new tiles knows if one came first. */
  draws: number;
  /** The tile and row of the star flown to, kept until the star or the tiles change. */
  pickedAt?: { star: ArrivalStar; tiles: number; at: { key: string; row: number } | null };
}

const UNIFORMS = ['uEye', 'uRowX', 'uRowY', 'uRowZ', 'uPix', 'uLens', 'uAffX', 'uAffY', 'uView', 'uLimit', 'uPixelRatio', 'uGain', 'uLinear'] as const;

/** D28 item 5: in the cone view the catalog stars are the faint far field, at 45 percent; in flight, as the sky view. */
export const CONE_FIELD_GAIN = 0.45;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
}

/** Makes the finish for a canvas, its context and its size (flightFinish.ts); a test may stand in for it. */
export type MakeFinish = typeof createFlightFinish;

function createGpu(canvas: HTMLCanvasElement, makeFinish: (canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) => FlightFinish | null): Gpu | null {
  const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: true, alpha: false });
  if (!gl) return null;
  const vs = compile(gl, gl.VERTEX_SHADER, FLIGHT_STAR_VERTEX);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FLIGHT_STAR_FRAGMENT);
  const program = gl.createProgram();
  if (!vs || !fs || !program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  for (const name of UNIFORMS) uniforms[name] = gl.getUniformLocation(program, name);
  const finish = makeFinish(canvas, gl);
  return { gl, program, uniforms, tiles: new Map(), finish, draws: 0 };
}

/** The bloom's program and its quad (two triangles over the square the glow fills). */
function createBloom(gl: WebGL2RenderingContext): NonNullable<Gpu['bloom']> | null {
  const vs = compile(gl, gl.VERTEX_SHADER, ARRIVAL_BLOOM_VERTEX);
  const fs = compile(gl, gl.FRAGMENT_SHADER, ARRIVAL_BLOOM_FRAGMENT);
  const program = gl.createProgram();
  if (!vs || !fs || !program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  const at = gl.getAttribLocation(program, 'aCorner');
  if (!vao || !buffer || at < 0) return null;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  for (const name of ['uCenter', 'uRadius', 'uView', 'uTint', 'uCore', 'uDisc', 'uDiscTint', 'uGlare', 'uYieldY']) uniforms[name] = gl.getUniformLocation(program, name);
  return { program, vao, uniforms };
}

/** The star flown to: its own row, the nearest to its own row's place across every loaded tile (arrival-own-row-one). */
function arrivalStarOfTiles(gpu: Gpu, referencePc: Vec3, matchPc: Vec3): ArrivalStar | null {
  let best: ArrivalStar | null = null;
  for (const entry of gpu.tiles.values()) best = nearerArrival(best, arrivalStarOfTile(entry.tile, referencePc, matchPc));
  return best;
}

/** flight-stars-finish-one: where the star flown to sits among the tiles (flightFinish.ts pickedRowOf). */
function pickedRowOfTiles(gpu: Gpu, picked: ArrivalStar): { key: string; row: number } | null {
  const kept = gpu.pickedAt;
  if (kept && kept.star === picked && kept.tiles === gpu.tiles.size) return kept.at;
  let at: { key: string; row: number } | null = null;
  for (const [key, entry] of gpu.tiles) {
    const row = pickedRowOf(entry.tile, picked.positionPc);
    if (row !== null) {
      at = { key, row };
      break;
    }
  }
  gpu.pickedAt = { star: picked, tiles: gpu.tiles.size, at };
  return at;
}

function tileTints(tile: CatalogStarCoreTile): Float32Array {
  const tints = new Float32Array(3 * tile.count);
  for (let i = 0; i < tile.count; i++) tints.set(catalogStarTint(tile.colorIndex[i] ?? Number.NaN, usesBMinusV(tile.flags[i] ?? 0)), 3 * i);
  return tints;
}

const keyOfReference = (r: Vec3) => r.join(',');
/** arrival-row-keyed-one: the row known for every place, where no catalog can bring one (no GL, no catalog). */
const ROW_KNOWN_EVERYWHERE = '*';

/**
 * back-floor-no-jump-one: the drawn camera as a take or a test reads it (data-drawn): where it stands, parsecs, the way
 * it looks (its z axis), and the steering frame's shift beyond the arrival's own, pixels; the loop writes it each frame
 * while it flies, the render while it does not (the way back among them).
 */
function drawnReadout(positionPc: Vec3, lookZ: Vec3, shiftPx: readonly [number, number]): string {
  return [...positionPc, ...lookZ].map((c) => c.toExponential(15)).join(',') + `,${shiftPx[0].toFixed(3)},${shiftPx[1].toFixed(3)}`;
}

/** A star flown to on its bare place, its light not known: no catalog row has been found for it (nearStarOf). */
const bareStar = (s: NearStar | null): boolean => s !== null && !Number.isFinite(s.magnitude);

/**
 * star-row-in-time-one version two (the lead's answer of 16:45 on 29 Nov, on AUDIT-D's verdict): the longest a flight's
 * pace waits on the star's row, seconds, held at its rest or steered; then the row's request is given up and the flight
 * takes a failed request's path, the place flown to (a floor of 1 AU), while the tiles still come in the view's queue,
 * so a row that comes later is still taken up. [inference] Eight times the slowest row seen on this laptop's own
 * service (0.25 s on the dev server; the built page has it by the hand-over), and short enough that a row coming
 * within about the next six seconds still finds the camera outside its own floor (the approach to 1 AU from a light
 * year passes a Rigel-like star's floor of 224 au about halfway in).
 */
export const STAR_ROW_WAIT_S = 2;

/** star-row-in-time-one: the small view round the place flown to that holds every tile its own row could be in. */
export function rowViewOf(referencePc: Vec3): CatalogStarView | null {
  const d = Math.hypot(referencePc[0], referencePc[1], referencePc[2]);
  return d > 0 ? { centerIcrs: [referencePc[0] / d, referencePc[1] / d, referencePc[2] / d], radiusRad: ROW_MATCH_RAD, limitingMagnitude: FLIGHT_LOAD_LIMIT_MAG } : null;
}

/** The camera while the person steers: where it stands and its axes, its speed, and the chase camera's look. */
type SteerNow = SteerState & { chase: WcsCameraRows };

/** Light years in a parsec, as the readout converts (RevealPhoto.tsx). */
const LY_PER_PC = 3.261563777;

/** The boxes the rings keep out of (D27 item 1): the disclosure, the readouts, the bar and the pills, as laid out now. */
function keepOutBoxes(): ScreenBox[] {
  const boxes: ScreenBox[] = [];
  if (typeof document === 'undefined') return boxes;
  for (const id of ['reveal-status', 'flight-readout', 'cone-readout', 'ask-bar', 'flight-pills']) {
    const r = document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
    if (r && r.width > 0) boxes.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  }
  return boxes;
}

/** Uploads (or re-uploads, for a new reference) one tile's stars. */
function uploadTile(gpu: Gpu, tile: CatalogStarCoreTile, reference: Vec3, existing?: TileGpu): TileGpu | null {
  const { gl, program } = gpu;
  if (existing) {
    for (const b of existing.buffers) gl.deleteBuffer(b);
    gl.deleteVertexArray(existing.vao);
  }
  const arrays = buildFlightTileArrays(tile, reference);
  const vao = gl.createVertexArray();
  if (!vao) return null;
  gl.bindVertexArray(vao);
  const buffers: WebGLBuffer[] = [];
  const bind = (name: string, data: Float32Array, size: number) => {
    const at = gl.getAttribLocation(program, name);
    const buffer = gl.createBuffer();
    if (!buffer || at < 0) return;
    buffers.push(buffer);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
  };
  bind('aPos', arrays.positions, 3);
  bind('aPlaced', arrays.placed, 1);
  bind('aEarthPc', arrays.earthDistancePc, 1);
  bind('aMag', arrays.magnitude, 1);
  bind('aTint', tileTints(tile), 3);
  gl.bindVertexArray(null);
  return { tile, vao, buffers, referenceKey: keyOfReference(reference), skySphere: arrays.skySphereCount, noDistanceOnScreen: existing?.noDistanceOnScreen ?? 0 };
}

/**
 * One frame of the layer. In flight (`finished`), flight-stars-finish-one: every star but the one flown to is drawn in
 * linear light into the finish's half-float buffer, bloomed and tone mapped onto the canvas by the predicted sky's
 * steps, and then the star flown to is drawn alone in display light, with arrival-star-1's bloom, as before.
 */
function drawFrame(gpu: Gpu, camera: StarView, canvas: HTMLCanvasElement, pixelRatio: number, gain = 1, bloom: ArrivalBloom | null = null, picked: ArrivalStar | null = null, finished = false, wordsTopPx = -1): void {
  const { gl, program, uniforms } = gpu;
  gpu.draws += 1;
  // A new star flown to rebases every tile on its place (the floating origin)
  const refKey = keyOfReference(camera.referencePc);
  for (const [key, entry] of gpu.tiles) {
    if (entry.referenceKey === refKey) continue;
    const again = uploadTile(gpu, entry.tile, camera.referencePc, entry);
    if (again) gpu.tiles.set(key, again);
  }
  const u = flightStarUniforms(camera);
  const finish = finished ? gpu.finish : null;
  // The star flown to: its tile and row, left out of the finished pass and drawn alone after it
  const skip = finish && picked ? pickedRowOfTiles(gpu, picked) : null;
  finish?.begin();
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(program);
  gl.uniform1f(uniforms.uLinear!, finish ? 1 : 0);
  gl.uniform3fv(uniforms.uEye!, u.uEye);
  gl.uniform3fv(uniforms.uRowX!, u.uRowX);
  gl.uniform3fv(uniforms.uRowY!, u.uRowY);
  gl.uniform3fv(uniforms.uRowZ!, u.uRowZ);
  gl.uniform3fv(uniforms.uPix!, u.uPix);
  gl.uniform3fv(uniforms.uLens!, u.uLens);
  gl.uniform3fv(uniforms.uAffX!, u.uAffX);
  gl.uniform3fv(uniforms.uAffY!, u.uAffY);
  gl.uniform2fv(uniforms.uView!, u.uView);
  gl.uniform1f(uniforms.uLimit!, FLIGHT_DRAW_LIMIT_MAG);
  gl.uniform1f(uniforms.uPixelRatio!, pixelRatio);
  gl.uniform1f(uniforms.uGain!, gain);
  // Light adds: additive blending, as the sky view's catalog stars
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  for (const [key, entry] of gpu.tiles) {
    gl.bindVertexArray(entry.vao);
    if (skip && skip.key === key) {
      // Every row but the star flown to's
      if (skip.row > 0) gl.drawArrays(gl.POINTS, 0, skip.row);
      if (skip.row + 1 < entry.tile.count) gl.drawArrays(gl.POINTS, skip.row + 1, entry.tile.count - skip.row - 1);
    } else {
      gl.drawArrays(gl.POINTS, 0, entry.tile.count);
    }
  }
  if (finish) {
    // Bloomed and tone mapped onto the canvas; then the star flown to alone, its uniforms kept, in display light
    finish.end();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const entry = skip ? gpu.tiles.get(skip.key) : undefined;
    if (skip && entry) {
      gl.useProgram(program);
      gl.uniform1f(uniforms.uLinear!, 0);
      gl.bindVertexArray(entry.vao);
      gl.drawArrays(gl.POINTS, skip.row, 1);
    }
  }
  // arrival-star-1: the star flown to, its glow added as light around its own dot
  if (bloom && bloom.diameterPx > 0) {
    if (gpu.bloom === undefined) gpu.bloom = createBloom(gl);
  }
  if (bloom && gpu.bloom && bloom.diameterPx > 0) {
    const b = gpu.bloom;
    gl.useProgram(b.program);
    gl.uniform2f(b.uniforms.uCenter!, bloom.xPx, bloom.yPx);
    gl.uniform1f(b.uniforms.uRadius!, bloom.diameterPx / 2);
    gl.uniform2f(b.uniforms.uView!, camera.viewportWidthPx, camera.viewportHeightPx);
    gl.uniform3f(b.uniforms.uTint!, bloom.tint[0] * gain, bloom.tint[1] * gain, bloom.tint[2] * gain);
    // near-star-light-one: the white-hot centre held at arrival-star-1's size, and the modelled disc where it shows
    gl.uniform1f(b.uniforms.uCore!, Math.min(1, bloom.coreDiameterPx / bloom.diameterPx));
    gl.uniform1f(b.uniforms.uDisc!, bloom.discDiameterPx / bloom.diameterPx);
    gl.uniform1f(b.uniforms.uGlare!, bloom.glare);
    gl.uniform1f(b.uniforms.uYieldY!, wordsTopPx);
    const disc = discTintOf(bloom.tint);
    gl.uniform3f(b.uniforms.uDiscTint!, disc[0] * gain, disc[1] * gain, disc[2] * gain);
    gl.bindVertexArray(b.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  gl.bindVertexArray(null);
}

export const FlightStarsLayer: React.FC<{
  session: ObservationSession;
  viewportWidthPx: number;
  viewportHeightPx: number;
  /** The tile source; the catalog's own by default. */
  openTiles?: OpenFlightTiles;
  /** pilot-1: a NASA craft drawn in the view; by default the one the page address asks for (`?craft=`), INTERIM. */
  craft?: Craft | null;
  /** cone-1: the third-person view of the photo's cone; by default as the page address asks (`?view=cone`), INTERIM. */
  cone?: boolean;
  /** D27 item 2: told how many drawn stars stay on the sky sphere for want of a measured distance, for the disclosure. */
  onNoDistanceCount?: (count: number) => void;
  /** At phone width the rings are 6 px across the radius (D27 item 1). */
  phone?: boolean;
  /** Where the screen frames the craft; the laptop's (D26 item 2) by default, the phone's sky band (D30 item 1). */
  craftFraming?: CraftFraming;
  /** pilot-1e: whether the person steers (a press on the sky hands over and takes back the steering). */
  steering?: boolean;
  /**
   * pilot-1f: the steering is free flight (Fly on your own), which has no star (UIUX-pilot-READY item 6; DECIDED-BY-LEAD
   * 26 Nov 23:54): no hand-over turn, no pacing and no floor (near-star-flight-one version two).
   */
  freeFlight?: boolean;
  /** Told of a press on the sky (a click or tap that is not a drag), in the flight view. */
  onPressSky?: () => void;
  /** Told once when a drag on the sky starts (D30 item 6: on the phone a drag takes the steering; a tap never does). */
  onDragSky?: () => void;
  /** milkyway-flight-one: told true once the steering dome has drawn, false when steering stops. */
  onSkyDome?: (drawn: boolean) => void;
  /** realsky-points-one: told true in the task that first draws the stars, false as the layer leaves; Real sky's stars leave on it. */
  onStarsDrawn?: (drawn: boolean) => void;
  /** flight-stars-finish-one: makes the stars' finish; the predicted sky's bloom and tone mapping by default. */
  makeFinish?: MakeFinish;
  /** While steering, told where the camera stands and how fast it flies, each frame; none when steering stops. */
  /** `atFloor`: whether the flight stands at the star's floor; null in a flight to no star (free flight, no distance). */
  onSteer?: (state: { fromEarthPc: number; toStarPc: number; speedPcPerS: number; atFloor: boolean | null } | null) => void;
  /**
   * go-there-through-one (DECIDED-BY-LEAD 27 Nov 19:07, UIUX's F1 and F2): at rest in a flight to a star, the flight
   * carries on on its own into the paced approach and rests at the floor, told to `onSteer` as while steering; a drag or
   * a steering key takes the steering (told to `onTakeSteering`), the flight going on from where it stands.
   */
  autopilot?: boolean;
  /** Told once when the person's drag or steering key comes while the flight flies on its own (`autopilot`). */
  onTakeSteering?: () => void;
  /** The craft layer's model loader and renderer, passed on (tests; the layer's own by default). */
  craftLoad?: (url: string) => Promise<THREE.Group>;
  makeCraftRenderer?: (canvas: HTMLCanvasElement) => CraftRenderer;
  /**
   * suit-readout-place-one: on the laptop, told the readout's classes as the craft carries it (suitReadout.ts); its place
   * is written on `#flight-readout` from the frame loop. None at phone width: the readout stays where it stands.
   */
  onSuitReadout?: (shown: SuitReadoutShown) => void;
}> = ({
  session,
  viewportWidthPx,
  viewportHeightPx,
  openTiles = openCatalogTiles,
  craft = typeof window === 'undefined' ? null : craftFromSearch(window.location.search),
  cone = false,
  onNoDistanceCount,
  phone = false,
  craftFraming,
  steering = false,
  freeFlight = false,
  onPressSky,
  onDragSky,
  onSteer,
  autopilot = false,
  onTakeSteering,
  onSkyDome,
  onStarsDrawn,
  makeFinish,
  craftLoad,
  makeCraftRenderer,
  onSuitReadout,
}) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const gpu = useRef<Gpu | null>(null);
  // near-star-light-one: where the phone's readout stands over the sky, the bloom yields under it
  const wordsTop = useRef(-1);
  wordsTop.current = phoneWordsTopPx(phone, craftFraming);
  const source = useRef<FlightTileSource | null>(null);
  const [state, setState] = useState<LayerState>('loading');
  const toldStars = useRef(onStarsDrawn);
  toldStars.current = onStarsDrawn;
  useEffect(() => () => toldStars.current?.(false), []);
  const [counts, setCounts] = useState({ stars: 0, skySphere: 0, noDistanceOnScreen: 0 });
  const told = useRef(onNoDistanceCount);
  told.current = onNoDistanceCount;
  const dpr = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1);
  // The photo's own camera, and the same with its frame moved as Phase B brings the star to its resting place
  // (arrival-star-1, look gap two): stars, rings, the bloom, the craft and steering all see the moved one
  const photoCamera = useMemo(
    () => flightCameraOf(session, viewportWidthPx, viewportHeightPx),
    [session.observationSolution, session.sourceAsset, session.cropTransform, session.selectedFindingId, session.spatialView?.observerOriginParsec, viewportWidthPx, viewportHeightPx]
  );
  const shift = useMemo(
    () => (photoCamera ? arrivalShiftOf(session, viewportWidthPx, viewportHeightPx, phone) : null),
    [photoCamera, session.spatialView?.transitionPhase, session.spatialView?.transitionProgress, phone]
  );
  const camera = useMemo(() => (photoCamera && shift && !cone ? arrivedFlightCamera(photoCamera, shift.nowPx) : photoCamera), [photoCamera, shift?.nowPx[0], shift?.nowPx[1], cone]);
  const fullShift: readonly [number, number] = shift ? shift.fullPx : [0, 0];
  const photoCameraRef = useRef(photoCamera);
  photoCameraRef.current = photoCamera;
  const fullShiftRef = useRef(fullShift);
  fullShiftRef.current = fullShift;
  // phone-star-open-one: the shift the camera the layers are given carries now (all of it at rest)
  const nowShiftRef = useRef<readonly [number, number]>(shift ? shift.nowPx : [0, 0]);
  nowShiftRef.current = shift ? shift.nowPx : [0, 0];
  const geometry = useMemo(() => coneGeometryOf(session), [session.observationSolution, session.sourceAsset]);
  // craft-light-one: the star flown to, as the craft's key where it is the brightest source
  const keyCandidates = useMemo((): readonly LightCandidate[] => {
    const picked = session.observationSolution?.findings.find((f) => f.id === session.selectedFindingId);
    const candidate = picked ? lightCandidateOfFinding(picked) : null;
    return candidate ? [candidate] : [];
  }, [session.observationSolution, session.selectedFindingId]);
  const [orbit, setOrbit] = useState<ConeOrbit>(CONE_ORBIT_START);
  // Each time the cone view opens it starts beside the cone (D28 item 8)
  // craft-compile-one (the lead's 00:18 line): the craft's sky decoded and summed once the flight is at rest, before any
  // craft is picked (or by the pick itself if it comes first), never on the reveal, nor during the move
  const atRest = session.spatialView?.transitionPhase === 'at_space';
  useEffect(() => {
    if (!atRest) return;
    prepareCraftSky();
    // steer-hitch-one: the steering dome's first paint done at rest too, so the first steer's is warm
    prepareFlightDome(viewportWidthPx, viewportHeightPx, dpr);
  }, [atRest]);

  useEffect(() => {
    if (cone) setOrbit(CONE_ORBIT_START);
  }, [cone]);
  // pilot-1e: the person's own camera, handed over where the flight's stands, turned and moved each frame
  // The person's input turns the craft (steer.rows); the chase camera's look follows it (CHASE_FOLLOW_SECONDS, 0.12 s since craft-alive-one, locked
  // under reduced motion), so in a turn the craft leads off the centre
  // steer-frame-one (DECIDED-BY-LEAD 15:59): the state React holds is the hand-over's start only; each frame's camera is
  // held in a ref and drawn by the one frame loop (stars, bloom, rings, craft), the page told only when the readout's
  // numbers change
  const [steer, setSteer] = useState<SteerNow | null>(null);
  const steerNow = useRef<SteerNow | null>(null);
  const frameDraw = useRef<((s: SteerNow) => void) | null>(null);
  const craftDraw = useRef<((s: { positionPc: Vec3; rows: WcsCameraRows; craftRows?: WcsCameraRows; alive?: AliveSignals; shiftPx?: readonly [number, number]; riseShare?: number }) => void) | null>(null);
  // craft-alive-one: the hands' smoothed signals while steering (craftAlive.ts), at rest otherwise
  const alive = useRef<AliveSignals>(ALIVE_AT_REST);
  const toldKey = useRef('');
  // near-star-flight-one: the loop's own clock, and when the page was last told of the readout's numbers
  const loopNow = useRef(0);
  const toldAt = useRef(0);
  const [craftSeen, setCraftSeen] = useState(Boolean(craft));
  useEffect(() => {
    if (craft) setCraftSeen(true);
  }, [craft]);
  const reducedRef = useRef(session.reducedMotion === true);
  reducedRef.current = session.reducedMotion === true;
  const hands = useRef(new SteerHands(() => reducedRef.current));
  // near-star-flight-one: the speed W and S set, which the star's distance paces
  const setSpeed = useRef(STEER_START_SPEED_PC_S);
  const pacedStar = useRef<NearStar | null>(null);
  // fly-own-departure-one: Fly on your own pressed at the hover: the star it hovered by, the turn off its line so far
  // (seconds and share, as the hand-over's) and whether that turn is made
  const departure = useRef<{ starPc: Vec3; seconds: number; made: number; turned: boolean } | null>(null);
  // go-there-through-one: the flight's pace (nearStar.ts), the steering's 2.5 s or the approach's own, and whether the
  // page lets the flight fly on into the approach
  const tau = useRef(NEAR_STAR_TAU_S);
  const autopilotRef = useRef(autopilot);
  autopilotRef.current = autopilot;
  /**
   * The approach's pace taken from where the camera stands (when `fresh`), and its set speed raised so it never holds it
   * back (when `raise`: not under a person's hands, whose set speed is theirs).
   */
  const pacePaced = (positionPc: Vec3, star: NearStar, fresh: boolean, raise = true) => {
    const d = Math.hypot(positionPc[0] - star.positionPc[0], positionPc[1] - star.positionPc[1], positionPc[2] - star.positionPc[2]);
    if (fresh) tau.current = approachTauS(d, nearStarFloorPc(star));
    if (autopilotRef.current && raise) setSpeed.current = Math.max(STEER_START_SPEED_PC_S, d / tau.current);
  };
  // star-row-in-time-one (the lead's order of 29 Nov; LOOK's goflight-check-one.md section 1): whether the tiles that
  // could hold the star flown to's own row are all in (askRow, below), so a star still on its bare place has no row.
  // arrival-row-keyed-one (AUDIT-C's verdict on arrival-own-row-two; the lead's 09:39 line): known for one place only, the
  // place it was settled for (ROW_KNOWN_EVERYWHERE where no catalog can bring a row), so a new place starts unknown
  const rowKnownFor = useRef<string | null>(null);
  const placeKeyNow = (): string => (cameraRef.current ? keyOfReference(cameraRef.current.referencePc) : '');
  const rowKnownHere = (): boolean => rowKnownFor.current === ROW_KNOWN_EVERYWHERE || rowKnownFor.current === placeKeyNow();
  // and the place the paced star was chosen for, so a second Go there while the flight flies starts with no pace of the first
  const pacedFor = useRef<string | null>(null);
  const freeRef = useRef(freeFlight);
  freeRef.current = freeFlight;
  // phone-star-open-one: the photo's frame on the window while steering (heldStar.ts): the arrival's own shift at the
  // start, moved through the hand-over so the star flown to holds its resting place, then left where it stands
  const hold = useRef<{ active: boolean; errorPx: [number, number]; shiftPx: [number, number] }>({ active: false, errorPx: [0, 0], shiftPx: [0, 0] });
  const orbitUp = useRef<Vec3>([0, 1, 0]);
  // craft-star-clear-steer-one: the box about the held star the craft keeps clear of, as the last frame drew it
  const craftClear = useRef<CraftBox | undefined>(undefined);
  /** The steering frame's shift beyond the arrival's own, which the camera the layers are given already carries. */
  const steerShift = (): [number, number] => (flying ? [hold.current.shiftPx[0] - nowShiftRef.current[0], hold.current.shiftPx[1] - nowShiftRef.current[1]] : [0, 0]);
  // go-there-through-one (F1): at rest in a flight to a star (one whose place is not Earth's, so not one placed with no
  // distance, and not free flight), the page asking for it, the same loop flies the paced approach with no hand on it
  const starAhead = camera ? nearStarOf(null, camera.referencePc) !== null : false;
  const onItsOwn = autopilot && atRest && !freeFlight && starAhead;
  // back-floor-no-jump-one: once this flight has arrived (at rest there), the travel phase coming again is Back to
  // Moment's travel (its progress from 1 to 0), not the flight there (which a person may steer before it arrives); it ends
  // the loop, steered or on its own, and the way back leaves from where the flight last stood (backFromFlight.ts) rather
  // than from the there pose in one frame
  const arrivedThere = useRef(false);
  const lastPose = useRef<{ positionPc: Vec3; rows: WcsCameraRows; craftRows: WcsCameraRows; shiftPx: [number, number] } | null>(null);
  const phaseNow = session.spatialView?.transitionPhase;
  const travellingBack = arrivedThere.current && phaseNow === 'phase_b_sky_to_space';
  useEffect(() => {
    if (phaseNow === 'at_space') arrivedThere.current = true;
    else if (phaseNow !== 'phase_b_sky_to_space') {
      arrivedThere.current = false;
      lastPose.current = null;
    }
  }, [phaseNow]);
  const flying = (steering || onItsOwn) && !cone && camera !== null && !travellingBack;
  const steeringRef = useRef(steering);
  steeringRef.current = steering;
  const toldTake = useRef(onTakeSteering);
  toldTake.current = onTakeSteering;
  // Whether the person's input has been told to take the steering in this stretch of flying on its own
  const taken = useRef(false);
  const takeSteering = () => {
    if (steeringRef.current || taken.current || !steerNow.current) return;
    taken.current = true;
    toldTake.current?.();
  };
  // Whether the flight stands at its floor (within HOVER_WITHIN_FLOORS), for the page's rest hint (F3)
  const atFloor = useRef(false);
  // floor-alive-one: how much of the floor's motion plays (floorAlive.ts), its clock, the suit's rise above its framing
  // point (a share of the window's height) and what is left of a rise stopped by a hand, settling on the brake's smoothing
  const floorWeight = useRef(0);
  const floorClock = useRef(0);
  const rise = useRef(0);
  const settle = useRef(0);
  // cone-keep-place-one (SPATIAL's walk, break four): where the flight stood, and the speed it was set to, when the photo's
  // view opened; closing the view flies on from there, not from the hand-over place a light year out
  const coneLeft = useRef<{ positionPc: Vec3; rows: WcsCameraRows; setPcPerS: number; starPx: [number, number] | null } | null>(null);
  // cone-close-star-one: where the star flown to was last drawn on the window, for the flight back from the photo's view
  const lastSeenPx = useRef<[number, number] | null>(null);
  // suit-readout-place-one, the held form: the laptop's readout carried by the craft (suitReadout.ts), stepped on the
  // flight's frame loop after the craft is drawn; while that loop does not run (the photo's view, the way back, the
  // layer leaving) a watch steps it on to the corner, so the block never stays beside a craft no longer drawn
  const suit = useRef<SuitReadoutState>(suitReadoutStart(0));
  const suitStepAt = useRef(-Infinity);
  const suitWatch = useRef(0);
  const suitLine = useRef<SVGSVGElement>(null);
  const craftDrawn = useRef<CraftDrawn | null>(null);
  const tellSuit = useRef(onSuitReadout);
  tellSuit.current = phone ? undefined : onSuitReadout;
  const suitFlying = useRef(false);
  suitFlying.current = flying;
  const suitSays = useRef({ cone, craftId: craft?.id ?? null, widthPx: viewportWidthPx, heightPx: viewportHeightPx });
  suitSays.current = { cone, craftId: craft?.id ?? null, widthPx: viewportWidthPx, heightPx: viewportHeightPx };
  // the held form (the lead's 03:53 rulings, version three), with the follow on top: it stands by the craft while the
  // flight flies itself (the cruise and the hover), following the suit's place each frame, its rise and settle at the
  // hover included, so a settling needs no place-again; steering still sends it to the corner once (the star's glare
  // sweeps across the window in a turn), until given back and settled. The glare is this frame's own bloom.
  const suitSteered = useRef(false);
  const suitSettles = useRef(0);
  const suitWasFloor = useRef(false);
  // version three (LOOK's eye on version two, the lead 04:36): one place-again per stay at the hover. The floor's own
  // test is made every frame (the distance within HOVER_WITHIN_FLOORS of the floor) and can flicker as the orbit goes
  // round, which counted a second settling just as the first place-again arrived, so the block blinked; a stay ends only
  // when steering takes the craft
  const suitSettledThisStay = useRef(false);
  const lastBloom = useRef<{ xPx: number; yPx: number; diameterPx: number } | null>(null);
  const stepSuit = (nowMs: number, live: boolean): void => {
    const tell = tellSuit.current;
    if (!tell) return;
    const says = suitSays.current;
    const el = typeof document === 'undefined' ? null : document.getElementById(SUIT_READOUT_ID);
    const drawn = live ? craftDrawn.current : null;
    const was = suit.current;
    const keys = keysCardBox();
    // the craft picker's list open: a block in the corner waits for it to shut before it goes to the craft just picked,
    // rather than leave, find no room under the list, come back, and go again
    const pickerOpen = typeof document !== 'undefined' && document.querySelector('[data-testid="craft-picker"] [role="listbox"]') !== null;
    const waitsForPicker = pickerOpen && !was.shown.byCraft && (was.shown.phase === 'corner' || was.shown.phase === 'placed');
    const box = drawn?.box ?? null;
    if (live) {
      const selfFlown = !steeringRef.current && !freeRef.current;
      const stay = stepSuitStay({ steered: suitSteered.current, settles: suitSettles.current, wasFloor: suitWasFloor.current, settledThisStay: suitSettledThisStay.current }, { selfFlown, atFloor: atFloor.current });
      suitSteered.current = stay.steered;
      suitSettles.current = stay.settles;
      suitWasFloor.current = stay.wasFloor;
      suitSettledThisStay.current = stay.settledThisStay;
    }
    const bloom = lastBloom.current;
    const glare = bloom ? { xPx: bloom.xPx, yPx: bloom.yPx, radiusPx: arrivalGlareRadiusPx(bloom.diameterPx) } : null;
    // where the glare the tag keeps out of stands, for a take to read
    if (live) layerEl.current?.setAttribute('data-suit-glare', glare ? `${glare.xPx.toFixed(1)},${glare.yPx.toFixed(1)},${glare.radiusPx.toFixed(1)}` : 'none');
    const eligible =
      live && !reducedRef.current && !says.cone && !suitSteered.current && !waitsForPicker && el !== null && drawn !== null && drawn.chase && box !== null && drawn.craftId !== null && drawn.craftId === says.craftId && !detailsOpen(el);
    const key = `${drawn?.craftId ?? says.craftId ?? ''}|${says.widthPx}x${says.heightPx}`;
    // room below for the first-use drag hint's line while it may still join (suitReadoutDom.ts): kept until it does, not
    // dropped at the floor, where the hint joins a few frames after the flight's own floor (SPATIAL's take of 05:15)
    const reserve = el !== null && restLineToCome(el) ? SUIT_READOUT_REST_LINE_PX : 0;
    // the guard, every frame the block stands by the craft: what stands on the window now, the block's size now
    const now = was.shown.byCraft && was.place && el && box ? suitAskOf(el, box, lastSeenPx.current, glare, says.widthPx, says.heightPx, reserve) : null;
    const holds = now && now !== 'unready' && was.place ? suitPlaceHolds(was.place, now) : true;
    // the suit's settled place: its box with the idle bob at the hover taken out (floor-alive-one's rise, a share of the
    // window's height), where the block is placed and which it follows, so the words stand still while the suit bobs and
    // only the hairline to the backpack goes with it; the guard above keeps to the box as drawn
    const lift = box ? rise.current * says.heightPx : 0;
    const settled = box && lift !== 0 ? { left: box.left, top: box.top + lift, right: box.right, bottom: box.bottom + lift } : box;
    const followAsk = lift === 0 ? now : was.shown.byCraft && was.place && el && settled ? suitAskOf(el, settled, lastSeenPx.current, glare, says.widthPx, says.heightPx, reserve) : null;
    // what it keeps out of, so a corner taken for want of room is tried again once the keys card or the picker's list shuts
    // (and each settling at the hover, so a corner taken for want of room is tried again there; the follow keeps the
    // block to the craft into the hover, so a settling places it again only from such a corner)
    const roomKey = `${key}|${keys ? 'keys' : ''}|${pickerOpen ? 'picker' : ''}|${suitSettles.current}`;
    // the lead's 05:35 line: the corner block leaves only when it has a place by the craft to go to; a frame whose measure
    // finds none changes nothing on screen, however often it comes (the block's size is the same in both places)
    const inCorner = !was.shown.byCraft && (was.shown.phase === 'corner' || was.shown.phase === 'placed');
    const cornerAsk = inCorner && eligible && el && settled ? suitAskOf(el, settled, lastSeenPx.current, glare, says.widthPx, says.heightPx, reserve, true) : null;
    const placeable = !inCorner || (cornerAsk !== null && cornerAsk !== 'unready' && suitReadoutPlaceOf({ ...cornerAsk, side: was.side }) !== null);
    const stepped = stepSuitReadout(was, {
      nowMs,
      eligible,
      handoverEndsAtMs: drawn?.handoverEndsAtMs ?? null,
      key,
      roomKey,
      placeable,
      holds,
      reduced: reducedRef.current,
      // the follow (MOTION's 0.15 s, translation only): what stands on the window as laid out this frame, and the time
      // since the last drawn frame (a long gap taken as one frame's worth, so a stall never throws the block); at the hover the
      // suit's settled place, not its bob (LOOK's 05:34 eye, the lead's 05:35 line)
      follow: live && followAsk && followAsk !== 'unready' ? { ask: followAsk, dtS: Math.min(0.1, Math.max(0, (nowMs - suitStepAt.current) / 1000)), atHover: atFloor.current } : null,
      measure: () => (el && settled ? suitAskOf(el, settled, lastSeenPx.current, glare, says.widthPx, says.heightPx, reserve) : null),
    });
    // MOTION's 04:05 cure: the craft's lines join the block only where it will stand; a craft chosen and not yet drawn in
    // the chase, with nothing else holding the block in the corner, means it is about to leave
    const pending = live && !reducedRef.current && !says.cone && !suitSteered.current && el !== null && !detailsOpen(el) && says.craftId !== null && !(drawn !== null && drawn.chase && drawn.craftId === says.craftId);
    // (version three: a corner the place's measure keeps, no place by the craft found this frame, is one the block stays in,
    // so the craft's lines join it there rather than wait unseen for a place that may never come)
    const next = { ...stepped, shown: suitCraftLines(was.shown, stepped.shown, { craftId: says.craftId, eligible, pending, refused: (stepped.roomless && stepped.roomKey === roomKey) || (inCorner && eligible && !placeable) }) };
    if (live) suitStepAt.current = nowMs;
    suit.current = next;
    if (next.shown !== was.shown) tell(next.shown);
    writeSuitPlace(el, next.shown.byCraft && next.place ? [next.place.leftPx, next.place.topPx] : null);
    drawSuitHairline(suitLine.current, next, box);
    if (!next.shown.byCraft && (next.shown.phase === 'corner' || next.shown.phase === 'placed')) return;
    if (suitWatch.current) return;
    const watch = () => {
      const now = performance.now();
      // the frame loop truly stopped (the photo's view, the way back, the layer's flight ended), not a slow frame: slowed four
      // times the loop's frames come 0.2 s apart, and stepping it as not live between them sent the block out of sight to
      // the corner and back every 1.2 s (AUDIT-D's verdict on the follow, 05:35)
      if (!suitFlying.current || suitSays.current.cone || now - suitStepAt.current > SUIT_READOUT_LOOP_LOST_MS) stepSuit(now, false);
      const s = suit.current.shown;
      if (!s.byCraft && (s.phase === 'corner' || s.phase === 'placed')) {
        suitWatch.current = 0;
        return;
      }
      suitWatch.current = window.requestAnimationFrame(watch);
    };
    suitWatch.current = window.requestAnimationFrame(watch);
  };
  useEffect(
    () => () => {
      if (suitWatch.current) window.cancelAnimationFrame(suitWatch.current);
      suitWatch.current = 0;
      if (suit.current.shown !== SUIT_READOUT_CORNER) tellSuit.current?.(SUIT_READOUT_CORNER);
      suit.current = suitReadoutStart(0);
    },
    []
  );
  // MOTION's 04:05 cure, where the frame loop does not run (Go there's camera flight, the photo's view, the way back):
  // no leave can follow within frames there, so the craft's lines may join the block where it stands
  const craftIdNow = craft?.id ?? null;
  useEffect(() => {
    const tell = tellSuit.current;
    if (flying || !tell) return;
    const s = suit.current;
    if (s.shown.linesFor === craftIdNow && !s.shown.linesHeld) return;
    suit.current = { ...s, shown: { ...s.shown, linesFor: craftIdNow, linesHeld: null } };
    tell(suit.current.shown);
  }, [flying, craftIdNow]);
  useEffect(() => {
    if (!flying || !cameraRef.current) {
      const was = steerNow.current;
      coneLeft.current = coneRef.current && was ? { positionPc: was.positionPc, rows: was.rows, setPcPerS: setSpeed.current, starPx: lastSeenPx.current } : null;
      setSteer(null);
      return undefined;
    }
    const resume = coneLeft.current;
    coneLeft.current = null;
    hands.current = new SteerHands(() => reducedRef.current);
    alive.current = ALIVE_AT_REST;
    // free flight keeps the speed the person set; a flight to a star starts its pace again from where it stands, as the
    // steering given back does
    setSpeed.current = resume && freeRef.current ? resume.setPcPerS : STEER_START_SPEED_PC_S;
    // near-star-flight-one (DECIDED-BY-LEAD 25 Nov 07:28): the hand-over heads at the star flown to (nearStar.ts)
    // The star is chosen once, at the hand-over: its own catalog row (found during the flight there), else the place
    // flown to; the aim, the pacing and the readout all go by it, so the flight never aims at one and is paced by another
    // version two (DECIDED-BY-LEAD 26 Nov 23:54): free flight has no star, so no hand-over turn, no pacing and no floor
    pacedStar.current = freeRef.current ? null : nearStarOf(rowInHand(), cameraRef.current.referencePc);
    pacedFor.current = placeKeyNow();
    // star-row-in-time-one: the approach never flies on a bare place while its row may yet come. Its pace is taken once
    // the row is in hand (taken up in the loop whenever it comes, steering or not) or its tiles are in with none for it
    // (the record's "else the place flown to", a floor of 1 AU); until then a flight flying on its own holds at its rest
    let paceTaken = !(bareStar(pacedStar.current) && !rowKnownHere());
    // (version two: how long this flight's pace has waited on the row, held at its rest or steered)
    let waitedS = 0;
    // reduce-motion-floor-one: under Reduce Motion a flight flying on its own is placed at its star's floor, nothing
    // flown: here when the star is known as the flight begins, so its first frame stands there; else in the loop below,
    // the view it leaves dissolving out over the record's dissolve
    const placeOnItsOwn = (takenNow: boolean) => reducedRef.current && autopilotRef.current && !steeringRef.current && !takenNow;
    // cone-keep-place-one: back from the photo's view, from where the flight stood (the hand-over below turns it to head
    // at the star from there); else from the flight camera as it stands
    let start = resume ? { positionPc: resume.positionPc, rows: resume.rows } : steerStartOf(cameraRef.current);
    const placedAtStart = pacedStar.current !== null && paceTaken && placeOnItsOwn(false);
    if (placedAtStart && pacedStar.current) start = { ...start, positionPc: onTheFloor(start.positionPc, pacedStar.current.positionPc, nearStarFloorPc(pacedStar.current)) };
    let placeDue = !paceTaken;
    // version three (AUDIT-D's corrected verdict): a camera placed and not yet flown a frame with time in it stands, so
    // it tells no speed; a step of no time flies nothing and tells the pace's ask, which is untrue of a camera standing
    let standing = placedAtStart;
    // go-there-through-one (DECIDED-BY-LEAD 19:37): a flight the page lets fly on into the approach is paced to come to
    // the floor GO_THERE_APPROACH_S after its rest, whatever the star, for the whole flight (the steering taken or given
    // back keeps it), its set speed never holding the pace back; the steering's own 2.5 s pace otherwise
    tau.current = NEAR_STAR_TAU_S;
    if (autopilotRef.current && pacedStar.current && paceTaken) pacePaced(start.positionPc, pacedStar.current, true);
    // speed-line-whole-one (MOTION's stack-measure item 2, F4a): the first report tells the speed the first step flies,
    // as every later one does, never the set speed: the pace toward the star (the step's own law), nothing while it
    // holds at its rest for the row, nothing placed at the floor, the set speed with no star
    const holdsAtStart = !paceTaken && autopilotRef.current && !steeringRef.current;
    const firstSpeed = placedAtStart || holdsAtStart ? 0 : nearStarStep(start, setSpeed.current, { yawRadPerS: 0, pitchRadPerS: 0 }, 0, pacedStar.current, tau.current).speedPcPerS;
    const first: SteerNow = { ...start, speedPcPerS: firstSpeed, chase: start.rows };
    steerNow.current = first;
    toldKey.current = '';
    setSteer(first);
    let handover = startHandover(start, pacedStar.current);
    // phone-orbit-one: the up the orbit goes round across, taken anew as each drag begins (below)
    orbitUp.current = [start.rows.y[0], start.rows.y[1], start.rows.y[2]];
    let wasDragging = false;
    // phone-star-open-one: the star at its resting place (the arrival record's) on the hand-over's first frame, the
    // hair between where the arrival put it and that place faded out over the turn
    const restPx = restPointPx(viewportWidthPx, viewportHeightPx, phone);
    const full: [number, number] = [nowShiftRef.current[0], nowShiftRef.current[1]];
    const photo = photoCameraRef.current;
    const atStart = pacedStar.current && photo ? screenThrough(photo, start.positionPc, start.rows, pacedStar.current.positionPc) : null;
    // cone-close-star-one (SPATIAL's timed walk of main f37fed8ba; the lead 1 Dec 00:42): back from the photo's view the
    // star last stood where the flight drew it, not where the arrival put it, so the hair the turn fades out runs from
    // there; the arrival's hair put it as far off as the flight had turned (236 px on a phone after an orbit at the floor)
    // and slid it back over the turn
    const fromSeen = resume?.starPx ?? null;
    const errorPx: [number, number] = !atStart ? [0, 0] : fromSeen ? [fromSeen[0] - restPx[0], fromSeen[1] - restPx[1]] : handoverShiftError(full, restPx, atStart);
    hold.current = { active: atStart !== null, errorPx, shiftPx: full };
    taken.current = false;
    atFloor.current = placedAtStart;
    floorWeight.current = 0;
    floorClock.current = 0;
    rise.current = 0;
    settle.current = 0;
    let wasSteering = steeringRef.current;
    // approach-orbit-one: how long the flight has flown on its own since the hand-over or the steering given back
    let orbitClock = 0;
    // reduce-motion-floor-one: the view a placement leaves, drawn again and copied in the same task (the star canvas
    // keeps no frame once shown), laid over the layer and dissolved out with the record's own keyframes and tokens.
    // Version two (AUDIT-D's verdict): laid over whole on the placement's frame, its dissolve begun on the frame after and
    // ended by the browser's own animationend, so long frames around the placement (a row's arrival on a slow machine)
    // never cut it
    const DISSOLVE_FALLBACK = 3;
    const DISSOLVE_STYLE = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
    let dissolve: { el: HTMLCanvasElement; until: number } | null = null;
    const dissolveFrom = (view: SteerNow) => {
      const c = canvas.current;
      const root = layerEl.current;
      if (!c || !root || !frameDraw.current) return;
      frameDraw.current(view);
      const shot = document.createElement('canvas');
      shot.width = c.width;
      shot.height = c.height;
      shot.getContext('2d')?.drawImage(c, 0, 0);
      shot.setAttribute('data-testid', 'flight-dissolve');
      shot.setAttribute('aria-hidden', 'true');
      shot.setAttribute('style', DISSOLVE_STYLE);
      dissolve?.el.remove();
      root.appendChild(shot);
      dissolve = { el: shot, until: Number.NaN };
    };
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      if (dissolve && Number.isNaN(dissolve.until)) {
        // it goes when the browser says its dissolve has played (animationend), however long the frames; the loop's
        // clock only stands behind that, at DISSOLVE_FALLBACK times its length (a hidden tab, animations turned off)
        const out = dissolve.el;
        out.addEventListener('animationend', () => out.remove(), { once: true });
        out.setAttribute('style', `${DISSOLVE_STYLE};animation:look-mo-frame-out var(--look-mo-dur-dissolve) var(--look-mo-ease-dissolve) both`);
        dissolve.until = now + MOTION_TOKENS.dissolveMs * DISSOLVE_FALLBACK;
      } else if (dissolve && now >= dissolve.until) {
        dissolve.el.remove();
        dissolve = null;
      }
      // go-there-through-one [proposed, SPATIAL's QUESTION of 27 Nov]: the steering given back while the flight may fly on
      // its own (Autopilot, the end of free flight) resumes the approach from where the camera stands: the star taken
      // again, the hands' speed dropped, the approach's own turn to head at it (which brings the star to its resting
      // place, the frame's shift being the one that holds it there when the camera heads at it)
      const steeringNow = steeringRef.current;
      const was = steerNow.current;
      if (wasSteering && !steeringNow && was) {
        if (!freeRef.current && !pacedStar.current && cameraRef.current) {
          pacedStar.current = nearStarOf(rowInHand(), cameraRef.current.referencePc);
          pacedFor.current = placeKeyNow();
        }
        hands.current = new SteerHands(() => reducedRef.current);
        setSpeed.current = STEER_START_SPEED_PC_S;
        if (pacedStar.current) pacePaced(was.positionPc, pacedStar.current, tau.current === NEAR_STAR_TAU_S && autopilotRef.current);
        handover = startHandover({ positionPc: was.positionPc, rows: was.rows }, pacedStar.current);
        taken.current = false;
      }
      wasSteering = steeringNow;
      // arrival-row-keyed-one (AUDIT-C's verdict on arrival-own-row-two): a new place asked while the flight flies (a
      // second Go there) starts with no pace of the star before and no row known, as the flight's start does: its own row
      // if known, else its bare place waited on, its own wait; taken up as a late row is, turned to and paced from where
      // the camera stands (the floor's and the orbit's state ease on as when a row is taken up late)
      if (was && pacedStar.current && !freeRef.current && pacedFor.current !== placeKeyNow() && cameraRef.current) {
        pacedStar.current = nearStarOf(rowInHand(), cameraRef.current.referencePc);
        pacedFor.current = placeKeyNow();
        paceTaken = !(bareStar(pacedStar.current) && !rowKnownHere());
        waitedS = 0;
        placeDue = !paceTaken;
        handover = startHandover({ positionPc: was.positionPc, rows: was.rows }, pacedStar.current);
        if (autopilotRef.current && paceTaken && pacedStar.current) pacePaced(was.positionPc, pacedStar.current, true, !steeringNow);
      }
      // star-row-in-time-one: the row taken up whenever it comes, with the turn to its own direction and the approach's
      // pace from where the camera stands; with none, the pace taken once its tiles are in; version two: or once it has
      // waited STAR_ROW_WAIT_S, the row's request given up as a failed one is (a row it brings later still taken up)
      if (waitedS >= STAR_ROW_WAIT_S && !rowKnownHere()) settleRow();
      const flownTo = pacedStar.current;
      if (was && flownTo && !freeRef.current) {
        // arrival-own-row-two: the row in hand once it is known (at once where it is the one the finding names), never a
        // nearer row the own one may yet replace; and an own row that comes after the row was known is taken up as a
        // late row is, so the flight never aims at one row and is paced by another
        const row = rowInHand();
        if (row && row !== flownTo) {
          pacedStar.current = row;
          pacedFor.current = placeKeyNow();
          handover = startHandover({ positionPc: was.positionPc, rows: was.rows }, row);
          placeDue = true;
          if (autopilotRef.current) pacePaced(was.positionPc, row, true, !steeringNow);
          paceTaken = true;
        } else if (!row && bareStar(flownTo) && !paceTaken && rowKnownHere()) {
          if (autopilotRef.current) pacePaced(was.positionPc, flownTo, true, !steeringNow);
          paceTaken = true;
        }
      }
      layerEl.current?.setAttribute('data-row', !pacedStar.current ? 'no star' : !bareStar(pacedStar.current) ? 'row' : paceTaken ? 'none' : 'waiting');
      const holding = !paceTaken && autopilotRef.current && !steeringNow && !taken.current;
      if (!paceTaken) waitedS += dt;
      loopNow.current = now;
      const hand = hands.current.frame(dt);
      const { input, speedDirection } = hand;
      const prev = steerNow.current;
      if (prev) {
        // The hands set a speed; the flight is paced by its distance to the star and kept outside the star's floor
        setSpeed.current = changeSpeed(setSpeed.current, speedDirection, dt);
        let rows = prev.rows;
        if (handover && pacedStar.current) ({ rows, handover } = stepHandover(handover, { positionPc: prev.positionPc, rows }, pacedStar.current, dt, reducedRef.current));
        const star = pacedStar.current;
        const cam = cameraRef.current;
        const pxPerRad = cam ? Math.hypot(cam.storedToScreen[0], cam.storedToScreen[3]) / ((cam.wcs.scaleDegPerPx * Math.PI) / 180) : Infinity;
        // phone-orbit-one (DECIDED-BY-LEAD 27 Nov 03:19 and 03:29): in a flight to a star every drag, the finger's and the
        // mouse's, goes round the star with the look held on it and the chase view turned with it (orbit.ts); the keys
        // still turn; free flight, with no star, keeps turning by the drag as before
        let from = prev.positionPc;
        let chaseFrom = prev.chase;
        const drag = hand.dragInput;
        const keys = { yawRadPerS: input.yawRadPerS - drag.yawRadPerS, pitchRadPerS: input.pitchRadPerS - drag.pitchRadPerS };
        // Across goes round the view's up (MOTION's item two): taken while the hand-over turns the view and as each drag
        // begins, then kept through the drag and its carry, so a drag across swings the sky sideways and the hold short
        // of the top is a hold within the drag
        orbitUp.current = orbitUpNext(orbitUp.current, rows.y, handover !== null, hand.dragHeld && !wasDragging);
        wasDragging = hand.dragHeld;
        const dragRound = star !== null && (drag.yawRadPerS !== 0 || drag.pitchRadPerS !== 0);
        if (star && dragRound) {
          const { yawRad, pitchRad } = orbitAngles(drag, dt, viewportWidthPx, viewportHeightPx);
          ({ positionPc: from, rows, chase: chaseFrom } = orbitStep({ positionPc: from, rows, chase: chaseFrom }, star.positionPc, orbitUp.current, yawRad, pitchRad));
        }
        // floor-turn-key-one (MOTION's stack-measure.md item 2, DECIDED-BY-LEAD 29 Nov; UIUX F6): standing at the floor
        // (as the last frame found it) the keys go round the star as the drag does there, at their own steady rate, the
        // look and the distance held; away from the floor they turn as before
        const keysRound = star !== null && atFloor.current && (keys.yawRadPerS !== 0 || keys.pitchRadPerS !== 0);
        if (keysRound && star) ({ positionPc: from, rows, chase: chaseFrom } = orbitStep({ positionPc: from, rows, chase: chaseFrom }, star.positionPc, orbitUp.current, keys.yawRadPerS * dt, keys.pitchRadPerS * dt));
        const keysTurn = keysRound ? { yawRadPerS: 0, pitchRadPerS: 0 } : keys;
        // floor-alive-one (MOTION's go-there-through-numbers.md number 2; SPATIAL's defaults, DECIDED-BY-LEAD 27 Nov 22:20):
        // a flight flying on its own to a star (no hand on it, the steering not taken, not under Reduce Motion) goes slowly
        // round the star, the look held on it, the sky sliding left; approach-orbit-one (MOTION's numbers, DECIDED-BY-LEAD
        // 29 Nov 05:32): from the hand-over (and from the steering given back), eased in over APPROACH_ORBIT_EASE_S, then
        // the floor's one rate through the approach, the brake and the floor
        const own = star !== null && !steeringNow && !taken.current && !reducedRef.current;
        orbitClock = own ? orbitClock + dt : 0;
        let orbitRadPerS = 0;
        if (own) {
          orbitRadPerS = approachOrbitWeight(orbitClock) * floorOrbitRadPerS(viewportWidthPx, pxPerRad);
          ({ positionPc: from, rows, chase: chaseFrom } = orbitStep({ positionPc: from, rows, chase: chaseFrom }, star.positionPc, orbitUp.current, orbitRadPerS * dt, 0));
        }
        // reduce-motion-floor-one: the star known while the flight is drawn: placed at its floor now, the view it leaves
        // dissolving out over the record's dissolve (resolveTransitionTiming under Reduce Motion), not a cut
        if (placeDue && paceTaken && star) {
          placeDue = false;
          if (placeOnItsOwn(taken.current)) {
            dissolveFrom(prev);
            from = onTheFloor(from, star.positionPc, nearStarFloorPc(star));
            standing = true;
          }
        }
        // fly-own-departure-one: from the hover the free flight first turns off the star's line, at the hand-over's own
        // turn and while it holds its place, until its heading stands square to the star (from there no straight path
        // comes nearer the star than the hover); then it takes up speed from the hover as the approach slowed into it, its speed
        // the distance over its own time constant (DEPARTURE_TAU_S), until the speed set. A key pressed in the turn steers at once.
        // Under Reduce Motion the turn and the speed are taken at once, as the hand-over's turn is
        let flySpeed = setSpeed.current;
        const dep = departure.current;
        if (dep && !star) {
          const toStar: Vec3 = [dep.starPc[0] - from[0], dep.starPc[1] - from[1], dep.starPc[2] - from[2]];
          const d = Math.hypot(toStar[0], toStar[1], toStar[2]);
          if (!dep.turned && (input.yawRadPerS !== 0 || input.pitchRadPerS !== 0)) dep.turned = true;
          if (!dep.turned && d > 0) {
            dep.seconds += dt;
            const share = handoverShare(dep.seconds, reducedRef.current);
            const u: Vec3 = [toStar[0] / d, toStar[1] / d, toStar[2] / d];
            const along = rows.z[0] * u[0] + rows.z[1] * u[1] + rows.z[2] * u[2];
            // square to the star: the look's part across the star's line, or the view's right where it looks straight at it
            const across: Vec3 = [rows.z[0] - u[0] * along, rows.z[1] - u[1] * along, rows.z[2] - u[2] * along];
            const an = Math.hypot(across[0], across[1], across[2]);
            const square = along > 0 ? headingRows(rows, an > 1e-9 ? across : rows.x) : null;
            if (square) {
              const left = turnBetween(rows, square);
              const part = share >= 1 ? 1 : (share - dep.made) / (1 - dep.made);
              rows = turnedRows(rows, left.axis, left.angleRad * part);
            }
            dep.made = share;
            if (share >= 1 || !square) dep.turned = true;
          }
          flySpeed = !dep.turned ? 0 : reducedRef.current ? setSpeed.current : Math.min(setSpeed.current, d / DEPARTURE_TAU_S);
          if (dep.turned && flySpeed >= setSpeed.current) departure.current = null;
        }
        const next = nearStarStep({ positionPc: from, rows }, holding ? 0 : flySpeed, star ? keysTurn : input, dt, star, tau.current);
        // (floor-turn-key-one: the camera's place, so a take or a test can measure the way round the star; approach-orbit-one:
        // last, the rate the flight's own orbit goes round it this frame, radians a second)
        const p = next.positionPc;
        layerEl.current?.setAttribute('data-near', `${next.distancePc.toExponential(9)} ${next.floorPc.toExponential(9)} ${next.pacedPcPerS.toExponential(9)} ${setSpeed.current.toExponential(9)} ${p[0].toExponential(12)} ${p[1].toExponential(12)} ${p[2].toExponential(12)} ${orbitRadPerS.toExponential(9)}`);
        atFloor.current = star !== null && next.distancePc <= next.floorPc * HOVER_WITHIN_FLOORS;
        // go-there-through-one: while it flies on its own the layer says so, and when it stands at the floor
        if (steeringNow) layerEl.current?.removeAttribute('data-autopilot');
        else layerEl.current?.setAttribute('data-autopilot', atFloor.current ? 'floor' : 'approach');
        // craft-alive-shoulder-one (06:55): the craft's lead from its framing point held within a quarter of the width
        const chase = capLead(followRows(chaseFrom, next.rows, dt, { reduced: reducedRef.current }), next.rows, maxLeadRad(viewportWidthPx, pxPerRad));
        // floor-alive-one with UIUX's F4 (UIUX-flight-READY.md, ruled 19:25 and 19:37): the speed line tells the truth while
        // the camera goes round the star at the floor, so the frame's speed there is the whole way it flew, the orbit's with it
        // (and while the keys go round it there, floor-turn-key-one; and through the approach, approach-orbit-one)
        // drag-speed-line-one (SPATIAL's walk, break one): and while a drag goes round the star, as the keys do there
        const floorOrbited = (orbitRadPerS > 0 || keysRound || dragRound) && dt > 0;
        const flownPcPerS = standing ? 0 : floorOrbited ? Math.hypot(next.positionPc[0] - prev.positionPc[0], next.positionPc[1] - prev.positionPc[1], next.positionPc[2] - prev.positionPc[2]) / dt : next.speedPcPerS;
        if (dt > 0) standing = false;
        const moved: SteerNow = { positionPc: next.positionPc, rows: next.rows, speedPcPerS: flownPcPerS, chase };
        // craft-alive-three version two: on the paced approach to a star the poses go by time to the hover (paceAsk); free flight as before
        const pace = star && !holding ? paceAsk({ setPcPerS: setSpeed.current, floorPc: next.floorPc, distancePc: next.distancePc, speedDirection, tauS: tau.current }) : undefined;
        alive.current = stepAlive(alive.current, aliveAsk(hand, next.speedPcPerS, reducedRef.current, pace), dt);
        // floor-alive-one: the weight eased in over the brake by the time to the hover; the suit rises and settles from its
        // framing point while it plays, and a rise a hand stops settles back on the brake's own smoothing, so it never jumps
        floorWeight.current = own ? floorAliveWeight(timeToHoverS(next.distancePc, setSpeed.current, next.floorPc, tau.current)) : 0;
        if (floorWeight.current > 0) floorClock.current += dt;
        else if (floorClock.current > 0) {
          settle.current = rise.current;
          floorClock.current = 0;
        }
        settle.current *= Math.exp(-dt / ALIVE_TAU.brake);
        rise.current = floorWeight.current * floorRise(floorClock.current) + settle.current;
        // phone-star-open-one: through the hand-over and after it, while the drawn camera catches up with the heading,
        // the frame moves so the star holds its resting place in the drawn view; at the person's first turn once the
        // hand-over is made the frame stays where it stands, so the turn moves the star
        const h = hold.current;
        if (h.active && star && photoCameraRef.current) {
          const at = screenThrough(photoCameraRef.current, moved.positionPc, aliveFrame(moved, alive.current).drawn, star.positionPc);
          h.shiftPx = frameShiftAt({ restPx, starPx: at, errorPx: h.errorPx, share: handover ? handover.made : 1, fallbackPx: h.shiftPx });
          // (a drag round the star keeps the star where it stands, so only a turn of the keys, or free flight's drag, lets go)
          const turning = star ? keys : input;
          if (!handover && (turning.yawRadPerS !== 0 || turning.pitchRadPerS !== 0)) h.active = false;
        }
        steerNow.current = moved;
        frameDraw.current?.(moved);
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    // W, S and the arrows are steering's while it lasts; Space stays Ask out loud, Esc Back to Moment
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
    const down = (e: KeyboardEvent) => {
      if (typing(e) || !SteerHands.takes(e.code)) return;
      hands.current.keyDown(e.code);
      // go-there-through-one (F2): a steering key while the flight flies on its own takes the steering
      takeSteering();
      e.preventDefault();
      e.stopPropagation();
    };
    const up = (e: KeyboardEvent) => {
      if (!SteerHands.takes(e.code)) return;
      hands.current.keyUp(e.code);
      e.stopPropagation();
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      dissolve?.el.remove();
      layerEl.current?.removeAttribute('data-autopilot');
      layerEl.current?.removeAttribute('data-rise');
      atFloor.current = false;
    };
  }, [flying]);
  // version three (AUDIT-D and the lead, 27 Nov 01:16): Fly on your own pressed while the person steers keeps the flight
  // where it is and drops only its star, in place: no hand-over turn from then on, no pacing, no floor
  // fly-own-departure-one (the film's find, LOOK's measure; the lead 1 Dec 01:15): pressed at the hover, the camera left
  // at the steering's start speed along the craft's heading, which points at the star, and passed through it in one
  // frame. The star it hovers by is kept for the departure (the loop below): never through it
  useEffect(() => {
    if (!freeFlight) {
      departure.current = null;
      return;
    }
    const hovered = pacedStar.current;
    departure.current = hovered && atFloor.current ? { starPc: hovered.positionPc, seconds: 0, made: 0, turned: false } : null;
    pacedStar.current = null;
    pacedFor.current = null;
  }, [freeFlight]);
  const toldSteer = useRef(onSteer);
  toldSteer.current = onSteer;
  // The page hears of the camera only when a number the readout shows would change (its three figures, its speed line)
  const tell = (s: SteerNow | null) => {
    if (!s) {
      toldKey.current = '';
      toldSteer.current?.(null);
      return;
    }
    // near-star-flight-one: the distance to the star as the flight draws it (its own catalog row), the one it is paced by
    const reference = cameraRef.current?.referencePc ?? [0, 0, 0];
    const ref = pacedStar.current?.positionPc ?? reference;
    const report = {
      fromEarthPc: Math.hypot(s.positionPc[0], s.positionPc[1], s.positionPc[2]),
      toStarPc: Math.hypot(s.positionPc[0] - ref[0], s.positionPc[1] - ref[1], s.positionPc[2] - ref[2]),
      speedPcPerS: s.speedPcPerS,
      // go-there-through-one (F3): whether the flight stands at the floor, where the page's rest hint stands
      atFloor: pacedStar.current ? atFloor.current : null,
    };
    const shown = (pc: number) => {
      const r = readoutDistance(pc * LY_PER_PC);
      return `${threeFigures(r.value)} ${r.unit}`;
    };
    const key = `${shown(report.toStarPc)}|${shown(report.fromEarthPc)}|${steeringSpeedLine(report.speedPcPerS)}|${report.atFloor === null ? 'no star' : report.atFloor ? 'floor' : ''}`;
    if (key === toldKey.current) return;
    // near-star-flight-one: near the star the paced speed and the distance change in every frame; the page hears of
    // them at most every READOUT_EVERY_MS of the loop's own clock, the latest numbers always told on the next frame after
    if (toldKey.current !== '' && loopNow.current - toldAt.current < READOUT_EVERY_MS) return;
    toldKey.current = key;
    toldAt.current = loopNow.current;
    toldSteer.current?.(report);
  };
  // back-figures-held-one (AUDIT-D's flight measure on main 5fe7afd71): through Back to Moment's way back the page keeps the
  // figures it was last told, as the readout's words leave by words out as they stand (the motion record); on main it was
  // told "none" as the way back began and showed the session's figure, a light year from the star, in that one frame. It
  // hears "none" once the way back is over, a flight there begins again, or the layer leaves
  // (told on a new steer only: `steer` holds the loop's first report, the frames telling the page themselves)
  const backNowRef = useRef(travellingBack);
  backNowRef.current = travellingBack;
  useEffect(() => {
    if (!steer && backNowRef.current) return;
    tell(steer);
  }, [steer]);
  useEffect(() => {
    if (!travellingBack && !steer && toldKey.current !== '') tell(null);
  }, [travellingBack, steer]);
  useEffect(
    () => () => {
      if (toldKey.current !== '') toldSteer.current?.(null);
    },
    [],
  );
  // A press on the sky (not a drag) in the flight view; while steering, a drag turns
  const sky = useRef<HTMLDivElement>(null);
  const toldPress = useRef(onPressSky);
  toldPress.current = onPressSky;
  const toldDrag = useRef(onDragSky);
  toldDrag.current = onDragSky;
  useEffect(() => {
    const el = sky.current;
    if (!el) return undefined;
    let start: { x: number; y: number; t: number } | null = null;
    let lastMove = { x: 0, y: 0, t: 0 };
    let dragged = false;
    const downP = (e: PointerEvent) => {
      start = { x: e.clientX, y: e.clientY, t: performance.now() };
      lastMove = { ...start };
      dragged = false;
      el.setPointerCapture?.(e.pointerId);
    };
    const moveP = (e: PointerEvent) => {
      if (!start) return;
      if (!dragged && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) {
        dragged = true;
        toldDrag.current?.();
        // go-there-through-one (F2): a drag while the flight flies on its own takes the steering
        takeSteering();
      }
      const now = performance.now();
      if (dragged) hands.current.drag(e.clientX - lastMove.x, e.clientY - lastMove.y, (now - lastMove.t) / 1000);
      lastMove = { x: e.clientX, y: e.clientY, t: now };
    };
    const upP = () => {
      if (start && !dragged) toldPress.current?.();
      hands.current.release();
      start = null;
    };
    el.addEventListener('pointerdown', downP);
    el.addEventListener('pointermove', moveP);
    el.addEventListener('pointerup', upP);
    el.addEventListener('pointercancel', upP);
    return () => {
      el.removeEventListener('pointerdown', downP);
      el.removeEventListener('pointermove', moveP);
      el.removeEventListener('pointerup', upP);
      el.removeEventListener('pointercancel', upP);
    };
  }, [cone]);
  const gain = cone ? CONE_FIELD_GAIN : 1;
  const gainRef = useRef(gain);
  gainRef.current = gain;
  const coneRef = useRef(cone);
  coneRef.current = cone;
  // back-floor-no-jump-one: on the travel back after a flight, the pose between where the flight last stood and the
  // travel's own (its progress q), about the star flown to (else the place picked), and the steering frame's shift
  // going with q to the travel's own
  const backFrom = travellingBack && !cone ? lastPose.current : null;
  const backShare = backShareOf(session.spatialView?.transitionProgress ?? 0);
  const backStarPc: Vec3 | null = pacedStar.current?.positionPc ?? (camera && Math.hypot(...camera.referencePc) > 0 ? camera.referencePc : null);
  const backNow = backFrom && camera ? backPoseAt(backFrom, steerStartOf(camera), backStarPc, backShare) : null;
  const backShift: [number, number] = backFrom ? [backFrom.shiftPx[0] * (1 - backShare), backFrom.shiftPx[1] * (1 - backShare)] : [0, 0];
  // The camera the stars are drawn through: the photo's own in the flight, the orbit camera in the cone view
  const view = useMemo<StarView | null>(
    () => (camera ? (cone ? coneStarView(session, orbit, viewportWidthPx, viewportHeightPx, phone) : backNow ? starViewOfSteer(arrivedFlightCamera(camera, backShift), backNow) : steer ? starViewOfSteer(arrivedFlightCamera(camera, steerShift()), { positionPc: steer.positionPc, rows: steer.chase }) : starViewOfFlight(camera)) : null),
    [camera, cone, orbit, phone, steer, backNow?.positionPc[0], backNow?.positionPc[1], backNow?.positionPc[2], backNow?.rows, backShift[0], backShift[1], session.observationSolution, viewportWidthPx, viewportHeightPx]
  );
  const viewRef = useRef(view);
  viewRef.current = view;
  // The star flown to, found in its own catalog row; its bloom as the camera sees it now (none in the cone view)
  const [arrival, setArrival] = useState<ArrivalStar | null>(null);
  const arrivalRef = useRef(arrival);
  arrivalRef.current = arrival;
  // arrival-own-row-one (cure two): the place flown to the row was found for, so a row found for another place is never kept
  const arrivalFor = useRef('');
  // and where the finding's own row stands in the tiles: its place moved by its own proper motion to the tiles' epoch
  const flownRef = useRef<CatalogReference | undefined>(undefined);
  flownRef.current = session.observationSolution?.findings.find((f) => f.id === session.selectedFindingId)?.catalogRef;
  const matchOf = (referencePc: Vec3): Vec3 => rowPlaceAtEpoch(referencePc, rowMotionOf(flownRef.current), source.current?.manifest?.epochJulianYear ?? null);
  // arrival-own-row-two (the lead's 07:44 line): where the finding names its catalog id and the source gives detail tiles,
  // the arrival is the row with that catalog and id. Until the details round the place are in (or one failed, or the
  // wait passed), the nearest row is held back, neither drawn nor flown to; it is the arrival only where no own row came.
  const heldNearest = useRef<{ star: ArrivalStar; key: string } | null>(null);
  // the tiles whose detail was asked for this place (each once), and those still to come
  const ownAsked = useRef(new Set<string>());
  const ownPending = useRef(new Set<Promise<void>>());
  const ownIdFor = (src: FlightTileSource): OwnRowId | null => (src.loadDetail ? ownRowIdOf(flownRef.current?.catalogSourceId) : null);
  /** A row found for the place: the arrival where it is nearer than the one kept for this place, or the finding's own. */
  const offerArrival = (found: ArrivalStar, placeKey: string): boolean => {
    const kept = arrivalFor.current === placeKey ? arrivalRef.current : null;
    if (nearerArrival(kept, found) !== found) return false;
    arrivalRef.current = found;
    arrivalFor.current = placeKey;
    setArrival(found);
    return true;
  };
  /** The row is known, found or not: the nearest held back is the arrival unless the own row came. */
  const settleRow = () => {
    rowKnownFor.current = placeKeyNow();
    const held = heldNearest.current;
    heldNearest.current = null;
    if (held) offerArrival(held.star, held.key);
  };
  /** The row in hand for the pace: once known, or at once where it is the row the finding names. */
  const rowInHand = (): ArrivalStar | null => {
    const row = arrivalRef.current;
    return row && arrivalFor.current === placeKeyNow() && (rowKnownHere() || row.ownRow) ? row : null;
  };
  /** A tile with a row in the window: its detail asked once for this place, and its row with the finding's id offered. */
  const askOwnRow = (src: FlightTileSource, tile: CatalogStarCoreTile, placeKey: string, own: OwnRowId) => {
    const tileKey = `${tile.layer}/${tile.pix}`;
    if (!src.loadDetail || ownAsked.current.has(tileKey)) return;
    ownAsked.current.add(tileKey);
    const pending = ownPending.current;
    const asked: Promise<void> = src.loadDetail(tile.layer, tile.pix, tile.order).then(
      (detail) => {
        pending.delete(asked);
        const flight = cameraRef.current;
        if (source.current !== src || !flight || keyOfReference(flight.referencePc) !== placeKey) return;
        const at = ownRowIndexOf(tile.flags, detail, own);
        const row = at >= 0 ? arrivalStarAtRow(tile, at, flight.referencePc, matchOf(flight.referencePc)) : null;
        if (row) offerArrival({ ...row, ownRow: true }, placeKey);
      },
      () => {
        pending.delete(asked);
      }
    );
    pending.add(asked);
  };
  const bloom = useMemo(() => (!cone && arrival && view ? arrivalBloomOf(arrival, view) : null), [arrival, view, cone]);
  // craft-star-light-one: the key in the drawn row's colour, made once for each list and row (AUDIT-D: not on every render)
  const litCandidates = useMemo(() => withDrawnStarColour(keyCandidates, arrival), [keyCandidates, arrival]);
  const bloomRef = useRef(bloom);
  bloomRef.current = bloom;
  const referenceKey = camera ? keyOfReference(camera.referencePc) : '';
  // milkyway-flight-one's steering dome, in a canvas of its own behind this one, drawn by the frame loop too
  const domeDraw = useRef<((v: DomeView) => void) | null>(null);
  // flight-stars-finish-one: the finish's maker, read once a mount
  const finishMaker = useRef(makeFinish);
  finishMaker.current = makeFinish;
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  /**
   * star-row-in-time-one: the tiles that could hold the star flown to's own row, asked of the source ahead of the view's
   * queue; once they are all in (or one failed: the view's queue tries it again, and a row it brings is still taken up)
   * the row is known, found or not. Nothing to wait for with no star at a distance, or a source that gives all at once.
   */
  const askRow = (src: FlightTileSource) => {
    rowKnownFor.current = null;
    const reference = cameraRef.current?.referencePc;
    const around = reference ? rowViewOf(reference) : null;
    if (!around) {
      settleRow();
      return;
    }
    const key = keyOfReference(reference!);
    const here = () => source.current === src && cameraRef.current !== null && keyOfReference(cameraRef.current.referencePc) === key;
    // arrival-own-row-two: and the details of every tile in hand with a row in the window, the own row's among them
    // (a tile that comes meanwhile asks its own), each in once it is in or has failed
    const detailsIn = () => {
      if (!here()) return;
      const pending = [...ownPending.current];
      if (!pending.length) settleRow();
      else void Promise.all(pending).then(detailsIn);
    };
    const known = () => {
      if (!here()) return;
      const own = ownIdFor(src);
      const g = gpu.current;
      if (own && g) {
        const match = matchOf(reference!);
        for (const entry of g.tiles.values()) if (arrivalStarOfTile(entry.tile, reference!, match)) askOwnRow(src, entry.tile, key, own);
      }
      detailsIn();
    };
    if (!src.loadFirst) known();
    else src.loadFirst(around).then(known, known);
  };
  const onDrag = useCallback((dx: number, dy: number) => setOrbit((o) => dragConeOrbit(o, dx, dy)), []);
  const onWheel = useCallback((dy: number) => setOrbit((o) => zoomConeOrbit(o, dy)), []);

  // The GL program and the tile source, once per mount
  useEffect(() => {
    let current = true;
    const el = canvas.current;
    const made = el ? createGpu(el, (c, gl) => (finishMaker.current ?? createFlightFinish)(c, gl, viewportWidthPx, viewportHeightPx, dpr)) : null;
    if (!made) {
      // (star-row-in-time-one: no catalog is asked here, so no row can come: the flight flies the place flown to)
      rowKnownFor.current = ROW_KNOWN_EVERYWHERE;
      setState('failed');
      return undefined;
    }
    gpu.current = made;
    // flight-draw-once-one: tiles that come after the first are drawn once on the next frame, however many came
    let frame = 0;
    let drawsAtSchedule = 0;
    let pendingFound: ArrivalStar | null = null;
    const drawTiles = (g: Gpu, v: StarView, found: ArrivalStar | null) =>
      drawFrame(g, v, canvas.current!, dpr, gainRef.current, found && !coneRef.current ? arrivalBloomOf(found, v) : bloomRef.current, found ?? arrivalRef.current, !coneRef.current, wordsTop.current);
    const onTile = (tile: CatalogStarCoreTile) => {
      const g = gpu.current;
      const v = viewRef.current;
      if (!current || !g || !v || !canvas.current) return;
      const key = `${tile.layer}/${tile.pix}`;
      const entry = uploadTile(g, tile, v.referencePc, g.tiles.get(key));
      if (!entry) return;
      // arrival-own-row-one (cure two): the row nearest the finding's own row's place across every tile, whichever loads
      // first or last; a row this tile brings is taken only where it is nearer than the one kept for this place
      const placeKey = keyOfReference(v.referencePc);
      const inWindow = arrivalStarOfTile(tile, v.referencePc, matchOf(v.referencePc));
      // arrival-own-row-two: where the finding names its catalog id, the nearest is held back until the row is known, and
      // the tile's detail asked for the row with that id
      const src = source.current;
      const own = src && inWindow ? ownIdFor(src) : null;
      let found: ArrivalStar | null = null;
      if (inWindow && own && !rowKnownHere()) {
        const held = heldNearest.current?.key === placeKey ? heldNearest.current.star : null;
        heldNearest.current = { star: nearerArrival(held, inWindow)!, key: placeKey };
      } else if (inWindow && offerArrival(inWindow, placeKey)) {
        // (star-row-in-time-one: in the flight's hands from this task on, not from the next render)
        found = inWindow;
      }
      if (src && own) askOwnRow(src, tile, placeKey, own);
      // The flight's orientation is fixed, so the sky-sphere stars on screen are counted once per tile
      const flight = cameraRef.current;
      entry.noDistanceOnScreen = flight ? noDistanceStarsOnScreen(tile, starViewOfFlight(flight)) : 0;
      g.tiles.set(key, entry);
      let stars = 0;
      let skySphere = 0;
      let noDistanceOnScreen = 0;
      for (const t of g.tiles.values()) {
        stars += t.tile.count;
        skySphere += t.skySphere;
        noDistanceOnScreen += t.noDistanceOnScreen;
      }
      setCounts({ stars, skySphere, noDistanceOnScreen });
      if (g.draws === 0) {
        // The first stars in the task that brings them, so Real sky's leave in the same paint
        drawTiles(g, v, found);
        setState('drawn');
        toldStars.current?.(true);
        return;
      }
      if (found) pendingFound = found;
      if (frame) return;
      drawsAtSchedule = g.draws;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const now = gpu.current;
        const view = viewRef.current;
        const shown = pendingFound;
        pendingFound = null;
        // Any draw since showed every tile uploaded so far
        if (current && now && view && canvas.current && now.draws === drawsAtSchedule) drawTiles(now, view, shown);
      });
    };
    void openTiles(onTile).then(
      (opened) => {
        if (!current) {
          opened.dispose();
          return;
        }
        source.current = opened;
        askRow(opened);
        if (photoCameraRef.current) opened.setView(arrivalViewCone(photoCameraRef.current, fullShiftRef.current));
      },
      () => {
        // No stand-in stars: an unavailable catalog leaves the panorama alone rather than invented stars over it
        if (!current) return;
        rowKnownFor.current = ROW_KNOWN_EVERYWHERE;
        setState('unavailable');
      }
    );
    return () => {
      current = false;
      if (frame) cancelAnimationFrame(frame);
      source.current?.dispose();
      source.current = null;
      const g = gpu.current;
      if (g) {
        for (const t of g.tiles.values()) {
          for (const b of t.buffers) g.gl.deleteBuffer(b);
          g.gl.deleteVertexArray(t.vao);
        }
        g.gl.deleteProgram(g.program);
        if (g.bloom) g.gl.deleteProgram(g.bloom.program);
        g.finish?.dispose();
      }
      gpu.current = null;
    };
  }, [openTiles, dpr]);

  // The photo's sky for the loader when the photo, its frame or the window changes (the flight's orientation is fixed;
  // the cone view shows the same stars, around the photo's cone)
  // The cone holds the sky the whole move to the resting place shows, asked once per flight, not every frame
  useEffect(() => {
    if (photoCamera && source.current) source.current.setView(arrivalViewCone(photoCamera, fullShift));
  }, [photoCamera?.wcs, photoCamera?.storedToScreen, fullShift[0], fullShift[1]]);

  // A new star flown to: its row among the tiles already loaded, and the tiles that could hold it asked for first
  useEffect(() => {
    const g = gpu.current;
    const found = g && camera ? arrivalStarOfTiles(g, camera.referencePc, matchOf(camera.referencePc)) : null;
    // arrival-own-row-two: a new place asks its own details, and holds its nearest back while the own row may come
    ownAsked.current = new Set();
    ownPending.current = new Set();
    const holds = found !== null && source.current !== null && ownIdFor(source.current) !== null;
    heldNearest.current = holds ? { star: found, key: referenceKey } : null;
    arrivalRef.current = holds ? null : found;
    arrivalFor.current = referenceKey;
    setArrival(arrivalRef.current);
    if (source.current) askRow(source.current);
  }, [referenceKey]);

  // Every change of where the camera stands, or of the orbit, draws a frame
  useEffect(() => {
    const g = gpu.current;
    if (g && view && canvas.current && g.tiles.size > 0) drawFrame(g, view, canvas.current, dpr, gain, bloom, arrival, !cone, wordsTop.current);
  }, [view, dpr, gain, bloom, arrival, cone]);

  // flight-stars-finish-one: the finish's buffers follow the window
  useEffect(() => {
    gpu.current?.finish?.setSize(viewportWidthPx, viewportHeightPx, dpr);
  }, [viewportWidthPx, viewportHeightPx, dpr]);

  // milkyway-flight-one: the steering dome says when it has drawn, and that it has gone when steering stops
  const toldDome = useRef(onSkyDome);
  toldDome.current = onSkyDome;
  const onDomeDrawn = useCallback((drawn: boolean) => toldDome.current?.(drawn), []);

  useEffect(() => {
    told.current?.(counts.noDistanceOnScreen);
  }, [counts.noDistanceOnScreen]);

  // D27 item 1: rings on the matched stars, kept out of the disclosure, the readout and the bar
  const keepOut = keepOutBoxes();
  const ringRadius = phone ? RING_RADIUS_PX_PHONE : RING_RADIUS_PX;
  const rings = !cone && view && !steer ? flightRings(session, view, keepOut, ringRadius) : [];
  const layerEl = useRef<HTMLDivElement>(null);
  const steerRings = useRef<SVGSVGElement>(null);
  // steer-frame-one: each frame while steering, drawn by the loop with no React render: the stars and the bloom, the
  // rings (set in their own svg), the craft, the layer's distance, and the page's numbers when they change
  useEffect(() => {
    frameDraw.current = (s) => {
      if (!cameraRef.current) return;
      // phone-star-open-one: every layer draws through the steering frame's shift (the stars, rings, dome and craft)
      const shiftPx = steerShift();
      const cam = arrivedFlightCamera(cameraRef.current, shiftPx);
      // craft-alive-one: the drawn camera rolls with a share of the craft's bank; the chase keeps its own axes
      const a = alive.current;
      const { drawn, craft: craftAlive } = aliveFrame(s, a);
      const v = starViewOfSteer(cam, { positionPc: s.positionPc, rows: drawn });
      // back-floor-no-jump-one: the pose the way back leaves from, as this frame drew it
      lastPose.current = { positionPc: s.positionPc, rows: drawn, craftRows: s.rows, shiftPx };
      layerEl.current?.setAttribute('data-drawn', drawnReadout(s.positionPc, drawn.z, shiftPx));
      // Where the star flown to stands in the drawn view, for a take and a test to read
      const held = pacedStar.current;
      const seen = held ? screenThrough(cam, s.positionPc, drawn, held.positionPc) : null;
      lastSeenPx.current = seen ? [seen[0], seen[1]] : null;
      if (seen) layerEl.current?.setAttribute('data-star-px', `${seen[0].toFixed(2)},${seen[1].toFixed(2)}`);
      else layerEl.current?.removeAttribute('data-star-px');
      // craft-star-clear-steer-one: on the phone, while the star flown to is held at its resting point (flying on its own,
      // and a drag round it, which holds it there), the craft keeps clear of its mark as at the arrival's resting place
      craftClear.current = phone && hold.current.active && seen ? markClearOf(seen) : undefined;
      const craftNow = { ...craftAlive, shiftPx, riseShare: rise.current, reduced: reducedRef.current, ...(craftClear.current ? { clearOfPx: craftClear.current } : {}) };
      const g = gpu.current;
      const star = arrivalRef.current;
      domeDraw.current?.(v);
      const bloom = star ? arrivalBloomOf(star, v) : null;
      lastBloom.current = bloom;
      if (g && canvas.current && g.tiles.size > 0) drawFrame(g, v, canvas.current, dpr, gainRef.current, bloom, star, true, wordsTop.current);
      const svg = steerRings.current;
      if (svg) svg.innerHTML = flightRings(session, v, keepOutBoxes(), ringRadius).map((r) => `<circle data-finding-id="${r.findingId}" cx="${r.xPx}" cy="${r.yPx}" r="${ringRadius}" fill="none" stroke="${RING_STROKE}" stroke-width="1"></circle>`).join('');
      craftDraw.current?.(craftNow);
      stepSuit(performance.now(), true);
      layerEl.current?.setAttribute('data-alive', `${a.bank.toFixed(3)} ${a.speed.toFixed(3)} ${a.brake.toFixed(3)} ${a.roll.toFixed(3)} ${a.fallBack.toFixed(3)}`);
      layerEl.current?.setAttribute('data-rise', rise.current.toFixed(5));
      layerEl.current?.setAttribute('data-from-earth-pc', Math.hypot(s.positionPc[0], s.positionPc[1], s.positionPc[2]).toFixed(4));
      tell(s);
    };
    return () => {
      frameDraw.current = null;
    };
  });

  const at = view?.observerPc ?? [0, 0, 0];
  const fromEarthPc = Math.hypot(at[0], at[1], at[2]);
  // craft-switch-motion-1: once a craft was shown in this flight its layer stays, so a switch to Your view frames it out
  // The craft's place: below and left of the star at the arrival, on the star's own move (15:50); while the person
  // steers, pilot-1e's framing
  const baseFraming = craftFraming ?? (camera ? laptopCraftFraming(camera) : undefined);
  // back-floor-no-jump-one: the way back keeps the framing the flight last flew with (the page measures the phone's
  // readout again as it leaves, which would move the craft's band in one frame)
  const flownFraming = useRef<CraftFraming | undefined>(undefined);
  useEffect(() => {
    if (flying) flownFraming.current = baseFraming;
  });
  const craftPlace = backNow ? (flownFraming.current ?? baseFraming) : baseFraming && shift && !steer ? arrivalCraftFraming(baseFraming, viewportWidthPx, viewportHeightPx, phone, arrivalProgress(session)) : baseFraming;
  return (
    <>
    {(flying || backNow) && view && <FlightDomeLayer view={view} viewportWidthPx={viewportWidthPx} viewportHeightPx={viewportHeightPx} drawRef={domeDraw} onDrawn={onDomeDrawn} />}
    <div
      ref={layerEl}
      className="flight-stars"
      data-testid="flight-stars"
      data-state={state}
      data-view={cone ? 'cone' : 'flight'}
      data-steer={flying ? (freeFlight ? 'free' : 'star') : undefined}
      data-stars={counts.stars}
      data-sky-sphere={counts.skySphere}
      data-no-distance-on-screen={counts.noDistanceOnScreen}
      data-from-earth-pc={fromEarthPc.toFixed(4)}
      data-drawn={!flying && view ? drawnReadout(view.observerPc, view.rows.z, backFrom ? backShift : [0, 0]) : undefined}
      data-bloom-px={bloom ? bloom.diameterPx.toFixed(1) : undefined}
      data-bloom-at={bloom ? `${bloom.xPx.toFixed(1)},${bloom.yPx.toFixed(1)}` : undefined}
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', mixBlendMode: cone ? 'normal' : 'screen', background: cone ? '#000' : undefined }}
    >
      <canvas
        ref={canvas}
        width={Math.round(viewportWidthPx * dpr)}
        height={Math.round(viewportHeightPx * dpr)}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}
      />
    </div>
    {!cone && steer && (
      <svg key="steering" ref={steerRings} className="flight-rings" data-testid="flight-rings" aria-hidden="true" width={viewportWidthPx} height={viewportHeightPx} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'visible' }} />
    )}
    {rings.length > 0 && (
      <svg key="flight" className="flight-rings" data-testid="flight-rings" aria-hidden="true" width={viewportWidthPx} height={viewportHeightPx} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'visible' }}>
        {rings.map((r) => (
          <circle key={r.findingId} data-finding-id={r.findingId} cx={r.xPx} cy={r.yPx} r={ringRadius} fill="none" stroke={RING_STROKE} strokeWidth={1} />
        ))}
      </svg>
    )}
    {cone && view && geometry && <ConeLayer session={session} view={view} geometry={geometry} keepOut={keepOut} onDrag={onDrag} onWheel={onWheel} />}
    {!cone && (onPressSky || onDragSky || steering) && (
      <div ref={sky} className="flight-sky" data-testid="flight-sky" data-steering={steer && steering ? 'true' : 'false'} aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'auto', touchAction: 'none', cursor: steer ? 'grab' : 'pointer' }} />
    )}
    {!cone && (craft || craftSeen) && camera && <FlightCraftLayer camera={camera} craft={craft ?? null} keyCandidates={litCandidates} framing={craftPlace} phone={phone} reduced={reducedRef.current} steer={backNow && backFrom ? { positionPc: backNow.positionPc, rows: backNow.rows, craftRows: rowsCarriedWith(backFrom.craftRows, backFrom.rows, backNow.rows), alive: alive.current, shiftPx: backShift, riseShare: rise.current, reduced: reducedRef.current, ...(craftClear.current ? { clearOfPx: craftClear.current } : {}) } : steer ? { ...aliveFrame(steerNow.current ?? steer, alive.current).craft, shiftPx: steerShift(), riseShare: rise.current, reduced: reducedRef.current, ...(craftClear.current ? { clearOfPx: craftClear.current } : {}) } : null} drawRef={craftDraw} drawnRef={craftDrawn} {...(craftLoad ? { load: craftLoad } : {})} {...(makeCraftRenderer ? { makeRenderer: makeCraftRenderer } : {})} />}
    {/* suit-readout-place-one: the hairline from the backpack to the readout's head line, over the craft, while the
        craft carries the readout (drawn from the frame loop, suitReadoutDom.ts; drawn in and out by motion.css); it
        leaves with the readout's words at Back to Moment; the laptop only */}
    {onSuitReadout && !phone && (
      <svg ref={suitLine} className={travellingBack ? 'suit-hairline is-leaving' : 'suit-hairline'} data-testid="suit-hairline" aria-hidden="true" width={viewportWidthPx} height={viewportHeightPx} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
        <line stroke={SUIT_HAIRLINE_STROKE} strokeWidth={1} pathLength={1} />
        <circle r={SUIT_HAIRLINE_DOT_R_PX} fill={SUIT_HAIRLINE_DOT_FILL} />
      </svg>
    )}
    </>
  );
};
