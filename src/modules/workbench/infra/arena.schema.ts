import { z } from 'zod';
import { ARENA } from '@/modules/game/lib/arena';
import { ENEMY_MODES, type EnemyMode } from '@/modules/game/lib/enemies';
import { ARENA_SPEEDS } from '@/modules/workbench/lib/arena';

/**
 * The arena's seeds: short enough to read and type. The game's chance is a hash of the seed
 * (`lib/hash.ts`), so 1 and 2 roll as differently as any two numbers.
 */
export const MIN_SEED = 1;
export const MAX_SEED = 999;

const SEED_MESSAGE = `A seed is a whole number from ${MIN_SEED} to ${MAX_SEED}.`;

/**
 * The arena's controls, as the form holds them: the seed as typed (a string), everything else as
 * picked. `arenaSchema` checks them and gives what the arena runs with (`ArenaSettings`).
 */
export interface ArenaForm {
  type: string;
  count: number;
  mode: EnemyMode;
  untouchable: boolean;
  drones: boolean;
  speed: number;
  seed: string;
}

/** The seed as typed: a whole number, `MIN_SEED` to `MAX_SEED`. */
export const seedSchema = z
  .string()
  .trim()
  .regex(/^\d{1,4}$/, SEED_MESSAGE)
  .transform(Number)
  .refine((seed) => seed >= MIN_SEED && seed <= MAX_SEED, SEED_MESSAGE);

/** What the arena runs with: `ArenaForm`, checked, the seed a number. */
export const arenaSchema = z.strictObject({
  type: z.string().min(1),
  count: z.int().min(1).max(ARENA.most),
  mode: z.enum(ENEMY_MODES as [EnemyMode, ...EnemyMode[]]),
  untouchable: z.boolean(),
  drones: z.boolean(),
  speed: z.number().refine((speed) => ARENA_SPEEDS.includes(speed), 'Pick one of the speeds.'),
  seed: seedSchema,
  // It takes what the form holds.
}) satisfies z.ZodType<unknown, ArenaForm>;

export type ArenaSettings = z.output<typeof arenaSchema>;
