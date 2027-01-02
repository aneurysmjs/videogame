import type * as THREE from 'three';
import { createChargeLaserView } from '@/modules/game/engine/chargeLaser';
import type { Crowd } from '@/modules/game/engine/crowd';
import { createDroneView } from '@/modules/game/engine/drones';
import type { FollowCamera } from '@/modules/game/engine/followCamera';
import type { FrameView } from '@/modules/game/engine/frame';
import { createHeatView } from '@/modules/game/engine/heatView';
import {
  beamStyleOf,
  createLaserBeam,
  CUTTER,
  type LaserBeamView,
} from '@/modules/game/engine/laserBeam';
import type { LightPool } from '@/modules/game/engine/lightPool';
import { createPlayerView, type PlayerView } from '@/modules/game/engine/playerView';
import { createShotView } from '@/modules/game/engine/shots';
import { createTracerView } from '@/modules/game/engine/tracers';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { CharacterModel } from '@/modules/game/infra/characterModels';
import type { WeaponModels } from '@/modules/game/infra/propModels';
import { characterTuningOf } from '@/modules/game/lib/character';
import { droneKindsOf } from '@/modules/game/lib/droneKinds';
import { keptFor } from '@/modules/game/lib/kept';
import { EMPTY_SHOTS } from '@/modules/game/lib/shooting';
import { herHeats } from '@/modules/game/lib/step/readouts';
import { type GameSetup, gunsOf } from '@/modules/game/lib/step/setup';
import type { GameState } from '@/modules/game/lib/step/state';
import { isAlive } from '@/modules/game/lib/vitals';
import { droneWeaponOf, laserOf, weaponOf } from '@/modules/game/lib/weaponRegistry';

/**
 * What is drawn of one seat of a match, from her own game (`GameFrame`): her, her drones, her
 * guns' shots, and what leaves her muzzle. What she has in the world that the match draws once for
 * everyone (rockets, grenades, charges, blasts) is the match's (`engine/matchViews.ts`).
 *
 * They are made in three parts, since the match makes and draws others in between.
 */

/** A view with the name it is timed under (`engine/viewMeter.ts`). */
export type NamedView = [name: string, view: FrameView];

/** `view` with the name it is timed under. */
export function named(name: string, view: FrameView): NamedView {
  return [name, view];
}

/** What a seat's views are made with that is the same for every seat. */
export interface SeatViewsShared {
  /** Each weapon's model, by its id: a weapon with none is drawn from its look. */
  weaponModels: WeaponModels;
  /** Where the models' files come from, counted by the loading bar. */
  store: AssetStore;
  /**
   * The camera behind the player whose page this is: her view places it, the others are seen from
   * it.
   */
  follow: FollowCamera;
  /**
   * The game's lights (`engine/lightPool.ts`, as many as the tier has: `Quality.lights`): a beam
   * where it lands, a rocket's flame and a blast each offer it one. `null` for views that throw no
   * light at all (the benchmark's other players, unless told to).
   */
  lights: LightPool | null;
  /**
   * The game's copies (`engine/crowd.ts`): its drones, its shots in flight, their tracers and
   * their impacts are drawn as copies of shapes every view of the game shares. The views add
   * theirs each frame; whoever syncs them shows the lot after (`Crowd.show`).
   */
  crowd: Crowd;
  /** What is drawn at random is rolled from it (the laser's sparks): `Math.random` unless given. */
  random?: () => number;
  /**
   * Whether what gives off light is drawn brighter than the screen's white, for a bloom to
   * spread (`Drawer.glows`): a beam, the drones' eyes and a suit's lights. Not unless told.
   */
  glows?: boolean;
}

export interface SeatViewsParams extends SeatViewsShared {
  /** What she plays on and with as the match starts: the weapons she carries, above all. */
  setup: GameSetup;
  /** Her game as it starts: where she stands. */
  state: GameState;
  /** Her model: `null` draws the capsule. */
  playerModel: CharacterModel | null;
  /** Whether this is her page as the match starts. */
  yours: boolean;
}

/** Her character, and her guns' shots: those in flight, and its tracers. */
export function createBodyViews(
  scene: THREE.Object3D,
  {
    setup,
    state,
    playerModel,
    weaponModels,
    store,
    follow,
    yours,
    crowd,
    glows = false,
  }: SeatViewsParams,
): { player: PlayerView; shots: NamedView[] } {
  const { content } = setup;
  const player = createPlayerView(scene, {
    setup,
    state,
    model: playerModel,
    weaponModels,
    store,
    follow,
    yours,
    glows,
  });
  // Each of her guns drawing its shots as its own look.
  const guns = gunsOf(setup);
  const shotViews = guns.map((id) => createShotView(crowd, weaponOf(content.weapons, id).shot));
  // A hitscan gun's shots, drawn running from her muzzle to what they hit.
  const tracerViews = guns.map((id) => createTracerView(crowd, weaponOf(content.weapons, id).shot));

  return {
    player,
    shots: [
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
    ],
  };
}

/** What her drones and her laser's beam are drawn as. */
export interface SquadViews {
  drones: NamedView;
  /** Each type of drone's shots, drawn as its weapon's shots. */
  shots: NamedView[];
  beam: LaserBeamView;
}

/** Her drones and their shots, and her laser's beam, where `player` has her. */
export function createSquadViews(
  scene: THREE.Object3D,
  { setup: { content, carried }, follow, crowd, lights, random, glows = false }: SeatViewsParams,
  player: PlayerView,
): SquadViews {
  const drones = createDroneView(scene, { definitions: content.drones, crowd, glows });
  /** The types of drone as the drones' view asks them: made again only when the setup is another. */
  const droneKindsAt = keptFor(droneKindsOf);
  // Only the types that carry a weapon: one with none never fires.
  const armedDrones = content.drones.flatMap((definition) => {
    const weapon = droneWeaponOf(definition, content.weapons);
    return weapon ? [{ type: definition.id, shot: weapon.shot }] : [];
  });
  const droneShotViews = armedDrones.map(({ shot }) => createShotView(crowd, shot));
  // Her laser, its beam as its weapon's shot says.
  const herLaser = laserOf(carried);
  const beam = createLaserBeam(scene, {
    style: herLaser ? beamStyleOf(herLaser.weapon.shot) : CUTTER,
    random,
    glows,
    lights,
  });

  return {
    drones: named('drones', {
      sync: ({ state: now, setup: on, alpha, dronesAt, elapsed, camera }) => {
        const her = characterTuningOf(on);
        drones.sync({
          previous: now.before.drones,
          current: now.drones,
          alpha: dronesAt?.alpha ?? alpha,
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
    shots: armedDrones.map(({ type }, index) =>
      named('shots', {
        sync: ({ state: now, owed, dronesAt }) =>
          droneShotViews[index].sync(now.droneShots[type], dronesAt?.owed ?? owed),
        dispose: () => droneShotViews[index].dispose(),
      }),
    ),
    beam,
  };
}

/** Her laser's `beam`, as it is drawn from her muzzle. */
export function beamFrom(player: PlayerView, beam: LaserBeamView): NamedView {
  return named('beam', {
    // The beam leaves the muzzle where the weapon is drawn: a little behind where the step has
    // it, and still coming up in the first moments. So it is drawn after her.
    sync: ({ state: now, elapsed }) =>
      beam.sync(now.beam && { ...now.beam, origin: player.muzzle() }, elapsed),
    dispose: () => beam.dispose(),
  });
}

/** Her weapon's heat at its muzzle, and the warning laser of one she charges. */
export function createMuzzleViews(
  scene: THREE.Object3D,
  { setup: { content } }: Pick<SeatViewsParams, 'setup'>,
  player: PlayerView,
): NamedView[] {
  // A glow as it heats, smoke once it overheats.
  const heat = createHeatView(scene);
  // From her muzzle along her aim.
  const chargeLaser = createChargeLaserView(scene, { weapons: content.weapons });

  return [
    named('heat', {
      // At its muzzle where it is drawn: after her.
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
      // It leaves the muzzle where the weapon is drawn, as her laser's beam does: after her.
      sync: ({ state: now, elapsed }) =>
        chargeLaser.sync({ charging: now.charging, muzzle: player.muzzle(), elapsed }),
      dispose: () => chargeLaser.dispose(),
    }),
  ];
}
