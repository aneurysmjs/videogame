import type { FC } from 'react';
import { cn } from '@/lib/utils';

interface ScoreboardProps {
  enemiesDown: number;
  className?: string;
}

/** How many enemies have gone down. An `<output>` is a polite live region: screen readers hear it. */
export const Scoreboard: FC<ScoreboardProps> = ({ enemiesDown, className }) => (
  <output
    className={cn(
      'flex items-baseline gap-2 rounded-lg bg-background/85 px-3 py-2 text-sm text-foreground shadow-md backdrop-blur',
      className,
    )}
  >
    <span className="text-muted-foreground">Enemies down</span>
    <span className="text-lg font-semibold tabular-nums">{enemiesDown}</span>
  </output>
);
