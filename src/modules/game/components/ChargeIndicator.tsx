import { type FC, useState } from 'react';
import { useLatest } from '@/hooks/useLatest';
import type { Latest } from '@/lib/createLatest';
import { cn } from '@/lib/utils';

interface ChargeIndicatorProps {
  /**
   * How full the charge of the weapon in her hand is, 0 to 1, as the game reports it
   * (`GameEvents.onCharge`, from `GameState.charging`): the pie is filled to it.
   */
  charge: Latest<number>;
  /**
   * How far round the crosshair the circle of the aim area reaches, in pixels
   * (`GameEvents.onAimArea`, `AimAreaRing`): the pie sits out past it, so the circle never runs
   * through it.
   */
  aimArea: Latest<number>;
  className?: string;
}

/** The pie's radius in its own units: drawn as a ring this wide round a point. */
const RADIUS = 5;
/** How long the ring of a pie is: drawn to a share of it, it is a slice that share of the pie. */
const ROUND = 2 * Math.PI * RADIUS;
/** Pixels from the middle of the view to the pie's box, down and right, with no circle to clear. */
const NEAR = 16;
/** Pixels the pie's box is wide (`size-6`). */
const BOX = 24;
/** Pixels from the pie's middle to the edge of its disc and its line. */
const DISC = ((BOX / 2) * (2 * RADIUS + 0.5)) / (2 * RADIUS + 1);
/** Pixels kept between the circle of the aim area and the pie. */
const GAP = 3;

/**
 * Pixels from the middle of the view to the pie's box, down and right: `NEAR`, or out far enough
 * for the nearest point of its disc to be `GAP` past a circle of `clear` pixels round the middle.
 */
function pieOffset(clear: number): number {
  return Math.max(NEAR, (clear + GAP + DISC) / Math.SQRT2 - BOX / 2);
}

/**
 * How full her charge is, as a pie by the crosshair, below and right of it and out past the
 * circle of the aim area: it fills clockwise from twelve o'clock as the
 * charge does, and is whole the moment it fires. It is drawn from what the game reports, never
 * timed on its own: let go of before it fires, the charge drops to nothing and the pie empties
 * smoothly (it only eases when emptying; filling, it follows the game step by step), then fades.
 * Hidden while nothing charges, so a weapon without a charge never shows it. Only a mark, as the
 * crosshair is: it takes no pointer and says nothing to a screen reader.
 */
export const ChargeIndicator: FC<ChargeIndicatorProps> = ({ charge, aimArea, className }) => (
  <ChargePie share={useLatest(charge)} clear={useLatest(aimArea)} className={className} />
);

interface ChargePieProps {
  /** 0 to 1. */
  share: number;
  /** Pixels round the middle of the view the pie keeps out of. */
  clear: number;
  className?: string;
}

/** What the pie last showed, and whether it went down to it. */
interface Shown {
  share: number;
  emptying: boolean;
}

const ChargePie: FC<ChargePieProps> = ({ share, clear, className }) => {
  const [shown, setShown] = useState<Shown>({ share, emptying: false });

  // Whether the charge went down since the last draw: what was shown before, kept in state.
  if (shown.share !== share) {
    setShown({ share, emptying: share < shown.share });
  }

  const filled = Math.min(1, Math.max(0, share));
  const offset = pieOffset(clear);

  return (
    <svg
      aria-hidden
      data-share={filled}
      viewBox={`${-2 * RADIUS - 1} ${-2 * RADIUS - 1} ${4 * RADIUS + 2} ${4 * RADIUS + 2}`}
      style={{ marginTop: offset, marginLeft: offset }}
      className={cn(
        'pointer-events-none absolute top-1/2 left-1/2 size-6 text-destructive drop-shadow-[0_0_1.5px_rgb(0_0_0/0.9)]',
        filled > 0
          ? 'opacity-100'
          : 'opacity-0 transition-opacity delay-300 duration-200 motion-reduce:transition-none',
        className,
      )}
    >
      <circle r={2 * RADIUS} className="fill-black/35 stroke-white/80" strokeWidth="1" />
      {/* A ring as wide as the pie's radius, drawn to a share of its length: a slice. It starts
          at three o'clock and runs clockwise: turned back a quarter, it starts at twelve. */}
      <circle
        r={RADIUS}
        fill="none"
        stroke="currentColor"
        strokeWidth={2 * RADIUS}
        strokeDasharray={ROUND}
        strokeDashoffset={ROUND * (1 - filled)}
        transform="rotate(-90)"
        className={cn(
          shown.emptying &&
            'transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none',
        )}
      />
    </svg>
  );
};
