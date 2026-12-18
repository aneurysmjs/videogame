import * as THREE from 'three';
import type { ShotStyle, Tracer } from '@/modules/game/lib/shooting';
import { tracerStreak } from '@/modules/game/lib/tracerLook';

export interface TracerView {
  /**
   * Draw her hitscan shots' tracers as the step keeps them. `ahead` is the time since the last
   * physics step: each is drawn that much older, so it runs smoothly between steps.
   */
  sync(tracers: readonly Tracer[], ahead: number): void;
  dispose(): void;
}

/**
 * Draws a hitscan gun's tracers: each a bright streak in its weapon's `shot` look, running from the
 * muzzle to what the shot hit (`tracerStreak`, `lib/tracerLook.ts`). Its impact is drawn with the
 * other impacts (`createShotView`). Looks only: the shot hit in the step it was fired, and the
 * state (`Shots.tracers`) is the only truth. One mesh per tracer drawn, keyed by id.
 */
export function createTracerView(scene: THREE.Scene, style: ShotStyle): TracerView {
  // A bar along +z, one metre long: stretched to the streak and pointed along its line.
  const geometry = new THREE.BoxGeometry(style.width, style.width, 1);
  // Unlit, so it reads as glowing whatever the lighting, as her flying shots do.
  const material = new THREE.MeshBasicMaterial({ color: style.color });
  const meshes = new Map<number, THREE.Mesh>();
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const along = new THREE.Vector3();

  function remove(id: number) {
    const mesh = meshes.get(id);

    if (mesh) {
      scene.remove(mesh);
      meshes.delete(id);
    }
  }

  return {
    sync(tracers, ahead) {
      const drawn = new Set<number>();

      for (const tracer of tracers) {
        from.set(tracer.from.x, tracer.from.y, tracer.from.z);
        to.set(tracer.to.x, tracer.to.y, tracer.to.z);
        const length = from.distanceTo(to);
        const streak = tracerStreak({ length, age: tracer.age + ahead, least: style.length });

        if (!streak) {
          continue;
        }

        drawn.add(tracer.id);
        let mesh = meshes.get(tracer.id);

        if (!mesh) {
          mesh = new THREE.Mesh(geometry, material);
          meshes.set(tracer.id, mesh);
          scene.add(mesh);
        }

        along.subVectors(to, from).divideScalar(length);
        mesh.position.copy(from).addScaledVector(along, (streak.tail + streak.head) / 2);
        mesh.scale.set(1, 1, streak.head - streak.tail);
        mesh.lookAt(to);
      }

      for (const id of meshes.keys()) {
        if (!drawn.has(id)) {
          remove(id);
        }
      }
    },

    dispose() {
      for (const id of meshes.keys()) {
        remove(id);
      }
      geometry.dispose();
      material.dispose();
    },
  };
}
