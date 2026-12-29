import { describe, expect, it } from 'vitest';
import { BLOCK_KINDS } from '@/modules/game/lib/level';
import {
  type Dressing,
  type LevelDress,
  NO_DRESSING,
  plainDress,
  type SurfaceDefinition,
} from '@/modules/game/lib/surface';
import { dressedIn, wear, WEARERS, wornBy } from '@/modules/studio/lib/dressEditor';

const BRICK: SurfaceDefinition = {
  id: 'brick',
  label: 'Brick',
  notes: '',
  model: 'brick',
  tile: 2,
  tinted: true,
};

/** The yard: its floor in concrete, its walls in brick, the rest plain. */
const YARD: LevelDress = {
  level: 'yard',
  notes: 'Concrete underfoot.',
  floor: 'concrete',
  blocks: { wall: 'brick', pillar: null, barricade: null, block: null },
};

const DRESSING: Dressing = { surfaces: [BRICK], dress: [YARD] };

describe('WEARERS', () => {
  it('lists the floor, then each kind of block', () => {
    expect(WEARERS).toEqual(['floor', ...BLOCK_KINDS]);
  });
});

describe('wornBy', () => {
  it('says what the floor and each kind of block wear, or nothing', () => {
    expect(wornBy(YARD, 'floor')).toBe('concrete');
    expect(wornBy(YARD, 'wall')).toBe('brick');
    expect(wornBy(YARD, 'pillar')).toBeNull();
    for (const wearer of WEARERS) {
      expect(wornBy(plainDress('pit'), wearer), wearer).toBeNull();
    }
  });
});

describe('dressedIn', () => {
  it('puts the floor in a surface, changing nothing else', () => {
    expect(dressedIn(YARD, 'floor', 'tiles')).toEqual({ ...YARD, floor: 'tiles' });
  });

  it('puts one kind of block in a surface, the other kinds and the floor as they were', () => {
    for (const kind of BLOCK_KINDS) {
      expect(dressedIn(YARD, kind, 'tiles'), kind).toEqual({
        ...YARD,
        blocks: { ...YARD.blocks, [kind]: 'tiles' },
      });
    }
  });

  it('makes a wearer plain again, and changes nothing of the dress it was given', () => {
    const before = structuredClone(YARD);

    expect(dressedIn(YARD, 'floor', null).floor).toBeNull();
    expect(dressedIn(YARD, 'wall', null).blocks.wall).toBeNull();
    expect(YARD).toEqual(before);
  });

  it('is read back by wornBy, whoever wears it', () => {
    for (const wearer of WEARERS) {
      expect(wornBy(dressedIn(plainDress('pit'), wearer, 'brick'), wearer), wearer).toBe('brick');
    }
  });
});

describe('wear', () => {
  it('changes the dress of a level that has one, its notes kept', () => {
    const next = wear(DRESSING, { level: 'yard', wearer: 'pillar', surface: 'brick' });

    expect(next).toEqual({
      surfaces: [BRICK],
      dress: [{ ...YARD, blocks: { ...YARD.blocks, pillar: 'brick' } }],
    });
    // The dressing it was given is as it was.
    expect(DRESSING.dress).toEqual([YARD]);
  });

  it('makes a dress for a level that had none, and keeps the others, in order of level', () => {
    const next = wear(DRESSING, { level: 'pit', wearer: 'floor', surface: 'brick' });
    const more = wear(next, { level: 'zoo', wearer: 'block', surface: 'brick' });
    const pit = { ...plainDress('pit'), floor: 'brick' };
    const zoo = { ...plainDress('zoo'), blocks: { ...plainDress('zoo').blocks, block: 'brick' } };

    expect(next.dress).toEqual([pit, YARD]);
    expect(more.dress).toEqual([pit, YARD, zoo]);
    expect(more.surfaces).toBe(DRESSING.surfaces);
  });

  it('makes the first dress there is', () => {
    expect(wear(NO_DRESSING, { level: 'yard', wearer: 'wall', surface: 'brick' })).toEqual({
      surfaces: [],
      dress: [{ ...plainDress('yard'), blocks: { ...plainDress('yard').blocks, wall: 'brick' } }],
    });
  });

  it('keeps a dress emptied of its last surface, plain: there is a file to write so', () => {
    const emptied = wear(wear(DRESSING, { level: 'yard', wearer: 'floor', surface: null }), {
      level: 'yard',
      wearer: 'wall',
      surface: null,
    });

    expect(emptied.dress).toEqual([{ ...plainDress('yard'), notes: YARD.notes }]);
  });
});
