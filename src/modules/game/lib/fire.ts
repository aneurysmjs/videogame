import type { Trigger } from '@/modules/game/lib/shooting';

/**
 * How a weapon fires, whoever holds it, as data plus pure functions: what its trigger does (its
 * `mode`) and how often it can fire at most (its `rate`, in shots a minute: higher is faster).
 * Every weapon has one (`WeaponDefinition.fire`); what a shot is (a tracer, a rocket, a grenade)
 * is the weapon's other groups'. The step reads the trigger through the mode (`readTrigger`), and
 * after each shot, a rocket or a grenade, waits the seconds its rate leaves between two
 * (`intervalOf`).
 *
 * In an enemy's hands the mode means nothing (when it fires is its own: `EnemyTuning.fireInterval`,
 * `windup`, `volleyGap`), and its weapon's rate is the most it can fire.
 */

/**
 * What the trigger does. `single`: one shot a press; held, nothing more. `automatic`: shots as fast as
 * its `rate` while it is held. `charge`: held, it charges, and let go of it fires: a grenade
 * launcher's salvo (`lib/salvo.ts`), the one thing charged so far.
 */
export const FIRE_MODES = ['single', 'automatic', 'charge'] as const;
export type FireMode = (typeof FIRE_MODES)[number];

/** How a weapon fires (`WeaponDefinition.fire`). */
export interface FireTuning {
  mode: FireMode;
  /** Shots a minute at most, whoever holds it: 600 is a tenth of a second between two. */
  rate: number;
}

/**
 * What of a weapon's firing the editor changes (`Tuning.fires`, its rows `TUNING_FIELDS.fires`):
 * how fast. Its mode is its file's alone (a word, not a number).
 */
export const FIRE_SETTINGS = ['rate'] as const satisfies readonly (keyof FireTuning)[];

export type FireSettings = Pick<FireTuning, (typeof FIRE_SETTINGS)[number]>;

/** Every weapon's firing as the editor changes it, by the weapon's id. */
export type FireSettingTunings = Record<string, FireSettings>;

/** The settings the editor changes, of `fire`. */
export function fireSettingsOf(fire: FireTuning): FireSettings {
  return { rate: fire.rate };
}

/** The fewest seconds from one shot to the next of a weapon firing at `fire`'s rate. */
export function intervalOf(fire: FireSettings): number {
  return 60 / fire.rate;
}

/**
 * The trigger as a weapon fired in `mode` reads it: in `single`, holding it asks for nothing, only
 * a press does; otherwise as it is (a salvo reads its own `released`).
 */
export function readTrigger(mode: FireMode, trigger: Trigger): Trigger {
  return mode === 'single' ? { ...trigger, held: false } : trigger;
}
