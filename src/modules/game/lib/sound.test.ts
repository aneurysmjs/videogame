import { describe, expect, it } from 'vitest';
import { TEST_SOUNDS as SOUNDS } from '@/modules/game/lib/fixtures';
import type { Vec3 } from '@/modules/game/lib/level';
import { orbitOffset } from '@/modules/game/lib/orbit';
import {
  CLATTER,
  clankLoudness,
  type HearParams,
  hear,
  hearFrom,
  hum,
  HUM,
  type Listener,
  paceClatter,
  quieter,
  SIZZLE,
  sizzle,
  SOUND,
} from '@/modules/game/lib/sound';

function at(x: number, z: number, y = 0): Vec3 {
  return { x, y, z };
}

/** At the origin, with the camera behind on the +z side, looking down -z: +x is to the right. */
const listener: Listener = { position: at(0, 0), yaw: 0 };

/** `listener` hearing the test sounds. */
function ears(listener: Listener): HearParams {
  return { listener, sounds: SOUNDS };
}

describe('hear', () => {
  it('plays the player’s own sounds at full volume, in the middle', () => {
    expect(hear('jump', null, ears(listener))).toEqual({
      name: 'jump',
      volume: SOUNDS.jump.volume,
      pan: 0,
    });
  });

  it('plays a sound right beside the player at full volume', () => {
    expect(hear('droneShot', at(0, -2), ears(listener))?.volume).toBeCloseTo(
      SOUNDS.droneShot.volume,
    );
  });

  it('makes a sound quieter the further away it is', () => {
    const volumes = [5, 12, 20, 35].map(
      (z) => hear('enemyShot', at(0, -z), ears(listener))?.volume ?? 0,
    );

    expect(volumes[0]).toBeLessThan(SOUNDS.enemyShot.volume);
    expect(volumes).toEqual([...volumes].sort((a, b) => b - a));
    expect(new Set(volumes).size).toBe(4);
    expect(volumes[3]).toBeGreaterThan(0);
  });

  it('still lets you hear an enemy firing from as far as it can', () => {
    const heard = hear('enemyShot', at(0, -20), ears(listener));

    expect(heard?.volume).toBeGreaterThan(SOUNDS.enemyShot.volume * 0.25);
  });

  it('hears nothing from out of earshot', () => {
    expect(hear('enemyDown', at(0, -SOUND.earshot), ears(listener))).toBeNull();
    expect(hear('enemyDown', at(30, 30), ears(listener))).toBeNull();
  });

  it('counts height as distance too', () => {
    const level = hear('enemyDown', at(0, -10), ears(listener));
    const above = hear('enemyDown', at(0, -10, 8), ears(listener));

    expect(above?.volume).toBeLessThan(level?.volume ?? 0);
  });

  it('places a sound on the side it comes from', () => {
    expect(hear('enemyShot', at(10, 0), ears(listener))?.pan).toBeCloseTo(SOUND.maxPan);
    expect(hear('enemyShot', at(-10, 0), ears(listener))?.pan).toBeCloseTo(-SOUND.maxPan);
    expect(hear('enemyShot', at(0, -10), ears(listener))?.pan).toBeCloseTo(0);
    expect(hear('enemyShot', at(0, 10), ears(listener))?.pan).toBeCloseTo(0);
  });

  it('goes by where the camera looks, not by the map', () => {
    // Turned right round: what was on the right is now on the left.
    const turned: Listener = { position: at(0, 0), yaw: Math.PI };

    expect(hear('enemyShot', at(10, 0), ears(turned))?.pan).toBeCloseTo(-SOUND.maxPan);
  });

  it('agrees with the camera about which side is which', () => {
    // A quarter turn: the camera sits on the +x side (`orbitOffset`), looking down -x, so its
    // right hand points down -z.
    const yaw = Math.PI / 2;
    const camera = orbitOffset({ yaw, pitch: 0, distance: 1 });

    expect(camera.x).toBeCloseTo(1);
    expect(hear('enemyShot', at(0, -10), ears({ position: at(0, 0), yaw }))?.pan).toBeCloseTo(
      SOUND.maxPan,
    );
  });

  it('keeps a sound close by near the middle, so it does not jump from ear to ear', () => {
    const close = hear('droneShot', at(0.5, 0), ears(listener));

    expect(Math.abs(close?.pan ?? 1)).toBeLessThan(SOUND.maxPan / 4);
  });

  it('measures from where the listener stands', () => {
    const away: Listener = { position: at(20, 20), yaw: 0 };

    expect(hear('enemyDown', at(20, 18), ears(away))?.volume).toBeCloseTo(SOUNDS.enemyDown.volume);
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
});

describe('hearFrom', () => {
  it('hears any volume as `hear` hears a named sound', () => {
    const listener: Listener = { position: { x: 0, y: 0, z: 0 }, yaw: 0 };
    const at = { x: 6, y: 0, z: -9 };

    expect(hearFrom(SOUNDS.enemyShot.volume, at, listener)).toEqual({
      volume: hear('enemyShot', at, ears(listener))?.volume,
      pan: hear('enemyShot', at, ears(listener))?.pan,
    });
    expect(hearFrom(0.5, null, listener)).toEqual({ volume: 0.5, pan: 0 });
    expect(hearFrom(1, { x: SOUND.earshot, y: 0, z: 0 }, listener)).toBeNull();
  });
});

describe('sizzle', () => {
  it('sizzles only where the beam lands, louder and higher cutting into something', () => {
    expect(sizzle({ striking: false, cutting: false })).toBeNull();
    const onAWall = sizzle({ striking: true, cutting: false })!;
    const cutting = sizzle({ striking: true, cutting: true })!;

    expect(onAWall.volume).toBe(SIZZLE.surface);
    expect(cutting.volume).toBeGreaterThan(onAWall.volume);
    expect(cutting.rate).toBeGreaterThan(onAWall.rate);
  });
});

describe('clankLoudness', () => {
  it('is louder for a harder knock and a heavier piece, never over the clank itself', () => {
    const heavy = CLATTER.heavy;

    expect(clankLoudness({ speed: 3, mass: heavy })).toBeLessThan(
      clankLoudness({ speed: 6, mass: heavy }),
    );
    expect(clankLoudness({ speed: 6, mass: heavy / 10 })).toBeLessThan(
      clankLoudness({ speed: 6, mass: heavy }),
    );
    expect(clankLoudness({ speed: 50, mass: 10 })).toBe(1);
    // A crumb is still heard.
    expect(clankLoudness({ speed: CLATTER.loud, mass: 0 })).toBe(CLATTER.light);
  });

  it('turns a cue down, and leaves nothing as nothing', () => {
    expect(quieter({ name: 'clank', volume: 0.6, pan: 0.2 }, 0.5)).toEqual({
      name: 'clank',
      volume: 0.3,
      pan: 0.2,
    });
    expect(quieter(null, 0.5)).toBeNull();
  });
});

describe('paceClatter', () => {
  const knock = (speed: number) => ({ speed, mass: CLATTER.heavy, id: speed });

  it('hears a pile coming down as a few clanks, the loudest, then waits', () => {
    const pile = [2.5, 6, 3, 9, 4, 2.2, 5, 7].map(knock);
    const first = paceClatter(CLATTER.together, { knocks: pile, dt: 1 / 60 });

    expect(first.heard.map(({ id }) => id)).toEqual([9, 7, 6]);
    // The next step hears none: there is no room yet.
    const next = paceClatter(first.room, { knocks: pile, dt: 1 / 60 });
    expect(next.heard).toEqual([]);
    // A fifth of a second on, one.
    const later = paceClatter(next.room, { knocks: pile, dt: 1 / CLATTER.rate });
    expect(later.heard.map(({ id }) => id)).toEqual([9]);
  });

  it('hears a piece bouncing at every bounce, but a stream of knocks a few a second', () => {
    /** How many are heard over two seconds, with a knock every `every` steps. */
    const heardOver = (every: number) => {
      let room: number = CLATTER.together;
      let heard = 0;
      for (let step = 0; step < 120; step++) {
        const paced = paceClatter(room, {
          knocks: step % every === 0 ? [knock(4)] : [],
          dt: 1 / 60,
        });
        room = paced.room;
        heard += paced.heard.length;
      }
      return heard;
    };

    // Twice a second: every one.
    expect(heardOver(30)).toBe(4);
    // Every step: as many as fit at once, then `rate` a second (less what is left over).
    expect(heardOver(1)).toBeLessThanOrEqual(CLATTER.together + 2 * CLATTER.rate);
    expect(heardOver(1)).toBeGreaterThan(CLATTER.together + 2 * CLATTER.rate - 2);
  });
});
