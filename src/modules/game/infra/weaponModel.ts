import { Logger } from '@gltf-transform/core';
import { clearNodeTransform, flatten, transformMesh } from '@gltf-transform/functions';
import { GLB } from '@/modules/game/infra/assetFacts';
import { weaponFrame } from '@/modules/game/lib/weaponModel';

/**
 * A weapon's model laid in a weapon's own frame as it is brought in (`pnpm asset:add --kind
 * weapon`), so the file is the weapon as the game holds it: its butt at the origin, its barrel
 * along +z, its muzzle on the axis (`weaponFrame`, `lib/weaponModel.ts`). Node only.
 */

/** A model laid: its file, and how long it is, butt to muzzle, in its own units. */
export interface LaidWeapon {
  bytes: Uint8Array;
  length: number;
}

/**
 * The model in `input` (a .glb) laid in a weapon's frame: every node's place, turn and scale
 * baked into its mesh (Meshy's FBX root and its scale of a hundred cancel out), then the whole
 * turned and moved as `weaponFrame` says. Its look is unchanged.
 */
export async function layWeapon(input: Uint8Array): Promise<LaidWeapon> {
  const document = await GLB.readBinary(input);
  // Quiet, as shrinking is: flattening prunes, and says so.
  document.setLogger(new Logger(Logger.Verbosity.WARN));
  await document.transform(flatten());
  const root = document.getRoot();
  for (const node of root.listNodes()) {
    if (node.getMesh()) {
      clearNodeTransform(node);
    }
  }

  const positions: number[] = [];
  for (const mesh of root.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute('POSITION');
      for (let index = 0; index < (position?.getCount() ?? 0); index += 1) {
        positions.push(...(position?.getElement(index, [0, 0, 0]) ?? []));
      }
    }
  }
  const { matrix, length } = weaponFrame(positions);
  for (const mesh of root.listMeshes()) {
    transformMesh(mesh, matrix as Parameters<typeof transformMesh>[1]);
  }

  return { bytes: await GLB.writeBinary(document), length };
}
