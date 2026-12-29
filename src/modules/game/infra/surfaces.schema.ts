import { z } from 'zod';
import type { Dressing, LevelDress, SurfaceDefinition } from '@/modules/game/lib/surface';

/**
 * What a valid surface and a valid dress are (`lib/surface.ts`). The one definition: the files
 * are read with it (`infra/surfaces.ts`), `pnpm asset:add --kind surface` checks what it writes
 * with it (`infra/assetIntake.ts`), and the dev server parses what the workbench saves with it
 * again. Imports only zod, so a Node script can check against it.
 */

/** A file's name with no folder in it: what a surface's id, its model and a level's id are. */
const fileIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'Lowercase letters, digits and dashes only.');

/** Metres one repeat of a surface's maps may cover: a tile of a few centimetres to a whole yard. */
export const SURFACE_TILE = { min: 0.1, max: 60 } as const;

export const surfaceDefinitionSchema = z.strictObject({
  id: fileIdSchema,
  label: z.string().min(1).max(40),
  notes: z.string(),
  model: fileIdSchema,
  tile: z.number().min(SURFACE_TILE.min).max(SURFACE_TILE.max),
  tinted: z.boolean(),
}) satisfies z.ZodType<SurfaceDefinition>;

/** A surface by its id, or none. */
const wornSchema = fileIdSchema.nullable();

export const levelDressSchema = z.strictObject({
  level: fileIdSchema,
  notes: z.string(),
  floor: wornSchema,
  blocks: z.strictObject({
    wall: wornSchema,
    pillar: wornSchema,
    barricade: wornSchema,
    block: wornSchema,
  }),
}) satisfies z.ZodType<LevelDress>;

/** The files a dressing is read from: each folder's, by path (`surfaces/concrete.json`). */
export interface DressingFiles {
  surfaces: Record<string, unknown>;
  dress: Record<string, unknown>;
}

interface ParseNamedParams<T> {
  schema: z.ZodType<T>;
  path: string;
  data: unknown;
  /** What the file must be called: its definition's id, or its dress's level. */
  name(parsed: T): string;
}

/** `data` as the file at `path`, called what it says it is, or an error that says what is wrong. */
function parseNamed<T>({ schema, path, data, name }: ParseNamedParams<T>): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new Error(`${path} is not valid:\n${z.prettifyError(parsed.error)}`);
  }
  const file = path.split('/').at(-1);
  if (file !== `${name(parsed.data)}.json`) {
    throw new Error(
      `${path} says it is "${name(parsed.data)}": a file is named for what it holds.`,
    );
  }

  return parsed.data;
}

/**
 * The surfaces and the dresses in `files`, each parsed and in order of name; a file that is not
 * valid stops the game from loading, saying which and why, and fails the tests first.
 */
export function readDressing({ surfaces, dress }: DressingFiles): Dressing {
  return {
    surfaces: Object.entries(surfaces)
      .map(([path, data]) =>
        parseNamed({ schema: surfaceDefinitionSchema, path, data, name: ({ id }) => id }),
      )
      .sort((a, b) => a.id.localeCompare(b.id)),
    dress: Object.entries(dress)
      .map(([path, data]) =>
        parseNamed({ schema: levelDressSchema, path, data, name: ({ level }) => level }),
      )
      .sort((a, b) => a.level.localeCompare(b.level)),
  };
}
