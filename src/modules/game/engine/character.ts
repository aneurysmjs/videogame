import * as THREE from 'three';
import { PLAYER_SIZE } from '@/modules/game/lib/physics';

/**
 * The player's body, built from primitives (no assets yet). Its origin is at the feet, matching
 * the physics' `position`, and it faces +z so `rotation.y = facing` points it where it walks.
 */
export function createCharacter(): THREE.Group {
  const character = new THREE.Group();
  const radius = PLAYER_SIZE.width / 2;
  const bodyLength = PLAYER_SIZE.height - radius * 2;

  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(radius, bodyLength, 8, 16),
    new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.5, transparent: true }),
  );
  body.position.y = PLAYER_SIZE.height / 2;
  body.castShadow = true;
  character.add(body);

  // A visor on the front, so you can see which way the character is facing.
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(radius * 1.4, 0.22, 0.2),
    new THREE.MeshStandardMaterial({
      color: '#22303c',
      roughness: 0.2,
      metalness: 0.4,
      transparent: true,
    }),
  );
  visor.position.set(0, PLAYER_SIZE.height - radius - 0.05, radius * 0.9);
  visor.castShadow = true;
  character.add(visor);

  return character;
}

/**
 * Fade the character (0 invisible, 1 solid). Used when a wall pushes the camera right up behind
 * it, where a solid body would fill the screen. Materials are created `transparent`, so changing
 * opacity needs no shader recompile.
 */
export function setCharacterOpacity(character: THREE.Object3D, opacity: number) {
  character.visible = opacity > 0.01;

  character.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      for (const material of [object.material].flat()) {
        material.opacity = opacity;
        // A faded body shouldn't hide what is behind it from the depth buffer.
        material.depthWrite = opacity >= 1;
      }
    }
  });
}

/**
 * Show how the player is doing: `hurt` (0 to 1) flashes the body red, `collapse` (0 to 1) squashes
 * it into the floor once down. Fading is separate (`setCharacterOpacity`).
 */
export function setCharacterCondition(character: THREE.Object3D, hurt: number, collapse: number) {
  character.scale.set(1 + collapse * 0.4, Math.max(0.05, 1 - collapse), 1 + collapse * 0.4);

  character.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      for (const material of [object.material].flat()) {
        if (material instanceof THREE.MeshStandardMaterial) {
          material.emissive.setRGB(hurt * 0.9, 0, 0);
        }
      }
    }
  });
}
