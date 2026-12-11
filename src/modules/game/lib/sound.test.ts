import { describe, expect, it } from 'vitest';
import type { Vec3 } from '@/modules/game/lib/level';
import { orbitOffset } from '@/modules/game/lib/orbit';
import { hear, hearFrom, hum, HUM, type Listener, SOUND, SOUNDS } from '@/modules/game/lib/sound';

function at(x: number, z: number, y = 0): Vec3 {
  return { x, y, z };
}

/** At the origin, with the camera behind on the +z side, looking down -z: +x is to the right. */
const listener: Listener = { position: at(0, 0), yaw: 0 };

describe('hear', () => {
  it('plays the player’s own sounds at full volume, in the middle', () => {
    expect(hear('jump', null, listener)).toEqual({
      name: 'jump',
      volume: SOUNDS.jump.volume,
      pan: 0,
    });
  });

  it('plays a sound right beside the player at full volume', () => {
    expect(hear('droneShot', at(0, -2), listener)?.volume).toBeCloseTo(SOUNDS.droneShot.volume);
  });

  it('makes a sound quieter the further away it is', () => {
    const volumes = [5, 12, 20, 35].map((z) => hear('enemyShot', at(0, -z), listener)?.volume ?? 0);

    expect(volumes[0]).toBeLessThan(SOUNDS.enemyShot.volume);
    expect(volumes).toEqual([...volumes].sort((a, b) => b - a));
    expect(new Set(volumes).size).toBe(4);
    expect(volumes[3]).toBeGreaterThan(0);
  });

  it('still lets you hear an enemy firing from as far as it can', () => {
    const heard = hear('enemyShot', at(0, -20), listener);

    expect(heard?.volume).toBeGreaterThan(SOUNDS.enemyShot.volume * 0.25);
  });

  it('hears nothing from out of earshot', () => {
    expect(hear('enemyDown', at(0, -SOUND.earshot), listener)).toBeNull();
    expect(hear('enemyDown', at(30, 30), listener)).toBeNull();
  });

  it('counts height as distance too', () => {
    const level = hear('enemyDown', at(0, -10), listener);
    const above = hear('enemyDown', at(0, -10, 8), listener);

    expect(above?.volume).toBeLessThan(level?.volume ?? 0);
  });

  it('places a sound on the side it comes from', () => {
    expect(hear('enemyShot', at(10, 0), listener)?.pan).toBeCloseTo(SOUND.maxPan);
    expect(hear('enemyShot', at(-10, 0), listener)?.pan).toBeCloseTo(-SOUND.maxPan);
    expect(hear('enemyShot', at(0, -10), listener)?.pan).toBeCloseTo(0);
    expect(hear('enemyShot', at(0, 10), listener)?.pan).toBeCloseTo(0);
  });

  it('goes by where the camera looks, not by the map', () => {
    // Turned right round: what was on the right is now on the left.
    const turned: Listener = { position: at(0, 0), yaw: Math.PI };

    expect(hear('enemyShot', at(10, 0), turned)?.pan).toBeCloseTo(-SOUND.maxPan);
  });

  it('agrees with the camera about which side is which', () => {
    // A quarter turn: the camera sits on the +x side (`orbitOffset`), looking down -x, so its
    // right hand points down -z.
    const yaw = Math.PI / 2;
    const camera = orbitOffset({ yaw, pitch: 0, distance: 1 });

    expect(camera.x).toBeCloseTo(1);
    expect(hear('enemyShot', at(0, -10), { position: at(0, 0), yaw })?.pan).toBeCloseTo(
      SOUND.maxPan,
    );
  });

  it('keeps a sound close by near the middle, so it does not jump from ear to ear', () => {
    const close = hear('droneShot', at(0.5, 0), listener);

    expect(Math.abs(close?.pan ?? 1)).toBeLessThan(SOUND.maxPan / 4);
  });

  it('measures from where the listener stands', () => {
    const away: Listener = { position: at(20, 20), yaw: 0 };

    expect(hear('enemyDown', at(20, 18), away)?.volume).toBeCloseTo(SOUNDS.enemyDown.volume);
  });
});

describe('SOUNDS', () => {
  it('keeps every volume and pitch variation in a sane range', () => {
    for (const { volume, variation } of Object.values(SOUNDS)) {
      expect(volume).toBeGreaterThan(0);
      expect(volume).toBeLessThanOrEqual(1);
      expect(variation).toBeGreaterThanOrEqual(0);
      expect(variation).toBeLessThan(0.3);
    }
  });
});

describe('hum', () => {
  it('is low and at its own pitch while the beam is held still', () => {
    expect(hum(0)).toEqual({ volume: HUM.volume, rate: 1 });
  });

  it('gets louder and higher the faster the beam swings', () => {
    const tones = [0, 0.5, 1.5, HUM.fullSwing].map(hum);

    expect(tones.map((tone) => tone.volume)).toEqual(
      tones.map((tone) => tone.volume).sort((a, b) => a - b),
    );
    expect(new Set(tones.map((tone) => tone.rate)).size).toBe(4);
    expect(tones[3].rate).toBeCloseTo(1 + HUM.swingPitch);
    expect(tones[3].volume).toBeCloseTo(HUM.volume + HUM.swingVolume);
  });

  it('goes no higher than a full swing, however wild', () => {
    expect(hum(HUM.fullSwing * 10)).toEqual(hum(HUM.fullSwing));
    expect(hum(-2)).toEqual(hum(0));
  });

  it('never drowns the rest: quieter at its loudest than an enemy firing', () => {
    expect(hum(HUM.fullSwing).volume).toBeLessThanOrEqual(SOUNDS.enemyShot.volume);
  });
});

describe('hearFrom', () => {
  it('hears any volume as `hear` hears a named sound', () => {
    const listener: Listener = { position: { x: 0, y: 0, z: 0 }, yaw: 0 };
    const at = { x: 6, y: 0, z: -9 };

    expect(hearFrom(SOUNDS.enemyShot.volume, at, listener)).toEqual({
      volume: hear('enemyShot', at, listener)?.volume,
      pan: hear('enemyShot', at, listener)?.pan,
    });
    expect(hearFrom(0.5, null, listener)).toEqual({ volume: 0.5, pan: 0 });
    expect(hearFrom(1, { x: SOUND.earshot, y: 0, z: 0 }, listener)).toBeNull();
  });
});
