import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { QUALITY_STORAGE_KEY } from '@/modules/game/infra/quality.storage';
import { RENDER_SCALE } from '@/modules/game/lib/quality';
import type { RendererChoice } from '@/modules/game/lib/renderer';
import { RendererSection } from '@/modules/studio/components/RendererSection';

interface SectionParams {
  /** The render scale an admin set, `null` for the tier's own. */
  renderScale?: number | null;
  /** Whether the section is given a way to change the scale: its slider shows only then. */
  scaled?: boolean;
}

/** The section as the editor shows it, drawing with `renderer`. */
function section(
  renderer: RendererChoice,
  { renderScale = null, scaled = true }: SectionParams = {},
) {
  const onRendererChange = vi.fn<(renderer: RendererChoice) => void>();
  const onRenderScaleChange = vi.fn<(renderScale: number | null) => void>();
  const view = render(
    <TooltipProvider>
      <RendererSection
        renderer={renderer}
        onRendererChange={onRendererChange}
        renderScale={renderScale}
        onRenderScaleChange={scaled ? onRenderScaleChange : undefined}
      />
    </TooltipProvider>,
  );
  const region = screen.getByRole('region', { name: 'Renderer' });

  return {
    view,
    onRendererChange,
    onRenderScaleChange,
    region,
    picker: within(region).getByRole('combobox', { name: 'Drawn by' }),
    tier: within(region).getByRole('combobox', { name: 'Quality tier' }),
  };
}

/** The render scale's slider, found through the label that names it (jsdom hides its thumb). */
function scaleSlider(region: HTMLElement): HTMLInputElement {
  const label = within(region).getByText('Render scale');
  const slider = region.querySelector<HTMLInputElement>(
    `input[type=range][aria-labelledby="${label.id}"]`,
  );
  if (!slider) {
    throw new Error('No slider is labelled "Render scale"');
  }

  return slider;
}

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('the editor’s Renderer section', () => {
  it('names what draws the game, and says what it is', () => {
    const { region, picker } = section('classic');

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
    const { region, onRendererChange, onRenderScaleChange } = section('webgl2');

    expect(within(region).getByText('Changed')).toBeInTheDocument();
    await user.click(within(region).getByRole('button', { name: 'Reset all Renderer settings' }));

    expect(onRendererChange).toHaveBeenCalledExactlyOnceWith('classic');
    // The scale was the tier's own already.
    expect(onRenderScaleChange).not.toHaveBeenCalled();
  });
});

describe('the editor’s Renderer section, the tier', () => {
  it('shows this browser’s tier: the device’s own while it keeps none', () => {
    const { tier, region } = section('classic');

    expect(tier).toHaveTextContent('Medium');
    expect(within(region).getByText(/The picture as it always was/)).toBeInTheDocument();
  });

  it('shows the tier this browser keeps, and says what it draws', () => {
    localStorage.setItem(QUALITY_STORAGE_KEY, 'high');

    const { tier, region } = section('classic');

    expect(tier).toHaveTextContent('High');
    expect(within(region).getByText(/the new renderer has no pipeline/)).toBeInTheDocument();
  });

  it('offers the three tiers, and keeps the one picked as the Preferences page would', async () => {
    const user = userEvent.setup();
    const { tier, region } = section('classic');

    await user.click(tier);
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
      'Low',
      'Medium',
      'High',
    ]);
    await user.click(screen.getByRole('option', { name: 'High' }));

    expect(localStorage.getItem(QUALITY_STORAGE_KEY)).toBe('high');
    expect(tier).toHaveTextContent('High');
    // A player's own preference, not the studio's: the section is not marked as changed by it.
    expect(within(region).queryByText('Changed')).not.toBeInTheDocument();
  });
});

describe('the editor’s Renderer section, the render scale', () => {
  it('shows the tier’s own scale while none is set, with nothing to reset', () => {
    vi.stubGlobal('devicePixelRatio', 2);

    const { region } = section('classic');

    expect(scaleSlider(region)).toHaveValue('1');
    expect(within(region).getByText('× 1')).toBeInTheDocument();
    expect(within(region).getByText(/2\.00 device pixels a CSS pixel/)).toBeInTheDocument();
    expect(
      within(region).getByRole('button', { name: 'Reset Render scale to × 1' }),
    ).toBeDisabled();
    expect(within(region).queryByText('Changed')).not.toBeInTheDocument();
  });

  it('shows the scale an admin set, the pixels it gives on this screen, and is marked as changed', () => {
    vi.stubGlobal('devicePixelRatio', 2);

    const { region } = section('classic', { renderScale: 0.75 });

    expect(scaleSlider(region)).toHaveValue('0.75');
    expect(within(region).getByText('× 0.75')).toBeInTheDocument();
    expect(within(region).getByText(/1\.50 device pixels a CSS pixel/)).toBeInTheDocument();
    expect(within(region).getByText('Changed')).toBeInTheDocument();
  });

  it('keeps the slider within what an admin may set', () => {
    const slider = scaleSlider(section('classic').region);

    expect(slider).toHaveAttribute('min', String(RENDER_SCALE.min));
    expect(slider).toHaveAttribute('max', String(RENDER_SCALE.max));
    expect(slider).toHaveAttribute('step', String(RENDER_SCALE.step));
  });

  it('tells of a scale once the slider is moved to it', async () => {
    const user = userEvent.setup();
    const { region, onRenderScaleChange, onRendererChange } = section('classic');

    scaleSlider(region).focus();
    await user.keyboard('{ArrowLeft}');

    await vi.waitFor(() => expect(onRenderScaleChange).toHaveBeenCalledOnce());
    expect(onRenderScaleChange.mock.lastCall?.[0]).toBeCloseTo(1 - RENDER_SCALE.step, 9);
    expect(onRendererChange).not.toHaveBeenCalled();
  });

  it('tells of the tier’s own again, as none set, when the slider is moved back to it', async () => {
    const user = userEvent.setup();
    const { region, onRenderScaleChange } = section('classic', {
      renderScale: 1 + RENDER_SCALE.step,
    });

    scaleSlider(region).focus();
    await user.keyboard('{ArrowLeft}');

    await vi.waitFor(() => expect(onRenderScaleChange).toHaveBeenCalledExactlyOnceWith(null));
  });

  it('puts the tier’s own back from its own reset, and from the section’s', async () => {
    const user = userEvent.setup();
    const { region, onRenderScaleChange, onRendererChange } = section('classic', {
      renderScale: 0.5,
    });

    await user.click(within(region).getByRole('button', { name: 'Reset Render scale to × 1' }));
    await user.click(within(region).getByRole('button', { name: 'Reset all Renderer settings' }));

    expect(onRenderScaleChange.mock.calls).toEqual([[null], [null]]);
    // Today's renderer was drawing already.
    expect(onRendererChange).not.toHaveBeenCalled();
  });

  it('has no slider where it is given no way to change the scale', () => {
    const { region } = section('classic', { scaled: false });

    expect(within(region).queryByText('Render scale')).not.toBeInTheDocument();
  });
});
