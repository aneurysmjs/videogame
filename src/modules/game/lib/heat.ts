/**
 * A weapon's heat, as pure functions (phase 5 of the owner's weapon spec): a beam heats its weapon
 * while it is on, and the weapon cools while it is off; at full heat it overheats, and it fires
 * nothing more until it has cooled right down. Her laser has it (`WeaponDefinition.heat`): it is
 * what keeps its beam from staying on for ever.
 *
 * Kept in each weapon's record (`WeaponState.heat`, `lib/weaponState.ts`) and counted once a step,
 * in the step, by the record's `update`: the weapon whose beam was on through the last step heats,
 * every other cools, in her hand or not. One rate whether the beam cuts into something or not, so
 * how hot it is says how long it has left. Only a weapon that fires a beam has one
 * (`fireProblems`): nothing else heats.
 */

/** How long a weapon's beam stays on from cold before it overheats, and how long it takes to cool. */
export interface HeatTuning {
  /** Seconds of beam from cold to overheated. */
  beam: number;
  /** Seconds to cool from overheated to cold, the beam off. */
  cool: number;
}

/** Every weapon's heat, by its id: only the weapons that have one. */
export type HeatTunings = Record<string, HeatTuning>;

/** A weapon's heat as it is now; `null` in a record is cold. */
export interface Heat {
  /**
   * How hot it is: 0 cold, 1 overheated. A share, not seconds, so a weapon retuned meanwhile keeps
   * how hot it was.
   */
  level: number;
  /** It overheated, and fires nothing until it is cold again. */
  overheated: boolean;
}

export interface WarmParams {
  tuning: HeatTuning;
  /** Its beam was on through this step. */
  on: boolean;
  dt: number;
}

/** A weapon's heat after a step. */
export interface Warmed {
  /** `null`: cold. */
  heat: Heat | null;
  /** It overheated in this step. */
  overheated: boolean;
}

/**
 * Counted a step at a time, a level would stop a hair short of full, or of cold: what is within a
 * millionth of either is it, as for a cooldown (`countDown`) and a reload (`loadMagazine`).
 */
const NEAR = 1e-6;

/**
 * `heat` `dt` seconds on: its beam on, it heats by a step's share of `beam`, and overheats at full;
 * off, it cools by a step's share of `cool`, and is cold (`null`) at 0, overheated or not. The very
 * same `heat` when it is cold and stays so.
 */
export function warm(heat: Heat | null, { tuning, on, dt }: WarmParams): Warmed {
  if (on) {
    const level = (heat?.level ?? 0) + dt / tuning.beam;
    if (level >= 1 - NEAR) {
      return { heat: { level: 1, overheated: true }, overheated: !heat?.overheated };
    }

    return { heat: { level, overheated: heat?.overheated ?? false }, overheated: false };
  }
  if (heat === null) {
    return { heat, overheated: false };
  }

  const level = heat.level - dt / tuning.cool;

  return { heat: level <= NEAR ? null : { ...heat, level }, overheated: false };
}

/** Whether `heat` keeps its weapon from firing: it overheated, and has not cooled right down. */
export function isOverheated(heat: Heat | null): boolean {
  return heat !== null && heat.overheated;
}
