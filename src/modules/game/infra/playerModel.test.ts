import { describe, expect, it } from 'vitest';
import { findPlayerModel } from '@/modules/game/infra/playerModel';

const dir = '../assets/characters';

describe('findPlayerModel', () => {
  it('finds nothing without a player.glb, whatever else is there', () => {
    expect(findPlayerModel({})).toBeNull();
    expect(findPlayerModel({ [`${dir}/player.idle.glb`]: '/idle.glb' })).toBeNull();
  });

  it('finds the model, and the animations in files of their own, named by the file (dash or dot)', () => {
    expect(
      findPlayerModel({
        [`${dir}/player.glb`]: '/player.glb',
        [`${dir}/player.idle.glb`]: '/idle.glb',
        [`${dir}/player-jump.glb`]: '/jump.glb',
        [`${dir}/player.run-fast.glb`]: '/run.glb',
        [`${dir}/players.glb`]: '/players.glb',
      }),
    ).toEqual({
      url: '/player.glb',
      animations: [
        { name: 'idle', url: '/idle.glb' },
        { name: 'jump', url: '/jump.glb' },
        { name: 'run-fast', url: '/run.glb' },
      ],
    });
  });
});
