import type { Vec3 } from '@/modules/game/lib/level';
import type { SoundName } from '@/modules/game/lib/sound';
import type {
  ArmedEvent,
  CutDownEvent,
  EnemiesDownEvent,
  EnemyFiredEvent,
  ExplodedEvent,
  HealthEvent,
  LoopEvent,
  PlayerFiredEvent,
  ReloadingEvent,
  RespawnedEvent,
} from '@/modules/game/lib/step/events';

/**
 * What a match's step causes outside itself (`MatchEvent`), in the order it happened: whose each
 * is, and where it happened, not how it sounds. Two players hear one blast differently, so the
 * step hears nothing: each page hears them after it, from its own camera (`hearMatch`,
 * `lib/step/hearing.ts`), as the `GameEvent`s it plays.
 */

/** A named sound the step made: where, whose, and how loud a share of its own volume. */
export interface MadeSound {
  kind: 'sound';
  name: SoundName;
  /**
   * Where it was made. A player's own sound (`seat`) is made where she stood as the step began:
   * she hears it at her ears, and anyone else from there.
   */
  at: Vec3;
  /**
   * The seat whose own sound it is (her jump, her shot, her reload, her going down), or `null`:
   * the world's (a blast, an enemy's shot, a drone's), heard from `at` by everyone, her too.
   */
  seat: number | null;
  /**
   * The share of its own volume it is made at, taken after it is heard: a knock as loud as it was
   * hard (`clankLoudness`), and 1 for the rest.
   */
  loudness: number;
}

/** One of an enemy's own sounds (`stepEnemySounds`): a recording, by its file name, and where. */
export interface MadeFile {
  kind: 'file';
  file: string;
  /** How loud up close: 0 silent, 1 the recording as it is. */
  volume: number;
  at: Vec3;
}

/**
 * One of a player's own events, by her seat: her health, a respawn, a weapon picked, a reload, her
 * muzzle's kick, a cut that slows time, and her laser's loops. Only her page plays them.
 */
export type SeatEvent = (
  | LoopEvent
  | PlayerFiredEvent
  | HealthEvent
  | RespawnedEvent
  | ArmedEvent
  | ReloadingEvent
  | CutDownEvent
) & { seat: number };

/** One of the world's events, the same for every seat: an enemy's muzzle, the score, a blast. */
export type WorldEvent = EnemyFiredEvent | EnemiesDownEvent | ExplodedEvent;

/** Who did something to a player, and with what. */
interface Done {
  /** The seat it was done to, and the seat of whoever did it: her own, if she did it herself. */
  seat: number;
  by: number;
  /** The id of the weapon, or of the type of drone, that did it. */
  weapon: string;
}

/** A player was hurt by a player, herself too: told to both pages, and not sounded yet. */
export interface PlayerHitEvent extends Done {
  kind: 'playerHit';
  /** The points of health it took. */
  damage: number;
  at: Vec3;
}

/** A player was brought down. */
export interface PlayerDownEvent extends Done {
  kind: 'playerDown';
}

/**
 * What one player did to another. Their shape is the protocol's from its version 5; no step makes
 * any yet (the combat plan's Phase 2 does).
 */
export type CombatEvent = PlayerHitEvent | PlayerDownEvent;

/** What a match's step caused outside itself, in the order it happened. */
export type MatchEvent = MadeSound | MadeFile | SeatEvent | WorldEvent | CombatEvent;
