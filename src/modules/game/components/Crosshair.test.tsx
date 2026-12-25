import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createLatest } from '@/lib/createLatest';
import { Crosshair } from '@/modules/game/components/Crosshair';
import { INITIAL_WEAPON_HUD, type WeaponHud } from '@/modules/game/lib/hud';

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

  it('dims while she switches weapons, as nothing fires, and is bright again once it is up', () => {
    const spread = createLatest(6);
    const weapon = createLatest<WeaponHud>(INITIAL_WEAPON_HUD);
    const { container } = render(<Crosshair spread={spread} weapon={weapon} />);
    const svg = () => container.querySelector('svg');
    expect(svg()).not.toHaveClass('opacity-40');

    act(() => weapon.set({ ...INITIAL_WEAPON_HUD, armed: 2, switching: 0.25 }));
    expect(svg()).toHaveClass('opacity-40');
    // Its spread still follows the game.
    expect(tickGaps(container)).toEqual([6, 6, 6, 6]);

    act(() => weapon.set({ ...INITIAL_WEAPON_HUD, armed: 2, switching: null }));
    expect(svg()).not.toHaveClass('opacity-40');
  });

  it('gives way to the scope’s red dot while she looks through one, and comes back after', () => {
    const spread = createLatest(6);
    const weapon = createLatest<WeaponHud>(INITIAL_WEAPON_HUD);
    const scoped = createLatest(false);
    const { container } = render(<Crosshair spread={spread} weapon={weapon} scoped={scoped} />);
    expect(tickGaps(container)).toEqual([6, 6, 6, 6]);
    expect(container.querySelector('[data-scoped]')).toBeNull();

    act(() => scoped.set(true));
    expect(container.querySelectorAll('line')).toHaveLength(0);
    expect(container.querySelector('[data-scoped]')).toHaveAttribute('aria-hidden');

    act(() => scoped.set(false));
    expect(tickGaps(container)).toEqual([6, 6, 6, 6]);
  });
});
