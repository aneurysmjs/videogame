// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { loadPhysics } from '@/modules/game/engine/physicsWorld';
import { CONTENT } from '@/modules/game/infra/content';
import { playedLoadout } from '@/modules/game/lib/loadout';
import { readClientMessage } from '@/modules/game/lib/online/protocol';
import { botLoadouts, randomWalk } from './bots';
import { roomSetups } from './setups';
import { warmUp } from './warm';

describe('the bots', () => {
  it('carry between them every weapon anyone may, and fly every type of drone', () => {
    const loadouts = botLoadouts(CONTENT);
    const arsenals = CONTENT.characters.flatMap(({ arsenal }) => arsenal);

    expect(new Set(loadouts.flatMap(({ weapons }) => weapons))).toEqual(new Set(arsenals));
    expect(new Set(loadouts.flatMap(({ drones }) => drones))).toEqual(
      new Set(CONTENT.drones.map(({ id }) => id)),
    );
    for (const loadout of loadouts) {
      expect(playedLoadout(loadout, CONTENT).problems, JSON.stringify(loadout)).toEqual([]);
    }
  });

  it('send what the protocol reads, the same for the same seed, and use every key', () => {
    const walk = randomWalk(7);
    const again = randomWalk(7);
    const inputs = Array.from({ length: 3600 }, walk);

    expect(Array.from({ length: 3600 }, again)).toEqual(inputs);
    for (const input of inputs) {
      const read = readClientMessage(JSON.stringify({ t: 'input', ...input, at: 0 }));
      expect(read, JSON.stringify(input)).toMatchObject({ ok: true });
    }
    for (const key of ['jump', 'swap', 'reload', 'detonate'] as const) {
      expect(
        inputs.some((input) => input[key]),
        key,
      ).toBe(true);
    }
    expect(inputs.some(({ trigger }) => trigger.pressed)).toBe(true);
    expect(inputs.some(({ trigger }) => trigger.released)).toBe(true);
  });
});

describe('warming up', () => {
  it('steps the ticks asked for, turn by turn, and frees every world it made', async () => {
    const rapier = await loadPhysics();
    const freed = vi.spyOn(rapier.World.prototype, 'free');
    const matches = botLoadouts(CONTENT).length;
    const warmed = warmUp({ rapier, setups: roomSetups(CONTENT), content: CONTENT, ticks: 60 });

    expect(warmed.ticks).toBe(Math.ceil(60 / matches) * matches);
    expect(warmed.rssMb).toBeGreaterThan(0);
    expect(freed.mock.calls.length).toBeGreaterThanOrEqual(matches * 2);
    freed.mockRestore();
  });
});
