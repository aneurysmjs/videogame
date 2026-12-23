import type { FC } from 'react';
import { useLatest } from '@/hooks/useLatest';
import type { Latest } from '@/lib/createLatest';
import { cn } from '@/lib/utils';
import { useEmptying } from '@/modules/game/hooks/useEmptying';

interface ChargeIndicatorProps {
  /**
   * How full the charge of the weapon in her hand is, 0 to 1, as the game reports it
   * (`GameEvents.onCharge`, from `GameState.charging`): the pie is filled to it.
   */
  charge: Latest<number>;
  /**
   * How far round the crosshair the circle of the aim area reaches, in pixels
   * (`GameEvents.onAimArea`): a weapon with one shows its charge on that circle's border
   * (`AimAreaRing`), so the pie gives way to it.
   */
  aimArea: Latest<number>;
  className?: string;
}

/** The pie's radius in its own units: drawn as a ring this wide round a point. */
const RADIUS = 5;
/** How long the ring of a pie is: drawn to a share of it, it is a slice that share of the pie. */
const ROUND = 2 * Math.PI * RADIUS;

/**
 * How full her charge is, as a pie by the crosshair, below and right of it, for a weapon without
 * an aim area (one with an area fills its circle's border instead: `AimAreaRing`). It fills
 * clockwise from twelve o'clock as the charge does, and is whole the moment it fires. It is drawn
 * from what the game reports, never timed on its own: let go of before it fires, the charge drops
 * to nothing and the pie empties smoothly (it only eases when emptying; filling, it follows the
 * game step by step), then fades. Hidden while nothing charges, so a weapon without a charge
 * never shows it. Only a mark, as the crosshair is: it takes no pointer and says nothing to a
 * screen reader.
 */
export const ChargeIndicator: FC<ChargeIndicatorProps> = ({ charge, aimArea, className }) => (
  <ChargePie share={useLatest(charge)} ringed={useLatest(aimArea) > 0} className={className} />
);

interface ChargePieProps {
  /** 0 to 1. */
  share: number;
  /** Whether the weapon's charge is shown on the circle of its aim area: then the pie is not. */
  ringed: boolean;
  className?: string;
}

const ChargePie: FC<ChargePieProps> = ({ share, ringed, className }) => {
  const emptying = useEmptying(share);

  if (ringed) {
    return null;
  }
  const filled = Math.min(1, Math.max(0, share));

  return (
    <svg
      aria-hidden
      data-share={filled}
      viewBox={`${-2 * RADIUS - 1} ${-2 * RADIUS - 1} ${4 * RADIUS + 2} ${4 * RADIUS + 2}`}
      className={cn(
        'pointer-events-none absolute top-1/2 left-1/2 mt-4 ml-4 size-6 text-destructive drop-shadow-[0_0_1.5px_rgb(0_0_0/0.9)]',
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
          emptying &&
            'transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none',
        )}
      />
    </svg>
  );
};
