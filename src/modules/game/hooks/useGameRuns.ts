import { useMutation } from '@tanstack/react-query';
import { type RefObject, useCallback, useEffect, useMemo, useRef } from 'react';
import { idTokenOf, isApiError } from '@/lib/apiClient';
import { API_CONFIG } from '@/lib/apiConfig';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { useAccount } from '@/modules/auth/hooks/useAccount';
import { CONTENT } from '@/modules/game/infra/content';
import {
  type FinishedRun,
  finishRun,
  finishRunOnClose,
  startRun,
  wasAbandoned,
} from '@/modules/game/infra/runsRepository';
import { contentVersion } from '@/modules/game/lib/contentVersion';
import {
  type PlayedGame,
  type RunEnding,
  type RunResult,
  runResult,
  startsTooLate,
} from '@/modules/game/lib/run';
import { gameKeys } from './gameKeys';

/** A game's run, begun: `GameView` ends it as the game ends. */
export interface GameRun {
  /** The game ended: its result goes to the API, once. */
  end: (ending: RunEnding) => void;
}

export interface BeginRunParams {
  /** The level played. */
  level: string;
  /** Whether the game plays with tuning other than the content's own (an admin's draft). */
  tuningChanged: boolean;
  /** What the game has come to so far (`Game.played`): read as it ends, or as the page closes. */
  played: () => PlayedGame;
}

/** What a game ended by Exit came to, as the API answered it. */
export interface ExitedRun {
  /**
   * That game's run, as `begin` gave it. The exit screen shows the answer only if it is its own
   * game's run: a game that kept none (never begun, or begun with no one to keep it) shows none.
   */
  run: GameRun;
  /** The player's best of the level after it. */
  finished: FinishedRun;
}

/** What `GameView` keeps its games' runs through: `Home` holds it (`useGameRuns`). */
export interface GameRuns {
  /** A game begins (the mouse first taken): its run starts, if the player has an account to keep it. */
  begin: (params: BeginRunParams) => GameRun;
  /**
   * What the last run ended by Exit came to, once the API has answered; undefined before, with no
   * API, and when the run was never started.
   */
  exited: ExitedRun | undefined;
}

const NO_RUN: GameRun = { end: () => {} };

/** No runs kept: a game begins and ends with nothing sent. `GameView`'s by default. */
export const NO_RUNS: GameRuns = { begin: () => NO_RUN, exited: undefined };

/**
 * How often the player's token is held again while they play, for the result sent as the page
 * closes, which cannot wait for Firebase. Firebase renews a token with under five minutes left, so
 * one held this often still has time on it.
 */
export const TOKEN_HOLD_EVERY = 4 * 60 * 1000;

/** How many times a result that failed for a reason that may pass is sent again. */
const FINISH_RETRIES = 2;

/** The API's answer to an address that sent too many requests just now. */
const TOO_MANY_REQUESTS = 429;

/** The one queue every start and result of a run waits its turn in. */
const RUNS_IN_TURN = 'game.runs';

/** A run of a game, as it goes: its id once the API has started it. */
interface OpenRun {
  uid: string;
  id: string | null;
  ended: boolean;
  played: () => PlayedGame;
}

interface StartParams {
  run: OpenRun;
  level: string;
  tuningChanged: boolean;
}

interface FinishParams {
  run: OpenRun;
  /** The run as its game holds it: what `exited` names. */
  handle: GameRun;
  result: RunResult;
  /** The player's token held from before, read when the result's turn comes. */
  heldToken: () => string | null;
}

/** The player's ID token, kept at hand for a result sent as the page closes. */
interface HeldToken {
  uid: string;
  token: string;
}

/**
 * The player whose games the API keeps, by uid: signed in, in a build with an API, their account
 * synced (the API answers 403 before), and not being deleted. Null otherwise: no run is kept.
 */
export function useRunOwner(): string | null {
  const { state, accountSyncHeld } = useAuth();
  const account = useAccount();

  return API_CONFIG.ok &&
    state.status === 'signed-in' &&
    !accountSyncHeld &&
    account.data !== undefined
    ? state.user.uid
    : null;
}

/**
 * Keeps the runs of `owner`'s games (`useRunOwner`): `Home` holds it, and hands it to `GameView`.
 * The game is never held for it: a start or a result goes out in the background, and one that
 * fails is logged, and the game plays on.
 *
 * - **A run starts as a game begins**, if the player has an account then. One whose start would go
 *   out too late (`startsTooLate`: it waited behind the last game's result) has none, nor does a
 *   game begun before the account was ready: a late start would make an honest game look longer
 *   than the server measured. A start is never tried again, for the same reason.
 * - **Starts and results go one at a time, in order** (one mutation `scope`), so a Restart's result
 *   reaches the API before the next game's start, which would otherwise close its run unranked.
 *   A result waits for its start: if the start failed, there is no run, and nothing to send.
 * - **Closing the page** (`pagehide`; not hiding it, after which the game goes on) sends the open
 *   run's result with `keepalive` (`finishRunOnClose`), with a token held from before. A run whose
 *   start has not answered yet is left open, and the next game's start closes it.
 */
export function useGameRuns(owner: string | null): GameRuns {
  const held = useRef<HeldToken | null>(null);
  const open = useRef<OpenRun | null>(null);
  const { mutate: start } = useMutation({
    mutationKey: gameKeys.startRun(),
    scope: { id: RUNS_IN_TURN },
    mutationFn: startInTurn,
    onError: warn,
  });
  const finish = useMutation({
    mutationKey: gameKeys.finishRun(),
    scope: { id: RUNS_IN_TURN },
    mutationFn: finishInTurn,
    // The API keeps the first result it is sent, so one sent again is safe: a failure that may
    // pass (a network's, a 5xx, a 429) is tried again, briefly, since the next game's start waits
    // on it.
    retry: (failures, error) => failures < FINISH_RETRIES && mayPass(error),
    onError: warn,
  });
  const { mutate: sendResult } = finish;

  useEffect(() => {
    if (owner === null) {
      return;
    }

    holdToken(owner, held);
    const every = setInterval(() => holdToken(owner, held), TOKEN_HOLD_EVERY);

    return () => clearInterval(every);
  }, [owner]);

  useEffect(() => {
    const onPageHide = () => {
      const run = open.current;

      if (run !== null) {
        sendOnClose(run, held.current);
      }
    };

    window.addEventListener('pagehide', onPageHide);

    return () => window.removeEventListener('pagehide', onPageHide);
  }, []);

  const begin = useCallback(
    ({ level, tuningChanged, played }: BeginRunParams): GameRun => {
      if (owner === null) {
        return NO_RUN;
      }

      const run: OpenRun = { uid: owner, id: null, ended: false, played };
      open.current = run;
      start({ run, level, tuningChanged });

      const handle: GameRun = {
        end: (ending) => {
          if (run.ended) {
            return;
          }
          run.ended = true;
          if (open.current === run) {
            open.current = null;
          }
          sendResult({
            run,
            handle,
            result: runResult(run.played(), ending),
            heldToken: () => (held.current?.uid === run.uid ? held.current.token : null),
          });
        },
      };

      return handle;
    },
    [owner, start, sendResult],
  );

  const ended = finish.variables;
  const answer = finish.data;
  const exited = useMemo(
    () =>
      ended?.result.ending === 'exit' && answer
        ? { run: ended.handle, finished: answer }
        : undefined,
    [ended, answer],
  );

  return useMemo(() => ({ begin, exited }), [begin, exited]);
}

/** Starts `run`, unless its game is too far along for that: then it has none. */
async function startInTurn({ run, level, tuningChanged }: StartParams): Promise<void> {
  if (startsTooLate(run.played())) {
    return;
  }

  const { id } = await startRun({
    uid: run.uid,
    level,
    contentVersion: contentVersion(CONTENT, level),
    tuningChanged,
  });
  run.id = id;
}

/** Sends `run`'s result, if it was started: else there is nothing to end. */
async function finishInTurn({ run, result, heldToken }: FinishParams): Promise<FinishedRun | null> {
  if (run.id === null) {
    return null;
  }

  return finishRun({ uid: run.uid, id: run.id, result, heldToken: heldToken() });
}

/**
 * The page is closing with `run` open: its result goes now, with `keepalive`, if the API has
 * started it and a token of its player's is at hand. The request is made before this returns.
 */
function sendOnClose(run: OpenRun, token: HeldToken | null): void {
  if (run.ended || run.id === null || token?.uid !== run.uid) {
    return;
  }

  run.ended = true;
  finishRunOnClose({
    token: token.token,
    id: run.id,
    result: runResult(run.played(), 'left'),
  }).catch(
    // An unloading page is told its request was called off, though it goes on and may arrive.
    () => {},
  );
}

/** Keeps the player's token at hand (`HeldToken`), for a result sent as the page closes. */
function holdToken(uid: string, held: RefObject<HeldToken | null>): void {
  idTokenOf(uid).then(
    (token) => {
      if (token !== null) {
        held.current = { uid, token };
      }
    },
    () => {},
  );
}

/**
 * Whether `error` may pass: not the API's refusal (a 4xx), nor a player gone. A 429 says only that
 * the player's address sent too many requests just now: it passes in a moment (its `Retry-After`
 * is a second), as the first retry comes.
 */
function mayPass(error: Error): boolean {
  const refused = isApiError(error) && error.status < 500 && error.status !== TOO_MANY_REQUESTS;

  return !wasAbandoned(error) && !refused;
}

function warn(error: Error): void {
  if (!wasAbandoned(error)) {
    console.warn('Could not keep the game’s run on the player’s account.', error);
  }
}
