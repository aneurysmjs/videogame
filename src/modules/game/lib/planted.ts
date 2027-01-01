import { type Enemy, enemyTargets, isUp } from '@/modules/game/lib/enemies';
import type { BlastTuning, Burst, Shooter } from '@/modules/game/lib/explosions';
import { castRay } from '@/modules/game/lib/hitscan';
import {
  type Ended,
  endFlight,
  type Fate,
  type InFlight,
  type Made,
} from '@/modules/game/lib/inFlight';
import type { Box, Level, Vec3 } from '@/modules/game/lib/level';
import { PLAYER_SIZE } from '@/modules/game/lib/physics';
import { clearLine, rayEntersBox } from '@/modules/game/lib/ray';
import { SHOOTING, type Trigger } from '@/modules/game/lib/shooting';
import { add, dot, length, lerp, sub, unit, UP } from '@/modules/game/lib/vec3';

/**
 * Charges planted by hand (her C4), as pure functions, beside the throw (`lib/throw.ts`): the
 * trigger held shows where one would go and whether it may (`plantSpot`), and letting go of it
 * plants it there (`stepPlanting`). Planted, it sticks to the level or to an enemy, which it
 * follows as it walks and turns; it is placed, attached, then armed (`plantPhase`), and only an
 * armed one bursts when she sets it off (`burstPlanted`). Her going down bursts every one of hers,
 * armed or not. Every other end takes it away with no burst: its enemy down, or its time run out.
 *
 * Exact on boxes, as `castRay` is: the physics engine's world is never asked, and nothing pushes
 * one. How long she has held the trigger is her weapon's record's (`WeaponState.charge`), as a
 * throw's is: a reload, a switch and her going down call it off as they do a throw.
 */

/** What makes a weapon one she plants, and how: the blast of its charge, and the rest of it. */
export interface PlantTuning extends BlastTuning {
  /** Metres from her eyes (`PLANT.eyes`) to the furthest spot she may plant one on. */
  reach: number;
  /** Seconds it is being placed, from the step she plants it: `placing`, then `attached`. */
  place: number;
  /** Seconds it takes to arm once attached: only then does she set it off. */
  arm: number;
  /** Seconds from being planted to being gone, with no burst; `null`: it lasts. Its file's alone. */
  expires: number | null;
}

/** What of a plant the editor changes (`Tuning.plants`, its rows `TUNING_FIELDS.plants`). */
export const PLANT_SETTINGS = [
  'reach',
  'place',
  'arm',
  'blastRadius',
  'blastDamage',
  'edgeDamage',
  'blastPush',
  'knockback',
] as const satisfies readonly (keyof PlantTuning)[];

export type PlantSettings = Pick<PlantTuning, (typeof PLANT_SETTINGS)[number]>;

/** Every plant as the editor changes it, by its weapon's id: only the weapons she plants. */
export type PlantSettingTunings = Record<string, PlantSettings>;

/** The settings the editor changes, of a plant. */
export function plantSettingsOf(plant: PlantTuning): PlantSettings {
  return Object.fromEntries(PLANT_SETTINGS.map((key) => [key, plant[key]])) as PlantSettings;
}

export const PLANT = {
  /** Metres over her feet that her reach and her sight are measured from. */
  eyes: PLAYER_SIZE.height * 0.9,
  /**
   * Metres off its surface that a charge sees and bursts from: on the very face, the block it is
   * stuck to would stand in the way of all of its blast.
   */
  proud: 0.06,
  /** Seconds under this are none: counted a step at a time, a phase would end a step late. */
  spent: 1e-6,
} as const;

/** It is stuck to the level: a block or the floor, which never move. */
export interface OnLevel {
  kind: 'level';
}

/** It is stuck to an enemy: a place on it, in the frame that stands and turns with it. */
export interface OnEnemy {
  kind: 'enemy';
  enemy: number;
  /** From its feet, as it would be with the enemy facing +z. */
  offset: Vec3;
  /** Its face's normal, turned likewise. */
  normal: Vec3;
}

export type PlantedOn = OnLevel | OnEnemy;

/**
 * Where a charge is in its life: `placing` for its `place` seconds, `attached` for its `arm`, then
 * `armed` for good. It does not go back.
 */
export type PlantPhase = 'placing' | 'attached' | 'armed';

/** A charge planted. */
export interface PlantedCharge extends Made {
  /** The weapon it is of: what its blast does, and how it looks. */
  weapon: string;
  /** Who planted it: a player's id (`playerId`). */
  by: Shooter;
  on: PlantedOn;
  /** Where it is now, on its surface, and that surface's normal there. */
  position: Vec3;
  normal: Vec3;
  phase: PlantPhase;
  /** Seconds since it was planted. */
  age: number;
}

/** The charges planted, everyone's, and the id the next one gets. */
export type PlantedCharges = InFlight<PlantedCharge>;

export const NO_PLANTED: PlantedCharges = { flying: [], nextId: 1 };

/** Where a charge `age` seconds old is in its life. */
export function plantPhase(age: number, { place, arm }: PlantPhaseParams): PlantPhase {
  if (age < place - PLANT.spent) {
    return 'placing';
  }

  return age < place + arm - PLANT.spent ? 'attached' : 'armed';
}

export type PlantPhaseParams = Pick<PlantTuning, 'place' | 'arm'>;

/** `v` turned about the vertical by `yaw`, as whoever faces `yaw` is (0 = +z). */
function turned(v: Vec3, yaw: number): Vec3 {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);

  // The 0 added keeps a -0 out of the state: JSON would not bring it back.
  return { x: v.x * cos + v.z * sin + 0, y: v.y, z: v.z * cos - v.x * sin + 0 };
}

/** The faces of a box, by the way each looks. */
const FACES = [
  { normal: { x: 1, y: 0, z: 0 }, from: ({ max }: Box, at: Vec3) => at.x - max.x },
  { normal: { x: -1, y: 0, z: 0 }, from: ({ min }: Box, at: Vec3) => min.x - at.x },
  { normal: { x: 0, y: 1, z: 0 }, from: ({ max }: Box, at: Vec3) => at.y - max.y },
  { normal: { x: 0, y: -1, z: 0 }, from: ({ min }: Box, at: Vec3) => min.y - at.y },
  { normal: { x: 0, y: 0, z: 1 }, from: ({ max }: Box, at: Vec3) => at.z - max.z },
  { normal: { x: 0, y: 0, z: -1 }, from: ({ min }: Box, at: Vec3) => min.z - at.z },
] as const;

/** The normal of the face of `box` that a ray going `direction` met at `at`: one it came toward. */
function faceMet(box: Box, at: Vec3, direction: Vec3): Vec3 {
  let normal: Vec3 = UP;
  let nearest = Infinity;
  for (const face of FACES) {
    const off = Math.abs(face.from(box, at));
    if (dot(face.normal, direction) < 0 && off < nearest) {
      nearest = off;
      ({ normal } = face);
    }
  }

  return normal;
}

/** Where a charge would go: on what, and whether she may plant it there. */
export interface PlantSpot {
  at: Vec3;
  normal: Vec3;
  on: PlantedOn;
  /** It is within her reach, and in her sight. */
  within: boolean;
}

/** The line through the crosshair, from the camera (`AimRay`). */
export interface PlantAim {
  origin: Vec3;
  /** A unit vector. */
  direction: Vec3;
  /** What is nearer than this is between the camera and her: never planted on. */
  near: number;
}

export interface PlantSpotParams {
  aim: PlantAim;
  /** Where she stands. */
  feet: Vec3;
  reach: number;
  level: Level;
  /** The enemies as they stand: one that is down is not there to plant on. */
  enemies: readonly Enemy[];
}

/**
 * The spot the crosshair is on: the first block face, floor or enemy its ray meets past her
 * (`castRay`), and whether that is within `reach` of her eyes and in their sight, no block between.
 * The camera sees over and round what she does not. `null`: the crosshair is on open sky.
 */
export function plantSpot({
  aim: { origin, direction, near },
  feet,
  reach,
  level: { blocks, halfExtent },
  enemies,
}: PlantSpotParams): PlantSpot | null {
  const targets = enemyTargets(enemies);
  const hit = castRay({ origin, direction, near, far: SHOOTING.maxRange, blocks, targets });
  if (!hit) {
    return null;
  }

  const { point: at, distance, target } = hit;
  const met =
    target === null
      ? blocks.find((block) => rayEntersBox(origin, direction, block) === distance)
      : targets.find(({ id }) => id === target);
  const normal = met ? faceMet(met, at, direction) : UP;
  const enemy = enemies.find(({ id }) => id === target);
  const eyes = add(feet, UP, PLANT.eyes);

  return {
    at,
    normal,
    on: enemy
      ? {
          kind: 'enemy',
          enemy: enemy.id,
          offset: turned(sub(at, enemy.position), -enemy.facing),
          normal: turned(normal, -enemy.facing),
        }
      : { kind: 'level' },
    within:
      length(sub(at, eyes)) <= reach &&
      Math.max(Math.abs(at.x), Math.abs(at.z)) <= halfExtent &&
      clearLine(eyes, add(at, normal, PLANT.proud), blocks),
  };
}

export interface StepPlantingParams {
  /** The trigger for this step: released while she is down. */
  trigger: Trigger;
  /** The weapon may fire now (its lifecycle's `canFire`). Not, and nothing is held. */
  able: boolean;
  dt: number;
}

/** What becomes of the charge in her hand in a step. */
export interface PlantingStep {
  /** Seconds she has held the trigger, seeing the spot; `null`: she holds none. */
  held: number | null;
  /** She let go of it in this step: it is planted, if it may be. */
  letGo: boolean;
}

/** Nothing held, and nothing planted. */
const NO_PLANTING: PlantingStep = { held: null, letGo: false };

/**
 * A plant held `before` seconds (`null`: none) one step on, as a throw is (`stepThrow`): it begins
 * on a press while the weapon may fire; held, she sees the spot; let go of (`Trigger.released`), it
 * is planted in that step; and the button taken away (Escape, another window) calls it off.
 */
export function stepPlanting(
  before: number | null,
  { trigger, able, dt }: StepPlantingParams,
): PlantingStep {
  if (!able || (before === null && !trigger.pressed)) {
    return NO_PLANTING;
  }
  if (trigger.released && !trigger.held) {
    return { held: null, letGo: true };
  }

  return trigger.held ? { held: before === null ? 0 : before + dt, letGo: false } : NO_PLANTING;
}

/** How many of the charges planted are `by`'s: what counts against a cap. */
export function plantedBy({ flying }: PlantedCharges, by: Shooter): number {
  return flying.reduce((count, charge) => count + Number(charge.by === by), 0);
}

export interface BurstPointParams {
  enemies: readonly Enemy[];
  blocks: readonly Box[];
}

/**
 * Where `charge` bursts: just off its surface. One on an enemy that has turned it into a wall
 * bursts at the enemy's middle, as high: inside the wall, its blast would see nobody.
 */
function burstPoint(
  { on, position, normal }: PlantedCharge,
  { enemies, blocks }: BurstPointParams,
): Vec3 {
  const at = add(position, normal, PLANT.proud);
  const enemy = on.kind === 'enemy' ? enemies.find(({ id }) => id === on.enemy) : undefined;
  if (!enemy) {
    return at;
  }
  const middle = { x: enemy.position.x, y: at.y, z: enemy.position.z };

  return clearLine(middle, at, blocks) ? at : middle;
}

/** `charge` where what it is stuck to has it now; `null`: its enemy is down, or gone. */
function followed(charge: PlantedCharge, enemies: readonly Enemy[]): PlantedCharge | null {
  const { on } = charge;
  if (on.kind === 'level') {
    return charge;
  }
  const enemy = enemies.find(({ id }) => id === on.enemy);

  return enemy && isUp(enemy)
    ? {
        ...charge,
        position: add(enemy.position, turned(on.offset, enemy.facing)),
        normal: turned(on.normal, enemy.facing),
      }
    : null;
}

export interface MovePlantedParams {
  /** Every weapon she plants as tuned now, by its id. */
  plants: Readonly<Record<string, PlantTuning>>;
  /** The enemies where they now stand. */
  enemies: readonly Enemy[];
  dt: number;
}

/**
 * The charges planted `dt` seconds on: each follows what it is stuck to and goes on through its
 * life; one whose enemy is down, whose time has run out or whose weapon is gone is gone, with no
 * burst. Once a step, whoever sets any off in it (`burstPlanted`). The very same charges when there
 * are none.
 */
export function movePlanted(
  planted: PlantedCharges,
  { plants, enemies, dt }: MovePlantedParams,
): PlantedCharges {
  if (planted.flying.length === 0) {
    return planted;
  }

  return endFlight(
    planted,
    planted.flying.map((before): Fate<PlantedCharge> => {
      const { id, weapon } = before;
      const tuning = plants[weapon];
      const now = followed(before, enemies);
      const age = before.age + dt;
      if (!tuning || !now || (tuning.expires !== null && age >= tuning.expires - PLANT.spent)) {
        return { kind: 'gone', id };
      }

      return { kind: 'flies', projectile: { ...now, age, phase: plantPhase(age, tuning) } };
    }),
  ).state;
}

export interface BurstPlantedParams extends BurstPointParams {
  /** Whose burst. */
  by: Shooter;
  /** Only those armed: she set them off. Else all of them, armed or not: she is down. */
  armedOnly: boolean;
}

/**
 * The charges `by` planted burst where they are, each once (`endFlight`): the armed ones, or every
 * one. The very same charges when none does.
 */
export function burstPlanted(
  planted: PlantedCharges,
  { by, armedOnly, enemies, blocks }: BurstPlantedParams,
): Ended<PlantedCharge> {
  const goes = (charge: PlantedCharge) =>
    charge.by === by && (!armedOnly || charge.phase === 'armed');
  if (!planted.flying.some(goes)) {
    return { state: planted, bursts: [], ended: [] };
  }

  return endFlight(
    planted,
    planted.flying.map((charge): Fate<PlantedCharge> => {
      if (!goes(charge)) {
        return { kind: 'flies', projectile: charge };
      }
      const { id, weapon } = charge;
      const burst: Burst = {
        id,
        at: burstPoint(charge, { enemies, blocks }),
        weapon,
        by,
        // Its blast is all it does: it struck nobody.
        struck: null,
      };

      return { kind: 'bursts', id, burst };
    }),
  );
}

/**
 * The charges still planted once a step's hurts have landed: not those on an enemy that is down,
 * which do not burst. The very same charges when none is lost.
 */
export function leftPlanted(planted: PlantedCharges, enemies: readonly Enemy[]): PlantedCharges {
  const left = planted.flying.filter(
    ({ on }) =>
      on.kind === 'level' || enemies.some((enemy) => enemy.id === on.enemy && isUp(enemy)),
  );

  return left.length === planted.flying.length ? planted : { ...planted, flying: left };
}

export interface PlantedBetweenParams {
  /** As the last step left them, and as it began. */
  now: readonly PlantedCharge[];
  before: readonly PlantedCharge[];
  /** How far the frame is from `before` (0) to `now` (1). */
  alpha: number;
}

/** The charges where a frame draws them: between the last two steps, as whoever they are on is. */
export function plantedBetween({ now, before, alpha }: PlantedBetweenParams): PlantedCharge[] {
  return now.map((charge) => {
    const was = before.find(({ id }) => id === charge.id);

    return was && charge.on.kind === 'enemy'
      ? {
          ...charge,
          position: lerp(was.position, charge.position, alpha),
          normal: unit(lerp(was.normal, charge.normal, alpha)) ?? charge.normal,
        }
      : charge;
  });
}
