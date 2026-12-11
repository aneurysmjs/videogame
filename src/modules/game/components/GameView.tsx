import {
  type FC,
  type KeyboardEvent,
  useCallback,
  useEffectEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Button } from '@/components/ui/button';
import { createLatest } from '@/lib/createLatest';
import { ControlsHint } from '@/modules/game/components/ControlsHint';
import { EditorSidebar } from '@/modules/game/components/EditorSidebar';
import { EditorToolbar } from '@/modules/game/components/EditorToolbar';
import { LoadingBar } from '@/modules/game/components/LoadingBar';
import { PauseMenu } from '@/modules/game/components/PauseMenu';
import { FinalScore, PlayerHud } from '@/modules/game/components/PlayerHud';
import { StatsReadout } from '@/modules/game/components/StatsReadout';
import type { Game } from '@/modules/game/engine/createGame';
import { type AssetProgress, createAssetStore } from '@/modules/game/infra/assetStore';
import { characterFileSize } from '@/modules/game/infra/characterModels';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import { saveChanges } from '@/modules/game/infra/contentSave';
import { loadEditorWidth, saveEditorWidth } from '@/modules/game/infra/editorWidth.storage';
import { clearTuning, saveTuning } from '@/modules/game/infra/tuning.storage';
import type { ContentChange } from '@/modules/game/lib/contentDiff';
import { type HudState, INITIAL_HUD, reportHealth } from '@/modules/game/lib/hud';
import { level } from '@/modules/game/lib/level';
import type { GameStats } from '@/modules/game/lib/stats';
import type { Tuning } from '@/modules/game/lib/tuning';
import { VITALS } from '@/modules/game/lib/vitals';

type Status = 'loading' | 'running' | 'error';

/**
 * Save to project: writes the changed definitions into their files through the dev server, then
 * throws the draft away, since the files now say the same. Only under `pnpm dev`: in a build this
 * is `undefined` and none of it (the route included) is in the bundle.
 */
const saveToProject = import.meta.env.DEV
  ? async (changes: readonly ContentChange[]) => {
      await saveChanges(changes);
      clearTuning();
    }
  : undefined;

interface GameViewProps {
  /** The editor's settings as last saved: the game and the editor start from them. */
  savedTuning?: Tuning;
  /** The player may change the settings (the admin). Everyone else plays with `savedTuning`. */
  canEdit?: boolean;
}

/**
 * The React boundary of the game. React owns the element, the HUD, the editor and the menu; the
 * engine owns everything inside the canvas. They meet in one effect (create on mount, dispose on
 * unmount) and through the `Game` handle: the editor's tuning and the pause go in through it.
 * The editor's sidebar sits beside the game, not over it, so the game area (and with it what
 * "the middle of the screen" means to the camera) is only what is left visible.
 */
export const GameView: FC<GameViewProps> = ({ savedTuning = DEFAULT_TUNING, canEdit = false }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const playAgainRef = useRef<HTMLButtonElement>(null);
  const gameRef = useRef<Game | null>(null);
  /** The editor's latest tuning: a new game (restart, play again) starts with it. */
  const [tuning, setTuning] = useState<Tuning>(savedTuning);
  const [status, setStatus] = useState<Status>('loading');
  const [focused, setFocused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  /** As wide as the admin last left it (the route never prerenders, so the window is there). */
  const [editorWidth, setEditorWidth] = useState(() => loadEditorWidth(window.innerWidth));
  const editorId = useId();
  const [exited, setExited] = useState(false);
  /** Bumped to throw the game away and start a new one. */
  const [session, setSession] = useState(0);
  /**
   * What the game reports as it plays (health, score, what frames cost) is kept out of this
   * component's state: only what shows it reads it (`PlayerHud`, `StatsReadout`). Health is
   * reported on every point, a dozen times a second while it comes back, and each report drawing
   * this view would draw the editor beside it again, and restart what it was doing.
   */
  const [hud] = useState(() => createLatest<HudState>(INITIAL_HUD));
  const [enemiesDown] = useState(() => createLatest(0));
  const [stats] = useState(() => createLatest<GameStats | null>(null));
  const [loading] = useState(() => createLatest<AssetProgress>({ loaded: 0, total: 0 }));
  /**
   * The page's files, shared by the game and the editor's previews: each fetched once. Never
   * disposed: each user lets go of what it holds, so an idle store holds nothing.
   */
  const [assets] = useState(() => createAssetStore({ sizeOf: characterFileSize }));
  const onPlayerHealth = useCallback(
    (health: number) => hud.set(reportHealth(hud.get(), health)),
    [hud],
  );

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
          // Only the admin sees what frames cost; for everyone else nothing is measured.
          onStats: canEdit ? stats.set : undefined,
          onLoading: loading.set,
        },
        assets,
        tuning,
      }),
  );

  useEffect(() => {
    const container = containerRef.current;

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
      game?.dispose();
      gameRef.current = null;
    };
  }, [session, exited]);

  // The game stands still while the menu is open.
  useEffect(() => {
    gameRef.current?.setPaused(menuOpen);
  }, [menuOpen]);

  const applyTuning = useCallback((next: Tuning) => {
    setTuning(next);
    gameRef.current?.setTuning(next);
    saveTuning(next);
  }, []);

  const resizeEditor = useCallback((width: number) => {
    setEditorWidth(width);
    saveEditorWidth(width);
  }, []);

  const closeEditor = useCallback(() => setEditorOpen(false), []);

  const playing = status === 'running' && !exited;

  /** A fresh game: health, score and the level start over; the editor's tuning stays. */
  const startOver = () => {
    setMenuOpen(false);
    setExited(false);
    setStatus('loading');
    enemiesDown.set(0);
    onPlayerHealth(VITALS.maxHealth);
    setSession((count) => count + 1);
  };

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
          aria-label="Game. W and S walk, A and D turn, Q and E strafe, Space jumps, click to shoot the red robots, and dodge their bolts. F switches the laser on and off, and the right mouse button fires it while held: sweep it across a robot to cut it in two. Your drones shoot robots that come close. Move the mouse to look around; rest it near the left or right edge to keep turning. Escape pauses."
          tabIndex={exited ? -1 : 0}
          className="absolute inset-0 cursor-crosshair touch-none outline-none select-none"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={onGameKeyDown}
        />
        {/* oxlint-enable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}

        {status === 'loading' && !exited && (
          <p className="absolute inset-0 grid place-items-center text-sm text-slate-700">
            Loading…
          </p>
        )}

        {status === 'error' && (
          <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-slate-700">
            The game couldn’t start. Your browser may not support WebGL.
          </p>
        )}

        {/* Stays mounted while a new game loads, so the editor's button doesn't blink. */}
        {status !== 'error' && !exited && (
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
            <PlayerHud hud={hud} enemiesDown={enemiesDown} />
            <LoadingBar
              progress={loading}
              className="absolute bottom-4 left-1/2 -translate-x-1/2"
            />
            {canEdit && <StatsReadout stats={stats} className="absolute top-4 right-4" />}
            <ControlsHint
              playing={focused}
              onPlay={() => containerRef.current?.focus()}
              className="absolute bottom-4 left-4"
            />
          </>
        )}

        {exited && (
          <div className="absolute inset-0 grid place-items-center p-6">
            <div className="flex flex-col items-center gap-3 rounded-xl bg-background/90 p-6 text-center text-foreground shadow-md backdrop-blur">
              <h2 className="text-lg font-semibold">You left the game</h2>
              <p className="text-sm text-muted-foreground">
                Enemies down: <FinalScore enemiesDown={enemiesDown} />
              </p>
              <Button ref={playAgainRef} onClick={startOver}>
                Play again
              </Button>
            </div>
          </div>
        )}

        <PauseMenu
          open={menuOpen}
          onResume={() => setMenuOpen(false)}
          onRestart={startOver}
          onExit={() => {
            setMenuOpen(false);
            setExited(true);
          }}
          returnFocus={exited ? playAgainRef : containerRef}
        />
      </div>

      {/* Kept mounted across restarts, like the toolbar: its settings carry over. */}
      {editing && (
        <EditorSidebar
          id={editorId}
          initialTuning={tuning}
          onTuningChange={applyTuning}
          onSave={saveToProject}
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
