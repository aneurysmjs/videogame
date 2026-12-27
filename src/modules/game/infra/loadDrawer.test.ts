import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MakeDrawer } from '@/modules/game/engine/drawer';
import { loadDrawer } from '@/modules/game/infra/loadDrawer';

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

/** The device's main pointer is a finger, or a mouse. */
function pointer(coarse: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: coarse && query === '(pointer: coarse)',
  }));
}

beforeEach(() => {
  chunk.asked = [];
  chunk.made = [];
  pointer(false);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadDrawer', () => {
  // First, while nothing has asked for the chunk yet.
  it('gives nothing for today’s renderer, and fetches nothing', async () => {
    await expect(loadDrawer('classic')).resolves.toBeUndefined();

    expect(chunk.fetched).toBe(0);
  });

  it('gives nothing on a phone whatever is chosen, and fetches nothing', async () => {
    pointer(true);

    await expect(loadDrawer('webgpu')).resolves.toBeUndefined();
    await expect(loadDrawer('webgl2')).resolves.toBeUndefined();

    expect(chunk.fetched).toBe(0);
    expect(chunk.asked).toEqual([]);
  });

  it.each(['webgpu', 'webgl2'] as const)(
    'fetches the new renderer for %s, and asks it for that backend',
    async (choice) => {
      const drawer = await loadDrawer(choice);

      expect(chunk.asked).toEqual([choice]);
      expect(drawer).toBe(chunk.made[0]);
      expect(chunk.fetched).toBe(1);
    },
  );
});
