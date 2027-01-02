// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import type { Content } from '@/modules/game/lib/content';
import { TEST_LEVEL_DEFINITION } from '@/modules/game/lib/fixtures';
import { placesOf } from '@/modules/game/lib/online/spawns';
import { ROOM_SEATS, roomSetups } from './setups';

describe('roomSetups', () => {
  it('gives every shipped level a room of two, on the shipped content and tuning', () => {
    const setups = roomSetups(CONTENT);

    expect(ROOM_SEATS).toBe(2);
    expect([...setups.keys()].sort()).toEqual(CONTENT.levels.map((level) => level.id).sort());
    for (const [id, setup] of setups) {
      expect(setup.level, id).toBe(id);
      expect(setup.content, id).toBe(CONTENT);
      expect(setup.tuning, id).toEqual(DEFAULT_TUNING);
    }
  });

  it('leaves out a level with no place for a second player', () => {
    // A floor two metres wide: one place in its middle.
    const filled = {
      ...TEST_LEVEL_DEFINITION,
      id: 'filled',
      halfExtent: 1,
      blocks: [],
      spawn: { x: 0, y: 0, z: 0 },
    };
    const content: Content = { ...CONTENT, levels: [TEST_LEVEL_DEFINITION, filled] };

    expect(placesOf(filled).length).toBeLessThan(ROOM_SEATS);
    expect([...roomSetups(content).keys()]).toEqual(['test-level']);
  });
});
