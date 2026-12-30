/**
 * How bright what gives off light is drawn where a bloom spreads it (the pipeline's,
 * `engine/pipeline.ts`): in whites, 1 being the screen's white.
 *
 * A beam and a drone's eye are unlit, drawn in a colour of the screen's own range: under a
 * bloom whose threshold is the screen's white (the look's `bloomThreshold`) none of it would
 * spread. Where the frame is drawn as light, they are drawn this many times brighter, so there
 * is light past white to spread, and the look's curve brings them back under white: a beam's
 * core stays white, an eye keeps its colour and pales a little toward its middle.
 *
 * Without a bloom everything is drawn as it always was (1): a colour past white would only clip,
 * or be rolled off toward white by the curve. No part of the look: how much of it spreads, and
 * how far, is the look's.
 */
export const GLOW = {
  /** Her laser's beam: its core, its glow, the flares at its ends and its sparks. */
  beam: 4,
  /** A drone's eye and band, while it is powered. */
  eye: 2.5,
  /**
   * A suit's lights (`engine/suitLights.ts`): how many times its own colour the paint under
   * the lights' mask gives off. Paint is darker than an unlit colour of the screen's, so it
   * takes more of it to pass white.
   */
  lights: 8,
} as const;

/** How many times brighter `kind` is drawn: `GLOW`'s where a bloom spreads light, 1 without. */
export function glowOf(kind: keyof typeof GLOW, glows: boolean): number {
  return glows ? GLOW[kind] : 1;
}
