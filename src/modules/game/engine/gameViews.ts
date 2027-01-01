import type * as THREE from 'three';
import { createEnemyView, type EnemyView } from '@/modules/game/engine/enemies';
import { createFragmentView, type FragmentView } from '@/modules/game/engine/fragments';
import type { LaserBeamView } from '@/modules/game/engine/laserBeam';
import {
  createMatchViews,
  type MatchViews,
  type MatchViewsParams,
} from '@/modules/game/engine/matchViews';
import type { PlayerView } from '@/modules/game/engine/playerView';
import { named } from '@/modules/game/engine/seatViews';
import { createShotView } from '@/modules/game/engine/shots';
import type { CharacterModel, EnemyModels } from '@/modules/game/infra/characterModels';
import { STEP } from '@/modules/game/lib/clock';
import { spawningTypes } from '@/modules/game/lib/enemies';
import { frameOfGame } from '@/modules/game/lib/matchFrame';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import type { GameState } from '@/modules/game/lib/step/state';
import { isAlive } from '@/modules/game/lib/vitals';
import { carriedBy } from '@/modules/game/lib/weaponRegistry';

export interface GameViewsParams extends Omit<
  MatchViewsParams,
  'content' | 'level' | 'frame' | 'playerModel' | 'more'
> {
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
  /**
   * Whether what draws the game fogs every material's light (three.js's new renderer,
   * `Drawer.nodes`): the cut's look is then fogged by three.js's own fog. Not unless told.
   */
  fogInLight?: boolean;
}

/**
 * Everything a single-player game draws: a match of one's views, with the ones the engine asks
 * more of than a frame by name.
 */
export interface GameViews extends Pick<MatchViews, 'rockets' | 'sync' | 'dispose'> {
  /** The player: her muzzle flashes and kicks as she fires. */
  player: PlayerView;
  /** The enemies: one's muzzle flashes as it fires, a type is fetched before it spawns. */
  enemies: EnemyView;
  /** The pieces of what was cut and the laser's beam: with the rockets, what the laser cuts. */
  fragments: FragmentView;
  beam: LaserBeamView;
}

/**
 * Make every view of a single-player game in `scene`: a match of one's (`createMatchViews`), and
 * what no online match has: the enemies, their bolts, and the pieces of what her laser cut up.
 */
export function createGameViews(
  scene: THREE.Scene,
  { setup, state, playerModel, enemyModels, fogInLight = false, ...shared }: GameViewsParams,
): GameViews {
  const { content } = setup;
  const { weaponModels, store, crowd, glows = false } = shared;
  let fragments!: FragmentView;
  let enemies!: EnemyView;

  const match = createMatchViews(scene, {
    ...shared,
    content,
    level: setup.level,
    frame: frameOfGame({
      state,
      setup,
      respawned: false,
      alpha: 1,
      elapsed: 0,
      real: 0,
      owed: 0,
      step: 0,
    }),
    playerModel: () => playerModel,

    more(player) {
      // The pieces of what her laser has cut up, made ready for each enemy as it comes in.
      fragments = createFragmentView(scene, { fogInLight });
      enemies = createEnemyView(scene, {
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
      const bolts = content.enemies.map((definition) => ({
        type: definition.id,
        view: createShotView(crowd, carriedBy(definition, content.weapons).weapon.shot),
      }));

      return {
        foes: [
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
        ],
        bolts: bolts.map(({ type, view }) =>
          named('shots', {
            sync: ({ state: now, owed }) => view.sync(now.bolts[type], owed),
            dispose: () => view.dispose(),
          }),
        ),
        pieces: [
          named('pieces', {
            sync: ({ state: now, alpha, elapsed }) => {
              // The cuts cool on the game's time: slowed with it, still while it is paused.
              fragments.advance(elapsed);
              fragments.sync(now.before.fragments, now.fragments, alpha);
            },
            dispose: () => fragments.dispose(),
          }),
        ],
      };
    },
  });
  const [her] = match.seats;
  if (!her) {
    throw new Error('A single-player game has its player from the start.');
  }
  const { player, beam } = her;

  return {
    player,
    enemies,
    fragments,
    beam,
    rockets: match.rockets,
    sync: match.sync,
    dispose: match.dispose,
  };
}
