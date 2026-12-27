import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MakeDrawer } from '@/modules/game/engine/drawer';
import { loadDrawer } from '@/modules/game/infra/loadDrawer';
import { QUALITIES } from '@/modules/game/lib/quality';

/** The new renderer's code stands in: the test sees whether it was fetched, and asked for what. */
const chunk = vi.hoisted(() => ({
  fetched: 0,
  asked: [] as string[],
  made: [] as unknown[],
}));
vi.mock('@/modules/game/engine/nodeDrawer', () => {
  chunk.fetched += 1;

  return {
    nodeDrawer: (backend: string): MakeDrawer => {
      chunk.asked.push(backend);
      const make: MakeDrawer = () => {
        throw new Error('never drawn with here');
      };
      chunk.made.push(make);

      return make;
    },
  };
});

beforeEach(() => {
  chunk.asked = [];
  chunk.made = [];
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadDrawer', () => {
  // First, while nothing has asked for the chunk yet.
  it('gives nothing for today’s renderer, and fetches nothing', async () => {
    await expect(loadDrawer('classic', QUALITIES.medium)).resolves.toBeUndefined();
    await expect(loadDrawer('classic', QUALITIES.high)).resolves.toBeUndefined();

    expect(chunk.fetched).toBe(0);
  });

  it('gives nothing on the low tier (a phone’s) whatever is chosen, and fetches nothing', async () => {
    await expect(loadDrawer('webgpu', QUALITIES.low)).resolves.toBeUndefined();
    await expect(loadDrawer('webgl2', QUALITIES.low)).resolves.toBeUndefined();

    expect(chunk.fetched).toBe(0);
    expect(chunk.asked).toEqual([]);
  });

  it('goes by the tier, not by the device: a finger’s device on the medium tier gets what it chose', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }));

    const drawer = await loadDrawer('webgl2', QUALITIES.medium);

    expect(chunk.asked).toEqual(['webgl2']);
    expect(drawer).toBe(chunk.made[0]);
  });

  it.each(['webgpu', 'webgl2'] as const)(
    'fetches the new renderer for %s, and asks it for that backend',
    async (choice) => {
      const drawer = await loadDrawer(choice, QUALITIES.high);

      expect(chunk.asked).toEqual([choice]);
      expect(drawer).toBe(chunk.made[0]);
    },
  );
});
