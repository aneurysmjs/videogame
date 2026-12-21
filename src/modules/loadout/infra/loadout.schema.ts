import * as z from 'zod';

/**
 * A player's picks as they are kept: in this browser now (`loadout.storage.ts`), on the account
 * later, in the same shape. One pick per character, by her id, each what she carries as her file's
 * own loadout says it (`DefaultLoadout`: the character is the key). Versioned, so a shape to come
 * is told from this one: a value of a version this code does not know is read as no pick.
 */

/** The version of the shape written now. */
export const PICKS_VERSION = 1;

/** One character's pick: her weapons by id, in the order of her keys. */
export const savedPickSchema = z.object({
  weapons: z.array(z.string().min(1).max(64)).max(16),
});

/** Every character's pick, by her id: what is written. */
export const savedPicksSchema = z.object({
  version: z.literal(PICKS_VERSION),
  picks: z.record(z.string().min(1).max(64), savedPickSchema),
});

export type SavedPicks = z.infer<typeof savedPicksSchema>;

/**
 * What is read: the same envelope, each pick left unread until it is asked for, so one that does
 * not parse loses that pick alone, never the others.
 */
export const storedPicksSchema = z.object({
  version: z.literal(PICKS_VERSION),
  picks: z.record(z.string(), z.unknown()),
});
