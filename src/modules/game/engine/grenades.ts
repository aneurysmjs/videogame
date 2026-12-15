import * as THREE from 'three';
import { createParticles } from '@/modules/game/engine/particles';
import type { WeaponDefinition } from '@/modules/game/lib/content';
import type { Grenade, Grenades } from '@/modules/game/lib/grenades';
import type { Vec3 } from '@/modules/game/lib/level';
import { dropsAlong, trailPuff, trails } from '@/modules/game/lib/trail';
import { length, lerp, sub } from '@/modules/game/lib/vec3';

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
} as const;

/** Its smoke trail (`lib/trail.ts`): how many puffs there are at most, and their colour. */
const TRAIL_LOOK = {
  /** Some 25 a grenade at its speed: past it, the oldest puff is taken for the next. */
  puffs: 96,
  color: '#cfcac2',
} as const;

export interface GrenadeSyncParams {
  /** The grenades as the last step left them. */
  grenades: Grenades;
  /** As that step began: a grenade is drawn between the two. */
  before: Grenades;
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

interface Drawn {
  root: THREE.Group;
  light: THREE.Mesh;
  /** Where it was drawn last frame, and metres since it last left a puff. */
  last: Vec3;
  carry: number;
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
  by: number;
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

interface PlaceParams {
  root: THREE.Object3D;
  grenade: Grenade;
  /** It as the step began, if it was there then. */
  was: Grenade | undefined;
  alpha: number;
}

/** Put `root` where `grenade` is drawn: between where it was and where it is, by `alpha`. */
function place({ root, grenade, was, alpha }: PlaceParams) {
  const { position: p, orientation: q } = grenade;
  to.set(p.x, p.y, p.z);
  turnTo.set(q.x, q.y, q.z, q.w);

  if (was) {
    from.set(was.position.x, was.position.y, was.position.z);
    turnFrom.set(was.orientation.x, was.orientation.y, was.orientation.z, was.orientation.w);
    root.position.lerpVectors(from, to, alpha);
    root.quaternion.slerpQuaternions(turnFrom, turnTo, alpha);
  } else {
    root.position.copy(to);
    root.quaternion.copy(turnTo);
  }
}

/**
 * Draws grenades (`lib/grenades.ts`) where the physics engine's world left them, between its
 * last two steps, turned as it turned them, so one rolling is seen to roll. Each is a ball with a
 * band round it and a light that blinks quicker as its fuse runs out. Holds one group per
 * grenade, by id; the state is the only truth.
 *
 * In flight each leaves a trail of smoke (`lib/trail.ts`): a puff every few tens of centimetres it
 * is drawn going, from a pool of `TRAIL_LOOK.puffs`, all drawn in one draw call. A grenade gone
 * takes its trail with it: its puffs fade out at once.
 */
export function createGrenadeView(scene: THREE.Scene, { weapons }: GrenadeViewParams): GrenadeView {
  const kits = new Map<string, Kit | null>();
  const grenades = new Map<number, Drawn>();
  /** The game's time, as the frames have told it. */
  let time = 0;
  const trail = createParticles(scene, { capacity: TRAIL_LOOK.puffs, blend: 'mix', order: 1 });
  const trailColour = new THREE.Color(TRAIL_LOOK.color);
  /** The puffs left, the pool's: `null` where one has faded out. */
  const puffs: (LeftPuff | null)[] = Array.from({ length: TRAIL_LOOK.puffs }, () => null);
  let nextSeed = 1;

  function kit(weapon: string): Kit | null {
    if (!kits.has(weapon)) {
      const definition = weapons.find(({ id }) => id === weapon);
      kits.set(weapon, definition ? kitOf(definition) : null);
    }

    return kits.get(weapon) ?? null;
  }

  function draw(grenade: Grenade): Drawn | null {
    const drawn = grenades.get(grenade.id);
    if (drawn) {
      return drawn;
    }

    const own = kit(grenade.weapon);
    if (!own) {
      return null;
    }

    const root = new THREE.Group();
    const shell = new THREE.Mesh(own.shell, own.body);
    const band = new THREE.Mesh(own.band, own.accent);
    const light = new THREE.Mesh(own.light, own.glow);
    shell.castShadow = true;
    root.add(shell, band, light);
    scene.add(root);
    const next: Drawn = { root, light, last: grenade.position, carry: 0 };
    grenades.set(grenade.id, next);

    return next;
  }

  /** A puff left at `at` by grenade `by`, at game time `born`: in a free place, or the oldest's. */
  function leave(at: Vec3, by: number, born: number) {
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
        leave(lerp(drawn.last, here, share), grenade.id, time - elapsed * (1 - share));
      }
      drawn.carry = drops.carry;
    }
    drawn.last = here;
  }

  function remove(id: number) {
    const drawn = grenades.get(id);

    if (drawn) {
      scene.remove(drawn.root);
      grenades.delete(id);
    }
    // Its trail goes with it.
    for (const puff of puffs) {
      if (puff && puff.by === id && puff.gone === null) {
        puff.gone = time;
      }
    }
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
      const was = new Map(before.flying.map((grenade) => [grenade.id, grenade]));
      const live = new Set<number>();

      for (const grenade of now.flying) {
        const drawn = draw(grenade);
        const own = kit(grenade.weapon);

        if (!drawn || !own) {
          continue;
        }

        live.add(grenade.id);
        place({ root: drawn.root, grenade, was: was.get(grenade.id), alpha });
        const { x, y, z } = drawn.root.position;
        smoke({ grenade, drawn, here: { x, y, z }, elapsed });
        // Each blinks on its own, quicker as its fuse runs out.
        const on = Math.sin(time * 2 * Math.PI * blinkRate(grenade.fuse, own.fuse) + grenade.id);
        drawn.light.scale.setScalar(on > 0 ? 1 : SHELL.light.dim);
      }

      for (const id of grenades.keys()) {
        if (!live.has(id)) {
          remove(id);
        }
      }
      drawTrails(camera);
    },

    drawn: () => grenades.size,

    puffs: () => trail.count(),

    dispose() {
      for (const id of grenades.keys()) {
        remove(id);
      }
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
