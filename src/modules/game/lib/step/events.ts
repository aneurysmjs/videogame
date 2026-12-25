import type { WeaponKey } from '@/modules/game/lib/inventory';
import type { Vec3 } from '@/modules/game/lib/level';
import type { RecoilTuning } from '@/modules/game/lib/recoil';
import type { Heard, LoopName, LoopTone, SoundCue } from '@/modules/game/lib/sound';

/**
 * What a step causes outside itself (`GameEvent`), in the order it happened: the engine plays
 * them and decides nothing.
 */

/** A named sound the step made, as the player hears it (`hear`). */
export interface SoundEvent {
  kind: 'sound';
  cue: SoundCue;
}

/** One of an enemy's own sounds: a recording, by its file name, as the player hears it. */
export interface FileSoundEvent {
  kind: 'file';
  file: string;
  heard: Heard;
}

/** A loop as it sounds this step, or `null` to stop it. Said every step, so nothing must stop it. */
export interface LoopEvent {
  kind: 'loop';
  name: LoopName;
  tone: LoopTone | null;
}

/**
 * A shot left the player's weapon: its muzzle flashes, and it kicks as `recoil` says (`null`: it
 * does not), the view with it. Drawing only (`lib/recoil.ts`).
 */
export interface PlayerFiredEvent {
  kind: 'playerFired';
  recoil: RecoilTuning | null;
}

/** Enemy `id` fired a bolt: its muzzle flashes. */
export interface EnemyFiredEvent {
  kind: 'enemyFired';
  id: number;
}

/** Enemies went down: `total` is how many have since the game started (the score). */
export interface EnemiesDownEvent {
  kind: 'enemiesDown';
  total: number;
}

/** The player's health changed, in whole points (0 = down). */
export interface HealthEvent {
  kind: 'health';
  health: number;
}

/** The player came back at the spawn: the camera cuts to her rather than gliding there. */
export interface RespawnedEvent {
  kind: 'respawned';
}

/** She picked another weapon: the one on `key`. A switch to it begins (`GameState.switching`). */
export interface ArmedEvent {
  kind: 'armed';
  key: WeaponKey;
}

/** Her launcher fired: it can fire again in `seconds`. */
export interface ReloadingEvent {
  kind: 'reloading';
  seconds: number;
}

/** Her laser cut an enemy down: the game slows for a beat (`beatScale`, R7). */
export interface CutDownEvent {
  kind: 'cutDown';
}

/**
 * A blast went off at `at`, reaching `radius`, from `weapon`'s rocket or grenade: the camera
 * shakes (`lib/shake.ts`), on real time, as the camera goes.
 */
export interface ExplodedEvent {
  kind: 'exploded';
  at: Vec3;
  radius: number;
  weapon: string;
}

/** What a step caused outside itself, in the order it happened. */
export type GameEvent =
  | SoundEvent
  | FileSoundEvent
  | LoopEvent
  | PlayerFiredEvent
  | EnemyFiredEvent
  | EnemiesDownEvent
  | HealthEvent
  | RespawnedEvent
  | ArmedEvent
  | ReloadingEvent
  | CutDownEvent
  | ExplodedEvent;
