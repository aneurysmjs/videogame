import * as THREE from 'three';
import type { Crowd } from '@/modules/game/engine/crowd';
import { barsOf } from '@/modules/game/engine/shots';
import type { ShotStyle, Tracer } from '@/modules/game/lib/shooting';
import { tracerStreak } from '@/modules/game/lib/tracerLook';

export interface TracerView {
  /**
   * Draw her hitscan shots' tracers (or a burst's shrapnel, `shrapnelTracers`) as the step keeps them. `ahead` is the time since the last
   * physics step: each is drawn that much older, so it runs smoothly between steps.
   */
  sync(tracers: readonly Tracer[], ahead: number): void;
  dispose(): void;
}

/**
 * Draws a hitscan gun's tracers: each a bright streak in its weapon's `shot` look, running from the
 * muzzle to what the shot hit (`tracerStreak`, `lib/tracerLook.ts`). Its impact is drawn with the
 * other impacts (`createShotView`). Looks only: the shot hit in the step it was fired, and the
 * state (`Shots.tracers`) is the only truth. Each streak is a copy of the bar the game's shots in
 * flight are drawn with (`barsOf`, `engine/shots.ts`): one draw call for them all.
 */
export function createTracerView(crowd: Crowd, style: ShotStyle): TracerView {
  const bars = barsOf(crowd);
  // Unlit, so it reads as glowing whatever the lighting, as her flying shots do.
  const color = new THREE.Color(style.color);
  /** A streak as a mesh of its own was placed: stretched to it and pointed along its line. */
  const bar = new THREE.Object3D();
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const along = new THREE.Vector3();

  return {
    sync(tracers, ahead) {
      for (const tracer of tracers) {
        from.set(tracer.from.x, tracer.from.y, tracer.from.z);
        to.set(tracer.to.x, tracer.to.y, tracer.to.z);
        const length = from.distanceTo(to);
        const streak = tracerStreak({ length, age: tracer.age + ahead, least: style.length });

        if (!streak) {
          continue;
        }

        along.subVectors(to, from).divideScalar(length);
        bar.position.copy(from).addScaledVector(along, (streak.tail + streak.head) / 2);
        bar.scale.set(style.width, style.width, streak.head - streak.tail);
        bar.lookAt(to);
        bar.updateMatrix();
        bars.add({ place: bar.matrix, color });
      }
    },

    // Nothing of its own: the bar is the game's.
    dispose: () => undefined,
  };
}
