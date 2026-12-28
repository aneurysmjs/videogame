import type { Vec3 } from '@/modules/game/lib/level';

/**
 * Which of a frame's sources of light are given one of the pool's lights: a rule of the view, as
 * pure functions. A game's lights are made with it and stand dark until used (adding or removing
 * one makes every lit material's program again), so there are only so many (`LightBudget`, a
 * tier's), and a frame can have more sources than lights: eight players' beams, their rockets'
 * flames and the blasts of a salvo.
 *
 * Drawing only: no rule of the game reads it. The engine's pool (`engine/lightPool.ts`) is given
 * the sources by the views, asks here which are lit, and lights them.
 */

/** What throws a light: a laser's beam where it lands, a rocket's flame, a blast. */
export type LightKind = 'beam' | 'flame' | 'blast';

/** How many lights a game throws at once (`Quality.lights`). */
export interface LightBudget {
  /** The pool's size: the most lit at once, of every kind together. */
  size: number;
  /** The most of each kind at once. */
  beams: number;
  flames: number;
  blasts: number;
}

/** Something that would throw a light this frame. */
export interface LightSource {
  kind: LightKind;
  /** Where its light is, in the level. */
  at: Vec3;
  /** How strong it is now, candela. */
  intensity: number;
  /** Metres its light reaches. */
  reach: number;
  /** How long it has been going, in its kind's own measure: the newest of a kind come first. */
  age: number;
}

export interface PickLightsParams {
  budget: LightBudget;
  /** Where the frame is seen from. */
  eye: Vec3;
}

/** The kinds in the order their lights are lit: a frame's sums are made in this order. */
const KINDS: readonly LightKind[] = ['beam', 'flame', 'blast'];

function capOf(budget: LightBudget, kind: LightKind): number {
  return kind === 'beam' ? budget.beams : kind === 'flame' ? budget.flames : budget.blasts;
}

/**
 * How much a source's light shows from `eye`: its strength, less with its distance once that is
 * past its own reach (by the square, as light falls off). A blast across the yard counts for
 * less than a flame beside her.
 */
export function shownFrom(source: LightSource, eye: Vec3): number {
  const distance = Math.hypot(source.at.x - eye.x, source.at.y - eye.y, source.at.z - eye.z);
  const reaches = Math.max(1, distance / Math.max(source.reach, 1e-6));

  return source.intensity / (reaches * reaches);
}

/**
 * The sources that are lit this frame, as their places in `sources`, in the order their lights
 * are lit: beams, then flames, then blasts, the newest of each first.
 *
 * - A source of no strength is given no light.
 * - Of each kind the newest are taken, as many as the budget has for the kind (two as old as
 *   each other keep the order they were given in).
 * - If those are still more than the pool, the ones that show least from the eye (`shownFrom`)
 *   are left out, and of two that show alike the one later in that order.
 *
 * Where the kinds' shares add up to the pool's size (the medium tier's: one beam, one flame, two
 * blasts) the last never happens, and each kind has the lights it always had.
 */
export function pickLights(
  sources: readonly LightSource[],
  { budget, eye }: PickLightsParams,
): number[] {
  const taken: number[] = [];

  for (const kind of KINDS) {
    const cap = capOf(budget, kind);
    const ofKind: number[] = [];
    sources.forEach((source, index) => {
      if (source.kind === kind && source.intensity > 0) {
        ofKind.push(index);
      }
    });
    // `sort` keeps two of one age in the order they were given.
    ofKind.sort((a, b) => sources[a].age - sources[b].age);
    taken.push(...ofKind.slice(0, Math.max(0, cap)));
  }

  const room = Math.max(0, budget.size);
  if (taken.length <= room) {
    return taken;
  }

  // The ones that show most keep their lights; what is left stays in the order it was in.
  const ranked = taken
    .map((index, place) => ({ index, place, shown: shownFrom(sources[index], eye) }))
    .sort((a, b) => b.shown - a.shown || a.place - b.place);
  const kept = new Set(ranked.slice(0, room).map(({ place }) => place));

  return taken.filter((_, place) => kept.has(place));
}
