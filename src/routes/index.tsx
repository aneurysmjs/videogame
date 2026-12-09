import { createFileRoute } from '@tanstack/react-router';
import { GameView } from '@/modules/game/components/GameView';

export const Route = createFileRoute('/')({
  component: GameView,
});
