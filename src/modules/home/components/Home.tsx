import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { useAdminStatus } from '@/modules/auth/hooks/useAdminStatus';
import { GameView } from '@/modules/game/components/GameView';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import type { Tuning } from '@/modules/game/lib/tuning';
import { Landing } from './Landing';

interface HomeProps {
  /** The editor's saved settings: only the admin's game starts from them. */
  savedTuning: Tuning;
}

/**
 * `/`: the game for a signed-in player, the landing page for everyone else. Only the admin gets
 * the editor and their saved settings; other players always start from the defaults.
 */
export function Home({ savedTuning }: HomeProps) {
  const { state } = useAuth();
  const { isAdmin } = useAdminStatus();

  // Firebase is still finding out who this is: no landing page flashing past a signed-in player.
  if (state.status === 'loading') {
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
        savedTuning={isAdmin ? savedTuning : DEFAULT_TUNING}
        canEdit={isAdmin}
      />
    );
  }

  return <Landing />;
}
