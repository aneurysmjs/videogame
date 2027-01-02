import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OnlineMatch } from '@/modules/game/components/OnlineMatch';
import type { CreateOnlineGameParams } from '@/modules/game/engine/createOnlineGame';
import type {
  NetStats,
  PlayConnectionEvents,
  PlayConnectionParams,
} from '@/modules/game/infra/playConnection';
import type { PlayDestination } from '@/modules/game/infra/playTickets';
import { QUALITY_STORAGE_KEY, saveQualityTier } from '@/modules/game/infra/quality.storage';
import type { Loadout } from '@/modules/game/lib/content';
import {
  PROTOCOL_VERSION,
  type RosterSeat,
  type StateMessage,
  type WelcomeMessage,
} from '@/modules/game/lib/online/protocol';
import { NOTHING_PRESSED, type StepControls } from '@/modules/game/lib/onlineClient/inputs';
import { testState } from '@/modules/game/lib/onlineClient/testStates';
import { QUALITIES } from '@/modules/game/lib/quality';

const NO_STATS: NetStats = {
  roundTrip: 42,
  states: { count: 60, bytes: 38_000 },
  received: { count: 61, bytes: 38_200 },
  sinceState: 16,
  unread: 0,
};

/** The connection stands in: the test says what the server does. */
const net = vi.hoisted(() => ({
  params: null as PlayConnectionParams | null,
  send: vi.fn<(controls: StepControls) => void>(),
  leave: vi.fn<() => void>(),
  dispose: vi.fn<() => void>(),
  noteMark: vi.fn<() => void>(),
  stats: null as NetStats | null,
}));
vi.mock('@/modules/game/infra/playConnection', () => ({
  createPlayConnection: (params: PlayConnectionParams) => {
    net.params = params;
    return {
      send: net.send,
      leave: net.leave,
      dispose: net.dispose,
      noteMark: net.noteMark,
      stats: () => net.stats,
    };
  },
}));

/** The game stands in too (jsdom has no WebGL). */
const game = vi.hoisted(() => ({
  params: null as CreateOnlineGameParams | null,
  welcome: vi.fn<(message: WelcomeMessage) => void>(),
  state: vi.fn<(message: StateMessage) => void>(),
  roster: vi.fn<(seats: readonly (RosterSeat | null)[]) => void>(),
  setLabels: vi.fn<(labels: readonly (string | null)[]) => void>(),
  setActive: vi.fn<(active: boolean) => void>(),
  play: vi.fn<() => void>(),
  dispose: vi.fn<() => void>(),
}));
vi.mock('@/modules/game/engine/createOnlineGame', () => ({
  createOnlineGame: (_container: HTMLElement, params: CreateOnlineGameParams) => {
    game.params = params;
    return {
      welcome: game.welcome,
      state: game.state,
      roster: game.roster,
      setLabels: game.setLabels,
      setActive: game.setActive,
      play: game.play,
      bufferDepth: () => 3,
      predictionStats: () => ({
        ahead: 175,
        corrections: {
          rules: { count: 1, largest: 0.0003 },
          network: { count: 3, largest: 0.1012 },
          match: { count: 2, largest: 1.5 },
        },
        weapon: { rules: 0, network: 4, match: 7 },
      }),
      dispose: game.dispose,
    };
  },
}));

/** What the page says when a match cannot be drawn. */
const CANNOT_START = 'The game couldn’t start. Your browser may not support WebGL.';

const PICK: Loadout = { character: 'player', weapons: ['laser', 'compact-gun'], drones: [] };
const ANA: RosterSeat = { name: 'ana', connected: true, loadout: PICK };
const BEN: RosterSeat = { name: 'ben', connected: true, loadout: PICK };

const WELCOME: WelcomeMessage = {
  t: 'welcome',
  v: PROTOCOL_VERSION,
  room: 'L2345A',
  level: 'yard',
  seats: [ANA, null],
  you: 0,
  tick: 100,
  tickRate: 60,
  sendRate: 60,
  returning: false,
  loadoutRefused: false,
  resume: 'token',
};

beforeEach(() => {
  net.params = null;
  net.stats = NO_STATS;
  game.params = null;
  for (const mock of [net.send, net.leave, net.dispose, net.noteMark, ...Object.values(game)]) {
    if (typeof mock === 'function' && 'mockClear' in mock) {
      mock.mockClear();
    }
  }
});

function events(): PlayConnectionEvents {
  return net.params?.events ?? {};
}

interface MatchOptions {
  destination?: PlayDestination;
  detailed?: boolean;
}

function match({
  destination = { room: null, level: 'yard' },
  detailed = false,
}: MatchOptions = {}) {
  const props = {
    onRoom: vi.fn<(code: string) => void>(),
    onStart: vi.fn<(destination: PlayDestination) => void>(),
    onLobby: vi.fn<() => void>(),
  };
  const view = render(
    <OnlineMatch
      uid="u1"
      loadout={PICK}
      destination={destination}
      detailed={detailed}
      {...props}
    />,
  );
  return { ...props, view };
}

/** The server seats the player: the connection says so, and the game is made. */
async function seat(welcome: WelcomeMessage = WELCOME) {
  act(() => {
    events().onStatus?.({ kind: 'playing' });
    events().onWelcome?.(welcome);
  });
  await screen.findByText('Click to play');
}

describe('OnlineMatch', () => {
  it('connects for the player, to the room asked for', () => {
    match({ destination: { room: 'L2345A' } });
    expect(net.params).toMatchObject({
      uid: 'u1',
      destination: { room: 'L2345A' },
      loadout: PICK,
    });
    expect(screen.getByText('Connecting…')).toBeInTheDocument();
  });

  it('once seated, shows the room and its seats, and draws the welcome’s level', async () => {
    const { onRoom } = match();
    await seat();

    expect(onRoom).toHaveBeenCalledWith('L2345A');
    expect(screen.getByRole('heading', { name: 'Room L2345A' })).toBeInTheDocument();
    const seats = within(screen.getByRole('list', { name: 'Players' }));
    expect(seats.getByText('ana (you)')).toBeInTheDocument();
    expect(seats.getByText('Free seat')).toBeInTheDocument();
    expect(
      screen.getByText('Waiting for someone to join: send them the link.'),
    ).toBeInTheDocument();
    expect(game.params?.level).toBe('yard');
    expect(game.welcome).toHaveBeenCalledWith(WELCOME);
  });

  it('hands the states to the game, and the game’s inputs to the connection', async () => {
    match();
    await seat();
    const state: StateMessage = testState(101, [null, null]);
    events().onState?.(state);
    const controls: StepControls = {
      ...NOTHING_PRESSED,
      seen: null,
      yaw: 0,
      aim: { origin: { x: 0, y: 2, z: 0 }, direction: { x: 0, y: 0, z: -1 }, near: 1 },
    };
    game.params?.events?.onInput?.(controls);

    expect(game.state).toHaveBeenCalledWith(state);
    expect(net.send).toHaveBeenCalledWith(controls);
  });

  it('a new welcome starts the game’s buffer again, with no new game', async () => {
    match();
    await seat();
    act(() => events().onWelcome?.({ ...WELCOME, returning: true }));

    expect(game.welcome).toHaveBeenCalledTimes(2);
  });

  it('says who joined, who is reconnecting and who left, and tags the other player', async () => {
    match();
    await seat();
    act(() => events().onRoster?.([ANA, BEN]));
    expect(screen.getByText('ben joined')).toBeInTheDocument();
    expect(game.setLabels).toHaveBeenLastCalledWith([null, 'ben']);

    act(() => events().onRoster?.([ANA, { ...BEN, connected: false }]));
    expect(screen.getByText('ben is reconnecting')).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Players' })).getByText('reconnecting'),
    ).toBeInTheDocument();

    act(() => events().onRoster?.([ANA, null]));
    expect(screen.getByText('ben left')).toBeInTheDocument();
  });

  it('tells the game who sits where as it changes, before it tags them', async () => {
    match();
    await seat();
    act(() => events().onRoster?.([ANA, BEN]));

    expect(game.roster).toHaveBeenCalledExactlyOnceWith([ANA, BEN]);
    expect(game.roster.mock.invocationCallOrder[0]).toBeLessThan(
      game.setLabels.mock.invocationCallOrder.at(-1) ?? 0,
    );
  });

  it('shows her health and the weapons the server has her play, as the game reports them', async () => {
    match();
    await seat({
      ...WELCOME,
      seats: [{ ...ANA, loadout: { ...PICK, weapons: ['compact-gun', 'c4'] } }, null],
    });

    const weapons = within(screen.getByRole('list', { name: 'Weapons' }));
    expect(weapons.getAllByRole('listitem')).toHaveLength(2);
    expect(weapons.queryByText(/laser/i)).not.toBeInTheDocument();
    act(() => game.params?.events?.onHealthRetuned?.(61));
    expect(screen.getByText('61')).toBeInTheDocument();
    act(() => game.params?.events?.onPlayerHealth?.(0));
    expect(screen.getByText(/You’re down/)).toBeInTheDocument();
    // No enemies online: no score.
    expect(screen.queryByText(/Enemies/)).not.toBeInTheDocument();
  });

  it('says so when the server did not allow her loadout, and not otherwise', async () => {
    const warning = vi.spyOn(toast, 'warning');
    match();
    await seat();
    expect(warning).not.toHaveBeenCalled();

    act(() => events().onWelcome?.({ ...WELCOME, loadoutRefused: true }));
    expect(warning).toHaveBeenCalledExactlyOnceWith(
      'The server didn’t allow your loadout, so you play this character’s own.',
    );
    warning.mockRestore();
  });

  it('calls a player without a handle by their seat', async () => {
    match();
    await seat();
    act(() => events().onRoster?.([ANA, { ...BEN, name: null }]));
    expect(game.setLabels).toHaveBeenLastCalledWith([null, 'Player 2']);
  });

  it('shows the reconnecting line while the connection returns to the seat', async () => {
    match();
    await seat();
    act(() => events().onStatus?.({ kind: 'reconnecting' }));
    expect(screen.getByText('Reconnecting…')).toBeInTheDocument();
  });

  it('opens the menu as the mouse is let go: the match goes on, and Leave leaves', async () => {
    match();
    await seat();
    act(() => game.params?.events?.onPointerLock?.(true));
    act(() => game.params?.events?.onPointerLock?.(false));

    expect(screen.getByRole('dialog', { name: 'Menu' })).toBeInTheDocument();
    expect(game.setActive).toHaveBeenLastCalledWith(false);
    await userEvent.click(screen.getByRole('button', { name: 'Leave the room' }));
    expect(net.leave).toHaveBeenCalledOnce();
  });

  it('goes back to the lobby once the player has left', async () => {
    const { onLobby } = match();
    await seat();
    act(() => events().onStatus?.({ kind: 'ended', ending: 'left' }));
    expect(onLobby).toHaveBeenCalledOnce();
  });

  it('offers to rejoin a room whose connection was lost, or to go back', async () => {
    const { onStart, onLobby } = match();
    await seat();
    act(() => events().onStatus?.({ kind: 'ended', ending: 'lost' }));

    const card = within(screen.getByRole('alertdialog', { name: 'Lost the connection.' }));
    await userEvent.click(card.getByRole('button', { name: 'Rejoin' }));
    expect(onStart).toHaveBeenCalledWith({ room: 'L2345A' });
    await userEvent.click(card.getByRole('button', { name: 'Back to the lobby' }));
    expect(onLobby).toHaveBeenCalledOnce();
  });

  it('offers a new room when no room has the code', async () => {
    const { onStart } = match({ destination: { room: 'ZZZZZZ' } });
    act(() => events().onStatus?.({ kind: 'ended', ending: 'room_not_found' }));

    await userEvent.click(screen.getByRole('button', { name: 'Create a room' }));
    expect(onStart).toHaveBeenCalledWith({ room: null, level: 'yard' });
  });

  it('offers nothing but the lobby to a game opened somewhere else', async () => {
    match();
    await seat();
    act(() => events().onStatus?.({ kind: 'ended', ending: 'replaced' }));

    const card = within(screen.getByRole('alertdialog'));
    expect(card.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Back to the lobby',
    ]);
  });

  it('says why the API gave no ticket', () => {
    match();
    act(() => events().onStatus?.({ kind: 'ended', ending: 'switched_off' }));
    expect(screen.getByText('Online play isn’t switched on yet.')).toBeInTheDocument();
  });

  it('shows every player the round trip, and the admin what comes in', async () => {
    match({ detailed: true });
    await seat();
    const readout = within(screen.getByLabelText('Connection'));
    expect(readout.getByText('42 ms')).toBeInTheDocument();
    expect(readout.getByText('50 ms')).toBeInTheDocument();
    expect(readout.getByText('60/s')).toBeInTheDocument();
    expect(readout.getByText('38.2 KB/s')).toBeInTheDocument();
    expect(readout.getByText('175 ms')).toBeInTheDocument();
    expect(readout.getByText('1, largest 0.03 cm')).toBeInTheDocument();
    expect(readout.getByText('3, largest 10.12 cm')).toBeInTheDocument();
    expect(readout.getByText('2, largest 150.00 cm')).toBeInTheDocument();
    const shots = ['rules', 'network', 'match'].map(
      (why) => readout.getByText(`Shots corrected, ${why}`).nextElementSibling?.textContent,
    );
    expect(shots).toEqual(['0', '4', '7']);
  });

  it('shows a player only the round trip', async () => {
    match();
    await seat();
    expect(screen.getByText('42 ms')).toBeInTheDocument();
    expect(screen.queryByText('60/s')).not.toBeInTheDocument();
    expect(screen.queryByText('175 ms')).not.toBeInTheDocument();
  });

  it('tells the server of each glitch marked, and says "Marked" for a second', async () => {
    match();
    await seat();
    vi.useFakeTimers();
    try {
      act(() => game.params?.events?.onMark?.());
      act(() => vi.advanceTimersByTime(600));
      act(() => game.params?.events?.onMark?.());

      expect(net.noteMark).toHaveBeenCalledTimes(2);
      expect(screen.getByText('Marked')).toBeInTheDocument();
      // A second from the last mark, not the first.
      act(() => vi.advanceTimersByTime(999));
      expect(screen.getByText('Marked')).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(1));
      expect(screen.queryByText('Marked')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('draws with today’s renderer: the game is given nothing to make another with', async () => {
    match();
    await seat();

    expect(game.params?.drawer).toBeUndefined();
  });

  it('draws the match with the device’s own tier while this browser keeps none', async () => {
    match();
    await seat();

    expect(game.params?.quality).toBe(QUALITIES.medium);
  });

  it('draws the match with the tier this browser keeps, as single-player is', async () => {
    localStorage.setItem(QUALITY_STORAGE_KEY, 'high');

    match();
    await seat();

    expect(game.params?.quality).toBe(QUALITIES.high);
    localStorage.clear();
  });

  it('keeps the tier it opened with: a pick made in the middle makes no match again', async () => {
    match();
    await seat();
    const made = game.params;

    act(() => saveQualityTier('low'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(game.params).toBe(made);
    expect(game.dispose).not.toHaveBeenCalled();
    localStorage.clear();
  });

  it('says the match cannot be drawn when its renderer cannot start, and lets go of its view', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    match();
    await seat();
    expect(screen.queryByText(CANNOT_START)).not.toBeInTheDocument();

    act(() => game.params?.events?.onFailure?.(new Error('No adapter, and no WebGL 2 either')));

    expect(await screen.findByText(CANNOT_START)).toBeInTheDocument();
    expect(game.dispose).toHaveBeenCalledOnce();
    // The room is still the player's: only its view is gone.
    expect(net.dispose).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('says so when the device is lost in the middle of a match, and takes no more states', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { view } = match();
    await seat();

    act(() => game.params?.events?.onFailure?.(new Error('The WebGPU device was lost')));
    await screen.findByText(CANNOT_START);
    game.state.mockClear();
    act(() => events().onState?.({ t: 'state' } as StateMessage));

    expect(game.state).not.toHaveBeenCalled();

    // Leaving after lets go of nothing twice.
    view.unmount();
    expect(game.dispose).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
  });

  it('leaves, and lets go of the game, when it goes', async () => {
    const { view } = match();
    await seat();
    view.unmount();

    expect(net.dispose).toHaveBeenCalledOnce();
    expect(game.dispose).toHaveBeenCalledOnce();
  });
});
