import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { GameView } from '@/modules/game/components/GameView';
import type { GameEvents } from '@/modules/game/engine/createGame';
import { VITALS } from '@/modules/game/lib/vitals';

/** The game stands in (jsdom has no WebGL): the test reports to the page as the game would. */
const game = vi.hoisted(() => ({
  events: null as GameEvents | null,
  play: vi.fn<() => void>(),
  setPaused: vi.fn<(paused: boolean) => void>(),
}));
vi.mock('@/modules/game/engine/createGame', () => ({
  createGame: (_container: HTMLElement, options: { events: GameEvents }) => {
    game.events = options.events;
    return { setTuning() {}, setPaused: game.setPaused, play: game.play, dispose() {} };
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
  game.play.mockClear();
  game.setPaused.mockClear();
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

    // The mouse taken and let go of: the game view shows or hides its controls hint.
    act(() => game.events?.onPointerLock?.(true));
    act(() => game.events?.onPointerLock?.(false));

    expect(panels.drawn).toHaveBeenCalledTimes(panelsDrawn);
    expect(previews.created).toHaveBeenCalledTimes(previewsStarted);
  });

  it('waits, standing still, until the mouse is first taken', async () => {
    render(<GameView />);
    await vi.waitFor(() => expect(game.setPaused).toHaveBeenLastCalledWith(true));

    act(() => game.events?.onPointerLock?.(true));
    expect(game.setPaused).toHaveBeenLastCalledWith(false);
  });

  it('takes the mouse from Click to play, and offers it only while the mouse is free', async () => {
    const user = userEvent.setup();
    render(<GameView />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    await user.click(screen.getByRole('button', { name: 'Click to play' }));
    expect(game.play).toHaveBeenCalledTimes(1);

    act(() => game.events?.onPointerLock?.(true));
    expect(screen.queryByRole('button', { name: 'Click to play' })).not.toBeInTheDocument();
  });

  it('says how to get the cursor back while the mouse is locked, where the toolbar was', async () => {
    render(
      <TooltipProvider>
        <GameView canEdit />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    expect(screen.getByRole('toolbar')).toBeInTheDocument();

    act(() => game.events?.onPointerLock?.(true));
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
    expect(screen.getByText('frees the mouse, for the menu and the page')).toBeInTheDocument();

    act(() => game.events?.onPointerLock?.(false));
    expect(screen.getByRole('toolbar')).toBeInTheDocument();
  });

  it('carries on when the paused game takes the mouse again (a click on it)', async () => {
    render(<GameView />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    act(() => game.events?.onPointerLock?.(true));
    act(() => game.events?.onPointerLock?.(false));
    expect(await screen.findByRole('dialog', { name: 'Paused' })).toBeInTheDocument();

    act(() => game.events?.onPointerLock?.(true));
    expect(screen.queryByRole('dialog', { name: 'Paused' })).not.toBeInTheDocument();
    expect(game.setPaused).toHaveBeenLastCalledWith(false);
  });

  it('pauses when the mouse is let go of, and takes it again on Resume', async () => {
    const user = userEvent.setup();
    render(<GameView />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    act(() => game.events?.onPointerLock?.(true));
    act(() => game.events?.onPointerLock?.(false));

    expect(await screen.findByRole('dialog', { name: 'Paused' })).toBeInTheDocument();
    expect(game.setPaused).toHaveBeenLastCalledWith(true);

    await user.click(screen.getByRole('button', { name: 'Resume' }));
    expect(game.play).toHaveBeenCalledTimes(1);
    expect(game.setPaused).toHaveBeenLastCalledWith(false);
  });

  it('does not pause when the admin lets go of the mouse to use the editor', async () => {
    await openEditor();

    act(() => game.events?.onPointerLock?.(true));
    act(() => game.events?.onPointerLock?.(false));

    expect(screen.queryByRole('dialog', { name: 'Paused' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Click to play' })).toBeInTheDocument();
  });

  it('says the player is down, and back', async () => {
    await openEditor();

    act(() => game.events?.onPlayerHealth?.(0));
    expect(screen.getByText('You’re down. Back in a moment…')).toBeInTheDocument();

    act(() => game.events?.onPlayerHealth?.(VITALS.maxHealth));
    expect(screen.queryByText('You’re down. Back in a moment…')).not.toBeInTheDocument();
  });
});
