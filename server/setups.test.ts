// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import type { Content } from '@/modules/game/lib/content';
import { TEST_LEVEL_DEFINITION } from '@/modules/game/lib/fixtures';
import { defaultCharacter } from '@/modules/game/lib/loadout';
import { spawnsOf } from '@/modules/game/lib/online/spawns';
import { ROOM_SEATS, roomSetups } from './setups';

describe('roomSetups', () => {
  it('gives every shipped level a room of two, at the first character’s single-player speed', () => {
    const setups = roomSetups(CONTENT);

    expect(ROOM_SEATS).toBe(2);
    expect([...setups.keys()].sort()).toEqual(CONTENT.levels.map((level) => level.id).sort());
    for (const [id, setup] of setups) {
      const level = CONTENT.levels.find((each) => each.id === id);
      expect(setup.level, id).toBe(level);
      expect(setup.spawns, id).toEqual(spawnsOf(level!, 2));
      // Everyone plays the first character online (`defaultCharacter`), as she is shipped.
      expect(setup.speed, id).toBe(DEFAULT_TUNING.characters[defaultCharacter(CONTENT).id].speed);
    }
  });

  it('leaves out a level with no room for a second player', () => {
    const { x, z } = TEST_LEVEL_DEFINITION.spawn;
    // Four walls round the spawn, a metre out: every place tried is behind one.
    const walls = [
      { min: { x: x - 1.5, y: 0, z: z + 1 }, max: { x: x + 1.5, y: 3, z: z + 1.2 } },
      { min: { x: x - 1.5, y: 0, z: z - 1.2 }, max: { x: x + 1.5, y: 3, z: z - 1 } },
      { min: { x: x + 1, y: 0, z: z - 1.5 }, max: { x: x + 1.2, y: 3, z: z + 1.5 } },
      { min: { x: x - 1.2, y: 0, z: z - 1.5 }, max: { x: x - 1, y: 3, z: z + 1.5 } },
    ].map((box) => ({ ...box, kind: 'wall' as const, color: '#888888' }));
    const boxed = { ...TEST_LEVEL_DEFINITION, id: 'boxed', blocks: walls };
    const content: Content = { ...CONTENT, levels: [TEST_LEVEL_DEFINITION, boxed] };

    expect(spawnsOf(boxed, 2)).toHaveLength(1);
    expect([...roomSetups(content).keys()]).toEqual(['test-level']);
  });
});
