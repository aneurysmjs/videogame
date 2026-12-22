import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ASSETS_DIR,
  inspectModel,
  manifestOfFiles,
  manifestProblems,
  readManifest,
  refreshManifest,
} from '@/modules/game/infra/assetFacts';
import { MANIFEST } from '@/modules/game/infra/assetManifest';
import type { Manifest, ManifestEntry } from '@/modules/game/infra/assetManifest.schema';
import { CONTENT } from '@/modules/game/infra/content';
import { testModel } from '@/modules/game/infra/testModel';
import { checkModel, hasErrors } from '@/modules/game/lib/assetChecks';
import { BUDGETS } from '@/modules/game/lib/budgets';
import { clipProblems } from '@/modules/game/lib/content';
import { defaultCharacter } from '@/modules/game/lib/loadout';
import { tidyData } from '@/modules/game/lib/stableJson';
import { weaponModelProblems } from '@/modules/game/lib/weaponRegistry';
import { weaponModels } from '@/modules/studio/lib/assets';

/** The first character, as shipped. */
const HER = defaultCharacter(CONTENT);

const ENTRY: ManifestEntry = {
  kind: 'enemy',
  bytes: 2_000_000,
  triangles: 10_000,
  textureSide: 2048,
  clips: ['Idle', 'Walking'],
  source: 'Meshy.ai',
  licence: null,
  inspection: null,
};

/** Each model folder's clips, as the manifest has them. */
function clipsByFolder(manifest: Manifest): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(manifest).flatMap(([path, entry]) => {
      const folder = /^characters\/([^/]+)\/model\.glb$/.exec(path)?.[1];
      return folder ? [[folder, entry.clips]] : [];
    }),
  );
}

describe('manifestProblems', () => {
  const path = 'characters/brute/model.glb';

  it('fails an entry whose bytes differ from its file', () => {
    expect(
      manifestProblems({ manifest: { [path]: ENTRY }, files: { [path]: { ...ENTRY, bytes: 1 } } }),
    ).toEqual([`${path}: the manifest says bytes 2000000, the file 1`]);
  });

  it('fails a file with no entry, and an entry with no file', () => {
    expect(manifestProblems({ manifest: {}, files: { [path]: ENTRY } })).toEqual([
      `${path}: not in the manifest`,
    ]);
    expect(manifestProblems({ manifest: { [path]: ENTRY }, files: {} })).toEqual([
      `${path}: in the manifest, but there is no such file`,
    ]);
  });

  it('fails an entry whose inspection is not what is in its file: the browser checks with it', async () => {
    const inspection = await inspectModel(await testModel());

    expect(
      manifestProblems({
        manifest: { [path]: { ...ENTRY, inspection } },
        files: { [path]: { ...ENTRY, inspection: { ...inspection, openEdges: 3 } } },
      }),
    ).toEqual([`${path}: the manifest's inspection is not what is in the file`]);
  });

  it('does not mind where a file came from changing: only what it is', () => {
    expect(
      manifestProblems({
        manifest: { [path]: ENTRY },
        files: { [path]: { ...ENTRY, source: 'elsewhere', licence: 'CC0' } },
      }),
    ).toEqual([]);
  });
});

describe('refreshManifest', () => {
  let dir = '';
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('reads each file again, keeps where it came from, and drops the files that are gone', async () => {
    dir = mkdtempSync(join(tmpdir(), 'manifest-'));
    mkdirSync(join(dir, 'characters', 'brute'), { recursive: true });
    const model = await testModel();
    writeFileSync(join(dir, 'characters', 'brute', 'model.glb'), model);
    writeFileSync(
      join(dir, 'manifest.json'),
      JSON.stringify({
        'characters/brute/model.glb': { ...ENTRY, source: 'Meshy.ai', licence: 'CC0' },
        'characters/gone/model.glb': ENTRY,
      }),
    );

    await refreshManifest(dir);

    expect(readManifest(dir)).toEqual({
      'characters/brute/model.glb': {
        ...ENTRY,
        bytes: model.length,
        triangles: 4,
        textureSide: 0,
        clips: ['Walking'],
        licence: 'CC0',
        // As the file has it: numbers to twelve figures.
        inspection: tidyData(await inspectModel(model)),
      },
    });
  });
});

describe('the shipped manifest', () => {
  it('says what every character file is, as it is now', async () => {
    // Failing? Run `pnpm characters`: it writes the manifest again from the files.
    expect(manifestProblems({ manifest: MANIFEST, files: await manifestOfFiles() })).toEqual([]);
  });

  it('keeps what the checks read of each model, and nothing for a clip', () => {
    for (const [path, entry] of Object.entries(MANIFEST)) {
      expect({ path, inspected: entry.inspection !== null }).toEqual({
        path,
        inspected: entry.kind !== 'clip',
      });
    }
  });

  it('has every model the game can use, by the checks `pnpm asset:add` runs', async () => {
    const definitions = [...CONTENT.characters, ...CONTENT.enemies];

    for (const [path, entry] of Object.entries(MANIFEST)) {
      if (entry.kind === 'clip') {
        continue;
      }
      const folder = path.split('/')[1];
      const clips = definitions.find(({ model }) => model === folder)?.clips ?? {};
      const problems = checkModel(await inspectModel(readFileSync(join(ASSETS_DIR, path))), {
        kind: entry.kind,
        clips,
        budgets: BUDGETS,
      });

      expect(hasErrors(problems), `${path}: ${JSON.stringify(problems)}`).toBe(false);
    }
  });

  it("has every clip a definition names in that definition's model", () => {
    expect(clipProblems(CONTENT, clipsByFolder(MANIFEST))).toEqual([]);
  });

  it('has the model of every weapon drawn as one', () => {
    expect(weaponModelProblems(CONTENT, weaponModels(MANIFEST))).toEqual([]);
  });
});

describe('clipProblems', () => {
  it('names a clip a definition gives that its model does not have, a character’s too', () => {
    const content = { ...CONTENT, characters: [{ ...HER, clips: { run: 'Sprint' } }] };

    expect(clipProblems(content, { [HER.model]: ['Running', 'Walking'] })).toEqual([
      `${HER.label}'s run is the clip "Sprint", which is not in ${HER.model}/model.glb (it has Running, Walking).`,
    ]);
  });

  it('checks every character, each with her own model', () => {
    const other = { ...HER, id: 'other', label: 'Other', order: HER.order + 1, model: 'other' };
    const content = { ...CONTENT, characters: [HER, { ...other, clips: { run: 'Sprint' } }] };

    // Her model has every clip of hers; the other's has no Sprint.
    const hers = Object.values(HER.clips ?? {}).filter((clip) => clip !== undefined);

    expect(clipProblems(content, { [HER.model]: hers, other: ['Running'] })).toEqual([
      `Other's run is the clip "Sprint", which is not in other/model.glb (it has Running).`,
    ]);
  });

  it('leaves alone a definition whose model is not there: its stand-in plays no clip', () => {
    const content = { ...CONTENT, characters: [{ ...HER, clips: { run: 'Sprint' } }] };

    expect(clipProblems(content, {})).toEqual([]);
  });
});
