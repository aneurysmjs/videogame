import { describe, expect, it } from 'vitest';
import type { Manifest, ManifestEntry } from '@/modules/game/infra/assetManifest.schema';
import type { ModelInspection } from '@/modules/game/lib/assetChecks';
import { type Budgets, MB } from '@/modules/game/lib/budgets';
import type { Content } from '@/modules/game/lib/content';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
import { assetRows, countProblems, firstDownload, modelClips } from '@/modules/studio/lib/assets';

const BUDGETS: Budgets = {
  content: 12 * MB,
  bytes: { player: 3 * MB, enemy: 3 * MB, prop: 0.5 * MB, weapon: 0.5 * MB },
  triangles: { player: 20_000, enemy: 10_000, prop: 5000, weapon: 5000 },
  textureSide: { player: 2048, enemy: 2048, prop: 1024, weapon: 1024 },
  portrait: 30_000,
};

const ARMS = ['Arm', 'ForeArm', 'Hand'].flatMap((bone) => [
  `mixamorig:Right${bone}`,
  `mixamorig:Left${bone}`,
]);

/** What was read of a model with nothing wrong with it. */
const INSPECTION: ModelInspection = {
  bytes: 2 * MB,
  triangles: 8000,
  vertices: 4100,
  openEdges: 0,
  quantized: true,
  textureSides: [1024],
  extensions: ['EXT_texture_webp'],
  skinRoots: [['mixamorig:Hips']],
  bones: ['mixamorig:Hips', ...ARMS],
  clips: [
    { name: 'Idle', duration: 4, travel: 0 },
    { name: 'Walking', duration: 1.1, travel: 0 },
  ],
  unusedBytes: 0,
};

function model(kind: 'player' | 'enemy', clips = ['Idle', 'Walking']): ManifestEntry {
  return {
    kind,
    bytes: INSPECTION.bytes,
    triangles: INSPECTION.triangles,
    textureSide: 1024,
    clips,
    source: 'Meshy.ai',
    licence: null,
    inspection: { ...INSPECTION, quantized: false },
  };
}

const CLIP: ManifestEntry = {
  kind: 'clip',
  bytes: 40_000,
  triangles: 0,
  textureSide: 0,
  clips: ['death'],
  source: 'Meshy.ai',
  licence: null,
  inspection: null,
};

const MANIFEST: Manifest = {
  'characters/player/model.glb': model('player'),
  'characters/enemy-type-1/model.glb': model('enemy'),
  'characters/player/animations/death.glb': CLIP,
  'characters/brute/model.glb': model('enemy', ['Idle']),
};

/** The soldier names only an idle: it has no walk to play. */
const CONTENT: Content = {
  ...TEST_CONTENT,
  enemies: TEST_CONTENT.enemies.map((definition) =>
    definition.id === 'enemyType1' ? { ...definition, clips: { idle: 'Idle' } } : definition,
  ),
};

describe('assetRows', () => {
  const rows = assetRows(MANIFEST, { content: CONTENT, budgets: BUDGETS });
  const row = (path: string) => rows.find((each) => each.path === path);

  it('lists every file in order of path, named by its folder and its clip', () => {
    expect(rows.map(({ path }) => path)).toEqual([
      'characters/brute/model.glb',
      'characters/enemy-type-1/model.glb',
      'characters/player/animations/death.glb',
      'characters/player/model.glb',
    ]);
    expect(rows.map(({ name }) => name)).toEqual([
      'brute',
      'enemy-type-1',
      'player: death',
      'player',
    ]);
  });

  it('says who is drawn with each', () => {
    // The one character there is, unnamed: the tab calls her the player.
    expect(row('characters/player/model.glb')?.usedBy).toEqual([
      { kind: 'character', label: null },
    ]);
    expect(row('characters/enemy-type-1/model.glb')?.usedBy).toEqual([
      { kind: 'enemy', label: 'Soldier' },
    ]);
    expect(row('characters/brute/model.glb')?.usedBy).toEqual([{ kind: 'enemy', label: 'Brute' }]);
  });

  it('names each character drawn with a model once there are two', () => {
    const [her] = CONTENT.characters;
    const twin = { ...her, id: 'twin', label: 'Twin', order: her.order + 1 };
    const two = assetRows(MANIFEST, {
      content: { ...CONTENT, characters: [her, twin] },
      budgets: BUDGETS,
    });

    expect(two.find(({ path }) => path === 'characters/player/model.glb')?.usedBy).toEqual([
      { kind: 'character', label: her.label },
      { kind: 'character', label: 'Twin' },
    ]);
  });

  it('checks a model with the clips its definition names, as they are now', () => {
    expect(row('characters/enemy-type-1/model.glb')?.problems).toEqual([
      { level: 'warning', message: 'It has no walk and no run: it would glide.' },
    ]);
  });

  it('checks a model whose definition names no clips with the clips its names suggest', () => {
    // The player names none: Idle and Walking are her idle and walk.
    expect(row('characters/player/model.glb')?.problems).toEqual([]);
    // The brute names none either, and its file has only an idle.
    expect(row('characters/brute/model.glb')?.problems.map(({ level }) => level)).toEqual([
      'warning',
    ]);
  });

  it('checks no clip of its own', () => {
    expect(row('characters/player/animations/death.glb')?.problems).toEqual([]);
  });

  it('runs the same checks as the intake on what was read of the file', () => {
    const spoiled: Manifest = {
      'characters/player/model.glb': {
        ...model('player'),
        inspection: { ...INSPECTION, quantized: true, bytes: 4 * MB },
      },
    };
    const [{ problems }] = assetRows(spoiled, { content: CONTENT, budgets: BUDGETS });

    expect(countProblems(problems)).toEqual({ errors: 2, warnings: 0, notes: 0 });
  });

  it('names a prop by its file, says which prop it is, and checks it as a prop', () => {
    const crate: ManifestEntry = {
      ...model('enemy', []),
      kind: 'prop',
      inspection: {
        ...INSPECTION,
        quantized: false,
        skinRoots: [],
        bones: [],
        clips: [],
        bytes: MB,
        triangles: 4000,
      },
    };
    const [prop] = assetRows({ 'props/crate.glb': crate }, { content: CONTENT, budgets: BUDGETS });

    expect(prop).toMatchObject({
      folder: 'crate',
      name: 'crate',
      usedBy: [{ kind: 'prop', label: 'Crate' }],
    });
    expect(prop.problems).toEqual([
      { level: 'error', message: 'It is 1.00 MB, over the 0.50 MB budget.' },
    ]);
  });

  it('names a weapon by its file, says which weapons are drawn with it, and checks it as one', () => {
    const reaper: ManifestEntry = {
      ...model('enemy', []),
      kind: 'weapon',
      inspection: {
        ...INSPECTION,
        quantized: false,
        skinRoots: [],
        bones: [],
        clips: [],
        triangles: 6000,
      },
    };
    const content: Content = {
      ...CONTENT,
      weapons: CONTENT.weapons.map((weapon, index) =>
        index === 0 ? { ...weapon, model: 'reaper' } : weapon,
      ),
    };
    const [row] = assetRows({ 'weapons/reaper.glb': reaper }, { content, budgets: BUDGETS });

    expect(row).toMatchObject({
      folder: 'reaper',
      name: 'reaper',
      usedBy: [{ kind: 'weapon', label: content.weapons[0].label }],
    });
    expect(row.problems).toContainEqual({
      level: 'error',
      message:
        'It has 6000 triangles, over the 5000 budget: every copy is drawn, so remesh it lower in Meshy.',
    });
  });
});

describe('modelClips', () => {
  it('gives each model folder its clips, and nothing for a clip of its own', () => {
    expect(modelClips(MANIFEST)).toEqual({
      player: ['Idle', 'Walking'],
      'enemy-type-1': ['Idle', 'Walking'],
      brute: ['Idle'],
    });
  });
});

describe('firstDownload', () => {
  it('counts every character file, then the sounds once measured, against the budget', () => {
    const characters = 3 * INSPECTION.bytes + CLIP.bytes;

    expect(firstDownload(MANIFEST, { sounds: null, budgets: BUDGETS })).toEqual({
      characters,
      sounds: null,
      total: characters,
      budget: 12 * MB,
    });
    expect(firstDownload(MANIFEST, { sounds: MB, budgets: BUDGETS }).total).toBe(characters + MB);
  });
});
