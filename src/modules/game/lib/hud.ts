import { type Content, weaponOf } from '@/modules/game/lib/content';
import type { HerHeats, HerMagazines } from '@/modules/game/lib/game';
import type { Heat } from '@/modules/game/lib/heat';
import type { WeaponKey } from '@/modules/game/lib/inventory';
import { type MagazineReport, reloadShare } from '@/modules/game/lib/magazine';
import { VITALS } from '@/modules/game/lib/vitals';

/** What the HUD shows of the player, folded from the game's `onPlayerHealth` reports. */
export interface HudState {
  health: number;
  /** Counts the hits taken, so each one can replay the damage flash (use it as a React key). */
  hits: number;
}

export const INITIAL_HUD: HudState = { health: VITALS.maxHealth, hits: 0 };

/** A new health report: a drop is a hit; a rise (healing, coming back) is not. */
export function reportHealth(state: HudState, health: number): HudState {
  if (health === state.health) {
    return state;
  }

  return { health, hits: health < state.health ? state.hits + 1 : state.hits };
}

/** What the HUD shows of a weapon's magazine. */
export interface MagazineHud {
  /** Rounds left in it. */
  rounds: number;
  /** Rounds it holds, full. */
  of: number;
  /**
   * How far it has reloaded, 0 to 1 in steps of `READY_STEPS` (rounded down, so it reads full
   * only once it is); `null` while it is not reloading.
   */
  loading: number | null;
}

/** What the HUD shows of a weapon's heat. */
export interface HeatHud {
  /**
   * How hot it is, 0 cold to 1 overheated, in steps of `READY_STEPS`: rounded down while it heats
   * (full only once it has overheated), up while it is overheated (empty only once it is cold).
   */
  level: number;
  /** It overheated, and fires nothing until it is cold. */
  overheated: boolean;
}

/** What the HUD shows of her weapons, folded from the game's `onWeapon` reports. */
export interface WeaponHud {
  /** The key of the weapon she has picked: in her hand, or coming up. */
  armed: WeaponKey;
  /**
   * How far the switch to it has gone (`switchShare`, `lib/inventory.ts`: the weapon in her hands
   * going away, then it coming up), 0 to 1 in steps of `READY_STEPS`; `null` once it is up.
   */
  switching: number | null;
  /** How far her launcher has reloaded: 0 just fired, 1 ready, in steps of `READY_STEPS`. */
  ready: number;
  /** The magazines of her weapons that have one, by the key each is on. */
  magazines: Partial<Record<WeaponKey, MagazineHud>>;
  /** The heat of her weapons that have one (her laser), by the key each is on. */
  heats: Partial<Record<WeaponKey, HeatHud>>;
}

export const INITIAL_WEAPON_HUD: WeaponHud = {
  armed: 1,
  switching: null,
  ready: 1,
  magazines: {},
  heats: {},
};

/** Into how many steps the reload is shown: a report each, not one a frame. */
export const READY_STEPS = 20;

export interface WeaponHudParams {
  armed: WeaponKey;
  /** How far the switch to it has gone, 0 to 1 (`switchShare`); `null`, or none given: it is up. */
  switching?: number | null;
  /** Seconds before her launcher can fire again (its record's cooldown: `launcherWait`). */
  reload: number;
  /** The seconds it had to wait from its last rocket (`ReloadingEvent`); 0 before the first. */
  cooldown: number;
  /** Her magazines, by key (`herMagazines`): none, unless given. */
  magazines?: HerMagazines;
  /** Her weapons' heat, by key (`herHeats`): none, unless given. */
  heats?: HerHeats;
}

/** `share` rounded down to a step of `READY_STEPS`, between 0 and 1. */
function stepped(share: number): number {
  return Math.min(1, Math.max(0, Math.floor(share * READY_STEPS) / READY_STEPS));
}

/** What the HUD shows of a magazine now: its rounds, and its reload in steps. */
export function magazineHud({ magazine, tuning }: MagazineReport): MagazineHud {
  const share = reloadShare(magazine, tuning);

  return {
    rounds: magazine.rounds,
    of: tuning.rounds,
    loading: share === null ? null : stepped(share),
  };
}

/** What the HUD shows of a weapon's heat now (`null`: cold). */
export function heatHud(heat: Heat | null): HeatHud {
  if (heat === null) {
    return { level: 0, overheated: false };
  }
  const level = heat.overheated
    ? Math.min(1, Math.ceil(heat.level * READY_STEPS) / READY_STEPS)
    : stepped(heat.level);

  return { level, overheated: heat.overheated };
}

/**
 * What the HUD shows of her weapons now. The reloads are rounded down to a step, so each reads
 * ready only once it is, and a report is due only when a step is passed or a round spent; a heat
 * is rounded to a step as well (`heatHud`).
 */
export function weaponHud({
  armed,
  switching = null,
  reload,
  cooldown,
  magazines = {},
  heats = {},
}: WeaponHudParams): WeaponHud {
  return {
    armed,
    switching: switching === null ? null : stepped(switching),
    ready: stepped(cooldown > 0 ? 1 - reload / cooldown : 1),
    magazines: Object.fromEntries(
      Object.entries(magazines).map(([key, report]) => [key, magazineHud(report)]),
    ),
    heats: Object.fromEntries(Object.entries(heats).map(([key, heat]) => [key, heatHud(heat)])),
  };
}

/** Whether two magazines show the same. */
function sameMagazine(a: MagazineHud | undefined, b: MagazineHud | undefined): boolean {
  return a?.rounds === b?.rounds && a?.of === b?.of && a?.loading === b?.loading;
}

/** Whether two heats show the same. */
function sameHeat(a: HeatHud | undefined, b: HeatHud | undefined): boolean {
  return a?.level === b?.level && a?.overheated === b?.overheated;
}

/** Whether every key of `a` and `b` shows the same, by `same`. */
function sameByKey<T>(
  a: Partial<Record<WeaponKey, T>>,
  b: Partial<Record<WeaponKey, T>>,
  same: (x: T | undefined, y: T | undefined) => boolean,
): boolean {
  const keys = [...Object.keys(a), ...Object.keys(b)].map(Number) as WeaponKey[];

  return keys.every((key) => same(a[key], b[key]));
}

/** Whether `a` and `b` show the same: when they do, no report is due. */
export function sameWeaponHud(a: WeaponHud, b: WeaponHud): boolean {
  return (
    a.armed === b.armed &&
    a.switching === b.switching &&
    a.ready === b.ready &&
    sameByKey(a.magazines, b.magazines, sameMagazine) &&
    sameByKey(a.heats, b.heats, sameHeat)
  );
}

/** A weapon on one of her keys, as the HUD names it. */
export interface WeaponSlot {
  key: WeaponKey;
  /** Its definition's `label`: content, not translated. */
  label: string;
  /** It reloads between shots (a launcher): the HUD shows how far. */
  reloads: boolean;
}

/**
 * Her weapons on their keys: her gun on 1, her launcher on 2, her grenade launcher on 3 and her
 * laser on 4 when she carries them. The reload shown with `reloads` is a launcher's cooldown; a
 * magazine's rounds and reload come in the reports (`WeaponHud.magazines`), as the tuning has
 * them.
 */
export function weaponSlots({
  player,
  weapons,
}: Pick<Content, 'player' | 'weapons'>): WeaponSlot[] {
  const gun = weaponOf(weapons, player.weapon);
  const launcher = player.launcher === undefined ? null : weaponOf(weapons, player.launcher);
  const lobber =
    player.grenadeLauncher === undefined ? null : weaponOf(weapons, player.grenadeLauncher);
  const laser = player.laser === undefined ? null : weaponOf(weapons, player.laser);

  return [
    { key: 1, label: gun.label, reloads: gun.launcher !== undefined },
    ...(launcher ? [{ key: 2 as const, label: launcher.label, reloads: true }] : []),
    ...(lobber ? [{ key: 3 as const, label: lobber.label, reloads: false }] : []),
    ...(laser ? [{ key: 4 as const, label: laser.label, reloads: false }] : []),
  ];
}
