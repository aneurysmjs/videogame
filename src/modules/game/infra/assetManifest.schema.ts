import { z } from 'zod';
import type { ModelInspection } from '@/modules/game/lib/assetChecks';

/**
 * `assets/manifest.json`'s shape: one entry per model file (each character's `model.glb`, each
 * clip in a file of its own, each prop in `props/`, each weapon in `weapons/`), by its path under `assets/`. `pnpm asset:add` and `pnpm characters`
 * write it (`refreshManifest`, `infra/assetFacts.ts`); the game reads it (`assetManifest.ts`).
 * Imports only zod, so a Node script can check against it.
 */

/**
 * What was read from a model's file (`inspectModel`), kept so the checks (`checkModel`, pure) can
 * run where the file can't be read: in the browser, on the workbench, with the definition's clips
 * as they are now.
 */
export const modelInspectionSchema = z.strictObject({
  bytes: z.int().nonnegative(),
  triangles: z.int().nonnegative(),
  vertices: z.int().nonnegative(),
  openEdges: z.int().nonnegative(),
  quantized: z.boolean(),
  textureSides: z.array(z.int().nonnegative()),
  extensions: z.array(z.string()),
  skinRoots: z.array(z.array(z.string())),
  bones: z.array(z.string()),
  clips: z.array(z.strictObject({ name: z.string(), duration: z.number(), travel: z.number() })),
  unusedBytes: z.int().nonnegative(),
}) satisfies z.ZodType<ModelInspection>;

export const manifestEntrySchema = z.strictObject({
  /** What it is, and so which budgets it comes under. */
  kind: z.enum(['player', 'enemy', 'prop', 'weapon', 'clip']),
  /** Its size, in bytes: what the loading bar counts. */
  bytes: z.int().nonnegative(),
  triangles: z.int().nonnegative(),
  /** Its largest texture's longest side, in pixels; 0 with none. */
  textureSide: z.int().nonnegative(),
  /** The clips in it, by name, as the model's definition names them (`clips`). */
  clips: z.array(z.string()),
  /** Where it came from: who made it, from what. */
  source: z.string(),
  /** Under what terms it may be shipped; `null` until someone has recorded it. */
  licence: z.string().nullable(),
  /** A model's: what the checks read of its file (`modelInspectionSchema`). A clip's: `null`. */
  inspection: modelInspectionSchema.nullable(),
});

export type ManifestEntry = z.infer<typeof manifestEntrySchema>;

export const manifestSchema = z.record(z.string(), manifestEntrySchema);

/** Path under `assets/` → its entry. */
export type Manifest = z.infer<typeof manifestSchema>;
