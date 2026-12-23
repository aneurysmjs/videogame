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
 * only means opening on the first character. Her drones came in the same way, in each pick: the
 * code before them reads a pick with them and writes one without, which only means flying her own.
 */

/** The version of the shape written now. */
export const PICKS_VERSION = 1;

/**
 * One character's pick: her weapons by id, in the order of her keys, and her drones by their types'
 * ids, if she has picked them (up to more than any character flies now: a rank may give more
 * slots). Drones that do not parse are read as none picked, so they never lose her weapons.
 */
export const savedPickSchema = z.object({
  weapons: z.array(z.string().min(1).max(64)).max(16),
  drones: z.array(z.string().min(1).max(64)).max(16).optional().catch(undefined),
});

/** One character's pick as kept: her weapons, and her drones unless kept before there were any. */
export type SavedPick = z.infer<typeof savedPickSchema>;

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
