import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { useAdminStatus } from '@/modules/auth/hooks/useAdminStatus';
import { GameView } from '@/modules/game/components/GameView';
import { useGameRuns, useRunOwner } from '@/modules/game/hooks/useGameRuns';
import { useStartingTuning } from '@/modules/game/hooks/useTuningDraft';
import { useTuningDraftSaver } from '@/modules/game/hooks/useTuningDraftSaver';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import { Landing } from './Landing';

/**
 * `/`: the game for a signed-in player, the landing page for everyone else. Only the admin gets
 * the editor and their saved settings (their draft: `useStartingTuning`); other players always
 * start from the defaults.
 */
export function Home() {
  const { state } = useAuth();
  const { isAdmin } = useAdminStatus();
  const start = useStartingTuning();
  // Kept here, not in the game, so a change still waiting is sent as the game is left.
  const draft = useTuningDraftSaver(!start.pending);
  // The same for the game's run: its result is sent as the game is left, and the next game's
  // start waits for it.
  const runs = useGameRuns(useRunOwner());

  // Firebase is still finding out who this is: no landing page flashing past a signed-in player.
  // And an admin's game waits for their draft to be read from their account, so it starts once,
  // from it (a read that fails, or hangs, gives up and starts from this browser's draft).
  if (state.status === 'loading' || (isAdmin && start.pending)) {
    return (
      <div className="grid place-items-center">
        <Spinner />
      </div>
    );
  }

  if (state.status === 'signed-in') {
    return (
      <GameView
        // A different player gets a new game, not the last one's. So does an admin whose role
        // arrives after the game started (the account's sync is still on its way when it mounts):
        // the game takes its settings and its editor when it starts. A player's game is never held
        // for the account, and never starts again for it.
        key={`${state.user.uid}:${isAdmin ? 'admin' : 'player'}`}
        savedTuning={isAdmin ? start.tuning : DEFAULT_TUNING}
        canEdit={isAdmin}
        draft={draft}
        runs={runs}
      />
    );
  }

  return <Landing />;
}
