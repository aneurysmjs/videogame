/**
 * The level's surroundings as light, as pure functions: the sky above and the ground below, from
 * every direction, which the engine turns into the environment that lights and is reflected
 * (`engine/look.ts`). Made in code, so the download does not grow by a picture of a sky.
 *
 * It holds no sun: the sun is a light of its own, which casts the shadows, and a second one here
 * would light what stands in shade.
 */

/** Light as the renderer adds it up: linear, 0 none, 1 the screen's white, and more past it. */
export interface Light {
  r: number;
  g: number;
  b: number;
}

/** The surroundings' colours, each a `#rrggbb` as the screen shows it. */
export interface SkyColours {
  /** Where the sky meets the ground: the colour the level's background and fog are. */
  horizon: string;
  /** Straight up. */
  zenith: string;
  /** Below the horizon: the level's floor, as the sun and the sky light it. */
  ground: string;
}

export interface SkyPixelsParams {
  /** How many pixels across the whole turn, and from straight down to straight up. */
  width: number;
  height: number;
}

/** The power the sky deepens by as it rises: under 1, fastest near the horizon. */
const DEEPENING = 0.6;
/** How far each side of the horizon the sky and the ground run into each other (a sine). */
const SEAM = 0.06;

/** One channel of a colour as the screen shows it (0 to 255), as light. */
function channelLight(value: number): number {
  const share = value / 255;

  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
}

/** A `#rrggbb` colour as light. */
export function lightOf(colour: string): Light {
  const value = Number.parseInt(colour.slice(1), 16);

  return {
    r: channelLight((value >> 16) & 0xff),
    g: channelLight((value >> 8) & 0xff),
    b: channelLight(value & 0xff),
  };
}

/** `from` to `to`, `share` of the way: each of them exactly, at its end. */
function between(from: Light, to: Light, share: number): Light {
  const rest = 1 - share;

  return {
    r: from.r * rest + to.r * share,
    g: from.g * rest + to.g * share,
    b: from.b * rest + to.b * share,
  };
}

/**
 * The light that comes from a direction, by how far up it points (`up`: its height once a unit
 * long, -1 straight down, 0 level, 1 straight up). The sky is its horizon's colour where it meets
 * the ground and deepens to its zenith's; below, the ground; the two run into each other over a
 * few degrees, so no hard line shows in what a smooth metal reflects.
 */
export function skyLight(sky: SkyColours, up: number): Light {
  const height = Math.min(1, Math.max(-1, up));
  const above = between(
    lightOf(sky.horizon),
    lightOf(sky.zenith),
    Math.max(0, height) ** DEEPENING,
  );
  const seam = Math.min(1, Math.max(0, (height + SEAM) / (2 * SEAM)));

  return between(lightOf(sky.ground), above, seam * seam * (3 - 2 * seam));
}

/**
 * The surroundings as a picture of every direction (equirectangular: across is the turn, up is
 * from straight down in the first row to straight up in the last), four numbers a pixel (red,
 * green, blue as light, and 1).
 */
export function skyPixels(sky: SkyColours, { width, height }: SkyPixelsParams): Float32Array {
  const pixels = new Float32Array(width * height * 4);

  for (let row = 0; row < height; row += 1) {
    const { r, g, b } = skyLight(sky, Math.sin(((row + 0.5) / height - 0.5) * Math.PI));
    for (let column = 0; column < width; column += 1) {
      pixels.set([r, g, b, 1], (row * width + column) * 4);
    }
  }

  return pixels;
}
