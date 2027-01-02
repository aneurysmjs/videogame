// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadPhysics, type RapierModule } from '@/modules/game/engine/physicsWorld';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
import { roomSetupOf } from '@/modules/game/lib/online/roomSetup';
import { createRoomWorlds } from './worlds';

const setup = roomSetupOf(TEST_CONTENT, 'test-level');
let rapier: RapierModule;

beforeAll(async () => {
  rapier = await loadPhysics();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a room’s physics worlds', () => {
  it('are one a seat, and a seat that starts afresh has a new one, the old one freed', () => {
    const freed = vi.spyOn(rapier.World.prototype, 'free');
    const worlds = createRoomWorlds(rapier, { setup, seats: 2 });
    const [first, second] = worlds.bodies;
    expect(first).not.toBe(second);

    worlds.renew(1);
    expect(worlds.bodies[0]).toBe(first);
    expect(worlds.bodies[1]).not.toBe(second);
    expect(freed).toHaveBeenCalledTimes(1);

    worlds.free();
    expect(freed).toHaveBeenCalledTimes(3);
  });

  it('are made on a level of the content alone', () => {
    expect(() =>
      createRoomWorlds(rapier, { setup: { ...setup, level: 'nowhere' }, seats: 2 }),
    ).toThrow('nowhere');
  });
});
