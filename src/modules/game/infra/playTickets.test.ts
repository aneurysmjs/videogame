import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isApiError } from '@/lib/apiClient';
import type { PlayTicket } from '@/modules/game/infra/play.types';
import { requestPlayTicket } from '@/modules/game/infra/playTickets';

// The API stands in: the test says what `POST /v1/play/tickets` answers.
const api = vi.hoisted(() => ({ POST: vi.fn<(...args: unknown[]) => Promise<unknown>>() }));

vi.mock('@/modules/game/infra/play.api', () => ({
  playApi: { POST: api.POST },
  PLAY_TICKETS_PATH: '/v1/play/tickets',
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

/** What the API hands out: the ticket is opaque here, so any string stands in for it. */
const TICKET: PlayTicket = {
  ticket: 'header.claims.signature',
  expires_at: '2026-12-15T12:01:00+00:00',
  url: 'wss://videogame-api.example.com/play',
};

beforeEach(() => {
  api.POST.mockReset();
  firebase.currentUser = signedIn('u1');
});

describe('requestPlayTicket', () => {
  it('asks for a ticket to join a room by its code, with the player’s own token', async () => {
    api.POST.mockResolvedValue(answers(200, TICKET));
    const signal = new AbortController().signal;

    await expect(
      requestPlayTicket({ uid: 'u1', destination: { room: 'K7QF3M' }, signal }),
    ).resolves.toEqual(TICKET);
    expect(api.POST).toHaveBeenCalledExactlyOnceWith('/v1/play/tickets', {
      headers: { Authorization: 'Bearer token-of-u1' },
      body: { room: 'K7QF3M' },
      signal,
    });
  });

  it('asks for a ticket to make a room on a level', async () => {
    api.POST.mockResolvedValue(answers(200, TICKET));

    await expect(
      requestPlayTicket({ uid: 'u1', destination: { room: null, level: 'yard' } }),
    ).resolves.toEqual(TICKET);
    expect(api.POST).toHaveBeenCalledExactlyOnceWith('/v1/play/tickets', {
      headers: { Authorization: 'Bearer token-of-u1' },
      body: { room: null, level: 'yard' },
      signal: undefined,
    });
  });

  it('asks for nothing once someone else is signed in', async () => {
    firebase.currentUser = signedIn('u2');

    await expect(requestPlayTicket({ uid: 'u1', destination: { room: 'K7QF3M' } })).rejects.toThrow(
      'not the one signed in',
    );
    expect(api.POST).not.toHaveBeenCalled();
  });

  it('fails with the API’s refusal while multiplayer is off', async () => {
    api.POST.mockResolvedValue(answers(503, { error: 'multiplayer is not set up on this server' }));

    await expect(
      requestPlayTicket({ uid: 'u1', destination: { room: null, level: 'yard' } }),
    ).rejects.toSatisfy(
      (error) =>
        isApiError(error) &&
        error.status === 503 &&
        error.message === 'multiplayer is not set up on this server',
    );
  });

  it('fails with the API’s refusal of a code it does not take', async () => {
    api.POST.mockResolvedValue(
      answers(400, {
        error: "invalid `room`: must be a room's code: 6 capital letters and digits",
      }),
    );

    await expect(
      requestPlayTicket({ uid: 'u1', destination: { room: 'k7qf3m' } }),
    ).rejects.toSatisfy((error) => isApiError(error) && error.status === 400);
  });
});
