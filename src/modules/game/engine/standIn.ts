import * as THREE from 'three';

/**
 * Stand-ins, for three.js's new renderer (`engine/nodeDrawer.ts`): a copy of a mesh drawn once,
 * out of sight, so that what the mesh is drawn with is made before the mesh shows, and held.
 *
 * The new renderer makes what a draw needs as the draw first comes (the shader written from the
 * material's nodes, its shader modules, the pipeline: one for every blending, depth setting,
 * side and layout of the vertices), counts each by what is drawn with it, and lets go of it with
 * the last. A stand-in is one more thing drawn with it, with materials of its own (copies), so it
 * stays when the mesh goes: the next of its kind (the flash of the weapon she takes out next, the
 * next enemy to come in) finds everything made. Today's renderer needs nearly none: a program of
 * its knows nothing of blending or of depth, so the few it has are shared by nearly everything,
 * and made as the level comes in. It lets go of a program with the last material drawn with it
 * all the same, so a body whose material is like no other's is given stand-ins there too
 * (`keepFades`, `engine/fade.ts`).
 */

/** How far under the world a stand-in is drawn, in metres: in no view. */
const OUT_OF_SIGHT = -10_000;

/**
 * How many meshes' stand-ins a scene keeps once the meshes are gone: the oldest go first. Enough
 * for every weapon she carries and a few enemies between two of a kind; each is a hidden mesh and
 * what three.js keeps to draw one, a few kilobytes.
 */
const KEPT = 256;

/** The stand-ins of meshes that are gone, by the scene they are in, oldest first. */
const outlived = new WeakMap<THREE.Object3D, Drawable[][]>();

/** Every stand-in made: what looks through a scene for meshes passes over them. */
const standIns = new WeakSet<THREE.Object3D>();

/** Whether `object` is a stand-in, and no part of what the game shows. */
export function isStandIn(object: THREE.Object3D): boolean {
  return standIns.has(object);
}

/** What is drawn with a material, a mesh at a time: a mesh, lines or points. */
export type Drawable = THREE.Mesh | THREE.Line | THREE.Points;

interface StandInParams {
  /** What it stands in for: its geometry, its bones and which way round its faces are. */
  mesh: Drawable;
  /** The scene `mesh` is in. */
  scene: THREE.Object3D;
  /** What it is drawn with: copies of the mesh's materials, in the state to be held. */
  materials: THREE.Material | THREE.Material[];
  castShadow: boolean;
}

/**
 * A stand-in for `mesh`, put at the root of `scene`: drawn by the next frame, far under the
 * world, and hidden from then on.
 */
function addStandIn({ mesh, scene, materials, castShadow }: StandInParams): Drawable {
  const standIn = mesh.clone(false);
  standIns.add(standIn);
  standIn.material = materials;
  // Where it is drawn says nothing of what draws it, but which way round its faces are does.
  standIn.position.set(0, OUT_OF_SIGHT, 0);
  standIn.quaternion.identity();
  standIn.scale.set(mesh.matrixWorld.determinant() < 0 ? -1 : 1, 1, 1);
  if (standIn instanceof THREE.SkinnedMesh) {
    // Placed by its own matrix, not by the bones alone: under the world with the rest.
    standIn.bindMode = THREE.DetachedBindMode;
    standIn.bindMatrixInverse.identity();
  }
  standIn.visible = true;
  standIn.castShadow = castShadow;
  standIn.frustumCulled = false;
  standIn.raycast = () => undefined;
  standIn.onAfterRender = () => {
    standIn.visible = false;
    standIn.onAfterRender = THREE.Object3D.prototype.onAfterRender;
  };
  scene.add(standIn);

  return standIn;
}

export interface HoldLooksParams {
  /** What is to be drawn later with nothing made: in a scene already. */
  mesh: Drawable;
  /**
   * Each way it is drawn that is to be held: copies of its materials in that state, one for
   * one. They are the stand-ins' own from here on, and disposed of with them.
   */
  looks: readonly THREE.Material[][];
  /** Whether they are drawn into the shadows too, as a mesh that casts one is. Not unless told. */
  castShadow?: boolean;
}

/**
 * Give `mesh` a stand-in for each of `looks`, in the scene it is in. They outlive it: when the
 * first of its own materials is disposed of they are kept on, hidden, until `KEPT` meshes more
 * have gone the same way.
 */
export function holdLooks({ mesh, looks, castShadow = false }: HoldLooksParams) {
  let scene: THREE.Object3D = mesh;
  while (scene.parent) {
    scene = scene.parent;
  }
  const own: THREE.Material[] = [mesh.material].flat();
  const several = Array.isArray(mesh.material);
  const made = looks.map((copies) =>
    addStandIn({ mesh, scene, materials: several ? copies : copies[0], castShadow }),
  );

  const gone = () => {
    for (const material of own) {
      material.removeEventListener('dispose', gone);
    }
    const kept = outlived.get(scene) ?? [];
    outlived.set(scene, kept);
    kept.push(made);
    while (kept.length > KEPT) {
      for (const standIn of kept.shift() ?? []) {
        standIn.removeFromParent();
        for (const copy of [standIn.material].flat()) {
          copy.dispose();
        }
      }
    }
  };
  for (const material of own) {
    material.addEventListener('dispose', gone);
  }
}

export interface KeepLooksParams {
  /** What is drawn later with nothing made: in `scene` or in none (a model its copies are made from). */
  mesh: Drawable;
  /** The scene it, or its copies, are drawn in. */
  scene: THREE.Object3D;
  /**
   * Each way it is drawn that is to be kept: copies of its materials in that state, one for
   * one. They are the stand-ins' own from here on, and disposed of with them.
   */
  looks: readonly THREE.Material[][];
}

/**
 * Give `scene` a stand-in of `mesh` for each of `looks`, kept until whoever asked lets go of them
 * (the function returned): what `holdLooks` cannot hold, the looks of a mesh that is in no scene,
 * kept however many drawn like it come and go.
 */
export function keepLooks({ mesh, scene, looks }: KeepLooksParams): () => void {
  const several = Array.isArray(mesh.material);
  const made = looks.map((copies) =>
    addStandIn({ mesh, scene, materials: several ? copies : copies[0], castShadow: false }),
  );

  return () => {
    for (const standIn of made.splice(0)) {
      standIn.removeFromParent();
      for (const copy of [standIn.material].flat()) {
        copy.dispose();
      }
    }
  };
}
