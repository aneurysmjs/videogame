import {
  type Drone,
  droneKindOf,
  type DroneOwner,
  droneShotLifetime,
  stepDrones,
  weaponOfKind,
} from '@/modules/game/lib/drones';
import type { EnemyType, Target } from '@/modules/game/lib/enemies';
import type { Grenades } from '@/modules/game/lib/grenades';
import {
  ageInterceptions,
  bodiesStopped,
  type Interceptions,
  showInterceptions,
  stepInterceptors,
  threatsOf,
  withoutStopped,
} from '@/modules/game/lib/intercept';
import type { Rockets } from '@/modules/game/lib/rockets';
import { type Flight, launch, stepFlight } from '@/modules/game/lib/shooting';
import { type GunHit, sounded, type StepScene } from '@/modules/game/lib/step/parts/scene';
import type { DroneShots } from '@/modules/game/lib/step/state';

/** Her drones, their shots, and what the enemies have in flight that their interceptors stop. */
export interface Squad {
  drones: Drone[];
  /** Each type of drone's shots in flight, by type. */
  droneShots: DroneShots;
  /** What her drones stopped in the last moments, kept to be drawn. */
  interceptions: Interceptions;
  bolts: Record<EnemyType, Flight>;
  rockets: Rockets;
  grenades: Grenades;
}

export interface StepSquadParams {
  scene: StepScene;
  /** Who they fly round: her, as the step has moved her. */
  owner: DroneOwner;
  /** The enemies up, as they stand now. */
  targets: readonly Target[];
}

/** The squad after its part of a step, and whom its shots hit in it. */
export interface SquadStepped extends Squad {
  hits: GunHit[];
}

/**
 * Part 5 of the step, the drones: their shots already in flight move first, like the player's,
 * each type's as far as its range says, at its weapon's speed; then they keep up with the player
 * and shoot whatever comes close (`stepDrones`); then their interceptors stop what the enemies
 * fired (`stepInterceptors`), from where this step moved them: a bolt, a rocket or a grenade
 * stopped is gone, out of the physics engine's world too, before the rockets fly and the bolts
 * land. Nothing of it hits or bursts.
 */
export function stepSquad(squad: Squad, { scene, owner, targets }: StepSquadParams): SquadStepped {
  const { setup, dt, fighters, bodies, log } = scene;
  const { level } = setup;
  const kinds = fighters.droneKinds;
  const hits: GunHit[] = [];
  let { bolts, rockets, grenades } = squad;

  // Each type's shots take its weapon's damage.
  let droneShots: Record<string, Flight> = {};
  for (const type of Object.keys(squad.droneShots)) {
    const flight = squad.droneShots[type];
    const { tuning: drone, weapon } = droneKindOf(kinds, type);
    // A type with no weapon never fires: it has no shots to fly.
    if (!weapon) {
      droneShots[type] = flight;
      continue;
    }
    const flown = stepFlight(flight, {
      level,
      dt,
      targets,
      lifetime: droneShotLifetime(drone, weapon.tuning),
    });
    for (const target of flown.hits) {
      hits.push({ target, damage: weapon.tuning.damage });
    }
    droneShots[type] = flown.state;
  }

  const flying = stepDrones(squad.drones, {
    owner,
    targets,
    level,
    dt,
    kinds,
    squad: setup.tuning.squad,
  });
  for (const shot of flying.shots) {
    const { speed } = weaponOfKind(droneKindOf(kinds, shot.type)).tuning;
    droneShots = { ...droneShots, [shot.type]: launch(droneShots[shot.type], shot, speed).state };
    sounded(log, 'droneShot', shot.origin);
  }

  const guarded = stepInterceptors(flying.drones, {
    owner,
    threats: threatsOf({ bolts, rockets, grenades }),
    blocks: level.blocks,
    kinds,
    dt,
  });
  const interceptions = showInterceptions(
    ageInterceptions(squad.interceptions, dt),
    guarded.stopped,
  );
  if (guarded.stopped.length > 0) {
    ({ bolts, rockets, grenades } = withoutStopped({ bolts, rockets, grenades }, guarded.stopped));
    for (const body of bodiesStopped(guarded.stopped)) {
      bodies?.remove(body);
    }
    for (const { at } of guarded.stopped) {
      sounded(log, 'droneIntercept', at);
    }
  }

  return { drones: guarded.drones, droneShots, interceptions, bolts, rockets, grenades, hits };
}
