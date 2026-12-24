import { type DroneKind, type DroneTuning, settingsReadBy } from '@/modules/game/lib/drones';
import type { StatFields } from '@/modules/loadout/lib/catalog';

/**
 * A type of drone's numbers as the loadout screen shows them: read from the type as the rules take
 * it (`DroneKind`, from `droneKindsOf`: its file with the tuning over it, and its weapon as tuned),
 * never from a second reading of its file, so a type retuned (an admin's draft) shows its new
 * numbers. A type has the numbers its parts give: its weapon's, when it carries one, and the
 * settings its capabilities read (`settingsReadBy`), so the Medic shows its repair alone, and the
 * Interceptor what it stops.
 */
export interface DroneStats {
  /** What its weapon's shots take off whoever they hit. */
  damage: number;
  /** Its weapon's shots a minute at most. */
  fireRate: number;
  /** How fast its weapon's shots fly, in m/s. */
  shotSpeed: number;
  /** How near an enemy must be for it to shoot, in metres (a targeting that reads `range`). */
  range: number;
  /** Points of her health a second it gives back while she is hurt (an ability that repairs). */
  repairRate: number;
  /** How near her it repairs, in metres. */
  repairRange: number;
  /** How near it what is fired at her must come for it to stop it, in metres (an interceptor). */
  interceptRange: number;
  /** How many shots in flight it stops before it is out (a `bullets` interceptor). */
  bulletAmmo: number;
  /** Seconds it takes to get one of them back. */
  bulletRecharge: number;
  /** How many rockets and grenades it stops before it is out (a `projectiles` interceptor). */
  projectileAmmo: number;
  /** Seconds it takes to get one of them back. */
  projectileRecharge: number;
}

export type DroneStat = keyof DroneStats;

/**
 * The drones' stat table: a row for each number, in the order shown, as `WEAPON_STATS` has the
 * weapons'. Its labels are player text (`src/locales/`, `loadout.stat.*`), the weapons' where a
 * number is the same thing. Digits follow the editor's steps: a range moves by 1 m, a repair by
 * halves.
 */
export const DRONE_STATS: StatFields<DroneStats> = [
  { key: 'damage', label: 'loadout.stat.damage', unit: null, digits: 0 },
  { key: 'fireRate', label: 'loadout.stat.fire_rate', unit: 'loadout.unit.per_minute', digits: 0 },
  { key: 'shotSpeed', label: 'loadout.stat.shot_speed', unit: 'loadout.unit.m_per_s', digits: 0 },
  { key: 'range', label: 'loadout.stat.range', unit: 'loadout.unit.m', digits: 0 },
  {
    key: 'repairRate',
    label: 'loadout.stat.repair_rate',
    unit: 'loadout.unit.per_second',
    digits: 1,
  },
  { key: 'repairRange', label: 'loadout.stat.repair_range', unit: 'loadout.unit.m', digits: 1 },
  {
    key: 'interceptRange',
    label: 'loadout.stat.intercept_range',
    unit: 'loadout.unit.m',
    digits: 1,
  },
  { key: 'bulletAmmo', label: 'loadout.stat.bullet_ammo', unit: null, digits: 0 },
  {
    key: 'bulletRecharge',
    label: 'loadout.stat.bullet_recharge',
    unit: 'loadout.unit.s',
    digits: 1,
  },
  { key: 'projectileAmmo', label: 'loadout.stat.projectile_ammo', unit: null, digits: 0 },
  {
    key: 'projectileRecharge',
    label: 'loadout.stat.projectile_recharge',
    unit: 'loadout.unit.s',
    digits: 1,
  },
];

/** Every number of a type's, or `null` for one it has not. */
type MaybeStats = { [K in DroneStat]: number | null };

/** Each number of `stats` that is there, dropping those that are not. */
function present(stats: MaybeStats): Partial<DroneStats> {
  return Object.fromEntries(
    Object.entries(stats).filter(([, value]) => value !== null),
  ) as Partial<DroneStats>;
}

/**
 * `kind`'s numbers (`DroneStats`), each it has: its weapon's damage, rate and shot speed when it
 * carries one, and each setting its capabilities read (`settingsReadBy`): its range for `nearest`,
 * its repair for `repair`, its reach, ammo and recharge for an interceptor. A setting every type's
 * file has but none of its capabilities reads (the Sentinel's repair, the Medic's range) is not
 * shown: it changes nothing it does.
 */
export function droneStats(kind: DroneKind): Partial<DroneStats> {
  const read = settingsReadBy(kind);
  const setting = (key: Exclude<keyof DroneTuning, 'orbitSpeed' | 'orbitSize'>) =>
    read.has(key) ? kind.tuning[key] : null;

  return present({
    damage: kind.weapon?.tuning.damage ?? null,
    fireRate: kind.weapon?.fire.rate ?? null,
    shotSpeed: kind.weapon?.tuning.speed ?? null,
    range: setting('range'),
    repairRate: setting('repairRate'),
    repairRange: setting('repairRange'),
    interceptRange: setting('interceptRange'),
    bulletAmmo: setting('bulletAmmo'),
    bulletRecharge: setting('bulletRecharge'),
    projectileAmmo: setting('projectileAmmo'),
    projectileRecharge: setting('projectileRecharge'),
  });
}
