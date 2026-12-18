import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createLatest } from '@/lib/createLatest';
import { Crosshair } from '@/modules/game/components/Crosshair';

/** How far from the middle each of the four ticks begins, in pixels: up, down, left, right. */
function tickGaps(container: HTMLElement): number[] {
  return [...container.querySelectorAll('line')].map((line) =>
    Math.min(
      ...['x1', 'y1', 'x2', 'y2']
        .map((end) => Math.abs(Number(line.getAttribute(end))))
        .filter((distance) => distance > 0),
    ),
  );
}

describe('Crosshair', () => {
  it('rests its four ticks close round the dot, without a spread', () => {
    const { container } = render(<Crosshair />);

    expect(tickGaps(container)).toEqual([4, 4, 4, 4]);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden');
  });

  it('opens its ticks to the spread the game reports, and closes them as it settles', () => {
    const spread = createLatest(0);
    const { container } = render(<Crosshair spread={spread} />);
    expect(tickGaps(container)).toEqual([4, 4, 4, 4]);

    act(() => spread.set(12.5));
    expect(tickGaps(container)).toEqual([12.5, 12.5, 12.5, 12.5]);

    // Never closer than at rest: a spread of a pixel or two leaves them where they rest.
    act(() => spread.set(2));
    expect(tickGaps(container)).toEqual([4, 4, 4, 4]);
  });
});
