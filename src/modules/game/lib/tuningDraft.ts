import { sameData } from '@/modules/game/lib/stableJson';
import type { Tuning } from '@/modules/game/lib/tuning';

/**
 * Who wins between the editor's draft in this browser and the copy the API keeps on the admin's
 * account. Pure: `infra/tuning.storage.ts` keeps the draft and its mark, and the hooks in `hooks/`
 * read the API's copy and send this browser's up.
 *
 * No clocks are compared. The API's copy wins when there is one, except a change this browser
 * never managed to send, which goes up first. A mark kept beside the draft says which. It names the
 * account it is for: the draft is per browser and the API's per account, so on a browser two admins
 * share, one's unsent draft never goes up as the other's.
 */

/**
 * How this browser's draft stands with the account's copy:
 *
 * - `synced`: it is what the API held when this browser last heard from it.
 * - `unsent`: it was changed (or thrown away, by Save to project) and the API has not taken it.
 * - `closing`: as `unsent`, but sent as the page was closed or hidden, with no answer heard. It
 *   may have arrived: the next read tells (`settleDraft`).
 */
export type DraftState = 'synced' | 'unsent' | 'closing';

/** The mark kept beside the draft. No mark at all is a draft never synced (from before the API). */
export interface DraftMark {
  /** The account whose draft it is, by Firebase uid. */
  uid: string;
  state: DraftState;
  /**
   * The API's `updated_at` for its copy when this browser last heard from it: null while it had
   * none. The API's own clock against itself: a later read that answers the same time says nothing
   * was saved since.
   */
  base: string | null;
}

/** The account's copy, as the API answered it, read into a tuning. */
export interface AccountDraft {
  /** Null while the account has none. */
  tuning: Tuning | null;
  updatedAt: string | null;
}

export interface SettleDraftParams {
  /** The admin signing in. */
  uid: string;
  /** The draft this browser holds: null while it holds none. */
  local: Tuning | null;
  mark: DraftMark | null;
  answer: AccountDraft;
}

/** What a read of the account's copy decides. */
export interface SettledDraft {
  /** The draft the admin's game starts from, and this browser now holds: null for none. */
  tuning: Tuning | null;
  /** This browser's draft, as it now stands with the account's: `unsent` sends it up. */
  mark: DraftMark;
}

/**
 * What the account's copy, just read, makes of this browser's draft, on an admin's sign-in:
 *
 * - **Not sent yet**: this browser's goes up (its draft, or none: a draft thrown away).
 * - **Sent as the page closed**, answer unheard: if the account's copy is this browser's, it
 *   arrived. If the account's is as this browser last heard (`base`), it did not, and it goes up.
 *   Otherwise the account's copy was saved since, from somewhere else, and it wins as below.
 * - **The account has a copy**: it wins, and replaces this browser's.
 * - **The account has none, and this browser's was synced**: it was thrown away elsewhere (Save to
 *   project on another browser), so this browser drops its copy too.
 * - **The account has none, and this browser's draft was never synced**: it goes up.
 *
 * A mark that names another account means this browser holds nothing of this admin's: the draft
 * is the other's, and never goes up as this one's.
 */
export function settleDraft({ uid, local, mark, answer }: SettleDraftParams): SettledDraft {
  const own = mark?.uid === uid ? mark : null;
  const held = mark === null || own ? local : null;
  const sendUp: SettledDraft = {
    tuning: held,
    mark: { uid, state: 'unsent', base: answer.updatedAt },
  };

  if (own?.state === 'unsent') {
    return sendUp;
  }

  if (own?.state === 'closing') {
    if (sameDraft(held, answer.tuning)) {
      return { tuning: held, mark: { uid, state: 'synced', base: answer.updatedAt } };
    }
    if (answer.updatedAt === own.base) {
      return sendUp;
    }
  }

  if (answer.tuning !== null || own || held === null) {
    return { tuning: answer.tuning, mark: { uid, state: 'synced', base: answer.updatedAt } };
  }

  return sendUp;
}

/** Whether two drafts are the same (none and none included), whatever their numbers' noise. */
export function sameDraft(a: Tuning | null, b: Tuning | null): boolean {
  return a === null || b === null ? a === b : sameData(a, b);
}

/** The mark once `sent` was answered (at `updatedAt`), while this browser now holds `held`. */
export interface AnsweredParams {
  mark: DraftMark;
  sent: Tuning | null;
  held: Tuning | null;
  updatedAt: string | null;
}

/**
 * The mark after a save's answer: synced if this browser still holds what was sent; if it was
 * changed meanwhile, still to be sent (or still `closing`, sent as the page was hidden). The
 * answer is now the last this browser heard of the account's copy either way.
 */
export function markAnswered({ mark, sent, held, updatedAt }: AnsweredParams): DraftMark {
  if (sameDraft(sent, held)) {
    return { uid: mark.uid, state: 'synced', base: updatedAt };
  }

  return { uid: mark.uid, state: mark.state === 'closing' ? 'closing' : 'unsent', base: updatedAt };
}
