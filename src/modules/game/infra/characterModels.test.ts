import { describe, expect, it } from 'vitest';
import { characterModelPath, findCharacterModel } from '@/modules/game/infra/characterModels';

const dir = '../assets/characters';

describe('findCharacterModel', () => {
  it('finds nothing without its .glb, whatever else is there', () => {
    expect(findCharacterModel({}, 'player')).toBeNull();
    expect(findCharacterModel({ [`${dir}/player.idle.glb`]: '/idle.glb' }, 'player')).toBeNull();
  });

  it('finds the model, and the animations in files of their own, named by the file (dash or dot)', () => {
    expect(
      findCharacterModel(
        {
          [`${dir}/player.glb`]: '/player.glb',
          [`${dir}/player.idle.glb`]: '/idle.glb',
          [`${dir}/player-jump.glb`]: '/jump.glb',
          [`${dir}/player.run-fast.glb`]: '/run.glb',
          [`${dir}/players.glb`]: '/players.glb',
        },
        'player',
      ),
    ).toEqual({
      url: '/player.glb',
      animations: [
        { name: 'idle', url: '/idle.glb' },
        { name: 'jump', url: '/jump.glb' },
        { name: 'run-fast', url: '/run.glb' },
      ],
    });
  });

  it('tells one character from another beside it', () => {
    const files = {
      [`${dir}/player.glb`]: '/player.glb',
      [`${dir}/enemy-type-1.glb`]: '/enemy-1.glb',
      [`${dir}/enemy-type-1-idle.glb`]: '/enemy-1-idle.glb',
      [`${dir}/enemy-type-10.glb`]: '/enemy-10.glb',
    };

    expect(findCharacterModel(files, 'enemy-type-1')).toEqual({
      url: '/enemy-1.glb',
      animations: [{ name: 'idle', url: '/enemy-1-idle.glb' }],
    });
    expect(findCharacterModel(files, 'player')?.animations).toEqual([]);
  });
});

describe('characterModelPath', () => {
  it('is where the file goes in the repo', () => {
    expect(characterModelPath('enemy-type-1')).toBe(
      'src/modules/game/assets/characters/enemy-type-1.glb',
    );
  });
});
