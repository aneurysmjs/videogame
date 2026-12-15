import { apiError, idTokenOf, unwrap } from '@/lib/apiClient';
import { API_CONFIG } from '@/lib/apiConfig';
import {
  LEADERBOARD_PATH,
  RUN_RESULT_PATH,
  RUNS_PATH,
  runsApi,
} from '@/modules/game/infra/runs.api';
import type {
  BoardPlace,
  FinishedRunAnswer,
  Leaderboard,
  PersonalBest,
} from '@/modules/game/infra/runs.types';
import type { RunResult } from '@/modules/game/lib/run';

// The one place that talks to the API about a player's runs. Each call is made for one player
// (`uid`) and sends their token alone: a start is sent only while they are the one signed in
// (`idTokenOf`), and a result with their token, or one held from before, if they signed out as the
// game ended. One player's game is never kept as another's.

export interface StartRunParams {
  /** The player whose game it is, who must still be the one signed in. */
  uid: string;
  /** The level played (`content/levels/<id>.json`). */
  level: string;
  /** Which content it is played with (`contentVersion`). */
  contentVersion: string;
  /** Whether it is played with tuning other than the content's own (an admin's draft). */
  tuningChanged: boolean;
}

/** A run the API started: its id, for its result. */
export interface StartedRun {
  id: string;
}

/** Starts a run of the player's game (`POST /v1/runs`). */
export async function startRun({
  uid,
  level,
  contentVersion,
  tuningChanged,
}: StartRunParams): Promise<StartedRun> {
  const token = await idTokenOf(uid);

  if (token === null) {
    throw abandoned('The player is no longer the one signed in: their game was not started.');
  }

  const run = unwrap(
    await runsApi.POST(RUNS_PATH, {
      headers: { Authorization: `Bearer ${token}` },
      body: { level, content_version: contentVersion, tuning_changed: tuningChanged },
    }),
  );

  return { id: run.id };
}

export interface FinishRunParams {
  /** The player whose game it was. */
  uid: string;
  /** The run, as `startRun` answered. */
  id: string;
  result: RunResult;
  /**
   * The player's token held from before: sent if they are no longer the one signed in (they
   * signed out, and that ended the game). Null: none held.
   */
  heldToken: string | null;
}

/**
 * What a game's result came to: the player's best of its level after it, whether it is this one,
 * and where the best is on the board.
 */
export interface FinishedRun {
  best: PersonalBest | null;
  /** This game is the best: it ranked, and beat the one before (or there was none). */
  newBest: boolean;
  /**
   * The best's place on its board, as the API answered: null with no best. It is the best's, not
   * this game's: a game that did not beat it is answered with the place the best holds.
   */
  place: BoardPlace | null;
}

/**
 * Ends the run `id` with the game's result (`PUT /v1/runs/{id}/result`). The API keeps the first
 * result it is sent, so sending one again (an answer never heard) does nothing but answer.
 */
export async function finishRun({
  uid,
  id,
  result,
  heldToken,
}: FinishRunParams): Promise<FinishedRun> {
  const token = (await idTokenOf(uid)) ?? heldToken;

  if (token === null) {
    throw abandoned('No token of the player’s is at hand: their game’s result was not sent.');
  }

  return finishedRunOf(
    unwrap(
      await runsApi.PUT(RUN_RESULT_PATH, {
        params: { path: { id } },
        headers: { Authorization: `Bearer ${token}` },
        body: result,
      }),
    ),
  );
}

export interface FinishRunOnCloseParams {
  /** The player's ID token, already at hand: a page being closed cannot wait for Firebase. */
  token: string;
  id: string;
  result: RunResult;
}

/**
 * `finishRun` as the page closes (`pagehide`), with `keepalive`, so the request outlives the page.
 * It goes out before this returns: nothing is awaited first, as nothing awaited would run once the
 * page is gone. `sendBeacon` cannot send the token.
 */
export function finishRunOnClose({ token, id, result }: FinishRunOnCloseParams): Promise<void> {
  if (!API_CONFIG.ok) {
    return Promise.reject(new Error('The videogame API is not configured: nothing was sent.'));
  }

  const path = RUN_RESULT_PATH.replace('{id}', encodeURIComponent(id));
  const sent = fetch(`${API_CONFIG.baseUrl}${path}`, {
    method: 'PUT',
    keepalive: true,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(result),
  });

  return sent.then(async (response) => {
    if (!response.ok) {
      throw apiError(response.status, await response.json().catch(() => undefined));
    }
  });
}

/** The name of a call's failure when its player went (`wasAbandoned`). */
const ABANDONED = 'RunAbandoned';

/** A failure that says the run's player went: nothing was sent. */
function abandoned(message: string): Error {
  return Object.assign(new Error(message), { name: ABANDONED });
}

/** Whether a call failed because its player went: nothing was sent. */
export function wasAbandoned(error: unknown): boolean {
  return error instanceof Error && error.name === ABANDONED;
}

function finishedRunOf({ run, best, place }: FinishedRunAnswer): FinishedRun {
  return { best, newBest: best?.run_id === run.id, place };
}

export interface ReadLeaderboardParams {
  /** The player who reads it, who must still be the one signed in: their own row is marked. */
  uid: string;
  /** The level whose board it is (`content/levels/<id>.json`). */
  level: string;
  /** Which content's board (`contentVersion`): a board compares games of one version alone. */
  contentVersion: string;
  signal?: AbortSignal;
}

/**
 * A level's board, as the player `uid` sees it (`GET /v1/runs/leaderboards/{level}`): its top
 * players, each by their handle or anonymous, and the player's own row (`you`), which the API marks
 * from their token. Sent with their token alone, so another player's row is never marked as theirs.
 */
export async function readLeaderboard({
  uid,
  level,
  contentVersion,
  signal,
}: ReadLeaderboardParams): Promise<Leaderboard> {
  const token = await idTokenOf(uid);

  if (token === null) {
    throw abandoned('The player is no longer the one signed in: their board was not read.');
  }

  return unwrap(
    await runsApi.GET(LEADERBOARD_PATH, {
      params: { path: { level }, query: { content_version: contentVersion } },
      headers: { Authorization: `Bearer ${token}` },
      signal,
    }),
  );
}
