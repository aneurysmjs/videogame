import { act, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createLatest } from '@/lib/createLatest';
import { lightingOf, QUALITIES, qualityOf } from '@/modules/game/lib/quality';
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
  lighting: lightingOf(QUALITIES.medium, false),
  drawCalls: 84,
  shadowDraws: 41,
  copies: 36,
  triangles: 123_456,
  geometries: 40,
  textures: 12,
  pieces: 3,
  pieceTriangles: 24_932,
  lastCut: 0.0107,
  rays: { count: 12, time: 0.0096 },
  modelBytes: 10_700_000,
  drawnBy: { renderer: 'WebGLRenderer', backend: 'WebGL 2' },
  passes: null,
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
    expect(shown('Shadow draws')).toBe('41');
    // What was drawn as copies of one shape: drones, shots, impacts.
    expect(shown('Copies drawn')).toBe('36');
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

  it('names what draws: three.js’s renderer and what it draws through', () => {
    render(<StatsReadout stats={createLatest<GameStats | null>(STATS)} />);

    expect(shown('Renderer')).toBe('WebGLRenderer on WebGL 2');
  });

  it('names the new renderer on the backend that was picked', () => {
    const drawnBy = { renderer: 'WebGPURenderer', backend: 'WebGPU' } as const;
    render(
      <StatsReadout
        stats={createLatest<GameStats | null>({ ...STATS, drawnBy })}
        renderer="webgpu"
      />,
    );

    expect(shown('Renderer')).toBe('WebGPURenderer on WebGPU');
  });

  it('says so where WebGPU was picked and three.js draws through its WebGL 2', () => {
    const drawnBy = { renderer: 'WebGPURenderer', backend: 'WebGL 2' } as const;
    const stats = createLatest<GameStats | null>({ ...STATS, drawnBy });
    const view = render(<StatsReadout stats={stats} renderer="webgpu" />);

    expect(shown('Renderer')).toBe('WebGPURenderer on WebGL 2: not what was picked');

    // The same drawing is what was asked for when WebGL 2 was picked by name.
    view.rerender(<StatsReadout stats={stats} renderer="webgl2" />);
    expect(shown('Renderer')).toBe('WebGPURenderer on WebGL 2');
  });

  it('says so where the new renderer was picked and today’s draws (a phone)', () => {
    render(<StatsReadout stats={createLatest<GameStats | null>(STATS)} renderer="webgl2" />);

    expect(shown('Renderer')).toBe('WebGLRenderer on WebGL 2: not what was picked');
  });

  it('says the renderer is starting until it can say what it draws through', () => {
    const stats = createLatest<GameStats | null>({ ...STATS, drawnBy: null });
    render(<StatsReadout stats={stats} renderer="webgpu" />);

    expect(shown('Renderer')).toBe('Starting…');

    act(() => stats.set({ ...STATS, drawnBy: { renderer: 'WebGPURenderer', backend: 'WebGPU' } }));
    expect(shown('Renderer')).toBe('WebGPURenderer on WebGPU');
  });

  it('names the tier and its render scale: the medium one unless told, with no passes', () => {
    render(<StatsReadout stats={createLatest<GameStats | null>(STATS)} />);

    expect(shown('Quality')).toBe('Medium · × 1');
    expect(shown('Passes')).toBe('None');
  });

  it('names the tier it is given, at the render scale an admin set', () => {
    render(
      <StatsReadout
        stats={createLatest<GameStats | null>(STATS)}
        quality={qualityOf('low', 0.75)}
      />,
    );

    expect(shown('Quality')).toBe('Low · × 0.75');
    expect(shown('Passes')).toBe('None');
  });

  it('names the passes a frame goes through, in order, as the game reports them', () => {
    const passes = ['world', 'copy', 'bloom', 'output'];
    render(
      <StatsReadout
        stats={createLatest<GameStats | null>({ ...STATS, passes })}
        quality={QUALITIES.high}
      />,
    );

    expect(shown('Quality')).toBe('High · × 1');
    expect(shown('Passes')).toBe('world · copy · bloom · output');
  });

  it('says so where the tier has a pipeline and what draws has none (the new renderer)', () => {
    const drawnBy = { renderer: 'WebGPURenderer', backend: 'WebGPU' } as const;
    render(
      <StatsReadout
        stats={createLatest<GameStats | null>({ ...STATS, drawnBy })}
        renderer="webgpu"
        quality={QUALITIES.high}
      />,
    );

    expect(shown('Quality')).toBe('High · × 1');
    expect(shown('Passes')).toBe('None: no pipeline on this renderer');
  });

  it('names the sun’s shadow map and the lights thrown at once, as the game reports them', () => {
    render(<StatsReadout stats={createLatest<GameStats | null>(STATS)} />);

    expect(shown('Shadows')).toBe('2048 px, the level’s square');
    expect(shown('Lights')).toBe('4 (beams 1 · flames 1 · blasts 2)');
  });

  it('names a map fitted to the level, and a larger pool', () => {
    const more = {
      ...QUALITIES.high,
      sun: { mapSize: 4096, fitted: true },
      lights: { size: 8, beams: 1, flames: 3, blasts: 4 },
    };
    const stats = { ...STATS, lighting: lightingOf(more, false) };
    render(<StatsReadout stats={createLatest<GameStats | null>(stats)} quality={more} />);

    expect(shown('Shadows')).toBe('4096 px, fitted');
    expect(shown('Lights')).toBe('8 (beams 1 · flames 3 · blasts 4)');
  });

  it('says no shadows are drawn where the tier has none', () => {
    const stats = { ...STATS, lighting: lightingOf(QUALITIES.low, false) };
    render(<StatsReadout stats={createLatest<GameStats | null>(stats)} quality={QUALITIES.low} />);

    expect(shown('Shadows')).toBe('None');
    expect(shown('Lights')).toBe('1 (beams 1 · flames 0 · blasts 0)');
  });

  it('says so where the new renderer keeps the shadows and lights a game always had', () => {
    const more = {
      ...QUALITIES.high,
      sun: { mapSize: 4096, fitted: true },
      lights: { size: 8, beams: 1, flames: 3, blasts: 4 },
    };
    const stats = { ...STATS, lighting: lightingOf(more, true) };
    render(
      <StatsReadout
        stats={createLatest<GameStats | null>(stats)}
        renderer="webgpu"
        quality={more}
      />,
    );

    expect(shown('Shadows')).toBe('2048 px, the level’s square (as ever on this renderer)');
    expect(shown('Lights')).toBe('4 (beams 1 · flames 1 · blasts 2) (as ever on this renderer)');
  });

  it('follows each new report', () => {
    const stats = createLatest<GameStats | null>(STATS);
    render(<StatsReadout stats={stats} />);

    act(() => stats.set({ ...STATS, drawCalls: 120 }));

    expect(shown('Draw calls')).toBe('120');
  });
});
