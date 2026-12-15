import { apiError, idTokenOf, unwrap } from '@/lib/apiClient';
import { API_CONFIG } from '@/lib/apiConfig';
import { readSavedTuning } from '@/modules/game/infra/tuning.schema';
import type { Tuning } from '@/modules/game/lib/tuning';
import { TUNING_DRAFT_PATH, workbenchApi } from '@/modules/studio/infra/workbench.api';
import type { AccountDraft } from '@/modules/studio/lib/tuningDraft';

// The one place that talks to the API about the admin's tuning draft. Each call is made for one
// admin (`uid`) and sends their token alone (`idTokenOf`): a call on its way when they signed out
// and someone else in is not sent, so one admin's draft is never read or saved as another's. What
// the API answers is read setting by setting (`readSavedTuning`), as the draft in localStorage is.

export interface GetTuningDraftParams {
  /** The admin whose draft it is, who must still be the one signed in. */
  uid: string;
  signal?: AbortSignal;
}

/** The admin's draft (`GET /v1/workbench/tuning-draft`): a `tuning` of null while they have none. */
export async function getTuningDraft({ uid, signal }: GetTuningDraftParams): Promise<AccountDraft> {
  const headers = await signedBy(uid);

  return accountDraftOf(unwrap(await workbenchApi.GET(TUNING_DRAFT_PATH, { headers, signal })));
}

export interface SendTuningDraftParams {
  /** The admin whose draft it is, who must still be the one signed in. */
  uid: string;
  /** The draft to keep, whole, in place of the account's; null throws the account's away. */
  tuning: Tuning | null;
}

/**
 * Keeps this browser's draft as the admin's (`PUT`), or throws theirs away when this browser holds
 * none (`DELETE`), and gives the account's copy as it now stands.
 */
export async function sendTuningDraft({
  uid,
  tuning,
}: SendTuningDraftParams): Promise<AccountDraft> {
  const headers = await signedBy(uid);

  if (tuning === null) {
    unwrap(await workbenchApi.DELETE(TUNING_DRAFT_PATH, { headers }));

    return NO_DRAFT;
  }

  return accountDraftOf(
    unwrap(await workbenchApi.PUT(TUNING_DRAFT_PATH, { headers, body: { draft: { ...tuning } } })),
  );
}

export interface SendOnCloseParams {
  /** The admin's ID token, already at hand: a page being closed cannot wait for Firebase. */
  token: string;
  tuning: Tuning | null;
}

/**
 * `sendTuningDraft` as the page is closed or hidden (`pagehide`), with `keepalive`, so the request
 * outlives the page. The request goes out before this returns: nothing is awaited first, as
 * nothing awaited would run once the page is gone. `sendBeacon` cannot send the token. The answer,
 * if the page is still there to hear it (it was only hidden), is the account's copy.
 */
export function sendTuningDraftOnClose({
  token,
  tuning,
}: SendOnCloseParams): Promise<AccountDraft> {
  if (!API_CONFIG.ok) {
    return Promise.reject(new Error('The videogame API is not configured: nothing was sent.'));
  }

  const sent = fetch(`${API_CONFIG.baseUrl}${TUNING_DRAFT_PATH}`, {
    method: tuning === null ? 'DELETE' : 'PUT',
    keepalive: true,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(tuning !== null && { 'Content-Type': 'application/json' }),
    },
    ...(tuning !== null && { body: JSON.stringify({ draft: tuning }) }),
  });

  return sent.then(async (response) => {
    const body: unknown =
      response.status === 204 ? undefined : await response.json().catch(() => undefined);

    if (!response.ok) {
      throw apiError(response.status, body);
    }

    return tuning === null ? NO_DRAFT : accountDraftOf(body);
  });
}

/** The name of a call's failure when its admin went (`wasAbandoned`). */
const ABANDONED = 'DraftAbandoned';

/** A failure that says the draft's admin went: signed out, or someone else signed in. */
export function abandoned(message: string): Error {
  return Object.assign(new Error(message), { name: ABANDONED });
}

/** Whether a call failed because its admin went: nothing was sent, and the draft stays here. */
export function wasAbandoned(error: unknown): boolean {
  return error instanceof Error && error.name === ABANDONED;
}

const NO_DRAFT: AccountDraft = { tuning: null, updatedAt: null };

/** What the API answered, read: never trusted, the draft setting by setting. */
function accountDraftOf(body: unknown): AccountDraft {
  const answer = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const { draft, updated_at: updatedAt } = answer;

  return {
    tuning: typeof draft === 'object' && draft !== null ? readSavedTuning(draft) : null,
    updatedAt: typeof updatedAt === 'string' ? updatedAt : null,
  };
}

/** The header that signs a call as `uid`, or a failure when they are no longer the one signed in. */
async function signedBy(uid: string): Promise<Record<string, string>> {
  const token = await idTokenOf(uid);

  if (token === null) {
    throw abandoned('The admin is no longer the one signed in: their draft was not sent for.');
  }

  return { Authorization: `Bearer ${token}` };
}
