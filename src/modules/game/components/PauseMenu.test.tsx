import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PauseMenu } from '@/modules/game/components/PauseMenu';

function renderMenu(open = true) {
  const handlers = {
    onResume: vi.fn<() => void>(),
    onRestart: vi.fn<() => void>(),
    onExit: vi.fn<() => void>(),
  };
  render(<PauseMenu open={open} {...handlers} />);
  return handlers;
}

describe('PauseMenu', () => {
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
  });

  it('starts on Resume, so Enter carries on', async () => {
    const user = userEvent.setup();
    const { onResume } = renderMenu();
    await screen.findByRole('dialog');

    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Resume' })).toHaveFocus());
    await user.keyboard('{Enter}');

    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it('resumes on Escape', async () => {
    const user = userEvent.setup();
    const { onResume } = renderMenu();
    await screen.findByRole('dialog');

    await user.keyboard('{Escape}');

    expect(onResume).toHaveBeenCalledTimes(1);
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
