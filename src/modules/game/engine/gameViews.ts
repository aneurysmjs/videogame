import type * as THREE from 'three';
import { createBackblastView } from '@/modules/game/engine/backblasts';
import { createChargeLaserView } from '@/modules/game/engine/chargeLaser';
import type { Crowd } from '@/modules/game/engine/crowd';
import { createDroneView } from '@/modules/game/engine/drones';
import { createEnemyView, type EnemyView } from '@/modules/game/engine/enemies';
import { createExplosionView } from '@/modules/game/engine/explosions';
import type { FollowCamera } from '@/modules/game/engine/followCamera';
import { createFragmentView, type FragmentView } from '@/modules/game/engine/fragments';
import type { FrameView } from '@/modules/game/engine/frame';
import { createGrenadeView } from '@/modules/game/engine/grenades';
import { createHeatView } from '@/modules/game/engine/heatView';
import {
  beamStyleOf,
  createLaserBeam,
  CUTTER,
  type LaserBeamView,
} from '@/modules/game/engine/laserBeam';
import type { LightPool } from '@/modules/game/engine/lightPool';
import { createPlantedView, createPlantSpotView } from '@/modules/game/engine/planted';
import { createPlayerView, type PlayerView } from '@/modules/game/engine/playerView';
import { createRocketView, type RocketView } from '@/modules/game/engine/rockets';
import { createShotView } from '@/modules/game/engine/shots';
import { createTargetingView } from '@/modules/game/engine/targeting';
import { createTracerView } from '@/modules/game/engine/tracers';
import type { ViewMeter } from '@/modules/game/engine/viewMeter';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { CharacterModel, EnemyModels } from '@/modules/game/infra/characterModels';
import type { WeaponModels } from '@/modules/game/infra/propModels';
import { characterTuningOf } from '@/modules/game/lib/character';
import { STEP } from '@/modules/game/lib/clock';
import { droneKindsOf } from '@/modules/game/lib/droneKinds';
import { spawningTypes } from '@/modules/game/lib/enemies';
import { keptFor } from '@/modules/game/lib/kept';
import { EMPTY_SHOTS, type ShotStyle } from '@/modules/game/lib/shooting';
import { shrapnelTracers } from '@/modules/game/lib/shrapnel';
import { herHeats } from '@/modules/game/lib/step/readouts';
import { type GameSetup, gunsOf } from '@/modules/game/lib/step/setup';
import type { GameState } from '@/modules/game/lib/step/state';
import { isAlive } from '@/modules/game/lib/vitals';
import { carriedBy, droneWeaponOf, laserOf, weaponOf } from '@/modules/game/lib/weaponRegistry';

export interface GameViewsParams {
  /**
   * What the game is played on as it starts: its content (a view each for what it can draw), its
   * level, and the weapons she carries.
   */
  setup: GameSetup;
  /** The game as it starts: where she stands. */
  state: GameState;
  /** The player's model: `null` draws the capsule. */
  playerModel: CharacterModel | null;
  /** Each type of enemy's model, by its id: a robot without one. */
  enemyModels: Partial<EnemyModels>;
  /** Each weapon's model, by its id: a weapon with none is drawn from its look. */
  weaponModels: WeaponModels;
  /** Where the models' files come from, counted by the loading bar. */
  store: AssetStore;
  /** The camera behind her: the player's view places it, the others are seen from it. */
  follow: FollowCamera;
  /**
   * The game's lights (`engine/lightPool.ts`, as many as the tier has: `Quality.lights`): her
   * beam where it lands, a rocket's flame and a blast each offer it one. `null` for views that
   * throw no light at all (the benchmark's other players, unless told to).
   */
  lights: LightPool | null;
  /**
   * The game's copies (`engine/crowd.ts`): its drones, its shots in flight, their tracers and
   * their impacts are drawn as copies of shapes every view of the game shares. The views add
   * theirs each frame; whoever syncs them shows the lot after (`Crowd.show`).
   */
  crowd: Crowd;
  /**
   * What times each view on its own, by its name (`engine/viewMeter.ts`): a benchmark's, told
   * to. Not timed unless given.
   */
  meter?: ViewMeter | null;
  /** What is drawn at random is rolled from it (the laser's sparks): `Math.random` unless given. */
  random?: () => number;
  /**
   * Whether what draws the game fogs every material's light (three.js's new renderer,
   * `Drawer.nodes`): the cut's look is then fogged by three.js's own fog. Not unless told.
   */
  fogInLight?: boolean;
  /**
   * Whether what gives off light is drawn brighter than the screen's white, for a bloom to
   * spread (`Drawer.glows`): her beam, the drones' eyes and a suit's lights. Not unless told.
   */
  glows?: boolean;
}

/**
 * Everything a game draws from its state, synced in the order it is drawn (`sync`) and released
 * together (`dispose`), with the views the engine asks more of than a frame by name.
 */
export interface GameViews extends FrameView {
  /** The player: her muzzle flashes and kicks as she fires. */
  player: PlayerView;
  /** The enemies: one's muzzle flashes as it fires, a type is fetched before it spawns. */
  enemies: EnemyView;
  /** The rockets in flight, the pieces of what was cut and the laser's beam: what the laser cuts. */
  rockets: RocketView;
  fragments: FragmentView;
  beam: LaserBeamView;
}

/** How a piece of shrapnel is drawn, whatever its weapon's shot: a thin streak, metres across and long. */
const SHRAPNEL_STREAK: Pick<ShotStyle, 'width' | 'length'> = { width: 0.03, length: 0.6 };

/** `view` with the name it is timed under. */
function named(name: string, view: FrameView): [name: string, view: FrameView] {
  return [name, view];
}

/**
 * Make every view of a game in `scene`: one `createXView` for each thing the state holds, each
 * adapted to a `FrameView` that hands it what it needs of the frame. A new thing to draw is a view
 * in the list here. The player's comes first (it places the camera the others are seen from); her
 * laser's beam, her weapon's heat and its warning laser come after her, since they leave her
 * muzzle where it is drawn.
 */
export function createGameViews(
  scene: THREE.Scene,
  {
    setup,
    state,
    playerModel,
    enemyModels,
    weaponModels,
    store,
    follow,
    lights,
    crowd,
    meter = null,
    random,
    fogInLight = false,
    glows = false,
  }: GameViewsParams,
): GameViews {
  const { content, level, carried } = setup;
  const player = createPlayerView(scene, {
    setup,
    state,
    model: playerModel,
    weaponModels,
    store,
    follow,
    glows,
  });

  /** Her guns, each drawing its shots as its own look: those in flight, and its tracers. */
  const guns = gunsOf(setup);
  const shotViews = guns.map((id) => createShotView(crowd, weaponOf(content.weapons, id).shot));
  // A hitscan gun's shots, drawn running from her muzzle to what they hit.
  const tracerViews = guns.map((id) => createTracerView(crowd, weaponOf(content.weapons, id).shot));
  // The pieces of what her laser has cut up, made ready for each enemy as it comes in.
  const fragments = createFragmentView(scene, { fogInLight });
  const enemies = createEnemyView(scene, {
    definitions: content.enemies,
    weapons: content.weapons,
    models: enemyModels,
    weaponModels,
    store,
    onSolid: fragments.expect,
    glows,
  });
  // Only the types that can spawn are fetched.
  enemies.want(spawningTypes(setup.world.roster));
  /** Each type's bolts, drawn as its weapon's shots. */
  const types = content.enemies.map(({ id }) => id);
  const boltViews = content.enemies.map((definition) =>
    createShotView(crowd, carriedBy(definition, content.weapons).weapon.shot),
  );

  const drones = createDroneView(scene, { definitions: content.drones, crowd, glows });
  /** The types of drone as the drones' view asks them: made again only when the setup is another. */
  const droneKindsAt = keptFor(droneKindsOf);
  /**
   * Each type of drone's shots, drawn as its weapon's shots: only the types that carry one (one
   * with none never fires).
   */
  const armedDrones = content.drones.flatMap((definition) => {
    const weapon = droneWeaponOf(definition, content.weapons);
    return weapon ? [{ type: definition.id, shot: weapon.shot }] : [];
  });
  const droneShotViews = armedDrones.map(({ shot }) => createShotView(crowd, shot));

  // The player's laser, its beam as its weapon's shot says.
  const herLaser = laserOf(carried);
  const beam = createLaserBeam(scene, {
    style: herLaser ? beamStyleOf(herLaser.weapon.shot) : CUTTER,
    random,
    glows,
    lights,
  });
  // Rockets in flight, drawn as the launcher that fired each says.
  const rockets = createRocketView(scene, { weapons: content.weapons, lights });
  // Grenades, where the physics engine's world has them.
  const grenades = createGrenadeView(scene, { weapons: content.weapons });
  // Her weapon's heat at its muzzle: a glow as it heats, smoke once it overheats.
  const heat = createHeatView(scene);
  // The warning laser of a weapon she charges, from her muzzle along her aim.
  const chargeLaser = createChargeLaserView(scene, { weapons: content.weapons });
  // The salvo she charges or sends: its circle on the ground, and the arc to it. Or the arc of the
  // grenade she is about to throw.
  const targeting = createTargetingView(scene, { weapons: content.weapons, ground: level });
  // The charges planted, and the spot of the one she is about to plant.
  const planted = createPlantedView(crowd, { weapons: content.weapons, glows });
  const plantSpot = createPlantSpotView(scene);
  // The explosions going off, a rocket's or a grenade's, in the colours of its weapon.
  const explosions = createExplosionView(scene, {
    weapons: content.weapons,
    blocks: level.blocks,
    lights,
  });
  /** The shrapnel each burst throws out, a streak a piece, in its weapon's shot's colour. */
  const shrapnelViews = content.weapons.flatMap(({ id, shrapnel, shot }) =>
    shrapnel ? [{ id, view: createTracerView(crowd, { ...shot, ...SHRAPNEL_STREAK }) }] : [],
  );
  // The backblasts behind the tubes that fire rockets: a flash, then fire, smoke and dust.
  const backblasts = createBackblastView(scene, { blocks: level.blocks });

  /**
   * Everything drawn from the state, in the order it is drawn: the player's first. Each by the
   * name it is timed under where the views are timed apart (`ViewMeter`).
   */
  const views: [name: string, view: FrameView][] = [
    ['player', player],
    named('enemies', {
      sync: ({ state: now, alpha, elapsed, tuning, camera }) =>
        enemies.sync({
          previous: now.before.enemies,
          current: now.enemies,
          alpha,
          step: STEP,
          frameTime: elapsed,
          camera,
          tuning: tuning.enemies,
          player: isAlive(now.vitals) ? player.root.position : null,
        }),
      dispose: () => enemies.dispose(),
    }),
    named('drones', {
      sync: ({ state: now, setup: on, alpha, elapsed, camera }) => {
        const her = characterTuningOf(on);
        drones.sync({
          previous: now.before.drones,
          current: now.drones,
          alpha,
          frameTime: elapsed,
          camera,
          fade: follow.lens(),
          powered: isAlive(now.vitals),
          kinds: droneKindsAt(on),
          patient: {
            position: now.player.position,
            health: now.vitals.health,
            maxHealth: her.health,
            alive: isAlive(now.vitals),
          },
          // Her model as the player's view placed it this frame (it is drawn first): a repair
          // beam ends on her, not where the last step left her.
          owner: { feet: player.root.position, height: her.height },
          interceptions: now.interceptions.shown,
        });
      },
      dispose: () => drones.dispose(),
    }),
    ...guns.map((id, index) =>
      named('shots', {
        sync: ({ state: now, owed }) => shotViews[index].sync(now.shots[id] ?? EMPTY_SHOTS, owed),
        dispose: () => shotViews[index].dispose(),
      }),
    ),
    ...guns.map((id, index) =>
      named('tracers', {
        sync: ({ state: now, owed }) =>
          tracerViews[index].sync((now.shots[id] ?? EMPTY_SHOTS).tracers, owed),
        dispose: () => tracerViews[index].dispose(),
      }),
    ),
    // The enemies' bolts and the drones' shots are shots as hers are: timed with them.
    ...types.map((type, index) =>
      named('shots', {
        sync: ({ state: now, owed }) => boltViews[index].sync(now.bolts[type], owed),
        dispose: () => boltViews[index].dispose(),
      }),
    ),
    ...armedDrones.map(({ type }, index) =>
      named('shots', {
        sync: ({ state: now, owed }) => droneShotViews[index].sync(now.droneShots[type], owed),
        dispose: () => droneShotViews[index].dispose(),
      }),
    ),
    named('rockets', {
      sync: ({ state: now, owed, elapsed, camera }) =>
        rockets.sync({ rockets: [now.rockets], ahead: owed, elapsed, camera }),
      dispose: () => rockets.dispose(),
    }),
    named('grenades', {
      sync: ({ state: now, alpha, elapsed, camera }) =>
        grenades.sync({
          grenades: [now.grenades],
          before: [now.before.grenades],
          alpha,
          elapsed,
          camera,
        }),
      dispose: () => grenades.dispose(),
    }),
    named('targeting', {
      sync: ({ state: now, alpha, elapsed, camera }) =>
        targeting.sync({
          targeting: now.targeting,
          before: now.before.targeting,
          alpha,
          elapsed,
          camera,
        }),
      dispose: () => targeting.dispose(),
    }),
    named('planted', {
      sync: ({ state: now, alpha, owed }) =>
        planted.sync({
          planted: now.planted,
          before: now.before.planted,
          enemies: now.enemies,
          alpha,
          ahead: owed,
        }),
      dispose: () => planted.dispose(),
    }),
    named('plantSpot', {
      sync: ({ state: now, alpha }) =>
        plantSpot.sync({ targeting: now.targeting, before: now.before.targeting, alpha }),
      dispose: () => plantSpot.dispose(),
    }),
    named('explosions', {
      sync: ({ state: now, owed, camera }) =>
        explosions.sync({ explosions: now.explosions, ahead: owed, camera }),
      dispose: () => explosions.dispose(),
    }),
    ...shrapnelViews.map(({ id, view }) =>
      named('shrapnel', {
        sync: ({ state: now, owed }) => {
          for (const explosion of now.explosions.going) {
            if (explosion.weapon === id) {
              view.sync(shrapnelTracers(explosion), owed);
            }
          }
        },
        dispose: () => view.dispose(),
      }),
    ),
    named('backblasts', {
      sync: ({ state: now, owed, camera }) =>
        backblasts.sync({ backblasts: now.backblasts, ahead: owed, camera }),
      dispose: () => backblasts.dispose(),
    }),
    named('pieces', {
      sync: ({ state: now, alpha, elapsed }) => {
        // The cuts cool on the game's time: slowed with it, still while it is paused.
        fragments.advance(elapsed);
        fragments.sync(now.before.fragments, now.fragments, alpha);
      },
      dispose: () => fragments.dispose(),
    }),
    named('beam', {
      // The beam leaves the muzzle where the weapon is drawn: a little behind where the step has
      // it, and still coming up in the first moments. So it is drawn after her.
      sync: ({ state: now, elapsed }) =>
        beam.sync(now.beam && { ...now.beam, origin: player.muzzle() }, elapsed),
      dispose: () => beam.dispose(),
    }),
    named('heat', {
      // Her weapon's heat, at its muzzle where it is drawn: after her too.
      sync: ({ state: now, setup: on, elapsed, camera }) =>
        heat.sync({
          heats: herHeats(on, now),
          // The weapon in her hands: the one going away, while a switch has it there.
          armed: player.wielding(),
          drawn: isAlive(now.vitals),
          muzzle: player.muzzle(),
          elapsed,
          camera,
        }),
      dispose: () => heat.dispose(),
    }),
    named('chargeLaser', {
      // The warning laser leaves the muzzle where the weapon is drawn, as her laser's beam does:
      // after her.
      sync: ({ state: now, elapsed }) =>
        chargeLaser.sync({ charging: now.charging, muzzle: player.muzzle(), elapsed }),
      dispose: () => chargeLaser.dispose(),
    }),
  ];

  return {
    player,
    enemies,
    rockets,
    fragments,
    beam,

    sync(frame) {
      if (!meter) {
        for (const [, view] of views) {
          view.sync(frame);
        }

        return;
      }
      for (const [name, view] of views) {
        meter.begin();
        view.sync(frame);
        meter.end(name);
      }
    },

    dispose() {
      for (const [, view] of views) {
        view.dispose();
      }
    },
  };
}
