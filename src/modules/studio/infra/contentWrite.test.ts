import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import { type LevelDress, plainDress } from '@/modules/game/lib/surface';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  CONTENT_DIR,
  contentPath,
  contentWrite,
  contentWrites,
} from '@/modules/studio/infra/contentWrite';
import { tunedContent } from '@/modules/studio/lib/contentDiff';

/** Every shipped content file, its address and its text as it is on disk. */
const FILES = [
  ...['enemies', 'levels', 'weapons', 'characters', 'drones'].flatMap((kind) =>
    readdirSync(`${CONTENT_DIR}/${kind}`)
      .filter((file) => file.endsWith('.json'))
      .map((file) => ({ kind, name: file.replace(/\.json$/, '') })),
  ),
  { kind: 'squad', name: null },
  { kind: 'camera', name: null },
  { kind: 'sounds', name: null },
  { kind: 'look', name: null },
].map((address) => {
  const path = contentPath(address);
  if (path === null) {
    throw new Error(`No content file for ${JSON.stringify(address)}`);
  }
  return { address, path, text: readFileSync(path, 'utf8') };
});

const [SOLDIER] = FILES;
const [PLAYER] = FILES.filter(({ address }) => address.kind === 'characters');
const [LEVEL] = FILES.filter(({ address }) => address.kind === 'levels');
const [CAMERA] = FILES.filter(({ address }) => address.kind === 'camera');
const [LOOK] = FILES.filter(({ address }) => address.kind === 'look');

describe('contentWrite', () => {
  it('writes each shipped file, saved as it is, back byte for byte', () => {
    for (const { address, path, text } of FILES) {
      expect(contentWrite({ address, body: JSON.parse(text), current: text })).toEqual({
        ok: true,
        path,
        text,
      });
    }
  });

  it('changes one line for one value changed', () => {
    const body = JSON.parse(SOLDIER.text);
    body.tuning.sightRange += 1;
    const written = contentWrite({ address: SOLDIER.address, body, current: SOLDIER.text });

    if (!written.ok) {
      throw new Error(written.error);
    }
    const before = SOLDIER.text.split('\n');
    const changed = written.text.split('\n').filter((line, at) => line !== before[at]);

    expect(changed).toEqual([`    "sightRange": ${body.tuning.sightRange},`]);
  });

  it('writes the camera to camera.json, one line for a slider moved, and refuses one off its row', () => {
    const body = JSON.parse(CAMERA.text);
    body.settings.distance += 0.1;
    const written = contentWrite({ address: CAMERA.address, body, current: CAMERA.text });

    if (!written.ok) {
      throw new Error(written.error);
    }
    const before = CAMERA.text.split('\n');

    expect(written.path).toBe(`${CONTENT_DIR}/camera.json`);
    expect(written.text.split('\n').filter((line, at) => line !== before[at])).toHaveLength(1);

    const far = JSON.parse(CAMERA.text);
    far.settings.distance = 400;
    expect(
      contentWrite({ address: CAMERA.address, body: far, current: CAMERA.text }),
    ).toMatchObject({ ok: false, error: expect.stringContaining('distance') });
  });

  it('writes the look to look.json, one line for a slider moved, and refuses what is no look', () => {
    const body = JSON.parse(LOOK.text);
    body.look.exposure += 0.25;
    const written = contentWrite({ address: LOOK.address, body, current: LOOK.text });

    if (!written.ok) {
      throw new Error(written.error);
    }
    const before = LOOK.text.split('\n');

    expect(written.path).toBe(`${CONTENT_DIR}/look.json`);
    expect(written.text.split('\n').filter((line, at) => line !== before[at])).toEqual([
      `    "exposure": ${body.look.exposure},`,
    ]);

    const curved = JSON.parse(LOOK.text);
    curved.look.curve = 'filmic';
    expect(contentWrite({ address: LOOK.address, body: curved, current: LOOK.text })).toMatchObject(
      { ok: false, error: expect.stringContaining('curve') },
    );
    const blinding = JSON.parse(LOOK.text);
    blinding.look.exposure = 40;
    expect(
      contentWrite({ address: LOOK.address, body: blinding, current: LOOK.text }),
    ).toMatchObject({ ok: false, error: expect.stringContaining('exposure') });
    // One file, never one by name.
    expect(contentPath({ kind: 'look', name: 'other' })).toBeNull();
  });

  it('writes the grenade launcher’s magazine, recoil and grenades as the editor tuned them: a line each', () => {
    const [{ address, text }] = FILES.filter(({ path }) => path.endsWith('grenade-launcher.json'));
    const id = address.name!;
    const tuning: Tuning = {
      ...DEFAULT_TUNING,
      magazines: {
        ...DEFAULT_TUNING.magazines,
        [id]: { ...DEFAULT_TUNING.magazines[id], rounds: 9 },
      },
      recoils: { ...DEFAULT_TUNING.recoils, [id]: { ...DEFAULT_TUNING.recoils[id], view: 2.5 } },
      grenades: { ...DEFAULT_TUNING.grenades, [id]: { ...DEFAULT_TUNING.grenades[id], fuse: 2.5 } },
    };
    const body = tunedContent(CONTENT, tuning).weapons.find((weapon) => weapon.id === id);
    const written = contentWrite({ address, body, current: text });

    if (!written.ok) {
      throw new Error(written.error);
    }
    const before = text.split('\n');

    expect(written.path).toBe(`${CONTENT_DIR}/weapons/grenade-launcher.json`);
    // In the file's order: its magazine, its recoil, then its grenades.
    expect(written.text.split('\n').filter((line, at) => line !== before[at])).toEqual([
      '    "rounds": 9,',
      '    "view": 2.5,',
      '    "fuse": 2.5,',
    ]);
  });

  it('keeps the file’s order whatever order the keys were sent in', () => {
    const body = Object.fromEntries(Object.entries(JSON.parse(SOLDIER.text)).reverse());

    expect(contentWrite({ address: SOLDIER.address, body, current: SOLDIER.text })).toMatchObject({
      text: SOLDIER.text,
    });
  });

  it('refuses a body the schema refuses, saying what is wrong', () => {
    const body = { ...JSON.parse(SOLDIER.text), tuning: { sightRange: 'far' } };
    const written = contentWrite({ address: SOLDIER.address, body, current: SOLDIER.text });

    expect(written).toMatchObject({ ok: false, status: 400 });
    expect(!written.ok && written.error).toMatch(/tuning/);
  });

  it('refuses a key no definition has', () => {
    const body = { ...JSON.parse(SOLDIER.text), extra: 1 };

    expect(contentWrite({ address: SOLDIER.address, body, current: SOLDIER.text })).toMatchObject({
      ok: false,
      status: 400,
    });
  });

  it('writes nothing outside content/: no unknown kind, no name that leaves its folder', () => {
    for (const address of [
      { kind: 'level', name: null },
      { kind: 'toString', name: null },
      { kind: 'enemies', name: null },
      { kind: 'enemies', name: '..' },
      { kind: 'enemies', name: '../../../../package' },
      { kind: 'enemies', name: '.hidden' },
      { kind: 'enemies', name: 'Soldier' },
      { kind: 'player', name: null },
      { kind: 'characters', name: null },
      { kind: 'characters', name: '../enemies/soldier' },
      // The drones were one file, `drones.json`: now a folder of a file a type.
      { kind: 'drones', name: null },
    ]) {
      expect(contentPath(address)).toBeNull();
      expect(contentWrite({ address, body: {}, current: null })).toMatchObject({
        ok: false,
        status: 404,
      });
    }
  });

  it('writes a new type of enemy to a file of its own, in the schema’s order', () => {
    const body = { ...JSON.parse(SOLDIER.text), id: 'brute', order: 3 };
    const written = contentWrite({
      address: { kind: 'enemies', name: 'brute' },
      body,
      current: null,
    });

    expect(written).toMatchObject({ ok: true, path: `${CONTENT_DIR}/enemies/brute.json` });
    expect(written.ok && JSON.parse(written.text)).toEqual(body);
  });

  it('writes a new level to the file named for its id, and no level to another', () => {
    const body = { ...JSON.parse(LEVEL.text), id: 'drawn' };

    expect(
      contentWrite({ address: { kind: 'levels', name: 'drawn' }, body, current: null }),
    ).toMatchObject({ ok: true, path: `${CONTENT_DIR}/levels/drawn.json` });
    expect(
      contentWrite({ address: { kind: 'levels', name: 'other' }, body, current: null }),
    ).toMatchObject({
      ok: false,
      status: 400,
      error: expect.stringMatching(/"drawn" is not "other"/),
    });
  });

  /** What the yard wears: its floor in concrete, its walls in brick. */
  const YARD: LevelDress = {
    ...plainDress('yard'),
    notes: 'Concrete underfoot.',
    floor: 'worn-concrete',
    blocks: { ...plainDress('yard').blocks, wall: 'brick' },
  };

  it('writes what a level wears to the file named for the level, in dress/', () => {
    const written = contentWrite({
      address: { kind: 'dress', name: 'yard' },
      body: YARD,
      current: null,
    });

    expect(written).toMatchObject({ ok: true, path: 'src/modules/game/content/dress/yard.json' });
    expect(written.ok && written.path).toBe(`${CONTENT_DIR}/dress/yard.json`);
    expect(written.ok && JSON.parse(written.text)).toEqual(YARD);
  });

  it('changes one line of a dress for one surface picked, its keys in the file’s order', () => {
    // As a person wrote it: its notes last.
    const { notes, ...rest } = YARD;
    const current = `${JSON.stringify({ ...rest, notes }, null, 2)}\n`;
    const body = { ...YARD, blocks: { ...YARD.blocks, pillar: 'brick' } };
    const address = { kind: 'dress', name: 'yard' };

    const same = contentWrite({ address, body: YARD, current });
    const written = contentWrite({ address, body, current });

    if (!written.ok) {
      throw new Error(written.error);
    }
    const before = current.split('\n');

    expect(same).toMatchObject({ ok: true, text: current });
    expect(written.text.split('\n').filter((line, at) => line !== before[at])).toEqual([
      '    "pillar": "brick",',
    ]);
  });

  it('refuses a dress for another level than its file is named for', () => {
    expect(
      contentWrite({ address: { kind: 'dress', name: 'pit' }, body: YARD, current: null }),
    ).toMatchObject({
      ok: false,
      status: 400,
      error: expect.stringMatching(/named for its level: "yard" is not "pit"/),
    });
  });

  it('refuses what is no dress, saying what is wrong with it', () => {
    const address = { kind: 'dress', name: 'yard' };
    const { barricade: _, ...someKinds } = YARD.blocks;

    expect(contentWrite({ address, body: { ...YARD, floor: 7 }, current: null })).toMatchObject({
      ok: false,
      status: 400,
      error: expect.stringContaining('floor'),
    });
    for (const body of [
      {},
      { ...YARD, ceiling: 'brick' },
      { ...YARD, blocks: someKinds },
      { ...YARD, floor: 'walls/brick' },
      // A level's file is not a dress.
      JSON.parse(LEVEL.text),
    ]) {
      expect(contentWrite({ address, body, current: null })).toMatchObject({
        ok: false,
        status: 400,
        error: expect.stringContaining(`${CONTENT_DIR}/dress/yard.json`),
      });
    }
  });

  it('writes no dress outside dress/: one file a level, by a name that stays in its folder', () => {
    for (const address of [
      { kind: 'dress', name: null },
      { kind: 'dress', name: '../levels/yard' },
      { kind: 'dress', name: 'Yard' },
      { kind: 'surfaces', name: 'brick' },
    ]) {
      expect(contentPath(address)).toBeNull();
      expect(contentWrite({ address, body: YARD, current: null })).toMatchObject({
        ok: false,
        status: 404,
      });
    }
  });
});

describe('contentWrites', () => {
  /** The shipped files, as the server reads them. */
  const read = (path: string) => FILES.find((file) => file.path === path)?.text ?? null;

  it('writes every file sent, once each is valid', () => {
    const soldier = JSON.parse(SOLDIER.text);
    soldier.tuning.sightRange += 1;
    const written = contentWrites({
      body: [
        { address: SOLDIER.address, definition: soldier },
        { address: PLAYER.address, definition: JSON.parse(PLAYER.text) },
      ],
      read,
    });

    expect(written.ok && written.files.map(({ path }) => path)).toEqual([
      SOLDIER.path,
      PLAYER.path,
    ]);
    expect(written.ok && written.files[1].text).toBe(PLAYER.text);
  });

  it('writes none when one is refused', () => {
    expect(
      contentWrites({
        body: [
          { address: PLAYER.address, definition: JSON.parse(PLAYER.text) },
          { address: SOLDIER.address, definition: { id: 'nope' } },
        ],
        read,
      }),
    ).toMatchObject({ ok: false, status: 400 });
  });

  it('writes a level’s dress with the rest, a new file where it had none', () => {
    const dress = { ...plainDress('yard'), floor: 'worn-concrete' };
    const written = contentWrites({
      body: [
        { address: PLAYER.address, definition: JSON.parse(PLAYER.text) },
        { address: { kind: 'dress', name: 'yard' }, definition: dress },
      ],
      read,
    });

    expect(written.ok && written.files.map(({ path }) => path)).toEqual([
      PLAYER.path,
      `${CONTENT_DIR}/dress/yard.json`,
    ]);
    expect(written.ok && JSON.parse(written.files[1].text)).toEqual(dress);
  });

  it('refuses what is not a list of saves, and a file saved twice', () => {
    const save = { address: PLAYER.address, definition: JSON.parse(PLAYER.text) };

    for (const body of [null, {}, [], [{ address: 'player.json', definition: {} }], [save, save]]) {
      expect(contentWrites({ body, read })).toMatchObject({
        ok: false,
        status: 400,
      });
    }
  });
});
