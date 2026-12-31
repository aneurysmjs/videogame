import * as THREE from 'three';
import type { MakeOverlay } from '@/modules/game/engine/frame';
import { asInterface } from '@/modules/game/engine/layers';
import type { PhysicsWorld } from '@/modules/game/engine/physicsWorld';
import type { Touch } from '@/modules/game/lib/bodies';
import { PHYSICS } from '@/modules/game/lib/bodies';
import { plantedBetween } from '@/modules/game/lib/planted';
import { blastOf, tunedWeaponOf } from '@/modules/game/lib/step/tables';
import {
  DEBUG_INKS,
  type DebugInk,
  type DebugSegment,
  debugSegments,
  grenadesAt,
  markContacts,
  NO_PHYSICS_DEBUG,
  type PhysicsDebugState,
  trackPaths,
} from '@/modules/studio/lib/physicsDebug';

/** A colour worked in, not to make one a point. */
const tint = new THREE.Color();

const INK_RGB = Object.fromEntries(
  Object.entries(DEBUG_INKS).map(([ink, hex]) => [ink, new THREE.Color(hex)]),
) as Record<DebugInk, THREE.Color>;

/** Lines whose points and colours change every frame: a buffer that grows, drawn in one call. */
interface Lines {
  object: THREE.LineSegments;
  /** Room for `points` points, written by `fill`: three numbers a point, four a colour. */
  write(points: number, fill: (positions: Float32Array, colors: Float32Array) => void): void;
  dispose(): void;
}

interface LinesParams {
  name: string;
  /** Hidden by what stands in front of it (the colliders), or drawn over everything. */
  depthTest: boolean;
}

function createLines({ name, depthTest }: LinesParams): Lines {
  const material = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthTest,
    depthWrite: false,
    toneMapped: false,
  });
  const object = new THREE.LineSegments(new THREE.BufferGeometry(), material);
  object.name = name;
  object.frustumCulled = false;
  // Over what the game draws: after its own transparent things.
  object.renderOrder = depthTest ? 10 : 20;
  let room = 0;
  let positions = new Float32Array(0);
  let colors = new Float32Array(0);

  /** A geometry with room for `points`: three's buffers are made once a geometry, so a new one. */
  function grow(points: number) {
    room = Math.max(points, room * 2, 256);
    positions = new Float32Array(room * 3);
    colors = new Float32Array(room * 4);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setAttribute(
      'color',
      new THREE.BufferAttribute(colors, 4).setUsage(THREE.DynamicDrawUsage),
    );
    object.geometry.dispose();
    object.geometry = geometry;
  }

  return {
    object,
    write(points, fill) {
      object.visible = points > 0;
      if (points === 0) {
        return;
      }
      if (points > room) {
        grow(points);
      }
      fill(positions, colors);
      const { position, color } = object.geometry.attributes;
      position.needsUpdate = true;
      color.needsUpdate = true;
      object.geometry.setDrawRange(0, points);
    },
    dispose() {
      object.removeFromParent();
      object.geometry.dispose();
      material.dispose();
    },
  };
}

/** Writes `segments` into a buffer of lines. */
function writeSegments(lines: Lines, segments: readonly DebugSegment[]) {
  lines.write(segments.length * 2, (positions, colors) => {
    segments.forEach(({ from, to, ink, strength }, k) => {
      const { r, g, b } = INK_RGB[ink];
      positions.set([from.x, from.y, from.z, to.x, to.y, to.z], k * 6);
      colors.set([r, g, b, strength, r, g, b, strength], k * 8);
    });
  });
}

/**
 * The admin's physics debug view (phase 6 of the grenade launcher's spec), drawn over a game
 * (`Game.setOverlay`): every collider as Rapier holds it (the level, the grenades, her and the
 * enemies as the boxes they are to it), hidden behind what is in front of them; and over
 * everything, each grenade's path flown, its arc ahead and its velocity, where bodies touched
 * and which way, and each blast's centre, reach, falloff and the lines it saw everyone along,
 * and the same rings round each charge planted.
 * Two draw calls. Loaded only once switched on (`usePhysicsDebug`), never in a player's page.
 */
export const createPhysicsDebug: MakeOverlay = ({ scene, setup, physics }) => {
  const colliders = createLines({ name: 'physics debug: colliders', depthTest: true });
  const marks = createLines({ name: 'physics debug: marks', depthTest: false });
  scene.add(colliders.object, marks.object);
  // Interface, not world: on the high tier the lines are drawn after the pipeline's passes, as
  // they are drawn without one (`engine/layers.ts`).
  asInterface(scene, colliders.object, marks.object);

  let debug: PhysicsDebugState = NO_PHYSICS_DEBUG;
  /** The world it hears, and what stops it hearing. */
  let heard: PhysicsWorld | null = null;
  let stopHearing: (() => void) | null = null;
  /** What touched in the steps since the last frame. */
  let touches: Touch[] = [];

  /** Hears the world the game has now: none before Rapier is in. */
  function hear(world: PhysicsWorld | null) {
    if (world === heard) {
      return;
    }
    stopHearing?.();
    heard = world;
    stopHearing = world
      ? world.watch((step) => {
          touches.push(...step.touches);
        })
      : null;
  }

  return {
    sync({ state, alpha, elapsed }) {
      const world = physics();
      hear(world);
      const now = setup();

      const lines = world?.debugLines();
      const points = lines ? lines.vertices.length / 3 : 0;
      colliders.write(points, (positions, colors) => {
        if (!lines) {
          return;
        }
        positions.set(lines.vertices);
        // Rapier's colours are as they should look (the legend's): the lines' are linear.
        const given = lines.colors;
        for (let k = 0; k < given.length; k += 4) {
          tint.setRGB(given[k], given[k + 1], given[k + 2], THREE.SRGBColorSpace);
          colors.set([tint.r, tint.g, tint.b, given[k + 3]], k);
        }
      });

      const grenades = grenadesAt({
        now: state.grenades.flying,
        before: state.before.grenades.flying,
        alpha,
      });
      debug = {
        paths: trackPaths(debug.paths, { grenades, dt: elapsed }),
        contacts: markContacts(debug.contacts, { touches, dt: elapsed }),
      };
      touches = [];

      writeSegments(
        marks,
        debugSegments({
          debug,
          grenades,
          explosions: state.explosions.going,
          planted: plantedBetween({
            now: state.planted.flying,
            before: state.before.planted.flying,
            alpha,
          }),
          blocks: now.level.blocks,
          gravityOf: (weapon) =>
            PHYSICS.gravity * (tunedWeaponOf(now, weapon).grenade?.gravityScale ?? 1),
          blastOf: (weapon) => blastOf(now, weapon),
        }),
      );
    },

    dispose() {
      stopHearing?.();
      stopHearing = null;
      heard = null;
      colliders.dispose();
      marks.dispose();
    },
  };
};
