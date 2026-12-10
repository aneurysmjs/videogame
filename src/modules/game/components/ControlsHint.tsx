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
            <Key>S</Key>
          </>
        }
      >
        walk forward / back
      </Row>
      <Row
        keys={
          <>
            <Key>A</Key>
            <Key>D</Key>
          </>
        }
      >
        turn (arrow keys work too)
      </Row>
      <Row
        keys={
          <>
            <Key>Q</Key>
            <Key>E</Key>
          </>
        }
      >
        strafe
      </Row>
      <Row keys={<Key>Space</Key>}>jump</Row>
      <Row keys={<Key>Click</Key>}>shoot the red robots (hold to keep firing)</Row>
      <Row
        keys={
          <>
            <Key>F</Key>
            <Key>Right click</Key>
          </>
        }
      >
        laser: F switches it on and off, right click fires while held
      </Row>
      <Row keys={<Key>Mouse</Key>}>look around (rest near an edge to keep turning)</Row>
      <Row keys={<Key>Scroll</Key>}>zoom</Row>
      <Row keys={<Key>Esc</Key>}>pause menu</Row>
      <p className="max-w-72 text-xs text-muted-foreground">
        Sweep the laser across a robot to cut it along that line, or hold it still to burn through.
        The pieces can be cut again. Your drones shoot any robot that comes close. Robots shoot
        back: when a robot’s eye flares white, a bolt is coming, so move.
      </p>

      {!playing && (
        <Button size="sm" onClick={onPlay}>
          Click to play
        </Button>
      )}
    </div>
  );
};
