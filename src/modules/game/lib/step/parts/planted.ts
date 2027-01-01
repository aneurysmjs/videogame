import type { Enemy } from '@/modules/game/lib/enemies';
import type { Burst } from '@/modules/game/lib/explosions';
import type { Vec3 } from '@/modules/game/lib/level';
import type { PlayerState } from '@/modules/game/lib/physics';
import {
  burstPlanted,
  movePlanted,
  plantedBy,
  type PlantedCharges,
  plantSpot,
  type PlantSpot,
  type PlantTuning,
  stepPlanting,
} from '@/modules/game/lib/planted';
import type { Targeting } from '@/modules/game/lib/salvo';
import { SHOOTING, type Trigger } from '@/modules/game/lib/shooting';
import {
  type HerScene,
  sounded,
  type StepLog,
  type StepScene,
} from '@/modules/game/lib/step/parts/scene';
import { add } from '@/modules/game/lib/vec3';

/**
 * The charges she plants, in a step (`lib/game.ts`, part 4): those planted already, which go
 * on once a step (`moveHerCharges`) and which each F sets off (`setOffCharges`), then the one in her
 * hand, planted where the crosshair is as she lets go of the trigger (`stepHerPlanting`, from
 * `lib/step/parts/weapon.ts`). The rules are
 * `lib/planted.ts`'s.
 */

/** What of a step the charges planted already read: no input, since they go on without one. */
type ChargesScene = Pick<StepScene, 'setup' | 'armoury' | 'log' | 'me'>;

export interface MoveHerChargesParams {
  scene: ChargesScene & Pick<StepScene, 'dt' | 'alive'>;
  /** The enemies where they now stand. */
  enemies: readonly Enemy[];
}

/** The charges after some of hers went off, and the bursts. */
export interface HerCharges {
  planted: PlantedCharges;
  bursts: readonly Burst[];
}

/** No burst: the one list for every step in which none was. */
const NO_BURSTS: readonly Burst[] = Object.freeze([]);

/**
 * The charges planted, a step on (`movePlanted`): once a step, whatever she asks of it. Once she is
 * down all of hers burst, armed or not, in the step after the one that felled her.
 */
export function moveHerCharges(
  before: PlantedCharges,
  { scene: { setup, dt, alive, armoury, me }, enemies }: MoveHerChargesParams,
): HerCharges {
  if (before.flying.length === 0) {
    return { planted: before, bursts: NO_BURSTS };
  }

  const moved = movePlanted(before, { plants: armoury.plants, enemies, dt });
  if (alive) {
    return { planted: moved, bursts: NO_BURSTS };
  }
  const { state: planted, bursts } = burstPlanted(moved, {
    by: me,
    armedOnly: false,
    enemies,
    blocks: setup.level.blocks,
  });

  return { planted, bursts };
}

export interface HearArmedParams {
  /** The charges as the step began, and as it has them now. */
  before: PlantedCharges;
  planted: PlantedCharges;
}

/**
 * The charges that armed in the step are heard, each where it is: those of `planted` armed now that
 * were not in `before`. One that armed and went off at once is not among them.
 */
export function hearArmed(log: StepLog, { before, planted }: HearArmedParams): void {
  if (planted.flying.length === 0) {
    return;
  }
  const armed = new Set(before.flying.filter(({ phase }) => phase === 'armed').map(({ id }) => id));
  for (const { id, phase, position } of planted.flying) {
    if (phase === 'armed' && !armed.has(id)) {
      sounded(log, 'plantArmed', position);
    }
  }
}

export interface SetOffParams {
  scene: ChargesScene;
  /** The enemies where they now stand. */
  enemies: readonly Enemy[];
}

/** F: every armed charge of hers bursts, whatever she holds (`burstPlanted`). */
export function setOffCharges(
  planted: PlantedCharges,
  { scene: { setup, me }, enemies }: SetOffParams,
): HerCharges {
  const { state, bursts } = burstPlanted(planted, {
    by: me,
    armedOnly: true,
    enemies,
    blocks: setup.level.blocks,
  });

  return { planted: state, bursts };
}

export interface StepHerPlantingParams {
  scene: HerScene;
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
  const { setup, input, dt, me } = scene;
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
  const room = plantedBy(planted, me) < setup.character.carries.charges;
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
