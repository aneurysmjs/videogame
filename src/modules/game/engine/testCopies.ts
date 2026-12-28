import * as THREE from 'three';
import type { Copies } from '@/modules/game/engine/copies';

/**
 * What tests read of the game's copies (`engine/copies.ts`): each copy as it is drawn, taken
 * back out of the buffers the card is given.
 */

/** One copy as drawn: where it is, how it is turned and sized, its colour and its opacity. */
export interface DrawnCopy {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
  /** Its place whole, as the card is given it. */
  place: THREE.Matrix4;
  /** Its colour as light: past 1 where it is drawn brighter than white. */
  color: THREE.Color;
  /** Its colour as content writes one (`#rrggbb`). */
  hex: string;
  /** 1 where the copies do not fade. */
  opacity: number;
}

/** The copies `copies` draws now, in the order they are drawn. */
export function drawnCopies({ mesh }: Copies): DrawnCopy[] {
  const colors = mesh.geometry.getAttribute('color');

  return Array.from({ length: mesh.count }, (_, n) => {
    const place = new THREE.Matrix4();
    mesh.getMatrixAt(n, place);
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    place.decompose(position, quaternion, scale);
    const color = new THREE.Color().fromBufferAttribute(colors, n);

    return {
      position,
      quaternion,
      scale,
      place,
      color,
      hex: `#${color.getHexString()}`,
      opacity: colors.itemSize === 4 ? colors.getW(n) : 1,
    };
  });
}
