import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createLatest } from '@/lib/createLatest';
import { AimAreaRing } from '@/modules/game/components/AimAreaRing';
import { INITIAL_WEAPON_HUD, type WeaponHud } from '@/modules/game/lib/hud';

describe('AimAreaRing', () => {
  it('draws nothing for a weapon without an aim area', () => {
    const { container } = render(
      <AimAreaRing radius={createLatest(0)} weapon={createLatest(INITIAL_WEAPON_HUD)} />,
    );

    expect(container.querySelector('svg')).toBeNull();
  });

  it('draws a circle as far round the middle as the game reports, and follows it', () => {
    const radius = createLatest(36);
    const { container } = render(
      <AimAreaRing radius={radius} weapon={createLatest(INITIAL_WEAPON_HUD)} />,
    );
    const svg = container.querySelector('svg') as SVGSVGElement;

    expect(svg).toHaveAttribute('aria-hidden');
    expect(svg).toHaveAttribute('data-radius', '36');
    expect(svg.querySelector('circle')).toHaveAttribute('r', '36');
    // Centred on the crosshair, wide enough for the whole circle.
    expect(svg).toHaveClass('top-1/2', 'left-1/2', '-translate-x-1/2', '-translate-y-1/2');
    expect(Number(svg.getAttribute('width'))).toBeGreaterThan(72);

    act(() => radius.set(48.5));
    expect(container.querySelector('circle')).toHaveAttribute('r', '48.5');

    // Another weapon in her hand, without an area: gone.
    act(() => radius.set(0));
    expect(container.querySelector('svg')).toBeNull();
  });

  it('dims while she switches weapons, as the crosshair does', () => {
    const weapon = createLatest<WeaponHud>(INITIAL_WEAPON_HUD);
    const { container } = render(<AimAreaRing radius={createLatest(36)} weapon={weapon} />);
    const svg = () => container.querySelector('svg');

    expect(svg()).toHaveClass('opacity-60');

    act(() => weapon.set({ ...INITIAL_WEAPON_HUD, armed: 2, switching: 0.25 }));
    expect(svg()).toHaveClass('opacity-25');

    act(() => weapon.set({ ...INITIAL_WEAPON_HUD, armed: 2, switching: null }));
    expect(svg()).toHaveClass('opacity-60');
  });
});
