import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError } from '@/lib/apiClient';
import { CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import type {
  FinishedRun,
  FinishRunOnCloseParams,
  FinishRunParams,
  StartedRun,
  StartRunParams,
} from '@/modules/game/infra/runsRepository';
import { contentVersion } from '@/modules/game/lib/contentVersion';
import type { PlayedGame } from '@/modules/game/lib/run';
import { type BeginRunParams, useGameRuns } from './useGameRuns';

// The API stands in: the test says what a start and a result answer, and when.
const api = vi.hoisted(() => ({
  startRun: vi.fn<(params: StartRunParams) => Promise<StartedRun>>(),
  finishRun: vi.fn<(params: FinishRunParams) => Promise<FinishedRun>>(),
  finishRunOnClose: vi.fn<(params: FinishRunOnCloseParams) => Promise<void>>(),
}));

vi.mock('@/modules/game/infra/runsRepository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/game/infra/runsRepository')>()),
  startRun: api.startRun,
  finishRun: api.finishRun,
  finishRunOnClose: api.finishRunOnClose,
}));

// Firebase stands in too: the token held for a page that closes is the signed-in player's.
const firebase = vi.hoisted(() => ({
  currentUser: null as { uid: string; getIdToken: () => Promise<string> } | null,
}));

vi.mock('@/lib/firebase', () => ({
  getFirebaseAuth: () => ({ currentUser: firebase.currentUser }),
}));

const NO_BEST: FinishedRun = { best: null, newBest: false, place: null };

/** A promise the test settles: `settle` with its value, or `fail`. */
interface Deferred<T> {
  promise: Promise<T>;
  settle: (value: T) => void;
  fail: (error: Error) => void;
}

function deferred<T>(): Deferred<T> {
  let settle: (value: T) => void = () => {};
  let fail: (error: Error) => void = () => {};
  const promise = new Promise<T>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });

  return { promise, settle, fail };
}

/** A game as `GameView` begins one, on the game's level: `played` is how far it has come. */
interface TestGame {
  params: BeginRunParams;
  played: PlayedGame;
}

/** A game just begun: nothing played yet. */
function aGame(): TestGame {
  const game: TestGame = {
    params: { level: GAME_LEVEL, tuningChanged: false, played: () => game.played },
    played: { enemiesDown: 0, deaths: 0, gameSeconds: 0 },
  };

  return game;
}

/** What the test's games come to as they end. */
const PLAYED: PlayedGame = { enemiesDown: 5, deaths: 1, gameSeconds: 42.5 };

/** Lets every start and result queued so far go out and be answered. */
const settled = () => act(() => new Promise((done) => setTimeout(done, 0)));

let queryClient: QueryClient;

function renderRuns(owner: string | null) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  return renderHook(({ uid }) => useGameRuns(uid), { wrapper, initialProps: { uid: owner } });
}

beforeEach(() => {
  queryClient = new QueryClient();
  api.startRun.mockReset().mockResolvedValue({ id: 'run-1' });
  api.finishRun.mockReset().mockResolvedValue(NO_BEST);
  api.finishRunOnClose.mockReset().mockResolvedValue();
  firebase.currentUser = { uid: 'u1', getIdToken: async () => 'token-of-u1' };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  queryClient.clear();
  vi.restoreAllMocks();
});

describe('useGameRuns', () => {
  it('keeps no run for a game with nobody to keep it for', async () => {
    const { result } = renderRuns(null);

    act(() => result.current.begin(aGame().params).end('exit'));
    await settled();

    expect(api.startRun).not.toHaveBeenCalled();
    expect(api.finishRun).not.toHaveBeenCalled();
    expect(result.current.exited).toBeUndefined();
  });

  it('starts a run as a game begins, and sends its result once as it ends', async () => {
    api.finishRun.mockResolvedValue({ best: null, newBest: false, place: null });
    const { result } = renderRuns('u1');

    const game = aGame();
    const run = result.current.begin(game.params);
    await settled();
    expect(api.startRun).toHaveBeenCalledExactlyOnceWith({
      uid: 'u1',
      level: GAME_LEVEL,
      contentVersion: contentVersion(CONTENT, GAME_LEVEL),
      tuningChanged: false,
    });

    game.played = PLAYED;
    act(() => {
      run.end('exit');
      run.end('exit');
    });
    await settled();

    expect(api.finishRun).toHaveBeenCalledExactlyOnceWith({
      uid: 'u1',
      id: 'run-1',
      result: { enemies_down: 5, deaths: 1, game_seconds: 42.5, ending: 'exit' },
      heldToken: 'token-of-u1',
    });
  });

  it('gives the best a game ended by Exit came to, naming its run, and nothing for one that started over', async () => {
    const best = { best: null, newBest: true, place: null } satisfies FinishedRun;
    api.finishRun.mockResolvedValue(best);
    const { result } = renderRuns('u1');

    const first = result.current.begin(aGame().params);
    act(() => first.end('restart'));
    await settled();
    expect(api.finishRun).toHaveBeenCalledTimes(1);
    expect(result.current.exited).toBeUndefined();

    const second = result.current.begin(aGame().params);
    act(() => second.end('exit'));
    await settled();
    expect(result.current.exited?.run).toBe(second);
    expect(result.current.exited?.finished).toEqual(best);

    // The next game's result is on its way: the answer at hand is no longer the last one.
    const third = result.current.begin(aGame().params);
    api.finishRun.mockReturnValueOnce(new Promise(() => {}));
    act(() => third.end('exit'));
    await settled();
    expect(api.finishRun).toHaveBeenCalledTimes(3);
    expect(result.current.exited).toBeUndefined();
  });

  it('sends a game’s result before the next game’s start', async () => {
    const finishing = deferred<FinishedRun>();
    api.finishRun.mockReturnValueOnce(finishing.promise);
    api.startRun.mockResolvedValueOnce({ id: 'run-1' }).mockResolvedValueOnce({ id: 'run-2' });
    const { result } = renderRuns('u1');

    const first = result.current.begin(aGame().params);
    await settled();
    act(() => first.end('restart'));
    result.current.begin(aGame().params);
    await settled();

    // The next game's start waits for the last game's result: sent first, it would close that run.
    expect(api.finishRun).toHaveBeenCalledTimes(1);
    expect(api.startRun).toHaveBeenCalledTimes(1);

    finishing.settle(NO_BEST);
    await settled();
    expect(api.startRun).toHaveBeenCalledTimes(2);
  });

  it('keeps no run of a game whose start would go out too late', async () => {
    const finishing = deferred<FinishedRun>();
    api.finishRun.mockReturnValueOnce(finishing.promise);
    const { result } = renderRuns('u1');

    const first = result.current.begin(aGame().params);
    await settled();
    act(() => first.end('restart'));
    // The next game plays on while its start waits behind that result.
    const next = aGame();
    const second = result.current.begin(next.params);
    next.played = { enemiesDown: 2, deaths: 0, gameSeconds: 11 };
    finishing.settle(NO_BEST);
    await settled();
    act(() => second.end('exit'));
    await settled();

    expect(api.startRun).toHaveBeenCalledTimes(1);
    expect(api.finishRun).toHaveBeenCalledTimes(1);
  });

  it('sends a result again that was turned away for too many requests, and no other refusal', async () => {
    api.finishRun
      .mockRejectedValueOnce(apiError(429, { error: 'too many requests from your address' }))
      .mockRejectedValueOnce(apiError(403, { error: 'this sign-in has no account yet' }));
    const { result } = renderRuns('u1');
    const run = result.current.begin(aGame().params);
    await settled();

    act(() => run.end('exit'));
    await vi.waitFor(() => expect(api.finishRun).toHaveBeenCalledTimes(2), { timeout: 3000 });
    // The second answer is a refusal that will not pass: sent no more, however long it waits.
    await act(() => new Promise((done) => setTimeout(done, 2500)));

    expect(api.finishRun).toHaveBeenCalledTimes(2);
    expect(console.warn).toHaveBeenCalled();
  });

  it('sends no result for a run that never started, and the game plays on', async () => {
    api.startRun.mockRejectedValue(apiError(429, { error: 'too many runs started' }));
    const { result } = renderRuns('u1');

    const run = result.current.begin(aGame().params);
    await settled();
    act(() => run.end('exit'));
    await settled();

    expect(api.finishRun).not.toHaveBeenCalled();
    expect(result.current.exited).toBeUndefined();
    expect(console.warn).toHaveBeenCalled();
  });

  it('sends the result with the token held from before, once the player has signed out', async () => {
    const { result } = renderRuns('u1');
    const run = result.current.begin(aGame().params);
    await settled();

    firebase.currentUser = null;
    act(() => run.end('left'));
    await settled();

    expect(api.finishRun).toHaveBeenCalledWith(
      expect.objectContaining({ heldToken: 'token-of-u1' }),
    );
  });

  it('sends the open run’s result as the page closes, with keepalive, and only then', async () => {
    const { result } = renderRuns('u1');
    const game = aGame();
    const run = result.current.begin(game.params);
    await settled();
    game.played = PLAYED;

    // Hidden, the game goes on: nothing is sent.
    document.dispatchEvent(new Event('visibilitychange'));
    expect(api.finishRunOnClose).not.toHaveBeenCalled();

    window.dispatchEvent(new PageTransitionEvent('pagehide'));
    expect(api.finishRunOnClose).toHaveBeenCalledExactlyOnceWith({
      token: 'token-of-u1',
      id: 'run-1',
      result: { enemies_down: 5, deaths: 1, game_seconds: 42.5, ending: 'left' },
    });

    act(() => run.end('left'));
    await settled();
    expect(api.finishRun).not.toHaveBeenCalled();
  });

  it('sends nothing as the page closes while the run’s start has not answered', async () => {
    const starting = deferred<StartedRun>();
    api.startRun.mockReturnValueOnce(starting.promise);
    const { result } = renderRuns('u1');
    result.current.begin(aGame().params);
    await settled();

    window.dispatchEvent(new PageTransitionEvent('pagehide'));

    expect(api.finishRunOnClose).not.toHaveBeenCalled();
    starting.settle({ id: 'run-1' });
  });
});
