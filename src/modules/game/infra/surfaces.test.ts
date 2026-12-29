import { describe, expect, it } from 'vitest';
import { CONTENT } from '@/modules/game/infra/content';
import {
  DRESSING,
  findSurfaceModel,
  surfaceModelPath,
  surfaceModelsOf,
  surfaceModelUrl,
} from '@/modules/game/infra/surfaces';
import { dressProblems, type SurfaceDefinition } from '@/modules/game/lib/surface';

describe('the dressing as shipped', () => {
  // These read the shipped files, as the tests of the shipped content do: they are about them.
  it('has nothing wrong with it: its surfaces, and a dress only for a level there is', () => {
    expect(
      dressProblems(
        DRESSING,
        CONTENT.levels.map(({ id }) => id),
      ),
    ).toEqual([]);
  });

  it('has the maps of every surface it has, in assets/surfaces/', () => {
    const models = surfaceModelsOf(DRESSING.surfaces);
    const missing = DRESSING.surfaces
      .filter(({ id }) => models[id] === null)
      .map(({ model }) => surfaceModelPath(model));

    expect(Object.keys(models).sort()).toEqual(DRESSING.surfaces.map(({ id }) => id).sort());
    // A file named here is a surface defined with no maps: bring them in (`pnpm asset:add
    // --kind surface`), or what wears it is drawn plain.
    expect(missing).toEqual([]);
  });
});

describe('findSurfaceModel', () => {
  const FILES = {
    '../assets/surfaces/worn-concrete.glb': '/assets/worn-concrete-abc.glb',
    '../assets/surfaces/concrete.glb': '/assets/concrete-def.glb',
  };

  it('finds a surface’s maps by their file’s whole name', () => {
    expect(findSurfaceModel(FILES, 'concrete')).toBe('/assets/concrete-def.glb');
    expect(findSurfaceModel(FILES, 'worn-concrete')).toBe('/assets/worn-concrete-abc.glb');
  });

  it('gives null where there is no such file', () => {
    expect(findSurfaceModel(FILES, 'brick')).toBeNull();
    expect(findSurfaceModel(FILES, 'worn')).toBeNull();
    expect(findSurfaceModel({}, 'concrete')).toBeNull();
  });
});

describe('surfaceModelsOf', () => {
  it('gives null for a surface whose maps are not shipped, by the surface’s id', () => {
    const unmade: SurfaceDefinition = {
      id: 'no-such-surface',
      label: 'No such surface',
      notes: '',
      model: 'no-such-maps',
      tile: 2,
      tinted: false,
    };

    expect(surfaceModelUrl('no-such-maps')).toBeNull();
    expect(surfaceModelsOf([unmade])).toEqual({ 'no-such-surface': null });
    expect(surfaceModelsOf([])).toEqual({});
  });
});

describe('surfaceModelPath', () => {
  it('says where a surface’s maps go in the project', () => {
    expect(surfaceModelPath('worn-concrete')).toBe(
      'src/modules/game/assets/surfaces/worn-concrete.glb',
    );
  });
});
