import { describe, expect, it } from 'vitest';
import {
  characterModelPath,
  ENEMY_MODEL_NAMES,
  findCharacterModel,
} from '@/modules/game/infra/characterModels';

const dir = '../assets/characters';

describe('findCharacterModel', () => {
  it('finds nothing without its .glb, whatever else is there', () => {
    expect(findCharacterModel({}, 'player')).toBeNull();
    expect(findCharacterModel({ [`${dir}/players.glb`]: '/players.glb' }, 'player')).toBeNull();
  });

  it('tells one character from another beside it', () => {
    const files = {
      [`${dir}/player.glb`]: '/player.glb',
      [`${dir}/enemy-type-1.glb`]: '/enemy-1.glb',
      [`${dir}/enemy-type-10.glb`]: '/enemy-10.glb',
    };

    expect(findCharacterModel(files, 'player')).toEqual({ url: '/player.glb' });
    expect(findCharacterModel(files, 'enemy-type-1')).toEqual({ url: '/enemy-1.glb' });
  });
});

describe('characterModelPath', () => {
  it('is where the file goes in the repo', () => {
    expect(characterModelPath('enemy-type-1')).toBe(
      'src/modules/game/assets/characters/enemy-type-1.glb',
    );
  });
});

describe('ENEMY_MODEL_NAMES', () => {
  it('names each type of enemy by its number', () => {
    expect(ENEMY_MODEL_NAMES).toEqual({ enemyType1: 'enemy-type-1', enemyType2: 'enemy-type-2' });
  });
});
