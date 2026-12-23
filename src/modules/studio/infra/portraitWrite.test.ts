import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '@/modules/game/infra/content';
import { PORTRAITS } from '@/modules/game/infra/portraits';
import { BUDGETS } from '@/modules/game/lib/budgets';
import { isWebp, portraitWrite } from '@/modules/studio/infra/portraitWrite';

/** The characters shipped, by id: whose portraits may be written. */
const CHARACTERS = CONTENT.characters.map(({ id }) => id);
const [ALICE, MOLTAR] = CONTENT.characters;

/** The letters of `text`, as bytes. */
const ascii = (text: string) => [...text].map((letter) => letter.charCodeAt(0));

/** A WebP `length` bytes long: its header, then nothing (all that is read of it). */
function webp(length = 64): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set(ascii('RIFF'));
  new DataView(bytes.buffer).setUint32(4, length - 8, true);
  bytes.set(ascii('WEBPVP8L'), 8);
  return bytes;
}

/** What Safari gives when asked for a WebP: a PNG. */
const PNG = new Uint8Array([
  0x89,
  ...ascii('PNG'),
  0x0d,
  0x0a,
  0x1a,
  0x0a,
  0,
  0,
  0,
  13,
  ...ascii('IHDR'),
]);

describe('isWebp', () => {
  it('knows a WebP from a PNG, and from too little to tell', () => {
    expect(isWebp(webp())).toBe(true);
    expect(isWebp(PNG)).toBe(false);
    expect(isWebp(webp().subarray(0, 11))).toBe(false);
  });
});

describe('portraitWrite', () => {
  it('writes a character’s portrait to the file named for his id, and nowhere else', () => {
    const bytes = webp();

    expect(portraitWrite({ id: MOLTAR.id, bytes, characters: CHARACTERS })).toEqual({
      ok: true,
      path: `src/modules/game/assets/portraits/${MOLTAR.id}.webp`,
      bytes,
    });
    expect(portraitWrite({ id: ALICE.id, bytes, characters: CHARACTERS })).toMatchObject({
      ok: true,
      path: `src/modules/game/assets/portraits/${ALICE.id}.webp`,
    });
  });

  it('writes where the game finds the portraits', () => {
    const written = portraitWrite({ id: MOLTAR.id, bytes: webp(), characters: CHARACTERS });

    expect(PORTRAITS[MOLTAR.id]).toBeDefined();
    expect(written.ok && existsSync(written.path)).toBe(true);
  });

  it('refuses an enemy’s id, a made-up one, and one that would leave the folder', () => {
    const [enemy] = CONTENT.enemies;

    for (const id of [
      enemy.id,
      'nobody',
      `../${MOLTAR.id}`,
      `${MOLTAR.id}/../..`,
      '',
      MOLTAR.id.toUpperCase(),
    ]) {
      expect(portraitWrite({ id, bytes: webp(), characters: CHARACTERS })).toEqual({
        ok: false,
        status: 404,
        problem: 'not_character',
      });
    }
  });

  it('refuses what is not a WebP: the PNG Safari makes', () => {
    expect(portraitWrite({ id: MOLTAR.id, bytes: PNG, characters: CHARACTERS })).toEqual({
      ok: false,
      status: 400,
      problem: 'not_webp',
    });
  });

  it('refuses a picture over the portrait’s budget, and takes one at it', () => {
    expect(
      portraitWrite({ id: MOLTAR.id, bytes: webp(BUDGETS.portrait + 1), characters: CHARACTERS }),
    ).toEqual({ ok: false, status: 400, problem: 'over_budget' });
    expect(
      portraitWrite({ id: MOLTAR.id, bytes: webp(BUDGETS.portrait), characters: CHARACTERS }).ok,
    ).toBe(true);
  });
});
