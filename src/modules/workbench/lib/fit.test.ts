import { describe, expect, it } from 'vitest';
import { TEST_CANNON, TEST_CONTENT, TEST_GUN, TEST_RIFLE } from '@/modules/game/lib/fixtures';
import { type TuningField, TUNING_FIELDS } from '@/modules/game/lib/tuning';
import { HOLD_FIELDS, WEAPON_FIELDS } from '@/modules/game/lib/weapon';
import {
  type CharacterDefinition,
  definitionOf,
  fitDefinition,
  fitFields,
  type FitKind,
  type FitSubject,
  fitValuesOf,
  fitWeapon,
  subjectKey,
  weaponChoiceOf,
  withDefinition,
  withWeapon,
} from '@/modules/workbench/lib/fit';

const WEAPONS = TEST_CONTENT.weapons;

const PLAYER: FitSubject = { kind: 'player' };
const RUNNER: FitSubject = { kind: 'enemy', id: 'enemyType2' };

/** Every character of the test content, with its kind. */
const CHARACTERS: [string, CharacterDefinition, FitKind][] = [
  ['the player', TEST_CONTENT.player, 'player'],
  ...TEST_CONTENT.enemies.map(
    (definition) =>
      [definition.label, definition, 'enemy'] as [string, CharacterDefinition, FitKind],
  ),
];

const keys = (fields: readonly { key: string }[]) => fields.map(({ key }) => key);

describe('fitFields', () => {
  it('takes the player’s look from her own rows, the walk backward’s stride included', () => {
    const { look, hold, weapon } = fitFields('player');

    expect(keys(look)).toEqual(['height', 'stride', 'runStride', 'backStride', 'turn']);
    expect(
      look.every((field) => (TUNING_FIELDS.character as readonly TuningField[]).includes(field)),
    ).toBe(true);
    expect(hold).toEqual(HOLD_FIELDS);
    expect(weapon).toEqual(WEAPON_FIELDS);
  });

  it('gives an enemy no walk backward of its own, and no say in how high it holds its weapon', () => {
    const { look, hold } = fitFields('enemy');

    expect(keys(look)).toEqual(['height', 'stride', 'runStride', 'turn']);
    expect(
      look.every((field) => (TUNING_FIELDS.enemies as readonly TuningField[]).includes(field)),
    ).toBe(true);
    expect(keys(hold)).toEqual(['side', 'forward']);
  });
});

describe('fitValuesOf and fitDefinition', () => {
  it.each(CHARACTERS)('give %s back as it was when nothing is changed', (_, definition, kind) => {
    const values = fitValuesOf(definition, kind, WEAPONS);
    expect(fitDefinition(definition, values)).toEqual(definition);
    // And the weapon it carries.
    const weapon = WEAPONS.find(({ id }) => id === definition.weapon);
    expect(weapon && fitWeapon(weapon, values.weapon)).toEqual(weapon);

    const clipped = { ...definition, clips: { idle: 'Idle', 'aim-run': 'Run_and_Shoot' } };
    expect(fitDefinition(clipped, fitValuesOf(clipped, kind, WEAPONS))).toEqual(clipped);
  });

  it('puts what the form holds into the definition, and keeps the rest as it was', () => {
    const { player } = TEST_CONTENT;
    const values = fitValuesOf(player, 'player', WEAPONS);
    const form = {
      look: { ...values.look, height: 1.9 },
      hold: { ...values.hold, side: 0.2 },
      weapon: { ...values.weapon, grip: 0.1, muzzle: 0.6 },
      clips: { ...values.clips, walk: 'Walking', 'aim-run': 'Run_and_Shoot' },
    };
    const fitted = fitDefinition(player, form);

    expect(fitted.tuning).toEqual({ ...player.tuning, height: 1.9 });
    expect(fitted.hold).toEqual({ ...player.hold, side: 0.2 });
    expect(fitted.weapon).toBe(player.weapon);
    expect(fitted.clips).toEqual({ walk: 'Walking', 'aim-run': 'Run_and_Shoot' });
    expect(fitted.model).toBe(player.model);
    // The weapon's points go into the weapon, its colours, shots and tuning kept.
    const weapon = fitWeapon(TEST_GUN, form.weapon);
    expect(weapon.points).toEqual({ ...TEST_GUN.points, grip: 0.1, muzzle: 0.6 });
    expect(weapon.look).toEqual(TEST_GUN.look);
    expect(weapon.shot).toBe(TEST_GUN.shot);
    expect(weapon.tuning).toBe(TEST_GUN.tuning);
  });

  it('carries another weapon by its id: one line of the definition, the weapon untouched', () => {
    const { player } = TEST_CONTENT;
    const values = fitValuesOf(player, 'player', WEAPONS);
    const fitted = fitDefinition(player, { ...values, weapon: weaponChoiceOf(TEST_RIFLE) });

    expect(fitted).toEqual({ ...player, weapon: TEST_RIFLE.id });
    expect(fitWeapon(TEST_RIFLE, weaponChoiceOf(TEST_RIFLE))).toEqual(TEST_RIFLE);
  });

  it('starts a definition naming a weapon there is not with the first there is', () => {
    const values = fitValuesOf({ ...TEST_CONTENT.player, weapon: 'bow' }, 'player', WEAPONS);

    expect(values.weapon).toEqual(weaponChoiceOf(WEAPONS[0]));
  });

  it('leaves out the clips when none is picked, so the game guesses from the names', () => {
    const definition = { ...TEST_CONTENT.player, clips: { walk: 'Walking' } };
    const values = fitValuesOf(definition, 'player', WEAPONS);

    expect(values.clips.walk).toBe('Walking');
    expect(values.clips.run).toBe('');

    const fitted = fitDefinition(definition, { ...values, clips: { ...values.clips, walk: '' } });
    expect('clips' in fitted).toBe(false);
  });
});

describe('the subject', () => {
  it('finds each character’s definition, and nothing for a type there is not', () => {
    expect(definitionOf(TEST_CONTENT, PLAYER)).toBe(TEST_CONTENT.player);
    expect(definitionOf(TEST_CONTENT, RUNNER)).toBe(TEST_CONTENT.enemies[1]);
    expect(definitionOf(TEST_CONTENT, { kind: 'enemy', id: 'ghost' })).toBeNull();
  });

  it('is kept under a key of its own', () => {
    expect(subjectKey(PLAYER)).toBe('player');
    expect(subjectKey(RUNNER)).toBe('enemies/enemyType2');
  });

  it('replaces only the weapon fitted', () => {
    const cannon = { ...TEST_CANNON, notes: 'fitted' };
    const content = withWeapon(TEST_CONTENT, cannon);

    expect(content.weapons.find(({ id }) => id === TEST_CANNON.id)).toBe(cannon);
    expect(content.weapons.filter(({ notes }) => notes === 'fitted')).toHaveLength(1);
    expect(content.enemies).toBe(TEST_CONTENT.enemies);
  });

  it('replaces only the definition fitted', () => {
    const player = { ...TEST_CONTENT.player, notes: 'fitted' };
    const withPlayer = withDefinition(TEST_CONTENT, { subject: PLAYER, definition: player });

    expect(withPlayer.player).toBe(player);
    expect(withPlayer.enemies).toBe(TEST_CONTENT.enemies);

    const runner = { ...TEST_CONTENT.enemies[1], notes: 'fitted' };
    const withRunner = withDefinition(TEST_CONTENT, { subject: RUNNER, definition: runner });

    expect(withRunner.enemies.map(({ notes }) => notes)).toEqual(['', 'fitted', '']);
    expect(withRunner.enemies[0]).toBe(TEST_CONTENT.enemies[0]);
    expect(withRunner.player).toBe(TEST_CONTENT.player);
  });
});
