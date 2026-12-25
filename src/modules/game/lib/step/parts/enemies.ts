import { backblastOf } from '@/modules/game/lib/backblast';
import {
  type Enemy,
  type EnemyType,
  type Noise,
  type PlayerView,
  stepEnemies,
} from '@/modules/game/lib/enemies';
import { fireRocket, type Rockets } from '@/modules/game/lib/rockets';
import { sightedTarget } from '@/modules/game/lib/rocketSight';
import { type Flight, launch } from '@/modules/game/lib/shooting';
import { type FiredBackblast, sounded, type StepScene } from '@/modules/game/lib/step/parts/scene';
import { enemyFireOf } from '@/modules/game/lib/step/tables';

/** The enemies, and what they have in flight that their firing adds to. */
export interface Foes {
  enemies: Enemy[];
  /** Each type's bolts in flight, by type. */
  bolts: Record<EnemyType, Flight>;
  /** Everyone's rockets in flight. */
  rockets: Rockets;
}

export interface StepFoesParams {
  scene: StepScene;
  /** Her as the enemies see her: where the step found her, and the beam or laser to keep out of. */
  player: PlayerView;
  /** What the last step made that they can hear. */
  noises: readonly Noise[];
}

/** The enemies after their part of a step, and the backblasts of the rockets they fired in it. */
export interface FoesStepped extends Foes {
  backblasts: readonly FiredBackblast[];
}

/** No rocket fired: the one list for every step in which none was. */
const NO_BACKBLASTS: readonly FiredBackblast[] = Object.freeze([]);

/**
 * Part 2 of the step, the enemies (`stepEnemies`): they move first and never into the player, so
 * the player can treat them as solid, hearing the last step's noises; what they fire is launched,
 * a bolt on its way or a rocket out of its tube.
 */
export function stepFoes(foes: Foes, { scene, player, noises }: StepFoesParams): FoesStepped {
  const { setup, dt, armoury, log } = scene;
  const { world, mode } = setup;
  let { bolts, rockets } = foes;
  let backblasts: FiredBackblast[] | null = null;
  const thought = stepEnemies(foes.enemies, { world, player, dt, noises, mode });

  for (const bolt of thought.shots) {
    const fire = enemyFireOf(setup, bolt.type);
    const rocket = armoury.projectiles.rockets[fire.weapon];

    if (rocket) {
      // A launcher's shot is a rocket, its tube pointed over what it aims at by what the rocket
      // falls on the way: it allows for the drop, as she does. Its backblast goes off behind it.
      const sighted = { ...bolt, target: sightedTarget(rocket, bolt) };
      rockets = fireRocket(rockets, { shot: sighted, rocket, by: bolt.by });
      const back = world.roster.find(({ id }) => id === bolt.type)?.hold.length ?? 0;
      const cone = backblastOf({ shot: sighted, back });
      if (cone) {
        backblasts ??= [];
        backblasts.push({ cone, tuning: rocket.launcher, weapon: rocket.weapon, by: bolt.by });
      }
      sounded(log, 'rocketLaunch', bolt.origin);
    } else {
      bolts = { ...bolts, [bolt.type]: launch(bolts[bolt.type], bolt, fire.bolt.speed).state };
      sounded(log, 'enemyShot', bolt.origin);
    }
    log.events.push({ kind: 'enemyFired', id: bolt.by });
  }

  return { enemies: thought.enemies, bolts, rockets, backblasts: backblasts ?? NO_BACKBLASTS };
}
