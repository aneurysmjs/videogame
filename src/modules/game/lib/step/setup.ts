import {
  type Armoury,
  type CharacterDefinition,
  type Content,
  type LevelDefinition,
  levelEnemies,
  levelOf,
  type Loadout,
  rosterOf,
} from '@/modules/game/lib/content';
import { type DroneKindsParams, droneKindsOf } from '@/modules/game/lib/droneKinds';
import type { SquadPlan } from '@/modules/game/lib/drones';
import { createEnemyWorld, type EnemyMode, type EnemyWorld } from '@/modules/game/lib/enemies';
import type { Carried } from '@/modules/game/lib/inventory';
import { characterOf, defaultCharacter, defaultLoadout } from '@/modules/game/lib/loadout';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  type CarriedWeapon,
  carriedOf,
  firesShots,
  weaponCategory,
} from '@/modules/game/lib/weaponRegistry';

/**
 * What a game is played on, and with (`GameSetup`): the step reads it and never changes it. It is
 * replaced, never changed in place: new tuning makes a new one (`retuneSetup`), other drones too
 * (`resquadSetup`), so what is worked out from one (`lib/step/tables.ts`) is kept for as long as it
 * is the one played.
 */

/** What a game is played on, and with: the step reads it and never changes it. */
export interface GameSetup {
  level: LevelDefinition;
  content: Content;
  /**
   * Who plays: the character her loadout names (`characterOf`). Her numbers are her settings in
   * the tuning (`characterTuningOf`), never one group for everyone.
   */
  character: CharacterDefinition;
  /**
   * The weapons she carries, on her keys in order (`Carried`, `lib/inventory.ts`): her loadout,
   * each as she carries it.
   */
  carried: Carried<CarriedWeapon>;
  /**
   * The drones that fly with her, each by its type's id, in lane order (`squadOf`): her loadout's,
   * given lanes in their types' `order`. A respawn brings these back.
   */
  drones: readonly string[];
  /** The enemies' world: the level, its walkable grid, the roster the tuning makes, the seed. */
  world: EnemyWorld;
  tuning: Tuning;
  /** How much the enemies do (`EnemyMode`). */
  mode: EnemyMode;
  /** Enemies' bolts land on the player and take nothing off. */
  untouchable: boolean;
}

export interface GameSetupParams {
  content: Content;
  /** The level's id, one of `content.levels`. */
  level: string;
  tuning: Tuning;
  /** What the enemies' types and their sounds' timing are rolled from. */
  seed: number;
  mode?: EnemyMode;
  untouchable?: boolean;
  /**
   * Who plays, what she carries and what flies with her: the first character's own loadout
   * (`defaultCharacter`, `defaultLoadout`) unless another is given. Its character must be one of
   * the content's (`characterOf`), and its drones types of drone there are (`squadOf`). What a
   * pick may be is `loadoutProblems`', which the screen and the server check: the game plays any
   * loadout of her keys, and as many drones as it names.
   */
  loadout?: Loadout;
}

/** Each type of drone of `content` as a sentence says them: `there are "sentinel"`. */
function droneTypesThereAre({ drones }: Pick<Content, 'drones'>): string {
  return `there are ${drones.map(({ id }) => `"${id}"`).join(', ') || 'none'}`;
}

/**
 * The squad that `drones` (types of drone by id, in any order, as a loadout has them) makes: each
 * drone's type in lane order, by its type's `order`, drones of one type together in the order
 * given (a stable sort). A type `content` has none of is a mistake, and says so.
 */
export function squadOf(content: Pick<Content, 'drones'>, drones: readonly string[]): string[] {
  const placed = drones.map((id) => {
    const type = content.drones.find((each) => each.id === id);
    if (!type) {
      throw new Error(`No type of drone "${id}" (${droneTypesThereAre(content)}).`);
    }

    return { id, order: type.order };
  });

  return placed.sort((a, b) => a.order - b.order).map(({ id }) => id);
}

/** The types `level` spawns, and the weapons they carry: what its roster is built from. */
function armouryOf(content: Content, level: LevelDefinition): Armoury {
  return { enemies: levelEnemies(content.enemies, level), weapons: content.weapons };
}

/** Who `loadout` plays, the weapons she carries and the drones that fly with her, of `content`. */
export function loadedOf(
  content: Content,
  loadout: Loadout,
): Pick<GameSetup, 'character' | 'carried' | 'drones'> {
  const character = characterOf(content, loadout.character);

  return {
    character,
    carried: carriedOf(character, content.weapons, loadout),
    drones: squadOf(content, loadout.drones),
  };
}

/** The setup for a game of `content` on the level `level`, tuned as `tuning` says. */
export function gameSetup({
  content,
  level: id,
  tuning,
  seed,
  mode = 'fighting',
  untouchable = false,
  loadout = defaultLoadout(defaultCharacter(content)),
}: GameSetupParams): GameSetup {
  const level = levelOf(content, id);

  return {
    level,
    content,
    ...loadedOf(content, loadout),
    world: createEnemyWorld(level, rosterOf(armouryOf(content, level), tuning), seed),
    tuning,
    mode,
    untouchable,
  };
}

/** The setup with new tuning, and the roster it makes. */
export function retuneSetup(setup: GameSetup, tuning: Tuning): GameSetup {
  return {
    ...setup,
    tuning,
    world: { ...setup.world, roster: rosterOf(armouryOf(setup.content, setup.level), tuning) },
  };
}

/**
 * The setup with `drones` flying with her (types of drone by id, as `Loadout.drones`), in lane
 * order (`squadOf`): what a respawn brings back from now on. With `resquadGame`, what changes the
 * squad of a game going on (the workbench's arena); a player's changes with a new game.
 */
export function resquadSetup(setup: GameSetup, drones: readonly string[]): GameSetup {
  return { ...setup, drones: squadOf(setup.content, drones) };
}

/** The ids of the guns among the weapons she carries (`firesShots`), in the order of her keys. */
export function gunsOf({ carried }: Pick<GameSetup, 'carried'>): string[] {
  return carried.flatMap(({ weapon }) => (firesShots(weaponCategory(weapon)) ? [weapon.id] : []));
}

export interface SquadPlanParams extends DroneKindsParams {
  /** The drones that fly with her, by type, in lane order (`GameSetup.drones`). */
  drones: readonly string[];
}

/** Who flies with her: the setup's drones, in lane order, and every type as the rules take it, as tuned. */
export function squadPlanOf({ content, tuning, drones }: SquadPlanParams): SquadPlan {
  return { types: drones, kinds: droneKindsOf({ content, tuning }) };
}
