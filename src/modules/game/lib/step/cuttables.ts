import type { Cuttable, CutWorld, CutWorldBefore } from '@/modules/game/lib/cuttables';
import { damageEnemies } from '@/modules/game/lib/damage';
import { ENEMY, type Enemy } from '@/modules/game/lib/enemies';
import { withoutProjectile } from '@/modules/game/lib/inFlight';
import type { Vec3 } from '@/modules/game/lib/level';
import { motorBurns, type Rockets } from '@/modules/game/lib/rockets';
import { rotate, UNTURNED, ZERO } from '@/modules/game/lib/vec3';

/** The enemies, the rockets and the pieces as the step began: where each was. */
export interface GameCutBefore extends CutWorldBefore {
  enemies: readonly Enemy[];
  rockets: Rockets;
}

/**
 * What the laser cuts in the game: the enemies, the rockets in flight and the pieces, now and as
 * the step began.
 */
export interface GameCutWorld extends CutWorld {
  enemies: Enemy[];
  rockets: Rockets;
  before: GameCutBefore;
}

/**
 * The enemies as a kind of thing the laser cuts: those up, each where the step has it and where
 * it was as the step began (one that has just come back did not walk there), turning as it is
 * drawn. Any cut downs it at once, whatever it took off: a `cut` (`lib/damage.ts`) takes all its
 * health.
 */
export const ENEMY_CUTTABLE: Cuttable<GameCutWorld> = {
  kind: 'enemy',
  things({ enemies, before }, dt) {
    return enemies
      .filter((enemy) => enemy.downFor === null)
      .map((enemy) => {
        const was = before.enemies.find((candidate) => candidate.id === enemy.id);
        const from = was && was.downFor === null ? was.position : enemy.position;
        const velocity: Vec3 = {
          x: (enemy.position.x - from.x) / dt,
          y: (enemy.position.y - from.y) / dt,
          z: (enemy.position.z - from.z) / dt,
        };

        return {
          id: enemy.id,
          now: { position: enemy.position, orientation: UNTURNED },
          was: { position: from, orientation: UNTURNED },
          motion: { velocity, spin: ZERO, cuts: [] },
          reach: ENEMY.height,
        };
      });
  },
  cut: (world, id) => ({
    ...world,
    enemies: damageEnemies(world.enemies, [{ to: id, amount: Infinity, kind: 'cut', from: null }])
      .enemies,
  }),
};

/**
 * The rockets in flight as a kind of thing the laser cuts: each where it is, nose first along its
 * flight, and where it was as the step began (one fired in this step: where it is). Cut, it is
 * gone and nothing bursts: its pieces fall as duds, the one with its motor pushed on a moment
 * (`motorBurns`).
 */
export const ROCKET_CUTTABLE: Cuttable<GameCutWorld> = {
  kind: 'rocket',
  things({ rockets, before }) {
    return rockets.flying.map((rocket) => {
      const was = before.rockets.flying.find(({ id }) => id === rocket.id);

      return {
        id: rocket.id,
        // Its nose where its fins (or a tumble) left it, as the world has it.
        now: { position: rocket.position, orientation: rocket.orientation },
        was: {
          position: was?.position ?? rocket.position,
          orientation: was?.orientation ?? rocket.orientation,
        },
        motion: { velocity: rocket.velocity, spin: rocket.spin, cuts: [] },
        reach: rocket.reach,
      };
    });
  },
  cut: (world, id) => ({ ...world, rockets: withoutProjectile(world.rockets, id) }),
  pieces({ rockets }, id, specs) {
    const rocket = rockets.flying.find((each) => each.id === id);
    // The way its nose points: its motor is at the other end.
    const direction = rocket && rotate(rocket.orientation, { x: 0, y: 0, z: 1 });

    return direction ? motorBurns(specs, direction) : [...specs];
  },
};

/** Everything the laser cuts in the game, besides the pieces (always cut). */
export const GAME_CUTTABLES: readonly Cuttable<GameCutWorld>[] = [ENEMY_CUTTABLE, ROCKET_CUTTABLE];
