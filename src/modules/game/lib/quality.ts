import type { LightBudget } from '@/modules/game/lib/lightPool';
import type { ProbeGrid } from '@/modules/game/lib/probes';

/**
 * How much of the picture a game is drawn with: three tiers, a player's to pick on the
 * Preferences page and kept in their browser (`infra/quality.storage.ts`). Phase 4 of the
 * rendering plan: in place of the one `lowTier` flag the engines had.
 *
 * - `low`: what a phone was given: no shadows, no light thrown by a blast or a flame (her
 *   laser's alone, where its beam lands), and today's renderer whatever an admin asked for. The
 *   default where the main pointer is a finger.
 * - `medium`: the picture a game always had: each material puts out the screen's colours itself,
 *   and nothing is done to the frame after. The default everywhere else.
 * - `high`: the pipeline (`engine/pipeline.ts`): the world drawn as light, with four samples
 *   a pixel, then bloom, the grading and the look's tone curve laid on the whole frame. And,
 *   since phase 5 of the plan, the sun's shadows from a larger map fitted to the whole level;
 *   since phase 9, the shade lit by what the level reflects, from a grid of light probes.
 *
 * How the shadows are drawn (`sun`) and how many lights are thrown at once (`lights`) are fields
 * of a tier since phase 5: low and medium ask for what a game always had. Whether the shade is
 * lit by a grid of light probes (`probes`) is one since phase 9: high alone has one.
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

/** How the sun's shadows are drawn: from one map of the whole level (`engine/world.ts`). */
export interface SunShadows {
  /** The map's side, pixels. */
  mapSize: number;
  /**
   * Whether the map is fitted to the level as the sun sees it (`fitSun`, `lib/sunFit.ts`): the
   * whole level then casts and takes shadows. Without, the box a game always had: the level's
   * half extent each way, upright, which leaves two corners of the largest level out.
   */
  fitted: boolean;
}

/**
 * The sun's shadows and the lights a game always had: the medium tier's, and what three.js's
 * new renderer is drawn with on any tier (the admin's switch keeps what it was tried with).
 */
export const SHADOWS_AS_EVER: SunShadows = { mapSize: 2048, fitted: false };
export const LIGHTS_AS_EVER: LightBudget = { size: 4, beams: 1, flames: 1, blasts: 2 };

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
  /** How they are drawn, where they are. */
  sun: SunShadows;
  /**
   * The lights a game throws on what is round them, each made with the game and dark until
   * used: how many at once, and of which kind (`lib/lightPool.ts`). A kind with none throws no
   * light: on its ground a glow stands in.
   */
  lights: LightBudget;
  /**
   * The grid of light probes that lights the shade with what the level reflects (`lib/probes.ts`,
   * `engine/probes.ts`), baked as the game loads, or `null` for none: the shade is then lit by the
   * surroundings and the sky's light alone, as a game always had it.
   */
  probes: ProbeGrid | null;
  /** Drawn by today's renderer whatever is asked for: three.js's new one is never fetched. */
  classicOnly: boolean;
  /**
   * The pipeline's passes, or `null` for none of it: every material then puts out the screen's
   * colours itself, as it always did.
   */
  passes: QualityPasses | null;
}

/**
 * The high tier's shadows (phase 5 of the rendering plan): the one map half as fine again a side
 * and fitted to the level, 2.3 by 1.9 cm a pixel on the largest level where a game always had
 * 2.9. Still one map of the whole level, so nothing pops in or out of shadow and no edge swims
 * as she moves: three.js's cascades (`SunLight`) and a second, near map were tried, cost more,
 * and are no finer there. Measured on an M1 Pro at 1920 × 1080: with the cap off it takes
 * about 4 frames in 100 from a game of one on this tier (272 a second where there were 283),
 * and behind a fence each frame the GPU waits 0.3 ms longer at the median (6.7 ms where it
 * waited 6.4). At 4096 pixels a side (1.7 by 1.4 cm) the fence shows no more, but a game of
 * one loses 9 frames in 100 with the cap off and the map takes 134 MB of the GPU's memory
 * where this one takes 75, so the tier stops at 3072.
 */
const HIGH_SHADOWS: SunShadows = { mapSize: 3072, fitted: true };

/**
 * The high tier's grid of light probes (phase 9 of the rendering plan): 3 m apart across and up,
 * 1,200 probes over the yard, 0.15 MB on the card, baked in about 0.35 s as the game loads.
 * Measured on an M1 Pro at 1920 x 1080, at 60 a second: the grid's light costs the GPU 0.7 to
 * 2.3 ms a frame at the median and 0.1 to 3.6 at the 95th percentile, whatever the spacing (each
 * lit pixel reads seven pictures), so 2 m (4,500 probes, 1.25 s to bake) buys nothing a frame and
 * 1 m (36,000) cannot be baked here. On the medium tier it put eight players over the GPU's line
 * in every run at 3 m (8.8 ms to 10.9), so medium has none: the picture a game always had.
 */
const HIGH_PROBES: ProbeGrid = { spacing: 3, rise: 3 };

/** Each tier as it ships. */
export const QUALITIES: Readonly<Record<QualityTier, Quality>> = {
  low: {
    tier: 'low',
    renderScale: 1,
    shadows: false,
    sun: SHADOWS_AS_EVER,
    // Her laser's beam alone, where it lands, as a phone always had it.
    lights: { size: 1, beams: 1, flames: 0, blasts: 0 },
    probes: null,
    classicOnly: true,
    passes: null,
  },
  medium: {
    tier: 'medium',
    renderScale: 1,
    shadows: true,
    sun: SHADOWS_AS_EVER,
    lights: LIGHTS_AS_EVER,
    probes: null,
    classicOnly: false,
    passes: null,
  },
  high: {
    tier: 'high',
    renderScale: 1,
    shadows: true,
    sun: HIGH_SHADOWS,
    // The pool stays at four. A light costs every lit pixel dark as it does lit: measured on
    // the medium tier, eight of them take 10 frames in 100 from a game of one, and sixteen
    // take 35 and put the eight-player scene over the GPU's line. A tier may ask for more.
    lights: LIGHTS_AS_EVER,
    probes: HIGH_PROBES,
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
    JSON.stringify(quality.sun) === JSON.stringify(shipped.sun) &&
    JSON.stringify(quality.lights) === JSON.stringify(shipped.lights) &&
    JSON.stringify(quality.probes) === JSON.stringify(shipped.probes) &&
    quality.classicOnly === shipped.classicOnly &&
    JSON.stringify(quality.passes) === JSON.stringify(shipped.passes)
  );
}

/** The light and shadow a game is drawn with. */
export interface Lighting {
  /** How the sun's shadows are drawn, or `null` where none are. */
  sun: SunShadows | null;
  /** The lights it throws at once. */
  lights: LightBudget;
  /** The grid of light probes that lights the shade, or `null` for none. */
  probes: ProbeGrid | null;
}

/**
 * The light and shadow `quality` is drawn with once it is known what draws it: three.js's new
 * renderer (`nodes`) keeps the shadows and the lights a game always had, whatever the tier
 * asks, and no grid of light probes. Phases 5 and 9 of the rendering plan were built for
 * today's renderer alone.
 */
export function lightingOf(quality: Quality, nodes: boolean): Lighting {
  const sun = nodes ? SHADOWS_AS_EVER : quality.sun;

  return {
    sun: quality.shadows ? sun : null,
    lights: nodes ? capped(quality.lights) : quality.lights,
    probes: nodes ? null : quality.probes,
  };
}

/**
 * Whether `lighting`, what a game is drawn with, is what `quality` asks for. It is not where
 * three.js's new renderer draws a tier that asks for other shadows, more lights than a game
 * always had or a grid of light probes, nor where a device cannot hold a grid's light
 * (`holdsProbes`, `engine/probes.ts`).
 */
export function isLightingAsAsked(quality: Quality, lighting: Lighting): boolean {
  return JSON.stringify(lightingOf(quality, false)) === JSON.stringify(lighting);
}

/** `budget` with no more of anything than a game always had. */
function capped(budget: LightBudget): LightBudget {
  return {
    size: Math.min(budget.size, LIGHTS_AS_EVER.size),
    beams: Math.min(budget.beams, LIGHTS_AS_EVER.beams),
    flames: Math.min(budget.flames, LIGHTS_AS_EVER.flames),
    blasts: Math.min(budget.blasts, LIGHTS_AS_EVER.blasts),
  };
}
