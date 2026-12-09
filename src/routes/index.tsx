import { createFileRoute } from '@tanstack/react-router';
import { GameView } from '@/modules/game/components/GameView';
import { loadTuning } from '@/modules/game/infra/tuning.storage';

export const Route = createFileRoute('/')({
  // The editor's saved settings live in the browser, so this route only ever loads there.
  ssr: false,
  loader: () => loadTuning(),
  component: Game,
});

function Game() {
  return <GameView savedTuning={Route.useLoaderData()} />;
}
