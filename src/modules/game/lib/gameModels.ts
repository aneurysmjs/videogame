/**
 * The models one game holds at once, and what they cost the graphics card together: what the
 * budget for a whole game is held over (`BUDGETS.game`). A file a game holds is on the card once
 * however many are drawn with it, so each is counted once.
 *
 * Imports only types, and `lib/budgets.ts` by its relative path: a Node script can import it as
 * it is (`pnpm assets`), reading the definitions from their files.
 */

import type {
  CharacterDefinition,
  EnemyDefinition,
  LevelDefinition,
  PropDefinition,
  WeaponDefinition,
} from '@/modules/game/lib/content';
import { type AssetFacts, BUDGETS, type Budgets, MB } from './budgets.ts';

/** What of the content says which models a game holds: `Content` has it all. */
export interface ModelUsers {
  characters: readonly Pick<CharacterDefinition, 'id' | 'model' | 'arsenal'>[];
  enemies: readonly Pick<EnemyDefinition, 'id' | 'model' | 'weapon'>[];
  weapons: readonly Pick<WeaponDefinition, 'id' | 'model'>[];
  props: readonly Pick<PropDefinition, 'id' | 'model'>[];
  levels: readonly Pick<LevelDefinition, 'id' | 'enemyTypes' | 'blocks' | 'decor'>[];
  /**
   * The surfaces' maps each level wears, by the level's id, each a file's name in
   * `assets/surfaces/` (`wornByLevel`, `lib/surface.ts`): they are named beside the level, not
   * in it. Left out: no level wears any.
   */
  worn?: Readonly<Record<string, readonly string[]>>;
}

/** One game: who plays it, and where. */
export interface GameOf {
  /** A level's id. */
  level: string;
  /** A character's id. */
  character: string;
}

/** A character's model, under `assets/`. */
export function characterFile(model: string): string {
  return `characters/${model}/model.glb`;
}

/** A prop's model, under `assets/`. */
export function propFile(model: string): string {
  return `props/${model}.glb`;
}

/** A weapon's model, under `assets/`. */
export function weaponFile(model: string): string {
  return `weapons/${model}.glb`;
}

/** A surface's maps, under `assets/`. */
export function surfaceFile(model: string): string {
  return `surfaces/${model}.glb`;
}

/**
 * The model files a game of `level` played as `character` may hold, by their paths under
 * `assets/`, each once, in order: her model; the model of every type of enemy the level spawns
 * (all of them when it names none that exist, as the game does); the model of every weapon she
 * may carry (her whole arsenal: any may be picked) and of those its enemies carry; its props',
 * its blocks' and its decor's; and its surfaces'. A file that is not there is listed all the
 * same: it costs nothing until it is.
 */
export function gameModels(content: ModelUsers, { level, character }: GameOf): string[] {
  const played = content.levels.find(({ id }) => id === level);
  const her = content.characters.find(({ id }) => id === character);
  if (!played || !her) {
    return [];
  }

  const named =
    played.enemyTypes === 'all'
      ? content.enemies
      : content.enemies.filter(({ id }) => played.enemyTypes.includes(id));
  const enemies = named.length > 0 ? named : content.enemies;
  const carried = new Set([...her.arsenal, ...enemies.map(({ weapon }) => weapon)]);
  const propsNamed = new Set([
    ...played.blocks.flatMap(({ prop }) => (prop === undefined ? [] : [prop])),
    ...played.decor.map(({ prop }) => prop),
  ]);

  return [
    ...new Set([
      characterFile(her.model),
      ...enemies.map(({ model }) => characterFile(model)),
      ...content.weapons.flatMap(({ id, model }) =>
        carried.has(id) && model !== undefined ? [weaponFile(model)] : [],
      ),
      ...content.props.flatMap(({ id, model }) => (propsNamed.has(id) ? [propFile(model)] : [])),
      ...(content.worn?.[level] ?? []).map(surfaceFile),
    ]),
  ].sort();
}

/** What a file costs the card: all a game's sum reads of it (`AssetFacts` has both). */
export type VideoCost = Pick<AssetFacts, 'path' | 'video'>;

/** What one game's models cost the card together. */
export interface GameCost extends GameOf {
  /** The files it holds that are there, by path. */
  files: string[];
  /** Their video memory, each counted once, in bytes. */
  video: number;
}

/** Every game there is (each level as each character), with what its models cost, heaviest first. */
export function gameCosts(content: ModelUsers, assets: readonly VideoCost[]): GameCost[] {
  const videoOf = new Map(assets.map(({ path, video }) => [path, video]));

  return content.levels
    .flatMap(({ id: level }) =>
      content.characters.map(({ id: character }): GameCost => {
        const files = gameModels(content, { level, character }).filter((path) => videoOf.has(path));

        return {
          level,
          character,
          files,
          video: files.reduce((sum, path) => sum + (videoOf.get(path) ?? 0), 0),
        };
      }),
    )
    .sort((a, b) => b.video - a.video);
}

/**
 * Every game whose models go over the budget for a whole game, one line each, heaviest first.
 * Empty when all is well.
 */
export function gameOverBudget(
  content: ModelUsers,
  assets: readonly VideoCost[],
  budgets: Budgets = BUDGETS,
): string[] {
  return gameCosts(content, assets)
    .filter(({ video }) => video > budgets.game)
    .map(
      ({ level, character, video, files }) =>
        `${level} played as ${character}: ${(video / MB).toFixed(1)} MB of video memory in ${files.length} models, over the ${(budgets.game / MB).toFixed(0)} MB a game may hold`,
    );
}
