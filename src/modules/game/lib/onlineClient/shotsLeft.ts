import type { Vec3 } from '@/modules/game/lib/level';
import type { HerThings } from '@/modules/game/lib/step/parts/her';
import { dot, sub, unit } from '@/modules/game/lib/vec3';

/**
 * The shots an input made leave her weapons, and how many of them a state set right: what the page
 * showed leave that the server did not fire, or the other way round, and what left another way.
 */

/** One shot, as it left: a gun's, or a rocket, a grenade or a charge. */
export interface LeftShot {
  /** Which of her weapons' lists it is in: a gun's own, or all her rockets, grenades or charges. */
  from: string;
  /** Which way it left; `null`: it is gone already, or it was planted, and goes nowhere. */
  toward: Vec3 | null;
  /** It is where its gun fired it: what flies is pushed in the step that fired it, on the server. */
  hitAtOnce: boolean;
}

/** The shots one input made leave. */
export interface StepShots {
  seq: number;
  shots: readonly LeftShot[];
}

const NO_SHOTS: readonly LeftShot[] = [];

/** What leaves and lives on its own, each in a list of her own. */
const IN_FLIGHT = ['rockets', 'grenades', 'planted'] as const;

/** The shots that left her between `before` and `after`, one step or more on. */
export function shotsLeft(before: HerThings, after: HerThings): readonly LeftShot[] {
  let left: LeftShot[] | null = null;
  const add = (shot: LeftShot) => {
    left = left ?? [];
    left.push(shot);
  };
  if (after.her.shots !== before.her.shots) {
    for (const [weapon, shots] of Object.entries(after.her.shots)) {
      const since = before.her.shots[weapon]?.nextId ?? 1;
      if (shots.nextId > since) {
        for (const { id, from, to } of shots.tracers) {
          if (id >= since) {
            add({ from: weapon, toward: sub(to, from), hitAtOnce: true });
          }
        }
        for (const { id, velocity } of shots.projectiles) {
          if (id >= since) {
            add({ from: weapon, toward: velocity, hitAtOnce: false });
          }
        }
      }
    }
  }
  for (const from of IN_FLIGHT) {
    // Each has the next id of its list. One gone within the step is counted all the same.
    for (let id = before[from].nextId; id < after[from].nextId; id++) {
      const made = after[from].flying.find((each) => each.id === id);
      add({ from, toward: made && 'velocity' in made ? made.velocity : null, hitAtOnce: false });
    }
  }

  return left ?? NO_SHOTS;
}

/** The least a shot must leave away from where it was shown to, to count: 0.1°, as a cosine. */
const ASTRAY = Math.cos((0.1 * Math.PI) / 180);

function isAstray(shown: Vec3 | null, truly: Vec3 | null): boolean {
  const a = shown && unit(shown);
  const b = truly && unit(truly);

  return a !== null && b !== null && dot(a, b) < ASTRAY;
}

function byWeapon(shots: readonly LeftShot[]): Map<string, LeftShot[]> {
  const by = new Map<string, LeftShot[]>();
  for (const shot of shots) {
    by.set(shot.from, [...(by.get(shot.from) ?? []), shot]);
  }

  return by;
}

/** How many of `shown` left another way in `truly`, for the weapons that fired as many in both. */
function astray(shown: readonly LeftShot[], truly: readonly LeftShot[]): number {
  if (shown.length === 0 || truly.length === 0) {
    return 0;
  }
  const others = byWeapon(truly);
  let count = 0;
  for (const [weapon, shots] of byWeapon(shown)) {
    const same = others.get(weapon) ?? [];
    if (same.length === shots.length) {
      count += shots.filter((shot, n) => isAstray(shot.toward, same[n].toward)).length;
    }
  }

  return count;
}

/** How many more, or fewer, each weapon fired in `truly` than in `shown`, added up. */
function missed(shown: readonly LeftShot[], truly: readonly LeftShot[]): number {
  const net = new Map<string, number>();
  for (const { from } of truly) {
    net.set(from, (net.get(from) ?? 0) + 1);
  }
  for (const { from } of shown) {
    net.set(from, (net.get(from) ?? 0) - 1);
  }
  let count = 0;
  for (const each of net.values()) {
    count += Math.abs(each);
  }

  return count;
}

export interface SetRightParams {
  /** The shots of each input predicted since the last state taken, oldest first. */
  shown: readonly StepShots[];
  /** The `seq` of the last input the state had used. */
  ack: number | null;
  /** The shots that left her between the last state taken and this one. */
  answered: readonly LeftShot[];
  /** The shots of each input stepped again on top of this one. */
  again: readonly StepShots[];
}

/** Shots a state set right. */
export interface ShotsSetRight {
  /** Shown and never fired, or fired and not shown. */
  missed: number;
  /** Shown leaving more than 0.1° from where they did. */
  astray: number;
}

const NONE_WRONG: ShotsSetRight = { missed: 0, astray: 0 };

/**
 * What a state set right of the shots `shown`. A shot that left with one input more or less is not
 * counted: as many left. One is compared by its direction only with the shot of the same input.
 */
export function shotsSetRight({ shown, ack, answered, again }: SetRightParams): ShotsSetRight {
  const last = shown.at(-1)?.seq;
  // Inputs used that were never stepped here (past `PREDICTION.ahead`): nothing was shown of them.
  if (last === undefined || (ack !== null && ack > last)) {
    return NONE_WRONG;
  }
  const isUsed = ({ seq }: StepShots) => ack !== null && seq <= ack;
  const used = shown.filter(isUsed).flatMap(({ shots }) => shots);
  const waiting = shown.filter((step) => !isUsed(step));
  const redone = again.filter(({ seq }) => seq <= last);
  const atOnce = (shots: readonly LeftShot[]) => shots.filter(({ hitAtOnce }) => hitAtOnce);

  return {
    missed: missed(
      [...used, ...waiting.flatMap(({ shots }) => shots)],
      [...answered, ...redone.flatMap(({ shots }) => shots)],
    ),
    astray:
      astray(atOnce(used), atOnce(answered)) +
      waiting.reduce(
        (sum, { seq, shots }) =>
          sum + astray(shots, redone.find((step) => step.seq === seq)?.shots ?? NO_SHOTS),
        0,
      ),
  };
}
