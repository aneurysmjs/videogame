import { describe, expect, it } from 'vitest';
import {
  type AssetProblem,
  checkModel,
  type CheckModelParams,
  checkSurface,
  CUTTING,
  type Cutting,
  hasErrors,
  type ModelInspection,
} from '@/modules/game/lib/assetChecks';
import { type Budgets, MB, type ModelKind } from '@/modules/game/lib/budgets';
import { modelVideoBytes } from '@/modules/game/lib/videoMemory';

const BUDGETS: Budgets = {
  content: 12 * MB,
  bytes: { player: 3 * MB, enemy: 3 * MB, prop: 0.4 * MB, weapon: 0.3 * MB },
  triangles: { player: 20_000, enemy: 10_000, prop: 2000, weapon: 1500 },
  textureSide: { player: 2048, enemy: 1024, prop: 512, weapon: 256 },
  portrait: 30_000,
  video: { player: 70 * MB, enemy: 70 * MB, prop: 18 * MB, weapon: 18 * MB },
  game: 384 * MB,
};

/** A prop with nothing wrong with it: no skin, no clips, open at the bottom. */
const CRATE: ModelInspection = {
  bytes: 0.3 * MB,
  triangles: 1200,
  vertices: 700,
  openEdges: 4,
  quantized: false,
  textureSides: [512],
  extensions: ['EXT_texture_webp', 'KHR_mesh_quantization'],
  skinRoots: [],
  bones: [],
  clips: [],
  unusedBytes: 0,
};

const AS_PROP: CheckModelParams = { kind: 'prop', clips: {}, budgets: BUDGETS };

const AS_WEAPON: CheckModelParams = { ...AS_PROP, kind: 'weapon' };

const ARMS = ['Arm', 'ForeArm', 'Hand'].flatMap((bone) => [
  `mixamorig:Right${bone}`,
  `mixamorig:Left${bone}`,
]);

/** A model with nothing wrong with it: each test spoils one thing. */
const SOUND: ModelInspection = {
  bytes: 2 * MB,
  triangles: 8000,
  vertices: 4100,
  openEdges: 0,
  quantized: false,
  textureSides: [1024],
  extensions: ['EXT_texture_webp'],
  skinRoots: [['mixamorig:Hips']],
  bones: ['mixamorig:Hips', 'mixamorig:Spine', ...ARMS],
  clips: [
    { name: 'Idle', duration: 4, travel: 0 },
    { name: 'Walking', duration: 1.1, travel: 0.02 },
  ],
  unusedBytes: 0,
};

const AS_ENEMY: CheckModelParams = {
  kind: 'enemy',
  clips: { idle: 'Idle', walk: 'Walking' },
  budgets: BUDGETS,
};

/**
 * The budgets a download is checked with: no video memory budget at all. The intake checks what
 * came as it came, its maps not yet shrunk, with these (`scripts/add-asset.mts` does exactly
 * that), and the file it would write with the budgets whole.
 */
const DOWNLOAD_BUDGETS: Budgets = {
  ...BUDGETS,
  video: { player: Infinity, enemy: Infinity, prop: Infinity, weapon: Infinity },
};

function check(changes: Partial<ModelInspection>, params = AS_ENEMY): AssetProblem[] {
  return checkModel({ ...SOUND, ...changes }, params);
}

function messages(problems: readonly AssetProblem[], level: AssetProblem['level']): string[] {
  return problems.filter((problem) => problem.level === level).map(({ message }) => message);
}

describe('checkModel', () => {
  it('finds nothing wrong with a model that has nothing wrong with it', () => {
    expect(check({})).toEqual([]);
    expect(check({}, { ...AS_ENEMY, kind: 'player' })).toEqual([]);
  });

  it('stops a model compressed with something the game cannot decode', () => {
    for (const extension of [
      'KHR_draco_mesh_compression',
      'EXT_meshopt_compression',
      'KHR_texture_basisu',
    ]) {
      const problems = check({ extensions: [extension] });

      expect(hasErrors(problems)).toBe(true);
      expect(messages(problems, 'error')[0]).toContain(extension);
    }
  });

  it('stops a model with no skin, or a skeleton that is not one tree', () => {
    expect(messages(check({ skinRoots: [] }), 'error')).toEqual([
      expect.stringContaining('no skin'),
    ]);
    expect(messages(check({ skinRoots: [['Hips', 'Prop']] }), 'error')).toEqual([
      expect.stringContaining('2 roots (Hips, Prop)'),
    ]);
  });

  it("stops an enemy whose mesh is open (the laser cuts it), but not the player's", () => {
    expect(messages(check({ openEdges: 12 }), 'error')).toEqual([
      expect.stringContaining('12 edges'),
    ]);
    expect(check({ openEdges: 12 }, { ...AS_ENEMY, kind: 'player' })).toEqual([]);
  });

  it('takes an open mesh as the laser takes its kind (CUTTING): an error, a warning or nothing', () => {
    const asKind = (kind: ModelKind): CheckModelParams => ({ ...AS_ENEMY, kind });
    const sound: Record<ModelKind, ModelInspection> = {
      enemy: SOUND,
      player: SOUND,
      prop: CRATE,
      weapon: CRATE,
    };
    // What an open mesh adds to a kind's problems, by how the laser takes it.
    const added: Record<Cutting, AssetProblem['level'][]> = {
      closed: ['error'],
      open: ['warning'],
      never: [],
    };

    for (const kind of Object.keys(CUTTING) as ModelKind[]) {
      const closed = checkModel({ ...sound[kind], openEdges: 0 }, asKind(kind));
      const opened = checkModel({ ...sound[kind], openEdges: 12 }, asKind(kind));
      const more = opened.filter(
        (problem) => !closed.some((was) => was.message === problem.message),
      );

      expect(more.map(({ level }) => level)).toEqual(added[CUTTING[kind]]);
      expect(more.every(({ message }) => message.includes('12 edges'))).toBe(true);
    }
    expect(CUTTING).toEqual({ enemy: 'closed', weapon: 'open', player: 'never', prop: 'never' });
  });

  it('stops any model quantized with no way back: the game works on it in metres', () => {
    for (const kind of ['enemy', 'player'] as const) {
      expect(messages(check({ quantized: true }, { ...AS_ENEMY, kind }), 'error')).toEqual([
        expect.stringContaining('no record of how to put them back'),
      ]);
    }
  });

  it("stops a model over its kind's budgets", () => {
    const problems = check({ bytes: 3.2 * MB, triangles: 12_000 });

    expect(messages(problems, 'error')).toEqual([
      'It is 3.20 MB, over the 3.00 MB budget.',
      'It has 12000 triangles, over the 10000 budget.',
    ]);
    expect(check({ triangles: 12_000 }, { ...AS_ENEMY, kind: 'player' })).toEqual([]);
  });

  it('stops a model whose maps and mesh take more video memory than its kind may, naming the megabytes', () => {
    const four = { textureSides: [2048, 2048, 2048, 2048] };
    const problems = check(four, { ...AS_ENEMY, kind: 'player' });

    // Four maps of 22.37 MB each, and its mesh.
    expect(modelVideoBytes({ ...SOUND, ...four })).toBe(89_723_280);
    expect(problems).toEqual([
      {
        level: 'error',
        message:
          'It takes 89.72 MB of video memory (its 4 maps uncompressed, with their mipmaps, and its mesh), over the 70.00 MB budget: fewer or smaller maps.',
      },
    ]);
    expect(hasErrors(check(four))).toBe(true);
  });

  it('finds nothing wrong with the video memory of a model within its budget, three maps of 2,048 px', () => {
    const three = { textureSides: [2048, 2048, 2048] };

    expect(modelVideoBytes({ ...SOUND, ...three })).toBeLessThan(BUDGETS.video.player);
    expect(check(three, { ...AS_ENEMY, kind: 'player' })).toEqual([]);
  });

  it('says nothing of video memory with no budget for it, as the intake checks a download', () => {
    const maps = { textureSides: [4096, 4096, 4096, 4096] };
    const problems = check(maps, { ...AS_ENEMY, budgets: DOWNLOAD_BUDGETS });

    expect(hasErrors(problems)).toBe(false);
    expect(problems.some(({ message }) => message.includes('video memory'))).toBe(false);
    // The same file, checked as it would be written: stopped.
    expect(messages(check(maps), 'error')).toEqual([expect.stringContaining('video memory')]);
  });

  it('warns of a model with no arm bones: its weapon is drawn with no hands on it', () => {
    const problems = check({ bones: ['mixamorig:Hips', 'mixamorig:Spine'] });

    expect(hasErrors(problems)).toBe(false);
    expect(messages(problems, 'warning')).toEqual([
      expect.stringContaining('RightArm, RightForeArm, RightHand, LeftArm, LeftForeArm, LeftHand'),
    ]);
  });

  it('warns of a model with no walk or run, and of one with no idle', () => {
    expect(messages(check({}, { ...AS_ENEMY, clips: { idle: 'Idle' } }), 'warning')).toEqual([
      expect.stringContaining('no walk and no run'),
    ]);
    expect(messages(check({}, { ...AS_ENEMY, clips: { walk: 'Walking' } }), 'warning')).toEqual([
      expect.stringContaining('no idle'),
    ]);
    expect(check({}, { ...AS_ENEMY, clips: { 'aim-idle': 'Aim', 'aim-run': 'Run' } })).toEqual([]);
  });

  it('warns of what shrinking fixes: never welded, a texture too large, data nothing uses', () => {
    // Checked as a download is, with no video memory budget: a 4,096 px map is over an enemy's
    // on the card (an error of its own, below), and shrinking is what makes it smaller.
    const problems = check(
      { vertices: 24_000, textureSides: [1024, 4096], unusedBytes: MB / 2 },
      { ...AS_ENEMY, budgets: DOWNLOAD_BUDGETS },
    );

    expect(hasErrors(problems)).toBe(false);
    expect(messages(problems, 'warning')).toEqual([
      expect.stringContaining('3.00 vertices a triangle'),
      expect.stringContaining('4096 px: over 1024 px'),
      expect.stringContaining('0.50 MB of data'),
    ]);
  });

  it('notes a looping clip that travels, and not one that plays once', () => {
    const clips = [
      { name: 'Walk_Backward', duration: 1, travel: 0.9 },
      { name: 'Dead', duration: 3, travel: 1.2 },
    ];
    const problems = check(
      { clips },
      {
        ...AS_ENEMY,
        clips: { idle: 'Idle', walk: 'Walking', back: 'Walk_Backward', death: 'Dead' },
      },
    );

    expect(problems).toEqual([
      { level: 'note', message: expect.stringContaining('Walk_Backward travels') },
    ]);
  });

  it('puts the errors first, then the warnings, then the notes', () => {
    const problems = check({
      clips: [{ name: 'Walking', duration: 1, travel: 1 }],
      unusedBytes: MB,
      quantized: true,
    });

    expect(problems.map(({ level }) => level)).toEqual(['error', 'warning', 'note']);
  });

  it('asks a prop for no skin, arms or clips, and lets its mesh be open', () => {
    expect(checkModel(CRATE, AS_PROP)).toEqual([]);
  });

  it('holds a prop to its own budgets, smaller than a character’s', () => {
    const problems = checkModel(
      { ...CRATE, bytes: 0.5 * MB, triangles: 2500, textureSides: [1024] },
      AS_PROP,
    );

    expect(messages(problems, 'error')).toEqual([
      'It is 0.50 MB, over the 0.40 MB budget.',
      'It has 2500 triangles, over the 2000 budget: every copy is drawn, so remesh it lower in Meshy.',
    ]);
    expect(messages(problems, 'warning')).toEqual([
      'A texture is 1024 px: over 512 px (shrinking resizes it).',
    ]);
  });

  it('stops a prop or a weapon whose maps take more video memory than it may, and not a download', () => {
    // Four maps of 5.59 MB each, and its mesh.
    const four = { ...CRATE, openEdges: 0, textureSides: [1024, 1024, 1024, 1024] };

    for (const params of [AS_PROP, AS_WEAPON]) {
      expect(messages(checkModel(four, params), 'error')).toEqual([
        'It takes 22.41 MB of video memory (its 4 maps uncompressed, with their mipmaps, and its mesh), over the 18.00 MB budget: fewer or smaller maps.',
      ]);
      expect(hasErrors(checkModel(four, { ...params, budgets: DOWNLOAD_BUDGETS }))).toBe(false);
    }
    expect(checkModel({ ...CRATE, textureSides: [512, 512, 512] }, AS_PROP)).toEqual([]);
  });

  it('takes a hard-edged prop as welded, and one that shares no corner as not', () => {
    // A box: each face keeps its own four corners, 24 for 12 triangles.
    expect(checkModel({ ...CRATE, triangles: 12, vertices: 24 }, AS_PROP)).toEqual([]);
    expect(
      messages(checkModel({ ...CRATE, triangles: 12, vertices: 36 }, AS_PROP), 'warning'),
    ).toEqual(['3.00 vertices a triangle: it was never welded (shrinking welds it).']);
  });

  it('stops a prop the game cannot decode, and notes one that is rigged', () => {
    const problems = checkModel(
      { ...CRATE, extensions: ['KHR_draco_mesh_compression'], skinRoots: [['Hips']] },
      AS_PROP,
    );

    expect(problems.map(({ level }) => level)).toEqual(['error', 'note']);
    expect(messages(problems, 'note')).toEqual([
      'It is rigged or has clips: a prop is drawn still, as it stands at rest.',
    ]);
  });

  it('checks a weapon as a prop, to its own budgets, and warns that an open one is cut open', () => {
    const closed = {
      ...CRATE,
      openEdges: 0,
      bytes: 0.2 * MB,
      triangles: 1000,
      textureSides: [256],
    };

    expect(checkModel(closed, AS_WEAPON)).toEqual([]);
    const problems = checkModel(
      { ...CRATE, bytes: 0.35 * MB, triangles: 1600, textureSides: [512] },
      AS_WEAPON,
    );
    expect(messages(problems, 'error')).toEqual([
      'It is 0.35 MB, over the 0.30 MB budget.',
      'It has 1600 triangles, over the 1500 budget: every copy is drawn, so remesh it lower in Meshy.',
    ]);
    expect(messages(problems, 'warning')).toEqual([
      'A texture is 512 px: over 256 px (shrinking resizes it).',
      'Its mesh is open (4 edges with no triangle on one side): the laser cuts it, and leaves a cut through there open.',
    ]);
  });
});

describe('checkSurface', () => {
  it('stops a file with no texture: a surface is its maps', () => {
    const problems = checkSurface({ ...CRATE, textureSides: [] });

    expect(hasErrors(problems)).toBe(true);
    expect(problems).toEqual([
      {
        level: 'error',
        message:
          'It has no texture: a surface is its maps (a colour map at least), repeated over what wears it.',
      },
    ]);
  });

  it('finds nothing more to say of a file with a map, or with several', () => {
    expect(checkSurface(CRATE)).toEqual([]);
    expect(checkSurface({ ...CRATE, textureSides: [1024, 1024, 1024] })).toEqual([]);
  });
});
