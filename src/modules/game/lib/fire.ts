import type { Trigger } from '@/modules/game/lib/shooting';

/**
 * How a weapon fires, whoever holds it, as data plus pure functions: what its trigger does (its
 * `mode`) and how often it can fire at most (its `rate`, in shots a minute: higher is faster).
 * Every weapon has one (`WeaponDefinition.fire`); what a shot is (a tracer, a rocket, a grenade,
 * a beam) is the weapon's other groups'. **The firing engine** is one rule for every weapon of
 * hers, whatever it fires (`pullTrigger`): the step reads the trigger through the mode of the
 * weapon in her hand, once a step, and learns whether it asks for a shot now and what is kept for
 * later; whether the weapon may fire is its lifecycle's (`lib/weaponState.ts`), and what a shot
 * is, each kind's (`stepShooting`, `fireRocket`, `launchGrenade`, the laser's beam). After each
 * shot it waits the seconds its rate leaves between two (`intervalOf`).
 *
 * In an enemy's hands the mode means nothing (when it fires is its own: `EnemyTuning.fireInterval`,
 * `windup`, `volleyGap`, and how many rounds at a time its `burst`), and its weapon's rate is how
 * fast the rounds of a burst leave, and the most it can fire.
 */

/**
 * What the trigger does (phase 4 of the owner's weapon spec):
 *
 * - `single`: one shot a press; held, nothing more, and a press while it cannot fire is lost.
 * - `automatic`: shots as fast as its `rate` while it is held; a press while it cannot fire is
 *   kept, and fired as soon as it can.
 * - `burst`: a press asks for its `burst` of shots, which leave as fast as its `rate`; held,
 *   nothing more, and a press while a burst is on its way is lost.
 * - `charge`: held, it charges, and what charges reads the trigger itself: a grenade launcher's
 *   salvo goes as it is let go of (`lib/salvo.ts`); a weapon's own `charge` fires by itself once
 *   full, and let go of before, it fires nothing (`lib/charge.ts`, her PTR41).
 * - `continuous`: a beam, on while the trigger is held (the laser); its `rate` is how many beams
 *   can come on a minute.
 */
export const FIRE_MODES = ['single', 'automatic', 'burst', 'charge', 'continuous'] as const;
export type FireMode = (typeof FIRE_MODES)[number];

/** How a weapon fires (`WeaponDefinition.fire`). */
export interface FireTuning {
  mode: FireMode;
  /**
   * Shots a minute at most, whoever holds it: 600 is a tenth of a second between two. A beam is
   * a shot from when it comes on: how many can start a minute.
   */
  rate: number;
  /**
   * The shots a press asks for, on a `burst` (and only there: `fireProblems`). Its file's alone,
   * as the mode is: the editor changes only the rate.
   */
  burst?: number;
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

export interface PullTriggerParams {
  /** How the weapon fires: its mode (and a burst's shots). */
  fire: FireTuning;
  /** The trigger for this step: released while she is down. */
  trigger: Trigger;
  /** The shots asked of it before and not fired yet (`WeaponState.pending`). */
  pending: number;
}

/** What the trigger asks of a weapon in one step. */
export interface TriggerPull {
  /** It asks for a shot now (a beam: to be on), should the weapon be able to fire. */
  wants: boolean;
  /**
   * The shots asked of it and not fired yet, this step's press included: what it keeps if it does
   * not fire now. Firing one spends one (`fire`, `lib/weaponState.ts`).
   */
  pending: number;
}

/**
 * The trigger as a weapon fired in `fire.mode` reads it, with the shots kept for it: whether it
 * asks for a shot now, and what it keeps for later. Whether the weapon may fire is not this
 * function's (its lifecycle's `canFire`). A charge asks nothing here: what it charges reads the
 * trigger, held and let go of (a salvo, `stepSalvo`; a charge of its own, `stepCharge`).
 */
export function pullTrigger({ fire, trigger, pending }: PullTriggerParams): TriggerPull {
  switch (fire.mode) {
    case 'single':
      return { wants: trigger.pressed, pending: 0 };
    case 'automatic': {
      // Two presses before it can fire are one shot: a quick tap is never lost, nor doubled.
      const kept = trigger.pressed || pending > 0 ? 1 : 0;

      return { wants: trigger.held || kept > 0, pending: kept };
    }
    case 'burst': {
      // A burst on its way runs on, whatever the trigger does; a press starts the next one.
      const kept = pending > 0 ? pending : trigger.pressed ? (fire.burst ?? 1) : 0;

      return { wants: kept > 0, pending: kept };
    }
    case 'continuous':
      return { wants: trigger.held, pending: 0 };
    case 'charge':
      return { wants: false, pending: 0 };
  }
}
