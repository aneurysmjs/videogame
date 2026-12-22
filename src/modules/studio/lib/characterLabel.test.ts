import { describe, expect, it } from 'vitest';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
import { characterLabel } from '@/modules/studio/lib/characterLabel';

const [HER] = TEST_CONTENT.characters;
const SECOND = { ...HER, id: 'second', label: 'Second', order: HER.order + 1 };

describe('characterLabel', () => {
  it('names nobody while there is one character: the studio calls her the player', () => {
    expect(characterLabel(TEST_CONTENT, HER.id)).toBeNull();
  });

  it('names each by her label once there are two, and one there is not by her id', () => {
    const two = { characters: [HER, SECOND] };

    expect(characterLabel(two, HER.id)).toBe(HER.label);
    expect(characterLabel(two, SECOND.id)).toBe('Second');
    expect(characterLabel(two, 'nobody')).toBe('nobody');
  });
});
