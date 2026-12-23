import type { FC } from 'react';
import { cn } from '@/lib/utils';

interface LetterTileProps {
  /** Its label (content, not translated): its first letter is shown. */
  label: string;
  /** Its height (its width follows, two to three), corners and the letter's size. */
  className: string;
}

/**
 * The first letter of a label on a muted tile, two wide to three high: what stands in for a
 * picture there is not (a character's portrait, a drone's). Decorative: the name beside it says
 * what it is.
 */
export const LetterTile: FC<LetterTileProps> = ({ label, className }) => (
  <span
    aria-hidden
    className={cn(
      'grid aspect-2/3 place-items-center bg-muted font-semibold text-muted-foreground',
      className,
    )}
  >
    {Array.from(label)[0]?.toLocaleUpperCase()}
  </span>
);
