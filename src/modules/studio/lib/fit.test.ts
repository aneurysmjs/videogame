import { describe, expect, it } from 'vitest';
import {
  TEST_CANNON,
  TEST_CONTENT,
  TEST_GUN,
  TEST_LASER,
  TEST_LAUNCHER,
  TEST_RIFLE,
} from '@/modules/game/lib/fixtures';
import { type TuningField, TUNING_FIELDS } from '@/modules/game/lib/tuning';
import { HOLD_FIELDS, WEAPON_FIELDS } from '@/modules/game/lib/weapon';
import {
  carriedWeaponOf,
  definitionOf,
  fitDefinition,
  type FitDefinition,
  fitFields,
  type FitKind,
  type FitSubject,
  fitValuesOf,
  fitWeapon,
  ownHeldOf,
  shownBy,
  subjectKey,
  weaponChoiceOf,
  withDefinition,
  withWeapon,
} from '@/modules/studio/lib/fit';

const WEAPONS = TEST_CONTENT.weapons;

const [HER] = TEST_CONTENT.characters;
const PLAYER: FitSubject = { kind: 'character', id: HER.id };
const RUNNER: FitSubject = { kind: 'enemy', id: 'enemyType2' };

/** Every character of the test content, with its kind. */
const CHARACTERS: [string, FitDefinition, FitKind][] = [
  ['the player', HER, 'character'],
  ...TEST_CONTENT.enemies.map(
    (definition) => [definition.label, definition, 'enemy'] as [string, FitDefinition, FitKind],
  ),
];

const keys = (fields: readonly { key: string }[]) => fields.map(({ key }) => key);

describe('fitFields', () => {
  it('takes the player’s look from her own rows, the walk backward’s stride included', () => {
    const { look, hold, weapon } = fitFields('character');

    expect(keys(look)).toEqual(['height', 'stride', 'runStride', 'backStride', 'turn']);
    expect(
      look.every((field) => (TUNING_FIELDS.characters as readonly TuningField[]).includes(field)),
    ).toBe(true);
    expect(hold).toEqual(HOLD_FIELDS);
    expect(weapon).toEqual(WEAPON_FIELDS);
    expect(fitFields('character').ownHold).toEqual(HOLD_FIELDS);
  });

  it('gives an enemy no walk backward of its own, and no say in how high it holds its weapon', () => {
    const { look, hold } = fitFields('enemy');

    expect(keys(look)).toEqual(['height', 'stride', 'runStride', 'turn']);
    expect(
      look.every((field) => (TUNING_FIELDS.enemies as readonly TuningField[]).includes(field)),
    ).toBe(true);
    expect(keys(hold)).toEqual(['side', 'forward']);
    expect(fitFields('enemy').ownHold).toEqual([]);
  });
});

describe('fitValuesOf and fitDefinition', () => {
  it.each(CHARACTERS)('give %s back as it was when nothing is changed', (_, definition, kind) => {
    const values = fitValuesOf(definition, kind, WEAPONS);
    expect(fitDefinition(definition, values)).toEqual(definition);
    // And the weapon it carries.
    const weapon = WEAPONS.find(({ id }) => id === carriedWeaponOf(definition));
    expect(weapon && fitWeapon(weapon, values.weapon)).toEqual(weapon);

    const clipped = { ...definition, clips: { idle: 'Idle', 'aim-run': 'Run_and_Shoot' } };
    expect(fitDefinition(clipped, fitValuesOf(clipped, kind, WEAPONS))).toEqual(clipped);
  });

  it('puts what the form holds into the definition, and keeps the rest as it was', () => {
    const player = HER;
    const values = fitValuesOf(player, 'character', WEAPONS);
    const form = {
      look: { ...values.look, height: 1.9 },
      hold: { ...values.hold, side: 0.2 },
      weapon: { ...values.weapon, grip: 0.1, muzzle: 0.6 },
      clips: { ...values.clips, walk: 'Walking', 'aim-run': 'Run_and_Shoot' },
    };
    const fitted = fitDefinition(player, form);

    expect(fitted.tuning).toEqual({ ...player.tuning, height: 1.9 });
    expect(fitted.hold).toEqual({ ...player.hold, side: 0.2 });
    expect(fitted.arsenal).toBe(player.arsenal);
    expect(fitted.loadout).toEqual(player.loadout);
    expect(fitted.clips).toEqual({ walk: 'Walking', 'aim-run': 'Run_and_Shoot' });
    expect(fitted.model).toBe(player.model);
    // The weapon's points go into the weapon, its colours, shots and tuning kept.
    const weapon = fitWeapon(TEST_GUN, form.weapon);
    expect(weapon.points).toEqual({ ...TEST_GUN.points, grip: 0.1, muzzle: 0.6 });
    expect(weapon.look).toEqual(TEST_GUN.look);
    expect(weapon.shot).toBe(TEST_GUN.shot);
    expect(weapon.tuning).toBe(TEST_GUN.tuning);
  });

  it('carries another weapon by its id: one line of an enemy, the weapon untouched', () => {
    const [soldier] = TEST_CONTENT.enemies;
    const values = fitValuesOf(soldier, 'enemy', WEAPONS);
    const fitted = fitDefinition(soldier, { ...values, weapon: weaponChoiceOf(TEST_RIFLE) });

    expect(fitted).toEqual({ ...soldier, weapon: TEST_RIFLE.id });
    expect(fitWeapon(TEST_RIFLE, weaponChoiceOf(TEST_RIFLE))).toEqual(TEST_RIFLE);
  });

  it('gives her another weapon first, on key 1: one of her loadout trades places, another takes the first’s', () => {
    const player = HER;
    const values = fitValuesOf(player, 'character', WEAPONS);
    const swapped = fitDefinition(player, { ...values, weapon: weaponChoiceOf(TEST_LAUNCHER) });
    const lasered = fitDefinition(player, { ...values, weapon: weaponChoiceOf(TEST_LASER) });
    const rifled = fitDefinition(player, { ...values, weapon: weaponChoiceOf(TEST_RIFLE) });

    expect(player.loadout.weapons).toEqual([TEST_GUN.id, TEST_LAUNCHER.id]);
    expect(swapped.loadout.weapons).toEqual([TEST_LAUNCHER.id, TEST_GUN.id]);
    expect(swapped.arsenal).toBe(player.arsenal);
    // One of her arsenal she does not carry takes the first's place.
    expect(lasered.loadout.weapons).toEqual([TEST_LASER.id, TEST_LAUNCHER.id]);
    expect(lasered.arsenal).toBe(player.arsenal);
    // One not in her arsenal joins it.
    expect(rifled.loadout.weapons).toEqual([TEST_RIFLE.id, ...player.loadout.weapons.slice(1)]);
    expect(rifled.arsenal).toEqual([...player.arsenal, TEST_RIFLE.id]);
  });

  it('fits where she holds her weapon with a hold of its own, apart from her hold', () => {
    const player = HER;
    const values = fitValuesOf(player, 'character', WEAPONS);
    const shoulder = { side: 0.22, height: 1.6, forward: -0.02 };
    const fitted = fitDefinition(player, { ...values, ownHold: shoulder });

    expect(ownHeldOf(player)).toBe(TEST_LAUNCHER.id);
    expect(values.ownHold).toEqual(player.holds?.[TEST_LAUNCHER.id]);
    expect(fitted.holds).toEqual({ [TEST_LAUNCHER.id]: shoulder });
    expect(fitted.hold).toEqual(player.hold);
    // Nobody else has one, nor does she when she holds every weapon at her hold.
    expect(fitValuesOf(TEST_CONTENT.enemies[0], 'enemy', WEAPONS).ownHold).toBeUndefined();
    const { holds: _, ...unplaced } = player;
    expect(fitValuesOf(unplaced, 'character', WEAPONS).ownHold).toBeUndefined();
    expect(fitDefinition(unplaced, fitValuesOf(unplaced, 'character', WEAPONS))).toEqual(unplaced);
  });

  it('starts a definition naming a weapon there is not with the first there is', () => {
    const lost = { ...HER, loadout: { ...HER.loadout, weapons: ['bow'] } };
    const values = fitValuesOf(lost, 'character', WEAPONS);

    expect(values.weapon).toEqual(weaponChoiceOf(WEAPONS[0]));
  });

  it('leaves out the clips when none is picked, so the game guesses from the names', () => {
    const definition = { ...HER, clips: { walk: 'Walking' } };
    const values = fitValuesOf(definition, 'character', WEAPONS);

    expect(values.clips.walk).toBe('Walking');
    expect(values.clips.run).toBe('');

    const fitted = fitDefinition(definition, { ...values, clips: { ...values.clips, walk: '' } });
    expect('clips' in fitted).toBe(false);
  });
});

describe('shownBy', () => {
  const before = fitValuesOf(HER, 'character', WEAPONS);
  const after = (changes: Partial<typeof before>) => ({ ...before, ...changes });

  it('shows her weapon with a hold of its own when where she holds it moves', () => {
    const ownHold = { ...HER.hold, height: 1.6 };

    expect(shownBy({ before, after: after({ ownHold }) })).toBe('ownHeld');
  });

  it('shows the weapon she carries when its hold, its pick or its points move', () => {
    expect(shownBy({ before, after: after({ hold: { ...before.hold, side: 0.3 } }) })).toBe(
      'weapon',
    );
    expect(shownBy({ before, after: after({ weapon: weaponChoiceOf(TEST_RIFLE) }) })).toBe(
      'weapon',
    );
    expect(shownBy({ before, after: after({ weapon: { ...before.weapon, grip: 0.1 } }) })).toBe(
      'weapon',
    );
  });

  it('leaves whichever is shown for her look and her clips', () => {
    expect(shownBy({ before, after: before })).toBeNull();
    expect(shownBy({ before, after: after({ look: { ...before.look, height: 1.9 } }) })).toBeNull();
    expect(
      shownBy({ before, after: after({ clips: { ...before.clips, walk: 'Walking' } }) }),
    ).toBeNull();
  });
});

describe('the subject', () => {
  it('finds each character’s definition, and nothing for a type there is not', () => {
    expect(definitionOf(TEST_CONTENT, PLAYER)).toBe(HER);
    expect(definitionOf(TEST_CONTENT, RUNNER)).toBe(TEST_CONTENT.enemies[1]);
    expect(definitionOf(TEST_CONTENT, { kind: 'enemy', id: 'ghost' })).toBeNull();
    expect(definitionOf(TEST_CONTENT, { kind: 'character', id: 'ghost' })).toBeNull();
  });

  it('is kept under a key of its own', () => {
    expect(subjectKey(PLAYER)).toBe('characters/test-player');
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
    const player = { ...HER, notes: 'fitted' };
    const withPlayer = withDefinition(TEST_CONTENT, { subject: PLAYER, definition: player });

    expect(withPlayer.characters).toEqual([player]);
    expect(withPlayer.enemies).toBe(TEST_CONTENT.enemies);

    const runner = { ...TEST_CONTENT.enemies[1], notes: 'fitted' };
    const withRunner = withDefinition(TEST_CONTENT, { subject: RUNNER, definition: runner });

    expect(withRunner.enemies.map(({ notes }) => notes)).toEqual(['', 'fitted', '']);
    expect(withRunner.enemies[0]).toBe(TEST_CONTENT.enemies[0]);
    expect(withRunner.characters).toBe(TEST_CONTENT.characters);
  });
});
