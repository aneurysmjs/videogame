import { Link } from '@tanstack/react-router';
import {
  type FC,
  type KeyboardEvent,
  useCallback,
  useEffectEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { createLatest } from '@/lib/createLatest';
import { ControlsHint } from '@/modules/game/components/ControlsHint';
import { Crosshair } from '@/modules/game/components/Crosshair';
import { EditorSidebar } from '@/modules/game/components/EditorSidebar';
import { EditorToolbar } from '@/modules/game/components/EditorToolbar';
import { LoadingBar } from '@/modules/game/components/LoadingBar';
import { MouseHint } from '@/modules/game/components/MouseHint';
import { PauseMenu } from '@/modules/game/components/PauseMenu';
import { FinalScore, PlayerHud } from '@/modules/game/components/PlayerHud';
import { StatsReadout } from '@/modules/game/components/StatsReadout';
import { WeaponBar } from '@/modules/game/components/WeaponBar';
import type { Game } from '@/modules/game/engine/createGame';
import { type GameRun, type GameRuns, NO_RUNS } from '@/modules/game/hooks/useGameRuns';
import type { TuningDraftSaver } from '@/modules/game/hooks/useTuningDraftSaver';
import { type AssetProgress, createAssetStore } from '@/modules/game/infra/assetStore';
import { CONTENT, DEFAULT_TUNING, GAME_LEVEL } from '@/modules/game/infra/content';
import { saveChanges } from '@/modules/game/infra/contentSave';
import { loadEditorWidth, saveEditorWidth } from '@/modules/game/infra/editorWidth.storage';
import { modelFileSize } from '@/modules/game/infra/propModels';
import { clearTuning, saveTuning } from '@/modules/game/infra/tuning.storage';
import type { ContentChange } from '@/modules/game/lib/contentDiff';
import {
  type HudState,
  INITIAL_HUD,
  INITIAL_WEAPON_HUD,
  reportHealth,
  type WeaponHud,
  weaponSlots,
} from '@/modules/game/lib/hud';
import { clockTime, type RunEnding } from '@/modules/game/lib/run';
import { sameData } from '@/modules/game/lib/stableJson';
import type { GameStats } from '@/modules/game/lib/stats';
import type { Tuning } from '@/modules/game/lib/tuning';
import { VITALS } from '@/modules/game/lib/vitals';

type Status = 'loading' | 'running' | 'error';

/** Her weapons on their keys, as the HUD names them. */
const HER_WEAPONS = weaponSlots(CONTENT);

/**
 * Save to project: writes the changed definitions into their files through the dev server (the
 * view then throws the draft away, since the files now say the same). Only under `pnpm dev`: in a
 * build this is `undefined` and none of it (the route included) is in the bundle.
 */
const saveToProject = import.meta.env.DEV
  ? (changes: readonly ContentChange[]) => saveChanges(changes)
  : undefined;

/** The draft kept in this browser alone, as with no API: what a view given no `draft` keeps. */
const LOCAL_DRAFT: TuningDraftSaver = {
  keep: (tuning) => saveTuning(tuning),
  discard: () => clearTuning(),
  status: undefined,
};

interface GameViewProps {
  /** The level to play, by its id (`content/levels/<id>.json`): the game's own by default. */
  level?: string;
  /** The editor's settings as last saved: the game and the editor start from them. */
  savedTuning?: Tuning;
  /** The player may change the settings (the admin). Everyone else plays with `savedTuning`. */
  canEdit?: boolean;
  /**
   * Where the editor's changes are kept (`useTuningDraftSaver`: this browser, and the admin's
   * account with an API). This browser alone by default.
   */
  draft?: TuningDraftSaver;
  /**
   * Where each game's run is kept (`useGameRuns`: the player's account, with an API). A game begins
   * its run as the mouse is first taken, and ends it as the game ends: Exit, Restart, or leaving.
   * None by default.
   */
  runs?: GameRuns;
}

/**
 * The React boundary of the game. React owns the element, the HUD, the editor and the menu; the
 * engine owns everything inside the canvas. They meet in one effect (create on mount, dispose on
 * unmount) and through the `Game` handle: the editor's tuning and the pause go in through it.
 * The editor's sidebar sits beside the game, not over it, so the game area (and with it what
 * "the middle of the screen" means to the camera) is only what is left visible.
 */
export const GameView: FC<GameViewProps> = ({
  level = GAME_LEVEL,
  savedTuning = DEFAULT_TUNING,
  canEdit = false,
  draft = LOCAL_DRAFT,
  runs = NO_RUNS,
}) => {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const playAgainRef = useRef<HTMLButtonElement>(null);
  const gameRef = useRef<Game | null>(null);
  /** The editor's latest tuning: a new game (restart, play again) starts with it. */
  const [tuning, setTuning] = useState<Tuning>(savedTuning);
  const [status, setStatus] = useState<Status>('loading');
  /** The pointer is locked to the game: she aims with the mouse. */
  const [locked, setLocked] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  /**
   * A new game waits, standing still, until the mouse is first taken: until then she cannot aim,
   * and enemies would shoot her where she stands.
   */
  const [waiting, setWaiting] = useState(true);
  const [editorOpen, setEditorOpen] = useState(false);
  /** As wide as the admin last left it (the route never prerenders, so the window is there). */
  const [editorWidth, setEditorWidth] = useState(() => loadEditorWidth(window.innerWidth));
  const editorId = useId();
  const [exited, setExited] = useState(false);
  /** Bumped to throw the game away and start a new one. */
  const [session, setSession] = useState(0);
  /** The game's run, once the mouse was first taken; ended, and let go of, as the game ends. */
  const runRef = useRef<GameRun | null>(null);
  /** How the game is ending: set by Exit and Restart, and `left` otherwise (the view went). */
  const endingRef = useRef<RunEnding>('left');
  /**
   * The run of the game ended by Exit: null if it had none (the mouse never taken). The exit screen
   * shows the best the API answered for this run alone, never one a game before it came to.
   */
  const [exitedRun, setExitedRun] = useState<GameRun | null>(null);
  /**
   * What the game reports as it plays (health, score, what frames cost) is kept out of this
   * component's state: only what shows it reads it (`PlayerHud`, `StatsReadout`). Health is
   * reported on every point, a dozen times a second while it comes back, and each report drawing
   * this view would draw the editor beside it again, and restart what it was doing.
   */
  const [hud] = useState(() => createLatest<HudState>(INITIAL_HUD));
  const [enemiesDown] = useState(() => createLatest(0));
  const [weapon] = useState(() => createLatest<WeaponHud>(INITIAL_WEAPON_HUD));
  const [stats] = useState(() => createLatest<GameStats | null>(null));
  const [loading] = useState(() => createLatest<AssetProgress>({ loaded: 0, total: 0 }));
  /**
   * The page's files, shared by the game and the editor's previews: each fetched once. Never
   * disposed: each user lets go of what it holds, so an idle store holds nothing.
   */
  const [assets] = useState(() => createAssetStore({ sizeOf: modelFileSize }));
  const { keep: keepDraft, discard: discardDraft } = draft;
  const onPlayerHealth = useCallback(
    (health: number) => hud.set(reportHealth(hud.get(), health)),
    [hud],
  );

  /**
   * The mouse was taken, or let go of (Escape, another window). Letting go pauses, as Escape
   * always has; not with the editor open: the admin lets go of the mouse to use it, and watches
   * the game take each change. Taking it carries on (a click on the paused game takes it).
   */
  const onPointerLock = useEffectEvent((now: boolean) => {
    setLocked(now);

    // The game begins as the mouse is first taken: its run with it.
    const game = gameRef.current;
    if (now && game && runRef.current === null) {
      runRef.current = runs.begin({
        level,
        tuningChanged: !sameData(tuning, DEFAULT_TUNING),
        played: () => game.played(),
      });
    }

    if (now) {
      setMenuOpen(false);
      setWaiting(false);
    } else if (!editorOpen) {
      setMenuOpen(true);
    }
  });

  // Reads the tuning as it is when the game starts, without restarting it on every change.
  const startGame = useEffectEvent(
    (
      createGame: typeof import('@/modules/game/engine/createGame').createGame,
      container: HTMLElement,
    ) =>
      createGame(container, {
        level,
        events: {
          onEnemiesDown: enemiesDown.set,
          onPlayerHealth,
          onWeapon: weapon.set,
          // Only the admin sees what frames cost; for everyone else nothing is measured.
          onStats: canEdit ? stats.set : undefined,
          onLoading: loading.set,
          onPointerLock,
        },
        assets,
        tuning,
      }),
  );

  useEffect(() => {
    const container = containerRef.current;
    // A new game ends by leaving unless Exit or Restart says otherwise.
    endingRef.current = 'left';

    if (!container || exited) {
      return;
    }

    let game: Game | undefined;
    let cancelled = false;

    // Loaded here, not imported at the top: three.js is client-only work, so it stays out of the
    // SSR render and out of the initial bundle.
    import('@/modules/game/engine/createGame')
      .then(({ createGame }) => {
        if (cancelled) {
          return;
        }

        game = startGame(createGame, container);
        gameRef.current = game;
        setStatus('running');
        container.focus();
      })
      .catch((error: unknown) => {
        console.error(error);

        if (!cancelled) {
          setStatus('error');
        }
      });

    return () => {
      cancelled = true;
      // The game ends here, however it ends, and its run with it: read before it is disposed.
      runRef.current?.end(endingRef.current);
      runRef.current = null;
      game?.dispose();
      gameRef.current = null;
      // A game disposed says nothing: the next one starts with the mouse free.
      setLocked(false);
    };
  }, [session, exited, level]);

  // The game stands still while the menu is open, and until the mouse is first taken. Said again
  // once a game is running, which starts it waiting.
  useEffect(() => {
    gameRef.current?.setPaused(menuOpen || waiting);
  }, [menuOpen, waiting, status]);

  // Out of the game, the way back in has the focus.
  useEffect(() => {
    if (exited) {
      playAgainRef.current?.focus();
    }
  }, [exited]);

  const applyTuning = useCallback(
    (next: Tuning) => {
      setTuning(next);
      gameRef.current?.setTuning(next);
      keepDraft(next);
    },
    [keepDraft],
  );

  const saveDraftToProject = useMemo(
    () =>
      saveToProject &&
      (async (changes: readonly ContentChange[]) => {
        await saveToProject(changes);
        discardDraft();
      }),
    [discardDraft],
  );

  const resizeEditor = useCallback((width: number) => {
    setEditorWidth(width);
    saveEditorWidth(width);
  }, []);

  const closeEditor = useCallback(() => setEditorOpen(false), []);

  const playing = status === 'running' && !exited;
  const finished =
    exitedRun !== null && runs.exited?.run === exitedRun ? runs.exited.finished : undefined;

  /** A fresh game: health, score and the level start over; the editor's tuning stays. */
  const startOver = () => {
    endingRef.current = 'restart';
    setMenuOpen(false);
    setWaiting(true);
    setExited(false);
    setStatus('loading');
    enemiesDown.set(0);
    onPlayerHealth(VITALS.maxHealth);
    weapon.set(INITIAL_WEAPON_HUD);
    setSession((count) => count + 1);
  };

  /** Take the mouse again (from a click: browsers lock the pointer only then). */
  const play = () => gameRef.current?.play();

  /** Back to the game from the menu, the mouse taken again when Resume was clicked. */
  const resume = () => {
    setMenuOpen(false);
    play();
  };

  // With the pointer locked, Escape is the browser's: it lets go, and that pauses (above).
  const onGameKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.repeat && playing) {
      event.preventDefault();
      setMenuOpen(true);
    }
  };

  const editing = canEdit && editorOpen && status !== 'error' && !exited;

  return (
    <div className="flex size-full min-h-0">
      <div className="relative min-w-0 flex-1 overflow-hidden bg-[#9ccbea]">
        {/* `application` is the ARIA role for a surface that takes its own keyboard input, so it
          is focusable and interactive; jsx-a11y just doesn't count it as either. */}
        {/* oxlint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}
        <div
          ref={containerRef}
          role="application"
          aria-label={t('game.view.label')}
          tabIndex={exited ? -1 : 0}
          className="absolute inset-0 cursor-pointer touch-none outline-none select-none"
          onKeyDown={onGameKeyDown}
        />
        {/* oxlint-enable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}

        {status === 'loading' && !exited && (
          <p className="absolute inset-0 grid place-items-center text-sm text-slate-700">
            {t('common.loading')}
          </p>
        )}

        {status === 'error' && (
          <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-slate-700">
            {t('game.view.error')}
          </p>
        )}

        {/* Stays mounted while a new game loads, so the editor's button doesn't blink. With the
          mouse locked it can't be clicked: in its place, how to get the cursor back. */}
        {status !== 'error' && !exited && locked && (
          <MouseHint className="absolute top-4 left-1/2 -translate-x-1/2" />
        )}
        {status !== 'error' && !exited && !locked && (
          <EditorToolbar
            onOpenMenu={() => setMenuOpen(true)}
            canEdit={canEdit}
            editorOpen={editing}
            editorId={editorId}
            onToggleEditor={() => setEditorOpen((open) => !open)}
            className="absolute top-4 left-1/2 -translate-x-1/2"
          />
        )}

        {playing && (
          <>
            <Crosshair />
            <PlayerHud hud={hud} enemiesDown={enemiesDown} />
            <WeaponBar slots={HER_WEAPONS} weapon={weapon} className="absolute right-4 bottom-4" />
            <LoadingBar
              progress={loading}
              className="absolute bottom-4 left-1/2 -translate-x-1/2"
            />
            {canEdit && <StatsReadout stats={stats} className="absolute top-4 right-4" />}
            <ControlsHint playing={locked} onPlay={play} className="absolute bottom-4 left-4" />
          </>
        )}

        {exited && (
          <div className="absolute inset-0 grid place-items-center p-6">
            <div className="flex flex-col items-center gap-3 rounded-xl bg-background/90 p-6 text-center text-foreground shadow-md backdrop-blur">
              <h2 className="text-lg font-semibold">{t('game.exit.title')}</h2>
              <p className="text-sm text-muted-foreground">
                <Trans
                  i18nKey="game.exit.score"
                  components={{ score: <FinalScore enemiesDown={enemiesDown} /> }}
                />
              </p>
              {finished?.best && (
                <p className="text-sm text-muted-foreground">
                  {finished.newBest && (
                    <span className="font-semibold text-foreground">
                      {t('game.exit.new_best')}{' '}
                    </span>
                  )}
                  <Trans
                    i18nKey="game.exit.best"
                    count={finished.best.enemies_down}
                    values={{ time: clockTime(finished.best.game_seconds) }}
                    components={{ score: <span className="font-semibold text-foreground" /> }}
                  />
                </p>
              )}
              {finished?.place && (
                <p className="text-sm text-muted-foreground">
                  {/* The best's place, not this game's: a game that did not beat it has none. */}
                  <Trans
                    i18nKey="game.exit.place"
                    count={finished.place.players}
                    values={{ rank: finished.place.rank }}
                    components={{ rank: <span className="font-semibold text-foreground" /> }}
                  />{' '}
                  <Link
                    to="/leaderboard"
                    className="font-medium text-foreground underline underline-offset-4"
                  >
                    {t('game.exit.see_board')}
                  </Link>
                </p>
              )}
              <Button ref={playAgainRef} onClick={startOver}>
                {t('game.exit.play_again')}
              </Button>
            </div>
          </div>
        )}

        <PauseMenu
          open={menuOpen}
          onResume={resume}
          onRestart={startOver}
          onExit={() => {
            endingRef.current = 'exit';
            setExitedRun(runRef.current);
            setMenuOpen(false);
            setExited(true);
          }}
        />
      </div>

      {/* Kept mounted across restarts, like the toolbar: its settings carry over. */}
      {editing && (
        <EditorSidebar
          id={editorId}
          initialTuning={tuning}
          onTuningChange={applyTuning}
          onSave={saveDraftToProject}
          draftStatus={draft.status}
          assets={assets}
          width={editorWidth}
          onWidthChange={resizeEditor}
          onClose={closeEditor}
          className="shrink-0"
        />
      )}
    </div>
  );
};
