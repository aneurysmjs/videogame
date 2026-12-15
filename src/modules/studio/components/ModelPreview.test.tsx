import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAssetStore } from '@/modules/game/infra/assetStore';
import { ModelPreview } from '@/modules/studio/components/ModelPreview';
import type { ModelPreviewLoaded } from '@/modules/studio/engine/modelPreview';

/** The engine stands in: jsdom has no WebGL. Each test sees what the component asked of it. */
const engine = vi.hoisted(() => ({
  options: null as null | {
    turn?: number;
    onLoad?: (loaded: ModelPreviewLoaded) => void;
    onError?: (error: unknown) => void;
  },
  play: vi.fn<(clip: string) => void>(),
  setTurn: vi.fn<(degrees: number) => void>(),
  dispose: vi.fn<() => void>(),
  fails: false,
}));

vi.mock('@/modules/studio/engine/modelPreview', () => ({
  createModelPreview: (_container: HTMLElement, options: typeof engine.options) => {
    if (engine.fails) {
      throw new Error('No WebGL');
    }
    engine.options = options;
    return { play: engine.play, setTurn: engine.setTurn, dispose: engine.dispose };
  },
}));

const model = { url: '/player.glb', animations: {} };
const STORE = createAssetStore();

/** Render the preview and wait for the engine to have been started. */
async function renderPreview(turn = 0) {
  const view = render(<ModelPreview model={model} store={STORE} turn={turn} />);
  await vi.waitFor(() => expect(engine.options).not.toBeNull());
  return view;
}

function load(clips: string[], playing: string | null) {
  act(() => engine.options?.onLoad?.({ clips, playing }));
}

describe('ModelPreview', () => {
  beforeEach(() => {
    engine.options = null;
    engine.fails = false;
    vi.clearAllMocks();
  });

  it('says it is loading until the model is in', async () => {
    await renderPreview();

    expect(screen.getByText('Loading the model…')).toBeInTheDocument();
    expect(screen.queryByText('Drag to turn the model.')).not.toBeInTheDocument();
  });

  it('offers every animation once loaded, showing the one playing in plain words', async () => {
    await renderPreview();
    load(['Walking', 'Idle', 'Fall_Dead_from_Abdominal_Injury'], 'Idle');

    expect(screen.queryByText('Loading the model…')).not.toBeInTheDocument();
    expect(screen.getByText('Drag to turn the model.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Animation' })).toHaveTextContent('Idle');
  });

  it('plays the animation chosen', async () => {
    const user = userEvent.setup();
    await renderPreview();
    load(['Walking', 'Idle', 'Fall_Dead_from_Abdominal_Injury'], 'Idle');

    await user.click(screen.getByRole('combobox', { name: 'Animation' }));
    await user.click(
      await screen.findByRole('option', { name: 'Fall Dead from Abdominal Injury' }),
    );

    expect(engine.play).toHaveBeenCalledWith('Fall_Dead_from_Abdominal_Injury');
    expect(screen.getByRole('combobox', { name: 'Animation' })).toHaveTextContent(
      'Fall Dead from Abdominal Injury',
    );
  });

  it('starts turned as the setting says, and follows it', async () => {
    const { rerender } = await renderPreview(90);

    expect(engine.options?.turn).toBe(90);

    rerender(<ModelPreview model={model} store={STORE} turn={180} />);
    expect(engine.setTurn).toHaveBeenLastCalledWith(180);
  });

  it('says so when the model fails to load', async () => {
    await renderPreview();
    act(() => engine.options?.onError?.(new Error('404')));

    expect(screen.getByText('The model can’t be shown here.')).toBeInTheDocument();
  });

  it('says so without WebGL', async () => {
    engine.fails = true;
    render(<ModelPreview model={model} store={STORE} turn={0} />);

    expect(await screen.findByText('The model can’t be shown here.')).toBeInTheDocument();
  });

  it('releases everything when it goes', async () => {
    const { unmount } = await renderPreview();

    unmount();

    expect(engine.dispose).toHaveBeenCalledTimes(1);
  });
});
