import { createFileRoute } from '@tanstack/react-router';
import { GameView } from '@/modules/game/components/GameView';
import { getTuningServerFn } from '@/modules/game/infra/tuning.functions';

export const Route = createFileRoute('/')({
  // The editor's saved settings, read on the server so the page renders with them up front.
  loader: () => getTuningServerFn(),
  component: Game,
});

function Game() {
  return <GameView savedTuning={Route.useLoaderData()} />;
}
