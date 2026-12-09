import type { FC, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface ControlsHintProps {
  /** Whether the game has keyboard focus. Without it, keys go to the page instead. */
  playing: boolean;
  onPlay: () => void;
  className?: string;
}

const Key: FC<{ children: string }> = ({ children }) => (
  <kbd className="inline-flex min-w-6 items-center justify-center rounded border border-border bg-muted px-1.5 font-mono text-xs">
    {children}
  </kbd>
);

const Row: FC<{ keys: ReactNode; children: string }> = ({ keys, children }) => (
  <div className="flex items-center gap-2">
    <span className="flex gap-1">{keys}</span>
    <span className="text-muted-foreground">{children}</span>
  </div>
);

export const ControlsHint: FC<ControlsHintProps> = ({ playing, onPlay, className }) => {
  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-lg bg-background/85 p-3 text-sm text-foreground shadow-md backdrop-blur',
        className,
      )}
    >
      <Row
        keys={
          <>
            <Key>W</Key>
            <Key>A</Key>
            <Key>S</Key>
            <Key>D</Key>
          </>
        }
      >
        or arrow keys to move
      </Row>
      <Row keys={<Key>Space</Key>}>to jump</Row>
      <Row keys={<Key>Drag</Key>}>with the mouse to look around</Row>
      <Row keys={<Key>Scroll</Key>}>to zoom</Row>

      {!playing && (
        <Button size="sm" onClick={onPlay}>
          Click to play
        </Button>
      )}
    </div>
  );
};
