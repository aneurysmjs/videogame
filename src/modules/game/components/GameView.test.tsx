import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { GameView } from '@/modules/game/components/GameView';
import type { GameEvents } from '@/modules/game/engine/createGame';
import { VITALS } from '@/modules/game/lib/vitals';

/** The game stands in (jsdom has no WebGL): the test reports to the page as the game would. */
const game = vi.hoisted(() => ({ events: null as GameEvents | null }));
vi.mock('@/modules/game/engine/createGame', () => ({
  createGame: (_container: HTMLElement, options: { events: GameEvents }) => {
    game.events = options.events;
    return { setTuning() {}, setPaused() {}, dispose() {} };
  },
}));

// The editor's model previews need WebGL too: they count how often they are started.
const previews = vi.hoisted(() => ({ created: vi.fn<() => void>() }));
vi.mock('@/modules/game/engine/modelPreview', () => ({
  createModelPreview: () => {
    previews.created();
    return { play() {}, setTurn() {}, dispose() {} };
  },
}));

// Each slider panel counts the times it is drawn: how often the editor is.
const panels = vi.hoisted(() => ({ drawn: vi.fn<() => void>() }));
vi.mock('@/modules/game/components/TuningPanel', async (load) => {
  const { TuningPanel } = await load<typeof import('@/modules/game/components/TuningPanel')>();
  return {
    TuningPanel: (props: Parameters<typeof TuningPanel>[0]) => {
      panels.drawn();
      return TuningPanel(props);
    },
  };
});

beforeEach(() => {
  game.events = null;
  previews.created.mockClear();
  panels.drawn.mockClear();
});

/** The admin's game, running, with the editor open and its previews started. */
async function openEditor() {
  const user = userEvent.setup();
  render(
    <TooltipProvider>
      <GameView canEdit />
    </TooltipProvider>,
  );
  await vi.waitFor(() => expect(game.events).not.toBeNull());
  await user.click(await screen.findByRole('button', { name: 'Editor' }));
  await vi.waitFor(() => expect(previews.created).toHaveBeenCalled());
  // Let the editor settle (its form reports the settings it starts with).
  await act(() => new Promise((done) => setTimeout(done, 50)));
  return {
    previewsStarted: previews.created.mock.calls.length,
    panelsDrawn: panels.drawn.mock.calls.length,
  };
}

describe('GameView', () => {
  it('shows each hit, the healing after it and the score, without drawing the editor again', async () => {
    const { previewsStarted, panelsDrawn } = await openEditor();

    act(() => game.events?.onPlayerHealth?.(VITALS.maxHealth - 20));
    expect(screen.getByText(String(VITALS.maxHealth - 20))).toBeInTheDocument();
    // Coming back a point at a time, as the game reports it.
    for (let health = VITALS.maxHealth - 19; health <= VITALS.maxHealth; health += 1) {
      act(() => game.events?.onPlayerHealth?.(health));
    }
    act(() => game.events?.onEnemiesDown?.(3));

    expect(screen.getByText(String(VITALS.maxHealth))).toBeInTheDocument();
    expect(screen.getByText('Enemies down').parentElement).toHaveTextContent('Enemies down3');
    expect(panels.drawn).toHaveBeenCalledTimes(panelsDrawn);
    expect(previews.created).toHaveBeenCalledTimes(previewsStarted);
  });

  it('does not draw the editor again for what the game view itself changes', async () => {
    const { previewsStarted, panelsDrawn } = await openEditor();
    const game = screen.getByRole('application');

    // Focus going to the game and away again: the game view shows or hides its controls hint.
    act(() => game.focus());
    act(() => game.blur());

    expect(panels.drawn).toHaveBeenCalledTimes(panelsDrawn);
    expect(previews.created).toHaveBeenCalledTimes(previewsStarted);
  });

  it('says the player is down, and back', async () => {
    await openEditor();

    act(() => game.events?.onPlayerHealth?.(0));
    expect(screen.getByText('You’re down. Back in a moment…')).toBeInTheDocument();

    act(() => game.events?.onPlayerHealth?.(VITALS.maxHealth));
    expect(screen.queryByText('You’re down. Back in a moment…')).not.toBeInTheDocument();
  });
});
