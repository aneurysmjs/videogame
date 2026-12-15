import { z } from 'zod';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import { parseSavedTuning } from '@/modules/game/infra/tuning.schema';
import type { Tuning } from '@/modules/game/lib/tuning';
import type { DraftMark, SettledDraft } from '@/modules/studio/lib/tuningDraft';

/**
 * The editor's settings, kept in localStorage so they survive a reload. Browser only: where there
 * is no storage (the build's prerender, storage blocked) they are the defaults and are not kept.
 */
export const TUNING_STORAGE_KEY = 'game-tuning';

/**
 * How the draft stands with the copy the API keeps on the admin's account (`DraftMark`, see
 * `lib/tuningDraft.ts`): which account, and whether the API has taken it. No mark: never synced.
 */
export const TUNING_MARK_STORAGE_KEY = 'game-tuning-sync';

/** Parsed setting by setting, never cast (`parseSavedTuning`): what is stored is input like any other. */
export function loadTuning(): Tuning {
  return loadDraft() ?? DEFAULT_TUNING;
}

/** The draft this browser holds, read as `loadTuning` reads it, or null while it holds none. */
export function loadDraft(): Tuning | null {
  try {
    const raw = globalThis.localStorage?.getItem(TUNING_STORAGE_KEY);

    return raw == null ? null : parseSavedTuning(raw);
  } catch {
    return null;
  }
}

/**
 * Keep a change the editor made. Its mark is written first, so a page closed between the two
 * writes holds a draft marked as not sent, never a new draft marked as synced:
 *
 * - `owner`, the admin whose account keeps the draft: marked as theirs, and not sent yet.
 * - With none (no API, or none of the account's to send to): a mark already there is kept, as
 *   not sent yet, so the next sign-in sends this change up rather than letting the account's
 *   copy replace it.
 */
export function saveTuning(tuning: Tuning, owner?: string | null): void {
  markChanged(owner);
  writeDraft(tuning);
}

/**
 * Throw the draft away: what the project's files say is the tuning again (after Save). Marked as
 * `saveTuning` marks a change, so the account's copy is thrown away too.
 */
export function clearTuning(owner?: string | null): void {
  markChanged(owner);
  writeDraft(null);
}

/** How the draft stands with the account's copy, or null: never synced, or a mark not readable. */
export function loadDraftMark(): DraftMark | null {
  try {
    const raw = globalThis.localStorage?.getItem(TUNING_MARK_STORAGE_KEY);
    const parsed = raw == null ? null : draftMarkSchema.safeParse(JSON.parse(raw));

    return parsed?.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveDraftMark(mark: DraftMark): void {
  try {
    globalThis.localStorage?.setItem(TUNING_MARK_STORAGE_KEY, JSON.stringify(mark));
  } catch {
    // Storage full or blocked: the draft is not kept either.
  }
}

/** Keep what a read of the account's copy decided (`settleDraft`): its mark, then its draft. */
export function keepSettled({ tuning, mark }: SettledDraft): void {
  saveDraftMark(mark);
  writeDraft(tuning);
}

const draftMarkSchema = z.object({
  uid: z.string().min(1),
  state: z.enum(['synced', 'unsent', 'closing']),
  base: z.string().nullable(),
});

function markChanged(owner: string | null | undefined): void {
  const mark = loadDraftMark();

  if (owner) {
    saveDraftMark({ uid: owner, state: 'unsent', base: mark?.uid === owner ? mark.base : null });
  } else if (mark && mark.state !== 'unsent') {
    saveDraftMark({ ...mark, state: 'unsent' });
  }
}

function writeDraft(tuning: Tuning | null): void {
  try {
    if (tuning === null) {
      globalThis.localStorage?.removeItem(TUNING_STORAGE_KEY);
    } else {
      globalThis.localStorage?.setItem(TUNING_STORAGE_KEY, JSON.stringify(tuning));
    }
  } catch {
    // Storage full or blocked: the change still applies to this game, it just isn't kept.
  }
}
