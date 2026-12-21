import type { DefaultLoadout, Loadout } from '@/modules/game/lib/content';
import {
  PICKS_VERSION,
  savedPickSchema,
  type SavedPicks,
  storedPicksSchema,
} from '@/modules/loadout/infra/loadout.schema';

/**
 * The player's last pick of each character, kept in this browser (a stored preference, as the
 * theme is: read and parsed, nothing on a value missing or invalid, saved on change). It is what
 * the screen opens with (`startingLoadout`), which holds it to the rules again: what is kept here
 * is only parsed, never checked against the content, which may have changed since.
 */

export const PICKS_STORAGE_KEY = 'loadout-picks';

/** The picks `raw` holds, each unread, or none: nothing kept, no JSON, another version. */
export function parsePicks(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) {
    return {};
  }
  try {
    const parsed = storedPicksSchema.safeParse(JSON.parse(raw));

    return parsed.success ? parsed.data.picks : {};
  } catch {
    return {};
  }
}

/** The picks kept, each unread, or none (no storage: the build's prerender, blocked storage). */
function readPicks(): Record<string, unknown> {
  try {
    return parsePicks(globalThis.localStorage?.getItem(PICKS_STORAGE_KEY));
  } catch {
    return {};
  }
}

/** The pick kept for `character`, as kept (not checked against the content), or `null`. */
export function readPick(character: string): DefaultLoadout | null {
  const parsed = savedPickSchema.safeParse(readPicks()[character]);

  return parsed.success ? parsed.data : null;
}

/**
 * Keeps `loadout` as its character's pick, beside the other characters' that still parse (one that
 * does not is dropped as this is written).
 */
export function savePick(loadout: Loadout): void {
  const picks: SavedPicks['picks'] = {};
  for (const [character, pick] of Object.entries(readPicks())) {
    const parsed = savedPickSchema.safeParse(pick);
    if (parsed.success) {
      picks[character] = parsed.data;
    }
  }
  picks[loadout.character] = { weapons: [...loadout.weapons] };
  const saved: SavedPicks = { version: PICKS_VERSION, picks };

  try {
    globalThis.localStorage?.setItem(PICKS_STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // Storage full or blocked: the pick still plays, it just isn't kept.
  }
}
