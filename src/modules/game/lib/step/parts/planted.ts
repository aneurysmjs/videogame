import type { Enemy } from '@/modules/game/lib/enemies';
import type { Burst } from '@/modules/game/lib/explosions';
import type { Vec3 } from '@/modules/game/lib/level';
import type { PlayerState } from '@/modules/game/lib/physics';
import {
  plantedBy,
  type PlantedCharges,
  plantSpot,
  type PlantSpot,
  type PlantTuning,
  stepPlanted,
  stepPlanting,
} from '@/modules/game/lib/planted';
import { ROCKET } from '@/modules/game/lib/rockets';
import type { Targeting } from '@/modules/game/lib/salvo';
import { SHOOTING, type Trigger } from '@/modules/game/lib/shooting';
import { sounded, type StepScene } from '@/modules/game/lib/step/parts/scene';
import { add } from '@/modules/game/lib/vec3';

/**
 * The charges she plants, in a step (`lib/game.ts`, part 4): those planted already, which F sets
 * off (`stepHerCharges`), then the one in her hand, planted where the crosshair is as she lets go
 * of the trigger (`stepHerPlanting`, from `lib/step/parts/weapon.ts`). The rules are
 * `lib/planted.ts`'s.
 */

export interface StepHerChargesParams {
  scene: StepScene;
  /** The enemies where they now stand. */
  enemies: readonly Enemy[];
}

/** The charges after their step, and those of them that burst in it. */
export interface HerCharges {
  planted: PlantedCharges;
  bursts: readonly Burst[];
}

/**
 * The charges planted, a step on (`stepPlanted`): F sets off every armed one of hers, while she is
 * up and whatever she holds; and once she is down all of hers burst, armed or not, in the step after
 * the one that felled her. One arming is heard where it is; F is heard if she has any planted, a
 * click if none of them is armed.
 */
export function stepHerCharges(
  before: PlantedCharges,
  { scene, enemies }: StepHerChargesParams,
): HerCharges {
  if (before.flying.length === 0) {
    return { planted: before, bursts: [] };
  }

  const { setup, input, dt, alive, armoury, log } = scene;
  const pressed = alive && input.detonate === true;
  const { state: planted, bursts } = stepPlanted(before, {
    plants: armoury.plants,
    enemies,
    blocks: setup.level.blocks,
    detonate: pressed ? ROCKET.player : null,
    down: alive ? null : ROCKET.player,
    dt,
  });
  const armed = new Set(before.flying.filter(({ phase }) => phase === 'armed').map(({ id }) => id));
  for (const { id, phase, position } of planted.flying) {
    if (phase === 'armed' && !armed.has(id)) {
      sounded(log, 'plantArmed', position);
    }
  }
  if (pressed && plantedBy(before, ROCKET.player) > 0) {
    sounded(log, bursts.length > 0 ? 'detonate' : 'plantRefused', null);
  }

  return { planted, bursts };
}

export interface StepHerPlantingParams {
  scene: StepScene;
  /** Her, as the step has moved her. */
  player: PlayerState;
  /** The weapon in her hand, by its id, and what makes it one she plants. */
  weapon: string;
  tuning: PlantTuning;
  /** The charges planted already: hers count against her cap. */
  planted: PlantedCharges;
  /** Seconds she had held the trigger as the step began (`WeaponState.charge`). */
  held: number | null;
  /** Released while she is down. */
  trigger: Trigger;
  /** Her weapon may fire now (`canFire`). */
  able: boolean;
  /** The enemies as they now stand and turn. */
  enemies: readonly Enemy[];
}

/** Her planting after a step. */
export interface HerPlanting {
  /** Seconds she has held the trigger; `null`: she holds none. */
  held: number | null;
  /** Where the charge she plants in this step goes. */
  planted: PlantSpot | null;
  /** She asked for one she may not have: a click, and nothing spent. */
  refused: boolean;
  /** The spot it would go on now, while she holds the trigger and the crosshair is on something. */
  targeting: Targeting | null;
  /** What her hand is held toward, while she holds it and as she plants it. */
  aim: Vec3 | null;
}

/** She holds none, and plants none. */
const NOTHING: HerPlanting = {
  held: null,
  planted: null,
  refused: false,
  targeting: null,
  aim: null,
};

/**
 * Her planting in a step. A press while the weapon may not fire (she reloads, it is coming up) is
 * refused at once; one let go of out of her reach or sight, or with her cap planted already, as she
 * lets go. The spot is worked out anew each step, so it follows her, and says all the while whether
 * letting go now would plant it.
 */
export function stepHerPlanting({
  scene,
  player,
  weapon,
  tuning,
  planted,
  held,
  trigger,
  able,
  enemies,
}: StepHerPlantingParams): HerPlanting {
  const { setup, input, dt } = scene;
  const step = stepPlanting(held, { trigger, able, dt });
  if (step.held === null && !step.letGo) {
    return trigger.pressed && !able ? { ...NOTHING, refused: true } : NOTHING;
  }

  const { origin, direction } = input.aim;
  const spot = plantSpot({
    aim: input.aim,
    feet: player.position,
    reach: tuning.reach,
    level: setup.level,
    enemies,
  });
  const room = plantedBy(planted, ROCKET.player) < setup.character.carries.charges;
  const may = spot !== null && spot.within && room;
  const aim = spot?.at ?? add(origin, direction, SHOOTING.maxRange);
  if (step.letGo) {
    return { ...NOTHING, planted: may ? spot : null, refused: !may, aim };
  }

  return {
    ...NOTHING,
    held: step.held,
    aim,
    targeting: spot && {
      weapon,
      center: spot.at,
      radius: 0,
      charge: 0,
      lob: null,
      spot: { normal: spot.normal, may },
    },
  };
}
