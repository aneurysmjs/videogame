import * as THREE from 'three';
import { glowOf } from '@/modules/game/engine/glow';

/**
 * A suit's lights: the strips and lenses of a character's model that give off light.
 *
 * A model's file says where they are with a small map of its own, its emissive map (glTF's
 * `emissiveTexture`: white where a light is, black everywhere else; `pnpm asset:add` makes it
 * one of 512 px at most, `LIGHTS` in `infra/assetShrink.ts`). What colour a light is, its
 * colour map says: the lights are painted there too, as they always were.
 *
 * It cannot stay the material's emissive map. three.js multiplies a material's emissive colour
 * by that map, and the emissive colour is the flashes': her body goes red as she is hurt, an
 * enemy's white as it is hit (`setCharacterCondition`, the enemies' view). Under a mask the
 * flash would show on the lights alone. So the map is taken off the material as the file is
 * loaded, and the flashes keep the whole body.
 *
 * - **Where a bloom spreads light** (`Drawer.glows`: the high tier's pipeline), the mask is the
 *   material's light map: light arriving at the surface, so three.js draws it through the paint
 *   under it. The paint gives off `GLOW.lights` times its own colour, past the screen's white,
 *   and the bloom spreads what is past it. One more picture is read a pixel of the body, and it
 *   is drawn with programs of its own (three: solid, and its back and front as it fades), which
 *   no other body keeps for it: whoever draws its copies has them made as the model comes in
 *   and kept to the game's end (`isLit`; `keepFades`, `engine/fade.ts`).
 * - **Everywhere else** (the low and medium tiers, three.js's new renderer, the online view,
 *   the editor's previews) the lights are paint: the mask is on no material, so it never goes
 *   up to the graphics card, and the body is drawn by the program it always was. Brighter than
 *   white with no bloom would only clip (`engine/glow.ts`).
 *
 * A light map is lit through the surface: a paint that is all metal gives none back, so a
 * suit's lights are painted as what is not metal.
 */

/** Light a full light map throws, for a paint to give off its own colour once: `π`, by Lambert. */
const ONCE = Math.PI;

/**
 * Take the lights' mask off every material of `body` (a model as its file was parsed), and
 * where a bloom spreads light (`glows`) have it lit through the paint. A model with no such map
 * is left as it is. Call it once the file's maps are shared (`shareMaps`): a mask taken off
 * before that would never be the file's one picture.
 */
export function lightSuit(body: THREE.Object3D, glows: boolean): void {
  body.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) {
      return;
    }
    for (const material of [object.material].flat()) {
      if (!(material instanceof THREE.MeshStandardMaterial) || material.emissiveMap === null) {
        continue;
      }
      const mask = material.emissiveMap;
      // The emissive colour is the flashes' from here: dark until one, and at their own strength.
      material.emissiveMap = null;
      material.emissive.setScalar(0);
      material.emissiveIntensity = 1;
      if (glows) {
        material.lightMap = mask;
        material.lightMapIntensity = glowOf('lights', glows) * ONCE;
      }
    }
  });
}

/**
 * Whether `body` is lit by its suit's lights (`lightSuit`, where they glow), and so drawn with
 * programs no other body is drawn with.
 */
export function isLit(body: THREE.Object3D): boolean {
  let lit = false;
  body.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      lit ||= [object.material]
        .flat()
        .some(
          (material) =>
            material instanceof THREE.MeshStandardMaterial && material.lightMap !== null,
        );
    }
  });

  return lit;
}

/**
 * `material` with its suit's lights out: what the pieces of a cut are drawn with (the wrecks,
 * `engine/enemies.ts`). A body cut apart is dead, and its pieces keep the programs they had.
 */
export function lightsOut(material: THREE.Material): void {
  if (material instanceof THREE.MeshStandardMaterial) {
    material.lightMap = null;
  }
}
