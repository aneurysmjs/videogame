import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isApiError } from '@/lib/apiClient';
import type { ApiConfig } from '@/lib/apiConfig';
import type { PersonalBest } from '@/modules/game/infra/runs.types';
import {
  finishRun,
  finishRunOnClose,
  startRun,
  wasAbandoned,
} from '@/modules/game/infra/runsRepository';
import type { RunResult } from '@/modules/game/lib/run';

// The API stands in: the test says what `POST /v1/runs` and `PUT /v1/runs/{id}/result` answer.
const api = vi.hoisted(() => ({
  POST: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  PUT: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  config: { ok: true, baseUrl: 'https://api.example.com' } as ApiConfig,
}));

vi.mock('@/modules/game/infra/runs.api', () => ({
  runsApi: { POST: api.POST, PUT: api.PUT },
  RUNS_PATH: '/v1/runs',
  RUN_RESULT_PATH: '/v1/runs/{id}/result',
}));
vi.mock('@/lib/apiConfig', () => ({
  get API_CONFIG() {
    return api.config;
  },
}));

// Firebase stands in too: the test says who is signed in, and what their token is.
interface SignedIn {
  uid: string;
  getIdToken: () => Promise<string>;
}

const firebase = vi.hoisted(() => ({ currentUser: null as SignedIn | null }));

vi.mock('@/lib/firebase', () => ({
  getFirebaseAuth: () => ({ currentUser: firebase.currentUser }),
}));

function signedIn(uid: string): SignedIn {
  return { uid, getIdToken: vi.fn<() => Promise<string>>(async () => `token-of-${uid}`) };
}

function answers(status: number, body: unknown) {
  const response = new Response(null, { status });

  return response.ok ? { data: body, response } : { error: body, response };
}

const RUN_ID = '0b7d6c1e-8a43-4f6e-9b1a-2f5c3d4e5f60';
const RESULT: RunResult = { enemies_down: 12, deaths: 3, game_seconds: 184.25, ending: 'exit' };

/** The player's best, made by the run `runId`. */
const bestOf = (runId: string): PersonalBest => ({
  level: 'yard',
  content_version: '3f9a0c1d2e4b5a69',
  run_id: runId,
  enemies_down: 12,
  deaths: 3,
  game_seconds: 184.25,
  achieved_at: '2026-12-18T12:03:10+00:00',
});

/** The API's answer to a result for the run `RUN_ID`, with `best`. */
const finished = (best: PersonalBest | null) => ({ run: { id: RUN_ID }, best });

beforeEach(() => {
  api.POST.mockReset();
  api.PUT.mockReset();
  api.config = { ok: true, baseUrl: 'https://api.example.com' };
  firebase.currentUser = signedIn('u1');
});

afterEach(() => vi.unstubAllGlobals());

describe('startRun', () => {
  it('starts the player’s run with their own token, and gives its id', async () => {
    api.POST.mockResolvedValue(answers(201, { id: RUN_ID }));

    await expect(
      startRun({ uid: 'u1', level: 'yard', contentVersion: 'abc', tuningChanged: false }),
    ).resolves.toEqual({ id: RUN_ID });
    expect(api.POST).toHaveBeenCalledExactlyOnceWith('/v1/runs', {
      headers: { Authorization: 'Bearer token-of-u1' },
      body: { level: 'yard', content_version: 'abc', tuning_changed: false },
    });
  });

  it('starts nothing once someone else is signed in', async () => {
    firebase.currentUser = signedIn('u2');

    const started = startRun({
      uid: 'u1',
      level: 'yard',
      contentVersion: 'abc',
      tuningChanged: true,
    });

    await expect(started).rejects.toSatisfy(wasAbandoned);
    expect(api.POST).not.toHaveBeenCalled();
  });

  it('fails with the API’s refusal', async () => {
    api.POST.mockResolvedValue(answers(429, { error: 'too many runs started' }));

    const started = startRun({
      uid: 'u1',
      level: 'yard',
      contentVersion: 'abc',
      tuningChanged: false,
    });

    await expect(started).rejects.toSatisfy(
      (error) => isApiError(error) && error.status === 429 && !wasAbandoned(error),
    );
  });
});

describe('finishRun', () => {
  it('sends the result with the player’s token, and says whether this game is the best', async () => {
    api.PUT.mockResolvedValue(answers(200, finished(bestOf(RUN_ID))));

    await expect(
      finishRun({ uid: 'u1', id: RUN_ID, result: RESULT, heldToken: 'held' }),
    ).resolves.toEqual({ best: bestOf(RUN_ID), newBest: true });
    expect(api.PUT).toHaveBeenCalledExactlyOnceWith('/v1/runs/{id}/result', {
      params: { path: { id: RUN_ID } },
      headers: { Authorization: 'Bearer token-of-u1' },
      body: RESULT,
    });
  });

  it('gives the best another game made, or none', async () => {
    api.PUT.mockResolvedValueOnce(answers(200, finished(bestOf('another-run'))));
    api.PUT.mockResolvedValueOnce(answers(200, finished(null)));

    await expect(
      finishRun({ uid: 'u1', id: RUN_ID, result: RESULT, heldToken: null }),
    ).resolves.toEqual({ best: bestOf('another-run'), newBest: false });
    await expect(
      finishRun({ uid: 'u1', id: RUN_ID, result: RESULT, heldToken: null }),
    ).resolves.toEqual({ best: null, newBest: false });
  });

  it('sends the token held from before once the player has signed out', async () => {
    firebase.currentUser = null;
    api.PUT.mockResolvedValue(answers(200, finished(null)));

    await finishRun({ uid: 'u1', id: RUN_ID, result: RESULT, heldToken: 'held' });

    expect(api.PUT).toHaveBeenCalledWith(
      '/v1/runs/{id}/result',
      expect.objectContaining({ headers: { Authorization: 'Bearer held' } }),
    );
  });

  it('sends nothing with no token of the player’s at hand', async () => {
    firebase.currentUser = signedIn('u2');

    const sent = finishRun({ uid: 'u1', id: RUN_ID, result: RESULT, heldToken: null });

    await expect(sent).rejects.toSatisfy(wasAbandoned);
    expect(api.PUT).not.toHaveBeenCalled();
  });
});

describe('finishRunOnClose', () => {
  it('sends the result before it returns, with keepalive and the token it is given', () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetch);

    void finishRunOnClose({ token: 'held', id: RUN_ID, result: { ...RESULT, ending: 'left' } });

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `https://api.example.com/v1/runs/${RUN_ID}/result`,
      {
        method: 'PUT',
        keepalive: true,
        headers: { Authorization: 'Bearer held', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...RESULT, ending: 'left' }),
      },
    );
  });

  it('fails with the API’s refusal, and sends nothing with no API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof globalThis.fetch>(
        async () =>
          new Response(JSON.stringify({ error: 'no run of yours has this id' }), { status: 404 }),
      ),
    );

    await expect(finishRunOnClose({ token: 'held', id: RUN_ID, result: RESULT })).rejects.toSatisfy(
      (error) => isApiError(error) && error.status === 404,
    );

    api.config = { ok: false, reason: 'unset' };
    const fetch = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal('fetch', fetch);

    await expect(finishRunOnClose({ token: 'held', id: RUN_ID, result: RESULT })).rejects.toThrow(
      'not configured',
    );
    expect(fetch).not.toHaveBeenCalled();
  });
});
