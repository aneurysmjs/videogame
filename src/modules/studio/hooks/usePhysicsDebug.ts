import { useEffect, useState } from 'react';
import type { MakeOverlay } from '@/modules/game/engine/frame';

/**
 * The physics debug view, to give a game (`GameTools.debug`, `Game.setOverlay`) while `on`;
 * `null` while off, or until it has loaded. It is loaded with `import()` the first time it is
 * switched on, and kept: it draws with three.js, which stays in the engine's chunks, as the
 * game's does.
 */
export function usePhysicsDebug(on: boolean): MakeOverlay | null {
  const [make, setMake] = useState<MakeOverlay | null>(null);

  useEffect(() => {
    if (!on || make) {
      return;
    }
    let cancelled = false;

    import('@/modules/studio/engine/physicsDebug').then(
      ({ createPhysicsDebug }) => {
        if (!cancelled) {
          // A function kept in state is set through one that gives it.
          setMake(() => createPhysicsDebug);
        }
      },
      (error: unknown) => {
        console.error(error);
      },
    );

    return () => {
      cancelled = true;
    };
  }, [on, make]);

  return on ? make : null;
}
