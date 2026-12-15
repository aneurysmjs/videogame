import * as THREE from 'three';
import type { WeaponDefinition } from '@/modules/game/lib/content';
import { EXPLOSION, type Explosions } from '@/modules/game/lib/explosions';

/** How an explosion is drawn: it swells to its radius quickly, then fades as it lasts. */
const FIREBALL = {
  /** Its size as it starts, of the radius, and the share of its life it takes to swell. */
  start: 0.3,
  swell: 0.2,
  /** Its core, brighter and smaller, and gone sooner. */
  core: 0.55,
} as const;

export interface ExplosionSyncParams {
  explosions: Explosions;
  /** Seconds since the last step: each is drawn that much older. */
  ahead: number;
}

export interface ExplosionView {
  /** Draw the explosions going off. */
  sync(params: ExplosionSyncParams): void;
  dispose(): void;
}

export interface ExplosionViewParams {
  /** The weapons there are: an explosion is drawn in the colours of the weapon whose it is. */
  weapons: readonly WeaponDefinition[];
}

interface Drawn {
  fireball: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  core: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
}

/** A glow: its own material, since each explosion fades on its own. */
function glow(color: string): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Draws the explosions going off (`lib/explosions.ts`), whatever set them off: a fireball in its
 * weapon's `impactColor` swelling to the blast's radius and fading, a core in its `shot` colour
 * inside it, gone sooner. Unlit and added to what is behind them: no light is added (a light
 * would recompile every material). Holds one pair of meshes per explosion, by id, all on one
 * sphere; the state is the only truth.
 */
export function createExplosionView(
  scene: THREE.Scene,
  { weapons }: ExplosionViewParams,
): ExplosionView {
  const drawn = new Map<number, Drawn>();
  const sphere = new THREE.SphereGeometry(1, 20, 12);

  function remove(id: number) {
    const going = drawn.get(id);

    if (going) {
      scene.remove(going.fireball, going.core);
      going.fireball.material.dispose();
      going.core.material.dispose();
      drawn.delete(id);
    }
  }

  return {
    sync({ explosions, ahead }) {
      const live = new Set<number>();

      for (const explosion of explosions.going) {
        const weapon = weapons.find(({ id }) => id === explosion.weapon);
        if (!weapon) {
          continue;
        }

        live.add(explosion.id);
        let own = drawn.get(explosion.id);

        if (!own) {
          own = {
            fireball: new THREE.Mesh(sphere, glow(weapon.shot.impactColor)),
            core: new THREE.Mesh(sphere, glow(weapon.shot.color)),
          };
          for (const mesh of [own.fireball, own.core]) {
            mesh.position.set(explosion.at.x, explosion.at.y, explosion.at.z);
            scene.add(mesh);
          }
          drawn.set(explosion.id, own);
        }

        const life = Math.min(1, (explosion.age + ahead) / EXPLOSION.shown);
        const swollen = Math.min(1, life / FIREBALL.swell);
        const size = explosion.radius * (FIREBALL.start + (1 - FIREBALL.start) * swollen);
        own.fireball.scale.setScalar(size);
        own.fireball.material.opacity = 0.75 * (1 - life) ** 2;
        own.core.scale.setScalar(size * FIREBALL.core);
        own.core.material.opacity = Math.max(0, 1 - life * 2);
      }

      for (const id of drawn.keys()) {
        if (!live.has(id)) {
          remove(id);
        }
      }
    },

    dispose() {
      for (const id of drawn.keys()) {
        remove(id);
      }
      sphere.dispose();
    },
  };
}
