import { z } from 'zod';
import { parseRenderScale, QUALITY_TIERS, type QualityTier } from '@/modules/game/lib/quality';
import { type RendererChoice, RENDERERS } from '@/modules/game/lib/renderer';
import type { StudioMessageKey } from '@/modules/studio/hooks/useStudioTranslation';
import { seedSchema } from '@/modules/studio/infra/arena.schema';
import {
  BENCH_CANVASES,
  BENCH_LENGTHS,
  BENCH_SCENES,
  type BenchCanvasId,
  type BenchLength,
  type BenchScene,
} from '@/modules/studio/lib/bench';

/**
 * The benchmark's controls, as the form holds them: the seed as typed (a string), everything else
 * as picked. `benchSchema` checks them and gives what a run is started with (`BenchSettings`).
 */
export interface BenchForm {
  scene: BenchScene;
  /** The id of the level played. */
  level: string;
  canvas: BenchCanvasId;
  length: BenchLength;
  /** Which renderer of three.js draws the run (`lib/renderer.ts`). */
  renderer: RendererChoice;
  /** How much of the picture the run is drawn with (`lib/quality.ts`). */
  tier: QualityTier;
  /** The render scale as typed: nothing for the tier's own. */
  renderScale: string;
  /**
   * Whether what the other players fire throws light, from the game's pool of lights (the
   * eight-player scene's; nothing in a scene of one). Off unless ticked: the scene as every
   * run before had it.
   */
  guestLights: boolean;
  /**
   * Whether each view is timed on its own, for the table of the views' time by what was drawn.
   * Off unless ticked: timing them is work of its own, in every frame.
   */
  viewTimes: boolean;
  seed: string;
}

/**
 * What the form says of a render scale it refuses: a key of the studio's text, shown with
 * `RENDER_SCALE`'s `min` and `max` filled in (`{{min}}`, `{{max}}`).
 */
export const RENDER_SCALE_MESSAGE: StudioMessageKey = 'workbench.bench.render_scale_invalid';

/**
 * The render scale as typed: nothing for the tier's own (`null`), or a number an admin may set
 * one to (`parseRenderScale`).
 */
export const renderScaleSchema = z
  .string()
  .trim()
  .refine((typed) => typed === '' || parseRenderScale(typed) !== null, RENDER_SCALE_MESSAGE)
  .transform((typed) => (typed === '' ? null : parseRenderScale(typed)));

const CANVAS_IDS = BENCH_CANVASES.map(({ id }) => id) as [BenchCanvasId, ...BenchCanvasId[]];
const LENGTHS = Object.keys(BENCH_LENGTHS) as [BenchLength, ...BenchLength[]];

/** What a run is started with: `BenchForm`, checked, the seed a number (the arena's seeds). */
export const benchSchema = z.strictObject({
  scene: z.enum(BENCH_SCENES),
  level: z.string().min(1),
  canvas: z.enum(CANVAS_IDS),
  length: z.enum(LENGTHS),
  renderer: z.enum(RENDERERS),
  tier: z.enum(QUALITY_TIERS),
  renderScale: renderScaleSchema,
  guestLights: z.boolean(),
  viewTimes: z.boolean(),
  seed: seedSchema,
  // It takes what the form holds.
}) satisfies z.ZodType<unknown, BenchForm>;

export type BenchSettings = z.output<typeof benchSchema>;
