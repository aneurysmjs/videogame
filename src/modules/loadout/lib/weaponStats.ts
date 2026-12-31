import { intervalOf } from '@/modules/game/lib/fire';
import { switchTimes } from '@/modules/game/lib/inventory';
import {
  firesShots,
  type TunedWeapon,
  weaponBlast,
  weaponCategory,
} from '@/modules/game/lib/weaponRegistry';
import type { StatFields } from '@/modules/loadout/lib/catalog';

/**
 * A weapon's numbers as the loadout screen shows them: read from the parts the rules play
 * (`tunedWeapon`: its file with the tuning over it), never from a second reading of its file, so
 * a weapon retuned shows its new numbers. A weapon has the numbers its parts give: a launcher no
 * shot damage, a laser no damage at all (it cuts).
 */
export interface WeaponStats {
  /** What a shot takes off whoever it hits (hitscan and shots that fly). */
  damage: number;
  /** What a blast takes off at its centre (rockets, grenades, planted charges). */
  blastDamage: number;
  /**
   * What a square hit adds to the blast (rockets, grenades): not one that only its fuse
   * sets off, nor a planted charge.
   */
  directHit: number;
  /** How far a blast reaches, in metres. */
  blastRadius: number;
  /** Pieces of shrapnel a burst throws out, and what each takes off whoever it meets first. */
  shrapnel: number;
  shrapnelDamage: number;
  /** Seconds from its leaving her hand to its burst: one that only its fuse sets off. */
  fuse: number;
  /** Seconds from planting a charge to its being armed: placed, then armed. */
  armTime: number;
  /** Grenades a salvo sends. */
  salvo: number;
  /**
   * Shots a minute at most: for a weapon fired a press or a hold at a time (not a salvo, a beam,
   * a planted charge).
   */
  fireRate: number;
  /** Seconds its charge takes to fill, held, before it fires by itself (a weapon's own charge). */
  chargeTime: number;
  /**
   * What its shots take off a second, held on a target, reloads included
   * (`sustainedDamage`): shots only.
   */
  sustainedDamage: number;
  /** How fast its shots fly, in m/s (shots that fly, not hitscan). */
  shotSpeed: number;
  /**
   * How far it reaches, in metres: a hitscan's range, a rocket's, a salvo's furthest,
   * how far she plants.
   */
  range: number;
  /** Rounds a magazine holds. */
  magazine: number;
  /** Spare rounds to reload from, where they run out. */
  spare: number;
  /** Seconds to reload it. */
  reload: number;
  /** Seconds it fires from cold before it overheats. */
  overheatsAfter: number;
  /** Seconds it takes to cool once overheated. */
  coolsIn: number;
  /** Seconds it takes to come up once the weapon before is away. */
  switchTime: number;
}

export type WeaponStat = keyof WeaponStats;

/**
 * The weapons' stat table: a row for each number, in the order shown, as `TUNING_FIELDS` has the
 * editor's. Its labels are player text (`src/locales/`, `loadout.stat.*`).
 */
export const WEAPON_STATS: StatFields<WeaponStats> = [
  { key: 'damage', label: 'loadout.stat.damage', unit: null, digits: 0 },
  { key: 'blastDamage', label: 'loadout.stat.blast_damage', unit: null, digits: 0 },
  { key: 'directHit', label: 'loadout.stat.direct_hit', unit: null, digits: 0 },
  { key: 'blastRadius', label: 'loadout.stat.blast_radius', unit: 'loadout.unit.m', digits: 1 },
  { key: 'shrapnel', label: 'loadout.stat.shrapnel', unit: null, digits: 0 },
  { key: 'shrapnelDamage', label: 'loadout.stat.shrapnel_damage', unit: null, digits: 0 },
  { key: 'fuse', label: 'loadout.stat.fuse', unit: 'loadout.unit.s', digits: 1 },
  { key: 'armTime', label: 'loadout.stat.arm_time', unit: 'loadout.unit.s', digits: 1 },
  { key: 'salvo', label: 'loadout.stat.salvo', unit: null, digits: 0 },
  { key: 'fireRate', label: 'loadout.stat.fire_rate', unit: 'loadout.unit.per_minute', digits: 0 },
  { key: 'chargeTime', label: 'loadout.stat.charge_time', unit: 'loadout.unit.s', digits: 1 },
  { key: 'sustainedDamage', label: 'loadout.stat.sustained_damage', unit: null, digits: 0 },
  { key: 'shotSpeed', label: 'loadout.stat.shot_speed', unit: 'loadout.unit.m_per_s', digits: 0 },
  { key: 'range', label: 'loadout.stat.range', unit: 'loadout.unit.m', digits: 0 },
  { key: 'magazine', label: 'loadout.stat.magazine', unit: null, digits: 0 },
  { key: 'spare', label: 'loadout.stat.spare', unit: null, digits: 0 },
  { key: 'reload', label: 'loadout.stat.reload', unit: 'loadout.unit.s', digits: 1 },
  {
    key: 'overheatsAfter',
    label: 'loadout.stat.overheats_after',
    unit: 'loadout.unit.s',
    digits: 1,
  },
  { key: 'coolsIn', label: 'loadout.stat.cools_in', unit: 'loadout.unit.s', digits: 1 },
  { key: 'switchTime', label: 'loadout.stat.switch_time', unit: 'loadout.unit.s', digits: 2 },
];

/** The modes fired a press or a hold at a time, whose rate is shots a minute. */
const SHOT_MODES: ReadonlySet<string> = new Set(['single', 'automatic', 'burst']);

/**
 * What `weapon`'s shots take off a second, held on a target, reloads included: its damage over the
 * time a magazine takes to empty and fill again (its rounds a fire interval apart, `intervalOf`,
 * then its reload, which begins as the last round leaves; the next shot waits for both its reload
 * and its interval). Without a magazine, a shot every interval. `null` for a weapon that fires no
 * shots, or not at a rate (a salvo, a beam, a shot fired once its charge is full).
 */
export function sustainedDamage(weapon: TunedWeapon): number | null {
  if (!firesShots(weaponCategory(weapon)) || !SHOT_MODES.has(weapon.fire.mode)) {
    return null;
  }
  const interval = intervalOf(weapon.fire);
  const { damage } = weapon.tuning;
  if (!weapon.magazine) {
    return damage / interval;
  }
  const { rounds, reload } = weapon.magazine;

  return (damage * rounds) / ((rounds - 1) * interval + Math.max(interval, reload));
}

/** Every number of a weapon's, or `null` (or missing) for one it has not. */
type MaybeStats = { [K in WeaponStat]: number | null | undefined };

/** Each number of `stats` that is there, dropping those that are not. */
function present(stats: MaybeStats): Partial<WeaponStats> {
  return Object.fromEntries(
    Object.entries(stats).filter(([, value]) => value !== null && value !== undefined),
  ) as Partial<WeaponStats>;
}

/** `weapon`'s numbers (`WeaponStats`), each it has: a part it lacks gives none. */
export function weaponStats(weapon: TunedWeapon): Partial<WeaponStats> {
  const category = weaponCategory(weapon);
  const shots = firesShots(category);
  const blast = weaponBlast(weapon);
  const { plant } = weapon;
  // Only its fuse sets it off: it bounces off whoever it hits, so it never strikes square.
  const timed = weapon.grenade?.detonation === 'timed';

  return present({
    damage: shots ? weapon.tuning.damage : null,
    blastDamage: blast?.blastDamage,
    directHit: blast && !timed && !plant ? weapon.tuning.damage : null,
    blastRadius: blast?.blastRadius,
    shrapnel: weapon.shrapnel?.count,
    shrapnelDamage: weapon.shrapnel?.damage,
    fuse: timed ? weapon.grenade?.fuse : null,
    armTime: plant && plant.place + plant.arm,
    salvo: weapon.salvo?.count,
    fireRate: !plant && SHOT_MODES.has(weapon.fire.mode) ? weapon.fire.rate : null,
    chargeTime: weapon.charge?.duration,
    sustainedDamage: sustainedDamage(weapon),
    shotSpeed: category === 'shots' ? weapon.tuning.speed : null,
    range:
      weapon.hitscan?.range ?? weapon.launcher?.range ?? weapon.salvo?.maxRange ?? plant?.reach,
    magazine: weapon.magazine?.rounds,
    spare: weapon.magazine?.reserve,
    reload: weapon.magazine?.reload,
    overheatsAfter: weapon.heat?.beam,
    coolsIn: weapon.heat?.cool,
    switchTime: weapon.switch ? switchTimes(weapon.switch).equip : null,
  });
}
