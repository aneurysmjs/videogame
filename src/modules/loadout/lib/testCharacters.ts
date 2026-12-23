import type { CharacterDefinition, Content } from '@/modules/game/lib/content';
import {
  TEST_CONTENT,
  TEST_DRONE,
  TEST_GRENADE_LAUNCHER,
  TEST_GUN,
} from '@/modules/game/lib/fixtures';

/**
 * A second character for the character picker's tests, made only of fixture data: `TEST_CONTENT`
 * keeps one character, and the picker, its catalog, `startingCharacter` and the hook each need
 * two. Only tests import it.
 */

const [HER] = TEST_CONTENT.characters;

/**
 * Him: her body and arsenal, heavier and slower (125 health; 5.4 and 2.7 m/s, which Spanish and
 * Russian write with a comma), and his own loadout her gun and her grenade launcher, not hers.
 * Two drones fly with him (her four), two `TEST_DRONE`s in his own loadout. Tuned by his file
 * alone: `TEST_TUNING` has no settings for him.
 */
export const TEST_HIM: CharacterDefinition = {
  ...HER,
  id: 'test-him',
  label: 'Test him',
  order: HER.order + 1,
  tuning: { ...HER.tuning, health: 125, speed: 5.4, walkSpeed: 2.7 },
  carries: { ...HER.carries, drones: 2 },
  loadout: {
    weapons: [TEST_GUN.id, TEST_GRENADE_LAUNCHER.id],
    drones: [TEST_DRONE.id, TEST_DRONE.id],
  },
};

/** `TEST_CONTENT` with the two of them: her first, then him. */
export const TEST_TWO_CHARACTERS: Content = { ...TEST_CONTENT, characters: [HER, TEST_HIM] };
