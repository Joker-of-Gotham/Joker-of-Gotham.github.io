import * as THREE from "three";

interface Part {
  geometry: THREE.BufferGeometry;
  matrixWorld: THREE.Matrix4;
}
interface Span { start: number; end: number; near: number; far: number }
export interface StreetBuffer {
  xyz: Float32Array;
  normals: Int16Array;
  uvs: Float32Array | null;
  indices: Uint16Array | Uint32Array;
  ranges: Span[];
  bounds: number[];
}

/** Compute tight world bounds once, including eccentric geometry such as bent rails.
 * A part's origin (often the start of an entire quay) is not a visibility bound. */
export function partBounds(part: Part, target: THREE.Box3) {
  if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
  return target.copy(part.geometry.boundingBox!).applyMatrix4(part.matrixWorld);
}

/** All CPU work here is transferable. Group by actual depth, with wide pieces
 * keeping their complete index span while either endpoint is still in view. */
export function packStreet(parts: Part[], districtZ: number, textured = true): StreetBuffer {
  const blocks = new Map<number, { parts: Part[]; near: number; far: number }>();
  const bounds = new THREE.Box3(), box = new THREE.Box3();
  let n = 0, m = 0;
  for (const part of parts) {
    const source = part.geometry;
    n += source.attributes.position.count;
    m += source.index?.count ?? source.attributes.position.count;
    partBounds(part, box);
    bounds.union(box);
    const key = Math.floor((box.min.z + box.max.z) / 16);
    let block = blocks.get(key);
    if (!block) {
      block = { parts: [], near: -Infinity, far: Infinity };
      blocks.set(key, block);
    }
    block.parts.push(part);
    block.near = Math.max(block.near, box.max.z);
    block.far = Math.min(block.far, box.min.z);
  }

  const xyz = new Float32Array(n * 3), normals = new Int16Array(n * 3);
  const uvs = textured ? new Float32Array(n * 2) : null;
  const indices = n > 65535 ? new Uint32Array(m) : new Uint16Array(m);
  const normalMatrix = new THREE.Matrix3();
  const ranges: Span[] = [];
  let base = 0, offset = 0;
  for (const [, block] of [...blocks].sort(([a],[b]) => b - a)) {
    const start = offset;
    for (const part of block.parts) {
      const { attributes, index } = part.geometry;
      const { position, normal, uv } = attributes;
      const a = part.matrixWorld.elements;
      const b = normalMatrix.getNormalMatrix(part.matrixWorld).elements;
      const p = position.array, v = normal.array;
      // All city primitives have tightly packed xyz attributes and affine
      // transforms. Avoid millions of polymorphic Vector3 conversions.
      for (let j = 0, i = base * 3; j < p.length; j += 3, i += 3) {
        const x = p[j], y = p[j+1], z = p[j+2];
        xyz[i]   = a[0]*x + a[4]*y + a[8]*z + a[12];
        xyz[i+1] = a[1]*x + a[5]*y + a[9]*z + a[13];
        xyz[i+2] = a[2]*x + a[6]*y + a[10]*z + a[14] - districtZ;
        const nx = v[j], ny = v[j+1], nz = v[j+2];
        const u = b[0]*nx + b[3]*ny + b[6]*nz;
        const w = b[1]*nx + b[4]*ny + b[7]*nz;
        const t = b[2]*nx + b[5]*ny + b[8]*nz;
        const length = Math.sqrt(u*u + w*w + t*t);
        const scale = length > 0 ? 32767 / length : 0;
        normals[i]   = u * scale;
        normals[i+1] = w * scale;
        normals[i+2] = t * scale;
      }
      if (uv && uvs) uvs.set(uv.array, base * 2);
      const count = index?.count ?? position.count;
      for (let i = 0; i < count; i++) indices[offset++] = base + (index ? index.array[i] : i);
      base += position.count;
    }
    ranges.push({ start, end: offset, near: block.near, far: block.far });
  }
  bounds.min.z -= districtZ;
  bounds.max.z -= districtZ;
  return { xyz, normals, uvs, indices, ranges, bounds: [...bounds.min.toArray(), ...bounds.max.toArray()] };
}

export function streetGeometry({ xyz, normals, uvs, indices, ranges, bounds }: StreetBuffer) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(xyz, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3, true));
  if (uvs) geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.boundingBox = new THREE.Box3(new THREE.Vector3().fromArray(bounds), new THREE.Vector3().fromArray(bounds, 3));
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
  return {
    geometry,
    trim(cameraZ: number, distance: number) {
      let start = indices.length, end = 0;
      for (const range of ranges) {
        if (range.far > cameraZ + 18 || range.near < cameraZ - distance) continue;
        start = Math.min(start, range.start);
        end = Math.max(end, range.end);
      }
      geometry.setDrawRange(start, Math.max(0, end - start));
      return end > start;
    }
  };
}
