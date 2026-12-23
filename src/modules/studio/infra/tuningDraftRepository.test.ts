import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isApiError } from '@/lib/apiClient';
import type { ApiConfig } from '@/lib/apiConfig';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  getTuningDraft,
  sendTuningDraft,
  sendTuningDraftOnClose,
  wasAbandoned,
} from '@/modules/studio/infra/tuningDraftRepository';

// The API stands in: the test says what `GET`, `PUT` and `DELETE /v1/workbench/tuning-draft` answer.
const api = vi.hoisted(() => ({
  GET: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  PUT: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  DELETE: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  config: { ok: true, baseUrl: 'https://api.example.com' } as ApiConfig,
}));

vi.mock('@/modules/studio/infra/workbench.api', () => ({
  workbenchApi: { GET: api.GET, PUT: api.PUT, DELETE: api.DELETE },
  TUNING_DRAFT_PATH: '/v1/workbench/tuning-draft',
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

const DRAFT: Tuning = { ...DEFAULT_TUNING, squad: { ...DEFAULT_TUNING.squad, volleyGap: 1.5 } };
const UPDATED = '2026-12-17T12:00:00+00:00';

function answers(status: number, body: unknown) {
  const response = new Response(null, { status });

  return response.ok ? { data: body, response } : { error: body, response };
}

beforeEach(() => {
  api.GET.mockReset();
  api.PUT.mockReset();
  api.DELETE.mockReset();
  api.config = { ok: true, baseUrl: 'https://api.example.com' };
  firebase.currentUser = signedIn('u1');
});

afterEach(() => vi.unstubAllGlobals());

describe('getTuningDraft', () => {
  it('reads the admin’s draft with their own token, setting by setting', async () => {
    api.GET.mockResolvedValue(
      answers(200, {
        draft: { ...DRAFT, drones: { ...DRAFT.drones, range: 999 } },
        updated_at: UPDATED,
      }),
    );
    const signal = new AbortController().signal;

    await expect(getTuningDraft({ uid: 'u1', signal })).resolves.toEqual({
      // A setting out of range is its default alone.
      tuning: { ...DRAFT, drones: { ...DRAFT.drones, range: DEFAULT_TUNING.drones.range } },
      updatedAt: UPDATED,
    });
    expect(api.GET).toHaveBeenCalledWith('/v1/workbench/tuning-draft', {
      headers: { Authorization: 'Bearer token-of-u1' },
      signal,
    });
  });

  it('reads an account with no draft as none', async () => {
    api.GET.mockResolvedValue(answers(200, { draft: null, updated_at: null }));

    await expect(getTuningDraft({ uid: 'u1' })).resolves.toEqual({ tuning: null, updatedAt: null });
  });

  it('sends nothing once someone else is signed in, and says the admin went', async () => {
    firebase.currentUser = signedIn('u2');

    const failure = await getTuningDraft({ uid: 'u1' }).catch((error: unknown) => error);

    expect(wasAbandoned(failure)).toBe(true);
    expect(api.GET).not.toHaveBeenCalled();
  });

  it('passes a refusal on, as the API said it', async () => {
    api.GET.mockResolvedValue(answers(403, { error: 'only an admin may do this' }));

    const failure = await getTuningDraft({ uid: 'u1' }).catch((error: unknown) => error);

    expect(isApiError(failure) && failure.status).toBe(403);
    expect(wasAbandoned(failure)).toBe(false);
  });
});

describe('sendTuningDraft', () => {
  it('keeps the whole draft, with the admin’s token, and gives the account’s copy back', async () => {
    api.PUT.mockResolvedValue(answers(200, { draft: DRAFT, updated_at: UPDATED }));

    await expect(sendTuningDraft({ uid: 'u1', tuning: DRAFT })).resolves.toEqual({
      tuning: DRAFT,
      updatedAt: UPDATED,
    });
    expect(api.PUT).toHaveBeenCalledWith('/v1/workbench/tuning-draft', {
      headers: { Authorization: 'Bearer token-of-u1' },
      body: { draft: DRAFT },
    });
    expect(api.DELETE).not.toHaveBeenCalled();
  });

  it('throws the account’s draft away when this browser holds none', async () => {
    api.DELETE.mockResolvedValue(answers(204, undefined));

    await expect(sendTuningDraft({ uid: 'u1', tuning: null })).resolves.toEqual({
      tuning: null,
      updatedAt: null,
    });
    expect(api.DELETE).toHaveBeenCalledWith('/v1/workbench/tuning-draft', {
      headers: { Authorization: 'Bearer token-of-u1' },
    });
  });

  it('passes a failure on', async () => {
    api.PUT.mockResolvedValue(answers(413, { error: '`draft` is too large' }));

    const failure = await sendTuningDraft({ uid: 'u1', tuning: DRAFT }).catch((e: unknown) => e);

    expect(isApiError(failure) && failure.status).toBe(413);
  });
});

describe('sendTuningDraftOnClose', () => {
  it('sends the draft before it returns, with keepalive and the token it is given', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response(JSON.stringify({ draft: DRAFT, updated_at: UPDATED }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetch);

    const answer = sendTuningDraftOnClose({ token: 'held', tuning: DRAFT });

    // Already sent: nothing was waited for first.
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      'https://api.example.com/v1/workbench/tuning-draft',
      {
        method: 'PUT',
        keepalive: true,
        headers: { Authorization: 'Bearer held', 'Content-Type': 'application/json' },
        body: JSON.stringify({ draft: DRAFT }),
      },
    );
    await expect(answer).resolves.toEqual({ tuning: DRAFT, updatedAt: UPDATED });
  });

  it('throws the account’s draft away when this browser holds none', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);

    await expect(sendTuningDraftOnClose({ token: 'held', tuning: null })).resolves.toEqual({
      tuning: null,
      updatedAt: null,
    });
    expect(fetch).toHaveBeenCalledWith('https://api.example.com/v1/workbench/tuning-draft', {
      method: 'DELETE',
      keepalive: true,
      headers: { Authorization: 'Bearer held' },
    });
  });

  it('fails with what the API said when it refuses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof globalThis.fetch>(
        async () => new Response(JSON.stringify({ error: 'expired' }), { status: 401 }),
      ),
    );

    const failure = await sendTuningDraftOnClose({ token: 'old', tuning: DRAFT }).catch(
      (error: unknown) => error,
    );

    expect(isApiError(failure) && failure.status).toBe(401);
  });

  it('sends nothing with no API', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal('fetch', fetch);
    api.config = { ok: false, reason: 'unset' };

    await expect(sendTuningDraftOnClose({ token: 'held', tuning: DRAFT })).rejects.toThrow(
      /not configured/,
    );
    expect(fetch).not.toHaveBeenCalled();
  });
});
