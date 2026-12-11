import type { Enemy } from '@/modules/game/lib/enemies';
import type { Vec3 } from '@/modules/game/lib/level';
import type { Fields } from '@/modules/game/lib/tuning';
import { add, lerp, sub, unit, ZERO } from '@/modules/game/lib/vec3';

/**
 * Where a character holds its weapon, and so where its shots leave from. Pure geometry: the rules
 * (`lib/shooting.ts`, `lib/enemies.ts`) take the muzzle from here, and the engine draws the weapon
 * in the very same place (`engine/hold.ts`), so a shot always leaves the muzzle that is drawn.
 *
 * A weapon is held at one end, the `pivot` (against the shoulder), and turns about it toward what
 * it aims at; the muzzle is its other end. The pivot has a fixed place on its holder: so far to
 * its right, so high above its feet, so far in front.
 */

/** How a character holds its weapon, in metres. */
export interface Hold {
  /** The end it is held by, and turns about: to the holder's right of its middle. */
  side: number;
  /** Above its feet. */
  height: number;
  /** In front of its middle. */
  forward: number;
  /** From there to the muzzle. */
  length: number;
}

/**
 * How one character's weapon looks, and where on it the hands go: data, from its definition
 * (`content/`), drawn by `engine/weapon.ts`.
 */
export interface WeaponDesign {
  /** Its body, and the strip that glows on it: the colour of its shots. */
  body: string;
  accent: string;
  /** How thick it is: 1 is slim. */
  bulk: number;
  /** Where the right hand grips it and the left hand steadies it: metres from the held end. */
  grip: number;
  support: number;
}

/** What of a weapon's look the workbench fits to its holder's hands: its size and where they go. */
export type WeaponFit = Pick<WeaponDesign, 'bulk' | 'grip' | 'support'>;

/**
 * What a hold may be, one row a number: the workbench's sliders are drawn from it and the content
 * schema (`infra/content.schema.ts`) is built from it, so the two can't disagree. An enemy's
 * `height` is not its to change: it is at its eye, where the rules look for its line of fire
 * (`contentProblems`).
 */
export const HOLD_FIELDS: Fields<Hold> = [
  {
    key: 'side',
    label: 'To the side',
    hint: 'How far to the right of the middle the weapon is held (against the shoulder).',
    min: -0.4,
    max: 0.4,
    step: 0.01,
    unit: 'm',
  },
  {
    key: 'height',
    label: 'Height',
    hint: 'How high it is held, above the feet. Shots leave from up here, so keep it over a barricade.',
    min: 0.5,
    max: 2.2,
    step: 0.01,
    unit: 'm',
  },
  {
    key: 'forward',
    label: 'Forward',
    hint: 'How far in front of the middle it is held.',
    min: -0.3,
    max: 0.5,
    step: 0.01,
    unit: 'm',
  },
  {
    key: 'length',
    label: 'Length',
    hint: 'From where it is held to the muzzle, where every shot leaves.',
    min: 0.2,
    max: 1.2,
    step: 0.01,
    unit: 'm',
  },
];

/** What a weapon's look may be, as `HOLD_FIELDS` is for the hold. Its colours are not fitted. */
export const WEAPON_FIELDS: Fields<WeaponFit> = [
  {
    key: 'bulk',
    label: 'Bulk',
    hint: 'How thick it is drawn: 1 is slim.',
    min: 0.5,
    max: 2,
    step: 0.05,
    unit: '×',
  },
  {
    key: 'grip',
    label: 'Grip',
    hint: 'Where the right hand holds it, from the held end.',
    min: 0,
    max: 0.6,
    step: 0.01,
    unit: 'm',
  },
  {
    key: 'support',
    label: 'Support',
    hint: 'Where the left hand steadies it: past the grip, short of the muzzle.',
    min: 0.05,
    max: 1,
    step: 0.01,
    unit: 'm',
  },
];

/** A weapon as it is held: where its held end is, and which way it points (length 1). */
export interface WeaponPose {
  pivot: Vec3;
  direction: Vec3;
}

/** The way a character facing `facing` looks (a yaw: 0 is +z), over the floor. */
function forwardOf(facing: number): Vec3 {
  return { x: Math.sin(facing), y: 0, z: Math.cos(facing) };
}

/** Its right-hand side. */
function rightOf(facing: number): Vec3 {
  return { x: -Math.cos(facing), y: 0, z: Math.sin(facing) };
}

interface PivotOfParams {
  feet: Vec3;
  facing: number;
  hold: Hold;
}

/** Where a holder standing at `feet` and facing `facing` has the held end of its weapon. */
function pivotOf({ feet, facing, hold }: PivotOfParams): Vec3 {
  const beside = add(feet, rightOf(facing), hold.side);
  const ahead = add(beside, forwardOf(facing), hold.forward);

  return { x: ahead.x, y: ahead.y + hold.height, z: ahead.z };
}

export interface AimWeaponParams extends PivotOfParams {
  target: Vec3;
}

/**
 * The weapon of a holder standing at `feet` and facing `facing`, aimed at `target`: held where the
 * hold says, pointing from there straight at the target (level ahead, should the target be right
 * on the pivot).
 */
export function aimWeapon({ feet, facing, target, hold }: AimWeaponParams): WeaponPose {
  const pivot = pivotOf({ feet, facing, hold });

  return { pivot, direction: unit(sub(target, pivot)) ?? forwardOf(facing) };
}

/** Where a weapon held like `pose` has its muzzle: where its shots leave from. */
export function muzzleOf(pose: WeaponPose, hold: Hold): Vec3 {
  return add(pose.pivot, pose.direction, hold.length);
}

/** How a weapon is carried while there is nothing to aim at: how far its muzzle is let down, and
 *  turned in across the body (radians). */
export interface Carry {
  drop: number;
  across: number;
}

/**
 * How a weapon is carried: `lowered` with nothing going on, `ready` when there may be (an enemy
 * searching), `aimed` at a target. View only: the rules never ask.
 */
export type Stance = 'lowered' | 'ready' | 'aimed';

export const WEAPON = {
  /** The muzzle well down and across the body: a patrol, the player between fights. */
  lowered: { drop: 0.62, across: 0.3 },
  /** Nearly up: looking for someone. */
  ready: { drop: 0.22, across: 0.12 },
  /**
   * A weapon is only aimed at what is in front: this far to either side of where its holder
   * faces (radians). Past that it points as far round as this, and the body has to turn.
   */
  aimTurn: 1.25,
  /** Seconds the player's weapon stays up after the last shot, before it is lowered. */
  aimHold: 0.9,
  /** Seconds to bring a weapon up, to let it down, and for a fallen holder's arms to let go. */
  raise: 0.07,
  lower: 0.28,
  release: 0.2,
  /** Seconds a muzzle flash lasts. */
  flash: 0.06,
} as const satisfies Record<string, Carry | number>;

/**
 * A weapon carried, not aimed, in its holder's own frame (feet at the origin, facing +z, its right
 * at -x): held where the hold says, the muzzle let down by `drop` and turned in by `across`.
 */
export function carryWeapon(hold: Hold, { drop, across }: Carry): WeaponPose {
  return {
    pivot: pivotOf({ feet: ZERO, facing: 0, hold }),
    direction: {
      x: Math.sin(across) * Math.cos(drop),
      y: -Math.sin(drop),
      z: Math.cos(across) * Math.cos(drop),
    },
  };
}

export interface HoldWeaponParams {
  hold: Hold;
  stance: Stance;
  target: Vec3 | null;
  swings?: boolean;
}

/**
 * How a holder has its weapon, in its own frame (as `carryWeapon`): carried as its `stance` says,
 * or aimed at `target` (a point in that frame) when the stance is `aimed` and there is one. A
 * target too far round to either side (`WEAPON.aimTurn`) is aimed at as far round as that.
 *
 * `swings` is for a holder whose rules put the weapon in front of wherever it aims, not of
 * wherever it faces (the player, who turns to face the shot afterwards): the held end comes round
 * with the aim.
 */
export function holdWeapon({ hold, stance, target, swings = false }: HoldWeaponParams): WeaponPose {
  if (stance !== 'aimed') {
    return carryWeapon(hold, WEAPON[stance]);
  }

  if (!target) {
    return carryWeapon(hold, { drop: 0, across: 0 });
  }

  const turn = Math.atan2(target.x, target.z);
  const within = Math.max(-WEAPON.aimTurn, Math.min(WEAPON.aimTurn, turn));
  const facing = swings ? within : 0;
  const pose = aimWeapon({ feet: ZERO, facing, target, hold });

  if (within === turn) {
    return pose;
  }

  // Too far round: as far as it goes, at the height the target is at.
  const flat = Math.hypot(pose.direction.x, pose.direction.z);

  return {
    pivot: pose.pivot,
    direction: {
      x: Math.sin(within) * flat,
      y: pose.direction.y,
      z: Math.cos(within) * flat,
    },
  };
}

/**
 * How an enemy carries its weapon: up and on the player while it fights, nearly up while it
 * searches, let down on patrol.
 */
export function enemyStance({ mood }: Pick<Enemy, 'mood'>): Stance {
  return mood === 'chase' ? 'aimed' : mood === 'search' ? 'ready' : 'lowered';
}

/**
 * `from` moved toward `to`: all the way at `share` 1. The direction turns the short way and
 * stays of length 1.
 */
export function easePose(from: WeaponPose, to: WeaponPose, share: number): WeaponPose {
  const t = Math.max(0, Math.min(1, share));

  if (t === 0 || t === 1) {
    return t === 0 ? from : to;
  }

  return {
    pivot: lerp(from.pivot, to.pivot, t),
    direction: unit(lerp(from.direction, to.direction, t)) ?? to.direction,
  };
}
