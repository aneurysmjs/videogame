import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CHARACTERS_FOLDER,
  ENEMIES_FOLDER,
  intakeDefinitions,
  modelKindOf,
  PROPS_FOLDER,
  WEAPONS_FOLDER,
} from '@/modules/game/infra/assetIntake';
import { CHARACTER_FILES, CONTENT } from '@/modules/game/infra/content';
import {
  characterDefinitionSchema,
  enemyDefinitionSchema,
  propDefinitionSchema,
  weaponDefinitionSchema,
} from '@/modules/game/infra/content.schema';
import { defaultCharacter } from '@/modules/game/lib/loadout';

const CONTENT_DIR = 'src/modules/game/content';

/** The definitions as they are on disk: path under `content/` → its text. */
const FILES: Record<string, string> = Object.fromEntries(
  [CHARACTERS_FOLDER, ENEMIES_FOLDER, WEAPONS_FOLDER]
    .flatMap((folder) => readdirSync(join(CONTENT_DIR, folder)).map((name) => `${folder}/${name}`))
    .map((path) => [path, readFileSync(join(CONTENT_DIR, path), 'utf8')]),
);

const CLIPS = { idle: 'Idle', walk: 'Walking', run: 'Sprint' };

/** The first character, as shipped, and her file under `content/`. */
const HER = defaultCharacter(CONTENT);
const HER_FILE = `${CHARACTERS_FOLDER}/${CHARACTER_FILES[HER.id]}.json`;

describe('intakeDefinitions', () => {
  it('gives every character drawn with a model its new clips, changing nothing else in her file', () => {
    const [write, ...more] = intakeDefinitions({
      id: HER.model,
      kind: 'character',
      clips: CLIPS,
      files: FILES,
    });
    const character = characterDefinitionSchema.parse(JSON.parse(write.text));

    expect(more).toEqual([]);
    expect(write.path).toBe(HER_FILE);
    expect(character).toEqual({ ...HER, clips: CLIPS });
  });

  it('makes a new character from the first, with her own id, name, place, model and clips', () => {
    const [write, ...more] = intakeDefinitions({
      id: 'heroine',
      kind: 'character',
      clips: CLIPS,
      files: FILES,
    });
    const definition = characterDefinitionSchema.parse(JSON.parse(write.text));

    expect(more).toEqual([]);
    expect(write.path).toBe(`${CHARACTERS_FOLDER}/heroine.json`);
    expect(definition).toEqual({
      ...HER,
      id: 'heroine',
      label: 'Heroine',
      order: Math.max(...CONTENT.characters.map(({ order }) => order)) + 1,
      notes: definition.notes,
      model: 'heroine',
      clips: CLIPS,
    });
    // The keys in the first character's file order, so a diff against it reads.
    expect(Object.keys(JSON.parse(write.text))).toEqual(Object.keys(JSON.parse(FILES[HER_FILE])));
  });

  it('refuses a new character with the id of one there is, drawn with another model', () => {
    const taken = {
      ...FILES,
      [`${CHARACTERS_FOLDER}/twin.json`]: JSON.stringify({ ...HER, id: 'twin', model: 'other' }),
    };

    expect(() =>
      intakeDefinitions({ id: 'twin', kind: 'character', clips: CLIPS, files: taken }),
    ).toThrow('already called "twin"');
  });

  it("holds a character's model to the player's budgets, and the rest to their own", () => {
    expect(modelKindOf('character')).toBe('player');
    expect(modelKindOf('enemy')).toBe('enemy');
    expect(modelKindOf('prop')).toBe('prop');
    expect(modelKindOf('weapon')).toBe('weapon');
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
    expect(
      intakeDefinitions({
        id: HER.model,
        kind: 'character',
        clips: HER.clips ?? {},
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
