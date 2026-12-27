import { DEFAULT_LOOK } from '@/modules/game/infra/look';
import { lookSchema } from '@/modules/game/infra/look.schema';
import type { Look } from '@/modules/game/lib/look';

/**
 * The look the admin is trying in the editor, kept in localStorage so it survives a reload: this
 * browser's alone (the account keeps the tuning's draft, not this). Browser only: where there is
 * no storage there is none, and none is kept.
 */
export const LOOK_STORAGE_KEY = 'game-look';

/**
 * The draft this browser holds, or `null` while it holds none. Parsed with the look's own schema,
 * never cast: what is stored is input like any other, and one no longer valid (a curve taken
 * away, a number outside its slider, something the look never had) is none.
 *
 * A draft kept before the look gained a number (phase 4's bloom and grading) has none for it:
 * it takes the project's there, and keeps everything the admin set.
 */
export function loadLook(): Look | null {
  try {
    const raw = globalThis.localStorage?.getItem(LOOK_STORAGE_KEY);
    const stored: unknown = raw == null ? null : JSON.parse(raw);
    if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) {
      return null;
    }
    const parsed = lookSchema.safeParse({ ...DEFAULT_LOOK, ...stored });

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Keep a change the editor made. */
export function saveLook(look: Look): void {
  try {
    globalThis.localStorage?.setItem(LOOK_STORAGE_KEY, JSON.stringify(look));
  } catch {
    // Storage full or blocked: the look is the editor's until the page is left.
  }
}

/** Throw the draft away: what the project's file says is the look again (after Save). */
export function clearLook(): void {
  try {
    globalThis.localStorage?.removeItem(LOOK_STORAGE_KEY);
  } catch {
    // Nothing was kept.
  }
}
