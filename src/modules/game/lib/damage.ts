import { type Enemy, felled, isUp, wounded } from '@/modules/game/lib/enemies';
import type { Vec3 } from '@/modules/game/lib/level';
import { isPlayer } from '@/modules/game/lib/seats';
import { damage, type Vitals } from '@/modules/game/lib/vitals';

/**
 * Damage, as plain data plus one pure function: whatever hurts someone says so as a `Damage` (who,
 * how much, what did it, from where), and `resolveDamage` takes it off them, once. Health is in
 * points for everyone: hers out of her character's `health`, an enemy's out of its type's.
 *
 * What a weapon hurts is not decided here: who a shot, a bolt, a blast or the laser can reach is
 * settled where it flies, bursts or cuts (her shots and the drones' reach the enemies, the bolts
 * her, a blast everyone it sees, whoever set it off). This only takes off what they did: each
 * call is what lands at one moment of the step, and each target's damage in it is summed and
 * taken off at once (one flash, one reaction, one going down). Nobody already down takes any,
 * nor she while shielded (`Vitals.shield`) or untouchable, so a target downed earlier in the step
 * is not downed again.
 */

/**
 * What did it: a shot (hers, a drone's, an enemy's bolt), the square hit of something that burst
 * (`Burst.struck`), a blast, a piece of its shrapnel, or the laser's cut.
 */
export type DamageKind = 'shot' | 'strike' | 'blast' | 'shrapnel' | 'cut';

export interface Damage {
  /** Who takes it: a player, by her seat's id (`playerId`), or an enemy, by its own. */
  to: number;
  /** Points of health it takes. A cut takes all there is, whatever this says. */
  amount: number;
  kind: DamageKind;
  /**
   * Where it came from: an enemy it hurts that was not fighting comes looking there. `null` for
   * nowhere in particular (an enemy's bolt on her, a cut, which downs at once).
   */
  from: Vec3 | null;
}

/** Who can be hurt: the enemies, and her. */
export interface Harmed {
  enemies: Enemy[];
  vitals: Vitals;
}

export interface ResolveDamageParams {
  damages: readonly Damage[];
  /** She takes none of it (the workbench's arena): the enemies still do. */
  untouchable: boolean;
  /** Her id (`playerId`): what is on it comes off `vitals`. */
  me: number;
}

/** The enemies after some damage, and those it brought down. */
export interface EnemiesHarmed {
  enemies: Enemy[];
  /** The enemies it brought down, as they are now, in their order: each once. */
  downed: Enemy[];
}

/** Everyone after some damage, and the enemies it brought down. */
export interface Resolved extends Harmed {
  downed: Enemy[];
}

/** Less health than this left is none: parts of points add up unevenly. */
const NONE_LEFT = 1e-6;

/** What `damages` take off `to`, all together, in the order they come. */
function takenFrom(damages: readonly Damage[], to: number): number {
  let taken = 0;
  for (const { to: on, amount } of damages) {
    if (on === to && amount > 0) {
      taken += amount;
    }
  }

  return taken;
}

/**
 * The enemies' part of `damages` taken off them. Each one up that some of it is on takes all of
 * it at once: down if a cut is among it or no health is left, else wounded (`wounded`: it flashes
 * and reacts, from where the first of it came). One already down takes none. The same array, and
 * the same enemies, when none of it lands.
 */
export function damageEnemies(enemies: Enemy[], damages: readonly Damage[]): EnemiesHarmed {
  if (!damages.some(({ to }) => !isPlayer(to))) {
    return { enemies, downed: [] };
  }

  const downed: Enemy[] = [];
  let changed = false;
  const next = enemies.map((enemy) => {
    const first = damages.find(({ to }) => to === enemy.id);
    if (!first || !isUp(enemy)) {
      return enemy;
    }

    const cut = damages.some(({ to, kind }) => to === enemy.id && kind === 'cut');
    const left = enemy.health - takenFrom(damages, enemy.id);
    if (!cut && left === enemy.health) {
      return enemy;
    }

    changed = true;
    if (cut || left < NONE_LEFT) {
      const down = felled(enemy, cut);
      downed.push(down);

      return down;
    }

    return wounded(enemy, { health: left, from: first.from });
  });

  return changed ? { enemies: next, downed } : { enemies, downed };
}

/**
 * Take `damages` off everyone they are on, as one moment of the step: the enemies' part as
 * `damageEnemies` does, and hers all together (`damage`, in `lib/vitals.ts`: none while she is
 * down or shielded), unless she is `untouchable`.
 */
export function resolveDamage(
  { enemies, vitals }: Harmed,
  { damages, untouchable, me }: ResolveDamageParams,
): Resolved {
  const harmed = damageEnemies(enemies, damages);

  return {
    enemies: harmed.enemies,
    vitals: untouchable ? vitals : damage(vitals, takenFrom(damages, me)),
    downed: harmed.downed,
  };
}
