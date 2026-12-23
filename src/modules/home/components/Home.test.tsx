import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError } from '@/lib/apiClient';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
import { authKeys } from '@/modules/auth/hooks/authKeys';
import type { SyncAccountParams } from '@/modules/auth/infra/account';
import type { Account, AccountRole } from '@/modules/auth/infra/users.types';
import type { AuthUser } from '@/modules/auth/lib/user';
import type { GameView } from '@/modules/game/components/GameView';
import type { GameRuns } from '@/modules/game/hooks/useGameRuns';
import { CONTENT, DEFAULT_TUNING, GAME_LEVEL } from '@/modules/game/infra/content';
import { PORTRAITS } from '@/modules/game/infra/portraits';
import type { StartedRun, StartRunParams } from '@/modules/game/infra/runsRepository';
import { defaultCharacter } from '@/modules/game/lib/loadout';
import type { Tuning } from '@/modules/game/lib/tuning';
import { findWeapon } from '@/modules/game/lib/weaponRegistry';
import { Home } from '@/modules/home/components/Home';
import { PICKS_STORAGE_KEY } from '@/modules/loadout/infra/loadout.storage';
import {
  loadDraftMark,
  loadTuning,
  saveTuning,
  TUNING_STORAGE_KEY,
} from '@/modules/studio/infra/tuning.storage';
import type {
  GetTuningDraftParams,
  SendTuningDraftParams,
} from '@/modules/studio/infra/tuningDraftRepository';
import type { AccountDraft } from '@/modules/studio/lib/tuningDraft';

// Firebase stands in: the test plays the session.
const firebase = vi.hoisted(() => ({
  report: undefined as ((user: AuthUser | null) => void) | undefined,
}));

vi.mock('@/modules/auth/infra/auth', () => ({
  watchUser: (onChange: (user: AuthUser | null) => void) => {
    firebase.report = onChange;
    return () => {};
  },
  signInWithGoogle: async () => {},
  signOut: async () => {},
}));

// The API stands in: no API unless a test sets one up (`config`), and the account its sync answers.
const api = vi.hoisted(() => ({
  config: { ok: false, reason: 'unset' } as {
    ok: boolean;
    baseUrl?: string;
    reason?: 'unset' | 'invalid';
  },
  syncAccount: vi.fn<(params: SyncAccountParams) => Promise<Account>>(),
  getTuningDraft: vi.fn<(params: GetTuningDraftParams) => Promise<AccountDraft>>(),
  sendTuningDraft: vi.fn<(params: SendTuningDraftParams) => Promise<AccountDraft>>(),
  startRun: vi.fn<(params: StartRunParams) => Promise<StartedRun>>(),
}));

vi.mock('@/lib/apiConfig', () => ({ API_CONFIG: api.config }));
vi.mock('@/modules/auth/infra/account', () => ({ syncAccount: api.syncAccount }));
vi.mock('@/modules/studio/infra/tuningDraftRepository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/studio/infra/tuningDraftRepository')>()),
  getTuningDraft: api.getTuningDraft,
  sendTuningDraft: api.sendTuningDraft,
}));
vi.mock('@/modules/game/infra/runsRepository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/game/infra/runsRepository')>()),
  startRun: api.startRun,
}));

// The game itself (three.js) stays out: what matters is whether it is shown, and how, with what
// loadout (who plays, and what), and how many times a game was started (`mounts`). Its "Change
// loadout" is the real one's callback, from either place it is in.
const games = vi.hoisted(() => ({ mounts: 0, runs: undefined as GameRuns | undefined }));

vi.mock('@/modules/game/components/GameView', async () => {
  const { useState } = await import('react');

  return {
    GameView: ({
      tuning = DEFAULT_TUNING,
      tools,
      runs,
      loadout,
      onChangeLoadout,
    }: Parameters<typeof GameView>[0]) => {
      const [game] = useState(() => ++games.mounts);
      games.runs = runs;

      return (
        <div role="application" aria-label="Game">
          <p>
            game {game}: {tools ? 'editor' : 'no editor'}, {tuning.squad.volleyGap} s between turns
          </p>
          <p>playing {loadout?.character}</p>
          <p>carrying {loadout?.weapons.join(', ')}</p>
          <p>flying {loadout?.drones.join(', ')}</p>
          {onChangeLoadout && (
            <button type="button" onClick={onChangeLoadout}>
              Change loadout
            </button>
          )}
        </div>
      );
    },
  };
});

// The engine's code is fetched while the screen shows: counted here, never fetched in jsdom.
const engine = vi.hoisted(() => ({ preloads: 0 }));
vi.mock('@/modules/game/infra/loadEngine', () => ({
  preloadEngine: () => {
    engine.preloads += 1;
    return () => {};
  },
}));

/** Her assault rifle, which she carries on key 1 as shipped. */
const RIFLE = defaultCharacter(CONTENT).loadout.weapons[0];

/** The two characters shipped, in their order: Alice, then Moltar. */
const [ALICE, MOLTAR] = CONTENT.characters;

/**
 * The draft this browser holds: an admin's game starts from it. Their assault rifle does 31
 * damage (its file says 25), and Moltar has 150 health (his file says 125), which their screen
 * shows.
 */
const saved: Tuning = {
  ...DEFAULT_TUNING,
  squad: { ...DEFAULT_TUNING.squad, volleyGap: 1.5 },
  weapons: { ...DEFAULT_TUNING.weapons, [RIFLE]: { speed: 60, damage: 31 } },
  characters: {
    ...DEFAULT_TUNING.characters,
    [MOLTAR.id]: { ...DEFAULT_TUNING.characters[MOLTAR.id], health: 150 },
  },
};

/** The admin's account's copy, its drones taking turns `volleyGap` apart. */
const onTheAccount = (volleyGap: number): AccountDraft => ({
  tuning: { ...DEFAULT_TUNING, squad: { ...DEFAULT_TUNING.squad, volleyGap } },
  updatedAt: '2026-12-17T12:00:00+00:00',
});

const player = (email: string): AuthUser => ({
  uid: email,
  name: 'Player',
  email,
  photoUrl: null,
});

/** The account the API keeps for `user`, with `role`. */
const accountOf = (user: AuthUser, role: AccountRole): Account => ({
  id: '0f8fad5b-d9cb-469f-a165-70867728950e',
  firebase_uid: user.uid,
  email: user.email ?? '',
  created_at: '2026-12-13T10:00:00Z',
  updated_at: '2026-12-13T10:00:00Z',
  handle: null,
  role,
});

let queryClient: QueryClient;

// Home loads the admin's game lazily, and with it the studio's modules. The first admin test to
// render it would pay for that import inside its 1 s wait for the game, which a slow runner can
// run past: so it is loaded once here, where a hook has 10 s, and every wait times only the game.
beforeAll(async () => {
  await import('@/modules/studio/components/AdminGame');
});

beforeEach(() => {
  firebase.report = undefined;
  games.mounts = 0;
  games.runs = undefined;
  engine.preloads = 0;
  Object.assign(api.config, { ok: false, baseUrl: undefined, reason: 'unset' });
  api.syncAccount.mockReset();
  api.getTuningDraft.mockReset().mockResolvedValue({ tuning: null, updatedAt: null });
  api.sendTuningDraft.mockReset().mockResolvedValue(onTheAccount(1.5));
  api.startRun.mockReset().mockResolvedValue({ id: 'run-1' });
  queryClient = new QueryClient();
  saveTuning(saved);
});

afterEach(() => {
  queryClient.clear();
  vi.unstubAllEnvs();
  localStorage.clear();
});

/** A build that calls the API, which syncs each account as `sync` says. */
function withApi(sync: (params: SyncAccountParams) => Promise<Account>) {
  Object.assign(api.config, { ok: true, baseUrl: 'https://api.example.com', reason: undefined });
  api.syncAccount.mockImplementation(sync);
}

function page() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Home />
      </AuthProvider>
    </QueryClientProvider>
  );
}

async function renderHome(user: AuthUser | null) {
  const view = render(page());
  await vi.waitFor(() => expect(firebase.report).toBeDefined());
  act(() => firebase.report?.(user));

  return view;
}

/** The setup screen's Start, once it shows. */
const findStart = () => screen.findByRole('button', { name: 'Start' });

/** Start pressed on the setup screen, as the player would first: Enter, Start having the focus. */
async function startFromTheScreen() {
  expect(await findStart()).toHaveFocus();
  await userEvent.setup().keyboard('{Enter}');
}

/**
 * Start pressed on the admin's screen: theirs once their role and draft are in (their rifle's
 * damage the draft's), not the player's screen shown while the account's sync is on its way.
 */
async function startAsAdmin() {
  await vi.waitFor(() => expect(statOf('Assault rifle', 'Damage')).toBe('31'));
  await startFromTheScreen();
}

/** The number a weapon's card shows for `row`, on the setup screen. */
function statOf(label: string, row: string) {
  const card = screen.getByRole('button', { name: new RegExp(`^${label}( |$)`) }).closest('li');

  return within(card!).getByText(row).nextSibling?.textContent;
}

/** A character's radio on the setup screen, by his name. */
const characterRadio = (label: string) => screen.getByRole('radio', { name: label });

/** The health a character's card shows, on the setup screen. */
function healthOf(label: string) {
  return within(characterRadio(label).closest('label')!).getByText('Health').nextSibling
    ?.textContent;
}

describe('Home', () => {
  it('shows neither the landing page nor the game until Firebase knows who it is', () => {
    render(page());

    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(screen.queryByRole('application')).not.toBeInTheDocument();
  });

  it('shows the landing page, with the way in, to a visitor', async () => {
    await renderHome(null);

    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in with Google to play' })).toBeEnabled();
    expect(screen.queryByRole('application')).not.toBeInTheDocument();
  });

  it('shows a signed-in player the setup screen first, her own pick on it and Start focused', async () => {
    await renderHome(player('ada@gmail.com'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Loadout' })).toBeInTheDocument();
    expect(await findStart()).toHaveFocus();
    expect(screen.getByRole('radio', { name: /^Key 1 Assault rifle$/ })).toBeInTheDocument();
    expect(screen.queryByRole('application')).not.toBeInTheDocument();
    // The game's code is fetched while she picks.
    expect(engine.preloads).toBe(1);
  });

  it('starts the game on Enter with the pick, the default settings and no editor', async () => {
    await renderHome(player('ada@gmail.com'));

    await startFromTheScreen();

    const game = screen.getByRole('application', { name: 'Game' });
    expect(game).toHaveTextContent(
      `game 1: no editor, ${DEFAULT_TUNING.squad.volleyGap} s between turns`,
    );
    expect(game).toHaveTextContent(
      `carrying ${defaultCharacter(CONTENT).loadout.weapons.join(', ')}`,
    );
    // Her own drones: a pick kept before drones were picked has none.
    expect(game).toHaveTextContent(`flying ${defaultCharacter(CONTENT).loadout.drones.join(', ')}`);
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  });

  it('shows the screen again on Change loadout, and plays the new pick from it', async () => {
    const user = userEvent.setup();
    await renderHome(player('ada@gmail.com'));
    await startFromTheScreen();

    await user.click(screen.getByRole('button', { name: 'Change loadout' }));

    expect(await findStart()).toHaveFocus();
    expect(screen.queryByRole('application')).not.toBeInTheDocument();
    expect(engine.preloads).toBe(2);
    await user.click(screen.getByRole('button', { name: /^Laser( |$)/ }));
    await user.click(await findStart());

    expect(screen.getByRole('application', { name: 'Game' })).toHaveTextContent(
      `game 2: no editor`,
    );
    expect(screen.getByText(`carrying ${RIFLE}, laser`)).toBeInTheDocument();
  });

  it('shows each shipped character’s portrait on his card, and the one picked large', async () => {
    await renderHome(player('ada@gmail.com'));
    expect(await findStart()).toHaveFocus();

    for (const { id, label } of [ALICE, MOLTAR]) {
      expect(PORTRAITS[id]).toBeDefined();
      expect(characterRadio(label).closest('label')!.querySelector('img')).toHaveAttribute(
        'src',
        PORTRAITS[id],
      );
    }
    expect(screen.getByRole('figure', { name: ALICE.label }).querySelector('img')).toHaveAttribute(
      'src',
      PORTRAITS[ALICE.id],
    );
  });

  it('plays Moltar’s own loadout once he is picked, then Start', async () => {
    const user = userEvent.setup();
    await renderHome(player('ada@gmail.com'));
    expect(await findStart()).toHaveFocus();
    expect(characterRadio(ALICE.label)).toBeChecked();
    expect(healthOf(MOLTAR.label)).toBe(String(DEFAULT_TUNING.characters[MOLTAR.id].health));

    await user.click(characterRadio(MOLTAR.label));
    await user.click(await findStart());

    const game = screen.getByRole('application', { name: 'Game' });
    expect(game).toHaveTextContent(`playing ${MOLTAR.id}`);
    expect(game).toHaveTextContent(`carrying ${MOLTAR.loadout.weapons.join(', ')}`);
  });

  it('opens the screen on him again on Change loadout, Start focused', async () => {
    const user = userEvent.setup();
    await renderHome(player('ada@gmail.com'));
    await user.click(await screen.findByRole('radio', { name: MOLTAR.label }));
    await user.click(await findStart());

    await user.click(screen.getByRole('button', { name: 'Change loadout' }));

    expect(await findStart()).toHaveFocus();
    expect(characterRadio(MOLTAR.label)).toBeChecked();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('application', { name: 'Game' })).toHaveTextContent(
      `playing ${MOLTAR.id}`,
    );
  });

  it('opens on the last character picked on a reload', async () => {
    const user = userEvent.setup();
    const first = await renderHome(player('ada@gmail.com'));
    await user.click(await screen.findByRole('radio', { name: MOLTAR.label }));
    first.unmount();
    firebase.report = undefined;

    await renderHome(player('ada@gmail.com'));

    const start = await findStart();
    expect(start).toHaveFocus();
    expect(characterRadio(MOLTAR.label)).toBeChecked();
    const [one, two] = MOLTAR.loadout.weapons.map((id) => findWeapon(CONTENT.weapons, id)?.label);
    // His own drones, two of one type (the content has two, so the bar says them): "Sentinel ×2".
    const [drone, ...others] = new Set(MOLTAR.loadout.drones);
    expect(others).toEqual([]);
    const squad = `${CONTENT.drones.find(({ id }) => id === drone)?.label}\u00a0×${MOLTAR.loadout.drones.length}`;
    expect(start).toHaveAccessibleDescription(
      `You play ${MOLTAR.label} with ${one} and ${two}. Drones: ${squad}.`,
    );
  });

  it('shows the screen again on a reload, the last pick on it', async () => {
    const user = userEvent.setup();
    const first = await renderHome(player('ada@gmail.com'));
    await user.click(await screen.findByRole('button', { name: /^Laser( |$)/ }));
    first.unmount();
    firebase.report = undefined;

    await renderHome(player('ada@gmail.com'));

    expect(await findStart()).toHaveFocus();
    expect(screen.getByRole('radio', { name: 'Key 2 Laser' })).toBeInTheDocument();
    // Kept with her own drones, as no drone was picked.
    expect(JSON.parse(localStorage.getItem(PICKS_STORAGE_KEY) ?? '{}').picks.player).toEqual({
      weapons: [RIFLE, 'laser'],
      drones: ALICE.loadout.drones,
    });
  });

  it('shows another player signing in the screen, not the last one’s game', async () => {
    await renderHome(player('ada@gmail.com'));
    await startFromTheScreen();

    act(() => firebase.report?.(player('bea@gmail.com')));

    expect(await findStart()).toBeInTheDocument();
    expect(screen.queryByRole('application')).not.toBeInTheDocument();
  });

  it('gives nobody the editor in a build with no API, whatever the build’s env says', async () => {
    vi.stubEnv('VITE_ADMIN_EMAIL', 'boss@example.com');
    await renderHome(player('boss@example.com'));
    await startFromTheScreen();

    expect(screen.getByRole('application', { name: 'Game' })).toHaveTextContent(
      `no editor, ${DEFAULT_TUNING.squad.volleyGap} s between turns`,
    );
  });

  describe('with an API', () => {
    /** A game begins in the view Home shows (the mouse first taken). */
    const beginAGame = () =>
      games.runs?.begin({
        level: GAME_LEVEL,
        tuningChanged: false,
        played: () => ({ enemiesDown: 0, deaths: 0, gameSeconds: 0 }),
      });

    it('keeps a player’s game as a run once their account is synced', async () => {
      withApi(async () => accountOf(player('ada@example.com'), 'player'));
      await renderHome(player('ada@example.com'));
      await vi.waitFor(() =>
        expect(queryClient.getQueryData(authKeys.account('ada@example.com'))).toBeDefined(),
      );
      await startFromTheScreen();

      beginAGame();

      await vi.waitFor(() =>
        expect(api.startRun).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ uid: 'ada@example.com', level: GAME_LEVEL }),
        ),
      );
    });

    it('keeps no run of a game begun before the account is synced', async () => {
      withApi(() => new Promise<Account>(() => {}));
      await renderHome(player('ada@example.com'));
      await startFromTheScreen();

      beginAGame();
      await act(() => new Promise((done) => setTimeout(done, 0)));

      expect(api.startRun).not.toHaveBeenCalled();
    });

    it('gives the admin the editor and their saved settings, from the account’s role', async () => {
      withApi(async () => accountOf(player('ada@gmail.com'), 'admin'));
      await renderHome(player('ada@gmail.com'));
      await startAsAdmin();

      expect(await screen.findByText(/: editor, 1\.5 s between turns/)).toBeInTheDocument();
    });

    it('shows the admin the same screen, its numbers their draft’s, and keeps the draft through Change loadout', async () => {
      const user = userEvent.setup();
      withApi(async () => accountOf(player('ada@gmail.com'), 'admin'));
      await renderHome(player('ada@gmail.com'));

      await startAsAdmin();
      expect(await screen.findByText('game 1: editor, 1.5 s between turns')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Change loadout' }));

      expect(await findStart()).toHaveFocus();
      expect(statOf('Assault rifle', 'Damage')).toBe('31');
      // The studio stayed as the screen showed: the draft was read once.
      expect(api.getTuningDraft).toHaveBeenCalledTimes(1);
      await user.click(await findStart());
      expect(await screen.findByText('game 2: editor, 1.5 s between turns')).toBeInTheDocument();
    });

    it('shows the admin’s draft’s numbers for a character retuned in it', async () => {
      withApi(async () => accountOf(player('ada@gmail.com'), 'admin'));
      await renderHome(player('ada@gmail.com'));

      await vi.waitFor(() => expect(healthOf(MOLTAR.label)).toBe('150'));
      expect(healthOf(ALICE.label)).toBe(String(DEFAULT_TUNING.characters[ALICE.id].health));
    });

    it('keeps the editor from someone whose account is a player’s', async () => {
      withApi(async () => accountOf(player('boss@example.com'), 'player'));
      await renderHome(player('boss@example.com'));

      await vi.waitFor(() => expect(api.syncAccount).toHaveBeenCalled());
      await startFromTheScreen();
      expect(screen.getByRole('application', { name: 'Game' })).toHaveTextContent(
        `game 1: no editor, ${DEFAULT_TUNING.squad.volleyGap} s between turns`,
      );
      // A player's game never asks for the admin's draft.
      expect(api.getTuningDraft).not.toHaveBeenCalled();
    });

    it('holds the admin’s game until their draft is read, then starts it from the account’s', async () => {
      let answer: (draft: AccountDraft) => void = () => {};
      api.getTuningDraft.mockImplementation(
        () => new Promise<AccountDraft>((resolve) => (answer = resolve)),
      );
      withApi(async () => accountOf(player('ada@example.com'), 'admin'));
      await renderHome(player('ada@example.com'));

      await vi.waitFor(() => expect(api.getTuningDraft).toHaveBeenCalled());
      // Nothing to change before the read: the admin's screen, and its numbers, are not there yet.
      expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument();
      expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();

      act(() => answer(onTheAccount(0.25)));
      await startFromTheScreen();

      expect(
        await screen.findByText(/^game \d+: editor, 0\.25 s between turns$/),
      ).toBeInTheDocument();
      expect(loadTuning().squad.volleyGap).toBe(0.25);
      expect(api.sendTuningDraft).not.toHaveBeenCalled();
    });

    it('sends this browser’s draft up to an account that has none, and plays it', async () => {
      withApi(async () => accountOf(player('ada@example.com'), 'admin'));
      await renderHome(player('ada@example.com'));
      await startAsAdmin();

      expect(await screen.findByText(/: editor, 1\.5 s between turns/)).toBeInTheDocument();
      await vi.waitFor(() =>
        expect(api.sendTuningDraft).toHaveBeenCalledExactlyOnceWith({
          uid: 'ada@example.com',
          tuning: saved,
        }),
      );
      await vi.waitFor(() => expect(loadDraftMark()?.state).toBe('synced'));
    });

    it('starts the admin’s game from this browser’s draft when the account refuses the read', async () => {
      api.getTuningDraft.mockRejectedValue(apiError(403, { error: 'only an admin may do this' }));
      withApi(async () => accountOf(player('ada@example.com'), 'admin'));
      await renderHome(player('ada@example.com'));
      await startAsAdmin();

      expect(await screen.findByText(/: editor, 1\.5 s between turns/)).toBeInTheDocument();
      // Refused, so not tried again, and the draft is left as it was, never synced.
      expect(api.getTuningDraft).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem(TUNING_STORAGE_KEY)).not.toBeNull();
      expect(loadDraftMark()).toBeNull();
      expect(api.sendTuningDraft).not.toHaveBeenCalled();
    });

    it('never holds a player’s screen or game for the account', async () => {
      withApi(() => new Promise<Account>(() => {}));
      await renderHome(player('ada@gmail.com'));
      await startFromTheScreen();

      expect(screen.getByRole('application', { name: 'Game' })).toHaveTextContent(
        `game 1: no editor, ${DEFAULT_TUNING.squad.volleyGap} s between turns`,
      );
    });

    it('starts the admin’s game again, as theirs, once the account says so', async () => {
      let answer: (account: Account) => void = () => {};
      withApi(() => new Promise<Account>((resolve) => (answer = resolve)));
      await renderHome(player('ada@gmail.com'));
      await startFromTheScreen();
      expect(screen.getByRole('application', { name: 'Game' })).toHaveTextContent(
        'game 1: no editor',
      );

      act(() => answer(accountOf(player('ada@gmail.com'), 'admin')));

      // With the pick she started with.
      expect(await screen.findByText('game 2: editor, 1.5 s between turns')).toBeInTheDocument();
      expect(
        screen.getByText(`carrying ${defaultCharacter(CONTENT).loadout.weapons.join(', ')}`),
      ).toBeInTheDocument();
    });
  });

  it('goes back to the landing page on signing out', async () => {
    await renderHome(player('ada@gmail.com'));
    act(() => firebase.report?.(null));

    expect(screen.queryByRole('application')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in with Google to play' })).toBeInTheDocument();
  });
});
