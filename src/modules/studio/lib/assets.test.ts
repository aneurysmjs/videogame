import { describe, expect, it } from 'vitest';
import type { Manifest, ManifestEntry } from '@/modules/game/infra/assetManifest.schema';
import type { ModelInspection } from '@/modules/game/lib/assetChecks';
import { type Budgets, MB } from '@/modules/game/lib/budgets';
import type { Content } from '@/modules/game/lib/content';
import { TEST_CONTENT, TEST_LEVEL_DEFINITION, TEST_PROP } from '@/modules/game/lib/fixtures';
import { type Dressing, plainDress, type SurfaceDefinition } from '@/modules/game/lib/surface';
import { modelVideoBytes } from '@/modules/game/lib/videoMemory';
import {
  assetRows,
  countProblems,
  firstDownload,
  gameVideo,
  modelClips,
} from '@/modules/studio/lib/assets';

const BUDGETS: Budgets = {
  content: 12 * MB,
  bytes: { player: 3 * MB, enemy: 3 * MB, prop: 0.5 * MB, weapon: 0.5 * MB },
  triangles: { player: 20_000, enemy: 10_000, prop: 5000, weapon: 5000 },
  textureSide: { player: 2048, enemy: 2048, prop: 1024, weapon: 1024 },
  portrait: 30_000,
  video: { player: 70 * MB, enemy: 70 * MB, prop: 18 * MB, weapon: 18 * MB },
  game: 384 * MB,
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

/** A surface's maps as the manifest has them: a square, its colour and its normals at 1,024 px. */
const MAPS: ManifestEntry = {
  ...model('enemy', []),
  kind: 'prop',
  bytes: 0.3 * MB,
  triangles: 2,
  inspection: {
    ...INSPECTION,
    quantized: false,
    bytes: 0.3 * MB,
    triangles: 2,
    vertices: 4,
    textureSides: [1024, 1024],
    skinRoots: [],
    bones: [],
    clips: [],
  },
};

const CONCRETE: SurfaceDefinition = {
  id: 'concrete',
  label: 'Worn concrete',
  notes: '',
  model: 'worn-concrete',
  tile: 2,
  tinted: false,
};

/** The test level's floor in concrete; a second surface drawn with the same maps, worn by nobody. */
const DRESSING: Dressing = {
  surfaces: [CONCRETE, { ...CONCRETE, id: 'pale-concrete', label: 'Pale concrete', tinted: true }],
  dress: [{ ...plainDress(TEST_LEVEL_DEFINITION.id), floor: 'concrete' }],
};

describe('assetRows, what a file takes on the graphics card', () => {
  const rows = assetRows(MANIFEST, { content: CONTENT, budgets: BUDGETS });
  const row = (path: string) => rows.find((each) => each.path === path);

  it('gives a model the video memory one copy of it takes, from what was read of its file', () => {
    const video = modelVideoBytes(INSPECTION);

    expect(video).toBe(5_592_404 + 4100 * 48 + 8000 * 3 * 2);
    expect(row('characters/player/model.glb')?.video).toBe(video);
    expect(row('characters/brute/model.glb')?.video).toBe(video);
  });

  it('gives a clip of its own none: it is no picture', () => {
    expect(row('characters/player/animations/death.glb')?.video).toBe(0);
  });

  it('counts every map of a model, so one more map is one more map’s memory', () => {
    const three: Manifest = {
      'characters/player/model.glb': {
        ...model('player'),
        inspection: { ...INSPECTION, quantized: false, textureSides: [1024, 1024, 2048] },
      },
    };
    const [{ video }] = assetRows(three, { content: CONTENT, budgets: BUDGETS });

    expect(video).toBe(modelVideoBytes(INSPECTION) + 5_592_404 + 22_369_620);
  });
});

describe('assetRows, a surface’s maps', () => {
  const MANIFEST_WITH_MAPS: Manifest = {
    ...MANIFEST,
    'surfaces/worn-concrete.glb': MAPS,
    // A prop whose model has the name of the surface's maps.
    'props/worn-concrete.glb': { ...MAPS, inspection: { ...MAPS.inspection!, triangles: 12 } },
  };
  const content: Content = {
    ...CONTENT,
    props: [...CONTENT.props, { ...TEST_PROP, id: 'slab', label: 'Slab', model: 'worn-concrete' }],
  };
  const rows = assetRows(MANIFEST_WITH_MAPS, { content, budgets: BUDGETS, dressing: DRESSING });
  const row = (path: string) => rows.find((each) => each.path === path);

  it('names a surface’s maps by their file, and says so of them and of no other file', () => {
    expect(row('surfaces/worn-concrete.glb')).toMatchObject({
      folder: 'worn-concrete',
      name: 'worn-concrete',
      surface: true,
    });
    expect(rows.filter(({ surface }) => surface).map(({ path }) => path)).toEqual([
      'surfaces/worn-concrete.glb',
    ]);
    expect(row('props/worn-concrete.glb')?.surface).toBe(false);
    expect(row('characters/player/model.glb')?.surface).toBe(false);
  });

  it('says which surfaces are drawn with them, and never a prop of the same name', () => {
    expect(row('surfaces/worn-concrete.glb')?.usedBy).toEqual([
      { kind: 'surface', label: 'Worn concrete' },
      { kind: 'surface', label: 'Pale concrete' },
    ]);
    expect(row('props/worn-concrete.glb')?.usedBy).toEqual([{ kind: 'prop', label: 'Slab' }]);
  });

  it('says nobody uses them where no surface is defined with them', () => {
    const undressed = assetRows(MANIFEST_WITH_MAPS, { content, budgets: BUDGETS });

    expect(undressed.find(({ path }) => path === 'surfaces/worn-concrete.glb')).toMatchObject({
      surface: true,
      usedBy: [],
    });
  });

  it('checks them as a prop, and counts their maps as any model’s', () => {
    expect(row('surfaces/worn-concrete.glb')?.problems).toEqual([]);
    expect(row('surfaces/worn-concrete.glb')?.video).toBe(2 * 5_592_404 + 4 * 48 + 2 * 3 * 2);
  });

  it('says a surface with no map is none, as the intake does, and lets a prop have none', () => {
    const bare: ManifestEntry = { ...MAPS, inspection: { ...MAPS.inspection!, textureSides: [] } };
    const bareRows = assetRows(
      { ...MANIFEST, 'surfaces/worn-concrete.glb': bare, 'props/worn-concrete.glb': bare },
      { content, budgets: BUDGETS, dressing: DRESSING },
    );
    const errorsOf = (path: string) =>
      bareRows
        .find((each) => each.path === path)
        ?.problems.filter(({ level }) => level === 'error')
        .map(({ message }) => message);

    expect(errorsOf('surfaces/worn-concrete.glb')).toEqual([
      expect.stringContaining('It has no texture'),
    ]);
    expect(errorsOf('props/worn-concrete.glb')).toEqual([]);
  });
});

describe('gameVideo', () => {
  const SECOND = { ...TEST_LEVEL_DEFINITION, id: 'second', name: 'Second level' };
  const TWO_LEVELS: Content = { ...CONTENT, levels: [SECOND, TEST_LEVEL_DEFINITION] };
  const MANIFEST_WITH_MAPS: Manifest = { ...MANIFEST, 'surfaces/worn-concrete.glb': MAPS };
  const [her] = CONTENT.characters;
  const video = modelVideoBytes(INSPECTION);

  it('gives the game whose models take the most, each file there is counted once, and the budget', () => {
    const params = { content: CONTENT, budgets: BUDGETS };

    expect(gameVideo(assetRows(MANIFEST, params), params)).toEqual({
      heaviest: {
        level: TEST_LEVEL_DEFINITION.id,
        character: her.id,
        // Her model and the two types' whose files are there: the runner's is not, and a clip
        // is no model.
        files: [
          'characters/brute/model.glb',
          'characters/enemy-type-1/model.glb',
          'characters/player/model.glb',
        ],
        video: 3 * video,
      },
      budget: BUDGETS.game,
    });
  });

  it('counts the maps of the surfaces a level wears, so the level dressed is the heaviest', () => {
    const params = { content: TWO_LEVELS, budgets: BUDGETS, dressing: DRESSING };
    const { heaviest } = gameVideo(assetRows(MANIFEST_WITH_MAPS, params), params);

    expect(heaviest).toMatchObject({ level: TEST_LEVEL_DEFINITION.id, character: her.id });
    expect(heaviest?.files).toContain('surfaces/worn-concrete.glb');
    expect(heaviest?.video).toBe(3 * video + modelVideoBytes(MAPS.inspection!));
  });

  it('counts no surface for a level that wears none, though its maps are there', () => {
    const params = { content: TWO_LEVELS, budgets: BUDGETS };
    const { heaviest } = gameVideo(assetRows(MANIFEST_WITH_MAPS, params), params);

    expect(heaviest?.files).not.toContain('surfaces/worn-concrete.glb');
    expect(heaviest?.video).toBe(3 * video);
  });

  it('gives no game for a content with no level or no character, only the budget', () => {
    for (const content of [
      { ...CONTENT, levels: [] },
      { ...CONTENT, characters: [] },
    ]) {
      const params = { content, budgets: BUDGETS };

      expect(gameVideo(assetRows(MANIFEST, params), params)).toEqual({
        heaviest: null,
        budget: BUDGETS.game,
      });
    }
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
