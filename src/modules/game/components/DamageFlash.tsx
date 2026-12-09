import type { FC } from 'react';

interface DamageFlashProps {
  /** How many hits so far: each new value replays the flash. */
  hits: number;
}

/**
 * A red glow round the edges of the view that flares and fades on every hit, so a hit is felt
 * even when the attacker is off screen. Purely visual: the health bar carries the information.
 */
export const DamageFlash: FC<DamageFlashProps> = ({ hits }) =>
  hits === 0 ? null : (
    <div
      key={hits}
      aria-hidden
      className="pointer-events-none absolute inset-0 animate-damage-flash bg-[radial-gradient(ellipse_at_center,transparent_35%,var(--color-health-low)_115%)]"
    />
  );
