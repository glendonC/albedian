import * as THREE from 'three';
import { ACES_INPUT_SCALE, CRAFT_GALAXY_TO_KEY_AT_FLOOR, CRAFT_HIGHLIGHT_CEILING_INPUT, CRAFT_WHITE_CAP_INPUT, craftLighting, keyToFillOf, nearStarShare, type CraftLighting, type CraftSkyLight, type KeyLight, type Vec3 } from './craftLight.js';
import { fillOcclusionShader } from './craftFillOcclusion.js';

/**
 * chase-light-one (lead's answer on craft-alive-one: from behind the craft shows its form, a rim from the star ahead):
 * when the key star shines from behind the craft, the suit's cloth and the craft's foil and paint scatter its light
 * forward at their edges, so the figure is ringed with the star's own light where a plain directional light gives
 * nothing (its light reaches only the far side). The edge light: the surface's own colour times the star's tint, at
 * EDGE_SHARE of the key, growing toward the silhouette as (1 - facing) to the EDGE_POWER, and only as much as the star
 * is behind the craft from the camera. Its one source is the key; nothing is added when the star is beside or behind
 * the camera.
 */
export const EDGE_SHARE = 1;
export const EDGE_POWER = 3;

/**
 * craft-star-light-one (b) (DECIDED-BY-LEAD 27 Nov 23:34 on LOOK's sheet, which tried 1, 2 and 3): the edge light's
 * share of the key where the star shines as our Sun does on Earth: the figure stands dark against the glare with the
 * star's own colour on its edges, its seen side still read (median luma 75 to 83 at the floor) and nothing clipped.
 */
export const EDGE_SHARE_AT_FLOOR = 3;

/**
 * craft-star-light-one (b): the star's own rim grows as the flight nears: EDGE_SHARE a light year from the star and
 * beyond, rising on a log scale of the star's light (the one near-star curve, nearStarShare, as the fill's ratio rises in
 * keyToFillOf) to `atFloor` at the floor, held there nearer; above the lit-white cap foil-clip-one's shoulder holds it
 * under white. Its one source is still the key, in the key's catalog colour.
 */
export function edgeShareOf(nearShare: number, atFloor: number = EDGE_SHARE_AT_FLOOR): number {
  const s = Number.isFinite(nearShare) ? Math.min(1, Math.max(0, nearShare)) : 0;
  return EDGE_SHARE * (atFloor / EDGE_SHARE) ** s;
}

/** The uniforms every patched material of one renderer shares, set once a frame. */
export interface EdgeLightUniforms {
  readonly uEdgeColor: { value: THREE.Color };
  readonly uEdgePower: { value: number };
}

export function createEdgeLightUniforms(): EdgeLightUniforms {
  return { uEdgeColor: { value: new THREE.Color(0, 0, 0) }, uEdgePower: { value: EDGE_POWER } };
}

const PATCHED = new WeakSet<THREE.Material>();

/** The fragment lines the edge light adds just before the material's output (three r187's MeshStandardMaterial). */
export const EDGE_FRAGMENT = 'outgoingLight += diffuseColor.rgb * uEdgeColor * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), uEdgePower);';

const glslFloat = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
const KNEE = glslFloat(CRAFT_WHITE_CAP_INPUT);
const SPAN = glslFloat(CRAFT_HIGHLIGHT_CEILING_INPUT - CRAFT_WHITE_CAP_INPUT);

/**
 * foil-clip-one (the lit-white cap held for every light): craftLight.ts's highlightRollOff on the whole outgoing light,
 * the edge light with it, by its largest channel at the exposure three's ACES reads (toneMappingExposure over 0.6), so
 * a glint keeps its colour and no surface goes to white; nothing changes at or under the cap, and nothing where three
 * does not tone map.
 */
export const HIGHLIGHT_FRAGMENT = [
  '#ifdef TONE_MAPPING',
  '{',
  `  float craftPeak = max( max( outgoingLight.r, outgoingLight.g ), outgoingLight.b ) * toneMappingExposure / ${glslFloat(ACES_INPUT_SCALE)};`,
  `  if ( craftPeak > ${KNEE} ) outgoingLight *= ( ${KNEE} + ${SPAN} * ( 1.0 - exp( - ( craftPeak - ${KNEE} ) / ${SPAN} ) ) ) / craftPeak;`,
  '}',
  '#endif',
].join('\n');

/** Patches each standard material of a model once, sharing `uniforms`; other materials are left as they are. */
export function addEdgeLight(model: THREE.Object3D, uniforms: EdgeLightUniforms): number {
  let patched = 0;
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!(material instanceof THREE.MeshStandardMaterial) || PATCHED.has(material)) continue;
      PATCHED.add(material);
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uEdgeColor = uniforms.uEdgeColor;
        shader.uniforms.uEdgePower = uniforms.uEdgePower;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uEdgeColor;\nuniform float uEdgePower;')
          .replace('#include <opaque_fragment>', `${EDGE_FRAGMENT}\n${HIGHLIGHT_FRAGMENT}\n#include <opaque_fragment>`);
        // craft-ao-fill-one: the sky fill's occlusion, in the programs of the materials markFillOcclusion marked
        fillOcclusionShader(shader);
      };
      material.customProgramCacheKey = () => 'craft-edge-light';
      material.needsUpdate = true;
      patched += 1;
    }
  });
  return patched;
}

/**
 * The edge light's colour for a frame: the key's tint at EDGE_SHARE of the key's radiance on a white surface facing
 * it (1 / pi for an irradiance of 1), times how far the star is behind the craft from the camera (the cosine between
 * the camera's way to the craft and the way to the key; 0 when the key is beside or behind the camera).
 */
export function edgeLightColor(cameraToCraft: Vec3, toKey: Vec3, keyTint: Vec3, share = EDGE_SHARE): Vec3 {
  const n = Math.hypot(cameraToCraft[0], cameraToCraft[1], cameraToCraft[2]) || 1;
  const behind = Math.max(0, (cameraToCraft[0] * toKey[0] + cameraToCraft[1] * toKey[1] + cameraToCraft[2] * toKey[2]) / n);
  const k = (share * behind) / Math.PI;
  return [keyTint[0] * k, keyTint[1] * k, keyTint[2] * k];
}

/** craft-star-light-one (b): the two far ends a frame's light is drawn with; unset, the ruled ones. */
export interface StrengthEnds {
  readonly galaxyAtFloor?: number;
  readonly edgeAtFloor?: number;
}

/**
 * craft-star-light-one (b): one frame's light on the craft besides the key, in one call so the layer cannot lose a part:
 * the key's near-star share (nearStarShare) sets both the Milky Way's second light (galaxyToKeyOf, inside craftLighting)
 * and the star's edge light (edgeShareOf), with the fill at the key's ratio (keyToFillOf) as before.
 */
export function craftFrameLighting({ key, craftFromCameraM, keyDirection, sky, ends = {} }: { key: Pick<KeyLight, 'magnitude' | 'distancePc' | 'tint'>; craftFromCameraM: Vec3; keyDirection: Vec3; sky: CraftSkyLight | null; ends?: StrengthEnds }): { look: CraftLighting; edge: Vec3; nearShare: number } {
  const nearShare = nearStarShare(key.magnitude, key.distancePc);
  const look = craftLighting({ craftFromCameraM, keyDirection, sky, keyToFill: keyToFillOf(key), nearShare, galaxyAtFloor: ends.galaxyAtFloor ?? CRAFT_GALAXY_TO_KEY_AT_FLOOR });
  const edge = edgeLightColor(craftFromCameraM, keyDirection, key.tint, edgeShareOf(nearShare, ends.edgeAtFloor ?? EDGE_SHARE_AT_FLOOR));
  return { look, edge, nearShare };
}
