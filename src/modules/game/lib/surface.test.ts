import { describe, expect, it } from 'vitest';
import { block, type Block, BLOCK_KINDS, type Vec3 } from '@/modules/game/lib/level';
import {
  blocksWorn,
  dressOf,
  dressProblems,
  type Dressing,
  isPlain,
  type LevelDress,
  mapPlace,
  NO_DRESSING,
  plainDress,
  type SurfaceDefinition,
  surfacesWorn,
  wornByLevel,
} from '@/modules/game/lib/surface';

/** A surface called `id`, its maps in a file of the same name unless told. */
function surface(id: string, changes: Partial<SurfaceDefinition> = {}): SurfaceDefinition {
  return { id, label: id, notes: '', model: id, tile: 2, tinted: false, ...changes };
}

/** The yard: its floor in concrete, its walls and its pillars in brick, the rest plain. */
const YARD: LevelDress = {
  level: 'yard',
  notes: 'Concrete underfoot.',
  floor: 'concrete',
  blocks: { wall: 'brick', pillar: 'brick', barricade: null, block: null },
};

const DRESSING: Dressing = {
  surfaces: [surface('brick'), surface('concrete', { model: 'worn-concrete' })],
  dress: [YARD],
};

const LEVELS = ['pit', 'yard'];

describe('plainDress', () => {
  it('is a level wearing nothing: its floor and every kind of its blocks plain', () => {
    const dress = plainDress('pit');

    expect(dress).toEqual({
      level: 'pit',
      notes: '',
      floor: null,
      blocks: { wall: null, pillar: null, barricade: null, block: null },
    });
    expect(Object.keys(dress.blocks).sort()).toEqual([...BLOCK_KINDS].sort());
  });
});

describe('dressOf', () => {
  it('gives a level its dress, and a level with none a plain one', () => {
    expect(dressOf(DRESSING, 'yard')).toBe(YARD);
    expect(dressOf(DRESSING, 'pit')).toEqual(plainDress('pit'));
    expect(dressOf(NO_DRESSING, 'yard')).toEqual(plainDress('yard'));
  });
});

describe('isPlain', () => {
  it('says whether a dress names no surface at all', () => {
    expect(isPlain(plainDress('pit'))).toBe(true);
    expect(isPlain({ ...plainDress('pit'), notes: 'Nothing yet.' })).toBe(true);
    expect(isPlain(YARD)).toBe(false);
    expect(isPlain({ ...plainDress('pit'), floor: 'concrete' })).toBe(false);
    for (const kind of BLOCK_KINDS) {
      const dress = plainDress('pit');

      expect(isPlain({ ...dress, blocks: { ...dress.blocks, [kind]: 'brick' } }), kind).toBe(false);
    }
  });
});

describe('surfacesWorn', () => {
  it('lists the surfaces a dress names, each once, in order of id', () => {
    expect(surfacesWorn(YARD)).toEqual(['brick', 'concrete']);
    expect(surfacesWorn(plainDress('pit'))).toEqual([]);
    expect(
      surfacesWorn({
        ...YARD,
        floor: 'tiles',
        blocks: { wall: 'tiles', pillar: 'ash', barricade: 'tiles', block: 'brick' },
      }),
    ).toEqual(['ash', 'brick', 'tiles']);
  });
});

describe('wornByLevel', () => {
  it('gives each dressed level the maps of the surfaces it wears, each once, in order', () => {
    expect(wornByLevel(DRESSING)).toEqual({ yard: ['brick', 'worn-concrete'] });
  });

  it('counts the maps two surfaces share once, and gives a level in plain dress none', () => {
    const dressing: Dressing = {
      surfaces: [surface('brick'), surface('red-brick', { model: 'brick', tinted: true })],
      dress: [
        { ...YARD, floor: 'red-brick', blocks: { ...YARD.blocks, block: 'brick' } },
        plainDress('pit'),
      ],
    };

    expect(wornByLevel(dressing)).toEqual({ yard: ['brick'], pit: [] });
  });

  it('gives none for a surface that is not there, and nothing with no level dressed', () => {
    expect(wornByLevel({ surfaces: [surface('brick')], dress: [YARD] })).toEqual({
      yard: ['brick'],
    });
    expect(wornByLevel({ surfaces: [], dress: [YARD] })).toEqual({ yard: [] });
    expect(wornByLevel(NO_DRESSING)).toEqual({});
  });
});

describe('dressProblems', () => {
  it('finds nothing wrong with a sound dressing, or with none', () => {
    expect(dressProblems(DRESSING, LEVELS)).toEqual([]);
    expect(dressProblems(NO_DRESSING, LEVELS)).toEqual([]);
    // A surface nobody wears, and one whose maps may not be there yet, are no problem.
    expect(
      dressProblems({ ...DRESSING, surfaces: [...DRESSING.surfaces, surface('ash')] }, LEVELS),
    ).toEqual([]);
  });

  it('names two surfaces called the same', () => {
    const twice = { ...DRESSING, surfaces: [...DRESSING.surfaces, surface('brick')] };

    expect(dressProblems(twice, LEVELS)).toEqual([
      'Two surfaces are called "brick": content/surfaces/ needs one file each.',
    ]);
  });

  it('names a surface whose id is no file name', () => {
    for (const id of ['Brick', 'walls/brick', '-brick', 'red brick', '']) {
      expect(dressProblems({ surfaces: [surface(id)], dress: [] }, LEVELS), id).toEqual([
        `The surface "${id}" is no file name: lowercase letters, digits and dashes.`,
      ]);
    }
  });

  it('names a surface whose maps repeat over no ground', () => {
    expect(dressProblems({ surfaces: [surface('brick', { tile: 0 })], dress: [] }, LEVELS)).toEqual(
      ['The surface "brick" repeats every 0 m: it must cover some ground.'],
    );
    expect(
      dressProblems({ surfaces: [surface('brick', { tile: -2 })], dress: [] }, LEVELS),
    ).toHaveLength(1);
  });

  it('names a dress for a level there is not', () => {
    expect(dressProblems(DRESSING, ['pit'])).toEqual([
      'The dress "yard" is for no level in content/levels/.',
    ]);
  });

  it('names a level dressed twice', () => {
    const twice = { ...DRESSING, dress: [YARD, { ...YARD, floor: null }] };

    expect(dressProblems(twice, LEVELS)).toEqual([
      'Level yard has two dresses: content/dress/ needs one file a level.',
    ]);
  });

  it('names a floor that wears a surface there is not', () => {
    const dress = [{ ...YARD, floor: 'marble' }];

    expect(dressProblems({ ...DRESSING, dress }, LEVELS)).toEqual([
      'Level yard: its floor wears "marble", which is no surface in content/surfaces/.',
    ]);
  });

  it('names each kind of block that wears a surface there is not', () => {
    for (const kind of BLOCK_KINDS) {
      const dress = [{ ...YARD, blocks: { ...YARD.blocks, [kind]: 'marble' } }];

      expect(dressProblems({ ...DRESSING, dress }, LEVELS), kind).toEqual([
        `Level yard: a ${kind} wears "marble", which is no surface in content/surfaces/.`,
      ]);
    }
  });

  it('lists every problem there is, the surfaces’ before the dresses’', () => {
    const broken: Dressing = {
      surfaces: [surface('Brick', { tile: 0 })],
      dress: [{ ...plainDress('moon'), floor: 'brick' }],
    };

    expect(dressProblems(broken, LEVELS)).toEqual([
      'The surface "Brick" is no file name: lowercase letters, digits and dashes.',
      'The surface "Brick" repeats every 0 m: it must cover some ground.',
      'The dress "moon" is for no level in content/levels/.',
      'Level moon: its floor wears "brick", which is no surface in content/surfaces/.',
    ]);
  });
});

describe('blocksWorn', () => {
  /** One block of each kind, a wall with a prop, and a second pillar: in a level's order. */
  const at = (x: number, kind: Block['kind']): Block =>
    block({ x, z: 0, width: 1, depth: 1, height: 2, color: '#808080', kind });
  const BLOCKS: Block[] = [
    at(0, 'pillar'),
    at(2, 'wall'),
    { ...at(4, 'wall'), prop: 'stone-wall' },
    at(6, 'barricade'),
    at(8, 'block'),
    at(10, 'pillar'),
  ];
  const [pillar, wall, , barricade, crate, lastPillar] = BLOCKS;

  it('sorts the blocks by the surface their kind wears, each list in the level’s order', () => {
    expect(blocksWorn(BLOCKS, YARD, ['brick', 'concrete'])).toEqual({
      plain: [barricade, crate],
      dressed: { brick: [pillar, wall, lastPillar] },
    });
  });

  it('leaves a block that names a prop out of both: its model is its look', () => {
    const { plain, dressed } = blocksWorn(BLOCKS, YARD, ['brick']);

    expect([...plain, ...Object.values(dressed).flat()]).not.toContain(BLOCKS[2]);
    expect(plain.length + dressed.brick.length).toBe(BLOCKS.length - 1);
  });

  it('keeps plain the blocks whose surface cannot be drawn', () => {
    expect(blocksWorn(BLOCKS, YARD, [])).toEqual({
      plain: [pillar, wall, barricade, crate, lastPillar],
      dressed: {},
    });
    // Concrete can be drawn, and no block wears it: only the floor does.
    expect(blocksWorn(BLOCKS, YARD, ['concrete']).dressed).toEqual({});
  });

  it('gives each surface its own blocks, and all of them plain in a plain dress', () => {
    const dress = { ...YARD, blocks: { ...YARD.blocks, wall: 'concrete', block: 'concrete' } };

    expect(blocksWorn(BLOCKS, dress, ['brick', 'concrete'])).toEqual({
      plain: [barricade],
      dressed: { brick: [pillar, lastPillar], concrete: [wall, crate] },
    });
    expect(blocksWorn(BLOCKS, plainDress('yard'), ['brick', 'concrete'])).toEqual({
      plain: [pillar, wall, barricade, crate, lastPillar],
      dressed: {},
    });
  });
});

describe('mapPlace', () => {
  const UP: Vec3 = { x: 0, y: 1, z: 0 };
  const DOWN: Vec3 = { x: 0, y: -1, z: 0 };
  /** The four ways a wall may look. */
  const WALLS: Vec3[] = [
    { x: 0, y: 0, z: 1 },
    { x: 0, y: 0, z: -1 },
    { x: 1, y: 0, z: 0 },
    { x: -1, y: 0, z: 0 },
  ];
  /** Which way is to the right for someone who stands in front of a wall, looking at it. */
  const rightOf = (normal: Vec3): Vec3 => ({ x: normal.z, y: 0, z: -normal.x });
  const moved = (from: Vec3, along: Vec3, by: number): Vec3 => ({
    x: from.x + along.x * by,
    y: from.y + along.y * by,
    z: from.z + along.z * by,
  });
  const AT: Vec3 = { x: 3.25, y: 1.5, z: -7.5 };

  it('counts in metres of the world: a repeat further along a wall is exactly one more', () => {
    for (const tile of [0.5, 2, 3]) {
      for (const normal of WALLS) {
        const here = mapPlace(AT, normal, tile);
        const there = mapPlace(moved(AT, rightOf(normal), tile), normal, tile);

        expect(there.u - here.u, `u, tile ${tile}`).toBeCloseTo(1, 9);
        expect(there.v, `v, tile ${tile}`).toBeCloseTo(here.v, 9);
      }
    }
  });

  it('stands a wall’s maps upright: v is the height, a repeat a tile', () => {
    for (const normal of WALLS) {
      expect(mapPlace({ ...AT, y: 0 }, normal, 2).v).toBe(0);
      expect(mapPlace({ ...AT, y: 3 }, normal, 2).v).toBe(1.5);
      expect(mapPlace({ ...AT, y: 3 }, normal, 0.5).v).toBe(6);
    }
  });

  it('runs a wall’s maps to the right of whoever faces it, so what is written reads on every side', () => {
    for (const normal of WALLS) {
      const here = mapPlace(AT, normal, 2);
      const right = mapPlace(moved(AT, rightOf(normal), 1), normal, 2);

      expect(right.u, JSON.stringify(normal)).toBeGreaterThan(here.u);
    }
  });

  it('mirrors u between two faces that look opposite ways', () => {
    const [front, back, east, west] = WALLS;

    expect(mapPlace(AT, front, 2).u).toBe(AT.x / 2);
    expect(mapPlace(AT, back, 2).u).toBe(-AT.x / 2);
    expect(mapPlace(AT, east, 2).u).toBe(-AT.z / 2);
    expect(mapPlace(AT, west, 2).u).toBe(AT.z / 2);
    expect(mapPlace(AT, DOWN, 2).u).toBe(-mapPlace(AT, UP, 2).u);
  });

  it('lays the floor’s maps as a map of the level is read: u towards +x, v towards -z', () => {
    expect(mapPlace({ x: 4, y: 0, z: 6 }, UP, 2)).toEqual({ u: 2, v: -3 });
    expect(mapPlace({ x: 4, y: 0, z: -6 }, UP, 2)).toEqual({ u: 2, v: 3 });
    // A repeat towards -z is one more of v, whatever the height of the top it is on.
    expect(
      mapPlace({ x: 4, y: 2.5, z: -8 }, UP, 2).v - mapPlace({ x: 4, y: 2.5, z: -6 }, UP, 2).v,
    ).toBe(1);
  });

  it('places a point by where it is, not by the face it is on: two blocks in one plane run on', () => {
    // A wall of two blocks of different sizes, both faces looking towards +z at z = 1: where
    // the first ends is where the second begins.
    const short: Block = block({ x: 1, z: 0, width: 2, depth: 2, height: 1, color: '#808080' });
    const long: Block = block({ x: 5, z: 0, width: 6, depth: 2, height: 3, color: '#808080' });
    const front = WALLS[0];
    const seam = { x: short.max.x, y: 0.75, z: short.max.z };

    expect(long.min.x).toBe(short.max.x);
    expect(mapPlace(seam, front, 2)).toEqual({ u: 1, v: 0.375 });
    // Along the whole wall, the maps go on at the same size: 8 m of it are four repeats.
    expect(
      mapPlace({ ...seam, x: long.max.x }, front, 2).u -
        mapPlace({ ...seam, x: short.min.x }, front, 2).u,
    ).toBe(4);
  });
});
