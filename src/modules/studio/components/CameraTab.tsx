import { zodResolver } from '@hookform/resolvers/zod';
import { RotateCcwIcon, ScanEyeIcon, TriangleAlertIcon } from 'lucide-react';
import {
  type FC,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { createLatest } from '@/lib/createLatest';
import { Crosshair } from '@/modules/game/components/Crosshair';
import { LoadingBar } from '@/modules/game/components/LoadingBar';
import { MouseHint } from '@/modules/game/components/MouseHint';
import type { Game } from '@/modules/game/engine/createGame';
import type { AssetProgress, AssetStore } from '@/modules/game/infra/assetStore';
import { CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import { cameraSettingsSchema } from '@/modules/game/infra/content.schema';
import { loadEngine } from '@/modules/game/infra/loadEngine';
import { cameraProblems, type CameraSettings } from '@/modules/game/lib/camera';
import { type Content, defaultTuning } from '@/modules/game/lib/content';
import { sameData } from '@/modules/game/lib/stableJson';
import { SettingSlider } from '@/modules/studio/components/SettingSlider';
import {
  type StudioMessageKey,
  useStudioTranslation,
} from '@/modules/studio/hooks/useStudioTranslation';
import {
  CAMERA_GROUPS,
  type CameraGroupId,
  shownView,
  withCamera,
} from '@/modules/studio/lib/camera';

type Status = 'loading' | 'running' | 'error';

/** A part of the form as it is headed: its title, and a line on what it is about. */
interface GroupText {
  title: StudioMessageKey;
  line: StudioMessageKey;
}

/** How each part of the form is headed (keys of the locale files). */
const GROUP_TEXT: Record<CameraGroupId, GroupText> = {
  view: { title: 'workbench.camera.view.title', line: 'workbench.camera.view.line' },
  mouse: { title: 'workbench.camera.mouse.title', line: 'workbench.camera.mouse.line' },
  follow: { title: 'workbench.camera.follow.title', line: 'workbench.camera.follow.line' },
  drones: { title: 'workbench.camera.drones.title', line: 'workbench.camera.drones.line' },
  shake: { title: 'workbench.camera.shake.title', line: 'workbench.camera.shake.line' },
};

/** The level the camera is tried on: the game's, else the first there is. */
function triedLevel(content: Content): string {
  return content.levels.some(({ id }) => id === GAME_LEVEL)
    ? GAME_LEVEL
    : (content.levels[0]?.id ?? '');
}

export interface CameraTabProps {
  /** The definitions as the workbench has them: the camera's settings among them. */
  content: Content;
  /** The definitions with the camera fitted: what the workbench then has. */
  onChange: (content: Content) => void;
  store: AssetStore;
}

/**
 * The workbench's Camera tab: every setting of the camera (`CameraSettings`, the content's
 * `camera.json`) as a slider drawn from its row (`CAMERA_FIELDS`), beside the real game
 * (`createGame`) on the game's level, where enemies only patrol and nothing hurts the player.
 * Every valid change goes to the game running (`Game.setCamera`), which is put where the change
 * shows (`shownView`: a limit is shown by going to it), and into the workbench's definitions,
 * which Export and Save to project take to the file.
 */
export const CameraTab: FC<CameraTabProps> = ({ content, onChange, store }) => {
  const { t } = useStudioTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  /** The pointer is locked to the game: the mouse aims. */
  const [locked, setLocked] = useState(false);
  const [paused, setPaused] = useState(false);
  /** Bumped by Reset all: the form starts again from the project's settings. */
  const [resets, setResets] = useState(0);
  const [loading] = useState(() => createLatest<AssetProgress>({ loaded: 0, total: 0 }));
  const [level] = useState(() => triedLevel(content));
  const headingId = useId();

  const settings = content.camera.settings;
  const project = CONTENT.camera.settings;
  /** The settings the game running has: what the next change is a change from. */
  const applied = useRef(settings);
  const problems = useMemo(() => cameraProblems(settings), [settings]);
  const levelName = content.levels.find(({ id }) => id === level)?.name ?? level;

  /** Set the camera up as `next`: in the definitions, and in the game running, which shows it. */
  const fit = (next: CameraSettings) => {
    const before = applied.current;
    if (sameData(before, next)) {
      return;
    }

    applied.current = next;
    onChange(withCamera(content, next));

    const game = gameRef.current;
    const view = shownView(before, next);
    game?.setCamera(next);
    if (view) {
      game?.lookFrom(view);
    }
  };

  const resetAll = () => {
    fit(project);
    setResets((count) => count + 1);
  };

  const showNormalView = () =>
    gameRef.current?.lookFrom({ tilt: settings.tilt, distance: settings.distance });

  // Reads the definitions as they are when the game starts, without starting again on a change.
  const startGame = useEffectEvent(
    (
      createGame: typeof import('@/modules/game/engine/createGame').createGame,
      container: HTMLElement,
    ): Game => {
      const game = createGame(container, {
        level,
        content,
        tuning: defaultTuning(content),
        assets: store,
        // A quiet place to look round: the enemies walk their patrols, and nothing hurts her.
        enemyMode: 'patrolling',
        untouchable: true,
        events: { onLoading: loading.set, onPointerLock: setLocked },
      });
      game.setPaused(paused);

      return game;
    },
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    let game: Game | null = null;
    let cancelled = false;

    // Loaded here, as the game page does: three.js stays out of the page until it is needed.
    loadEngine()
      .then(({ createGame }) => {
        if (cancelled) {
          return;
        }

        game = startGame(createGame, container);
        gameRef.current = game;
        setStatus('running');
      })
      .catch((error: unknown) => {
        console.error(error);
        if (!cancelled) {
          setStatus('error');
        }
      });

    return () => {
      cancelled = true;
      game?.dispose();
      gameRef.current = null;
    };
  }, [store]);

  useEffect(() => {
    gameRef.current?.setPaused(paused);
  }, [paused]);

  // With the pointer locked, Escape is the browser's: it lets go of the mouse, and pauses nothing
  // (the sliders are used with the game running). Escape again pauses.
  const onGameKeyDown = (event: KeyboardEvent) => {
    if (
      event.key === 'Escape' &&
      !event.repeat &&
      document.pointerLockElement !== containerRef.current
    ) {
      event.preventDefault();
      setPaused((was) => !was);
    }
  };

  return (
    <div className="grid h-full min-h-0 grid-cols-1 md:grid-cols-[340px_1fr]">
      <section
        aria-labelledby={headingId}
        className="flex min-h-0 flex-col gap-6 overflow-y-auto border-r px-4 pb-4"
      >
        {/* Stays in view while the sliders scroll under it. */}
        <div className="sticky top-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-2 border-b bg-background px-4 pt-4 pb-3">
          <h2 id={headingId} className="text-sm font-semibold">
            {t('workbench.camera.settings')}
          </h2>
          <div className="flex gap-2">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={status !== 'running'}
                    onClick={showNormalView}
                  />
                }
              >
                <ScanEyeIcon />
                {t('workbench.camera.normal_view')}
              </TooltipTrigger>
              <TooltipContent>{t('workbench.camera.normal_view_tip')}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={sameData(settings, project)}
                    onClick={resetAll}
                  />
                }
              >
                <RotateCcwIcon />
                {t('workbench.camera.reset_all')}
              </TooltipTrigger>
              <TooltipContent>{t('workbench.camera.reset_all_tip')}</TooltipContent>
            </Tooltip>
          </div>
        </div>
        <p className="-mt-3 text-xs text-muted-foreground">{t('workbench.camera.line')}</p>
        {problems.length > 0 && (
          <section
            aria-label={t('workbench.fit.checks')}
            className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm"
          >
            <h3 className="flex items-center gap-2 font-medium text-destructive">
              <TriangleAlertIcon className="size-4" />
              {t('workbench.fit.not_right')}
            </h3>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-xs">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </section>
        )}
        {/* Keyed by the resets: after one, its sliders start again from the project's settings. */}
        <CameraForm key={resets} settings={settings} project={project} onFit={fit} />
      </section>

      <div className="relative min-h-[420px] overflow-hidden bg-[#9ccbea]">
        {/* `application` is the ARIA role for a surface that takes its own keyboard input, so it
          is focusable and interactive; jsx-a11y just doesn't count it as either. */}
        {/* oxlint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}
        <div
          ref={containerRef}
          role="application"
          aria-label={t('workbench.camera.game', { level: levelName })}
          tabIndex={0}
          className="absolute inset-0 cursor-pointer touch-none outline-none select-none"
          onKeyDown={onGameKeyDown}
        />
        {/* oxlint-enable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}

        {status === 'loading' && (
          <p className="absolute inset-0 grid place-items-center text-sm text-slate-700">
            {t('common.loading')}
          </p>
        )}
        {status === 'error' && (
          <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-slate-700">
            {t('workbench.camera.error')}
          </p>
        )}
        {status === 'running' && (
          <>
            <Crosshair />
            <LoadingBar
              progress={loading}
              className="absolute bottom-4 left-1/2 -translate-x-1/2"
            />
            {/* Only a button, not the game's list of controls: that would cover her, and this
              tab is for seeing where she stands in the view. */}
            {!locked && (
              <Button
                size="sm"
                className="absolute bottom-4 left-4 shadow-md"
                onClick={() => gameRef.current?.play()}
              >
                {t('game.controls.play')}
              </Button>
            )}
            <div className="pointer-events-none absolute top-4 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2">
              {locked && <MouseHint />}
              {paused && (
                <p className="rounded-md bg-background/90 px-3 py-1 text-sm font-medium text-foreground shadow-sm">
                  {t('game.pause.title')}
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

interface CameraFormProps {
  /** The settings as the workbench has them: where the form starts. */
  settings: CameraSettings;
  /** The settings in the project's file: what each reset puts back. */
  project: CameraSettings;
  onFit: (settings: CameraSettings) => void;
}

/**
 * The camera's settings as a form, part by part (`CAMERA_GROUPS`): it never submits, every valid
 * change is given to `onFit` as its slider moves. Its schema is the file's own
 * (`cameraSettingsSchema`, built from the same rows as the sliders): what it gives, the file takes.
 */
const CameraForm: FC<CameraFormProps> = ({ settings, project, onFit }) => {
  const { t } = useStudioTranslation();
  const { control, subscribe } = useForm<CameraSettings>({
    resolver: zodResolver(cameraSettingsSchema),
    defaultValues: settings,
    mode: 'onChange',
  });

  const report = useEffectEvent((values: unknown) => {
    const parsed = cameraSettingsSchema.safeParse(values);

    if (parsed.success) {
      onFit(parsed.data);
    }
  });

  useEffect(
    () => subscribe({ formState: { values: true }, callback: ({ values }) => report(values) }),
    [subscribe],
  );

  return (
    <form className="flex flex-col gap-6" onSubmit={(event) => event.preventDefault()}>
      {CAMERA_GROUPS.map(({ id, fields }) => (
        <Group key={id} title={t(GROUP_TEXT[id].title)} line={t(GROUP_TEXT[id].line)}>
          {fields.map((field) => (
            <SettingSlider<CameraSettings>
              key={field.key}
              name={field.key}
              field={field}
              defaultValue={project[field.key]}
              control={control}
            />
          ))}
        </Group>
      ))}
    </form>
  );
};

interface GroupProps {
  title: string;
  line: string;
  children: ReactNode;
}

/** A part of the form, named by its heading. */
const Group: FC<GroupProps> = ({ title, line, children }) => {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h3 id={headingId} className="text-sm font-semibold">
          {title}
        </h3>
        <p className="text-xs text-muted-foreground">{line}</p>
      </header>
      {children}
    </section>
  );
};
