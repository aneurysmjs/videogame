/**
 * How much of the picture a game is drawn with: three tiers, a player's to pick on the
 * Preferences page and kept in their browser (`infra/quality.storage.ts`). Phase 4 of the
 * rendering plan: in place of the one `lowTier` flag the engines had.
 *
 * - `low`: what a phone was given: no shadows, no light thrown by a blast or a flame, and
 *   today's renderer whatever an admin asked for. The default where the main pointer is a finger.
 * - `medium`: the picture a game always had: each material puts out the screen's colours itself,
 *   and nothing is done to the frame after. The default everywhere else.
 * - `high`: the pipeline (`engine/pipeline.ts`): the world drawn as light, with four samples
 *   a pixel, then bloom, the grading and the look's tone curve laid on the whole frame.
 *
 * Data only: what a tier asks for. The engine reads it as a game is made (`createStage`), so a
 * change of tier makes the game again.
 */
export const QUALITY_TIERS = ['low', 'medium', 'high'] as const;

export type QualityTier = (typeof QUALITY_TIERS)[number];

/** The passes of the pipeline a frame goes through, each on or off. */
export interface QualityPasses {
  /** What glows spreads into what is round it (the look's `bloom`, `bloomRadius`…). */
  bloom: boolean;
  /** Corners and creases are darkened (the look's `occlusion`). */
  occlusion: boolean;
  /** The world's edges are smoothed: it is drawn with four samples a pixel. */
  antialiasing: boolean;
  /** The look's contrast and saturation are laid on before the curve. */
  grading: boolean;
}

/** What a game is drawn with: a tier, or a tier an admin changed something of. */
export interface Quality {
  tier: QualityTier;
  /**
   * How many of the device's pixels are drawn, a side: it multiplies the pixel ratio a game has
   * always drawn at (the device's, up to 2), and the two together stay within 2 (`pixelRatioOf`).
   */
  renderScale: number;
  /** Whether the sun's shadows are drawn. */
  shadows: boolean;
  /** Whether a blast and a rocket's flame throw light on what is round them. */
  lights: boolean;
  /** Drawn by today's renderer whatever is asked for: three.js's new one is never fetched. */
  classicOnly: boolean;
  /**
   * The pipeline's passes, or `null` for none of it: every material then puts out the screen's
   * colours itself, as it always did.
   */
  passes: QualityPasses | null;
}

/** Each tier as it ships. */
export const QUALITIES: Readonly<Record<QualityTier, Quality>> = {
  low: {
    tier: 'low',
    renderScale: 1,
    shadows: false,
    lights: false,
    classicOnly: true,
    passes: null,
  },
  medium: {
    tier: 'medium',
    renderScale: 1,
    shadows: true,
    lights: true,
    classicOnly: false,
    passes: null,
  },
  high: {
    tier: 'high',
    renderScale: 1,
    shadows: true,
    lights: true,
    classicOnly: false,
    // No ambient occlusion: three.js's pass (worked out from depth alone) speckles a floor made
    // of tiles, and measured it makes a frame about a fifth longer than the tier's without it
    // (phase 4's record in the rendering plan). The pass is there for whoever asks for it.
    passes: { bloom: true, occlusion: false, antialiasing: true, grading: true },
  },
};

/**
 * The tier of a player who never picked one: `low` where the device's main pointer is a finger
 * (`(pointer: coarse)`, a phone or a tablet), `medium` everywhere else.
 */
export function defaultQualityTier(coarsePointer: boolean): QualityTier {
  return coarsePointer ? 'low' : 'medium';
}

/**
 * `value` as a tier: `fallback` for anything that is not one (nothing kept, a tier taken away
 * since, something else left under the key).
 */
export function parseQualityTier(value: unknown, fallback: QualityTier): QualityTier {
  return QUALITY_TIERS.find((tier) => tier === value) ?? fallback;
}

/** The most device pixels a CSS pixel is ever drawn with, a side: what a game always kept to. */
export const MAX_PIXEL_RATIO = 2;

/** What an admin may set a render scale to (the editor, the Benchmark tab). */
export const RENDER_SCALE = { min: 0.5, max: 2, step: 0.05 } as const;

/**
 * The pixel ratio a game is drawn at on a device whose own is `devicePixelRatio`, at
 * `renderScale`: the device's up to 2, as always, times the scale, and still no more than 2. At a
 * scale of 1 it is what a game always drew at.
 */
export function pixelRatioOf(devicePixelRatio: number, renderScale: number): number {
  return Math.min(Math.min(devicePixelRatio, MAX_PIXEL_RATIO) * renderScale, MAX_PIXEL_RATIO);
}

/**
 * `value` as a render scale an admin set: a number within `RENDER_SCALE`, or `null` for anything
 * else (none set, something that is no number): the tier's own is then drawn at.
 */
export function parseRenderScale(value: unknown): number | null {
  const scale = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;

  if (typeof scale !== 'number' || !Number.isFinite(scale)) {
    return null;
  }

  return scale >= RENDER_SCALE.min && scale <= RENDER_SCALE.max ? scale : null;
}

/** `tier` as it ships, drawn at `renderScale` where an admin set one (`null`: the tier's own). */
export function qualityOf(tier: QualityTier, renderScale: number | null = null): Quality {
  const quality = QUALITIES[tier];

  return renderScale === null || renderScale === quality.renderScale
    ? quality
    : { ...quality, renderScale };
}

/** Whether `quality` is a tier as it ships, nothing of it changed. */
export function isShippedQuality(quality: Quality): boolean {
  const shipped = QUALITIES[quality.tier];

  return (
    quality.renderScale === shipped.renderScale &&
    quality.shadows === shipped.shadows &&
    quality.lights === shipped.lights &&
    quality.classicOnly === shipped.classicOnly &&
    JSON.stringify(quality.passes) === JSON.stringify(shipped.passes)
  );
}
