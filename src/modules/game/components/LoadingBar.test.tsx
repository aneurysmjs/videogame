import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createLatest } from '@/lib/createLatest';
import { LoadingBar } from '@/modules/game/components/LoadingBar';
import type { AssetProgress } from '@/modules/game/infra/assetStore';

describe('LoadingBar', () => {
  it('shows how far along the models are, and goes once they are in', () => {
    const progress = createLatest<AssetProgress>({ loaded: 0, total: 0 });
    render(<LoadingBar progress={progress} />);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();

    act(() => progress.set({ loaded: 300, total: 1200 }));
    const bar = screen.getByRole<HTMLProgressElement>('progressbar', {
      name: 'Loading the models',
    });
    expect(bar.value).toBe(25);
    expect(screen.getByText('25%')).toBeInTheDocument();

    act(() => progress.set({ loaded: 1200, total: 1200 }));
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });
});
