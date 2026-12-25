import type { FC } from 'react';
import { useLatest } from '@/hooks/useLatest';
import type { Latest } from '@/lib/createLatest';
import { cn } from '@/lib/utils';
import type { WeaponHud } from '@/modules/game/lib/hud';

interface CrosshairProps {
  /**
   * How far from the middle her next shot may land, in pixels (`GameEvents.onSpread`): the ticks
   * open to it. Without one, they stay where they rest.
   */
  spread?: Latest<number>;
  /**
   * Her weapons as the game reports them (`GameEvents.onWeapon`): it dims while a switch is under
   * way, until the weapon picked is up and can fire. Without them, it never dims.
   */
  weapon?: Latest<WeaponHud>;
  /**
   * Whether she looks through a scope (`GameEvents.onScoped`): its red dot takes the crosshair's
   * place. Without it, she never does.
   */
  scoped?: Latest<boolean>;
  className?: string;
}

/** Pixels from the middle to a tick's inner end at rest: as close as they come. */
const REST = 4;
/** Pixels each tick is long. */
const TICK = 6;

/**
 * The aim, in the middle of the game's view: what is under it is what her shots and the laser go
 * to and what she faces (the camera's ray through the middle, `aimRay` in
 * `engine/createGame.ts`). With a weapon that spreads, its four ticks open to the edge of where
 * the next shot may land, as she fires, moves and jumps; while she switches weapons it is dimmed,
 * as nothing fires. Through a scope, a red dot in the middle of its lens takes its place, as a
 * scope's reticle (the spread is still there, unmarked). Put it over the game's element, in the box
 * it fills. Only a mark: it takes no pointer and says nothing to a screen reader.
 */
export const Crosshair: FC<CrosshairProps> = ({ scoped, ...props }) =>
  scoped ? <ScopedCrosshair scoped={scoped} {...props} /> : <Aim {...props} />;

interface ScopedCrosshairProps extends Omit<CrosshairProps, 'scoped'> {
  scoped: Latest<boolean>;
}

/** The scope's red dot while she looks through one, else the crosshair: only this reads it. */
const ScopedCrosshair: FC<ScopedCrosshairProps> = ({ scoped, ...props }) =>
  useLatest(scoped) ? <ScopeDot className={props.className} /> : <Aim {...props} />;

interface ScopeDotProps {
  className?: string;
}

/** A small red dot, glowing, in the middle of the box it fills: a scope's reticle. */
const ScopeDot: FC<ScopeDotProps> = ({ className }) => (
  <svg
    aria-hidden
    data-scoped
    viewBox="-6 -6 12 12"
    width={12}
    height={12}
    className={cn(
      'pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 fill-destructive drop-shadow-[0_0_4px_var(--color-destructive)]',
      className,
    )}
  >
    <circle r="3" />
  </svg>
);

type AimProps = Omit<CrosshairProps, 'scoped'>;

/** The crosshair, dimmed in a switch when it is told of her weapons. */
const Aim: FC<AimProps> = ({ weapon, ...props }) =>
  weapon ? <SwitchingCrosshair weapon={weapon} {...props} /> : <Ticks {...props} />;

interface SwitchingCrosshairProps extends Omit<AimProps, 'weapon'> {
  weapon: Latest<WeaponHud>;
}

/** The crosshair, dimmed while a switch is under way: only this reads the weapons' reports. */
const SwitchingCrosshair: FC<SwitchingCrosshairProps> = ({ weapon, className, ...props }) => (
  <Ticks
    {...props}
    className={cn(useLatest(weapon).switching !== null && 'opacity-40', className)}
  />
);

type TicksProps = Omit<AimProps, 'weapon'>;

/** The ticks, opened to the spread when there is one. */
const Ticks: FC<TicksProps> = ({ spread, className }) =>
  spread ? (
    <OpeningCrosshair spread={spread} className={className} />
  ) : (
    <CrosshairMark gap={REST} className={className} />
  );

interface OpeningCrosshairProps {
  spread: Latest<number>;
  className?: string;
}

/** The crosshair opened to the spread the game reports: only this is drawn again as it changes. */
const OpeningCrosshair: FC<OpeningCrosshairProps> = ({ spread, className }) => (
  <CrosshairMark gap={Math.max(REST, useLatest(spread))} className={className} />
);

interface CrosshairMarkProps {
  /** Pixels from the middle to each tick's inner end. */
  gap: number;
  className?: string;
}

/** Four ticks `gap` pixels out from a dot in the middle of the box it fills. */
const CrosshairMark: FC<CrosshairMarkProps> = ({ gap, className }) => {
  const reach = gap + TICK;

  return (
    <svg
      aria-hidden
      data-gap={gap}
      viewBox={`${-reach - 1} ${-reach - 1} ${2 * reach + 2} ${2 * reach + 2}`}
      width={2 * reach + 2}
      height={2 * reach + 2}
      className={cn(
        'pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-white drop-shadow-[0_0_1.5px_rgb(0_0_0/0.9)]',
        className,
      )}
    >
      <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <line x1="0" y1={-reach} x2="0" y2={-gap} />
        <line x1="0" y1={gap} x2="0" y2={reach} />
        <line x1={-reach} y1="0" x2={-gap} y2="0" />
        <line x1={gap} y1="0" x2={reach} y2="0" />
      </g>
      <circle cx="0" cy="0" r="1.25" fill="currentColor" />
    </svg>
  );
};
