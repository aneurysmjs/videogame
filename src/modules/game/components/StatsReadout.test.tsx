import { act, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createLatest } from '@/lib/createLatest';
import { StatsReadout } from '@/modules/game/components/StatsReadout';
import type { GameStats } from '@/modules/game/lib/stats';

const STATS: GameStats = {
  frames: {
    rate: 60,
    interval: { average: 1 / 60, worst: 0.0312 },
    work: { average: 0.0041, worst: 0.009 },
    stepsPerFrame: 1,
  },
  drawCalls: 84,
  triangles: 123_456,
  geometries: 40,
  textures: 12,
  pieces: 3,
  modelBytes: 10_700_000,
};

/** The value shown beside `label`. */
function shown(label: string): string | null {
  const term = within(screen.getByRole('region', { name: 'Performance' })).getByText(label);

  return term.nextElementSibling?.textContent ?? null;
}

describe('StatsReadout', () => {
  it('shows nothing before the first report', () => {
    render(<StatsReadout stats={createLatest<GameStats | null>(null)} />);

    expect(screen.queryByRole('region', { name: 'Performance' })).toBeNull();
  });

  it('shows frame time and draw calls, and the rest of the report', () => {
    render(<StatsReadout stats={createLatest<GameStats | null>(STATS)} />);

    expect(shown('Frame')).toBe('16.7 ms (60 fps)');
    expect(shown('Worst frame')).toBe('31.2 ms');
    expect(shown('Work')).toBe('4.1 ms, worst 9.0 ms');
    expect(shown('Draw calls')).toBe('84');
    expect(shown('Triangles')).toBe('123k');
    expect(shown('Pieces')).toBe('3');
    expect(shown('Models')).toBe('10.7 MB');
  });

  it('follows each new report', () => {
    const stats = createLatest<GameStats | null>(STATS);
    render(<StatsReadout stats={stats} />);

    act(() => stats.set({ ...STATS, drawCalls: 120 }));

    expect(shown('Draw calls')).toBe('120');
  });
});
