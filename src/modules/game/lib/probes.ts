/**
 * A grid of light probes over a level (phase 9 of the rendering plan): what lights the shade with
 * what the level reflects. Each probe is the light that reaches one point from every way, worked
 * out once as a game loads (`engine/probes.ts`) by drawing the level round it; every lit surface
 * then takes the light of the probes nearest it. Pure geometry here: no rule reads it.
 *
 * The grid fills a box over the whole floor, from the floor up to a little over the tallest
 * block, split into cells of about the tier's spacing, a probe in the middle of each cell. A
 * surface out of the box takes nothing from it, so the box reaches as high as anything that is
 * drawn moves: a drone over a player who stands on a block, a jump, a grenade's arc.
 *
 * Which of the look's numbers its light is baked from is here too (`bakedAlike`), and not in
 * `lib/look.ts`: the look is on a player's first page, and only the engine asks this.
 */

import type { Look } from '@/modules/game/lib/look';
import { sameData } from '@/modules/game/lib/stableJson';

/** How a tier lays its probes (`Quality.probes`). */
export interface ProbeGrid {
  /** Metres between two probes along the floor, either way. */
  spacing: number;
  /** Metres between two probes upward. */
  rise: number;
}

/** Probes along each way. */
export interface ProbeCounts {
  x: number;
  y: number;
  z: number;
}

/** A metre each way, as the grid's box is placed. */
export interface ProbePoint {
  x: number;
  y: number;
  z: number;
}

/** Where a level's grid stands: its box, and the probes along each way of it. */
export interface ProbeLayout {
  /** The middle of the box. */
  center: ProbePoint;
  /** The box's size each way, metres. */
  size: ProbePoint;
  counts: ProbeCounts;
}

/**
 * Metres over the tallest block that the grid still reaches: what the sun's shadows are cast
 * from on a fitted map too (`engine/world.ts`), for the same things that fly and jump.
 */
export const PROBE_HEADROOM = 6;

export interface ProbeLayoutParams {
  /** Half the level's side, metres: its floor is that far each way from its middle. */
  halfExtent: number;
  /** How high the tallest block stands, metres. */
  tallest: number;
  grid: ProbeGrid;
}

/**
 * The grid over a level: the box over its whole floor, up to `PROBE_HEADROOM` over its tallest
 * block, cut into as many cells each way as come nearest the tier's spacing (one at the least).
 * A surface reads the probes half a cell off it, along the way it faces, so the floor reads the
 * lowest probes at their own height.
 */
export function probeLayout({ halfExtent, tallest, grid }: ProbeLayoutParams): ProbeLayout {
  const side = halfExtent * 2;
  const height = tallest + PROBE_HEADROOM;
  const across = Math.max(1, Math.round(side / grid.spacing));

  return {
    center: { x: 0, y: height / 2, z: 0 },
    size: { x: side, y: height, z: side },
    counts: { x: across, y: Math.max(1, Math.round(height / grid.rise)), z: across },
  };
}

/** How many probes a layout has. */
export function probeCount({ x, y, z }: ProbeCounts): number {
  return x * y * z;
}

/**
 * The bytes the grid's light takes on the graphics card (three.js's `LightProbeGridWebGL`): nine
 * colours a probe, packed four to a pixel in seven volumes stacked upward along the grid's depth,
 * each with a copy of its first and last slice on either side, four 32-bit floats a pixel.
 */
export function probeBytes({ x, y, z }: ProbeCounts): number {
  return x * y * 7 * (z + 2) * 16;
}

/** A game's grid as it is drawn (`Game.probes`). */
export interface ProbesDrawn {
  counts: ProbeCounts;
  /** The milliseconds its bake took, or `null` while it has not been made. */
  baked: number | null;
}

/**
 * The look's numbers a grid of light probes' light is baked from (`engine/probes.ts`): the two
 * lights and the surroundings it sees the level lit by, and the share of it kept. The curve, the
 * exposure and the passes are laid on the frame after, and the grid never sees them.
 */
export const BAKED_FROM = ['sun', 'sky', 'environment', 'bounce'] as const;

/**
 * Whether a grid of light probes baked with look `a` holds the light it would be baked with in
 * `b`: whether `b` changed none of `BAKED_FROM`.
 */
export function bakedAlike(a: Look, b: Look): boolean {
  return BAKED_FROM.every((key) => sameData(a[key], b[key]));
}
