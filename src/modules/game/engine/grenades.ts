import * as THREE from 'three';
import { createParticles } from '@/modules/game/engine/particles';
import { shadowDepthFor } from '@/modules/game/engine/shadowDepth';
import type { WeaponDefinition } from '@/modules/game/lib/content';
import type { Pose } from '@/modules/game/lib/cuttables';
import type { Grenade, Grenades } from '@/modules/game/lib/grenades';
import type { Vec3 } from '@/modules/game/lib/level';
import type { BySeat } from '@/modules/game/lib/step/matchState';
import { dropsAlong, trailPuff, trails } from '@/modules/game/lib/trail';
import { length, lerp, sub } from '@/modules/game/lib/vec3';
import { findWeapon } from '@/modules/game/lib/weaponRegistry';

/** How a grenade is drawn, of its radius: a shell, a band round it, and a light that blinks. */
const SHELL = {
  sides: 16,
  rings: 10,
  /** The band round its middle: a little wider than the shell, and this tall. */
  band: { radius: 1.04, height: 0.45 },
  /** The light on top, and how much smaller it is between blinks. */
  light: { radius: 0.32, dim: 0.35 },
  /** Blinks a second as it leaves, and as its fuse runs out. */
  blink: { from: 2, to: 9 },
  /**
   * How many of a launcher's grenades its meshes have room for at first: past it, they are made
   * again with twice the room.
   */
  room: 8,
} as const;

/** Its smoke trail (`lib/trail.ts`): how many puffs there are at most, and their colour. */
const TRAIL_LOOK = {
  /** Some 25 a grenade at its speed: past it, the oldest puff is taken for the next. */
  puffs: 96,
  color: '#cfcac2',
} as const;

export interface GrenadeSyncParams {
  /**
   * Each seat's grenades as the last step left them, by seat: an id is one of a seat's, so two
   * seats may each have a 1.
   */
  grenades: BySeat<Grenades>;
  /** As that step began: a grenade is drawn between the two. */
  before: BySeat<Grenades>;
  /** How far the frame is from `before` (0) to `grenades` (1). */
  alpha: number;
  /** Game time since the last frame: the blinking and the trail go by it, still while paused. */
  elapsed: number;
  /** The camera it is seen from: the trail's puffs are drawn back to front. */
  camera: THREE.Camera;
}

export interface GrenadeView {
  /** Draw the grenades where the physics engine's world has them, between its last two steps. */
  sync(params: GrenadeSyncParams): void;
  /** How many grenades are drawn. */
  drawn(): number;
  /**
   * Where grenade `id` of `seat` (0 unless given) is drawn this frame, and how it is turned; `null`
   * if it is not drawn.
   */
  at(id: number, seat?: number): Pose | null;
  /** How many puffs of their trails are drawn. */
  puffs(): number;
  dispose(): void;
}

export interface GrenadeViewParams {
  /** The weapons there are: a grenade is drawn as the launcher that fired it says. */
  weapons: readonly WeaponDefinition[];
}

/** What every grenade of one launcher is drawn with: made once, shared by its grenades. */
interface Kit {
  shell: THREE.BufferGeometry;
  band: THREE.BufferGeometry;
  light: THREE.BufferGeometry;
  body: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  glow: THREE.MeshBasicMaterial;
  /** Seconds on its fuse as it leaves: how far through it a grenade is, for the blinking. */
  fuse: number;
}

/**
 * A launcher's grenades as they are drawn: one mesh a part (shell, band, light), each a copy a
 * grenade (instanced), so any number of them is three draw calls and the shell's shadow.
 */
interface Batch {
  shell: THREE.InstancedMesh;
  band: THREE.InstancedMesh;
  light: THREE.InstancedMesh;
  /** How many copies each has room for. */
  room: number;
  /** How many are drawn this frame. */
  count: number;
}

/** A grenade drawn: where, and how it is turned, this frame; what its trail has to go on. */
interface Drawn {
  pose: Pose;
  /** Where it was drawn last frame, and metres since it last left a puff. */
  last: Vec3;
  carry: number;
}

/** A seat's grenade in a frame, and as the step began, if it was there then. */
interface Flying {
  seat: number;
  grenade: Grenade;
  was: Grenade | undefined;
}

/** A grenade drawn this frame where it is drawn, `elapsed` since the last: what it leaves. */
interface SmokeParams {
  grenade: Grenade;
  drawn: Drawn;
  here: Vec3;
  elapsed: number;
}

/** A puff of smoke a grenade left. */
interface LeftPuff {
  at: Vec3;
  /** The game's time it was left at. */
  born: number;
  seed: number;
  /** The grenade that left it, and the game's time it went at (`null`: it is still there). */
  by: Drawn;
  gone: number | null;
}

/** A launcher's grenades: a ball in its body's colour, a band in its accent, its shot's light. */
function kitOf({ look, shot, grenade }: WeaponDefinition): Kit | null {
  if (!grenade) {
    return null;
  }

  const { radius } = grenade;
  const { band, light } = SHELL;

  return {
    shell: new THREE.SphereGeometry(radius, SHELL.sides, SHELL.rings),
    band: new THREE.CylinderGeometry(
      radius * band.radius,
      radius * band.radius,
      radius * band.height,
      SHELL.sides,
    ),
    // On top of the shell, half sunk into it.
    light: new THREE.SphereGeometry(radius * light.radius, 8, 6).translate(0, radius * 0.9, 0),
    body: new THREE.MeshStandardMaterial({ color: look.body, roughness: 0.55, metalness: 0.35 }),
    accent: new THREE.MeshStandardMaterial({ color: look.accent, roughness: 0.4, metalness: 0.5 }),
    // Unlit and added to what is behind it: it glows, and no light is added (a light would
    // recompile every material).
    glow: new THREE.MeshBasicMaterial({
      color: shot.color,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    fuse: grenade.fuse,
  };
}

/** How fast a grenade blinks, `left` seconds of its `fuse` to go: quicker as it runs out. */
function blinkRate(left: number, fuse: number): number {
  const through = fuse > 0 ? Math.min(1, Math.max(0, 1 - left / fuse)) : 1;

  return SHELL.blink.from + (SHELL.blink.to - SHELL.blink.from) * through;
}

const from = new THREE.Vector3();
const to = new THREE.Vector3();
const turnFrom = new THREE.Quaternion();
const turnTo = new THREE.Quaternion();
const spot = new THREE.Vector3();
const facing = new THREE.Quaternion();
const whole = new THREE.Vector3(1, 1, 1);
const shrunk = new THREE.Vector3();
const matrix = new THREE.Matrix4();

interface PlaceParams {
  grenade: Grenade;
  /** It as the step began, if it was there then. */
  was: Grenade | undefined;
  alpha: number;
}

/**
 * Where `grenade` is drawn, into `spot` and `facing`: between where it was and where it is, by
 * `alpha`.
 */
function place({ grenade, was, alpha }: PlaceParams) {
  const { position: p, orientation: q } = grenade;
  to.set(p.x, p.y, p.z);
  turnTo.set(q.x, q.y, q.z, q.w);

  if (was) {
    from.set(was.position.x, was.position.y, was.position.z);
    turnFrom.set(was.orientation.x, was.orientation.y, was.orientation.z, was.orientation.w);
    spot.lerpVectors(from, to, alpha);
    facing.slerpQuaternions(turnFrom, turnTo, alpha);
  } else {
    spot.copy(to);
    facing.copy(turnTo);
  }
}

/** One part of a launcher's grenades, `room` copies of it: none drawn yet. */
function partOf(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  room: number,
): THREE.InstancedMesh {
  const part = new THREE.InstancedMesh(geometry, material, room);
  part.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  part.count = 0;
  part.visible = false;
  // Its copies are anywhere: the bounds of the first would say nothing of the rest.
  part.frustumCulled = false;

  return part;
}

/**
 * Draws grenades (`lib/grenades.ts`) where the physics engine's world left them, between its
 * last two steps, turned as it turned them, so one rolling is seen to roll. Each is a ball with a
 * band round it and a light that blinks quicker as its fuse runs out. A launcher's grenades are
 * drawn as copies of three meshes (`Batch`), so forty of them cost what one does: four draw
 * calls, its shell's shadow one of them (a mesh a part each was four calls a grenade). The state
 * is the only truth: each frame, every copy is placed again from it.
 *
 * In flight each leaves a trail of smoke (`lib/trail.ts`): a puff every few tens of centimetres it
 * is drawn going, from a pool of `TRAIL_LOOK.puffs`, all drawn in one draw call. A grenade gone
 * takes its trail with it: its puffs fade out at once.
 */
export function createGrenadeView(scene: THREE.Scene, { weapons }: GrenadeViewParams): GrenadeView {
  const kits = new Map<string, Kit | null>();
  /** Each launcher's grenades as drawn, by its weapon's id: made as its first is drawn. */
  const batches = new Map<string, Batch>();
  /** Each seat's grenades as drawn, by id. */
  const bySeat: Map<number, Drawn>[] = [];
  /** The game's time, as the frames have told it. */
  let time = 0;
  const trail = createParticles(scene, { capacity: TRAIL_LOOK.puffs, blend: 'mix', order: 1 });
  const trailColour = new THREE.Color(TRAIL_LOOK.color);
  /** The puffs left, the pool's: `null` where one has faded out. */
  const puffs: (LeftPuff | null)[] = Array.from({ length: TRAIL_LOOK.puffs }, () => null);
  let nextSeed = 1;

  function kit(weapon: string): Kit | null {
    if (!kits.has(weapon)) {
      const definition = findWeapon(weapons, weapon);
      kits.set(weapon, definition ? kitOf(definition) : null);
    }

    return kits.get(weapon) ?? null;
  }

  /** What every launcher's shells cast their shadows with (`shadowDepthFor` says why). */
  const shellDepth = shadowDepthFor([]);

  function dropBatch(batch: Batch) {
    for (const part of [batch.shell, batch.band, batch.light]) {
      scene.remove(part);
      // Its copies' places, on the GPU; the geometry and the material are the kit's.
      part.dispose();
    }
  }

  /** The meshes `weapon`'s grenades are drawn with, with room for `count` of them. */
  function batchFor(weapon: string, own: Kit, count: number): Batch {
    const batch = batches.get(weapon);
    if (batch && batch.room >= count) {
      return batch;
    }

    const room = Math.max(count, (batch?.room ?? SHELL.room / 2) * 2);
    if (batch) {
      dropBatch(batch);
    }
    const next: Batch = {
      shell: partOf(own.shell, own.body, room),
      band: partOf(own.band, own.accent, room),
      light: partOf(own.light, own.glow, room),
      room,
      count: 0,
    };
    next.shell.castShadow = true;
    next.shell.customDepthMaterial = shellDepth;
    next.shell.name = 'grenade shells';
    next.band.name = 'grenade bands';
    next.light.name = 'grenade lights';
    scene.add(next.shell, next.band, next.light);
    batches.set(weapon, next);

    return next;
  }

  /** What is drawn of `seat`'s grenades. */
  function drawnOf(seat: number): Map<number, Drawn> {
    return (bySeat[seat] ??= new Map<number, Drawn>());
  }

  /** A puff left at `at` by grenade `by`, at game time `born`: in a free place, or the oldest's. */
  function leave(at: Vec3, by: Drawn, born: number) {
    let slot = puffs.indexOf(null);
    if (slot < 0) {
      slot = 0;
      puffs.forEach((puff, n) => {
        if (puff && puff.born < (puffs[slot]?.born ?? Infinity)) {
          slot = n;
        }
      });
    }
    puffs[slot] = { at, born, seed: nextSeed++, by, gone: null };
  }

  /** The puffs it leaves going from where it was drawn last frame to `here`, `elapsed` after. */
  function smoke({ grenade, drawn, here, elapsed }: SmokeParams) {
    const travelled = length(sub(here, drawn.last));

    if (travelled > 0 && trails(grenade.velocity)) {
      const drops = dropsAlong(travelled, drawn.carry);
      for (const along of drops.at) {
        const share = along / travelled;
        // Left on the way: the ones further back, a little earlier.
        leave(lerp(drawn.last, here, share), drawn, time - elapsed * (1 - share));
      }
      drawn.carry = drops.carry;
    }
    drawn.last = here;
  }

  /** Let go of the grenades drawn that are not in `live`. */
  function removeGone(live: ReadonlySet<Drawn>) {
    // `forEach`, as it passes over a seat that has fired none yet.
    bySeat.forEach((grenades) => {
      for (const [id, drawn] of grenades) {
        if (live.has(drawn)) {
          continue;
        }
        grenades.delete(id);
        // Its trail goes with it.
        for (const puff of puffs) {
          if (puff && puff.by === drawn && puff.gone === null) {
            puff.gone = time;
          }
        }
      }
    });
  }

  /** Draw the trails' puffs, letting go of those faded out. */
  function drawTrails(camera: THREE.Camera) {
    trail.clear();
    puffs.forEach((puff, n) => {
      if (!puff) {
        return;
      }

      const look = trailPuff({
        age: time - puff.born,
        seed: puff.seed,
        goneFor: puff.gone === null ? null : time - puff.gone,
      });
      if (!look) {
        puffs[n] = null;
        return;
      }

      trail.add({
        at: { ...puff.at, y: puff.at.y + look.rise },
        size: look.size,
        opacity: look.opacity,
        color: trailColour,
      });
    });
    trail.show(camera);
  }

  return {
    sync({ grenades: now, before, alpha, elapsed, camera }) {
      time += elapsed;
      const flying: Flying[] = now.flatMap((hers, seat) => {
        const was = new Map(before[seat]?.flying.map((grenade) => [grenade.id, grenade]));

        return hers.flying.map((grenade) => ({ seat, grenade, was: was.get(grenade.id) }));
      });
      const live = new Set<Drawn>();
      // How many of each launcher's there are, so its meshes have room for them all.
      const counts = new Map<string, number>();
      for (const {
        grenade: { weapon },
      } of flying) {
        if (kit(weapon)) {
          counts.set(weapon, (counts.get(weapon) ?? 0) + 1);
        }
      }
      for (const batch of batches.values()) {
        batch.count = 0;
      }

      for (const { seat, grenade, was } of flying) {
        const own = kit(grenade.weapon);
        if (!own) {
          continue;
        }

        const batch = batchFor(grenade.weapon, own, counts.get(grenade.weapon) ?? 1);
        const copy = batch.count++;
        place({ grenade, was, alpha });
        matrix.compose(spot, facing, whole);
        batch.shell.setMatrixAt(copy, matrix);
        batch.band.setMatrixAt(copy, matrix);
        // Each blinks on its own, quicker as its fuse runs out.
        const on = Math.sin(time * 2 * Math.PI * blinkRate(grenade.fuse, own.fuse) + grenade.id);
        matrix.compose(spot, facing, shrunk.setScalar(on > 0 ? 1 : SHELL.light.dim));
        batch.light.setMatrixAt(copy, matrix);

        const pose: Pose = {
          position: { x: spot.x, y: spot.y, z: spot.z },
          orientation: { x: facing.x, y: facing.y, z: facing.z, w: facing.w },
        };
        const grenades = drawnOf(seat);
        let drawn = grenades.get(grenade.id);
        if (!drawn) {
          drawn = { pose, last: pose.position, carry: 0 };
          grenades.set(grenade.id, drawn);
        }
        drawn.pose = pose;
        live.add(drawn);
        smoke({ grenade, drawn, here: pose.position, elapsed });
      }

      for (const batch of batches.values()) {
        for (const part of [batch.shell, batch.band, batch.light]) {
          part.count = batch.count;
          // Nothing to draw is no draw call.
          part.visible = batch.count > 0;
          part.instanceMatrix.clearUpdateRanges();
          part.instanceMatrix.addUpdateRange(0, batch.count * 16);
          part.instanceMatrix.needsUpdate = true;
        }
      }
      removeGone(live);
      drawTrails(camera);
    },

    drawn: () => bySeat.reduce((sum, grenades) => sum + grenades.size, 0),

    at: (id, seat = 0) => bySeat[seat]?.get(id)?.pose ?? null,

    puffs: () => trail.count(),

    dispose() {
      removeGone(new Set());
      for (const batch of batches.values()) {
        dropBatch(batch);
      }
      batches.clear();
      shellDepth.dispose();
      trail.dispose();
      for (const own of kits.values()) {
        if (own) {
          for (const geometry of [own.shell, own.band, own.light]) {
            geometry.dispose();
          }
          for (const material of [own.body, own.accent, own.glow]) {
            material.dispose();
          }
        }
      }
      kits.clear();
    },
  };
}
