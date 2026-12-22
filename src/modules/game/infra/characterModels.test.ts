import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  characterAnimationsPath,
  characterModel,
  characterModelPath,
  findCharacterModel,
} from '@/modules/game/infra/characterModels';
import { CONTENT } from '@/modules/game/infra/content';

const dir = '../assets/characters';

describe('findCharacterModel', () => {
  it('finds nothing without its model, whatever else is there', () => {
    expect(findCharacterModel({}, 'player')).toBeNull();
    expect(
      findCharacterModel(
        {
          // Another character, a loose file, and animations with no model to play them.
          [`${dir}/players/model.glb`]: '/players.glb',
          [`${dir}/player.glb`]: '/loose.glb',
          [`${dir}/player/animations/run.glb`]: '/run.glb',
        },
        'player',
      ),
    ).toBeNull();
  });

  it('tells one character from another beside it', () => {
    const files = {
      [`${dir}/player/model.glb`]: '/player.glb',
      [`${dir}/enemy-type-1/model.glb`]: '/enemy-1.glb',
      [`${dir}/enemy-type-10/model.glb`]: '/enemy-10.glb',
    };

    expect(findCharacterModel(files, 'player')).toEqual({ url: '/player.glb', animations: {} });
    expect(findCharacterModel(files, 'enemy-type-1')).toEqual({
      url: '/enemy-1.glb',
      animations: {},
    });
  });

  it("finds its animations in files of their own, by name, and nobody else's", () => {
    const files = {
      [`${dir}/player/model.glb`]: '/player.glb',
      [`${dir}/player/animations/run.glb`]: '/run.glb',
      [`${dir}/player/animations/aim-run.glb`]: '/aim-run.glb',
      [`${dir}/player/animations/Hip_Hop_Dance.glb`]: '/dance.glb',
      [`${dir}/enemy-type-1/model.glb`]: '/enemy-1.glb',
      [`${dir}/enemy-type-1/animations/death.glb`]: '/enemy-death.glb',
    };

    expect(findCharacterModel(files, 'player')).toEqual({
      url: '/player.glb',
      animations: { run: '/run.glb', 'aim-run': '/aim-run.glb', Hip_Hop_Dance: '/dance.glb' },
    });
    expect(findCharacterModel(files, 'enemy-type-1')?.animations).toEqual({
      death: '/enemy-death.glb',
    });
  });
});

describe('characterModelPath', () => {
  it('is where the files go in the repo', () => {
    expect(characterModelPath('enemy-type-1')).toBe(
      'src/modules/game/assets/characters/enemy-type-1/model.glb',
    );
    expect(characterAnimationsPath('enemy-type-1')).toBe(
      'src/modules/game/assets/characters/enemy-type-1/animations/',
    );
  });
});

/** The JSON part of a .glb file: what is in it. */
function contentsOf(path: string): Record<string, unknown[] | undefined> {
  const file = readFileSync(path);

  return JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString('utf8'));
}

describe('the animation files in assets/characters', () => {
  const root = join(process.cwd(), 'src/modules/game/assets/characters');
  const files = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(root, entry.name, 'animations'))
    .filter((folder) => existsSync(folder))
    .flatMap((folder) =>
      readdirSync(folder)
        .filter((file) => file.endsWith('.glb'))
        .map((file) => join(folder, file)),
    );

  it('are a clip and nothing else: Meshy puts the whole mesh in every download', () => {
    // A file listed here was dropped in as it was downloaded. Run `pnpm characters`.
    const heavy = files.filter((path) => {
      const { meshes = [], images = [] } = contentsOf(path);

      return meshes.length > 0 || images.length > 0;
    });

    expect(heavy.map((path) => path.slice(root.length + 1))).toEqual([]);
  });

  it('each have an animation in them', () => {
    const empty = files.filter((path) => (contentsOf(path).animations ?? []).length === 0);

    expect(empty.map((path) => path.slice(root.length + 1))).toEqual([]);
  });
});

describe('the shipped definitions', () => {
  it('each name a folder with its model: one missing is drawn as a stand-in, and no check says so', () => {
    const named = [...CONTENT.characters, ...CONTENT.enemies].map(({ model }) => model);

    expect(named.filter((name) => characterModel(name) === null)).toEqual([]);
  });
});
