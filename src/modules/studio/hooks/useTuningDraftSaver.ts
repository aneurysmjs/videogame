import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { idTokenOf } from '@/lib/apiClient';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  clearTuning,
  loadDraft,
  loadDraftMark,
  saveDraftMark,
  saveTuning,
} from '@/modules/studio/infra/tuning.storage';
import { sendTuningDraftOnClose, wasAbandoned } from '@/modules/studio/infra/tuningDraftRepository';
import { keepAnswer, useSaveTuningDraft } from './useSaveTuningDraft';
import { useTuningDraftOwner } from './useTuningDraftOwner';

/**
 * How long the editor's draft waits after a change before it is sent to the admin's account: a
 * slider moved sends once it stops, not on every step of the way.
 */
export const DRAFT_SAVE_DELAY = 1000;

/** How saving the draft on the admin's account is going. */
export type DraftSaveStatus = 'saving' | 'saved' | 'failed';

/** What the editor keeps its draft through. */
export interface TuningDraftSaver {
  /** Keep a change: in this browser at once, on the admin's account once the changes stop. */
  keep: (tuning: Tuning) => void;
  /** Throw the draft away (Save to project): in this browser and on the account, at once. */
  discard: () => void;
  /** How saving on the account is going; undefined with no account to save on, or nothing to say. */
  status: DraftSaveStatus | undefined;
}

/** The admin's ID token, kept at hand for a page being closed, which cannot wait for Firebase. */
interface HeldToken {
  uid: string;
  token: string;
}

/**
 * Keeps the editor's draft: in localStorage on every change, as before, and, for an admin with an
 * API (`useTuningDraftOwner`), on their account too. `Home` holds it, for as long as it shows the
 * admin's game, and hands it to `GameView`; `settled` says their account's copy has been read
 * (`useStartingTuning`), or the read has failed.
 *
 * - **Sends are debounced** (`DRAFT_SAVE_DELAY`), and each sends the whole draft as it is when its
 *   turn comes (`useSaveTuningDraft`). Save to project's throwing away is sent at once.
 * - **A draft not sent yet once the read has settled** (a send that failed, or one the read
 *   decided on) is sent at once.
 * - **Leaving the game** (another page, signing out) sends a change still waiting, at once.
 * - **Closing the page, or hiding it** (`pagehide`, `visibilitychange`), with a change not sent
 *   yet, sends it with `keepalive` (`sendTuningDraftOnClose`), with a token kept from before,
 *   and marks it `closing`: sent, its answer maybe never heard. If the page is still there to
 *   hear it, the answer marks it as any send's does, and coming back sends what is still not sent.
 *   A page being unloaded is told its request was called off, though the request goes on and may
 *   arrive: its draft stays `closing`, for the next read to tell (`settleDraft`).
 */
export function useTuningDraftSaver(settled: boolean): TuningDraftSaver {
  const owner = useTuningDraftOwner();
  const save = useSaveTuningDraft(warn);
  const { mutate } = save;
  const [waiting, setWaiting] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef<HeldToken | null>(null);

  const stopWaiting = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    setWaiting(false);
  }, []);

  const send = useCallback(
    (uid: string) => {
      stopWaiting();
      holdToken(uid, held);
      mutate({ uid });
    },
    [mutate, stopWaiting],
  );

  const keep = useCallback(
    (tuning: Tuning) => {
      saveTuning(tuning, owner);

      if (owner === null) {
        return;
      }
      if (timer.current === null) {
        // The first change in a while: a token from long ago may have expired by the time the
        // page closes.
        holdToken(owner, held);
      } else {
        clearTimeout(timer.current);
      }
      timer.current = setTimeout(() => send(owner), DRAFT_SAVE_DELAY);
      setWaiting(true);
    },
    [owner, send],
  );

  const discard = useCallback(() => {
    clearTuning(owner);

    if (owner !== null) {
      send(owner);
    }
  }, [owner, send]);

  useEffect(() => {
    if (owner === null) {
      return;
    }

    holdToken(owner, held);
    if (settled && isUnsent(owner)) {
      mutate({ uid: owner });
    }

    // The page is being unloaded, not only hidden: the request sent as it goes outlives it, even
    // as the page is told it was called off.
    let leaving = false;
    const onHide = () => {
      stopWaiting();
      sendOnClose(owner, held.current)?.catch(() => {
        // Called off as the page unloads, it may still arrive: the next read tells.
        if (!leaving) {
          unsentAgain(owner);
        }
      });
    };
    const onPageHide = (event: PageTransitionEvent) => {
      leaving = event.persisted !== true;
      onHide();
    };
    const onPageShow = () => {
      leaving = false;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        onHide();
      } else if (isUnsent(owner)) {
        send(owner);
      }
    };

    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibility);

      // Leaving the game with a change still waiting: it goes now.
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
        mutate({ uid: owner });
      }
    };
  }, [owner, settled, send, stopWaiting, mutate]);

  return { keep, discard, status: owner === null ? undefined : statusOf(waiting, save) };
}

interface SaveState {
  status: 'idle' | 'pending' | 'success' | 'error';
  error: Error | null;
}

function statusOf(waiting: boolean, { status, error }: SaveState): DraftSaveStatus | undefined {
  if (waiting || status === 'pending') {
    return 'saving';
  }
  if (status === 'error') {
    return wasAbandoned(error) ? undefined : 'failed';
  }

  return status === 'success' ? 'saved' : undefined;
}

/** Whether the draft here is the admin `uid`'s, and not sent yet. */
function isUnsent(uid: string): boolean {
  const mark = loadDraftMark();

  return mark?.uid === uid && mark.state === 'unsent';
}

/** Keeps the admin's token at hand (`HeldToken`), for a send as the page closes. */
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
 * The page is being closed or hidden: a draft of the admin `uid`'s not sent yet goes now, with
 * `keepalive`, and is marked `closing` until an answer is heard, which marks it as any send's
 * does. The request is made before this returns: nothing here waits. Null when nothing was sent;
 * else what fails if the send does (the caller decides what that means).
 */
function sendOnClose(uid: string, token: HeldToken | null): Promise<void> | null {
  const mark = loadDraftMark();

  if (mark?.uid !== uid || mark.state !== 'unsent' || token?.uid !== uid) {
    return null;
  }

  const tuning = loadDraft();

  saveDraftMark({ ...mark, state: 'closing' });

  return sendTuningDraftOnClose({ token: token.token, tuning }).then((answer) =>
    keepAnswer({ uid, sent: tuning, answer }),
  );
}

/** A draft sent as the page was hidden, which did not arrive: still to be sent. */
function unsentAgain(uid: string): void {
  const mark = loadDraftMark();

  if (mark?.uid === uid && mark.state === 'closing') {
    saveDraftMark({ ...mark, state: 'unsent' });
  }
}

function warn(error: Error): void {
  console.warn('Could not save the tuning draft on the admin’s account.', error);
}
