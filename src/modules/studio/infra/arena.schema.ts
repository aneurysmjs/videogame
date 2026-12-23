import { z } from 'zod';
import { ENEMY_MODES, type EnemyMode } from '@/modules/game/lib/enemies';
import type { StudioMessageKey } from '@/modules/studio/hooks/useStudioTranslation';
import { ARENA_SPEEDS } from '@/modules/studio/lib/arena';

/**
 * The arena's seeds: short enough to read and type. The game's chance is a hash of the seed
 * (`lib/hash.ts`), so 1 and 2 roll as differently as any two numbers.
 */
export const MIN_SEED = 1;
export const MAX_SEED = 999;

/**
 * What the form says of a seed it refuses: a key of the studio's text, shown with `MIN_SEED` and
 * `MAX_SEED` filled in (`{{min}}`, `{{max}}`).
 */
export const SEED_MESSAGE: StudioMessageKey = 'workbench.arena.seed_invalid';

const SPEED_MESSAGE: StudioMessageKey = 'workbench.arena.speed_invalid';

/**
 * The arena's controls, as the form holds them: the seed as typed (a string), everything else as
 * picked. `arenaSchema` checks them and gives what the arena runs with (`ArenaSettings`).
 */
export interface ArenaForm {
  /** The id of the character played: the first unless another is picked. */
  character: string;
  type: string;
  /** The id of the level played. */
  level: string;
  /** Patrols with an enemy on them: as many as the level has, at most (`arenaCount`). */
  count: number;
  mode: EnemyMode;
  untouchable: boolean;
  /** Whether her drones fly: the Drones switch. */
  drones: boolean;
  /**
   * The type of drone in each of her slots, in slot order (`arenaSquad` as it opens): what flies
   * while `drones` is on. Every slot is filled.
   */
  squad: string[];
  speed: number;
  seed: string;
  /** The physics debug view drawn over the game. */
  debug: boolean;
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
  character: z.string().min(1),
  type: z.string().min(1),
  level: z.string().min(1),
  count: z.int().min(1),
  mode: z.enum(ENEMY_MODES as [EnemyMode, ...EnemyMode[]]),
  untouchable: z.boolean(),
  drones: z.boolean(),
  squad: z.array(z.string().min(1)),
  speed: z.number().refine((speed) => ARENA_SPEEDS.includes(speed), SPEED_MESSAGE),
  seed: seedSchema,
  debug: z.boolean(),
  // It takes what the form holds.
}) satisfies z.ZodType<unknown, ArenaForm>;

export type ArenaSettings = z.output<typeof arenaSchema>;
