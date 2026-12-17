import { type Content, weaponOf } from '@/modules/game/lib/content';
import type { HerMagazines, WeaponKey } from '@/modules/game/lib/game';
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

/** What the HUD shows of her weapons, folded from the game's `onWeapon` reports. */
export interface WeaponHud {
  /** The key of the weapon in her hand. */
  armed: WeaponKey;
  /** How far her launcher has reloaded: 0 just fired, 1 ready, in steps of `READY_STEPS`. */
  ready: number;
  /** The magazines of her weapons that have one, by the key each is on. */
  magazines: Partial<Record<WeaponKey, MagazineHud>>;
}

export const INITIAL_WEAPON_HUD: WeaponHud = { armed: 1, ready: 1, magazines: {} };

/** Into how many steps the reload is shown: a report each, not one a frame. */
export const READY_STEPS = 20;

export interface WeaponHudParams {
  armed: WeaponKey;
  /** Seconds before her launcher can fire again (its record's cooldown: `launcherWait`). */
  reload: number;
  /** The seconds it had to wait from its last rocket (`ReloadingEvent`); 0 before the first. */
  cooldown: number;
  /** Her magazines, by key (`herMagazines`): none, unless given. */
  magazines?: HerMagazines;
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

/**
 * What the HUD shows of her weapons now. The reloads are rounded down to a step, so each reads
 * ready only once it is, and a report is due only when a step is passed or a round spent.
 */
export function weaponHud({ armed, reload, cooldown, magazines = {} }: WeaponHudParams): WeaponHud {
  return {
    armed,
    ready: stepped(cooldown > 0 ? 1 - reload / cooldown : 1),
    magazines: Object.fromEntries(
      Object.entries(magazines).map(([key, report]) => [key, magazineHud(report)]),
    ),
  };
}

/** Whether two magazines show the same. */
function sameMagazine(a: MagazineHud | undefined, b: MagazineHud | undefined): boolean {
  return a?.rounds === b?.rounds && a?.of === b?.of && a?.loading === b?.loading;
}

/** Whether `a` and `b` show the same: when they do, no report is due. */
export function sameWeaponHud(a: WeaponHud, b: WeaponHud): boolean {
  const keys = new Set([...Object.keys(a.magazines), ...Object.keys(b.magazines)]);

  return (
    a.armed === b.armed &&
    a.ready === b.ready &&
    [...keys].every((key) =>
      sameMagazine(
        a.magazines[key as unknown as WeaponKey],
        b.magazines[key as unknown as WeaponKey],
      ),
    )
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
