import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HealthBar } from '@/modules/game/components/HealthBar';

/** The bar's fill: drawn only, so found by its width. */
function fill(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>('[style]');
}

describe('HealthBar', () => {
  it('shows her health out of the max it is given, the bar full at that max', () => {
    const { container, rerender } = render(<HealthBar health={125} max={125} />);

    expect(screen.getByText('125')).toBeInTheDocument();
    expect(screen.getByText('of 125')).toBeInTheDocument();
    expect(fill(container)).toHaveStyle({ width: '100%' });

    rerender(<HealthBar health={100} max={125} />);
    expect(screen.getByText('100')).toBeInTheDocument();
    expect(fill(container)).toHaveStyle({ width: '80%' });
  });

  it('turns to the warning colour at a third of the max', () => {
    const { container } = render(<HealthBar health={40} max={125} />);

    expect(fill(container)).toHaveClass('bg-health-low');
  });
});
