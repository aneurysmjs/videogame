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

/**
 * Where on its holder a character holds the end of its weapon, in metres: its definition's
 * `hold`. Which weapon, and so how long it is to the muzzle, is the weapon's (`WeaponPoints`).
 */
export interface HoldPlace {
  /** The end it is held by, and turns about: to the holder's right of its middle. */
  side: number;
  /** Above its feet. */
  height: number;
  /** In front of its middle. */
  forward: number;
}

/**
 * How a character holds the weapon it carries, in metres, as the rules and the views take it:
 * where its held end is (`HoldPlace`, the character's) and how far from there its muzzle is (the
 * weapon's `points.muzzle`). Made by `weaponHold`.
 */
export interface Hold extends HoldPlace {
  /** From there to the muzzle. */
  length: number;
}

/**
 * The shapes a weapon is drawn in from primitives: a rifle (a stock, a receiver, a barrel), a tube
 * on the shoulder with a sight on its side (a launcher), a ball in the hand (a grenade thrown), or
 * a slab in it (a charge planted).
 */
export const WEAPON_FORMS = ['rifle', 'tube', 'ball', 'slab'] as const;
export type WeaponForm = (typeof WEAPON_FORMS)[number];

/**
 * How a weapon looks when it is drawn from primitives (`engine/weapon.ts`): data, from its
 * definition (`content/weapons/`).
 */
export interface WeaponLook {
  /** Its body, and the strip that glows on it: the colour of its shots. */
  body: string;
  accent: string;
  /** How thick it is: 1 is slim. */
  bulk: number;
  /** Its shape: a rifle without one. */
  form?: WeaponForm;
}

/**
 * The three places on a weapon its holder needs, in metres from its held end along it: where
 * the right hand grips it, where the left hand steadies it, and the muzzle, where every shot
 * leaves.
 */
export interface WeaponPoints {
  grip: number;
  support: number;
  muzzle: number;
}

/** How one weapon is drawn: its look, and where on it the hands go (`designOf`). */
export interface WeaponDesign extends WeaponLook {
  /** Where the right hand grips it and the left hand steadies it: metres from the held end. */
  grip: number;
  support: number;
}

/** What of a weapon the workbench fits to its holder's hands: its size and its three points. */
export interface WeaponFit extends WeaponPoints {
  bulk: number;
}

/**
 * What a weapon's shots do, whoever fires them: how fast they fly, and the health one takes off
 * whoever it hits (health is in points for everyone: `lib/damage.ts`). An enemy's shot takes its
 * type's share of the damage off her (`EnemyTuning.damageShare`), so a weapon she carries too can
 * hurt her less than it hurts them. The editor changes these (`Tuning.weapons`); their defaults
 * are each definition's `tuning`.
 */
export interface WeaponTuning {
  /**
   * Metres a second. For a hitscan gun (`WeaponDefinition.hitscan`) her shots do not fly: it is
   * how fast an enemy's do when one carries it, and read by nothing otherwise.
   */
  speed: number;
  /** Health one shot takes off whoever it hits. */
  damage: number;
}

/** Each weapon's tuning, by its id: what the editor changes (`Tuning.weapons`). */
export type WeaponTunings = Record<string, WeaponTuning>;

/** How a holder holds a weapon with these `points` at `place`: the place, and its muzzle. */
export function weaponHold(place: HoldPlace, points: WeaponPoints): Hold {
  return { side: place.side, height: place.height, forward: place.forward, length: points.muzzle };
}

/** A weapon's look, with where the hands go on it: what `engine/weapon.ts` draws. */
export function designOf(look: WeaponLook, points: WeaponPoints): WeaponDesign {
  return {
    body: look.body,
    accent: look.accent,
    bulk: look.bulk,
    ...(look.form ? { form: look.form } : {}),
    grip: points.grip,
    support: points.support,
  };
}

/**
 * Where a weapon may be held, one row a number: the workbench's sliders are drawn from it and the
 * content schema (`infra/content.schema.ts`) is built from it, so the two can't disagree. Each
 * label and hint is a key of the studio's text (`src/modules/studio/locales/`), shown by
 * `SettingSlider`: only an admin's page carries it. An enemy's `height` is not its to change: it is at its eye, where the rules look for its line of
 * fire (`contentProblems`).
 */
export const HOLD_FIELDS: Fields<HoldPlace> = [
  {
    key: 'side',
    label: 'weapon.hold.side.label',
    hint: 'weapon.hold.side.hint',
    min: -0.4,
    max: 0.4,
    step: 0.01,
    unit: 'm',
  },
  {
    key: 'height',
    label: 'weapon.hold.height.label',
    hint: 'weapon.hold.height.hint',
    min: 0.5,
    max: 2.2,
    step: 0.01,
    unit: 'm',
  },
  {
    key: 'forward',
    label: 'weapon.hold.forward.label',
    hint: 'weapon.hold.forward.hint',
    min: -0.3,
    max: 0.5,
    step: 0.01,
    unit: 'm',
  },
];

/** How thick a weapon is drawn: the one number of its look that is fitted (not its colours). */
export const BULK_FIELDS: Fields<Pick<WeaponLook, 'bulk'>> = [
  {
    key: 'bulk',
    label: 'weapon.design.bulk.label',
    hint: 'weapon.design.bulk.hint',
    min: 0.5,
    max: 2,
    step: 0.05,
    unit: '×',
  },
];

/** A weapon's three points, as `HOLD_FIELDS` is for the hold. */
export const POINT_FIELDS: Fields<WeaponPoints> = [
  {
    key: 'grip',
    label: 'weapon.design.grip.label',
    hint: 'weapon.design.grip.hint',
    min: 0,
    max: 0.6,
    step: 0.01,
    unit: 'm',
  },
  {
    key: 'support',
    label: 'weapon.design.support.label',
    hint: 'weapon.design.support.hint',
    min: 0.05,
    max: 1,
    step: 0.01,
    unit: 'm',
  },
  {
    key: 'muzzle',
    label: 'weapon.design.muzzle.label',
    hint: 'weapon.design.muzzle.hint',
    min: 0.2,
    max: 1.2,
    step: 0.01,
    unit: 'm',
  },
];

/** Everything of a weapon the workbench fits: its bulk, then its three points. */
export const WEAPON_FIELDS: Fields<WeaponFit> = [...BULK_FIELDS, ...POINT_FIELDS];

/** The colour each of a weapon's points is marked in where they are shown (the Fit tab). */
export const POINT_MARKS: Record<keyof WeaponPoints, string> = {
  grip: '#2f9bff',
  support: '#2fd67a',
  muzzle: '#ffb020',
};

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
  /** Reloading: the muzzle well down and turned right in across the body, the breech up to her. */
  reloading: { drop: 0.8, across: 0.75 },
  /**
   * Away, in a switch (`stowPose`): the muzzle straight down at her side, where one weapon is let go
   * of and the next taken up.
   */
  stowed: { drop: 1.3, across: -0.2 },
} as const satisfies Record<string, Carry | number>;

/** 0 below `from`, 1 above `to`, easing in and out between. */
function smooth(value: number, from: number, to: number): number {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));

  return t * t * (3 - 2 * t);
}

/**
 * The reload as it is drawn, `share` of the way through it (`reloadShare`, `lib/magazine.ts`;
 * `null` while not reloading). Drawing only: nothing fires while a magazine reloads, so the
 * weapon is let down without moving where a shot would leave from.
 */
export interface ReloadPose {
  /** How far toward its reloading carry (`WEAPON.reloading`) the weapon is: 0 held as it was. */
  lowered: number;
  /** How far the left hand has gone from the handguard back to the breech, to load it. */
  loading: number;
}

export const NOT_RELOADING: ReloadPose = { lowered: 0, loading: 0 };

export interface StowPoseParams {
  hold: Hold;
  /** How far up the weapon is in a switch (`lib/inventory.ts`): 1 up, 0 away. */
  up: number;
}

/**
 * A weapon held like `pose`, drawn `up` of the way up in a switch: eased from its stowed carry
 * (`WEAPON.stowed`, muzzle down at her side) at 0 to `pose` at 1. Drawing only, over the pose and
 * never kept in it: up, it is where the rules have it. Nothing fires in a switch, so nothing leaves
 * from where it is drawn then.
 */
export function stowPose(pose: WeaponPose, { hold, up }: StowPoseParams): WeaponPose {
  return up >= 1 ? pose : easePose(pose, carryWeapon(hold, WEAPON.stowed), smooth(1 - up, 0, 1));
}

/**
 * How a reload `share` of the way through is drawn: the weapon let down over its first sixth and
 * brought back up over its last, the left hand back at the breech between, pushing a round in
 * twice.
 */
export function reloadPose(share: number | null): ReloadPose {
  if (share === null) {
    return NOT_RELOADING;
  }

  const lowered = Math.min(smooth(share, 0, 0.16), 1 - smooth(share, 0.82, 1));
  const there = Math.min(smooth(share, 0.12, 0.3), 1 - smooth(share, 0.7, 0.86));
  // Two pushes while it is there: in, and out a little.
  const push = 0.85 + 0.15 * Math.cos(((share - 0.3) / 0.4) * Math.PI * 4);

  return { lowered, loading: there * (share > 0.3 && share < 0.7 ? push : 1) };
}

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
