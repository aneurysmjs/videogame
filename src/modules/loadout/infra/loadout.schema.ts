import * as z from 'zod';

/**
 * A player's picks as they are kept: in this browser now (`loadout.storage.ts`), on the account
 * later, in the same shape. One pick per character, by her id, each what she carries as her file's
 * own loadout says it (`DefaultLoadout`: the character is the key), and the character picked last.
 * Versioned, so a shape to come is told from this one: a value of a version this code does not
 * know is read as no pick.
 *
 * The character picked last came in version 1 as a field a value may leave out: a new version
 * would have thrown away every player's saved weapons. The code before it reads a value with it
 * (its envelope, a `z.object`, ignores a field it does not know) and writes one without it, which
 * only means opening on the first character.
 */

/** The version of the shape written now. */
export const PICKS_VERSION = 1;

/** One character's pick: her weapons by id, in the order of her keys. */
export const savedPickSchema = z.object({
  weapons: z.array(z.string().min(1).max(64)).max(16),
});

/** The character picked last, by her id. */
export const savedCharacterSchema = z.string().min(1).max(64);

/** Every character's pick, by her id, and the character picked last, if one was: what is written. */
export const savedPicksSchema = z.object({
  version: z.literal(PICKS_VERSION),
  character: savedCharacterSchema.optional(),
  picks: z.record(z.string().min(1).max(64), savedPickSchema),
});

export type SavedPicks = z.infer<typeof savedPicksSchema>;

/**
 * What is read: the same envelope, each pick and the character left unread until asked for, so
 * one that does not parse loses itself alone, never the others.
 */
export const storedPicksSchema = z.object({
  version: z.literal(PICKS_VERSION),
  character: z.unknown().optional(),
  picks: z.record(z.string(), z.unknown()),
});

export type StoredPicks = z.infer<typeof storedPicksSchema>;
