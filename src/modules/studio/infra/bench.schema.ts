import { z } from 'zod';
import { type RendererChoice, RENDERERS } from '@/modules/game/lib/renderer';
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
  seed: string;
}

const CANVAS_IDS = BENCH_CANVASES.map(({ id }) => id) as [BenchCanvasId, ...BenchCanvasId[]];
const LENGTHS = Object.keys(BENCH_LENGTHS) as [BenchLength, ...BenchLength[]];

/** What a run is started with: `BenchForm`, checked, the seed a number (the arena's seeds). */
export const benchSchema = z.strictObject({
  scene: z.enum(BENCH_SCENES),
  level: z.string().min(1),
  canvas: z.enum(CANVAS_IDS),
  length: z.enum(LENGTHS),
  renderer: z.enum(RENDERERS),
  seed: seedSchema,
  // It takes what the form holds.
}) satisfies z.ZodType<unknown, BenchForm>;

export type BenchSettings = z.output<typeof benchSchema>;
