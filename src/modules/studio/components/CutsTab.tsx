import { PlayIcon } from 'lucide-react';
import { type FC, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import { useStudioTranslation } from '@/modules/studio/hooks/useStudioTranslation';

/** Runs the cut bench on the page's store, and gives back its report's lines. */
export type RunCuts = (store: AssetStore) => Promise<string[]>;

/** Where the bench is: not run yet, running, its report, or why it failed. */
type BenchState =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'done'; lines: string[] }
  | { kind: 'failed'; message: string };

/** The bench, loaded on first use (three.js stays out of the page until then), in this page. */
async function runInPage(store: AssetStore): Promise<string[]> {
  const [{ cutBenchLines }, { benchInPage }] = await Promise.all([
    import('@/modules/game/engine/cutBench'),
    import('@/modules/game/engine/cutBenchPage'),
  ]);

  return cutBenchLines(await benchInPage(store));
}

interface CutsTabProps {
  /** The page's files: the model cut is fetched once, with the other tabs. */
  store: AssetStore;
  /** What runs the bench: `benchInPage` (`engine/cutBenchPage.ts`), unless a test gives its own. */
  run?: RunCuts;
}

/**
 * What the laser's cuts cost on this device, measured as `pnpm bench:cuts` measures them on a
 * computer (`engine/cutBench.ts`): a cut of a character and each of its stages, rays, posing,
 * and the slicer on more and more triangles. Opened on a phone, it times the phone on the very
 * same work. The report is the script's, in English, like the checks' reports.
 */
export const CutsTab: FC<CutsTabProps> = ({ store, run = runInPage }) => {
  const { t } = useStudioTranslation();
  const [state, setState] = useState<BenchState>({ kind: 'idle' });

  async function start() {
    setState({ kind: 'running' });
    try {
      setState({ kind: 'done', lines: await run(store) });
    } catch (error) {
      setState({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4">
      <p className="max-w-prose text-sm text-muted-foreground">{t('workbench.cuts.intro')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={start} disabled={state.kind === 'running'}>
          <PlayIcon />
          {t('workbench.cuts.run')}
        </Button>
        <p role="status" className="text-sm text-muted-foreground">
          {state.kind === 'running' && t('workbench.cuts.running')}
          {state.kind === 'failed' && t('workbench.cuts.failed', { message: state.message })}
        </p>
      </div>
      {state.kind === 'done' && (
        <pre
          aria-label={t('workbench.cuts.report')}
          className="rounded-lg bg-muted p-3 text-xs leading-relaxed break-words whitespace-pre-wrap"
        >
          {state.lines.join('\n')}
        </pre>
      )}
    </div>
  );
};
