import { act, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createLatest } from '@/lib/createLatest';
import type { GameStats } from '@/modules/game/lib/stats';
import { StatsReadout } from '@/modules/studio/components/StatsReadout';

const STATS: GameStats = {
  frames: {
    rate: 60,
    interval: { average: 1 / 60, worst: 0.0312 },
    work: { average: 0.0041, worst: 0.009 },
    stepsPerFrame: 1,
    parts: { rules: 0.0002, views: 0.0021, submit: 0.0016 },
    gpu: { average: 0.0052, worst: 0.0081 },
  },
  drawCalls: 84,
  triangles: 123_456,
  geometries: 40,
  textures: 12,
  pieces: 3,
  pieceTriangles: 24_932,
  lastCut: 0.0107,
  rays: { count: 12, time: 0.0096 },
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
    expect(shown('Rules · views · draw')).toBe('0.2 · 2.1 · 1.6 ms');
    expect(shown('GPU')).toBe('5.2 ms, worst 8.1 ms');
    expect(shown('Draw calls')).toBe('84');
    expect(shown('Triangles')).toBe('123k');
    expect(shown('Pieces')).toBe('3');
    expect(shown('Piece triangles')).toBe('25k');
    expect(shown('Last cut')).toBe('10.7 ms');
    expect(shown('Rays, worst step')).toBe('12 in 9.6 ms');
    expect(shown('Models')).toBe('10.7 MB');
  });

  it('says the GPU is not timed where the browser has no timer for it', () => {
    const untimed = { ...STATS, frames: { ...STATS.frames, gpu: null } };
    render(<StatsReadout stats={createLatest<GameStats | null>(untimed)} />);

    expect(shown('GPU')).toBe('Not timed here');
  });

  it('says there is no last cut before the first', () => {
    render(<StatsReadout stats={createLatest<GameStats | null>({ ...STATS, lastCut: null })} />);

    expect(shown('Last cut')).toBe('None');
  });

  it('follows each new report', () => {
    const stats = createLatest<GameStats | null>(STATS);
    render(<StatsReadout stats={stats} />);

    act(() => stats.set({ ...STATS, drawCalls: 120 }));

    expect(shown('Draw calls')).toBe('120');
  });
});
