import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { RendererChoice } from '@/modules/game/lib/renderer';
import { RendererSection } from '@/modules/studio/components/RendererSection';

/** The section as the editor shows it, drawing with `renderer`. */
function section(renderer: RendererChoice) {
  const onRendererChange = vi.fn<(renderer: RendererChoice) => void>();
  render(
    <TooltipProvider>
      <RendererSection renderer={renderer} onRendererChange={onRendererChange} />
    </TooltipProvider>,
  );
  const region = screen.getByRole('region', { name: 'Renderer' });

  return { onRendererChange, region, picker: within(region).getByRole('combobox') };
}

describe('the editor’s Renderer section', () => {
  it('names what draws the game, and says what it is', () => {
    const { region, picker } = section('classic');

    expect(picker).toHaveAccessibleName('Drawn by');
    expect(picker).toHaveTextContent('WebGLRenderer (what players get)');
    expect(
      within(region).getByText('three.js’s WebGLRenderer: what draws every player’s game.'),
    ).toBeInTheDocument();
    // What players get: nothing to put back, and not marked as changed.
    expect(
      within(region).getByRole('button', { name: 'Reset all Renderer settings' }),
    ).toBeDisabled();
    expect(within(region).queryByText('Changed')).not.toBeInTheDocument();
  });

  it('offers today’s renderer and the new one on each of its backends', async () => {
    const user = userEvent.setup();
    const { picker } = section('classic');

    await user.click(picker);

    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
      'WebGLRenderer (what players get)',
      'WebGPURenderer on WebGPU',
      'WebGPURenderer on WebGL 2',
    ]);
  });

  it('tells of another one picked', async () => {
    const user = userEvent.setup();
    const { picker, onRendererChange } = section('classic');

    await user.click(picker);
    await user.click(await screen.findByRole('option', { name: 'WebGPURenderer on WebGL 2' }));

    expect(onRendererChange).toHaveBeenCalledExactlyOnceWith('webgl2');
  });

  it('tells of nothing when the one drawing is picked again: no game is made again for it', async () => {
    const user = userEvent.setup();
    const { picker, onRendererChange } = section('webgpu');

    await user.click(picker);
    await user.click(await screen.findByRole('option', { name: 'WebGPURenderer on WebGPU' }));

    expect(onRendererChange).not.toHaveBeenCalled();
  });

  it('says the new one on WebGPU may draw through WebGL 2 without a word, and where to look', () => {
    const { region, picker } = section('webgpu');

    expect(picker).toHaveTextContent('WebGPURenderer on WebGPU');
    expect(within(region).getByText(/the readout names what is drawing/)).toBeInTheDocument();
  });

  it('is marked as changed on another than today’s, and its reset goes back to today’s', async () => {
    const user = userEvent.setup();
    const { region, onRendererChange } = section('webgl2');

    expect(within(region).getByText('Changed')).toBeInTheDocument();
    await user.click(within(region).getByRole('button', { name: 'Reset all Renderer settings' }));

    expect(onRendererChange).toHaveBeenCalledExactlyOnceWith('classic');
  });
});
