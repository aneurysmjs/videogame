import { describe, expect, it } from 'vitest';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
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
  subjectKey,
  withDefinition,
} from '@/modules/workbench/lib/fit';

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
    expect(keys(hold)).toEqual(['side', 'forward', 'length']);
  });
});

describe('fitValuesOf and fitDefinition', () => {
  it.each(CHARACTERS)('give %s back as it was when nothing is changed', (_, definition, kind) => {
    expect(fitDefinition(definition, fitValuesOf(definition, kind))).toEqual(definition);

    const clipped = { ...definition, clips: { idle: 'Idle', 'aim-run': 'Run_and_Shoot' } };
    expect(fitDefinition(clipped, fitValuesOf(clipped, kind))).toEqual(clipped);
  });

  it('puts what the form holds into the definition, and keeps the rest as it was', () => {
    const { player } = TEST_CONTENT;
    const values = fitValuesOf(player, 'player');
    const fitted = fitDefinition(player, {
      look: { ...values.look, height: 1.9 },
      hold: { ...values.hold, side: 0.2 },
      weapon: { ...values.weapon, grip: 0.1 },
      clips: { ...values.clips, walk: 'Walking', 'aim-run': 'Run_and_Shoot' },
    });

    expect(fitted.tuning).toEqual({ ...player.tuning, height: 1.9 });
    expect(fitted.hold).toEqual({ ...player.hold, side: 0.2 });
    expect(fitted.weapon).toEqual({ ...player.weapon, grip: 0.1 });
    expect(fitted.clips).toEqual({ walk: 'Walking', 'aim-run': 'Run_and_Shoot' });
    expect(fitted.shot).toBe(player.shot);
    expect(fitted.model).toBe(player.model);
  });

  it('leaves out the clips when none is picked, so the game guesses from the names', () => {
    const definition = { ...TEST_CONTENT.player, clips: { walk: 'Walking' } };
    const values = fitValuesOf(definition, 'player');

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
