import { zodResolver } from '@hookform/resolvers/zod';
import { DownloadIcon, PlayIcon, SquareIcon } from 'lucide-react';
import { type FC, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { type Control, Controller, useForm, useWatch } from 'react-hook-form';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { GAME_LEVEL } from '@/modules/game/infra/content';
import { MB } from '@/modules/game/lib/budgets';
import type { Content } from '@/modules/game/lib/content';
import { QUALITIES, QUALITY_TIERS, qualityOf, RENDER_SCALE } from '@/modules/game/lib/quality';
import { DEFAULT_RENDERER, fellBack, RENDERERS } from '@/modules/game/lib/renderer';
import type { Dressing } from '@/modules/game/lib/surface';
import type {
  BenchOutcome,
  BenchProgress,
  BenchRun,
  BenchRunParams,
} from '@/modules/studio/engine/benchRun';
import {
  type StudioMessageKey,
  useStudioTranslation,
} from '@/modules/studio/hooks/useStudioTranslation';
import { MAX_SEED, MIN_SEED } from '@/modules/studio/infra/arena.schema';
import {
  type BenchForm,
  benchSchema,
  type BenchSettings,
} from '@/modules/studio/infra/bench.schema';
import {
  BENCH_BUDGET,
  BENCH_CANVAS,
  BENCH_CANVASES,
  BENCH_LENGTHS,
  BENCH_SCENES,
  benchCanvas,
  type BenchLength,
  benchPlan,
  type BenchResult,
  type BenchScene,
  type BenchStage,
  type BudgetLine,
  canvasBox,
  type Spread,
  type StageSummary,
} from '@/modules/studio/lib/bench';
import { QUALITY_KEYS } from '@/modules/studio/lib/qualityText';
import { RENDERER_KEYS } from '@/modules/studio/lib/rendererText';

/** Starts a run: the runner's own (`engine/benchRun.ts`), unless a test gives its own. */
export type StartBench = (params: BenchRunParams) => Promise<BenchRun>;

/** The runner, loaded on first use: three.js and the engine stay out of the page until then. */
async function startInPage(params: BenchRunParams): Promise<BenchRun> {
  const { startBenchRun } = await import('@/modules/studio/engine/benchRun');

  return startBenchRun(params);
}

/** A saved frame as the tab shows it: where its picture is. */
interface ShownImage {
  stage: BenchStage;
  step: number;
  url: string;
}

/** A run's result as the tab shows it: its file to download, and its pictures. */
interface Shown {
  result: BenchResult;
  /** Its JSON as a file, and the name it is saved under. */
  file: string;
  name: string;
  images: ShownImage[];
}

/** Where the benchmark is: not run yet, running, its result, called off, or why it failed. */
type BenchState =
  | { kind: 'idle' }
  | { kind: 'running'; steps: number; progress: BenchProgress | null }
  | { kind: 'done'; shown: Shown }
  | { kind: 'stopped' }
  | { kind: 'failed'; message: string };

/** How wide the game is shown at the most, in CSS pixels: its canvas is as big as was picked. */
const SHOWN_WIDTH = 640;

const SCENE_KEYS: Record<BenchScene, StudioMessageKey> = {
  solo: 'workbench.bench.scene.solo',
  eight: 'workbench.bench.scene.eight',
};

const LENGTH_KEYS: Record<BenchLength, StudioMessageKey> = {
  full: 'workbench.bench.length.full',
  short: 'workbench.bench.length.short',
};

const STAGE_KEYS: Record<StageSummary['stage'], StudioMessageKey> = {
  warmup: 'workbench.bench.stage.warmup',
  patrol: 'workbench.bench.stage.patrol',
  firefight: 'workbench.bench.stage.firefight',
  heavy: 'workbench.bench.stage.heavy',
  aftermath: 'workbench.bench.stage.aftermath',
  overall: 'workbench.bench.stage.overall',
};

const STATUS_KEYS: Record<BenchProgress['phase'], StudioMessageKey> = {
  loading: 'workbench.bench.status.loading',
  settling: 'workbench.bench.status.settling',
  running: 'workbench.bench.status.running',
  ending: 'workbench.bench.status.ending',
};

/** The columns of the frame's work: a stage, then each part of its loop, and its copies. */
const WORK_KEYS: readonly StudioMessageKey[] = [
  'workbench.bench.col.stage',
  'workbench.bench.col.rules',
  'workbench.bench.col.views',
  'workbench.bench.col.submit',
  'workbench.bench.col.copies',
];

/** The table's columns, in order: a stage, its frames, then what they cost. */
const COLUMN_KEYS: readonly StudioMessageKey[] = [
  'workbench.bench.col.stage',
  'workbench.bench.col.frames',
  'workbench.bench.col.interval',
  'workbench.bench.col.cpu',
  'workbench.bench.col.parts',
  'workbench.bench.col.gpu',
  'workbench.bench.col.late',
  'workbench.bench.col.calls',
  'workbench.bench.col.shadow_calls',
  'workbench.bench.col.triangles',
];

const BUDGET_KEYS: Record<keyof typeof BENCH_BUDGET, StudioMessageKey> = {
  interval: 'workbench.bench.budget.interval',
  cpu: 'workbench.bench.budget.cpu',
  gpu: 'workbench.bench.budget.gpu',
  longest: 'workbench.bench.budget.longest',
};

/** Seconds as milliseconds, to a hundredth. */
function ms(seconds: number): string {
  return (seconds * 1000).toFixed(2);
}

/** Seconds as whole microseconds: what one kind of view costs is too little for milliseconds. */
function micros(seconds: number): string {
  return String(Math.round(seconds * 1e6));
}

/** Several numbers in one cell. */
function together(values: readonly (string | number)[]): string {
  return values.join(' · ');
}

/** A count in thousands, as the game's readout writes its triangles. */
function thousands(count: number): string {
  return count >= 10_000 ? `${Math.round(count / 1000)}k` : String(Math.round(count));
}

/** The level a run opens on: the game's own where the content has it, else its first. */
function startingLevel({ levels }: Pick<Content, 'levels'>): string {
  return (levels.find(({ id }) => id === GAME_LEVEL) ?? levels[0])?.id ?? '';
}

/** A run's result as shown: its JSON made a file, each saved frame given an address. */
function shownOf({ result, images }: BenchOutcome): Shown {
  const { scene, seed, page, summary } = result;
  const json = new Blob([JSON.stringify(result)], { type: 'application/json' });

  return {
    result,
    file: URL.createObjectURL(json),
    name: `bench-${scene}-${page.width}x${page.height}-seed${seed}-${summary.fingerprint}.json`,
    images: images.map(({ stage, step, blob }) => ({
      stage,
      step,
      url: URL.createObjectURL(blob),
    })),
  };
}

/** Let go of what `shownOf` made. */
function release({ file, images }: Shown) {
  URL.revokeObjectURL(file);
  for (const { url } of images) {
    URL.revokeObjectURL(url);
  }
}

interface BenchTabProps {
  /** What a run plays: the workbench's definitions, as they are now. */
  content: Content;
  /** What each level wears, as the workbench has it: what a run is drawn with. */
  dressing?: Dressing;
  /** What starts a run: the runner's own (`engine/benchRun.ts`), unless a test gives its own. */
  start?: StartBench;
}

/**
 * The combat benchmark (phase 0 of the rendering plan): the real game on a level, played by a
 * script through every weapon she carries, a frame for each step of the rules, so the same seed
 * draws the same frames every run (`lib/bench.ts`). It times the loop's three parts and the
 * GPU's own work stage by stage, holds them against the budget, and gives the run as a file.
 * With eight players, seven more play beside her, drawn by the game's own views.
 */
export const BenchTab: FC<BenchTabProps> = ({ content, dressing, start = startInPage }) => {
  const { t } = useStudioTranslation();
  const [state, setState] = useState<BenchState>({ kind: 'idle' });
  const containerRef = useRef<HTMLDivElement>(null);
  /** The run going on, to call off; and which one it is, so one called off tells nothing. */
  const running = useRef<BenchRun | null>(null);
  const session = useRef(0);
  const {
    control,
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<BenchForm, unknown, BenchSettings>({
    resolver: zodResolver(benchSchema),
    defaultValues: {
      scene: 'solo',
      level: startingLevel(content),
      canvas: BENCH_CANVAS,
      length: 'full',
      renderer: DEFAULT_RENDERER,
      // The medium tier whatever this browser's own is: a run is the same run for anyone.
      tier: QUALITIES.medium.tier,
      renderScale: '',
      // Off: the eight-player scene as every run before had it.
      guestLights: false,
      // Off: timing each view is work of its own, in every frame.
      viewTimes: false,
      seed: '7',
    },
  });
  const canvas = benchCanvas(useWatch({ control, name: 'canvas' }));
  const renderer = useWatch({ control, name: 'renderer' });
  const tier = useWatch({ control, name: 'tier' });
  const guestLightsId = useId();
  const viewTimesId = useId();
  const box = canvasBox(canvas, typeof window === 'undefined' ? 1 : window.devicePixelRatio);
  const scale = Math.min(1, SHOWN_WIDTH / box.width);
  const busy = state.kind === 'running';
  const shown = state.kind === 'done' ? state.shown : null;

  // Its file and its pictures are let go of with the result, and a run with the tab.
  useEffect(() => (shown ? () => release(shown) : undefined), [shown]);
  useEffect(
    () => () => {
      session.current += 1;
      running.current?.cancel();
    },
    [],
  );

  async function run(settings: BenchSettings) {
    const container = containerRef.current;
    if (!container || busy) {
      return;
    }
    const mine = ++session.current;
    const plan = benchPlan(BENCH_LENGTHS[settings.length]);
    setState({ kind: 'running', steps: plan.steps, progress: null });
    try {
      const started = await start({
        container,
        scene: settings.scene,
        level: settings.level,
        seed: settings.seed,
        plan,
        renderer: settings.renderer,
        quality: qualityOf(settings.tier, settings.renderScale),
        guestLights: settings.guestLights,
        viewTimes: settings.viewTimes,
        content,
        dressing,
        onProgress(progress) {
          if (session.current === mine) {
            setState({ kind: 'running', steps: plan.steps, progress });
          }
        },
      });
      if (session.current !== mine) {
        started.cancel();
        return;
      }
      running.current = started;
      const outcome = await started.done;
      if (session.current === mine) {
        setState(outcome ? { kind: 'done', shown: shownOf(outcome) } : { kind: 'stopped' });
      }
    } catch (error) {
      if (session.current === mine) {
        setState({
          kind: 'failed',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    } finally {
      if (session.current === mine) {
        running.current = null;
      }
    }
  }

  function stop() {
    session.current += 1;
    running.current?.cancel();
    running.current = null;
    setState({ kind: 'stopped' });
  }

  return (
    <div className="grid h-full min-h-0 grid-cols-1 md:grid-cols-[300px_1fr]">
      <form
        aria-label={t('workbench.bench.form')}
        className="flex min-h-0 flex-col gap-5 overflow-y-auto border-r p-4"
        // Made as the form is sent, not as it is drawn: `run` reads the refs.
        onSubmit={(event) => void handleSubmit(run)(event)}
      >
        <p className="text-sm text-muted-foreground">{t('workbench.bench.intro')}</p>
        <Choice
          name="scene"
          label={t('workbench.bench.scene')}
          description={t('workbench.bench.scene_line')}
          control={control}
          disabled={busy}
          options={BENCH_SCENES.map((scene) => ({ value: scene, label: t(SCENE_KEYS[scene]) }))}
        />
        <Controller
          name="guestLights"
          control={control}
          render={({ field }) => (
            <Field orientation="horizontal" className="items-start justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <FieldLabel htmlFor={guestLightsId}>{t('workbench.bench.guest_lights')}</FieldLabel>
                <FieldDescription className="text-xs">
                  {t('workbench.bench.guest_lights_line')}
                </FieldDescription>
              </div>
              <Switch
                id={guestLightsId}
                checked={field.value}
                disabled={busy}
                onCheckedChange={field.onChange}
              />
            </Field>
          )}
        />
        <Choice
          name="level"
          label={t('workbench.bench.level')}
          control={control}
          disabled={busy}
          options={content.levels.map(({ id, name }) => ({ value: id, label: name }))}
        />
        <Choice
          name="canvas"
          label={t('workbench.bench.canvas')}
          description={t('workbench.bench.canvas_line')}
          control={control}
          disabled={busy}
          options={BENCH_CANVASES.map(({ id, width, height }) => ({
            value: id,
            label: t('workbench.bench.canvas_size', { width, height }),
          }))}
        />
        <Choice
          name="length"
          label={t('workbench.bench.length')}
          control={control}
          disabled={busy}
          options={(Object.keys(BENCH_LENGTHS) as BenchLength[]).map((length) => ({
            value: length,
            label: t(LENGTH_KEYS[length]),
          }))}
        />
        <Choice
          name="renderer"
          label={t('workbench.bench.renderer')}
          description={t(RENDERER_KEYS[renderer].hint)}
          control={control}
          disabled={busy}
          options={RENDERERS.map((each) => ({
            value: each,
            label: t(RENDERER_KEYS[each].label),
          }))}
        />
        <Choice
          name="tier"
          label={t('workbench.bench.tier')}
          description={t(QUALITY_KEYS[tier].hint)}
          control={control}
          disabled={busy}
          options={QUALITY_TIERS.map((each) => ({
            value: each,
            label: t(QUALITY_KEYS[each].label),
          }))}
        />
        <Field data-invalid={errors.renderScale ? true : undefined} className="gap-1.5">
          <FieldLabel htmlFor="bench-render-scale">{t('workbench.bench.render_scale')}</FieldLabel>
          <Input
            id="bench-render-scale"
            inputMode="decimal"
            autoComplete="off"
            disabled={busy}
            aria-invalid={errors.renderScale ? true : undefined}
            {...register('renderScale')}
          />
          <FieldDescription className="text-xs">
            {t('workbench.bench.render_scale_line')}
          </FieldDescription>
          <FieldError
            errors={[
              errors.renderScale && {
                // The schema's message is a key; the range goes into it here.
                message: t(errors.renderScale.message as StudioMessageKey, {
                  min: RENDER_SCALE.min,
                  max: RENDER_SCALE.max,
                }),
              },
            ]}
          />
        </Field>
        <Field data-invalid={errors.seed ? true : undefined} className="gap-1.5">
          <FieldLabel htmlFor="bench-seed">{t('workbench.bench.seed')}</FieldLabel>
          <Input
            id="bench-seed"
            inputMode="numeric"
            autoComplete="off"
            disabled={busy}
            aria-invalid={errors.seed ? true : undefined}
            {...register('seed')}
          />
          <FieldDescription className="text-xs">{t('workbench.bench.seed_line')}</FieldDescription>
          <FieldError
            errors={[
              errors.seed && {
                // The schema's message is a key; the range goes into it here.
                message: t(errors.seed.message as StudioMessageKey, {
                  min: MIN_SEED,
                  max: MAX_SEED,
                }),
              },
            ]}
          />
        </Field>
        <Controller
          name="viewTimes"
          control={control}
          render={({ field }) => (
            <Field orientation="horizontal" className="items-start justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <FieldLabel htmlFor={viewTimesId}>{t('workbench.bench.view_times')}</FieldLabel>
                <FieldDescription className="text-xs">
                  {t('workbench.bench.view_times_line')}
                </FieldDescription>
              </div>
              <Switch
                id={viewTimesId}
                checked={field.value}
                disabled={busy}
                onCheckedChange={field.onChange}
              />
            </Field>
          )}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>
            <PlayIcon />
            {t('workbench.bench.run')}
          </Button>
          {busy && (
            <Button type="button" variant="outline" onClick={stop}>
              <SquareIcon />
              {t('workbench.bench.cancel')}
            </Button>
          )}
        </div>
        <p role="status" className="text-sm text-muted-foreground">
          {state.kind === 'running' &&
            (state.progress
              ? t(STATUS_KEYS[state.progress.phase], {
                  stage: t(STAGE_KEYS[state.progress.stage]),
                  step: state.progress.step,
                  steps: state.steps,
                })
              : t('workbench.bench.status.starting'))}
          {state.kind === 'stopped' && t('workbench.bench.stopped')}
          {state.kind === 'failed' && t('workbench.bench.failed', { message: state.message })}
        </p>
      </form>

      <div className="flex min-h-0 flex-col gap-6 overflow-y-auto p-4">
        {/* The canvas is as big as was picked, and shown smaller: what is measured is its pixels.
          With no game in it the box is shut, its inside still the canvas's size: the next run's
          game is made in it. */}
        <figure
          aria-label={t('workbench.bench.view')}
          className="shrink-0 overflow-hidden rounded-lg bg-[#9ccbea]"
          style={{ width: box.width * scale, height: busy ? box.height * scale : 0 }}
        >
          <div
            ref={containerRef}
            className="origin-top-left"
            style={{ width: box.width, height: box.height, transform: `scale(${scale})` }}
          />
        </figure>
        {shown && <Report shown={shown} />}
      </div>
    </div>
  );
};

/** One of a choice's values, and how it reads. */
interface Option {
  value: string;
  label: string;
}

interface ChoiceProps {
  name: 'scene' | 'level' | 'canvas' | 'length' | 'renderer' | 'tier';
  label: string;
  description?: string;
  control: Control<BenchForm, unknown, BenchSettings>;
  disabled: boolean;
  options: readonly Option[];
}

/** A field of the form that is picked from a few values. */
const Choice: FC<ChoiceProps> = ({ name, label, description, control, disabled, options }) => {
  const labelId = useId();

  return (
    <Controller
      name={name}
      control={control}
      render={({ field }) => (
        <Field className="gap-1.5">
          <FieldLabel id={labelId}>{label}</FieldLabel>
          <Select
            value={field.value}
            disabled={disabled}
            onValueChange={(next) => next && field.onChange(next)}
          >
            <SelectTrigger aria-labelledby={labelId} className="w-full">
              <SelectValue>
                {(value: string | null) =>
                  options.find((each) => each.value === value)?.label ?? ''
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {options.map(({ value, label: text }) => (
                <SelectItem key={value} value={value}>
                  {text}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {description && <FieldDescription className="text-xs">{description}</FieldDescription>}
        </Field>
      )}
    />
  );
};

interface ReportProps {
  shown: Shown;
}

/** A run's result: what was run, the budget, each stage, the file and the frames saved. */
const Report: FC<ReportProps> = ({ shown: { result, file, name, images } }) => {
  const { t } = useStudioTranslation();
  const { summary, renderer, quality, page, start, players, drones, enemies, plan, samples } =
    result;
  const { shadows, lights } = quality;
  const { overall } = summary;
  const spread = (times: Spread) => together([ms(times.median), ms(times.p95)]);
  const megabytes = (bytes: number) =>
    t('workbench.assets.megabytes', { size: (bytes / MB).toFixed(1) });
  const every = [...summary.stages, overall];
  /** The views timed, the costliest over the run first: none where the run timed none. */
  const timed = Object.entries(overall.viewsBy ?? {})
    .sort(([, a], [, b]) => b.mean - a.mean)
    .map(([name]) => name);

  return (
    <section aria-label={t('workbench.bench.result')} className="flex flex-col gap-6">
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
        <Fact label={t('workbench.bench.fingerprint')}>
          <code className="font-mono">{summary.fingerprint}</code>
          <span className="ml-2 text-xs text-muted-foreground">
            {t('workbench.bench.fingerprint_line')}
          </span>
        </Fact>
        <Fact label={t('workbench.bench.cast')}>{together([players, drones, enemies])}</Fact>
        <Fact label={t('workbench.bench.frames')}>
          {together([samples.step.length, plan.steps])}
        </Fact>
        <Fact label={t('workbench.bench.canvas')}>
          {t('workbench.bench.canvas_size', { width: page.width, height: page.height })}
        </Fact>
        <Fact label={t('workbench.bench.rate')}>
          {overall.interval.mean > 0 ? (1 / overall.interval.mean).toFixed(1) : '0'}
        </Fact>
        <Fact label={t('workbench.bench.drawn_by')}>
          {t(
            fellBack(renderer.asked, { renderer: renderer.name, backend: renderer.backend })
              ? 'renderer.fell_back'
              : 'renderer.drawn_by',
            { renderer: renderer.name, backend: renderer.backend },
          )}
        </Fact>
        <Fact label={t('workbench.bench.quality')}>
          {t('workbench.bench.quality_value', {
            tier: t(QUALITY_KEYS[quality.tier].label),
            scale: quality.renderScale,
            ratio: quality.pixelRatio,
          })}
        </Fact>
        <Fact label={t('workbench.bench.held')}>
          {t('workbench.bench.held_value', {
            total: megabytes(result.held.bytes),
            maps: megabytes(result.held.maps.bytes),
            targets: megabytes(result.held.targets.bytes),
            meshes: megabytes(result.held.meshes.bytes),
          })}
          <span className="ml-2 text-xs text-muted-foreground">
            {t(result.held.shared ? 'workbench.bench.held_shared' : 'workbench.bench.held_apart')}
          </span>
        </Fact>
        <Fact label={t('workbench.bench.passes')}>
          {quality.passes
            ? together(quality.passes)
            : t(
                quality.pipeline === 'unsupported'
                  ? 'workbench.bench.passes_unsupported'
                  : 'common.none',
              )}
        </Fact>
        <Fact label={t('workbench.bench.shadows')}>
          {shadows
            ? t(
                shadows.fitted
                  ? 'workbench.bench.shadows_fitted'
                  : 'workbench.bench.shadows_as_ever',
                { size: shadows.mapSize },
              )
            : t('common.none')}
          {quality.lighting === 'renderer' && (
            <span className="ml-2 text-xs text-muted-foreground">
              {t('workbench.bench.lighting_kept')}
            </span>
          )}
        </Fact>
        <Fact label={t('workbench.bench.lights')}>
          {t('workbench.bench.lights_value', { ...lights })}
          <span className="ml-2 text-xs text-muted-foreground">
            {t(
              result.guestLights
                ? 'workbench.bench.lights_everyone'
                : 'workbench.bench.lights_hers',
            )}
          </span>
        </Fact>
        <Fact label={t('workbench.bench.probes')}>
          {quality.probes
            ? t('workbench.bench.probes_value', {
                spacing: quality.probes.spacing,
                rise: quality.probes.rise,
                ...quality.probes.counts,
                // `probeCount`'s product, worked out here: importing it from the game's lib/ would
                // make that file a chunk of its own, named in the first page's lists.
                count: quality.probes.counts.x * quality.probes.counts.y * quality.probes.counts.z,
              })
            : t('common.none')}
          {start.bake !== null && (
            <span className="ml-2 text-xs text-muted-foreground">
              {t('workbench.bench.probes_baked', { time: start.bake.toFixed(0) })}
            </span>
          )}
        </Fact>
        <Fact label={t('workbench.bench.gpu')}>
          {renderer.gpu ?? t('workbench.bench.gpu_unknown')}
        </Fact>
        <Fact label={t('workbench.bench.gpu_timer')}>
          {renderer.gpuTimer ?? t('workbench.bench.gpu_timer_none')}
        </Fact>
        <Fact label={t('workbench.bench.clock')}>
          {t(page.isolated ? 'workbench.bench.clock_fine' : 'workbench.bench.clock_coarse')}
        </Fact>
        <Fact label={t('workbench.bench.start')}>
          {t('workbench.bench.start_value', {
            created: start.created.toFixed(2),
            first: start.firstFrame.toFixed(2),
            ready: start.ready.toFixed(2),
            fetched: (start.fetched / 1e6).toFixed(1),
          })}
        </Fact>
        <Fact label={t('workbench.bench.made')}>
          {t('workbench.bench.made_value', {
            before: start.made.pipelines,
            late: summary.madeLate.pipelines,
          })}
          {summary.madeLate.steps.length > 0 && (
            <span className="ml-2 text-xs text-muted-foreground">
              {t('workbench.bench.made_steps', { steps: summary.madeLate.steps.join(', ') })}
            </span>
          )}
        </Fact>
      </dl>

      <section aria-label={t('workbench.bench.budget')} className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{t('workbench.bench.budget')}</h2>
        <ul className="flex flex-col gap-1.5 text-sm">
          {(Object.keys(BENCH_BUDGET) as (keyof typeof BENCH_BUDGET)[]).map((line) => (
            <Budget key={line} label={t(BUDGET_KEYS[line])} line={summary.budget[line]} />
          ))}
        </ul>
      </section>

      <section aria-label={t('workbench.bench.stages')} className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{t('workbench.bench.stages')}</h2>
        <Table>
          <TableHeader>
            <TableRow>
              {COLUMN_KEYS.map((column) => (
                // A heading may take two lines: its numbers are what set the column's width.
                <TableHead key={column} className="h-auto py-2 align-bottom whitespace-normal">
                  {t(column)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {every.map((stage) => (
              <TableRow key={stage.stage} className="font-mono text-xs tabular-nums">
                <TableHead scope="row" className="font-sans text-sm">
                  {t(STAGE_KEYS[stage.stage])}
                </TableHead>
                <TableCell>{stage.frames}</TableCell>
                <TableCell>
                  {/* The longest frame, not the worst wait: the budget's own measure. */}
                  {together([ms(stage.interval.median), ms(stage.interval.p95), ms(stage.longest)])}
                </TableCell>
                <TableCell>{spread(stage.cpu)}</TableCell>
                <TableCell>
                  {together([ms(stage.rules.p95), ms(stage.views.p95), ms(stage.submit.p95)])}
                </TableCell>
                <TableCell>{stage.gpu ? spread(stage.gpu) : t('game.stats.gpu_none')}</TableCell>
                <TableCell>{together([stage.hitches.over25, stage.hitches.over50])}</TableCell>
                <TableCell>
                  {together([Math.round(stage.counts.drawCalls.mean), stage.counts.drawCalls.most])}
                </TableCell>
                <TableCell>
                  {together([
                    Math.round(stage.counts.shadowDraws.mean),
                    stage.counts.shadowDraws.most,
                  ])}
                </TableCell>
                <TableCell>
                  {together([
                    thousands(stage.counts.triangles.mean),
                    thousands(stage.counts.triangles.most),
                  ])}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="max-w-prose text-xs text-muted-foreground">
          {t('workbench.bench.capped_line')}
        </p>
      </section>

      <section aria-label={t('workbench.bench.work')} className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{t('workbench.bench.work')}</h2>
        <Table>
          <TableHeader>
            <TableRow>
              {WORK_KEYS.map((column) => (
                <TableHead key={column} className="h-auto py-2 align-bottom whitespace-normal">
                  {t(column)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {every.map((stage) => (
              <TableRow key={stage.stage} className="font-mono text-xs tabular-nums">
                <TableHead scope="row" className="font-sans text-sm">
                  {t(STAGE_KEYS[stage.stage])}
                </TableHead>
                <TableCell>{spread(stage.rules)}</TableCell>
                <TableCell>{spread(stage.views)}</TableCell>
                <TableCell>{spread(stage.submit)}</TableCell>
                <TableCell>
                  {together([Math.round(stage.counts.copies.mean), stage.counts.copies.most])}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      {timed.length > 0 && (
        <section aria-label={t('workbench.bench.views_by')} className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">{t('workbench.bench.views_by')}</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="h-auto py-2 align-bottom whitespace-normal">
                  {t('workbench.bench.col.view')}
                </TableHead>
                {every.map(({ stage }) => (
                  <TableHead key={stage} className="h-auto py-2 align-bottom whitespace-normal">
                    {t(STAGE_KEYS[stage])}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {timed.map((name) => (
                <TableRow key={name} className="font-mono text-xs tabular-nums">
                  {/* A view's name is the code's own, as a checks' report is: not translated. */}
                  <TableHead scope="row">{name}</TableHead>
                  {every.map(({ stage, viewsBy }) => (
                    <TableCell key={stage}>
                      {viewsBy?.[name]
                        ? together([micros(viewsBy[name].median), micros(viewsBy[name].p95)])
                        : micros(0)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="max-w-prose text-xs text-muted-foreground">
            {t('workbench.bench.views_by_line')}
          </p>
        </section>
      )}

      <div>
        <a href={file} download={name} className={buttonVariants({ variant: 'outline' })}>
          <DownloadIcon />
          {t('workbench.bench.download')}
        </a>
      </div>

      {images.length > 0 && (
        <section aria-label={t('workbench.bench.images')} className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">{t('workbench.bench.images')}</h2>
          <ul className="flex flex-wrap gap-3">
            {images.map(({ stage, step, url }) => {
              const caption = t('workbench.bench.image', { stage: t(STAGE_KEYS[stage]), step });

              return (
                <li key={step} className="flex flex-col gap-1">
                  <a href={url} download={`bench-${stage}-${step}.png`}>
                    <img src={url} alt={caption} className="w-56 rounded-md" />
                  </a>
                  <span className="text-xs text-muted-foreground">{caption}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </section>
  );
};

interface FactProps {
  label: string;
  children: ReactNode;
}

/** One line of what a run was. */
const Fact: FC<FactProps> = ({ label, children }) => (
  <>
    <dt className="text-muted-foreground">{label}</dt>
    <dd>{children}</dd>
  </>
);

interface BudgetProps {
  label: string;
  line: BudgetLine;
}

/** One line of the budget: what was measured against what it may be, and whether it is met. */
const Budget: FC<BudgetProps> = ({ label, line }) => {
  const { t } = useStudioTranslation();

  return (
    <li className="flex flex-wrap items-center gap-2">
      <span>{label}</span>
      <span className="font-mono text-xs tabular-nums">
        {line.value === null
          ? t('workbench.bench.budget_unmeasured', { limit: ms(line.limit) })
          : t('workbench.bench.budget_value', { value: ms(line.value), limit: ms(line.limit) })}
      </span>
      {line.met !== null && (
        <Badge variant={line.met ? 'secondary' : 'destructive'}>
          {t(line.met ? 'workbench.bench.met' : 'workbench.bench.not_met')}
        </Badge>
      )}
    </li>
  );
};
