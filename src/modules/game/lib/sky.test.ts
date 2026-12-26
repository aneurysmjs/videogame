import { describe, expect, it } from 'vitest';
import { lightOf, type SkyColours, skyLight, skyPixels } from '@/modules/game/lib/sky';

const SKY: SkyColours = { horizon: '#9ccbea', zenith: '#3060c0', ground: '#7da16b' };

describe('lightOf', () => {
  it('reads black as no light and white as the screen’s white', () => {
    expect(lightOf('#000000')).toEqual({ r: 0, g: 0, b: 0 });
    expect(lightOf('#ffffff')).toEqual({ r: 1, g: 1, b: 1 });
  });

  it('reads a colour as light, not as its numbers: a middle grey is a fifth of white', () => {
    const { r, g, b } = lightOf('#808080');

    expect(r).toBeCloseTo(0.2159, 3);
    expect(g).toBe(r);
    expect(b).toBe(r);
  });

  it('reads each channel on its own', () => {
    const { r, g, b } = lightOf('#ff8000');

    expect(r).toBe(1);
    expect(g).toBeCloseTo(0.2159, 3);
    expect(b).toBe(0);
  });
});

describe('skyLight', () => {
  it('is the zenith straight up and the ground straight down', () => {
    expect(skyLight(SKY, 1)).toEqual(lightOf(SKY.zenith));
    expect(skyLight(SKY, -1)).toEqual(lightOf(SKY.ground));
  });

  it('is the horizon’s colour just over the horizon, where the sky is seen', () => {
    const light = skyLight(SKY, 0.06);
    const horizon = lightOf(SKY.horizon);
    const zenith = lightOf(SKY.zenith);

    // Nearer the horizon's than the zenith's, on every channel.
    for (const channel of ['r', 'g', 'b'] as const) {
      expect(Math.abs(light[channel] - horizon[channel])).toBeLessThan(
        Math.abs(light[channel] - zenith[channel]),
      );
    }
  });

  it('deepens all the way up, and fastest near the horizon', () => {
    const blue = (up: number) => skyLight(SKY, up).r;
    const heights = [0.1, 0.3, 0.5, 0.7, 0.9, 1];

    // The zenith has less red than the horizon: it only goes down.
    for (let n = 1; n < heights.length; n += 1) {
      expect(blue(heights[n])).toBeLessThan(blue(heights[n - 1]));
    }
    expect(blue(0.1) - blue(0.3)).toBeGreaterThan(blue(0.7) - blue(0.9));
  });

  it('runs the ground into the sky over a few degrees: no hard line at the horizon', () => {
    const steps = Array.from({ length: 13 }, (_, n) => skyLight(SKY, -0.06 + n * 0.01).b);

    expect(steps[0]).toBeCloseTo(lightOf(SKY.ground).b, 5);
    for (let n = 1; n < steps.length; n += 1) {
      // The ground has less blue than the sky: it only rises, by a little each time.
      expect(steps[n]).toBeGreaterThanOrEqual(steps[n - 1]);
      expect(steps[n] - steps[n - 1]).toBeLessThan(0.15);
    }
  });

  it('takes a height past straight up or down as straight up or down', () => {
    expect(skyLight(SKY, 3)).toEqual(skyLight(SKY, 1));
    expect(skyLight(SKY, -3)).toEqual(skyLight(SKY, -1));
  });

  it('holds no sun: nowhere is it brighter than its three colours', () => {
    const most = Math.max(
      ...[SKY.horizon, SKY.zenith, SKY.ground].flatMap((colour) => Object.values(lightOf(colour))),
    );

    for (let up = -1; up <= 1; up += 0.01) {
      for (const value of Object.values(skyLight(SKY, up))) {
        expect(value).toBeLessThanOrEqual(most + 1e-9);
      }
    }
  });
});

describe('skyPixels', () => {
  it('is four numbers a pixel, each row one colour: the ground first, the zenith last', () => {
    const width = 8;
    const height = 16;
    const pixels = skyPixels(SKY, { width, height });

    expect(pixels).toHaveLength(width * height * 4);
    for (let row = 0; row < height; row += 1) {
      const first = Array.from(pixels.slice(row * width * 4, row * width * 4 + 4));
      for (let column = 1; column < width; column += 1) {
        const at = (row * width + column) * 4;
        expect(Array.from(pixels.slice(at, at + 4))).toEqual(first);
      }
      expect(first[3]).toBe(1);
    }

    const ground = lightOf(SKY.ground);
    expect(pixels[0]).toBeCloseTo(ground.r, 5);
    expect(pixels[1]).toBeCloseTo(ground.g, 5);
    expect(pixels[2]).toBeCloseTo(ground.b, 5);
    // The last row's middle is a few degrees short of straight up.
    const top = (height - 1) * width * 4;
    expect(pixels[top + 2]).toBeCloseTo(lightOf(SKY.zenith).b, 1);
  });
});
