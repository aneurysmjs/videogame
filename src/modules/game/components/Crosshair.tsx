import type { FC } from 'react';
import { cn } from '@/lib/utils';

interface CrosshairProps {
  className?: string;
}

/**
 * The aim, in the middle of the game's view: what is under it is what her shots and the laser go
 * to and what she faces (the camera's ray through the middle, `aimRay` in
 * `engine/createGame.ts`). Put it over the game's element, in the box it fills. Only a mark: it
 * takes no pointer and says nothing to a screen reader.
 */
export const Crosshair: FC<CrosshairProps> = ({ className }) => (
  <svg
    aria-hidden
    viewBox="0 0 24 24"
    className={cn(
      'pointer-events-none absolute top-1/2 left-1/2 size-6 -translate-x-1/2 -translate-y-1/2 text-white drop-shadow-[0_0_1.5px_rgb(0_0_0/0.9)]',
      className,
    )}
  >
    <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <line x1="12" y1="2" x2="12" y2="8" />
      <line x1="12" y1="16" x2="12" y2="22" />
      <line x1="2" y1="12" x2="8" y2="12" />
      <line x1="16" y1="12" x2="22" y2="12" />
    </g>
    <circle cx="12" cy="12" r="1.25" fill="currentColor" />
  </svg>
);
