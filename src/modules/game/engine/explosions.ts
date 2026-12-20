import * as THREE from 'three';
import { createParticles } from '@/modules/game/engine/particles';
import type { WeaponDefinition } from '@/modules/game/lib/content';
import { blastLook, facingAt, groundBelow } from '@/modules/game/lib/explosionLook';
import type { Explosion, Explosions } from '@/modules/game/lib/explosions';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import { findWeapon } from '@/modules/game/lib/weaponRegistry';

/** How a blast is drawn, beyond its look (`lib/explosionLook.ts`). */
const BLAST = {
  /**
   * The most of each drawn at once. A grenade's blast is 21 bright (its flash and sparks), 28
   * flames and puffs of smoke, and 2 on the ground. The editor's fastest launcher (30 rounds, a
   * grenade every 0.1 s) asked for up to 187, 429 and 15 at once on the yard; past these, the
   * oldest blasts' are what is not drawn (`sync` draws the youngest first).
   */
  bright: 256,
  clouds: 512,
  ground: 32,
  /** As cold as its fire gets, and the colour of its smoke. */
  ember: '#4a1c0c',
  smokeColor: '#5e5852',
  /** How much of the way to white its sparks and its shockwave are, from its core's colour. */
  whiter: 0.5,
  /** How solid the glow on the ground is at most. */
  glow: 0.9,
  /** Its light: candela as it goes off, and how far it reaches, of the blast's radius. */
  light: { peak: 80, reach: 2.5, above: 0.6 },
} as const;

export interface ExplosionSyncParams {
  explosions: Explosions;
  /** Seconds since the last step: each is drawn that much older. */
  ahead: number;
  /** The camera it is seen from: smoke is drawn back to front. */
  camera: THREE.Camera;
}

export interface ExplosionView {
  /** Draw the explosions going off. */
  sync(params: ExplosionSyncParams): void;
  /** The lights its blasts throw: a pool made with the view, dark when unused. */
  lights(): readonly THREE.PointLight[];
  dispose(): void;
}

export interface ExplosionViewParams {
  /** The weapons there are: an explosion is drawn as the weapon whose it is says. */
  weapons: readonly WeaponDefinition[];
  /** What a blast's shockwave and glow lie on, where it went off over one. */
  blocks?: readonly Box[];
  /**
   * How many lights its blasts throw at once (the youngest have them). Made with the view and
   * kept, dark when unused: adding or removing a light recompiles every material. None on a
   * low tier: each light is worked out for every pixel of every lit surface.
   */
  lights?: number;
}

/** The colours a blast is drawn in: its weapon's. */
interface Palette {
  white: THREE.Color;
  core: THREE.Color;
  fire: THREE.Color;
  ember: THREE.Color;
  smoke: THREE.Color;
  /** Its sparks and its shockwave: its core's colour, whiter. */
  bright: THREE.Color;
}

function paletteOf({ shot }: WeaponDefinition): Palette {
  const white = new THREE.Color('#ffffff');
  const core = new THREE.Color(shot.color);

  return {
    white,
    core,
    fire: new THREE.Color(shot.impactColor),
    ember: new THREE.Color(BLAST.ember),
    smoke: new THREE.Color(BLAST.smokeColor),
    bright: core.clone().lerp(white, BLAST.whiter),
  };
}

const heated = new THREE.Color();

/** A flame's colour at `heat`: white, its core's colour, its fire's, an ember as it cools. */
function colourAt(palette: Palette, heat: number): THREE.Color {
  if (heat > 0.6) {
    return heated.copy(palette.core).lerp(palette.white, (heat - 0.6) / 0.4);
  }
  if (heat > 0.25) {
    return heated.copy(palette.fire).lerp(palette.core, (heat - 0.25) / 0.35);
  }

  return heated.copy(palette.ember).lerp(palette.fire, heat / 0.25);
}

/** Where a blast went off: how high the ground under it is, and which way it opens. */
interface Place {
  ground: number;
  facing: Vec3;
}

/** A blast throwing light this frame, and how much (1 as it goes off). */
interface Lit {
  explosion: Explosion;
  palette: Palette;
  light: number;
}

/**
 * Draws the explosions going off (`lib/explosions.ts`), a rocket's or a grenade's, in the colours
 * of the weapon whose they are, as `blastLook` says: its flash and sparks in one layer of
 * particles added up, its flames and smoke in one mixed in, its shockwave and the glow under it
 * in one lying on the ground. Three draw calls, however many go off, and nothing made per blast.
 * The youngest throw the pool's lights (`lights`), which stand dark otherwise. The state is the
 * only truth: what is drawn is worked out from each explosion's id and age, every frame.
 */
export function createExplosionView(
  scene: THREE.Scene,
  { weapons, blocks = [], lights = 0 }: ExplosionViewParams,
): ExplosionView {
  // Its flash and sparks glow, added up; its flames and smoke are mixed in, as solid as they are
  // (added up, a dozen flames came out white in daylight), and drawn back to front together.
  const bright = createParticles(scene, { capacity: BLAST.bright, blend: 'add', order: 2 });
  const clouds = createParticles(scene, { capacity: BLAST.clouds, blend: 'mix', order: 1 });
  const ground = createParticles(scene, {
    capacity: BLAST.ground,
    blend: 'add',
    facing: 'up',
    order: 0,
  });
  const pool = Array.from({ length: lights }, () => {
    const light = new THREE.PointLight('#ffffff', 0, 0, 2);
    scene.add(light);

    return light;
  });
  /** Each weapon's colours, by its id. */
  const palettes = new Map<string, Palette>();
  /** Where each blast going off went off, worked out once. */
  const places = new Map<number, Place>();
  const smokeColour = new THREE.Color();

  function paletteFor(weapon: WeaponDefinition): Palette {
    let palette = palettes.get(weapon.id);
    if (!palette) {
      palette = paletteOf(weapon);
      palettes.set(weapon.id, palette);
    }

    return palette;
  }

  function placeOf({ id, at }: Explosion): Place {
    let place = places.get(id);
    if (!place) {
      place = { ground: groundBelow(at, blocks), facing: facingAt(at, blocks) };
      places.set(id, place);
    }

    return place;
  }

  /** Draw a blast: what it throws of light is returned, to be given a light. */
  function drawBlast(explosion: Explosion, palette: Palette, age: number): number {
    const look = blastLook({
      id: explosion.id,
      age,
      at: explosion.at,
      radius: explosion.radius,
      ...placeOf(explosion),
    });

    if (look.flash) {
      bright.add({ ...look.flash, color: palette.white });
    }
    for (const flame of look.flames) {
      clouds.add({ ...flame, color: colourAt(palette, flame.heat) });
    }
    for (const spark of look.sparks) {
      bright.add({ ...spark, color: palette.bright });
    }
    for (const puff of look.smoke) {
      clouds.add({ ...puff, color: smokeColour.copy(palette.smoke).lerp(palette.fire, puff.heat) });
    }
    if (look.shockwave) {
      const { at, radius, hollow, opacity } = look.shockwave;
      ground.add({ at, size: radius * 2, hollow, opacity, color: palette.bright });
    }
    ground.add({
      at: look.glowAt,
      size: look.glowSize,
      opacity: look.light * look.onGround * BLAST.glow,
      color: palette.fire,
    });

    return look.light;
  }

  return {
    sync({ explosions, ahead, camera }) {
      bright.clear();
      clouds.clear();
      ground.clear();
      const lit: Lit[] = [];
      const live = new Set<number>();

      // The youngest first: past a layer's room, what is not drawn is the oldest blasts' smoke,
      // never a blast just gone off.
      const youngestFirst = [...explosions.going].sort((a, b) => a.age - b.age);
      for (const explosion of youngestFirst) {
        const weapon = findWeapon(weapons, explosion.weapon);
        if (!weapon) {
          continue;
        }

        const palette = paletteFor(weapon);
        live.add(explosion.id);
        const light = drawBlast(explosion, palette, explosion.age + ahead);
        if (light > 0) {
          lit.push({ explosion, palette, light });
        }
      }

      bright.show(camera);
      clouds.show(camera);
      ground.show(camera);
      for (const id of places.keys()) {
        if (!live.has(id)) {
          places.delete(id);
        }
      }

      // The youngest throw the lights; the rest of the pool stands dark.
      lit.sort((a, b) => a.explosion.age - b.explosion.age);
      pool.forEach((light, n) => {
        const blast = lit[n];
        if (!blast) {
          light.intensity = 0;
          return;
        }

        const { at, radius } = blast.explosion;
        light.position.set(at.x, at.y + BLAST.light.above, at.z);
        light.color.copy(blast.palette.fire);
        light.distance = radius * BLAST.light.reach;
        light.intensity = BLAST.light.peak * blast.light;
      });
    },

    lights: () => pool,

    dispose() {
      bright.dispose();
      clouds.dispose();
      ground.dispose();
      for (const light of pool) {
        scene.remove(light);
        light.dispose();
      }
      places.clear();
    },
  };
}
