import * as THREE from 'three';
import { drawsLight } from '@/modules/game/engine/rendererKind';
import { holdLooks, keepLooks } from '@/modules/game/engine/standIn';

/**
 * Bodies that fade: a character, an enemy, a drone, and the weapon each carries. One is drawn as
 * solid (opaque) for as long as it is all there, and as see-through only while it fades (the
 * camera pushed up against her, a drone flying between the camera and her, an enemy coming in).
 *
 * Solid things are drawn first, nearest first, and hide what is behind them before it is shaded;
 * see-through things are drawn after them, farthest first. A body that was see-through from the
 * start was drawn in that second lot for the whole game: in among the smoke and the glows, in
 * the order of their middles, and never hiding anything from the work of shading it.
 *
 * A fade needs programs of its own: three.js draws a see-through material with another program
 * than a solid one, and one that is double-sided as well twice, its back faces then its front,
 * with a program each. So a body's first frame is drawn see-through (`letFade`), and the programs
 * a fade needs are made while the body comes in, not at its first fade in the middle of a fight.
 *
 * **three.js's new renderer keeps nothing a draw made once nothing is drawn with it**
 * (`engine/standIn.ts`): a body that turns solid lets go of what drew it see-through, and of what
 * drew it solid as it fades. Its first frame see-through would leave nothing behind. There each
 * mesh is given two stand-ins (`holdFades`), one drawn solid and one see-through, once, out of
 * sight: they make what both ways are drawn with, and hold it. And a body is drawn into the
 * shadows as solid however it fades
 * (`shadowAsSolid`), as today's renderer draws it: one pipeline there, not three.
 */

/** The materials whose mesh has been drawn once already, see-through (`letFade`). */
const fadeReady = new WeakSet<THREE.Material>();

/**
 * Whether `material` is see-through as it was made (glass in a model), so never drawn as solid.
 * Kept on the material itself (`userData`), which a copy of it takes along.
 */
function isGlass(material: THREE.Material): boolean {
  return material.userData.glass === true;
}

/** The meshes made to fade whose first frame is still to come, with what ends it. */
const unsettled = new WeakMap<THREE.Object3D, () => void>();

/**
 * Make `mesh` one that fades (`showOpacity`): drawn see-through for its first frame, and as solid
 * from then on, until it fades. For a mesh whose materials are its own or shared with others
 * that fade as it does.
 */
export function letFade(mesh: THREE.Mesh) {
  for (const material of [mesh.material].flat()) {
    // Told once, of the material as it was made: a copy of one already made to fade knows.
    if (material.userData.fades !== true) {
      material.userData.fades = true;
      material.userData.glass = material.transparent;
    }
    if (!fadeReady.has(material)) {
      material.transparent = true;
    }
  }
  /** The hooks that wait for its first draw, taken off: the ones a mesh has unless given any. */
  const heard = () => {
    if (mesh.onBeforeRender === firstDrawn) {
      mesh.onBeforeRender = THREE.Object3D.prototype.onBeforeRender;
    }
    if (mesh.onBeforeShadow === firstShadow) {
      mesh.onBeforeShadow = THREE.Object3D.prototype.onBeforeShadow;
    }
  };
  /** Its first frame is over, or was never needed: as solid as it is from here on. */
  const settle = () => {
    unsettled.delete(mesh);
    for (const material of [mesh.material].flat()) {
      fadeReady.add(material);
      showOpacity(material, material.opacity);
    }
    heard();
    mesh.onAfterRender = THREE.Object3D.prototype.onAfterRender;
  };
  // Asked as it is first drawn, into the frame or into the shadows, by what draws it: three.js's
  // new renderer keeps nothing of a first frame see-through, so there it is drawn as it is at
  // once, and stand-ins hold both ways (`holdFades`). Today's renderer is only heard.
  const firstDrawn: THREE.Mesh['onBeforeRender'] = (renderer) => {
    if (drawsLight(renderer)) {
      holdFades(mesh);
    }
    heard();
  };
  const firstShadow: THREE.Mesh['onBeforeShadow'] = (renderer, ...rest) => {
    const light = drawsLight(renderer);
    if (light) {
      holdFades(mesh);
    }
    heard();
    if (light) {
      // This shadow too is drawn as solid: by the hook `holdFades` has just put here.
      mesh.onBeforeShadow(renderer, ...rest);
    }
  };
  unsettled.set(mesh, settle);
  mesh.onBeforeRender = firstDrawn;
  mesh.onBeforeShadow = firstShadow;
  mesh.onAfterRender = settle;
}

/** The meshes whose stand-ins are made, with the materials they hold both ways. */
const held = new WeakMap<THREE.Object3D, Set<THREE.Material>>();

/** `material`, copied, as a body is drawn solid (`solid`) or as it fades. */
function standInFor(material: THREE.Material, solid: boolean): THREE.Material {
  const copy = material.clone();
  // One not made to fade yet (a model's own, its copies are) is glass if it came see-through.
  const glass = material.userData.fades === true ? isGlass(material) : material.transparent;
  // As `showOpacity` leaves one: glass is see-through even when it is all there.
  copy.transparent = !solid || glass;
  copy.depthWrite = solid;
  copy.opacity = solid ? 1 : 0;

  return copy;
}

/**
 * A fading body drawn into the shadows as solid, on three.js's new renderer: it draws a
 * see-through material's shadow with a pipeline of its own, and a double-sided one's twice, so a
 * body that began to fade had its shadow's pipelines made then, and let go of as it turned solid
 * again. Its shadow is the same either way (it shows no less of it for being faded), so the
 * material says it is solid for as long as the shadow is drawn.
 */
function shadowAsSolid(mesh: THREE.Mesh) {
  let seeThrough: THREE.Material[] = [];
  mesh.onBeforeShadow = () => {
    seeThrough = [mesh.material].flat().filter((material) => material.transparent);
    for (const material of seeThrough) {
      material.transparent = false;
    }
  };
  mesh.onAfterShadow = () => {
    for (const material of seeThrough) {
      material.transparent = true;
    }
    seeThrough = [];
  };
}

/**
 * Have what `mesh` fades with made and held, for three.js's new renderer: `false`, and nothing
 * done, for a mesh that was not made to fade (`letFade`). The mesh is as solid as it is at once
 * (it has no first frame see-through), its shadow is drawn as solid, and it is given two
 * stand-ins (`engine/standIn.ts`): a copy of it drawn as solid and one as it fades, each with
 * copies of its materials. three.js keeps what it made for them while they last, so the body
 * goes from solid to see-through and back with nothing made.
 *
 * Called as the mesh is first drawn, or before, for one that comes into the scene hidden (the
 * drawer's `ahead`).
 */
export function holdFades(mesh: THREE.Object3D): boolean {
  if (!(mesh instanceof THREE.Mesh)) {
    return false;
  }
  const materials: THREE.Material[] = [mesh.material].flat();
  if (!materials.some((material) => material.userData.fades === true)) {
    return false;
  }
  unsettled.get(mesh)?.();
  shadowAsSolid(mesh);

  const known = held.get(mesh) ?? new Set<THREE.Material>();
  if (materials.every((material) => known.has(material))) {
    return true;
  }
  for (const material of materials) {
    known.add(material);
  }
  held.set(mesh, known);

  holdLooks({
    mesh,
    looks: [true, false].map((solid) => materials.map((material) => standInFor(material, solid))),
  });

  return true;
}

export interface KeepFadesParams {
  /** A model's body, as its copies are made from it (`cloneBody`): in no scene itself. */
  body: THREE.Object3D;
  /** The scene its copies are drawn in. */
  scene: THREE.Object3D;
}

/**
 * Have what the copies of `body` are drawn with made as the model comes in, solid and fading, and
 * kept until told (the function returned), on today's renderer.
 *
 * three.js lets go of a program with the last material drawn with it. Nearly every body is drawn
 * with the same few, so there is always one to keep them. A model whose material is like no
 * other's (a suit with lights, where they glow: `engine/suitLights.ts`) is drawn with three of
 * its own, which went with the last enemy of its type and were made again in the middle of the
 * fight, as the next came in. So each of its meshes is given two stand-ins (`engine/standIn.ts`),
 * one drawn solid and one see-through, once, out of sight: they are there from the level's first
 * frame, whenever its first enemy comes in, to the game's end.
 */
export function keepFades({ body, scene }: KeepFadesParams): () => void {
  const kept: (() => void)[] = [];
  body.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      const materials: THREE.Material[] = [object.material].flat();
      kept.push(
        keepLooks({
          mesh: object,
          scene,
          looks: [true, false].map((solid) =>
            materials.map((material) => standInFor(material, solid)),
          ),
        }),
      );
    }
  });

  return () => {
    for (const letGo of kept.splice(0)) {
      letGo();
    }
  };
}

/**
 * Draw `material` as solid as `opacity` says (0 invisible, 1 solid): of a body made to fade
 * (`letFade`). All there, it is drawn as opaque, once its mesh has been drawn see-through; faded,
 * as see-through, with the programs that first frame made.
 */
export function showOpacity(material: THREE.Material, opacity: number) {
  material.opacity = opacity;
  // A faded body shouldn't hide what is behind it from the depth buffer.
  material.depthWrite = opacity >= 1;
  const solid = opacity >= 1 && fadeReady.has(material) && !isGlass(material);
  if (material.transparent === solid) {
    material.transparent = !solid;
    // Solid and see-through are two programs, and three.js looks for the right one only when
    // told the material changed. It also never checks a material's side: a body last drawn
    // see-through was drawn with its front faces' program alone, and left with that one, the
    // back faces of a solid body were lit as if seen from the other side.
    material.needsUpdate = true;
  }
}
