import { type QueryClient, queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { isApiError } from '@/lib/apiClient';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  keepSettled,
  loadDraft,
  loadDraftMark,
  loadTuning,
} from '@/modules/studio/infra/tuning.storage';
import { getTuningDraft, wasAbandoned } from '@/modules/studio/infra/tuningDraftRepository';
import {
  type AccountDraft,
  type SettledDraft,
  settleDraft,
} from '@/modules/studio/lib/tuningDraft';
import { studioKeys } from './studioKeys';
import { useTuningDraftOwner } from './useTuningDraftOwner';

/**
 * How long one read of the admin's draft may take before it is given up, and tried once more:
 * the admin's game waits for it, and a read that hangs must not keep them out of it.
 */
export const DRAFT_READ_WAIT = 4 * 1000;

/**
 * The tuning draft of the admin `owner`, read from their account and settled with this browser's
 * (`settleDraft`), each time their game is opened: what it decides is written into localStorage as
 * it is read, so the draft their game starts from is in this browser by then. Nothing for nobody.
 *
 * - **A send still on its way is waited for first** (one queued as the game was left, say), so
 *   the read cannot answer with the account's copy from before it.
 * - **Not kept once nobody uses it** (`gcTime` 0): the next game opened reads it again, which is
 *   how a change made on another browser reaches this one.
 * - A read that fails, or takes longer than `DRAFT_READ_WAIT`, is tried once more; a refusal (a
 *   4xx) is not. Failed, it leaves this browser's draft and its mark as they were.
 */
export function tuningDraftQueryOptions(owner: string | null) {
  return queryOptions({
    queryKey: studioKeys.tuningDraft(owner ?? ''),
    queryFn: owner ? ({ client, signal }) => readAndSettle(client, owner, signal) : skipToken,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retryOnMount: false,
    retry: (failures, error) => failures < 1 && !refused(error),
  });
}

/** The tuning an admin's game starts from, once it is known. */
export interface StartingTuning {
  /** The admin's draft is being read from their account: their game waits for it. */
  pending: boolean;
  /** This browser's draft, as the read left it (the defaults while it holds none). */
  tuning: Tuning;
}

/**
 * What the signed-in admin's game starts from: this browser's draft, once their account's copy
 * has been read and settled with it (`pending` until then). With no API, at once. A read that
 * failed leaves this browser's draft as it was, and the game starts from that.
 */
export function useStartingTuning(): StartingTuning {
  const owner = useTuningDraftOwner();
  const { isPending, error } = useQuery(tuningDraftQueryOptions(owner));
  const pending = owner !== null && isPending;
  // Read as it is now, not kept: the read, once settled, may have changed it, and so may the
  // editor since. A game takes it only as it starts.
  const tuning = pending ? DEFAULT_TUNING : loadTuning();

  useEffect(() => {
    if (error) {
      console.warn('Could not read the admin’s tuning draft from the videogame API.', error);
    }
  }, [error]);

  return { pending, tuning };
}

/**
 * Resolves once no send of a draft is on its way (or waiting its turn); fails as `signal` is
 * aborted, so a send that hangs holds the read no longer than the read's own wait.
 */
function sendsDone(client: QueryClient, signal: AbortSignal): Promise<void> {
  const sending = () => client.isMutating({ mutationKey: studioKeys.saveTuningDraft() }) > 0;

  if (!sending()) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const stop = client.getMutationCache().subscribe(() => {
      if (!sending()) {
        finish();
        resolve();
      }
    });
    const giveUp = () => {
      finish();
      reject(signal.reason);
    };

    function finish() {
      stop();
      signal.removeEventListener('abort', giveUp);
    }

    signal.addEventListener('abort', giveUp, { once: true });
  });
}

/**
 * Reads the account's copy, once no send is on its way, settles it with this browser's, and keeps
 * what that decides. Given up after `DRAFT_READ_WAIT`, the wait for a send included.
 */
async function readAndSettle(
  client: QueryClient,
  uid: string,
  signal: AbortSignal,
): Promise<SettledDraft> {
  const read = new AbortController();
  const callOff = () => read.abort(signal.reason);
  const timer = setTimeout(
    () => read.abort(new DOMException('The draft was not read in time.', 'TimeoutError')),
    DRAFT_READ_WAIT,
  );

  signal.addEventListener('abort', callOff, { once: true });

  try {
    await sendsDone(client, read.signal);

    return settleHere(uid, await getTuningDraft({ uid, signal: read.signal }));
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', callOff);
  }
}

function settleHere(uid: string, answer: AccountDraft): SettledDraft {
  const settled = settleDraft({ uid, local: loadDraft(), mark: loadDraftMark(), answer });

  keepSettled(settled);

  return settled;
}

/** An answer that a second try would get again: a refusal, or the admin gone. */
function refused(error: unknown): boolean {
  return wasAbandoned(error) || (isApiError(error) && error.status >= 400 && error.status < 500);
}
