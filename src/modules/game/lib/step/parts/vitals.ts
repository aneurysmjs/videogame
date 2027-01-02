import { characterTuningOf } from '@/modules/game/lib/character';
import { resolveDamage } from '@/modules/game/lib/damage';
import { createDrones, type Drone, squadRepair } from '@/modules/game/lib/drones';
import type { Enemy, EnemyType, Target } from '@/modules/game/lib/enemies';
import { settleSwitch, type WeaponKey, type WeaponSwitch } from '@/modules/game/lib/inventory';
import type { Vec3 } from '@/modules/game/lib/level';
import { createPlayerState, playerBox, type PlayerState } from '@/modules/game/lib/physics';
import { type Flight, stepFlight } from '@/modules/game/lib/shooting';
import type { SeatBefore } from '@/modules/game/lib/step/matchState';
import { sounded, type StepScene } from '@/modules/game/lib/step/parts/scene';
import { squadPlanOf } from '@/modules/game/lib/step/setup';
import type { Charging } from '@/modules/game/lib/step/state';
import { isAlive, repair, stepVitals, type Vitals } from '@/modules/game/lib/vitals';
import { refill, unequipAll, type WeaponStates } from '@/modules/game/lib/weaponState';

/**
 * Her health in a step (`lib/game.ts`, part 10): the enemies' bolts land, her drones repair her,
 * her own health comes back, and she goes down or comes back at the spawn.
 */

/** The player's id as a target for enemy bolts. */
const PLAYER_TARGET = 0;

/** No one for a bolt to land on: she is down. */
const NO_TARGETS: readonly Target[] = Object.freeze([]);

/** What her going down, and her coming back, change of the game. */
export interface Survival {
  vitals: Vitals;
  player: PlayerState;
  heading: number;
  drones: Drone[];
  weapons: WeaponStates;
  armed: WeaponKey;
  switching: WeaponSwitch | null;
  /** The charge of the weapon in her hand: gone with her when she goes down. */
  charging: Charging | null;
  /** What the step began from: set again on a respawn, so nothing glides. */
  before: SeatBefore;
}

/** The enemies' bolts in flight, and her whom they land on. */
export interface ShotAt {
  /** Each type's bolts in flight, by type. */
  bolts: Record<EnemyType, Flight>;
  vitals: Vitals;
}

export interface StepBoltsParams {
  scene: StepScene;
  /** Her, as the step has left her. */
  player: PlayerState;
  /** The enemies, as the step has left them. */
  enemies: Enemy[];
}

/**
 * Part 10 of the step, first: enemy bolts fly, and hurt the player when they land: each type's take
 * its share of its weapon's damage off her (`EnemyFire.damage`), all together (`lib/damage.ts`).
 */
export function stepBolts(
  { bolts: flying, vitals: unhurt }: ShotAt,
  { scene, player, enemies }: StepBoltsParams,
): ShotAt {
  const { setup, dt, alive, fighters, me } = scene;
  const { level, untouchable } = setup;
  let vitals = unhurt;
  const bolts: Record<EnemyType, Flight> = { ...flying };
  const targets = alive ? [{ id: PLAYER_TARGET, ...playerBox(player.position) }] : NO_TARGETS;
  for (const { type, lifetime, damage } of fighters.enemyFires) {
    const flown = stepFlight(bolts[type], { level, dt, targets, lifetime });
    bolts[type] = flown.state;
    // Untouchable, a bolt still lands on the player, and hurts nothing.
    if (flown.hits.length > 0) {
      vitals = resolveDamage(
        { enemies, vitals },
        {
          damages: flown.hits.map(() => ({ to: me, amount: damage, kind: 'shot', from: null })),
          untouchable,
          me,
        },
      ).vitals;
    }
  }

  return { bolts, vitals };
}

export interface StepSurvivalParams {
  scene: StepScene;
  /** Where she comes back, if she does in this step. */
  spawn: Vec3;
}

/**
 * Part 10 of the step, for one player, once the bolts have landed: what her drones repair
 * (`squadRepair`): after this step's hurts, so a hit is healed from the step it lands, and from the
 * drones as the step moved them. Her own regeneration waits on, a repair being no quiet spell
 * (`repair` leaves `sinceHit` alone); the two add up, clamped at her health, so their order changes
 * nothing, and a repair before `stepVitals` is never given to the fresh vitals of a respawn. Then
 * her health (`stepVitals`), her going down and her respawn at `spawn`.
 */
export function stepSurvival(survival: Survival, { scene, spawn }: StepSurvivalParams): Survival {
  const { setup, dt, alive, fighters, log } = scene;
  let { vitals, player, heading, drones, weapons, armed, switching, charging, before } = survival;

  const maxHealth = characterTuningOf(setup).health;
  vitals = repair(vitals, {
    points: squadRepair(drones, {
      kinds: fighters.droneKinds,
      patient: {
        position: player.position,
        health: vitals.health,
        maxHealth,
        alive: isAlive(vitals),
      },
      dt,
    }),
    maxHealth,
  });
  const ticked = stepVitals(vitals, { dt, maxHealth });
  vitals = ticked.vitals;
  if (alive && !isAlive(vitals)) {
    sounded(log, 'playerDown', null);
    // Going down lets go of every weapon: a reload is called off, and a click kept is never
    // fired, down or back up. She comes back with every magazine full, the weapon she picked up
    // in her hands: a switch under way is over.
    weapons = unequipAll(weapons);
    ({ armed, switching } = settleSwitch({ armed, switching }));
    // A charge she was in is gone with her: its laser goes off, and it never fires.
    charging = null;
  }

  if (ticked.respawned) {
    player = createPlayerState(spawn);
    heading = player.facing;
    // The drones come back with the player, rather than streak across the map to catch up.
    drones = createDrones(player.position, player.facing, squadPlanOf(setup));
    // Her magazines full again; her weapons' cooldowns run on as they were.
    weapons = refill(weapons);
    // Drawn where they are now, not swept there from where the step began.
    before = { ...before, player: player.position, drones };
    log.events.push({ kind: 'respawned', seat: log.seat });
  }

  return { vitals, player, heading, drones, weapons, armed, switching, charging, before };
}
