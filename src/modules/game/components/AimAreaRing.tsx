import type { FC } from 'react';
import { useLatest } from '@/hooks/useLatest';
import type { Latest } from '@/lib/createLatest';
import { cn } from '@/lib/utils';
import type { WeaponHud } from '@/modules/game/lib/hud';

interface AimAreaRingProps {
  /**
   * How far from the middle the aim area of the weapon in her hand reaches, in pixels
   * (`GameEvents.onAimArea`): the circle's radius. 0 for a weapon without one, which draws none.
   */
  radius: Latest<number>;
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
 * the screen at any distance, as the area is an angle round the aim. Drawn only for a weapon
 * with an area, and dimmed while a switch is under way. Put it over the game's element, in the
 * box it fills. Only a mark, as the crosshair is: it takes no pointer and says nothing to a
 * screen reader.
 */
export const AimAreaRing: FC<AimAreaRingProps> = ({ radius, weapon, className }) => (
  <RingMark
    radius={useLatest(radius)}
    switching={useLatest(weapon).switching !== null}
    className={className}
  />
);

interface RingMarkProps {
  /** Pixels from the middle to the circle. */
  radius: number;
  switching: boolean;
  className?: string;
}

/** Pixels round the circle the mark keeps for its line and its shadow. */
const MARGIN = 2;

/** A thin circle `radius` pixels round the middle of the box it fills, or nothing at 0. */
const RingMark: FC<RingMarkProps> = ({ radius, switching, className }) => {
  if (radius <= 0) {
    return null;
  }
  const side = 2 * (radius + MARGIN);

  return (
    <svg
      aria-hidden
      data-radius={radius}
      viewBox={`${-radius - MARGIN} ${-radius - MARGIN} ${side} ${side}`}
      width={side}
      height={side}
      className={cn(
        'pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-white drop-shadow-[0_0_1.5px_rgb(0_0_0/0.9)]',
        switching ? 'opacity-25' : 'opacity-60',
        className,
      )}
    >
      <circle r={radius} fill="none" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
};
