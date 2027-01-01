import { enemyTargets } from '@/modules/game/lib/enemies';
import type { AimTurn } from '@/modules/game/lib/handling';
import type { Heat } from '@/modules/game/lib/heat';
import { carries, inHand, WEAPON_KEYS, type WeaponKey } from '@/modules/game/lib/inventory';
import type { Vec3 } from '@/modules/game/lib/level';
import { type MagazineReport, magazineOf, reloadShare } from '@/modules/game/lib/magazine';
import { plantedBy } from '@/modules/game/lib/planted';
import type { ScopeTuning } from '@/modules/game/lib/scope';
import { playerId } from '@/modules/game/lib/seats';
import { aimPoint } from '@/modules/game/lib/shooting';
import type { AimRay } from '@/modules/game/lib/step/input';
import { coneNow } from '@/modules/game/lib/step/parts/aim';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import type { GameState } from '@/modules/game/lib/step/state';
import { tunedWeaponOf } from '@/modules/game/lib/step/tables';
import { isAlive } from '@/modules/game/lib/vitals';
import { launcherOf } from '@/modules/game/lib/weaponRegistry';
import { weaponStateOf } from '@/modules/game/lib/weaponState';

/**
 * What the engine and the HUD read off a game between steps: the charge, the spread, the scope,
 * the magazines and the heat of the weapon in her hand. Reads only: no step asks them.
 */

/**
 * How full the weapon in her hand is charged, 0 to 1 (`GameState.charging`): what the HUD's ring
 * shows, read off the very charge the step fires on and draws the laser of. 0 while nothing charges.
 */
export function chargeOf({ charging }: Pick<GameState, 'charging'>): number {
  return charging?.share ?? 0;
}

/**
 * Degrees round the crosshair the weapon on `armed` locks onto an enemy in (its charge's
 * `aimArea`, as tuned: `lockOn`): what the HUD's circle round the crosshair shows. 0 for a weapon
 * with none.
 */
export function aimAreaOf(setup: GameSetup, { armed }: Pick<GameState, 'armed'>): number {
  return tunedWeaponOf(setup, inHand(setup.carried, armed).weapon.id).charge?.aimArea ?? 0;
}

/**
 * How far the weapon in her hand has turned her aim from the crosshair (`lib/handling.ts`): what
 * the view is turned by, so that the middle of what is drawn is where its next shot goes. `null`
 * while it is settled, and for a weapon that does not handle.
 */
export function aimTurnOf(
  setup: GameSetup,
  { armed, weapons }: Pick<GameState, 'armed' | 'weapons'>,
): AimTurn | null {
  const { id } = inHand(setup.carried, armed).weapon;
  const handling = tunedWeaponOf(setup, id).handling && weaponStateOf(weapons, id).handling;

  return handling ? { up: handling.up, right: handling.right } : null;
}

/**
 * Degrees the next shot of the weapon in her hand may go off where it is aimed, as she is now
 * (`coneNow`): what the crosshair opens to. 0 for a weapon with no spread.
 */
export function spreadOf(setup: GameSetup, { armed, weapons, player }: GameState): number {
  const { id } = inHand(setup.carried, armed).weapon;
  const tuning = tunedWeaponOf(setup, id).handling;

  return tuning
    ? coneNow(setup, { tuning, handling: weaponStateOf(weapons, id).handling, player })
    : 0;
}

/**
 * How fast the mouse aims with the weapon on `armed` in her hand: a share of the camera's mouse
 * speed (its `aim`; 1, the camera's own, without one). The engine's: the rules take the aim ray as
 * it comes.
 */
export function aimSpeedOf(setup: GameSetup, armed: WeaponKey): number {
  return tunedWeaponOf(setup, inHand(setup.carried, armed).weapon.id).aim?.speed ?? 1;
}

/**
 * The scope she can look through now, as tuned (`lib/scope.ts`): the one of the weapon on `armed`,
 * once it is up in her hands and while she is up. `null` for a weapon without one, in a switch
 * (the one going away, then the one coming up, is at her side) and while she is down. A reload
 * keeps it: she reloads at her eye. The engine's, as the scope is only seen: the rules never ask.
 */
export function scopeOf(
  setup: GameSetup,
  { armed, switching, vitals }: Pick<GameState, 'armed' | 'switching' | 'vitals'>,
): ScopeTuning | null {
  if (switching !== null || !isAlive(vitals)) {
    return null;
  }

  return tunedWeaponOf(setup, inHand(setup.carried, armed).weapon.id).scope;
}

/**
 * What the crosshair is on along `aim`, as the step finds it to turn her to it: an enemy where it
 * stands, else a block or the floor, else as far as aiming reaches (`aimPoint`). For the engine,
 * which keeps it under the crosshair as a scope comes up or goes down (`lib/scope.ts`).
 */
export function crosshairPoint(
  { level }: Pick<GameSetup, 'level'>,
  { enemies }: Pick<GameState, 'enemies'>,
  aim: AimRay,
): Vec3 {
  return aimPoint({
    origin: aim.origin,
    direction: aim.direction,
    level,
    minDistance: aim.near,
    targets: enemyTargets(enemies),
  });
}

/** Her weapons' magazines, by the key each is on: those of her weapons that have one. */
export type HerMagazines = Partial<Record<WeaponKey, MagazineReport>>;

/** Her magazines as they are now, by the key of each of her weapons that has one (the HUD's). */
export function herMagazines(setup: GameSetup, { weapons }: GameState): HerMagazines {
  return Object.fromEntries(
    WEAPON_KEYS.flatMap((key) => {
      const { id } = inHand(setup.carried, key).weapon;
      const tuning = carries(setup.carried, key) ? tunedWeaponOf(setup, id).magazine : null;
      const kept = weaponStateOf(weapons, id).magazine;

      return tuning ? [[key, { magazine: magazineOf(kept, tuning), tuning }]] : [];
    }),
  );
}

/**
 * How far the weapon in her hand has reloaded, 0 to 1, or `null` while it is not reloading (or
 * has no magazine): what the reload is drawn from.
 */
export function reloadingInHand(setup: GameSetup, { armed, weapons }: GameState): number | null {
  const { id } = inHand(setup.carried, armed).weapon;
  const tuning = tunedWeaponOf(setup, id).magazine;

  return tuning && reloadShare(magazineOf(weaponStateOf(weapons, id).magazine, tuning), tuning);
}

/**
 * Whether the weapon on `key` is one she throws or plants, with none left in her hand: gone, until
 * she has taken the next. Its rounds are what she holds, so there is nothing of it to draw.
 */
export function thrownAway(setup: GameSetup, { key, weapons }: ThrownAwayParams): boolean {
  const { id } = inHand(setup.carried, key).weapon;
  const tuned = tunedWeaponOf(setup, id);

  return (
    (tuned.throw !== null || tuned.plant !== null) &&
    tuned.magazine !== null &&
    magazineOf(weaponStateOf(weapons, id).magazine, tuned.magazine).rounds === 0
  );
}

export interface ThrownAwayParams extends Pick<GameState, 'weapons'> {
  key: WeaponKey;
}

/** Her charges planted, of as many as she may have planted at once. */
export interface PlantedReport {
  count: number;
  of: number;
}

/**
 * How many charges she has planted, of her cap (`carries.charges`), by the key of each of her
 * weapons that plants them (the HUD's): one count, whichever planted them, as the cap is one.
 */
export function herPlanted(setup: GameSetup, { planted }: GameState): HerPlanted {
  // A game is a match of one: she is in seat 0.
  const count = plantedBy(planted, playerId(0));

  return Object.fromEntries(
    WEAPON_KEYS.flatMap((key) => {
      const { id } = inHand(setup.carried, key).weapon;

      return carries(setup.carried, key) && tunedWeaponOf(setup, id).plant
        ? [[key, { count, of: setup.character.carries.charges }]]
        : [];
    }),
  );
}

/** Her charges planted, by the key of each of her weapons that plants them. */
export type HerPlanted = Partial<Record<WeaponKey, PlantedReport>>;

/** Her weapons' heat, by the key each is on: those of her weapons that have one. */
export type HerHeats = Partial<Record<WeaponKey, Heat | null>>;

/** Her weapons' heat as it is now, by the key of each of hers that has one (the HUD's). */
export function herHeats(setup: GameSetup, { weapons }: GameState): HerHeats {
  return Object.fromEntries(
    WEAPON_KEYS.flatMap((key) => {
      const { id } = inHand(setup.carried, key).weapon;
      const tuned = carries(setup.carried, key) && tunedWeaponOf(setup, id).heat;

      return tuned ? [[key, weaponStateOf(weapons, id).heat]] : [];
    }),
  );
}

/**
 * Seconds before her launcher (`launcherOf`: the first weapon she carries that fires rockets) can
 * fire again, 0 without one: the HUD's reload.
 */
export function launcherWait({ carried }: GameSetup, { weapons }: GameState): number {
  const launcher = launcherOf(carried);

  return launcher ? weaponStateOf(weapons, launcher.weapon.id).cooldown : 0;
}
