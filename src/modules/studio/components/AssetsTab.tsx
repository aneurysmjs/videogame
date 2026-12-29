import { CircleAlertIcon, InfoIcon, type LucideIcon, TriangleAlertIcon } from 'lucide-react';
import { type FC, useEffect, useId, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { MANIFEST } from '@/modules/game/infra/assetManifest';
import type { Manifest } from '@/modules/game/infra/assetManifest.schema';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import { type CharacterModel, characterModel } from '@/modules/game/infra/characterModels';
import { propModelUrl, weaponModelUrl } from '@/modules/game/infra/propModels';
import { SOUND_FILES } from '@/modules/game/infra/soundFiles';
import { surfaceModelUrl } from '@/modules/game/infra/surfaces';
import type { AssetProblem, ProblemLevel } from '@/modules/game/lib/assetChecks';
import { BUDGETS, type Budgets, MB } from '@/modules/game/lib/budgets';
import { clipLabel } from '@/modules/game/lib/character';
import type { Content } from '@/modules/game/lib/content';
import type { Dressing } from '@/modules/game/lib/surface';
import { ModelPreview } from '@/modules/studio/components/ModelPreview';
import {
  type StudioMessageKey,
  useStudioTranslation,
} from '@/modules/studio/hooks/useStudioTranslation';
import {
  type AssetRow,
  assetRows,
  type AssetUser,
  countProblems,
  type FirstDownload,
  firstDownload,
  type GameVideo,
  gameVideo,
} from '@/modules/studio/lib/assets';

interface AssetsTabProps {
  content: Content;
  /** The surfaces there are and what each level wears, as the workbench has them. */
  dressing?: Dressing;
  store: AssetStore;
  /** The manifest and budgets to show (the shipped ones unless given: a test passes its own). */
  manifest?: Manifest;
  budgets?: Budgets;
  /** The recordings to measure for the first download (file name → url). */
  sounds?: Record<string, string>;
}

/** Bytes as the tab shows them: megabytes, two decimals, in the player's language ("4.50 MB"). */
function useMegabytes(): (bytes: number) => string {
  const { t } = useStudioTranslation();

  return (bytes) => t('workbench.assets.megabytes', { size: (bytes / MB).toFixed(2) });
}

const KINDS: Record<AssetRow['entry']['kind'], StudioMessageKey> = {
  player: 'workbench.assets.kind.player',
  enemy: 'workbench.assets.kind.enemy',
  prop: 'workbench.assets.kind.prop',
  weapon: 'workbench.assets.kind.weapon',
  clip: 'workbench.assets.kind.clip',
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
  dressing,
  store,
  manifest = MANIFEST,
  budgets = BUDGETS,
  sounds = SOUND_FILES,
}) => {
  const { t } = useStudioTranslation();
  const rows = useMemo(
    () => assetRows(manifest, { content, budgets, dressing }),
    [manifest, content, budgets, dressing],
  );
  const video = useMemo(
    () => gameVideo(rows, { content, budgets, dressing }),
    [rows, content, budgets, dressing],
  );
  const [picked, setPicked] = useState<string | null>(rows[0]?.path ?? null);
  const row = rows.find(({ path }) => path === picked) ?? null;
  const soundBytes = useSoundBytes(store, sounds);
  const download = firstDownload(manifest, { sounds: soundBytes, budgets });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <DownloadBar download={download} className="border-b px-4 py-3" />
      <GameVideoLine video={video} content={content} className="border-b px-4 py-2" />
      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(280px,2fr)_3fr]">
        <section
          aria-label={t('workbench.assets.files')}
          className="min-h-0 overflow-y-auto border-r"
        >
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
        <section aria-label={t('workbench.assets.file')} className="min-h-0 overflow-y-auto">
          {row ? (
            <FileDetail key={row.path} row={row} store={store} budgets={budgets} />
          ) : (
            <p className="p-6 text-sm text-muted-foreground">{t('workbench.assets.no_files')}</p>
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
  const { t } = useStudioTranslation();
  const megabytes = useMegabytes();
  const labelId = useId();
  const of = { total: megabytes(total), budget: megabytes(budget) };
  const share = Math.min(1, total / budget);
  const over = total > budget;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span id={labelId} className="font-medium">
          {t('workbench.assets.first_download', of)}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {t('workbench.assets.download_split', {
            characters: megabytes(characters),
            sounds: sounds === null ? t('workbench.assets.measuring') : megabytes(sounds),
          })}
        </span>
      </div>
      <meter
        aria-labelledby={labelId}
        min={0}
        max={budget}
        value={total}
        aria-valuetext={t('workbench.assets.download_of', of)}
        className="sr-only"
      />
      {/* The meter, drawn: a native one cannot be styled the same in every browser. */}
      <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
        <div
          className={cn('h-full rounded-full', over ? 'bg-destructive' : 'bg-primary')}
          style={{ width: `${share * 100}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground">{t('workbench.assets.download_line')}</p>
    </div>
  );
};

interface GameVideoLineProps {
  video: GameVideo;
  /** For the names of the heaviest game's level and character. */
  content: Content;
  className?: string;
}

/**
 * What the heaviest game's models take on the graphics card, against what a game may hold: the
 * line `pnpm assets` prints, and the test holds (`gameOverBudget`).
 */
const GameVideoLine: FC<GameVideoLineProps> = ({ video, content, className }) => {
  const { t } = useStudioTranslation();
  const megabytes = useMegabytes();
  const { heaviest, budget } = video;
  if (!heaviest) {
    return null;
  }

  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <p className={cn('text-sm font-medium', heaviest.video > budget && 'text-destructive')}>
        {t('workbench.assets.game_video', {
          total: megabytes(heaviest.video),
          budget: megabytes(budget),
          level: content.levels.find(({ id }) => id === heaviest.level)?.name ?? heaviest.level,
          character:
            content.characters.find(({ id }) => id === heaviest.character)?.label ??
            heaviest.character,
          files: heaviest.files.length,
        })}
      </p>
      <p className="text-xs text-muted-foreground">{t('workbench.assets.game_video_line')}</p>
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
  const { t } = useStudioTranslation();
  const megabytes = useMegabytes();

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
          {errors > 0 && (
            <Badge variant="destructive">{t('workbench.assets.errors', { count: errors })}</Badge>
          )}
          {warnings > 0 && (
            <Badge variant="secondary">{t('workbench.assets.warnings', { count: warnings })}</Badge>
          )}
        </span>
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">
        {t(row.surface ? 'workbench.assets.kind.surface' : KINDS[row.entry.kind])} ·{' '}
        {megabytes(row.entry.bytes)}
        {row.entry.triangles > 0 &&
          ` · ${t('workbench.assets.triangle_count', { count: row.entry.triangles })}`}
      </span>
    </button>
  );
};

interface FileDetailProps {
  row: AssetRow;
  store: AssetStore;
  /** What its video memory is held against. */
  budgets: Budgets;
}

/**
 * What a row's preview shows: its character's model, or the prop or weapon alone; for a
 * surface, the square its maps are on.
 */
function modelOf({ entry, folder, surface }: AssetRow): CharacterModel | null {
  if (entry.kind !== 'prop' && entry.kind !== 'weapon') {
    return characterModel(folder);
  }
  const still = entry.kind === 'prop' ? propModelUrl(folder) : weaponModelUrl(folder);
  const url = surface ? surfaceModelUrl(folder) : still;
  return url === null ? null : { url, animations: {} };
}

/** A file picked: its character's model and clips, the file's facts, and every check. */
const FileDetail: FC<FileDetailProps> = ({ row, store, budgets }) => {
  const model = useMemo(() => modelOf(row), [row]);
  const { t, i18n } = useStudioTranslation();
  const megabytes = useMegabytes();
  const { entry } = row;
  const inspection = entry.inspection;
  /** A whole number as the player's language writes it: "8,000". */
  const whole = (value: number) => value.toLocaleString(i18n.language);
  const userName = (user: AssetUser) =>
    user.kind === 'character' ? (user.label ?? t('workbench.the_player')) : user.label;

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
          <p className="text-sm text-muted-foreground">{t('workbench.assets.no_model')}</p>
        )}
        {entry.kind === 'clip' && (
          <p className="text-xs text-muted-foreground">
            {t('workbench.assets.watch_clip', { clip: clipLabel(row.name.split(': ')[1] ?? '') })}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-5">
        <Checks problems={row.problems} clip={entry.kind === 'clip'} />
        <section aria-labelledby={`${row.path}-facts`} className="flex flex-col gap-2">
          <h3 id={`${row.path}-facts`} className="text-sm font-semibold">
            {t('workbench.assets.the_file')}
          </h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <Fact
              term={t('workbench.assets.used_by')}
              value={row.usedBy.map(userName).join(', ') || t('workbench.assets.nobody')}
            />
            <Fact term={t('workbench.assets.size')} value={megabytes(entry.bytes)} />
            {entry.kind !== 'clip' && (
              <>
                <Fact
                  term={t('workbench.assets.video')}
                  value={t('workbench.assets.video_of', {
                    size: megabytes(row.video),
                    budget: megabytes(budgets.video[entry.kind]),
                  })}
                />
                <Fact term={t('workbench.assets.triangles')} value={whole(entry.triangles)} />
                {inspection && (
                  <Fact term={t('workbench.assets.vertices')} value={whole(inspection.vertices)} />
                )}
                <Fact
                  term={t('workbench.assets.largest_texture')}
                  value={
                    entry.textureSide > 0
                      ? t('workbench.assets.pixels', { side: entry.textureSide })
                      : t('workbench.assets.no_texture')
                  }
                />
                {inspection && (
                  <Fact
                    term={t('workbench.assets.bones')}
                    value={String(inspection.bones.length)}
                  />
                )}
                {inspection && (
                  <Fact
                    term={t('workbench.assets.mesh')}
                    value={
                      inspection.openEdges === 0
                        ? t('workbench.assets.mesh_closed')
                        : t('workbench.assets.mesh_open', { count: inspection.openEdges })
                    }
                  />
                )}
              </>
            )}
            <Fact term={t('workbench.assets.source')} value={entry.source} />
            <Fact
              term={t('workbench.assets.licence')}
              value={entry.licence ?? t('workbench.assets.not_recorded')}
            />
          </dl>
        </section>
        <section aria-labelledby={`${row.path}-clips`} className="flex flex-col gap-2">
          <h3 id={`${row.path}-clips`} className="text-sm font-semibold">
            {t('workbench.assets.clips_in_it')}
          </h3>
          {inspection ? (
            <ul className="flex flex-col gap-0.5 text-sm">
              {inspection.clips.map((clip) => (
                <li key={clip.name} className="flex justify-between gap-2 tabular-nums">
                  <span>{clipLabel(clip.name)}</span>
                  <span className="text-muted-foreground">
                    {clip.duration.toFixed(2)} {t('units.s')}
                    {clip.travel > 0.25 &&
                      ` · ${t('workbench.assets.travels', { travel: clip.travel.toFixed(2) })}`}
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

const LEVEL_NAMES: Record<ProblemLevel, StudioMessageKey> = {
  error: 'workbench.assets.level.error',
  warning: 'workbench.assets.level.warning',
  note: 'workbench.assets.level.note',
};

interface ChecksProps {
  problems: readonly AssetProblem[];
  clip: boolean;
}

/**
 * What the checks say of a model, most serious first: what `pnpm asset:add` would print. Their
 * messages stay English (the scripts print them too); the words round them are translated.
 */
const Checks: FC<ChecksProps> = ({ problems, clip }) => {
  const headingId = useId();
  const { t } = useStudioTranslation();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="text-sm font-semibold">
        {t('workbench.assets.checks')}
      </h3>
      {clip ? (
        <p className="text-sm text-muted-foreground">{t('workbench.assets.clip_not_checked')}</p>
      ) : problems.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('workbench.assets.all_clear')}</p>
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
                  <span className="sr-only">{t(LEVEL_NAMES[level])}: </span>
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
