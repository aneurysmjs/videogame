import type { FC } from 'react';
import { useLatest } from '@/hooks/useLatest';
import type { Latest } from '@/lib/createLatest';
import { cn } from '@/lib/utils';
import { useEmptying } from '@/modules/game/hooks/useEmptying';
import type { WeaponHud } from '@/modules/game/lib/hud';

interface AimAreaRingProps {
  /**
   * How far from the middle the aim area of the weapon in her hand reaches, in pixels
   * (`GameEvents.onAimArea`): the circle's radius. 0 for a weapon without one, which draws none.
   */
  radius: Latest<number>;
  /**
   * How full the charge of the weapon in her hand is, 0 to 1, as the game reports it
   * (`GameEvents.onCharge`): the circle's border is filled to it.
   */
  charge: Latest<number>;
  /**
   * Her weapons as the game reports them (`GameEvents.onWeapon`): it dims while a switch is under
   * way, as the crosshair does.
   */
  weapon: Latest<WeaponHud>;
  className?: string;
}

/**
 * The aim area of the weapon in her hand, as a circle round the crosshair: an enemy inside it,
 * in her line of fire, is what her charge locks onto (`lockOn` in `lib/charge.ts`). As wide on
 * the screen at any distance, as the area is an angle round the aim. Its border is the charge:
 * it fills clockwise from twelve o'clock as the charge does, and is whole the moment it fires.
 * Drawn from what the game reports, never timed on its own: let go of before it fires, or once it
 * has, it empties smoothly (it eases only when emptying; filling, it follows the game step by
 * step). Drawn only for a weapon with an area, and dimmed while a switch is under way. Put it
 * over the game's element, in the box it fills. Only a mark, as the crosshair is: it takes no
 * pointer and says nothing to a screen reader.
 */
export const AimAreaRing: FC<AimAreaRingProps> = ({ radius, charge, weapon, className }) => (
  <RingMark
    radius={useLatest(radius)}
    share={useLatest(charge)}
    switching={useLatest(weapon).switching !== null}
    className={className}
  />
);

interface RingMarkProps {
  /** Pixels from the middle to the circle. */
  radius: number;
  /** How full the charge is, 0 to 1: how much of the border is filled. */
  share: number;
  switching: boolean;
  className?: string;
}

/** Pixels wide the charge is drawn along the border, over its thin line. */
const FILL = 2.5;
/** Pixels round the circle the mark keeps for the charge's width and its shadow. */
const MARGIN = 3;

/**
 * A thin circle `radius` pixels round the middle of the box it fills, its border filled to
 * `share`, or nothing at 0.
 */
const RingMark: FC<RingMarkProps> = ({ radius, share, switching, className }) => {
  const emptying = useEmptying(share);

  if (radius <= 0) {
    return null;
  }
  const side = 2 * (radius + MARGIN);
  const round = 2 * Math.PI * radius;
  const filled = Math.min(1, Math.max(0, share));

  return (
    <svg
      aria-hidden
      data-radius={radius}
      data-share={filled}
      viewBox={`${-radius - MARGIN} ${-radius - MARGIN} ${side} ${side}`}
      width={side}
      height={side}
      className={cn(
        'pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 drop-shadow-[0_0_1.5px_rgb(0_0_0/0.9)]',
        switching && 'opacity-40',
        className,
      )}
    >
      <circle r={radius} fill="none" strokeWidth="1" className="stroke-white/60" />
      {/* The border drawn to a share of its length. A circle's line starts at three o'clock and
          runs clockwise: turned back a quarter, it starts at twelve. */}
      <circle
        r={radius}
        fill="none"
        strokeWidth={FILL}
        strokeDasharray={round}
        strokeDashoffset={round * (1 - filled)}
        transform="rotate(-90)"
        className={cn(
          'stroke-destructive',
          emptying &&
            'transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none',
        )}
      />
    </svg>
  );
};
