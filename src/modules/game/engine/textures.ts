import * as THREE from 'three';

/**
 * How many times a texture is read along a surface seen at a slant (anisotropic filtering): a
 * wall running away from the camera, a floor. With one read it blurs there, long before it is
 * small. A graphics card that reads fewer at most is asked for its most (three.js sees to it).
 */
export const ANISOTROPY = 8;

/**
 * Keep every texture of the model under `root` sharp at a slant (`ANISOTROPY`): its colours, its
 * bumps, its roughness, whatever its materials hold. For a model as it comes from its file,
 * before copies of its materials are made (they share its textures).
 */
export function sharpenTextures(root: THREE.Object3D) {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) {
      return;
    }
    for (const material of [object.material].flat()) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) {
          value.anisotropy = ANISOTROPY;
        }
      }
    }
  });
}
