import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { GameToolbar } from '@/modules/game/components/GameToolbar';

describe('GameToolbar', () => {
  it('gives a player Help and the menu alone', () => {
    render(<GameToolbar onOpenMenu={vi.fn<() => void>()} onOpenHelp={vi.fn<() => void>()} />);
    const buttons = within(screen.getByRole('toolbar', { name: 'Game' })).getAllByRole('button');

    expect(buttons.map((button) => button.textContent)).toEqual(['Help', 'MenuEsc']);
  });

  it('puts the tools it is given before the menu', () => {
    render(
      <GameToolbar
        onOpenMenu={vi.fn<() => void>()}
        onOpenHelp={vi.fn<() => void>()}
        tools={<button>Tool</button>}
      />,
    );
    const buttons = within(screen.getByRole('toolbar', { name: 'Game' })).getAllByRole('button');

    expect(buttons.map((button) => button.textContent)).toEqual(['Tool', 'Help', 'MenuEsc']);
  });

  it('opens the menu, or Help', async () => {
    const user = userEvent.setup();
    const onOpenMenu = vi.fn<() => void>();
    const onOpenHelp = vi.fn<() => void>();
    render(<GameToolbar onOpenMenu={onOpenMenu} onOpenHelp={onOpenHelp} />);

    await user.click(screen.getByRole('button', { name: /Menu/ }));
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
    expect(onOpenHelp).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Help' }));
    expect(onOpenHelp).toHaveBeenCalledTimes(1);
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
  });
});
