import * as THREE from 'three';
import { shadowDepthFor } from '@/modules/game/engine/shadowDepth';

/**
 * One shape drawn in copies, in one draw call however many: each copy placed, turned and sized by
 * a matrix of its own, tinted by a colour of its own, and, where the copies fade, as see-through
 * as it says. For what there are many of and what three.js would draw a mesh at a time: the
 * drones' shells, the shots in flight, the flashes where they land (phase 6 of the rendering
 * plan).
 *
 * Filled again every frame, as a layer of particles is (`engine/particles.ts`): whoever draws
 * with it adds what it has this frame (`add`), and once everything has, the game shows them
 * (`show`), which also begins the next frame's. Nothing holds a copy from one frame to the next,
 * so nothing is freed and nothing leaks: what is not added again is not drawn again.
 *
 * - **A fixed capacity, made with the game.** Past it `add` answers `false` and draws nothing:
 *   whoever asked draws it another way, or leaves it out.
 * - **Never culled as a whole.** three.js would cull the lot by a sphere worked out once, and
 *   copies that move would vanish at the screen's edge. So every copy is handed to the card,
 *   which clips those out of view: their corners are placed, and no pixel of them is shaded.
 * - **Their programs are made with the game.** Until the first frame is drawn the mesh shows
 *   with no copies: three.js then makes what draws it (and what draws its shadow) and draws
 *   nothing. From then on it shows only while it has copies: nothing to draw is no draw call.
 * - **Classic materials**, so three.js's own programs, on either renderer: the colour of each
 *   copy is the shape's `color`, one a copy (`vertexColors`), with its opacity where they fade.
 * - **A depth material of their own where they cast shadows** (`shadowDepthFor`), so the shadow
 *   pass keeps one program for them from frame to frame.
 */

export interface CopiesParams {
  /** The shape of each copy: the copies' own from here on, and let go of with them. */
  geometry: THREE.BufferGeometry;
  /**
   * What they are drawn with, white where a copy's colour is to show as it is: the copies' own
   * too. It is told to take each copy's colour (`vertexColors`).
   */
  material: THREE.Material;
  /** The most drawn at once. */
  capacity: number;
  /**
   * Whether each copy has an opacity of its own. They are then drawn farthest first, as
   * three.js draws see-through meshes, and take their place among the frame's other see-through
   * things by their middle.
   */
  fades?: boolean;
  /** Whether they are drawn into the sun's shadow map. Not unless told. */
  castShadow?: boolean;
  /**
   * Where they come among the frame's see-through things, as a layer of particles says it
   * (`ParticlesParams.order`): after those of a lower order, before those of a higher one. 0
   * unless given, where three.js places them by their middle.
   */
  order?: number;
}

/** One copy to draw this frame: read as it is added, never kept. */
export interface Copy {
  /** Where the shape is, how it is turned and how large, in the world. */
  place: THREE.Matrix4;
  color: THREE.Color;
  /** 0 (not seen) to 1, where the copies fade: all there unless given. */
  opacity?: number;
}

export interface Copies {
  /** One to draw this frame. `false`, and nothing drawn, past the capacity. */
  add(copy: Copy): boolean;
  /**
   * Draw what was added since the last time, seen from `camera`, and begin the next frame's:
   * once a frame, after everything that adds has.
   */
  show(camera: THREE.Camera): void;
  /** How many are drawn. */
  count(): number;
  /** The shape, for what draws one on its own the same (a drone that fades). */
  geometry: THREE.BufferGeometry;
  /** The mesh that draws them, for tests. */
  mesh: THREE.InstancedMesh;
  /** Take them out of what they are in, and let go of the shape, the material and the buffers. */
  dispose(): void;
}

/** Numbers of a matrix. */
const PLACE = 16;

/** Copies of a shape, in `parent`: none until some are added. */
export function createCopies(
  parent: THREE.Object3D,
  {
    geometry,
    material,
    capacity,
    fades = false,
    castShadow = false,
    order: drawn = 0,
  }: CopiesParams,
): Copies {
  /** Numbers of a copy's colour: with its opacity where they fade. */
  const tint = fades ? 4 : 3;
  const colors = new THREE.InstancedBufferAttribute(new Float32Array(capacity * tint), tint);
  colors.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('color', colors);
  material.vertexColors = true;

  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.castShadow = castShadow;
  /**
   * What they cast their shadows with, where they cast any: a depth material of their own, as the
   * level's copies of a prop have (`shadowDepthFor` says why). With three.js's own, shared with
   * every plain mesh, the shadow pass looked its program up again going into the copies and
   * again coming out of them: twice a frame more than a game without them.
   */
  const depth = castShadow ? shadowDepthFor([mesh]) : null;
  // They are anywhere, and move: the sphere three.js would work out once says nothing of them.
  mesh.frustumCulled = false;
  // Where three.js takes them to be when it puts the frame's see-through things in order.
  mesh.boundingSphere = new THREE.Sphere();
  mesh.renderOrder = drawn;
  parent.add(mesh);

  /**
   * Where a copy that fades waits until `show` has put them in order; one that does not is
   * written where it is drawn from at once.
   */
  const places = fades ? new Float32Array(capacity * PLACE) : mesh.instanceMatrix.array;
  const tints = fades ? new Float32Array(capacity * tint) : colors.array;
  /** How far each is from the camera, squared, and the order they are drawn in. */
  const depths = new Float32Array(fades ? capacity : 0);
  const order: number[] = [];
  const eye = new THREE.Vector3();
  /** Copies added since the last `show`. */
  let added = 0;
  /** Whether a frame has been shown: the first shows the mesh with no copies. */
  let shown = false;
  let disposed = false;

  /** Put the copies that fade where they are drawn from, the farthest from `camera` first. */
  function sorted(camera: THREE.Camera) {
    camera.getWorldPosition(eye);
    order.length = 0;
    const middle = mesh.boundingSphere!.center.set(0, 0, 0);
    for (let n = 0; n < added; n++) {
      const x = places[n * PLACE + 12];
      const y = places[n * PLACE + 13];
      const z = places[n * PLACE + 14];
      depths[n] = (x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2;
      middle.x += x / added;
      middle.y += y / added;
      middle.z += z / added;
      order.push(n);
    }
    order.sort((a, b) => depths[b] - depths[a]);

    const matrices = mesh.instanceMatrix.array;
    order.forEach((from, to) => {
      for (let n = 0; n < PLACE; n++) {
        matrices[to * PLACE + n] = places[from * PLACE + n];
      }
      for (let n = 0; n < tint; n++) {
        colors.array[to * tint + n] = tints[from * tint + n];
      }
    });
  }

  return {
    geometry,
    mesh,

    add({ place, color, opacity = 1 }) {
      if (added >= capacity) {
        return false;
      }
      place.toArray(places, added * PLACE);
      tints[added * tint] = color.r;
      tints[added * tint + 1] = color.g;
      tints[added * tint + 2] = color.b;
      if (fades) {
        tints[added * tint + 3] = Math.min(1, Math.max(0, opacity));
      }
      added += 1;

      return true;
    },

    show(camera) {
      if (fades && added > 0) {
        sorted(camera);
      }
      if (added > 0) {
        for (const [attribute, width] of [
          [mesh.instanceMatrix, PLACE],
          [colors, tint],
        ] as const) {
          attribute.clearUpdateRanges();
          attribute.addUpdateRange(0, added * width);
          attribute.needsUpdate = true;
        }
      }
      mesh.count = added;
      // Nothing to draw is no draw call, but for the first frame: what draws them is made then.
      mesh.visible = added > 0 || !shown;
      shown = true;
      added = 0;
    },

    count: () => mesh.count,

    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      parent.remove(mesh);
      mesh.dispose();
      geometry.dispose();
      material.dispose();
      depth?.dispose();
    },
  };
}
