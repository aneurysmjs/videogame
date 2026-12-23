import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PauseMenu } from '@/modules/game/components/PauseMenu';

function renderMenu(open = true) {
  const handlers = {
    onResume: vi.fn<() => void>(),
    onHelp: vi.fn<() => void>(),
    onRestart: vi.fn<() => void>(),
    onExit: vi.fn<() => void>(),
  };
  render(<PauseMenu open={open} {...handlers} />);
  return handlers;
}

describe('PauseMenu', () => {
  it('offers Change loadout, between Restart and Exit, where the page has a screen for it', async () => {
    const user = userEvent.setup();
    const onChangeLoadout = vi.fn<() => void>();
    render(
      <PauseMenu
        open
        onResume={() => {}}
        onHelp={() => {}}
        onRestart={() => {}}
        onChangeLoadout={onChangeLoadout}
        onExit={() => {}}
      />,
    );

    const buttons = (await screen.findAllByRole('button')).map((each) => each.textContent);
    expect(buttons).toEqual(['Resume', 'Help', 'Restart', 'Change loadout', 'Exit game']);
    await user.click(screen.getByRole('button', { name: 'Change loadout' }));
    expect(onChangeLoadout).toHaveBeenCalledTimes(1);
  });

  it('shows nothing while closed', () => {
    renderMenu(false);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says the game is paused and offers to resume, restart or exit', async () => {
    renderMenu();

    const menu = await screen.findByRole('dialog', { name: 'Paused' });

    expect(menu).toBeVisible();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restart' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exit game' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change loadout' })).not.toBeInTheDocument();
  });

  it('starts on Resume, so Enter carries on', async () => {
    const user = userEvent.setup();
    const { onResume } = renderMenu();
    await screen.findByRole('dialog');

    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Resume' })).toHaveFocus());
    await user.keyboard('{Enter}');

    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it('leaves the page usable: it covers the game, and is not modal', async () => {
    renderMenu();

    const menu = await screen.findByRole('dialog', { name: 'Paused' });

    expect(menu).not.toHaveAttribute('aria-modal', 'true');
    expect(menu).toHaveAccessibleDescription(
      'Nothing moves until you resume. Resume, or click the game, to aim again.',
    );
  });

  it('does not resume on Escape, which cannot take the mouse back', async () => {
    const user = userEvent.setup();
    const { onResume } = renderMenu();
    await screen.findByRole('dialog');

    await user.keyboard('{Escape}');

    expect(onResume).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Paused' })).toBeInTheDocument();
  });

  it('opens Help after Resume, and nothing else', async () => {
    const user = userEvent.setup();
    const { onHelp, onResume, onRestart, onExit } = renderMenu();

    const buttons = (await screen.findAllByRole('button')).map((each) => each.textContent);
    expect(buttons).toEqual(['Resume', 'Help', 'Restart', 'Exit game']);
    await user.click(screen.getByRole('button', { name: 'Help' }));

    expect(onHelp).toHaveBeenCalledTimes(1);
    expect([onResume, onRestart, onExit].flatMap((handler) => handler.mock.calls)).toEqual([]);
  });

  it('restarts or exits when asked', async () => {
    const user = userEvent.setup();
    const { onRestart, onExit, onResume } = renderMenu();

    await user.click(await screen.findByRole('button', { name: 'Restart' }));
    await user.click(screen.getByRole('button', { name: 'Exit game' }));

    expect(onRestart).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onResume).not.toHaveBeenCalled();
  });
});
