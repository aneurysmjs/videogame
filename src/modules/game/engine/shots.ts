import * as THREE from 'three';
import { type Flight, SHOOTING } from '@/modules/game/lib/shooting';

export interface ShotView {
  /**
   * Draw the current shooting state. `ahead` is the time since the last physics step: projectiles
   * are drawn that far along their path, so they move smoothly between steps.
   */
  sync(state: Flight, ahead: number): void;
  dispose(): void;
}

/** How a kind of projectile looks: the player's thin yellow tracers, the enemies' fat red bolts. */
export interface ShotStyle {
  color: string;
  impactColor: string;
  /** Thickness and length of the projectile. */
  width: number;
  length: number;
  impactSize: number;
}

export const TRACER: ShotStyle = {
  color: '#ffe066',
  impactColor: '#fff2b0',
  width: 0.07,
  length: 0.9,
  impactSize: 0.25,
};

/**
 * Draws projectiles as bright bars along their flight and impacts as a quick expanding flash.
 * Holds one mesh per live projectile or impact, keyed by id, adding and removing meshes as the
 * state changes; the state itself (`lib/shooting.ts`) is the only truth.
 */
export function createShotView(scene: THREE.Scene, style: ShotStyle = TRACER): ShotView {
  // A bar along +z: `lookAt` points +z along the flight path.
  const tracerGeometry = new THREE.BoxGeometry(style.width, style.width, style.length);
  // Unlit, so they read as glowing whatever the lighting.
  const tracerMaterial = new THREE.MeshBasicMaterial({ color: style.color });
  const impactGeometry = new THREE.SphereGeometry(style.impactSize, 12, 8);

  const tracers = new Map<number, THREE.Mesh>();
  // Each impact fades on its own, so each has its own material.
  const impacts = new Map<number, THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>>();
  const lookTarget = new THREE.Vector3();

  function removeTracer(id: number) {
    const mesh = tracers.get(id);

    if (mesh) {
      scene.remove(mesh);
      tracers.delete(id);
    }
  }

  function removeImpact(id: number) {
    const mesh = impacts.get(id);

    if (mesh) {
      scene.remove(mesh);
      mesh.material.dispose();
      impacts.delete(id);
    }
  }

  return {
    sync(state, ahead) {
      const liveTracers = new Set<number>();

      for (const projectile of state.projectiles) {
        liveTracers.add(projectile.id);
        let mesh = tracers.get(projectile.id);

        if (!mesh) {
          mesh = new THREE.Mesh(tracerGeometry, tracerMaterial);
          tracers.set(projectile.id, mesh);
          scene.add(mesh);
        }

        const { position: p, velocity: v } = projectile;
        mesh.position.set(p.x + v.x * ahead, p.y + v.y * ahead, p.z + v.z * ahead);
        mesh.lookAt(lookTarget.copy(mesh.position).add(v));
      }

      for (const id of tracers.keys()) {
        if (!liveTracers.has(id)) {
          removeTracer(id);
        }
      }

      const liveImpacts = new Set<number>();

      for (const impact of state.impacts) {
        liveImpacts.add(impact.id);
        let mesh = impacts.get(impact.id);

        if (!mesh) {
          mesh = new THREE.Mesh(
            impactGeometry,
            new THREE.MeshBasicMaterial({
              color: style.impactColor,
              transparent: true,
              depthWrite: false,
            }),
          );
          mesh.position.set(impact.position.x, impact.position.y, impact.position.z);
          impacts.set(impact.id, mesh);
          scene.add(mesh);
        }

        // Grow and fade over the impact's short life.
        const life = Math.min(1, (impact.age + ahead) / SHOOTING.impactLifetime);
        mesh.scale.setScalar(0.4 + life * 1.2);
        mesh.material.opacity = 1 - life;
      }

      for (const id of impacts.keys()) {
        if (!liveImpacts.has(id)) {
          removeImpact(id);
        }
      }
    },

    dispose() {
      for (const id of tracers.keys()) {
        removeTracer(id);
      }
      for (const id of impacts.keys()) {
        removeImpact(id);
      }
      tracerGeometry.dispose();
      tracerMaterial.dispose();
      impactGeometry.dispose();
    },
  };
}
