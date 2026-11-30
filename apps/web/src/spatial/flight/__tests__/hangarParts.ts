import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CRAFTS } from '../crafts.js';

// The hangar's phone files as boxes, for the craft layer's tests (moved from craftPhoneFrame.test.tsx by
// craft-star-clear-steer-one, unchanged).

/**
 * Each craft's model as the phone draws it: one box mesh for each part (mesh primitive) of its phone file, each part's
 * own bounds read from the file's glTF JSON (POSITION's min and max, which glTF requires) through its node's transform,
 * so the layer measures the parts of the real file without decoding its geometry.
 */
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
type GltfNode = { mesh?: number; skin?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] };
const mul4 = (a: readonly number[], b: readonly number[]) => {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return o;
};
const trs = (n: GltfNode): number[] => {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale ?? [1, 1, 1];
  const [tx, ty, tz] = n.translation ?? [0, 0, 0];
  return [(1 - 2 * (y! * y! + z! * z!)) * sx!, 2 * (x! * y! + z! * w!) * sx!, 2 * (x! * z! - y! * w!) * sx!, 0, 2 * (x! * y! - z! * w!) * sy!, (1 - 2 * (x! * x! + z! * z!)) * sy!, 2 * (y! * z! + x! * w!) * sy!, 0, 2 * (x! * z! + y! * w!) * sz!, 2 * (y! * z! - x! * w!) * sz!, (1 - 2 * (x! * x! + y! * y!)) * sz!, 0, tx!, ty!, tz!, 1];
};
function partsOfFile(path: string): { min: number[]; max: number[] }[] {
  const buf = readFileSync(path);
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8')) as { nodes?: GltfNode[]; meshes: { primitives: { attributes: { POSITION: number } }[] }[]; accessors: { min: number[]; max: number[] }[] };
  const nodes = json.nodes ?? [];
  const parent = new Map<number, number>();
  nodes.forEach((n, i) => (n.children ?? []).forEach((c) => parent.set(c, i)));
  const world = (i: number): number[] => (parent.has(i) ? mul4(world(parent.get(i)!), trs(nodes[i]!)) : trs(nodes[i]!));
  const parts: { min: number[]; max: number[] }[] = [];
  nodes.forEach((n, i) => {
    if (n.mesh === undefined) return;
    // A skinned mesh's positions are in the model's frame at its bind pose (glTF ignores its node's transform)
    const m = n.skin !== undefined ? IDENTITY : world(i);
    for (const p of json.meshes[n.mesh]!.primitives) {
      const a = json.accessors[p.attributes.POSITION]!;
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (const sx of [0, 1]) for (const sy of [0, 1]) for (const sz of [0, 1]) {
        const v = [sx ? a.max[0]! : a.min[0]!, sy ? a.max[1]! : a.min[1]!, sz ? a.max[2]! : a.min[2]!];
        for (let k = 0; k < 3; k++) {
          const w = m[k]! * v[0]! + m[4 + k]! * v[1]! + m[8 + k]! * v[2]! + m[12 + k]!;
          lo[k] = Math.min(lo[k]!, w);
          hi[k] = Math.max(hi[k]!, w);
        }
      }
      parts.push({ min: lo, max: hi });
    }
  });
  return parts;
}
const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../public');
export const PARTS: Readonly<Record<string, { min: number[]; max: number[] }[]>> = Object.fromEntries(Object.values(CRAFTS).map((c) => [c.id, partsOfFile(`${PUBLIC}${c.phoneModelUrl}`)]));
export const boxModel = (id: string) => async () => {
  const g = new THREE.Group();
  for (const b of PARTS[id]!) {
    const geometry = new THREE.BoxGeometry(b.max[0]! - b.min[0]!, b.max[1]! - b.min[1]!, b.max[2]! - b.min[2]!);
    geometry.translate((b.max[0]! + b.min[0]!) / 2, (b.max[1]! + b.min[1]!) / 2, (b.max[2]! + b.min[2]!) / 2);
    g.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
  }
  return g;
};
