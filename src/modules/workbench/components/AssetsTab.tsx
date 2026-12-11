import { CircleAlertIcon, InfoIcon, type LucideIcon, TriangleAlertIcon } from 'lucide-react';
import { type FC, useEffect, useId, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { ModelPreview } from '@/modules/game/components/ModelPreview';
import { MANIFEST } from '@/modules/game/infra/assetManifest';
import type { Manifest } from '@/modules/game/infra/assetManifest.schema';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import { characterModel } from '@/modules/game/infra/characterModels';
import { SOUND_FILES } from '@/modules/game/infra/soundFiles';
import type { AssetProblem, ProblemLevel } from '@/modules/game/lib/assetChecks';
import { BUDGETS, type Budgets, MB } from '@/modules/game/lib/budgets';
import { clipLabel } from '@/modules/game/lib/character';
import type { Content } from '@/modules/game/lib/content';
import {
  type AssetRow,
  assetRows,
  countProblems,
  type FirstDownload,
  firstDownload,
} from '@/modules/workbench/lib/assets';

interface AssetsTabProps {
  content: Content;
  store: AssetStore;
  /** The manifest and budgets to show (the shipped ones unless given: a test passes its own). */
  manifest?: Manifest;
  budgets?: Budgets;
  /** The recordings to measure for the first download (file name → url). */
  sounds?: Record<string, string>;
}

function megabytes(bytes: number): string {
  return `${(bytes / MB).toFixed(2)} MB`;
}

const KINDS: Record<AssetRow['entry']['kind'], string> = {
  player: 'Player',
  enemy: 'Enemy',
  clip: 'Clip',
};

/**
 * The bytes of every recording in `sounds`, fetched through the page's store (the browser has
 * them cached once the game has played), or `null` until they are all in, and if one fails.
 */
function useSoundBytes(store: AssetStore, sounds: Record<string, string>): number | null {
  const [bytes, setBytes] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const urls = Object.values(sounds);

    Promise.all(
      urls.map((url) =>
        store
          .hold(url)
          .then((data) => data.byteLength)
          .finally(() => store.release(url)),
      ),
    ).then(
      (sizes) => !cancelled && setBytes(sizes.reduce((sum, size) => sum + size, 0)),
      () => !cancelled && setBytes(null),
    );

    return () => {
      cancelled = true;
    };
  }, [store, sounds]);

  return bytes;
}

/**
 * The Assets tab: every character file in the manifest, what it costs and what the checks say of
 * it (`checkModel`, on what was read of the file when it came in, with the clips the definitions
 * give now). Picking one shows its model, its clips, its facts and every check. Over it, how much
 * of the first download all of `assets/` comes to.
 */
export const AssetsTab: FC<AssetsTabProps> = ({
  content,
  store,
  manifest = MANIFEST,
  budgets = BUDGETS,
  sounds = SOUND_FILES,
}) => {
  const rows = useMemo(
    () => assetRows(manifest, { content, budgets }),
    [manifest, content, budgets],
  );
  const [picked, setPicked] = useState<string | null>(rows[0]?.path ?? null);
  const row = rows.find(({ path }) => path === picked) ?? null;
  const soundBytes = useSoundBytes(store, sounds);
  const download = firstDownload(manifest, { sounds: soundBytes, budgets });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <DownloadBar download={download} className="border-b px-4 py-3" />
      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(280px,2fr)_3fr]">
        <section aria-label="Files" className="min-h-0 overflow-y-auto border-r">
          <ul className="flex flex-col">
            {rows.map((each) => (
              <li key={each.path}>
                <FileButton
                  row={each}
                  picked={each.path === picked}
                  onPick={() => setPicked(each.path)}
                />
              </li>
            ))}
          </ul>
        </section>
        <section aria-label="File" className="min-h-0 overflow-y-auto">
          {row ? (
            <FileDetail key={row.path} row={row} store={store} />
          ) : (
            <p className="p-6 text-sm text-muted-foreground">
              No character files yet: bring one in with pnpm asset:add.
            </p>
          )}
        </section>
      </div>
    </div>
  );
};

interface DownloadBarProps {
  download: FirstDownload;
  className?: string;
}

/** How much of the first download `assets/` comes to, as a bar against its budget. */
const DownloadBar: FC<DownloadBarProps> = ({ download, className }) => {
  const { characters, sounds, total, budget } = download;
  const labelId = useId();
  const share = Math.min(1, total / budget);
  const over = total > budget;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span id={labelId} className="font-medium">
          First download: {megabytes(total)} of {megabytes(budget)}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">
          Characters {megabytes(characters)} · sounds{' '}
          {sounds === null ? 'being measured…' : megabytes(sounds)}
        </span>
      </div>
      <meter
        aria-labelledby={labelId}
        min={0}
        max={budget}
        value={total}
        aria-valuetext={`${megabytes(total)} of ${megabytes(budget)}`}
        className="sr-only"
      />
      {/* The meter, drawn: a native one cannot be styled the same in every browser. */}
      <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
        <div
          className={cn('h-full rounded-full', over ? 'bg-destructive' : 'bg-primary')}
          style={{ width: `${share * 100}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        What a new player downloads of assets/ besides the code (the code comes on top). The same
        total as pnpm assets.
      </p>
    </div>
  );
};

interface FileButtonProps {
  row: AssetRow;
  picked: boolean;
  onPick: () => void;
}

/** A file in the list: its name, kind, size and triangles, and how many problems it has. */
const FileButton: FC<FileButtonProps> = ({ row, picked, onPick }) => {
  const { errors, warnings } = countProblems(row.problems);

  return (
    <button
      type="button"
      aria-pressed={picked}
      onClick={onPick}
      className={cn(
        'flex w-full flex-col gap-1 border-b px-4 py-2.5 text-left text-sm outline-none hover:bg-muted/60 focus-visible:bg-muted',
        picked && 'bg-muted',
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="font-medium">{row.name}</span>
        <span className="flex gap-1">
          {errors > 0 && <Badge variant="destructive">{plural(errors, 'error')}</Badge>}
          {warnings > 0 && <Badge variant="secondary">{plural(warnings, 'warning')}</Badge>}
        </span>
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">
        {KINDS[row.entry.kind]} · {megabytes(row.entry.bytes)}
        {row.entry.triangles > 0 && ` · ${row.entry.triangles.toLocaleString('en')} triangles`}
      </span>
    </button>
  );
};

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

interface FileDetailProps {
  row: AssetRow;
  store: AssetStore;
}

/** A file picked: its character's model and clips, the file's facts, and every check. */
const FileDetail: FC<FileDetailProps> = ({ row, store }) => {
  const model = useMemo(() => characterModel(row.folder), [row.folder]);
  const { entry } = row;
  const inspection = entry.inspection;

  return (
    <div className="grid gap-6 p-4 lg:grid-cols-2">
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="text-base font-semibold">{row.name}</h2>
          <p className="text-xs break-all text-muted-foreground">assets/{row.path}</p>
        </div>
        {model ? (
          <ModelPreview model={model} store={store} turn={0} />
        ) : (
          <p className="text-sm text-muted-foreground">Its character has no model.glb.</p>
        )}
        {entry.kind === 'clip' && (
          <p className="text-xs text-muted-foreground">
            Pick “{clipLabel(row.name.split(': ')[1] ?? '')}” in the Animation list to watch it on
            its character.
          </p>
        )}
      </div>
      <div className="flex flex-col gap-5">
        <Checks problems={row.problems} clip={entry.kind === 'clip'} />
        <section aria-labelledby={`${row.path}-facts`} className="flex flex-col gap-2">
          <h3 id={`${row.path}-facts`} className="text-sm font-semibold">
            The file
          </h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <Fact term="Used by" value={row.usedBy.join(', ') || 'Nobody yet'} />
            <Fact term="Size" value={megabytes(entry.bytes)} />
            {entry.kind !== 'clip' && (
              <>
                <Fact term="Triangles" value={entry.triangles.toLocaleString('en')} />
                {inspection && (
                  <Fact term="Vertices" value={inspection.vertices.toLocaleString('en')} />
                )}
                <Fact
                  term="Largest texture"
                  value={entry.textureSide > 0 ? `${entry.textureSide} px` : 'None'}
                />
                {inspection && <Fact term="Bones" value={String(inspection.bones.length)} />}
                {inspection && (
                  <Fact
                    term="Mesh"
                    value={
                      inspection.openEdges === 0
                        ? 'Closed'
                        : `Open: ${inspection.openEdges} edges with nothing on one side`
                    }
                  />
                )}
              </>
            )}
            <Fact term="Source" value={entry.source} />
            <Fact term="Licence" value={entry.licence ?? 'Not recorded yet'} />
          </dl>
        </section>
        <section aria-labelledby={`${row.path}-clips`} className="flex flex-col gap-2">
          <h3 id={`${row.path}-clips`} className="text-sm font-semibold">
            Clips in it
          </h3>
          {inspection ? (
            <ul className="flex flex-col gap-0.5 text-sm">
              {inspection.clips.map((clip) => (
                <li key={clip.name} className="flex justify-between gap-2 tabular-nums">
                  <span>{clipLabel(clip.name)}</span>
                  <span className="text-muted-foreground">
                    {clip.duration.toFixed(2)} s
                    {clip.travel > 0.25 && ` · travels ${clip.travel.toFixed(2)} of its height`}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm">{entry.clips.map(clipLabel).join(', ')}</p>
          )}
        </section>
      </div>
    </div>
  );
};

interface FactProps {
  term: string;
  value: string;
}

const Fact: FC<FactProps> = ({ term, value }) => (
  <>
    <dt className="text-muted-foreground">{term}</dt>
    <dd className="tabular-nums">{value}</dd>
  </>
);

const LEVEL_ICONS: Record<ProblemLevel, LucideIcon> = {
  error: CircleAlertIcon,
  warning: TriangleAlertIcon,
  note: InfoIcon,
};

const LEVEL_NAMES: Record<ProblemLevel, string> = {
  error: 'Error',
  warning: 'Warning',
  note: 'Note',
};

interface ChecksProps {
  problems: readonly AssetProblem[];
  clip: boolean;
}

/** What the checks say of a model, most serious first: what `pnpm asset:add` would print. */
const Checks: FC<ChecksProps> = ({ problems, clip }) => {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="text-sm font-semibold">
        Checks
      </h3>
      {clip ? (
        <p className="text-sm text-muted-foreground">
          A clip in a file of its own: only its character’s model is checked.
        </p>
      ) : problems.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing to say: the game can use it as it is.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {problems.map(({ level, message }) => {
            const Icon = LEVEL_ICONS[level];

            return (
              <li key={message} className="flex gap-2 text-sm">
                <Icon
                  className={cn(
                    'mt-0.5 size-4 shrink-0',
                    level === 'error'
                      ? 'text-destructive'
                      : level === 'warning'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-muted-foreground',
                  )}
                />
                <span>
                  <span className="sr-only">{LEVEL_NAMES[level]}: </span>
                  {message}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
