import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isApiError } from '@/lib/apiClient';
import { getPreferences, updatePreferences } from '@/modules/settings/infra/preferencesRepository';
import type { Preferences } from '@/modules/settings/infra/settings.types';

// The API stands in: the test says what `GET` and `PATCH /v1/settings/preferences` answer.
const api = vi.hoisted(() => ({
  GET: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  PATCH: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('@/modules/settings/infra/settings.api', () => ({
  settingsApi: { GET: api.GET, PATCH: api.PATCH },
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

const saved: Preferences = {
  theme: 'dark',
  language: 'es',
  updated_at: '2026-12-16T12:00:00+00:00',
};

function answers(status: number, body: unknown) {
  const response = new Response(null, { status });

  return response.ok ? { data: body, response } : { error: body, response };
}

beforeEach(() => {
  api.GET.mockReset();
  api.PATCH.mockReset();
  firebase.currentUser = signedIn('u1');
});

describe('getPreferences', () => {
  it('reads the player’s settings with their own token', async () => {
    api.GET.mockResolvedValue(answers(200, saved));
    const signal = new AbortController().signal;

    await expect(getPreferences({ uid: 'u1', signal })).resolves.toEqual(saved);
    expect(api.GET).toHaveBeenCalledWith('/v1/settings/preferences', {
      headers: { Authorization: 'Bearer token-of-u1' },
      signal,
    });
  });

  it('sends nothing once someone else is signed in', async () => {
    firebase.currentUser = signedIn('u2');

    await expect(getPreferences({ uid: 'u1' })).rejects.toThrow(/no longer the one signed in/);
    expect(api.GET).not.toHaveBeenCalled();
  });

  it('passes a refusal on, as the API said it', async () => {
    api.GET.mockResolvedValue(answers(403, { error: 'this sign-in has no account yet' }));

    const failure = await getPreferences({ uid: 'u1' }).catch((error: unknown) => error);

    expect(isApiError(failure) && failure.status).toBe(403);
  });
});

describe('updatePreferences', () => {
  it('sends the change alone, with the player’s token, and gives the whole set back', async () => {
    api.PATCH.mockResolvedValue(answers(200, saved));

    await expect(updatePreferences({ uid: 'u1', change: { theme: 'dark' } })).resolves.toEqual(
      saved,
    );
    expect(api.PATCH).toHaveBeenCalledWith('/v1/settings/preferences', {
      headers: { Authorization: 'Bearer token-of-u1' },
      body: { theme: 'dark' },
    });
  });

  it('sends nothing with nobody signed in', async () => {
    firebase.currentUser = null;

    await expect(updatePreferences({ uid: 'u1', change: { language: 'ru' } })).rejects.toThrow(
      /no longer the one signed in/,
    );
    expect(api.PATCH).not.toHaveBeenCalled();
  });
});
