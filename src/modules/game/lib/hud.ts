import { type Content, weaponOf } from '@/modules/game/lib/content';
import type { WeaponKey } from '@/modules/game/lib/game';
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

/** What the HUD shows of her weapons, folded from the game's `onWeapon` reports. */
export interface WeaponHud {
  /** The key of the weapon in her hand. */
  armed: WeaponKey;
  /** How far her launcher has reloaded: 0 just fired, 1 ready, in steps of `READY_STEPS`. */
  ready: number;
}

export const INITIAL_WEAPON_HUD: WeaponHud = { armed: 1, ready: 1 };

/** Into how many steps the reload is shown: a report each, not one a frame. */
export const READY_STEPS = 20;

export interface WeaponHudParams {
  armed: WeaponKey;
  /** Seconds before her launcher can fire again (`GameState.reload`). */
  reload: number;
  /** The seconds it had to wait from its last rocket (`ReloadingEvent`); 0 before the first. */
  cooldown: number;
}

/**
 * What the HUD shows of her weapons now. The reload is rounded down to a step, so it reads
 * ready only once it is, and a report is due only when a step is passed.
 */
export function weaponHud({ armed, reload, cooldown }: WeaponHudParams): WeaponHud {
  const share = cooldown > 0 ? 1 - reload / cooldown : 1;

  return {
    armed,
    ready: Math.min(1, Math.max(0, Math.floor(share * READY_STEPS) / READY_STEPS)),
  };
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
 * Her weapons on their keys: her gun on 1, her launcher on 2 and her grenade launcher on 3 when
 * she carries them. The reload shown is her launcher's: a grenade launcher's is not reported yet.
 */
export function weaponSlots({
  player,
  weapons,
}: Pick<Content, 'player' | 'weapons'>): WeaponSlot[] {
  const gun = weaponOf(weapons, player.weapon);
  const launcher = player.launcher === undefined ? null : weaponOf(weapons, player.launcher);
  const lobber =
    player.grenadeLauncher === undefined ? null : weaponOf(weapons, player.grenadeLauncher);

  return [
    { key: 1, label: gun.label, reloads: gun.launcher !== undefined },
    ...(launcher ? [{ key: 2 as const, label: launcher.label, reloads: true }] : []),
    ...(lobber ? [{ key: 3 as const, label: lobber.label, reloads: false }] : []),
  ];
}
