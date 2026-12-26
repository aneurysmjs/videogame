import { sameData } from '@/modules/game/lib/stableJson';
import type { Fields } from '@/modules/game/lib/tuning';

/**
 * The look of the picture: how the light the scene gives off becomes the colours on the screen
 * (a tone curve and an exposure), how much the surroundings light and are reflected (the
 * environment), and how strong the two lights are.
 *
 * **Only seen.** No rule reads it, and it is no part of what a run is scored on: it has a file of
 * its own (`content/look.json`, read by `infra/look.ts`) outside `Content` and `Tuning`, so
 * retuning it moves neither a level's content version nor what the game server is built from.
 */

/**
 * How light brighter than the screen's white is brought back under it.
 *
 * - `none` clips, as the picture did before it had a curve.
 * - `soft` leaves every colour as it was up to four fifths of white, and rolls what is brighter
 *   off toward white: the picture as it was, without the clipping.
 * - `neutral` is Khronos PBR Neutral: the same roll-off, and a twenty-fifth of white taken off
 *   every colour first, which blackens what is already dark.
 * - `agx` is softer and paler all over.
 * - `aces` (ACES Filmic) has more contrast, and turns bright colours toward white.
 */
export const TONE_CURVES = ['none', 'soft', 'neutral', 'agx', 'aces'] as const;

export type ToneCurve = (typeof TONE_CURVES)[number];

/** The look's numbers: each has a slider in the editor (`LOOK_FIELDS`). */
export interface LookSettings {
  /** How bright the picture is: every light is multiplied by it before the curve. */
  exposure: number;
  /** How strongly the surroundings (the sky above, the ground below) light and are reflected. */
  environment: number;
  /** The strength of the light from the whole sky, which reaches into shadows. */
  sky: number;
  /** The strength of the sun, which casts the shadows. */
  sun: number;
}

export interface Look extends LookSettings {
  curve: ToneCurve;
}

/**
 * The picture as it was before it had a curve or an environment: light past white clips, nothing
 * is reflected, and the two lights are as strong as they were. Kept one setting away until the
 * new look is accepted, so the two can be compared in the same build.
 */
export const LOOK_BEFORE: Look = {
  curve: 'none',
  exposure: 1,
  environment: 0,
  sky: 1.2,
  sun: 2,
};

/** A row for each of the look's numbers: the editor's sliders and the schema are built from it. */
export const LOOK_FIELDS: Fields<LookSettings> = [
  {
    key: 'exposure',
    label: 'look.exposure.label',
    hint: 'look.exposure.hint',
    min: 0.25,
    max: 3,
    step: 0.05,
    unit: '×',
  },
  {
    key: 'environment',
    label: 'look.environment.label',
    hint: 'look.environment.hint',
    min: 0,
    max: 3,
    step: 0.05,
    unit: '×',
  },
  {
    key: 'sky',
    label: 'look.sky.label',
    hint: 'look.sky.hint',
    min: 0,
    max: 4,
    step: 0.05,
    unit: '',
  },
  {
    key: 'sun',
    label: 'look.sun.label',
    hint: 'look.sun.hint',
    min: 0,
    max: 8,
    step: 0.05,
    unit: '',
  },
];

/**
 * Whether two looks draw the same picture: the same curve and the same numbers, a slider's
 * arithmetic noise aside (`sameData`, as the content's files are compared).
 */
export function sameLook(a: Look, b: Look): boolean {
  return sameData(a, b);
}

/** The look as its file holds it (`content/look.json`). */
export interface LookDefinition {
  /** Why it looks as it does: for whoever retunes it next. */
  notes: string;
  look: Look;
}
