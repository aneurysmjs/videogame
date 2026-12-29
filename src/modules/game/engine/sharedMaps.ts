import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

/**
 * A file's maps, on the graphics card once however many parse the file.
 *
 * Each view that draws with a model parses its own copy of the file (`loadModel`,
 * `loadPropShape`): the game changes its copy, and two views never share a mesh. Its maps are
 * never changed, yet each copy came with its own pictures, and each went up to the card: two
 * types of enemy drawn with one model held its three maps twice (67 MB at 2,048 px), and every
 * player of a match held hers again.
 *
 * three.js keeps one texture on the card for every picture (a `Source`) and way of sampling it,
 * however many textures show it, and lets go of it with the last of them. So the first copy's
 * pictures are remembered for the file, and every later copy's textures are pointed at them:
 * the copy keeps its own textures (each view still lets go of its own), and the picture it came
 * with, never uploaded, is closed at once.
 *
 * The file is known by its bytes: the store hands every holder the same ones
 * (`AssetStore.hold`), and drops them with its last holder. The pictures are remembered by them
 * and no longer than them (a `WeakMap`), so the store itself knows nothing of this: it is on
 * every player's first page, and this is not.
 *
 * That is today's renderer. three.js's new one uploads a texture for each, whatever they show:
 * there every copy's maps are on the card as before, drawn from the one picture.
 */

/** A picture as a texture holds it, whatever it is a picture of. */
type Picture = THREE.Texture['source'];

/** Each file's pictures, by its bytes: by the number its file gives each texture. */
const pictures = new WeakMap<ArrayBuffer, Map<number, Picture>>();

interface Closable {
  close?(): void;
}

/**
 * Point every map of `gltf` at the picture kept for `file`, the bytes it was parsed from: the
 * first copy's are kept, a later copy's are closed. Call it once the copy's textures are set up
 * (`sharpenTextures`), and before anything is drawn with them.
 */
export function shareMaps(gltf: GLTF, file: ArrayBuffer): void {
  const seen = new Set<THREE.Texture>();
  const kept = pictures.get(file) ?? new Map<number, Picture>();
  pictures.set(file, kept);

  gltf.scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) {
      return;
    }
    for (const material of [object.material].flat()) {
      for (const value of Object.values(material)) {
        if (!(value instanceof THREE.Texture) || seen.has(value)) {
          continue;
        }
        seen.add(value);
        // Which of the file's textures it is: the same number in every copy.
        const index = gltf.parser.associations.get(value)?.textures;
        if (index === undefined) {
          continue;
        }
        const own = value.source;
        const shared = kept.get(index) ?? own;
        kept.set(index, shared);
        if (shared !== own) {
          value.source = shared;
          (own.data as Closable | null)?.close?.();
        }
      }
    }
  });
}
