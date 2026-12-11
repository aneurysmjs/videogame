/**
 * Randomness the game can replay: a number that looks random but is the same every time for the
 * same inputs (a game's seed, an enemy's id, a count…). What enemies decide is pure, so where
 * they need chance (the type they spawn as, when they make a sound) they take it from here.
 */

/** Mix a whole number into another, so nearby inputs give unrelated outputs (murmur3's finish). */
function mix(hash: number, value: number): number {
  let h = Math.imul(hash ^ Math.imul(value | 0, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);

  return h ^ (h >>> 16);
}

/** A number in [0, 1) from whole numbers: the same for the same ones, unrelated for others. */
export function chance(values: readonly number[]): number {
  return (values.reduce(mix, 0x2545f491) >>> 0) / 2 ** 32;
}
