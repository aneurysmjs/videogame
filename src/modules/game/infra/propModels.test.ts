import { describe, expect, it } from 'vitest';
import { findPropModel, propModelPath } from '@/modules/game/infra/propModels';

const dir = '../assets/props';

describe('findPropModel', () => {
  it('finds a prop’s model by its name, and nothing for another', () => {
    const files = { [`${dir}/wall.glb`]: '/wall.glb', [`${dir}/wall-end.glb`]: '/wall-end.glb' };

    expect(findPropModel(files, 'wall')).toBe('/wall.glb');
    expect(findPropModel(files, 'wall-end')).toBe('/wall-end.glb');
    expect(findPropModel(files, 'crate')).toBeNull();
    expect(findPropModel({}, 'wall')).toBeNull();
  });

  it('says where a prop’s model goes', () => {
    expect(propModelPath('wall')).toBe('src/modules/game/assets/props/wall.glb');
  });
});
