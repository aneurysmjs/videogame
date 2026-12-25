import type { GameEvent } from '@/modules/game/lib/step/events';

/**
 * A game as the videogame API keeps it: a run (`/v1/runs`). It starts when the player first takes
 * the mouse, and ends with what the game came to. Pure: the API is `infra/runsRepository.ts`'s,
 * and the run's life `hooks/useGameRuns.ts`'s.
 */

/** What a game counts as it plays, step by step (`tallyAfter`). */
export interface GameTally {
  /** Enemies down since the game started. */
  enemiesDown: number;
  /** Times the player went down. */
  deaths: number;
}

export const NO_TALLY: GameTally = { enemiesDown: 0, deaths: 0 };

/**
 * `tally` after a step's `events`: the score is the step's own total, and a death counts as she
 * goes down (her health reported as 0, which it is once a fall: health is reported when it
 * changes), not as she comes back, so a game that ends while she is down still counts it. The
 * same reference when nothing counted happened.
 */
export function tallyAfter(tally: GameTally, events: readonly GameEvent[]): GameTally {
  let { enemiesDown, deaths } = tally;

  for (const event of events) {
    if (event.kind === 'enemiesDown') {
      enemiesDown = event.total;
    } else if (event.kind === 'health' && event.health === 0) {
      deaths += 1;
    }
  }

  return enemiesDown === tally.enemiesDown && deaths === tally.deaths
    ? tally
    : { enemiesDown, deaths };
}

/** What a game has come to so far (`Game.played`): its tally, and how long it played. */
export interface PlayedGame extends GameTally {
  /** Seconds of game time the rules ran: none while paused, fewer while slowed. */
  gameSeconds: number;
}

/** Why a game stopped: the player chose Exit, started over, or left (another page, the page closed). */
export type RunEnding = 'exit' | 'restart' | 'left';

/** A game's result, as `PUT /v1/runs/{id}/result` takes it. */
export interface RunResult {
  enemies_down: number;
  deaths: number;
  game_seconds: number;
  ending: RunEnding;
}

/**
 * How much game time may pass before a run's start goes out. The API measures a run from when its
 * start arrives, and does not rank one whose game time is more than 30 s past that, so a start
 * sent late would make an honest game look too long. A game that has played longer than this
 * before its start can go out (its start waited behind the last game's result) has no run.
 */
export const LATE_START_SECONDS = 10;

/** Whether a game that has come to `played` is too far along for its run to start. */
export function startsTooLate(played: PlayedGame): boolean {
  return played.gameSeconds > LATE_START_SECONDS;
}

/** `played`, ended by `ending`, as the API takes it: whole counts, never below 0. */
export function runResult(played: PlayedGame, ending: RunEnding): RunResult {
  return {
    enemies_down: wholeCount(played.enemiesDown),
    deaths: wholeCount(played.deaths),
    game_seconds: Math.max(0, played.gameSeconds),
    ending,
  };
}

function wholeCount(value: number): number {
  return Math.max(0, Math.round(value));
}

/** A game time as a clock shows it: `m:ss` under an hour, `h:mm:ss` from one, whole seconds. */
export function clockTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, '0');

  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}
