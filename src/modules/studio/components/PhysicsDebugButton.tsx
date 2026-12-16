import { BugIcon } from 'lucide-react';
import type { FC } from 'react';
import { Button } from '@/components/ui/button';
import { useStudioTranslation } from '@/modules/studio/hooks/useStudioTranslation';

interface PhysicsDebugButtonProps {
  /** The physics debug view is drawn over the game. */
  on: boolean;
  onToggle: () => void;
}

/** The button in the game's toolbar that draws the physics debug view over the game, or stops. */
export const PhysicsDebugButton: FC<PhysicsDebugButtonProps> = ({ on, onToggle }) => {
  const { t } = useStudioTranslation();

  return (
    <Button variant={on ? 'secondary' : 'ghost'} size="sm" aria-pressed={on} onClick={onToggle}>
      <BugIcon />
      {t('game.toolbar.physics_debug')}
    </Button>
  );
};
