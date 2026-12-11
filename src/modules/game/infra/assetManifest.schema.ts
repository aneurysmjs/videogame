import { z } from 'zod';

/**
 * `assets/manifest.json`'s shape: one entry per character file (each `model.glb`, and each clip
 * in a file of its own), by its path under `assets/`. `pnpm asset:add` and `pnpm characters`
 * write it (`refreshManifest`, `infra/assetFacts.ts`); the game reads it (`assetManifest.ts`).
 * Imports only zod, so a Node script can check against it.
 */

export const manifestEntrySchema = z.strictObject({
  /** What it is, and so which budgets it comes under. */
  kind: z.enum(['player', 'enemy', 'clip']),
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
});

export type ManifestEntry = z.infer<typeof manifestEntrySchema>;

export const manifestSchema = z.record(z.string(), manifestEntrySchema);

/** Path under `assets/` → its entry. */
export type Manifest = z.infer<typeof manifestSchema>;
