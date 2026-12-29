import { describe, expect, it, vi } from 'vitest';
import {
  CHARACTER_FILES,
  CONTENT,
  DEFAULT_TUNING,
  ENEMY_FILES,
} from '@/modules/game/infra/content';
import { readContent } from '@/modules/game/infra/content.schema';
import { LOOK_DEFINITION } from '@/modules/game/infra/look';
import { readLook } from '@/modules/game/infra/look.schema';
import { levelDressSchema } from '@/modules/game/infra/surfaces.schema';
import { LOOK_BEFORE } from '@/modules/game/lib/look';
import { NO_DRESSING, plainDress } from '@/modules/game/lib/surface';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  changeAddress,
  changeFile,
  exportChanges,
  type Post,
  saveChanges,
  savePortrait,
} from '@/modules/studio/infra/contentSave';
import { contentWrite } from '@/modules/studio/infra/contentWrite';
import {
  contentChanges,
  dressChanges,
  lookChanges,
  tunedContent,
} from '@/modules/studio/lib/contentDiff';
import { wear } from '@/modules/studio/lib/dressEditor';

const [FIRST, SECOND] = CONTENT.enemies;
const [HER] = CONTENT.characters;
/** Her file, from `content/`. */
const HER_FILE = `characters/${CHARACTER_FILES[HER.id]}.json`;

/**
 * The shipped settings with a value changed in the first character's, in the second type's, and in
 * the weapon it carries.
 */
const TUNING: Tuning = {
  ...DEFAULT_TUNING,
  characters: {
    ...DEFAULT_TUNING.characters,
    [HER.id]: { ...DEFAULT_TUNING.characters[HER.id], speed: HER.tuning.speed + 1 },
  },
  enemies: {
    ...DEFAULT_TUNING.enemies,
    [SECOND.id]: { ...DEFAULT_TUNING.enemies[SECOND.id], share: 0 },
  },
  weapons: {
    ...DEFAULT_TUNING.weapons,
    [SECOND.weapon]: {
      ...DEFAULT_TUNING.weapons[SECOND.weapon],
      speed: DEFAULT_TUNING.weapons[SECOND.weapon].speed + 1,
    },
  },
};
const CHANGES = contentChanges(CONTENT, tunedContent(CONTENT, TUNING));

describe('exporting and saving content', () => {
  it('knows the file each character is in, and puts her there', () => {
    expect(Object.keys(CHARACTER_FILES).sort()).toEqual(
      CONTENT.characters.map(({ id }) => id).sort(),
    );
    expect(changeFile({ kind: 'characters', id: HER.id, definition: HER })).toBe(HER_FILE);
  });

  it('puts the look in look.json, and exports it as that file reads it', () => {
    const [change] = lookChanges(LOOK_DEFINITION, LOOK_BEFORE);

    expect(changeFile(change)).toBe('look.json');
    const exported = JSON.parse(exportChanges([change]));
    expect(readLook(exported['look.json'])).toEqual({
      notes: LOOK_DEFINITION.notes,
      look: LOOK_BEFORE,
    });
  });

  it('knows the file each type of enemy is in', () => {
    expect(Object.keys(ENEMY_FILES).sort()).toEqual(CONTENT.enemies.map(({ id }) => id).sort());
    expect(changeFile({ kind: 'enemies', id: FIRST.id, definition: FIRST })).toBe(
      `enemies/${ENEMY_FILES[FIRST.id]}.json`,
    );
  });

  it('puts a weapon in the file named for its id', () => {
    const [weapon] = CONTENT.weapons;

    expect(changeFile({ kind: 'weapons', id: weapon.id, definition: weapon })).toBe(
      `weapons/${weapon.id}.json`,
    );
  });

  it('puts a level in the file named for its id', () => {
    const [level] = CONTENT.levels;

    expect(changeFile({ kind: 'levels', id: 'drawn', definition: { ...level, id: 'drawn' } })).toBe(
      'levels/drawn.json',
    );
  });

  it('puts what a level wears in the file named for the level, in dress/', () => {
    const [level] = CONTENT.levels;
    const [change, ...more] = dressChanges(
      NO_DRESSING,
      wear(NO_DRESSING, { level: level.id, wearer: 'floor', surface: 'worn-concrete' }),
    );

    expect(more).toEqual([]);
    expect(changeAddress(change)).toEqual({ kind: 'dress', name: level.id });
    expect(changeFile(change)).toBe(`dress/${level.id}.json`);
  });

  it('exports a dress by its file, as that file reads it', () => {
    const [level] = CONTENT.levels;
    const dress = { ...plainDress(level.id), floor: 'worn-concrete' };
    const changes = dressChanges(
      NO_DRESSING,
      wear(NO_DRESSING, { level: level.id, wearer: 'floor', surface: 'worn-concrete' }),
    );
    const exported = JSON.parse(exportChanges([...CHANGES, ...changes])) as Record<string, unknown>;

    // After the content's own files, as the editor lists them.
    expect(Object.keys(exported).at(-1)).toBe(`dress/${level.id}.json`);
    expect(Object.keys(exported)).toHaveLength(CHANGES.length + 1);
    expect(levelDressSchema.parse(exported[`dress/${level.id}.json`])).toEqual(dress);
  });

  it('saves a dress to an address the dev server writes', async () => {
    const [level] = CONTENT.levels;
    const changes = dressChanges(
      NO_DRESSING,
      wear(NO_DRESSING, { level: level.id, wearer: 'wall', surface: 'brick' }),
    );
    const post = vi.fn<Post>(async () => new Response('{}'));

    await saveChanges(changes, post);

    const [save] = JSON.parse(post.mock.calls[0][1].body as string);
    expect(save.address).toEqual({ kind: 'dress', name: level.id });
    expect(contentWrite({ address: save.address, body: save.definition, current: null })).toEqual({
      ok: true,
      path: `src/modules/game/content/dress/${level.id}.json`,
      text: expect.stringContaining('"wall": "brick"'),
    });
  });

  it('exports the definitions that changed, by file, and they read back as the tuned content', () => {
    const exported = JSON.parse(exportChanges(CHANGES)) as Record<string, unknown>;

    expect(Object.keys(exported)).toEqual([
      HER_FILE,
      `enemies/${ENEMY_FILES[SECOND.id]}.json`,
      `weapons/${SECOND.weapon}.json`,
    ]);
    // The files as they would be with the export pasted in: the content the editor plays.
    const enemies = Object.fromEntries(
      CONTENT.enemies.map((definition) => {
        const file = `enemies/${ENEMY_FILES[definition.id]}.json`;
        return [file, exported[file] ?? definition];
      }),
    );
    expect(
      readContent({
        enemies,
        characters: Object.fromEntries(
          CONTENT.characters.map((definition) => {
            const file = `characters/${CHARACTER_FILES[definition.id]}.json`;
            return [file, exported[file] ?? definition];
          }),
        ),
        drones: Object.fromEntries(
          CONTENT.drones.map((drone) => {
            const file = `drones/${drone.id}.json`;
            return [file, exported[file] ?? drone];
          }),
        ),
        squad: exported['squad.json'] ?? CONTENT.squad,
        camera: CONTENT.camera,
        sounds: CONTENT.sounds,
        weapons: Object.fromEntries(
          CONTENT.weapons.map((weapon) => {
            const file = `weapons/${weapon.id}.json`;
            return [file, exported[file] ?? weapon];
          }),
        ),
        props: Object.fromEntries(CONTENT.props.map((prop) => [`props/${prop.id}.json`, prop])),
        levels: Object.fromEntries(
          CONTENT.levels.map((level) => [`levels/${level.id}.json`, level]),
        ),
      }),
    ).toEqual(tunedContent(CONTENT, TUNING));
  });

  it('exports the defaults as nothing to change', () => {
    expect(JSON.parse(exportChanges(contentChanges(CONTENT, CONTENT)))).toEqual({});
  });

  it('saves every change in one request, each with its file', async () => {
    const post = vi.fn<Post>(async () => new Response('{}'));
    await saveChanges(CHANGES, post);

    expect(post).toHaveBeenCalledTimes(1);
    const [url, init] = post.mock.calls[0];
    expect(url).toBe('/__content');
    expect(JSON.parse(init.body as string)).toEqual([
      {
        address: { kind: 'characters', name: CHARACTER_FILES[HER.id] },
        definition: CHANGES[0].definition,
      },
      {
        address: { kind: 'enemies', name: ENEMY_FILES[SECOND.id] },
        definition: CHANGES[1].definition,
      },
      { address: { kind: 'weapons', name: SECOND.weapon }, definition: CHANGES[2].definition },
    ]);
  });

  it('says why the server refused', async () => {
    const post = vi.fn<Post>(async () =>
      Response.json({ error: 'Not a valid definition' }, { status: 400 }),
    );

    await expect(saveChanges(CHANGES, post)).rejects.toThrow(
      'Nothing was saved: Not a valid definition',
    );
  });

  it('saves a portrait in one request, its bytes as the body, and says where it went', async () => {
    const picture = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' });
    const path = `src/modules/game/assets/portraits/${HER.id}.webp`;
    const post = vi.fn<Post>(async () => Response.json({ path }));

    await expect(savePortrait(HER.id, picture, post)).resolves.toBe(path);
    expect(post).toHaveBeenCalledExactlyOnceWith(`/__content/portrait?character=${HER.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/webp' },
      body: picture,
    });
  });

  it('says why the server refused a portrait', async () => {
    const post = vi.fn<Post>(async () => Response.json({ error: 'not_webp' }, { status: 400 }));

    await expect(savePortrait(HER.id, new Blob([]), post)).rejects.toThrow('not_webp');
  });
});
