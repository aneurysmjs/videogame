import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createLatest } from '@/lib/createLatest';
import { AimAreaRing } from '@/modules/game/components/AimAreaRing';
import { INITIAL_WEAPON_HUD, type WeaponHud } from '@/modules/game/lib/hud';

interface RingParams {
  radius?: number;
  charge?: number;
}

/** The ring drawn on its own, `radius` pixels round, its charge `charge`: both changeable. */
function ringOf({ radius = 36, charge = 0 }: RingParams = {}) {
  const latest = { radius: createLatest(radius), charge: createLatest(charge) };
  const weapon = createLatest<WeaponHud>(INITIAL_WEAPON_HUD);
  const { container } = render(
    <AimAreaRing radius={latest.radius} charge={latest.charge} weapon={weapon} />,
  );
  /** The ring's svg: null while none is drawn. */
  const svg = () => container.querySelector('svg') as SVGSVGElement;
  /** The circle's border drawn to the charge: its second circle. */
  const border = () => svg().querySelectorAll('circle')[1];

  return {
    ...latest,
    weapon,
    svg,
    border,
    /** How much of the border is filled, from how much of its line is drawn. */
    filled: () =>
      1 -
      Number(border().getAttribute('stroke-dashoffset')) /
        Number(border().getAttribute('stroke-dasharray')),
  };
}

describe('AimAreaRing', () => {
  it('draws nothing for a weapon without an aim area', () => {
    const { svg } = ringOf({ radius: 0, charge: 0.5 });

    expect(svg()).toBeNull();
  });

  it('draws a circle as far round the middle as the game reports, and follows it', () => {
    const { radius, svg } = ringOf();

    expect(svg()).toHaveAttribute('aria-hidden');
    expect(svg()).toHaveAttribute('data-radius', '36');
    for (const circle of svg().querySelectorAll('circle')) {
      expect(circle).toHaveAttribute('r', '36');
    }
    // Centred on the crosshair, wide enough for the whole circle.
    expect(svg()).toHaveClass('top-1/2', 'left-1/2', '-translate-x-1/2', '-translate-y-1/2');
    expect(Number(svg().getAttribute('width'))).toBeGreaterThan(72);

    act(() => radius.set(48.5));
    expect(svg().querySelector('circle')).toHaveAttribute('r', '48.5');

    // Another weapon in her hand, without an area: gone.
    act(() => radius.set(0));
    expect(svg()).toBeNull();
  });

  it('fills its border as the game reports the charge, from twelve o’clock, whole once full', () => {
    const { charge, svg, border, filled } = ringOf();

    expect(filled()).toBeCloseTo(0);
    act(() => charge.set(0.25));
    expect(filled()).toBeCloseTo(0.25);
    // Turned back a quarter: its line starts at twelve and runs clockwise.
    expect(border()).toHaveAttribute('transform', 'rotate(-90)');
    expect(border()).toHaveClass('stroke-destructive');

    act(() => charge.set(0.7));
    expect(filled()).toBeCloseTo(0.7);
    act(() => charge.set(1.3));
    expect(filled()).toBeCloseTo(1);
    expect(svg()).toHaveAttribute('data-share', '1');
  });

  it('follows the game step by step as it fills, and eases only as it empties', () => {
    const { charge, border, filled } = ringOf();
    const easing = () => border().classList.contains('transition-[stroke-dashoffset]');

    act(() => charge.set(0.4));
    expect(easing()).toBe(false);

    // Let go of before it was full, or after its shot: nothing, and the border empties smoothly.
    act(() => charge.set(0));
    expect(filled()).toBeCloseTo(0);
    expect(easing()).toBe(true);

    // A new charge fills again without easing.
    act(() => charge.set(0.1));
    expect(easing()).toBe(false);
  });

  it('dims while she switches weapons, as the crosshair does', () => {
    const { weapon, svg } = ringOf();

    expect(svg()).not.toHaveClass('opacity-40');

    act(() => weapon.set({ ...INITIAL_WEAPON_HUD, armed: 2, switching: 0.25 }));
    expect(svg()).toHaveClass('opacity-40');

    act(() => weapon.set({ ...INITIAL_WEAPON_HUD, armed: 2, switching: null }));
    expect(svg()).not.toHaveClass('opacity-40');
  });
});
