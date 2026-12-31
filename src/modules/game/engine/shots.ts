import * as THREE from 'three';
import type { Copies, CopiesParams } from '@/modules/game/engine/copies';
import type { Crowd } from '@/modules/game/engine/crowd';
import { type Flight, SHOOTING, type ShotStyle } from '@/modules/game/lib/shooting';

export interface ShotView {
  /**
   * Draw the current shooting state. `ahead` is the time since the last physics step: projectiles
   * are drawn that far along their path, so they move smoothly between steps.
   */
  sync(state: Flight, ahead: number): void;
  dispose(): void;
}

/**
 * The most bars drawn at once, by every view of a game together: the shots in flight, the tracers'
 * streaks and a burst's shrapnel. The benchmark's eight players have 8 at their most (seed 7), and
 * a fragmentation grenade's burst 48 for three frames: room for two at once beside 64 others. A bar
 * past it is not drawn.
 */
export const BAR_COPIES = 160;

/** The most flashes of an impact drawn at once: eight players have 19 at their most. */
export const IMPACT_COPIES = 64;

/**
 * Where the flashes come among a frame's see-through things: before all the others (a muzzle's
 * flash, a beam, a flame, a drone fading out, every layer of particles). Each flash was a mesh
 * of its own, which three.js placed among them by how far it was; all of them are now one, and
 * one mesh has one place. First, a flash is under whatever else is see-through, which is where
 * it was whenever it was the farther of two: on what a shot hit, behind the flash of the muzzle
 * that fired and the smoke in between.
 */
const IMPACTS_FIRST = -1;

/**
 * A bar along +z, one metre each way: each copy sized to its weapon's shot and pointed along its
 * flight. Unlit, so they read as glowing whatever the lighting.
 */
function bars(): CopiesParams {
  return {
    geometry: new THREE.BoxGeometry(1, 1, 1),
    material: new THREE.MeshBasicMaterial(),
    capacity: BAR_COPIES,
  };
}

/** A ball one metre in radius: each copy sized to its weapon's impact, and fading on its own. */
function flashes(): CopiesParams {
  return {
    geometry: new THREE.SphereGeometry(1, 12, 8),
    material: new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    capacity: IMPACT_COPIES,
    fades: true,
    order: IMPACTS_FIRST,
  };
}

/**
 * The game's bars, every look of every weapon in one draw: a shot in flight, and a tracer's
 * streak (`engine/tracers.ts`).
 */
export function barsOf(crowd: Crowd): Copies {
  return crowd.copies('bars', bars);
}

/** The game's flashes where shots land, every look in one draw. */
export function flashesOf(crowd: Crowd): Copies {
  return crowd.copies('impacts', flashes);
}

/**
 * Draws projectiles as bright bars along their flight and impacts as a quick expanding flash: the
 * enemies' bolts, the drones' shots, and her gun's (a hitscan gun's impacts too; its tracers are
 * `engine/tracers.ts`'s).
 *
 * Each is a copy of a shape the whole game shares (`crowd`, `engine/crowd.ts`), in this
 * weapon's colours and sizes: every shot in flight is drawn in one draw call, whichever weapon
 * fired it and whoever fired, and every impact in another. Nothing is kept from frame to frame:
 * the state (`lib/shooting.ts`) is the only truth, and what it no longer holds is not drawn.
 */
export function createShotView(crowd: Crowd, style: ShotStyle): ShotView {
  const shots = barsOf(crowd);
  const impacts = flashesOf(crowd);
  const color = new THREE.Color(style.color);
  const impactColor = new THREE.Color(style.impactColor);
  /** A shot as a mesh of its own was placed: where it is, pointed (`lookAt`) along its flight. */
  const bar = new THREE.Object3D();
  bar.scale.set(style.width, style.width, style.length);
  const lookTarget = new THREE.Vector3();
  const flash = new THREE.Matrix4();

  return {
    sync(state, ahead) {
      for (const { position: p, velocity: v } of state.projectiles) {
        bar.position.set(p.x + v.x * ahead, p.y + v.y * ahead, p.z + v.z * ahead);
        bar.lookAt(lookTarget.copy(bar.position).add(v));
        bar.updateMatrix();
        shots.add({ place: bar.matrix, color });
      }

      for (const impact of state.impacts) {
        // Grow and fade over the impact's short life.
        const life = Math.min(1, (impact.age + ahead) / SHOOTING.impactLifetime);
        const radius = style.impactSize * (0.4 + life * 1.2);
        const { x, y, z } = impact.position;
        // At the end of its life it has faded to nothing: nothing of it to draw.
        if (life < 1) {
          flash.makeScale(radius, radius, radius).setPosition(x, y, z);
          impacts.add({ place: flash, color: impactColor, opacity: 1 - life });
        }
      }
    },

    // Nothing of its own: the shapes are the game's.
    dispose: () => undefined,
  };
}
