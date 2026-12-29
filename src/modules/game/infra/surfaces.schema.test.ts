import { describe, expect, it } from 'vitest';
import {
  levelDressSchema,
  readDressing,
  SURFACE_TILE,
  surfaceDefinitionSchema,
} from '@/modules/game/infra/surfaces.schema';
import { type LevelDress, plainDress, type SurfaceDefinition } from '@/modules/game/lib/surface';

const CONCRETE: SurfaceDefinition = {
  id: 'worn-concrete',
  label: 'Worn concrete',
  notes: 'Two metres of a yard’s floor.',
  model: 'worn-concrete',
  tile: 2,
  tinted: false,
};

const BRICK: SurfaceDefinition = { ...CONCRETE, id: 'brick', label: 'Brick', model: 'brick' };

const YARD: LevelDress = {
  level: 'yard',
  notes: '',
  floor: 'worn-concrete',
  blocks: { wall: 'brick', pillar: null, barricade: null, block: null },
};

describe('surfaceDefinitionSchema', () => {
  it('takes a sound surface as it is, at either end of how far its maps may reach', () => {
    expect(surfaceDefinitionSchema.parse(CONCRETE)).toEqual(CONCRETE);
    for (const tile of [SURFACE_TILE.min, SURFACE_TILE.max]) {
      expect(surfaceDefinitionSchema.safeParse({ ...CONCRETE, tile, tinted: true }).success).toBe(
        true,
      );
    }
  });

  it('refuses a repeat shorter or longer than a surface may have', () => {
    for (const tile of [0, -2, SURFACE_TILE.min / 2, SURFACE_TILE.max + 1]) {
      expect(surfaceDefinitionSchema.safeParse({ ...CONCRETE, tile }).success, `${tile}`).toBe(
        false,
      );
    }
  });

  it('refuses a key no surface has, and a surface with one missing', () => {
    const { tinted: _, ...untold } = CONCRETE;

    expect(surfaceDefinitionSchema.safeParse({ ...CONCRETE, colour: '#808080' }).success).toBe(
      false,
    );
    expect(surfaceDefinitionSchema.safeParse(untold).success).toBe(false);
  });

  it('refuses an id or a model that is no file name: a slash, a capital, a space', () => {
    for (const name of ['walls/brick', '../brick', 'Brick', 'red brick', '']) {
      expect(surfaceDefinitionSchema.safeParse({ ...CONCRETE, id: name }).success, name).toBe(
        false,
      );
      expect(surfaceDefinitionSchema.safeParse({ ...CONCRETE, model: name }).success, name).toBe(
        false,
      );
    }
  });

  it('refuses a surface with no name to show, or one too long for the list', () => {
    expect(surfaceDefinitionSchema.safeParse({ ...CONCRETE, label: '' }).success).toBe(false);
    expect(surfaceDefinitionSchema.safeParse({ ...CONCRETE, label: 'x'.repeat(41) }).success).toBe(
      false,
    );
  });
});

describe('levelDressSchema', () => {
  it('takes a sound dress as it is, and a plain one', () => {
    expect(levelDressSchema.parse(YARD)).toEqual(YARD);
    expect(levelDressSchema.parse(plainDress('yard'))).toEqual(plainDress('yard'));
  });

  it('refuses a key no dress has, among its own or among its blocks’', () => {
    expect(levelDressSchema.safeParse({ ...YARD, ceiling: 'brick' }).success).toBe(false);
    expect(
      levelDressSchema.safeParse({ ...YARD, blocks: { ...YARD.blocks, crate: 'brick' } }).success,
    ).toBe(false);
  });

  it('refuses a dress that leaves a kind of block unsaid', () => {
    const { pillar: _, ...some } = YARD.blocks;

    expect(levelDressSchema.safeParse({ ...YARD, blocks: some }).success).toBe(false);
  });

  it('refuses a level or a surface whose name could leave its folder', () => {
    expect(levelDressSchema.safeParse({ ...YARD, level: '../levels/yard' }).success).toBe(false);
    expect(levelDressSchema.safeParse({ ...YARD, floor: 'walls/brick' }).success).toBe(false);
    expect(
      levelDressSchema.safeParse({ ...YARD, blocks: { ...YARD.blocks, wall: 'a/b' } }).success,
    ).toBe(false);
  });
});

describe('readDressing', () => {
  it('reads every file, the surfaces in order of id and the dresses in order of level', () => {
    const pit = { ...plainDress('pit'), floor: 'brick' };

    expect(
      readDressing({
        surfaces: { 'surfaces/worn-concrete.json': CONCRETE, 'surfaces/brick.json': BRICK },
        dress: { 'dress/yard.json': YARD, 'dress/pit.json': pit },
      }),
    ).toEqual({ surfaces: [BRICK, CONCRETE], dress: [pit, YARD] });
  });

  it('reads no file as no dressing', () => {
    expect(readDressing({ surfaces: {}, dress: {} })).toEqual({ surfaces: [], dress: [] });
  });

  it('stops on a surface that is not valid, naming its file and what is wrong', () => {
    const read = () =>
      readDressing({
        surfaces: { 'surfaces/worn-concrete.json': { ...CONCRETE, tile: 0 } },
        dress: {},
      });

    expect(read).toThrow('surfaces/worn-concrete.json is not valid');
    expect(read).toThrow(/tile/);
  });

  it('stops on a dress that is not valid, naming its file', () => {
    expect(() =>
      readDressing({ surfaces: {}, dress: { 'dress/yard.json': { ...YARD, floor: 7 } } }),
    ).toThrow('dress/yard.json is not valid');
  });

  it('stops on a surface in a file not named for its id', () => {
    expect(() =>
      readDressing({ surfaces: { 'surfaces/concrete.json': CONCRETE }, dress: {} }),
    ).toThrow(
      'surfaces/concrete.json says it is "worn-concrete": a file is named for what it holds.',
    );
  });

  it('stops on a dress in a file not named for its level', () => {
    expect(() => readDressing({ surfaces: {}, dress: { 'dress/pit.json': YARD } })).toThrow(
      'dress/pit.json says it is "yard": a file is named for what it holds.',
    );
  });
});
