import { describe, expect, it } from 'vitest';
import drones from '@/modules/game/content/drones.json';
import runner from '@/modules/game/content/enemies/runner.json';
import soldier from '@/modules/game/content/enemies/soldier.json';
import player from '@/modules/game/content/player.json';
import sounds from '@/modules/game/content/sounds.json';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import { type ContentFiles, readContent } from '@/modules/game/infra/content.schema';
import { SOUND_FILES } from '@/modules/game/infra/soundFiles';
import { tuningSchema } from '@/modules/game/infra/tuning.schema';
import { contentProblems, defaultTuning } from '@/modules/game/lib/content';
import { HOLD_FIELDS, WEAPON_FIELDS } from '@/modules/game/lib/weapon';

/** The shipped files, as the registry finds them, with `changes` made. */
function files(changes: Partial<ContentFiles> = {}): ContentFiles {
  return {
    enemies: { 'enemies/soldier.json': soldier, 'enemies/runner.json': runner },
    player,
    drones,
    sounds,
    ...changes,
  };
}

describe('the shipped content', () => {
  it('parses, every file of it', () => {
    expect(() => readContent(files())).not.toThrow();
    expect(CONTENT.enemies.length).toBeGreaterThan(0);
  });

  it('has nothing wrong with it the schema cannot see', () => {
    expect(contentProblems(CONTENT, Object.keys(SOUND_FILES))).toEqual([]);
  });

  it('gives a tuning the editor accepts', () => {
    expect(DEFAULT_TUNING).toEqual(defaultTuning(CONTENT));
    expect(tuningSchema.parse(DEFAULT_TUNING)).toEqual(DEFAULT_TUNING);
  });

  it('puts the types of enemy in their order, whatever their files are called', () => {
    const orders = CONTENT.enemies.map((type) => type.order);

    expect(orders).toEqual([...orders].sort((a, b) => a - b));
    expect(new Set(CONTENT.enemies.map((type) => type.id)).size).toBe(CONTENT.enemies.length);
  });
});

describe('readContent', () => {
  it('takes a new type of enemy from a file alone', () => {
    const brute = { ...soldier, id: 'brute', label: 'Brute', order: 3 };
    const content = readContent(
      files({ enemies: { ...files().enemies, 'enemies/brute.json': brute } }),
    );

    expect(content.enemies.map((type) => type.id)).toEqual(['enemyType1', 'enemyType2', 'brute']);
    expect(defaultTuning(content).enemies.brute).toEqual(soldier.tuning);
  });

  it('sorts the types by their order, not by their files', () => {
    const first = { ...runner, order: 0 };
    const content = readContent(files({ enemies: { 'a.json': soldier, 'z.json': first } }));

    expect(content.enemies.map((type) => type.id)).toEqual(['enemyType2', 'enemyType1']);
  });

  it('refuses two types with one id, or one place', () => {
    const twin = { ...soldier, order: 3 };
    const sharing = { ...soldier, id: 'brute' };

    expect(() => readContent(files({ enemies: { 'a.json': soldier, 'b.json': twin } }))).toThrow(
      /id "enemyType1"/,
    );
    expect(() => readContent(files({ enemies: { 'a.json': soldier, 'b.json': sharing } }))).toThrow(
      /order 1/,
    );
  });

  it('names the file and the setting that is wrong', () => {
    const fast = { ...soldier, tuning: { ...soldier.tuning, chaseSpeed: 99 } };
    const { boltSpeed: _speed, ...tuning } = soldier.tuning;
    const missing = { ...soldier, tuning };

    expect(() => readContent(files({ enemies: { 'enemies/fast.json': fast } }))).toThrow(
      /enemies\/fast\.json[\s\S]*chaseSpeed/,
    );
    expect(() => readContent(files({ enemies: { 'enemies/missing.json': missing } }))).toThrow(
      /boltSpeed/,
    );
  });

  it('refuses what is not a definition: a stray key, a colour that is not one, a missing sound', () => {
    const stray = { ...soldier, speed: 3 };
    const colour = { ...soldier, standIn: { ...soldier.standIn, body: 'red' } };
    const { jump: _jump, ...named } = sounds.named;

    expect(() => readContent(files({ enemies: { 'stray.json': stray } }))).toThrow(/speed/);
    expect(() => readContent(files({ enemies: { 'colour.json': colour } }))).toThrow(/#rrggbb/);
    expect(() => readContent(files({ sounds: { ...sounds, named } }))).toThrow(
      /sounds\.json[\s\S]*jump/,
    );
  });
});

describe('holds and weapons', () => {
  // The rows the workbench draws its sliders from: the files are held to the same ranges.
  it.each(HOLD_FIELDS)('hold the hold’s $key to its row', ({ key, min, max, step }) => {
    const at = (value: number) =>
      files({ player: { ...player, hold: { ...player.hold, [key]: value } } });

    expect(() => readContent(at(min))).not.toThrow();
    expect(() => readContent(at(max))).not.toThrow();
    expect(() => readContent(at(max + step))).toThrow(/hold/);
  });

  it.each(WEAPON_FIELDS)('hold the weapon’s $key to its row', ({ key, max, min, step }) => {
    const at = (value: number) =>
      files({ player: { ...player, weapon: { ...player.weapon, [key]: value } } });

    expect(() => readContent(at(max))).not.toThrow();
    expect(() => readContent(at(min - step))).toThrow(/weapon/);
  });
});
