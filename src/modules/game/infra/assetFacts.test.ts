import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { afterAll, describe, expect, it } from 'vitest';
import {
  assetKind,
  readAssetFacts,
  readModel,
  readModelUsers,
} from '@/modules/game/infra/assetFacts';
import { CONTENT } from '@/modules/game/infra/content';
import { PORTRAITS } from '@/modules/game/infra/portraits';
import { DRESSING } from '@/modules/game/infra/surfaces';
import { overBudget } from '@/modules/game/lib/budgets';
import { TEST_LEVEL_DEFINITION, TEST_PROP } from '@/modules/game/lib/fixtures';
import { gameCosts, gameOverBudget } from '@/modules/game/lib/gameModels';
import {
  type Dressing,
  type LevelDress,
  plainDress,
  type SurfaceDefinition,
  wornByLevel,
} from '@/modules/game/lib/surface';
import { modelVideoBytes } from '@/modules/game/lib/videoMemory';

const folder = mkdtempSync(join(tmpdir(), 'asset-facts-'));

afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** Write `definitions` into the folder `kind` of a content directory `dir`, a file each, by name. */
function writeDefinitions(dir: string, kind: string, definitions: Record<string, unknown>): void {
  mkdirSync(join(dir, kind), { recursive: true });
  for (const [name, definition] of Object.entries(definitions)) {
    writeFileSync(join(dir, kind, `${name}.json`), JSON.stringify(definition));
  }
}

/** The start of a PNG `width` by `height`: all that is read of an image is its size. */
function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  bytes.set(
    [...'IHDR'].map((letter) => letter.charCodeAt(0)),
    12,
  );
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);

  return bytes;
}

/** A .glb with `triangles` triangles in two primitives, one indexed, and two textures. */
async function model(triangles: number): Promise<Uint8Array> {
  const document = new Document();
  const buffer = document.createBuffer();
  const corners = (count: number) =>
    document
      .createAccessor()
      .setType('VEC3')
      .setArray(new Float32Array(count * 3))
      .setBuffer(buffer);
  const indexed = document
    .createPrimitive()
    .setAttribute('POSITION', corners(3))
    .setIndices(
      document
        .createAccessor()
        .setType('SCALAR')
        .setArray(new Uint16Array(3 * (triangles - 1)))
        .setBuffer(buffer),
    );
  const plain = document.createPrimitive().setAttribute('POSITION', corners(3));
  document.createMesh().addPrimitive(indexed).addPrimitive(plain);
  document.createTexture().setMimeType('image/png').setImage(pngHeader(512, 1024));
  document.createTexture().setMimeType('image/png').setImage(pngHeader(256, 256));

  return new NodeIO().writeBinary(document);
}

describe('assetKind', () => {
  it('tells what a file in assets/ is from where it is', () => {
    expect(assetKind('characters/player/model.glb')).toBe('player');
    expect(assetKind('characters/enemy-type-3/model.glb')).toBe('enemy');
    expect(assetKind('characters/player/animations/run.glb')).toBe('clip');
    expect(assetKind('sounds/enemy-shot.wav')).toBe('sound');
    expect(assetKind('sounds/voice.mp3')).toBe('sound');
    expect(assetKind('props/stone-wall.glb')).toBe('prop');
    expect(assetKind('portraits/moltar.webp')).toBe('portrait');
  });

  it("holds a surface's maps to a prop's budgets", () => {
    expect(assetKind('surfaces/worn-concrete.glb')).toBe('prop');
    expect(assetKind('surfaces/README.md')).toBeNull();
    expect(assetKind('surfaces/yard/worn-concrete.glb')).toBeNull();
  });

  it('skips what is not shipped', () => {
    expect(assetKind('characters/README.md')).toBeNull();
    expect(assetKind('characters/player/animations/.gitkeep')).toBeNull();
    expect(assetKind('sounds/README.md')).toBeNull();
    expect(assetKind('portraits/moltar.png')).toBeNull();
  });
});

describe('readModel', () => {
  it("counts a model's triangles, indexed or not, and its largest texture's longest side", async () => {
    expect(await readModel(await model(500))).toEqual({
      triangles: 500,
      textureSide: 1024,
      // Each map counted as a square of its longest side, with its mipmaps, and the mesh.
      video: modelVideoBytes({ textureSides: [1024, 256], vertices: 6, triangles: 500 }),
    });
  });
});

describe('the files in assets/', () => {
  it('are each within their budget, and all of them together too', async () => {
    // Over? `pnpm assets` shows what each file costs. Shrink the file (`pnpm characters`), or
    // change the budget in lib/budgets.ts on purpose.
    const facts = await readAssetFacts();

    expect(facts.map((asset) => asset.path)).toContain('sounds/enemy-shot.wav');
    // The portraits are counted, each against its budget and in the total.
    expect(facts.filter((asset) => asset.kind === 'portrait').map((asset) => asset.path)).toEqual(
      Object.keys(PORTRAITS)
        .map((id) => `portraits/${id}.webp`)
        .sort(),
    );
    expect(overBudget(facts)).toEqual([]);
  });

  it('are, for each game there is, within what one game may hold on the graphics card', async () => {
    // Over? `pnpm assets` shows what each game holds. Fewer or smaller maps in a model, or the
    // budget changed on purpose in lib/budgets.ts.
    const users = readModelUsers();
    const facts = await readAssetFacts();

    expect(gameOverBudget(users, facts)).toEqual([]);
    // Every level as every character was counted, each with files that are there.
    const costs = gameCosts(users, facts);
    expect(costs).toHaveLength(CONTENT.levels.length * CONTENT.characters.length);
    for (const { level, character, files, video } of costs) {
      expect(files.length, `${level} played as ${character}`).toBeGreaterThan(0);
      expect(video, `${level} played as ${character}`).toBeGreaterThan(0);
    }
  });
});

describe('readModelUsers', () => {
  const BRICK: SurfaceDefinition = {
    id: 'brick',
    label: 'Brick',
    notes: '',
    model: 'red-brick',
    tile: 2,
    tinted: true,
  };
  const CONCRETE: SurfaceDefinition = { ...BRICK, id: 'concrete', model: 'worn-concrete' };
  /** Two surfaces drawn with the same maps as the brick. */
  const DARK_BRICK: SurfaceDefinition = { ...BRICK, id: 'dark-brick' };
  const YARD: LevelDress = {
    level: 'yard',
    notes: '',
    floor: 'concrete',
    blocks: { wall: 'brick', pillar: 'dark-brick', barricade: 'marble', block: null },
  };
  const DRESSED: Dressing = {
    surfaces: [BRICK, CONCRETE, DARK_BRICK],
    dress: [plainDress('pit'), YARD],
  };

  it('reads the shipped definitions as the game has them: the same levels, characters and props', () => {
    const users = readModelUsers();
    const ids = (definitions: readonly { id: string }[]) => definitions.map(({ id }) => id).sort();

    expect(ids(users.levels)).toEqual(ids(CONTENT.levels));
    expect(ids(users.characters)).toEqual(ids(CONTENT.characters));
    expect(ids(users.enemies)).toEqual(ids(CONTENT.enemies));
    expect(ids(users.weapons)).toEqual(ids(CONTENT.weapons));
    expect(ids(users.props)).toEqual(ids(CONTENT.props));
    // What each level wears, read from the files as the game reads it from its bundle.
    expect(users.worn).toEqual(wornByLevel(DRESSING));
  });

  it('reads what each level wears from surfaces/ and dress/: its surfaces’ maps, each once, in order', () => {
    const dir = join(folder, 'dressed');
    writeDefinitions(dir, 'surfaces', {
      brick: BRICK,
      concrete: CONCRETE,
      'dark-brick': DARK_BRICK,
    });
    writeDefinitions(dir, 'dress', { pit: plainDress('pit'), yard: YARD });

    const users = readModelUsers(dir);

    // The marble is no surface there is; both bricks are one file.
    expect(users.worn).toEqual({ pit: [], yard: ['red-brick', 'worn-concrete'] });
    expect(users.worn).toEqual(wornByLevel(DRESSED));
  });

  it('reads each folder’s definitions in order of file, and only its .json files', () => {
    const dir = join(folder, 'folders');
    writeDefinitions(dir, 'props', { wall: { ...TEST_PROP, id: 'wall' }, crate: TEST_PROP });
    writeDefinitions(dir, 'levels', { [TEST_LEVEL_DEFINITION.id]: TEST_LEVEL_DEFINITION });
    writeFileSync(join(dir, 'props', 'README.md'), 'Not a prop.');

    const users = readModelUsers(dir);

    expect(users.props).toEqual([TEST_PROP, { ...TEST_PROP, id: 'wall' }]);
    expect(users.levels).toEqual([TEST_LEVEL_DEFINITION]);
  });

  it('reads a folder that is not there as nothing in it: no surface, no level dressed', () => {
    const dir = join(folder, 'empty');
    mkdirSync(dir);

    expect(readModelUsers(dir)).toEqual({
      characters: [],
      enemies: [],
      weapons: [],
      props: [],
      levels: [],
      worn: {},
    });
  });
});
