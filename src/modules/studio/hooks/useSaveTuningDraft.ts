import { useMutation, type UseMutationResult } from '@tanstack/react-query';
import type { Tuning } from '@/modules/game/lib/tuning';
import { loadDraft, loadDraftMark, saveDraftMark } from '@/modules/studio/infra/tuning.storage';
import {
  abandoned,
  sendTuningDraft,
  wasAbandoned,
} from '@/modules/studio/infra/tuningDraftRepository';
import { type AccountDraft, markAnswered } from '@/modules/studio/lib/tuningDraft';
import { studioKeys } from './studioKeys';

export interface SaveTuningDraftParams {
  /** The admin whose draft it is. */
  uid: string;
}

/** The one queue every send of an admin's draft waits its turn in (`useSaveTuningDraft`). */
const SAVES_IN_TURN = 'game.save-tuning-draft';

/**
 * Sends the admin's draft up to their account: what this browser holds when the send's turn
 * comes (`sendHeldDraft`), so however many were asked for, the latest goes.
 *
 * - Sends run one at a time, in the order they were asked for (`scope`), so the API keeps them
 *   in that order, and a draft thrown away (Save to project, a `DELETE`) is never undone by an
 *   earlier `PUT` landing after it.
 * - One whose admin went while it waited is abandoned (`wasAbandoned`): nothing is sent, and the
 *   draft stays here, marked as not sent, for their next sign-in.
 * - `onFailure` is told why any other failed. The draft stays here, marked as not sent: the next
 *   change, or the next sign-in, sends it.
 */
export function useSaveTuningDraft(
  onFailure?: (error: Error) => void,
): UseMutationResult<void, Error, SaveTuningDraftParams> {
  return useMutation({
    mutationKey: studioKeys.saveTuningDraft(),
    scope: { id: SAVES_IN_TURN },
    mutationFn: sendHeldDraft,
    onError: (error) => {
      if (!wasAbandoned(error)) {
        onFailure?.(error);
      }
    },
  });
}

/**
 * Sends the draft this browser holds now as the admin `uid`'s (none: theirs is thrown away), unless
 * the account already has it. Abandoned when the draft is no longer theirs (another admin signed
 * in here, and their read replaced it).
 */
export async function sendHeldDraft({ uid }: SaveTuningDraftParams): Promise<void> {
  const mark = loadDraftMark();

  if (mark?.uid !== uid) {
    throw abandoned('The draft here is no longer this admin’s: it was not sent.');
  }
  if (mark.state === 'synced') {
    return;
  }

  const tuning = loadDraft();

  keepAnswer({ uid, sent: tuning, answer: await sendTuningDraft({ uid, tuning }) });
}

export interface KeepAnswerParams {
  uid: string;
  /** The draft that was sent (null: thrown away). */
  sent: Tuning | null;
  /** The account's copy, as the API answered. */
  answer: AccountDraft;
}

/**
 * Marks the draft as the API's answer to a send leaves it (`markAnswered`): synced if this browser
 * still holds what was sent. Nothing, if the draft here is no longer that admin's.
 */
export function keepAnswer({ uid, sent, answer }: KeepAnswerParams): void {
  const mark = loadDraftMark();

  if (mark?.uid === uid) {
    saveDraftMark(markAnswered({ mark, sent, held: loadDraft(), updatedAt: answer.updatedAt }));
  }
}
