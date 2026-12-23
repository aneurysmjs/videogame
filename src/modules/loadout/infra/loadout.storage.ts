import type { Loadout } from '@/modules/game/lib/content';
import {
  PICKS_VERSION,
  savedCharacterSchema,
  type SavedPick,
  savedPickSchema,
  type SavedPicks,
  type StoredPicks,
  storedPicksSchema,
} from '@/modules/loadout/infra/loadout.schema';

/**
 * The player's last pick of each character, and the character picked last, kept in this browser
 * (a stored preference, as the theme is: read and parsed, nothing on a value missing or invalid,
 * saved on change). It is what the screen opens with (`startingLoadout`, `startingCharacter`),
 * which holds it to the content again: what is kept here is only parsed, never checked against
 * the content, which may have changed since.
 */

export const PICKS_STORAGE_KEY = 'loadout-picks';

/** Nothing kept: no picks, no character. */
const NOTHING_KEPT: StoredPicks = { version: PICKS_VERSION, picks: {} };

/** What `raw` holds, each part unread, or nothing: nothing kept, no JSON, another version. */
function parseStored(raw: string | null | undefined): StoredPicks {
  if (!raw) {
    return NOTHING_KEPT;
  }
  try {
    const parsed = storedPicksSchema.safeParse(JSON.parse(raw));

    return parsed.success ? parsed.data : NOTHING_KEPT;
  } catch {
    return NOTHING_KEPT;
  }
}

/** The picks `raw` holds, each unread, or none: nothing kept, no JSON, another version. */
export function parsePicks(raw: string | null | undefined): Record<string, unknown> {
  return parseStored(raw).picks;
}

/** What is kept, each part unread, or nothing (no storage: the build's prerender, blocked storage). */
function readStored(): StoredPicks {
  try {
    return parseStored(globalThis.localStorage?.getItem(PICKS_STORAGE_KEY));
  } catch {
    return NOTHING_KEPT;
  }
}

/**
 * The pick kept for `character`, as kept (not checked against the content), or `null`. Kept
 * before drones were picked, it has none (`drones` left out).
 */
export function readPick(character: string): SavedPick | null {
  const parsed = savedPickSchema.safeParse(readStored().picks[character]);

  return parsed.success ? parsed.data : null;
}

/** The character picked last, by her id, as kept (not checked against the content), or `null`. */
export function readLastCharacter(): string | null {
  const parsed = savedCharacterSchema.safeParse(readStored().character);

  return parsed.success ? parsed.data : null;
}

/** What is kept that still parses: each pick, and the character picked last; one that does not is dropped. */
function keptNow(): SavedPicks {
  const { character, picks } = readStored();
  const kept: SavedPicks['picks'] = {};
  for (const [id, pick] of Object.entries(picks)) {
    const parsed = savedPickSchema.safeParse(pick);
    if (parsed.success) {
      kept[id] = parsed.data;
    }
  }
  const last = savedCharacterSchema.safeParse(character);

  return { version: PICKS_VERSION, character: last.success ? last.data : undefined, picks: kept };
}

function write(saved: SavedPicks): void {
  try {
    globalThis.localStorage?.setItem(PICKS_STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // Storage full or blocked: the pick still plays, it just isn't kept.
  }
}

/**
 * Keeps `loadout` as its character's pick (her weapons and her drones), beside the other
 * characters' and the character picked last, those that still parse (one that does not is dropped
 * as this is written). A version this code does not know is written over.
 */
export function savePick(loadout: Loadout): void {
  const kept = keptNow();
  const pick: SavedPick = { weapons: [...loadout.weapons], drones: [...loadout.drones] };

  write({ ...kept, picks: { ...kept.picks, [loadout.character]: pick } });
}

/** Keeps `character` (her id) as the character picked last, beside the picks that still parse. */
export function saveLastCharacter(character: string): void {
  write({ ...keptNow(), character });
}
