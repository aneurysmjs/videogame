import * as THREE from 'three';

/**
 * Where a ray first meets a mesh: what `raycaster.intersectObject(mesh, false)[0]` gives, to the
 * last bit, without what three works out for every triangle met (its uv, normal, face, an
 * object for each) or the sort. A plain loop over the mesh's own arrays, with the same tests in
 * the same order: the bounding sphere and box first, then three's watertight test on each
 * triangle (a ray never slips between two that share an edge), each material's side respected.
 *
 * What it cannot read as it is (a skinned, instanced or morphed mesh, places stored packed or
 * interleaved) goes to three's `Raycaster`, so the answer is the same either way.
 */

/** A ray (unit direction) and the stretch of it that counts, in the world. */
export interface RayReach {
  ray: THREE.Ray;
  near: number;
  far: number;
}

/** Where a ray first meets a mesh, in the world. */
export interface MeshHit {
  distance: number;
  point: THREE.Vector3;
}

const raycaster = new THREE.Raycaster();
const layers = new THREE.Layers();
const sphere = new THREE.Sphere();
const local = new THREE.Ray();
const sphereHit = new THREE.Vector3();
const inverse = new THREE.Matrix4();
const point = new THREE.Vector3();
/** Vertices to shear room for at first: doubled as a bigger mesh is met. */
const FIRST_ROOM = 4096;

/** What three's `Raycaster` answers, for a mesh this file does not read itself. */
function raycast(mesh: THREE.Mesh, { ray, near, far }: RayReach): MeshHit | null {
  raycaster.ray.copy(ray);
  raycaster.near = near;
  raycaster.far = far;
  const [hit] = raycaster.intersectObject(mesh, false);

  return hit ? { distance: hit.distance, point: hit.point } : null;
}

/** A mesh whose triangles are its geometry's, as stored: none of three's special cases. */
function readable(mesh: THREE.Mesh): boolean {
  const { geometry } = mesh;
  const position = geometry.attributes.position;
  const morphed = geometry.morphAttributes.position && mesh.morphTargetInfluences;

  return (
    !('isSkinnedMesh' in mesh) &&
    !('isInstancedMesh' in mesh) &&
    !('isBatchedMesh' in mesh) &&
    !morphed &&
    position !== undefined &&
    !('isInterleavedBufferAttribute' in position) &&
    !position.normalized &&
    position.itemSize === 3 &&
    !(geometry.index && geometry.index.normalized)
  );
}

/** The ray in a mesh's own frame, sheared along its longest axis, as three's test takes it. */
interface Sheared {
  /** Which axis is the ray's longest (`kz`), and the other two, as three orders them. */
  kx: number;
  ky: number;
  kz: number;
  sx: number;
  sy: number;
  sz: number;
  ox: number;
  oy: number;
  oz: number;
}

const sheared: Sheared = { kx: 0, ky: 0, kz: 0, sx: 0, sy: 0, sz: 0, ox: 0, oy: 0, oz: 0 };

/** Shear `ray` (in the mesh's frame) as `Ray.intersectTriangle` does: `false` for no direction. */
function shear(ray: THREE.Ray): boolean {
  const { x: dx, y: dy, z: dz } = ray.direction;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  const adz = Math.abs(dz);

  if (adx >= ady && adx >= adz) {
    sheared.kz = 0;
    sheared.kx = dx >= 0 ? 1 : 2;
    sheared.ky = dx >= 0 ? 2 : 1;
  } else if (ady >= adz) {
    sheared.kz = 1;
    sheared.kx = dy >= 0 ? 2 : 0;
    sheared.ky = dy >= 0 ? 0 : 2;
  } else {
    sheared.kz = 2;
    sheared.kx = dz >= 0 ? 0 : 1;
    sheared.ky = dz >= 0 ? 1 : 0;
  }

  const along = [dx, dy, dz];
  const dkz = along[sheared.kz];

  if (dkz === 0) {
    return false;
  }

  sheared.sx = along[sheared.kx] / dkz;
  sheared.sy = along[sheared.ky] / dkz;
  sheared.sz = 1 / dkz;
  const { x, y, z } = ray.origin;
  sheared.ox = x;
  sheared.oy = y;
  sheared.oz = z;

  return true;
}

/** Each vertex of the mesh being met, sheared: its two across, then how far along. Kept. */
let shearedPlaces = new Float64Array(FIRST_ROOM * 3);

/**
 * Every vertex of a mesh (`count` of them in `places`) moved to the ray's origin and sheared as
 * `shear` says, as `Ray.intersectTriangle` does to each corner of a triangle: once a vertex
 * instead of once a corner, the very same numbers.
 */
function shearPlaces(places: ArrayLike<number>, count: number): Float64Array {
  if (shearedPlaces.length < count * 3) {
    shearedPlaces = new Float64Array(Math.max(count * 3, shearedPlaces.length * 2));
  }

  const out = shearedPlaces;
  const { kx, ky, kz, sx, sy, ox, oy, oz } = sheared;
  const okx = kx === 0 ? ox : kx === 1 ? oy : oz;
  const oky = ky === 0 ? ox : ky === 1 ? oy : oz;
  const okz = kz === 0 ? ox : kz === 1 ? oy : oz;

  for (let at = 0; at < count * 3; at += 3) {
    const along = places[at + kz] - okz;
    out[at] = places[at + kx] - okx - sx * along;
    out[at + 1] = places[at + ky] - oky - sy * along;
    out[at + 2] = along;
  }

  return out;
}

/** One run of triangles drawn with one material: corners `start` to `end`. */
interface Run {
  start: number;
  end: number;
  side: THREE.Side;
}

/** The runs of corners three looks through, in its order: one per group with a list of materials. */
function runsOf(mesh: THREE.Mesh, corners: number): Run[] {
  const { geometry, material } = mesh;
  const { drawRange } = geometry;

  if (!Array.isArray(material)) {
    return [
      {
        start: Math.max(0, drawRange.start),
        end: Math.min(corners, drawRange.start + drawRange.count),
        side: material.side,
      },
    ];
  }

  return geometry.groups.map((group) => ({
    start: Math.max(group.start, drawRange.start),
    end: Math.min(corners, Math.min(group.start + group.count, drawRange.start + drawRange.count)),
    side: material[group.materialIndex ?? 0].side,
  }));
}

/** Where the ray first meets `mesh`, between `near` and `far`, or `null`. */
export function firstHit(mesh: THREE.Mesh, reach: RayReach): MeshHit | null {
  if (!mesh.layers.test(layers) || mesh.material === undefined) {
    return null;
  }
  if (!readable(mesh)) {
    return raycast(mesh, reach);
  }

  const { ray, near, far } = reach;
  const { geometry, matrixWorld } = mesh;

  // The bounding sphere in the world, then the box in the mesh's frame, as three tests them.
  if (geometry.boundingSphere === null) {
    geometry.computeBoundingSphere();
  }
  const bounds = geometry.boundingSphere;
  if (!bounds) {
    return null;
  }
  sphere.copy(bounds).applyMatrix4(matrixWorld);
  local.copy(ray).recast(near);
  if (!sphere.containsPoint(local.origin)) {
    if (local.intersectSphere(sphere, sphereHit) === null) {
      return null;
    }
    if (local.origin.distanceToSquared(sphereHit) > (far - near) ** 2) {
      return null;
    }
  }

  inverse.copy(matrixWorld).invert();
  local.copy(ray).applyMatrix4(inverse);
  if (geometry.boundingBox !== null && !local.intersectsBox(geometry.boundingBox)) {
    return null;
  }
  if (!shear(local)) {
    return null;
  }

  const { count } = geometry.attributes.position;
  const places = shearPlaces(geometry.attributes.position.array, count);
  const indices = geometry.index?.array;
  const corners = indices ? indices.length : count;
  const { sz } = sheared;
  let best: MeshHit | null = null;

  for (const { start, end, side } of runsOf(mesh, corners)) {
    const culled = Number(side !== THREE.DoubleSide);
    // Seen from behind, a triangle is taken the other way round.
    const flip = side === THREE.BackSide;

    for (let corner = start; corner < end; corner += 3) {
      const first = (indices ? indices[corner] : corner) * 3;
      const second = (indices ? indices[corner + 1] : corner + 1) * 3;
      const third = (indices ? indices[corner + 2] : corner + 2) * 3;
      const a = flip ? third : first;
      const b = second;
      const c = flip ? first : third;
      const ax = places[a];
      const ay = places[a + 1];
      const bx = places[b];
      const by = places[b + 1];
      const cx = places[c];
      const cy = places[c + 1];

      const u = cx * by - cy * bx;
      const v = ax * cy - ay * cx;
      const w = bx * ay - by * ax;

      // Three's test, without a branch a sign: most triangles fail it, so the one branch left is
      // nearly always taken the same way. Culled, any edge against it misses; else, edges both ways.
      const against = Number(u < 0) | Number(v < 0) | Number(w < 0);
      const along = Number(u > 0) | Number(v > 0) | Number(w > 0) | culled;
      if ((against & along) !== 0) {
        continue;
      }

      const det = u + v + w;
      if (det === 0) {
        continue;
      }

      const scaled = sz * (u * places[a + 2] + v * places[b + 2] + w * places[c + 2]);
      if (det > 0 ? scaled < 0 : scaled > 0) {
        continue;
      }

      point.copy(local.origin).addScaledVector(local.direction, scaled / det);
      point.applyMatrix4(matrixWorld);
      const distance = ray.origin.distanceTo(point);

      // Three sorts its hits nearest first, keeping their order on a tie: the first one wins.
      if (distance >= near && distance <= far && (!best || distance < best.distance)) {
        best = { distance, point: point.clone() };
      }
    }
  }

  return best;
}
