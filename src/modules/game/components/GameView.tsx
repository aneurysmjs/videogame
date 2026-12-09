import { type FC, useEffect, useRef, useState } from 'react';
import { ControlsHint } from '@/modules/game/components/ControlsHint';
import { Scoreboard } from '@/modules/game/components/Scoreboard';
import type { Game } from '@/modules/game/engine/createGame';
import { level } from '@/modules/game/lib/level';

type Status = 'loading' | 'running' | 'error';

/**
 * The React boundary of the game. React owns the element and the HUD; the engine owns everything
 * inside the canvas. They meet in one effect: create on mount, dispose on unmount.
 */
export const GameView: FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [focused, setFocused] = useState(false);
  const [enemiesDown, setEnemiesDown] = useState(0);

  useEffect(() => {
    const container = containerRef.current;

    if (!container) {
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

        game = createGame(container, level, { onEnemiesDown: setEnemiesDown });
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
    };
  }, []);

  return (
    <div className="relative size-full min-h-0 overflow-hidden bg-[#9ccbea]">
      {/* `application` is the ARIA role for a surface that takes its own keyboard input, so it
          is focusable and interactive; jsx-a11y just doesn't count it as either. */}
      {/* oxlint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}
      <div
        ref={containerRef}
        role="application"
        aria-label="Game. W and S walk, A and D turn, Q and E strafe, Space jumps, click to shoot the red robots. Move the mouse to look around; rest it near the left or right edge to keep turning."
        tabIndex={0}
        className="absolute inset-0 cursor-crosshair touch-none outline-none select-none"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
      {/* oxlint-enable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}

      {status === 'loading' && (
        <p className="absolute inset-0 grid place-items-center text-sm text-slate-700">Loading…</p>
      )}

      {status === 'error' && (
        <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-slate-700">
          The game couldn’t start. Your browser may not support WebGL.
        </p>
      )}

      {status === 'running' && (
        <>
          <Scoreboard enemiesDown={enemiesDown} className="absolute top-4 left-4" />
          <ControlsHint
            playing={focused}
            onPlay={() => containerRef.current?.focus()}
            className="absolute bottom-4 left-4"
          />
        </>
      )}
    </div>
  );
};
