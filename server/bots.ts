import type { Content, Loadout } from '@/modules/game/lib/content';
import type { PlayerInput } from '@/modules/game/lib/online/protocol';

/**
 * Players with nobody behind them: what the server warms up with (`warm.ts`), and what the
 * scripted client plays (`client.ts`). They walk about at random and fire whatever they carry.
 */

/** A small seeded random source (mulberry32): the same walk for the same seed. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * Loadouts that together carry every weapon anyone may and fly every type of drone: each
 * character's arsenal, as many weapons at a time as she carries, her squad's types turn by turn.
 */
export function botLoadouts({ characters, drones }: Content): Loadout[] {
  return characters.flatMap(({ id, arsenal, carries }) =>
    Array.from({ length: Math.ceil(arsenal.length / carries.weapons) }, (_, at) => ({
      character: id,
      weapons: arsenal.slice(at * carries.weapons, (at + 1) * carries.weapons),
      drones: Array.from(
        { length: carries.drones },
        (_slot, slot) => drones[(at + slot) % drones.length].id,
      ),
    })),
  );
}

/** A player at random: each call is the next step's input. */
export type Walk = () => PlayerInput;

/** How far behind her and how high the camera of a bot is, near enough to a page's. */
const CAMERA = { back: 3, up: 1.8 } as const;

/**
 * A player walking about at random: she keeps a direction for half a second to two seconds, then
 * picks another, turns now and then, and jumps about every two seconds. She holds her trigger for
 * up to a second and a half, lets go for a moment, and holds it again (so a salvo is charged and
 * sent), looks up and down, changes weapons every five seconds or so, and sets off what she
 * planted. Angles are sent wrapped to within a turn, as the site sends them.
 *
 * She sees nothing (`seen`): whoever plays her says what, if anything is to be.
 *
 * She does not know where she is, so she aims as if she stood at the level's middle.
 */
export function randomWalk(seed: number): Walk {
  const random = seededRandom(seed);
  const pick = (): -1 | 0 | 1 => (Math.floor(random() * 3) - 1) as -1 | 0 | 1;
  let seq = 0;
  let yaw = random() * 2 * Math.PI - Math.PI;
  let pitch = 0;
  let forward = pick();
  let strafe = pick();
  let turn: -1 | 0 | 1 = 0;
  let run = true;
  let keep = 0;
  let held = false;
  let firing = 0;

  return () => {
    if (keep <= 0) {
      forward = pick();
      strafe = pick();
      turn = random() < 0.3 ? pick() : 0;
      run = random() < 0.7;
      pitch = (random() - 0.7) * 0.6;
      keep = 30 + Math.floor(random() * 90);
    }
    keep -= 1;
    const was = held;
    if (firing <= 0) {
      held = !held;
      firing = held ? 20 + Math.floor(random() * 70) : 5 + Math.floor(random() * 25);
    }
    firing -= 1;
    yaw += (random() - 0.5) * 0.05;
    yaw = yaw > Math.PI ? yaw - 2 * Math.PI : yaw <= -Math.PI ? yaw + 2 * Math.PI : yaw;
    seq += 1;
    // The camera looks along -z at yaw 0.
    const along = { x: -Math.sin(yaw) * Math.cos(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };

    return {
      seq,
      forward,
      strafe,
      turn,
      jump: random() < 1 / 120,
      yaw,
      run,
      trigger: { held, pressed: held && !was, released: was && !held },
      aim: {
        origin: { x: -along.x * CAMERA.back, y: CAMERA.up, z: -along.z * CAMERA.back },
        direction: { x: along.x, y: Math.sin(pitch), z: along.z },
        near: CAMERA.back,
      },
      pick: null,
      swap: random() < 1 / 300,
      reload: random() < 1 / 600,
      detonate: random() < 1 / 120,
      seen: null,
    };
  };
}
