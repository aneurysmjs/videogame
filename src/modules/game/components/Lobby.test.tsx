import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Lobby } from '@/modules/game/components/Lobby';

function lobby(initialCode?: string) {
  const onCreate = vi.fn<() => void>();
  const onJoin = vi.fn<(code: string) => void>();
  const onChangeLoadout = vi.fn<() => void>();
  render(
    <Lobby
      initialCode={initialCode}
      loadout={{
        character: 'player',
        weapons: ['compact-gun', 'c4'],
        drones: ['sentinel', 'sentinel'],
      }}
      onChangeLoadout={onChangeLoadout}
      onCreate={onCreate}
      onJoin={onJoin}
    />,
  );
  return { onCreate, onJoin, onChangeLoadout };
}

describe('Lobby', () => {
  it('says what she plays with, and lets her change it', async () => {
    const { onChangeLoadout } = lobby();
    const hers = screen.getByRole('region', { name: 'Your loadout' });
    expect(hers).toHaveTextContent(/Assault rifle and C4/);
    expect(hers).toHaveTextContent(/×2/);

    await userEvent.click(screen.getByRole('button', { name: 'Change loadout' }));
    expect(onChangeLoadout).toHaveBeenCalledOnce();
  });

  it('creates a room', async () => {
    const { onCreate } = lobby();
    await userEvent.click(screen.getByRole('button', { name: 'Create a room' }));
    expect(onCreate).toHaveBeenCalledOnce();
  });

  it('joins a room by its code, put in capitals', async () => {
    const { onJoin } = lobby();
    await userEvent.type(screen.getByLabelText('Room code'), ' l7qf 3m{Enter}');
    expect(onJoin).toHaveBeenCalledExactlyOnceWith('L7QF3M');
  });

  it('refuses a code of the wrong shape, without asking anyone', async () => {
    const { onJoin } = lobby();
    const field = screen.getByLabelText('Room code');
    await userEvent.type(field, 'L7QF');
    await userEvent.click(screen.getByRole('button', { name: 'Join' }));

    expect(onJoin).not.toHaveBeenCalled();
    expect(screen.getByText('A room’s code is 6 letters or digits.')).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    await userEvent.type(field, '3M');
    expect(screen.queryByText('A room’s code is 6 letters or digits.')).not.toBeInTheDocument();
  });

  it('says so of a link whose code is not one, with the code in the field to fix', () => {
    lobby('L7Q-F3M');
    expect(screen.getByLabelText('Room code')).toHaveValue('L7Q-F3M');
    expect(screen.getByText('A room’s code is 6 letters or digits.')).toBeInTheDocument();
  });
});
