import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OnlineMatch } from '@/modules/game/components/OnlineMatch';
import { OnlinePage } from '@/modules/game/components/OnlinePage';
import type { Loadout } from '@/modules/game/lib/content';

const PICK: Loadout = { character: 'player', weapons: ['laser'], drones: [] };
const OTHER: Loadout = { ...PICK, weapons: ['compact-gun', 'c4'] };

/** The loadout's screen stands in: it picks `OTHER`. */
const picker = (done: (picked: Loadout) => void) => (
  <button type="button" onClick={() => done(OTHER)}>
    pick
  </button>
);

type MatchProps = ComponentProps<typeof OnlineMatch>;

// The match stands in: what the page started it with, and its way back.
const matches = vi.hoisted(() => ({ made: [] as MatchProps[] }));
vi.mock('@/modules/game/components/OnlineMatch', () => ({
  OnlineMatch: (props: MatchProps) => {
    matches.made.push(props);
    return (
      <div>
        <p>match {JSON.stringify(props.destination)}</p>
        <button type="button" onClick={props.onLobby}>
          lobby
        </button>
        <button type="button" onClick={() => props.onRoom('L2345A')}>
          seated
        </button>
      </div>
    );
  },
}));

const router = vi.hoisted(() => ({ navigate: vi.fn<(options: unknown) => Promise<void>>() }));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => router.navigate,
}));

vi.mock('@/modules/auth/components/AuthProvider', () => ({
  useAuth: () => ({ state: { status: 'signed-in', user: { uid: 'u1' } } }),
}));
vi.mock('@/modules/auth/hooks/useAdminStatus', () => ({
  useAdminStatus: () => ({ isAdmin: false, pending: false }),
}));

beforeEach(() => {
  matches.made = [];
  router.navigate.mockReset();
  router.navigate.mockResolvedValue(undefined);
});

describe('OnlinePage', () => {
  it('shows the lobby, and makes a room on the game’s level', async () => {
    render(<OnlinePage loadout={PICK} picker={picker} />);
    await userEvent.click(screen.getByRole('button', { name: 'Create a room' }));

    expect(screen.getByText('match {"room":null,"level":"yard"}')).toBeInTheDocument();
    expect(matches.made.at(-1)).toMatchObject({ uid: 'u1', detailed: false });
  });

  it('joins at once the room a link names, in capitals', () => {
    render(<OnlinePage room="l2345a" loadout={PICK} picker={picker} />);
    expect(screen.getByText('match {"room":"L2345A"}')).toBeInTheDocument();
  });

  it('plays her last pick, also in a link’s room', () => {
    render(<OnlinePage room="L2345A" loadout={PICK} picker={picker} />);
    expect(matches.made.at(-1)?.loadout).toBe(PICK);
  });

  it('changes what she plays with from the lobby, for the matches after', async () => {
    render(<OnlinePage loadout={PICK} picker={picker} />);
    await userEvent.click(screen.getByRole('button', { name: 'Change loadout' }));
    expect(screen.queryByRole('button', { name: 'Create a room' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'pick' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create a room' }));
    expect(matches.made.at(-1)?.loadout).toBe(OTHER);
  });

  it('stays in the lobby for a link whose code is not one', () => {
    render(<OnlinePage room="nope" loadout={PICK} picker={picker} />);
    expect(screen.getByRole('button', { name: 'Create a room' })).toBeInTheDocument();
    expect(screen.getByText('A room’s code is 6 letters or digits.')).toBeInTheDocument();
  });

  it('names the room in the address once seated, and takes it off going back', async () => {
    render(<OnlinePage room="L2345A" loadout={PICK} picker={picker} />);
    await userEvent.click(screen.getByRole('button', { name: 'seated' }));
    expect(router.navigate).toHaveBeenLastCalledWith({
      to: '/play',
      search: { room: 'L2345A' },
      replace: true,
    });

    await userEvent.click(screen.getByRole('button', { name: 'lobby' }));
    expect(router.navigate).toHaveBeenLastCalledWith({ to: '/play', search: {}, replace: true });
    expect(screen.getByRole('button', { name: 'Create a room' })).toBeInTheDocument();
  });
});
