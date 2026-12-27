import type { MakeDrawer } from '@/modules/game/engine/drawer';
import type { Quality } from '@/modules/game/lib/quality';
import type { RendererChoice } from '@/modules/game/lib/renderer';

/**
 * What makes the renderer `choice` names (`lib/renderer.ts`), for `createGame` and
 * `createOnlineGame` to be given, or nothing for today's, which the engine has in it. three.js's
 * new renderer is in a chunk of its own, fetched here and nowhere else, only when it is chosen.
 * Nor is it fetched for a quality that keeps today's renderer whatever is chosen (the low tier,
 * a phone's own: `Quality.classicOnly`).
 *
 * A file of its own, which only what offers a choice imports (the studio, and the online
 * match's page): the page a player opens never holds so much as the address of that chunk.
 */
export async function loadDrawer(
  choice: RendererChoice,
  quality: Quality,
): Promise<MakeDrawer | undefined> {
  if (choice === 'classic' || quality.classicOnly) {
    return undefined;
  }
  const { nodeDrawer } = await import('@/modules/game/engine/nodeDrawer');

  return nodeDrawer(choice);
}
