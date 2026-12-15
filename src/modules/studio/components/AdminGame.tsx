import { Spinner } from '@/components/ui/spinner';
import type { GameRuns } from '@/modules/game/hooks/useGameRuns';
import { EditableGame } from '@/modules/studio/components/EditableGame';
import { useStartingTuning } from '@/modules/studio/hooks/useTuningDraft';
import { useTuningDraftSaver } from '@/modules/studio/hooks/useTuningDraftSaver';

interface AdminGameProps {
  /** Where each game's run is kept (`useGameRuns`): the API keeps an admin's, and never ranks it. */
  runs?: GameRuns;
}

/**
 * The admin's game, as `/` shows it: their draft is read from their account and settled first
 * (`useStartingTuning`), so the game starts once, from it (a read that fails, or hangs, gives up
 * and starts from this browser's draft); then the game with the editor (`EditableGame`).
 *
 * `Home` loads it with `import()`, for an admin only: no player's page holds the studio.
 */
export function AdminGame({ runs }: AdminGameProps) {
  const start = useStartingTuning();
  // Kept here, not in the game, so a change still waiting is sent as the game is left.
  const draft = useTuningDraftSaver(!start.pending);

  if (start.pending) {
    return (
      <div className="grid place-items-center">
        <Spinner />
      </div>
    );
  }

  return <EditableGame savedTuning={start.tuning} draft={draft} runs={runs} />;
}
