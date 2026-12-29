import { describe, expect, it } from 'vitest';
import { type Budgets, MB } from '@/modules/game/lib/budgets';
import { TEST_CONTENT, TEST_LEVEL_DEFINITION, TEST_PROP } from '@/modules/game/lib/fixtures';
import {
  characterFile,
  gameCosts,
  gameModels,
  gameOverBudget,
  type ModelUsers,
  propFile,
  surfaceFile,
  type VideoCost,
  weaponFile,
} from '@/modules/game/lib/gameModels';
import { block } from '@/modules/game/lib/level';

/** A block a metre each way at `x`, drawn as `prop` where one is named. */
function blockAt(x: number, prop?: string) {
  const plain = block({ x, z: 0, width: 1, depth: 1, height: 1, color: '#808080' });

  return prop === undefined ? plain : { ...plain, prop };
}

/**
 * Two characters, three types of enemy (two drawn with one model), six weapons (one with no
 * model, one nobody carries), three props and two levels: the yard names its enemies, a prop on
 * a block and one as decor, and wears a surface; the pit spawns every type and is bare.
 */
const USERS: ModelUsers = {
  characters: [
    { id: 'her', model: 'player', arsenal: ['gun', 'launcher', 'laser'] },
    { id: 'him', model: 'moltar', arsenal: ['gun'] },
  ],
  enemies: [
    { id: 'soldier', model: 'exosuit', weapon: 'rifle' },
    { id: 'runner', model: 'exosuit', weapon: 'rifle' },
    { id: 'brute', model: 'brute', weapon: 'cannon' },
  ],
  weapons: [
    { id: 'cannon', model: 'iron-reaper' },
    { id: 'gun', model: 'gun' },
    // Drawn as its stand-in: no file.
    { id: 'laser' },
    { id: 'launcher', model: 'launcher' },
    { id: 'rifle', model: 'rifle' },
    { id: 'spare', model: 'spare' },
  ],
  props: [
    { id: 'barrel', model: 'barrel' },
    { id: 'crate', model: 'crate' },
    { id: 'wall', model: 'stone-wall' },
  ],
  levels: [
    {
      id: 'yard',
      enemyTypes: ['soldier', 'runner'],
      blocks: [blockAt(0, 'wall'), blockAt(2, 'wall'), blockAt(4)],
      decor: [{ min: { x: 6, y: 0, z: 0 }, max: { x: 7, y: 0.5, z: 1 }, prop: 'crate' }],
    },
    { id: 'pit', enemyTypes: 'all', blocks: [blockAt(0)], decor: [] },
  ],
  worn: { yard: ['worn-concrete', 'brick'] },
};

describe('gameModels', () => {
  it('lists her model, the level’s enemies’, the weapons carried, its props’ and its surfaces’, each once, in order', () => {
    expect(gameModels(USERS, { level: 'yard', character: 'her' })).toEqual([
      // The soldier and the runner are drawn with one file.
      'characters/exosuit/model.glb',
      'characters/player/model.glb',
      // The wall, named by two blocks, and the crate, by a piece of decor; no barrel.
      'props/crate.glb',
      'props/stone-wall.glb',
      'surfaces/brick.glb',
      'surfaces/worn-concrete.glb',
      // Her whole arsenal (the laser has no model) and the enemies' rifle.
      'weapons/gun.glb',
      'weapons/launcher.glb',
      'weapons/rifle.glb',
    ]);
  });

  it('holds the model of every type where the level spawns them all, and their weapons’', () => {
    expect(gameModels(USERS, { level: 'pit', character: 'him' })).toEqual([
      'characters/brute/model.glb',
      'characters/exosuit/model.glb',
      'characters/moltar/model.glb',
      'weapons/gun.glb',
      'weapons/iron-reaper.glb',
      'weapons/rifle.glb',
    ]);
  });

  it('holds every type’s model where the level names none that exist, as the game spawns them', () => {
    const strangers: ModelUsers = {
      ...USERS,
      levels: [{ id: 'pit', enemyTypes: ['ghost'], blocks: [], decor: [] }],
    };

    expect(gameModels(strangers, { level: 'pit', character: 'him' })).toEqual(
      gameModels(USERS, { level: 'pit', character: 'him' }),
    );
  });

  it('holds only the types a level names: no brute, and no cannon, in the yard', () => {
    const files = gameModels(USERS, { level: 'yard', character: 'him' });

    expect(files).not.toContain(characterFile('brute'));
    expect(files).not.toContain(weaponFile('iron-reaper'));
    expect(files).toContain(characterFile('moltar'));
    // His arsenal is his gun alone.
    expect(files).not.toContain(weaponFile('launcher'));
  });

  it('holds no surface for a level that wears none, or where none is said to be worn', () => {
    const { worn: _, ...bare } = USERS;

    expect(gameModels(USERS, { level: 'pit', character: 'her' })).not.toContain(
      surfaceFile('brick'),
    );
    expect(
      gameModels(bare, { level: 'yard', character: 'her' }).filter((path) =>
        path.startsWith('surfaces/'),
      ),
    ).toEqual([]);
  });

  it('lists nothing for a level or a character there is not', () => {
    expect(gameModels(USERS, { level: 'moon', character: 'her' })).toEqual([]);
    expect(gameModels(USERS, { level: 'yard', character: 'nobody' })).toEqual([]);
  });

  it('reads a whole content: the test player, each type’s model, and a prop once a block names it', () => {
    const game = { level: TEST_LEVEL_DEFINITION.id, character: 'test-player' };
    const [first, ...rest] = TEST_LEVEL_DEFINITION.blocks;
    const propped = {
      ...TEST_CONTENT,
      levels: [{ ...TEST_LEVEL_DEFINITION, blocks: [{ ...first, prop: TEST_PROP.id }, ...rest] }],
    };

    // The fixtures' weapons are drawn as stand-ins, and its level names no prop.
    expect(gameModels(TEST_CONTENT, game)).toEqual([
      'characters/brute/model.glb',
      'characters/enemy-type-1/model.glb',
      'characters/enemy-type-2/model.glb',
      'characters/player/model.glb',
    ]);
    expect(gameModels(propped, game)).toContain(propFile(TEST_PROP.model));
  });
});

/** What each file there is costs the card: the launcher's and the brick's are not there. */
const COSTS: VideoCost[] = [
  { path: 'characters/player/model.glb', video: 60 * MB },
  { path: 'characters/moltar/model.glb', video: 65 * MB },
  { path: 'characters/exosuit/model.glb', video: 50 * MB },
  { path: 'characters/brute/model.glb', video: 70 * MB },
  { path: 'props/stone-wall.glb', video: 10 * MB },
  { path: 'props/crate.glb', video: 2 * MB },
  { path: 'props/barrel.glb', video: 40 * MB },
  { path: 'surfaces/worn-concrete.glb', video: 17 * MB },
  { path: 'weapons/gun.glb', video: 5 * MB },
  { path: 'weapons/rifle.glb', video: 4 * MB },
  { path: 'weapons/iron-reaper.glb', video: 16 * MB },
  { path: 'weapons/spare.glb', video: 90 * MB },
];

describe('gameCosts', () => {
  const costs = gameCosts(USERS, COSTS);
  const costOf = (level: string, character: string) =>
    costs.find((cost) => cost.level === level && cost.character === character);

  it('gives every level as every character, the heaviest first', () => {
    expect(costs.map(({ level, character }) => `${level} as ${character}`)).toEqual([
      'pit as him',
      'pit as her',
      'yard as him',
      'yard as her',
    ]);
    expect(costs.map(({ video }) => video)).toEqual([210 * MB, 205 * MB, 153 * MB, 148 * MB]);
  });

  it('counts a file once however many are drawn with it: two types’ one model, two blocks’ one wall', () => {
    // Her, the exosuit once, the wall once, the crate, the concrete, her gun and the rifle.
    expect(costOf('yard', 'her')?.video).toBe((60 + 50 + 10 + 2 + 17 + 5 + 4) * MB);
  });

  it('leaves out a file that is not there, and counts what nobody in the game holds for nothing', () => {
    const yard = costOf('yard', 'her');

    // Her launcher and the brick have no file yet.
    expect(yard?.files).toEqual([
      'characters/exosuit/model.glb',
      'characters/player/model.glb',
      'props/crate.glb',
      'props/stone-wall.glb',
      'surfaces/worn-concrete.glb',
      'weapons/gun.glb',
      'weapons/rifle.glb',
    ]);
    // The barrel and the spare weapon are there, and in no game.
    expect(costs.flatMap(({ files }) => files)).not.toContain('props/barrel.glb');
    expect(costs.flatMap(({ files }) => files)).not.toContain('weapons/spare.glb');
  });

  it('gives no game for a content with no level or no character', () => {
    expect(gameCosts({ ...USERS, levels: [] }, COSTS)).toEqual([]);
    expect(gameCosts({ ...USERS, characters: [] }, COSTS)).toEqual([]);
  });
});

describe('gameOverBudget', () => {
  /** Budgets of the test's own: only what a whole game may hold is read. */
  const limits = (game: number): Budgets => ({
    content: 12 * MB,
    bytes: { player: 3 * MB, enemy: 3 * MB, prop: 0.5 * MB, weapon: 0.5 * MB },
    triangles: { player: 20_000, enemy: 10_000, prop: 4000, weapon: 4000 },
    textureSide: { player: 2048, enemy: 2048, prop: 1024, weapon: 1024 },
    video: { player: 70 * MB, enemy: 70 * MB, prop: 18 * MB, weapon: 18 * MB },
    game,
    portrait: 30_000,
  });

  it('finds nothing wrong while every game is within the budget, the heaviest at it exactly', () => {
    expect(gameOverBudget(USERS, COSTS, limits(210 * MB))).toEqual([]);
    expect(gameOverBudget(USERS, COSTS, limits(384 * MB))).toEqual([]);
  });

  it('names each game over it in a sentence: its level, its character, its megabytes and the budget', () => {
    expect(gameOverBudget(USERS, COSTS, limits(209 * MB))).toEqual([
      'pit played as him: 210.0 MB of video memory in 6 models, over the 209 MB a game may hold',
    ]);
    // Heaviest first, each with the files it holds that are there.
    expect(gameOverBudget(USERS, COSTS, limits(150 * MB))).toEqual([
      'pit played as him: 210.0 MB of video memory in 6 models, over the 150 MB a game may hold',
      'pit played as her: 205.0 MB of video memory in 6 models, over the 150 MB a game may hold',
      'yard played as him: 153.0 MB of video memory in 7 models, over the 150 MB a game may hold',
    ]);
  });
});
