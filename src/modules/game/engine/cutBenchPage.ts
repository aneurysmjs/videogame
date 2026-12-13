import {
  BENCH_BODY,
  type CutBenchReport,
  loadBenchBody,
  runCutBench,
} from '@/modules/game/engine/cutBench';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import { characterModel } from '@/modules/game/infra/characterModels';

/**
 * The cut bench in a page (the workbench's Cuts tab), apart from `cutBench.ts` so that the Node
 * script, which reads the model from disk, never reaches the page's way of finding it.
 */

/** A turn for the page between the bench's parts, so it is drawn and answers meanwhile. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * `BENCH_BODY`'s model from the page's store, cut as `pnpm bench:cuts` cuts it, with a turn for
 * the page between cuts. The heap is not measured (a browser does not say what it allocates).
 * Rejects when there is no such model, or it fails to load.
 */
export async function benchInPage(store: AssetStore): Promise<CutBenchReport> {
  const model = characterModel(BENCH_BODY);
  if (!model) {
    throw new Error(`No ${BENCH_BODY}/model.glb: nothing to time the cuts on.`);
  }

  const bytes = await store.hold(model.url);
  try {
    return await runCutBench({ body: await loadBenchBody(bytes, BENCH_BODY), pause: nextTask });
  } finally {
    store.release(model.url);
  }
}
