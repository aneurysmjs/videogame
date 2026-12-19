import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ENEMIES_FOLDER,
  intakeDefinitions,
  PLAYER_FILE,
  PROPS_FOLDER,
  WEAPONS_FOLDER,
} from '@/modules/game/infra/assetIntake';
import { CONTENT } from '@/modules/game/infra/content';
import {
  enemyDefinitionSchema,
  playerDefinitionSchema,
  propDefinitionSchema,
  weaponDefinitionSchema,
} from '@/modules/game/infra/content.schema';

const CONTENT_DIR = 'src/modules/game/content';

/** The definitions as they are on disk: path under `content/` → its text. */
const FILES: Record<string, string> = Object.fromEntries(
  [
    PLAYER_FILE,
    ...[ENEMIES_FOLDER, WEAPONS_FOLDER].flatMap((folder) =>
      readdirSync(join(CONTENT_DIR, folder)).map((name) => `${folder}/${name}`),
    ),
  ].map((path) => [path, readFileSync(join(CONTENT_DIR, path), 'utf8')]),
);

const CLIPS = { idle: 'Idle', walk: 'Walking', run: 'Sprint' };

describe('intakeDefinitions', () => {
  it('gives the player the model and its clips, changing nothing else in player.json', () => {
    const [write, ...more] = intakeDefinitions({
      id: 'heroine',
      kind: 'player',
      clips: CLIPS,
      files: FILES,
    });
    const player = playerDefinitionSchema.parse(JSON.parse(write.text));

    expect(more).toEqual([]);
    expect(write.path).toBe(PLAYER_FILE);
    expect(player).toEqual({ ...CONTENT.player, model: 'heroine', clips: CLIPS });
  });

  it('gives every type that uses a model its new clips', () => {
    const [type] = CONTENT.enemies;
    const users = CONTENT.enemies.filter(({ model }) => model === type.model);
    const writes = intakeDefinitions({ id: type.model, kind: 'enemy', clips: CLIPS, files: FILES });

    expect(writes).toHaveLength(users.length);
    for (const write of writes) {
      const definition = enemyDefinitionSchema.parse(JSON.parse(write.text));
      expect(definition.model).toBe(type.model);
      expect(definition.clips).toEqual(CLIPS);
    }
  });

  it('writes nothing when nothing changes, and keeps the bytes of a file it rewrites', () => {
    const player = JSON.parse(FILES[PLAYER_FILE]) as typeof CONTENT.player;

    expect(
      intakeDefinitions({
        id: player.model,
        kind: 'player',
        clips: player.clips ?? {},
        files: FILES,
      }),
    ).toEqual([]);
  });

  it('makes a new type from the first, with its own id, name, place and model', () => {
    const [write, ...more] = intakeDefinitions({
      id: 'big-brute',
      kind: 'enemy',
      clips: CLIPS,
      files: FILES,
    });
    const definition = enemyDefinitionSchema.parse(JSON.parse(write.text));
    const [first] = CONTENT.enemies;

    expect(more).toEqual([]);
    expect(write.path).toBe(`${ENEMIES_FOLDER}/big-brute.json`);
    expect(definition).toMatchObject({
      id: 'big-brute',
      label: 'Big brute',
      order: Math.max(...CONTENT.enemies.map(({ order }) => order)) + 1,
      model: 'big-brute',
      clips: CLIPS,
      tuning: first.tuning,
      hold: first.hold,
    });
    // The keys in the first type's file order, so a diff against it reads.
    const firstText = Object.values(FILES).find((text) => JSON.parse(text).id === first.id);
    expect(Object.keys(JSON.parse(write.text))).toEqual(Object.keys(JSON.parse(firstText ?? '{}')));
  });

  it('refuses an id that is no folder name, and a type that already has another model', () => {
    expect(() =>
      intakeDefinitions({ id: '../player', kind: 'enemy', clips: CLIPS, files: FILES }),
    ).toThrow('no folder name');

    const [first] = CONTENT.enemies;
    const taken = {
      ...FILES,
      [`${ENEMIES_FOLDER}/brute.json`]: JSON.stringify({ ...first, id: 'brute', model: 'other' }),
    };
    expect(() =>
      intakeDefinitions({ id: 'brute', kind: 'enemy', clips: CLIPS, files: taken }),
    ).toThrow('already called "brute"');
  });

  it('makes a new prop, fitted as told, and gives a prop already there a new fit', () => {
    const [made] = intakeDefinitions({
      id: 'stone-wall',
      kind: 'prop',
      clips: {},
      files: FILES,
      fit: 'tile',
    });

    expect(made.path).toBe(`${PROPS_FOLDER}/stone-wall.json`);
    expect(propDefinitionSchema.parse(JSON.parse(made.text))).toMatchObject({
      id: 'stone-wall',
      label: 'Stone wall',
      model: 'stone-wall',
      fit: 'tile',
    });

    const files = { ...FILES, [made.path]: made.text };
    expect(intakeDefinitions({ id: 'stone-wall', kind: 'prop', clips: {}, files })).toEqual([]);
    const [refitted] = intakeDefinitions({
      id: 'stone-wall',
      kind: 'prop',
      clips: {},
      files,
      fit: 'stretch',
    });
    expect(refitted.text).toBe(made.text.replace('"tile"', '"stretch"'));
  });

  it('makes a new weapon from what every weapon has of the first, with its own id, name and model', () => {
    const [first] = CONTENT.weapons;
    const { look, points, shot, cutFace, tuning, fire } = first;
    const [made, ...more] = intakeDefinitions({
      id: 'long-rifle',
      kind: 'weapon',
      clips: {},
      files: FILES,
    });
    const weapon = weaponDefinitionSchema.parse(JSON.parse(made.text));

    expect(more).toEqual([]);
    expect(made.path).toBe(`${WEAPONS_FOLDER}/long-rifle.json`);
    // None of the first one's own parts: not a second assault rifle, which no enemy may carry.
    expect(weapon).toEqual({
      id: 'long-rifle',
      label: 'Long rifle',
      notes: expect.stringContaining(first.label),
      look,
      model: 'long-rifle',
      points,
      shot,
      cutFace,
      tuning,
      fire,
    });
    // In the order the weapons' files have: its model after its look.
    expect(Object.keys(JSON.parse(made.text))).toEqual([
      'id',
      'label',
      'notes',
      'look',
      'model',
      'points',
      'shot',
      'cutFace',
      'tuning',
      'fire',
    ]);
    // Brought in again, it is already there: nothing to write.
    expect(
      intakeDefinitions({
        id: 'long-rifle',
        kind: 'weapon',
        clips: {},
        files: { ...FILES, [made.path]: made.text },
      }),
    ).toEqual([]);
  });

  it('gives a weapon already there the model, changing nothing else', () => {
    const [weapon] = CONTENT.weapons;
    const [write] = intakeDefinitions({ id: weapon.id, kind: 'weapon', clips: {}, files: FILES });

    expect(write.path).toBe(`${WEAPONS_FOLDER}/${weapon.id}.json`);
    expect(weaponDefinitionSchema.parse(JSON.parse(write.text))).toEqual({
      ...weapon,
      model: weapon.id,
    });
  });
});
