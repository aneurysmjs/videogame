import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createLatest } from '@/lib/createLatest';
import { ChargeIndicator } from '@/modules/game/components/ChargeIndicator';

/** The pie and its slice: the second circle, drawn to a share of its ring. */
function pieOf(container: HTMLElement) {
  const svg = container.querySelector('svg') as SVGSVGElement;
  const slice = svg.querySelectorAll('circle')[1];
  const round = Number(slice.getAttribute('stroke-dasharray'));

  return {
    svg,
    slice,
    /** How much of the pie the slice covers, from how much of its ring is drawn. */
    filled: () => 1 - Number(slice.getAttribute('stroke-dashoffset')) / round,
  };
}

describe('ChargeIndicator', () => {
  it('is hidden while nothing charges, and says nothing to a screen reader', () => {
    const { container } = render(
      <ChargeIndicator charge={createLatest(0)} aimArea={createLatest(0)} />,
    );
    const { svg, filled } = pieOf(container);

    expect(svg).toHaveClass('opacity-0');
    expect(svg).toHaveAttribute('aria-hidden');
    expect(filled()).toBeCloseTo(0);
  });

  it('fills as the game reports the charge, from twelve o’clock, whole once it is full', () => {
    const charge = createLatest(0);
    const { container } = render(<ChargeIndicator charge={charge} aimArea={createLatest(0)} />);
    const { svg, slice, filled } = pieOf(container);

    act(() => charge.set(0.25));
    expect(svg).toHaveClass('opacity-100');
    expect(filled()).toBeCloseTo(0.25);
    // Turned back a quarter: its ring starts at twelve and runs clockwise.
    expect(slice).toHaveAttribute('transform', 'rotate(-90)');

    act(() => charge.set(0.7));
    expect(filled()).toBeCloseTo(0.7);

    act(() => charge.set(1));
    expect(filled()).toBeCloseTo(1);
    expect(svg).toHaveAttribute('data-share', '1');
  });

  it('follows the game step by step as it fills, and eases only as it empties', () => {
    const charge = createLatest(0);
    const { container } = render(<ChargeIndicator charge={charge} aimArea={createLatest(0)} />);
    const { svg, slice, filled } = pieOf(container);

    act(() => charge.set(0.4));
    expect(slice.getAttribute('class')).not.toContain('transition');

    // Let go of before it was full: nothing, and the pie empties smoothly, then fades.
    act(() => charge.set(0));
    expect(filled()).toBeCloseTo(0);
    expect(slice.getAttribute('class')).toContain('transition-[stroke-dashoffset]');
    expect(svg).toHaveClass('opacity-0');

    // A new charge fills again without easing.
    act(() => charge.set(0.1));
    expect(slice.getAttribute('class')).not.toContain('transition');
  });

  it('sits by the crosshair, and out past the circle of an aim area too wide for it', () => {
    const aimArea = createLatest(0);
    const { container } = render(<ChargeIndicator charge={createLatest(0.5)} aimArea={aimArea} />);
    const { svg } = pieOf(container);
    /** Pixels from the middle of the view to the pie's box, down and right. */
    const offset = () => parseFloat(svg.style.marginLeft);

    expect(offset()).toBe(16);
    expect(svg.style.marginTop).toBe(svg.style.marginLeft);
    // A small circle still clears it where it rests.
    act(() => aimArea.set(20));
    expect(offset()).toBe(16);

    // A wider one, as the PTR41's: the nearest point of its disc (24 px wide) is outside it.
    for (const radius of [36, 49, 120]) {
      act(() => aimArea.set(radius));
      const nearest = Math.SQRT2 * (offset() + 12) - 12;

      expect(nearest).toBeGreaterThan(radius);
      expect(nearest).toBeLessThan(radius + 6);
    }
  });

  it('never draws past a whole pie nor under an empty one', () => {
    const charge = createLatest(1.4);
    const { container } = render(<ChargeIndicator charge={charge} aimArea={createLatest(0)} />);
    const { filled } = pieOf(container);

    expect(filled()).toBeCloseTo(1);
    act(() => charge.set(-0.2));
    expect(filled()).toBeCloseTo(0);
  });
});
