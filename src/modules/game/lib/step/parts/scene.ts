import type { BackblastCone, BackblastTuning } from '@/modules/game/lib/backblast';
import type { BodiesPort, Mover } from '@/modules/game/lib/bodies';
import { type Enemy, enemyTargets, type Noise, type Target } from '@/modules/game/lib/enemies';
import type { Vec3 } from '@/modules/game/lib/level';
import { playerBox, type PlayerState } from '@/modules/game/lib/physics';
import { isPlayer } from '@/modules/game/lib/seats';
import type { SoundName } from '@/modules/game/lib/sound';
import type { GameInput } from '@/modules/game/lib/step/input';
import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import type { FighterTables, WeaponTables } from '@/modules/game/lib/step/tables';

/**
 * What the parts of a step share (`lib/game.ts` runs them, in its order): what every part reads
 * and none changes (`StepScene`), where each writes what the step causes outside itself
 * (`StepLog`), and the few facts one part hands another.
 *
 * A part is a function of the game as the parts before it left it: it takes what it reads of it,
 * and gives back what it changed. Only the log is written to as it goes, by every part in turn,
 * so what a step caused stays in the order it happened.
 */

/**
 * What a step has caused so far, in the order it happened. The step makes one, its parts add to
 * it, and the step hands it over: its events are the step's, its noises the next step's enemies'.
 */
export interface StepLog {
  /**
   * What the step causes outside itself (`MatchEvent`): whose each is and where it happened, heard
   * after the step (`hearMatch`).
   */
  events: MatchEvent[];
  /** What the step made that enemies can hear: the next one tells them. */
  noises: Noise[];
  /** Her seat: her own events and sounds are tagged with it. */
  seat: number;
  /** Where she stood as the step began: where her own sounds are made. */
  stood: Vec3;
}

/** The sound `name` is made in this step: at `at`, the world's, or with none (`null`) her own. */
export function sounded(log: StepLog, name: SoundName, at: Vec3 | null): void {
  log.events.push(
    at
      ? { kind: 'sound', name, at, seat: null, loudness: 1 }
      : { kind: 'sound', name, at: log.stood, seat: log.seat, loudness: 1 },
  );
}

/** A knock: where it was, and how hard as a share of its sound's volume (`clankLoudness`). */
export interface Knocked {
  at: Vec3;
  loudness: number;
}

/** The sound `name` of a knock is made in this step, as loud as it was hard. */
export function knocked(log: StepLog, name: SoundName, { at, loudness }: Knocked): void {
  log.events.push({ kind: 'sound', name, at, seat: null, loudness });
}

/** What every part of a step reads, the same from its first part to its last. */
export interface StepScene {
  setup: GameSetup;
  /** Seconds: the fixed step (`STEP`). */
  dt: number;
  /** She was up as the step began: what she may do in it. */
  alive: boolean;
  /**
   * Her id, as a target and as a shooter (`playerId`, `lib/seats.ts`): what she fires is `by` it,
   * and what lands on her is `to` it.
   */
  me: number;
  /** Every weapon as tuned now (`weaponTablesOf`): the same for whoever holds it. */
  armoury: WeaponTables;
  /** The drones and the enemies as tuned now (`fighterTablesOf`). */
  fighters: FighterTables;
  /**
   * The physics engine's world (`lib/bodies.ts`): none until it has loaded, and none in a test
   * that needs none.
   */
  bodies: BodiesPort | undefined;
  log: StepLog;
}

/**
 * What her part of a step reads besides: what she asks of it. Her part runs once for each input of
 * hers, and the match's part once a step, with or without one: so it reads no input (`StepScene`).
 */
export interface HerScene extends StepScene {
  input: GameInput;
}

/**
 * One of her guns' shots, or a drone's, hit an enemy: which, and what it takes off (the damage of
 * the weapon that fired it).
 */
export interface GunHit {
  target: number;
  damage: number;
}

/** A rocket's backblast as it was fired, for the part that flies the rockets to do what it does. */
export interface FiredBackblast {
  cone: BackblastCone;
  tuning: BackblastTuning;
  weapon: string;
  by: number;
}

/** Everyone a rocket can hit, and a blast hurt: the player (while up) and the enemies up. */
export function rocketTargets(
  { me, alive }: Pick<StepScene, 'me' | 'alive'>,
  player: PlayerState,
  enemies: readonly Enemy[],
): Target[] {
  return [...(alive ? [{ id: me, ...playerBox(player.position) }] : []), ...enemyTargets(enemies)];
}

/**
 * What the physics engine's world holds of the people in it, where the step has them: her (while
 * up) and the enemies up, each as the box it is hit as.
 */
export function moversOf(
  scene: Pick<StepScene, 'me' | 'alive'>,
  player: PlayerState,
  enemies: readonly Enemy[],
): Mover[] {
  return rocketTargets(scene, player, enemies).map(({ id, min, max }) => ({
    id,
    box: { min, max },
    layer: isPlayer(id) ? 'player' : 'enemies',
  }));
}
