import { act, type RenderResult, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GameView } from '@/modules/game/components/GameView';
import type { CreateGameParams, GameEvents } from '@/modules/game/engine/createGame';
import type { MakeDrawer } from '@/modules/game/engine/drawer';
import type { BeginRunParams, GameRun, GameRuns } from '@/modules/game/hooks/useGameRuns';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import { DEFAULT_LOOK } from '@/modules/game/infra/look';
import { QUALITY_STORAGE_KEY } from '@/modules/game/infra/quality.storage';
import type { PersonalBest } from '@/modules/game/infra/runs.types';
import type { FinishedRun } from '@/modules/game/infra/runsRepository';
import type { Loadout } from '@/modules/game/lib/content';
import { TEST_TUNING } from '@/modules/game/lib/fixtures';
import { defaultCharacter, defaultLoadout } from '@/modules/game/lib/loadout';
import { type Look, LOOK_BEFORE } from '@/modules/game/lib/look';
import { QUALITIES, type Quality, qualityOf } from '@/modules/game/lib/quality';
import type { PlayedGame, RunEnding } from '@/modules/game/lib/run';
import type { Tuning } from '@/modules/game/lib/tuning';
import { weaponOf } from '@/modules/game/lib/weaponRegistry';

/** The game stands in (jsdom has no WebGL): the test reports to the page as the game would. */
const game = vi.hoisted(() => ({
  events: null as GameEvents | null,
  play: vi.fn<() => void>(),
  setPaused: vi.fn<(paused: boolean) => void>(),
  setTuning: vi.fn<(tuning: Tuning) => void>(),
  setLook: vi.fn<(look: Look) => void>(),
  /** The look each game was made with, in the order they were made. */
  looks: [] as (Look | undefined)[],
  /** How many games were made: a Restart makes another. */
  made: 0,
  /** The tuning each game was made with, in the order they were made. */
  startedWith: [] as (Tuning | undefined)[],
  /** The loadout each game was made with, in the order they were made. */
  loadouts: [] as (Loadout | undefined)[],
  /** What the game says it has come to (`Game.played`). */
  played: { enemiesDown: 0, deaths: 0, gameSeconds: 0 } as PlayedGame,
  /** What each game was given to make its renderer with, in the order they were made. */
  drawers: [] as (MakeDrawer | undefined)[],
  /** What each game was told to be drawn with, in the order they were made. */
  qualities: [] as (Quality | undefined)[],
  dispose: vi.fn<() => void>(),
}));
vi.mock('@/modules/game/engine/createGame', () => ({
  createGame: (_container: HTMLElement, options: CreateGameParams) => {
    game.events = options.events ?? null;
    game.made += 1;
    game.startedWith.push(options.tuning);
    game.loadouts.push(options.loadout);
    game.looks.push(options.look);
    game.drawers.push(options.drawer);
    game.qualities.push(options.quality);
    return {
      setTuning: game.setTuning,
      setLook: game.setLook,
      setPaused: game.setPaused,
      play: game.play,
      played: () => game.played,
      dispose: game.dispose,
    };
  },
}));

// There is no router here: a link to another page is a plain one.
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, ...props }: ComponentProps<'a'> & { to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  game.events = null;
  game.made = 0;
  game.startedWith = [];
  game.loadouts = [];
  game.looks = [];
  game.drawers = [];
  game.qualities = [];
  localStorage.clear();
  game.played = { enemiesDown: 0, deaths: 0, gameSeconds: 0 };
  game.dispose.mockClear();
  game.play.mockClear();
  game.setPaused.mockClear();
  game.setTuning.mockClear();
  game.setLook.mockClear();
});

/**
 * Where the view keeps its games' runs, standing in for `useGameRuns`: what each game began and
 * ended, and the runs `begin` gave.
 */
interface TestRuns {
  runs: GameRuns;
  begun: BeginRunParams[];
  ended: RunEnding[];
  made: GameRun[];
}

function testRuns(): TestRuns {
  const begun: BeginRunParams[] = [];
  const ended: RunEnding[] = [];
  const made: GameRun[] = [];
  const begin = (params: BeginRunParams): GameRun => {
    begun.push(params);
    const run: GameRun = { end: (ending) => ended.push(ending) };
    made.push(run);
    return run;
  };

  return { runs: { begin, exited: undefined }, begun, ended, made };
}

/** The API answers the result of the first game's run, ended by Exit: the view is handed it. */
function answered(view: RenderResult, test: TestRuns, finished: FinishedRun) {
  view.rerender(<GameView runs={{ ...test.runs, exited: { run: test.made[0], finished } }} />);
}

/** A running game, its mouse first taken: its run begun. */
async function playing(runs: GameRuns, tuning?: Tuning) {
  const view = render(<GameView runs={runs} tuning={tuning} />);
  await vi.waitFor(() => expect(game.events).not.toBeNull());
  act(() => game.events?.onPointerLock?.(true));
  return view;
}

/** Opens the pause menu (the mouse let go of) and picks `item`. */
async function fromTheMenu(item: 'Restart' | 'Change loadout' | 'Exit game') {
  const user = userEvent.setup();
  act(() => game.events?.onPointerLock?.(false));
  await user.click(await screen.findByRole('button', { name: item }));
}

const BEST: PersonalBest = {
  level: 'yard',
  content_version: '3f9a0c1d2e4b5a69',
  run_id: 'run-1',
  enemies_down: 12,
  deaths: 3,
  game_seconds: 184.25,
  achieved_at: '2026-12-18T12:03:10+00:00',
};

/** A health to report: hers in the fixtures, full. */
const FULL = TEST_TUNING.characters['test-player'].health;

describe('GameView runs', () => {
  it('begins the game’s run as the mouse is first taken, once, reading what the game says', async () => {
    const test = testRuns();
    render(<GameView runs={test.runs} />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    expect(test.begun).toHaveLength(0);

    act(() => game.events?.onPointerLock?.(true));
    act(() => game.events?.onPointerLock?.(false));
    act(() => game.events?.onPointerLock?.(true));

    expect(test.begun).toEqual([
      { level: 'yard', tuningChanged: false, played: expect.any(Function) },
    ]);
    game.played = { enemiesDown: 7, deaths: 2, gameSeconds: 61.5 };
    expect(test.begun[0].played()).toEqual(game.played);
  });

  it('says the tuning was changed when the game plays with other settings than the content’s', async () => {
    const test = testRuns();
    const changed: Tuning = {
      ...DEFAULT_TUNING,
      squad: { ...DEFAULT_TUNING.squad, volleyGap: DEFAULT_TUNING.squad.volleyGap + 0.2 },
    };

    await playing(test.runs, changed);

    expect(test.begun[0].tuningChanged).toBe(true);
  });

  it('ends the run as the game ends: Exit, Restart, or leaving the game', async () => {
    const test = testRuns();
    const view = await playing(test.runs);

    await fromTheMenu('Restart');
    expect(test.ended).toEqual(['restart']);
    // The next game's run begins as its mouse is first taken, not before.
    await vi.waitFor(() => expect(game.made).toBe(2));
    expect(test.begun).toHaveLength(1);
    act(() => game.events?.onPointerLock?.(true));
    expect(test.begun).toHaveLength(2);

    await fromTheMenu('Exit game');
    expect(test.ended).toEqual(['restart', 'exit']);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Play again' }));
    await vi.waitFor(() => expect(game.made).toBe(3));
    act(() => game.events?.onPointerLock?.(true));
    view.unmount();
    expect(test.ended).toEqual(['restart', 'exit', 'left']);
  });

  it('has no run to end for a game whose mouse was never taken', async () => {
    const test = testRuns();
    const view = render(<GameView runs={test.runs} />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    view.unmount();

    expect(test.begun).toHaveLength(0);
    expect(test.ended).toHaveLength(0);
  });

  it('shows the player’s best after Exit, and says when this game is it', async () => {
    const test = testRuns();
    const view = await playing(test.runs);

    await fromTheMenu('Exit game');
    expect(screen.queryByText(/Your best:/)).not.toBeInTheDocument();
    answered(view, test, { best: BEST, newBest: true, place: null });

    expect(screen.getByText('A new best!')).toBeInTheDocument();
    expect(screen.getByText(/Your best:/)).toHaveTextContent('Your best: 12 enemies down in 3:04');
  });

  it('never shows the best, nor its place, a game before it came to', async () => {
    const test = testRuns();
    const view = await playing(test.runs);
    await fromTheMenu('Exit game');
    answered(view, test, { best: BEST, newBest: true, place: { rank: 1, players: 3 } });
    expect(screen.getByText(/Your best ranks/)).toBeInTheDocument();
    const playAgain = async (made: number) => {
      await userEvent.setup().click(screen.getByRole('button', { name: 'Play again' }));
      await vi.waitFor(() => expect(game.made).toBe(made));
    };

    // A game whose run has no answer yet (or that kept none, its player signed out): the answer
    // at hand is the last game's.
    await playAgain(2);
    act(() => game.events?.onPointerLock?.(true));
    await fromTheMenu('Exit game');
    expect(test.ended).toEqual(['exit', 'exit']);
    expect(screen.getByRole('heading', { name: 'You left the game' })).toBeInTheDocument();
    expect(screen.queryByText(/Your best:/)).not.toBeInTheDocument();
    expect(screen.queryByText('A new best!')).not.toBeInTheDocument();
    expect(screen.queryByText(/Your best ranks/)).not.toBeInTheDocument();

    // A game left by the menu before its mouse was ever taken has no run at all.
    await playAgain(3);
    await fromTheMenu('Exit game');
    expect(test.begun).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'You left the game' })).toBeInTheDocument();
    expect(screen.queryByText(/Your best:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Your best ranks/)).not.toBeInTheDocument();
  });

  it('shows where the best is on the board, with the way to it', async () => {
    const test = testRuns();
    const view = await playing(test.runs);

    await fromTheMenu('Exit game');
    answered(view, test, { best: BEST, newBest: false, place: { rank: 2, players: 5 } });

    expect(screen.getByText(/Your best ranks/)).toHaveTextContent(
      'Your best ranks #2 of 5 players.',
    );
    expect(screen.getByRole('link', { name: 'See the leaderboard' })).toHaveAttribute(
      'href',
      '/leaderboard',
    );
  });

  it('shows no place, nor the way to the board, for a best with none', async () => {
    const test = testRuns();
    const view = await playing(test.runs);

    await fromTheMenu('Exit game');
    answered(view, test, { best: BEST, newBest: true, place: null });

    expect(screen.queryByText(/Your best ranks/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'See the leaderboard' })).not.toBeInTheDocument();
  });

  it('shows the exit screen as before with no best to show', async () => {
    const test = testRuns();
    const view = await playing(test.runs);

    await fromTheMenu('Exit game');
    answered(view, test, { best: null, newBest: false, place: null });

    expect(screen.getByRole('heading', { name: 'You left the game' })).toBeInTheDocument();
    expect(screen.queryByText(/Your best:/)).not.toBeInTheDocument();
    expect(screen.queryByText('A new best!')).not.toBeInTheDocument();
  });
});

describe('GameView', () => {
  it('shows each hit, the healing after it and the score', async () => {
    render(<GameView />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    act(() => game.events?.onPlayerHealth?.(FULL - 20));
    expect(screen.getByText(String(FULL - 20))).toBeInTheDocument();
    // Coming back a point at a time, as the game reports it.
    for (let health = FULL - 19; health <= FULL; health += 1) {
      act(() => game.events?.onPlayerHealth?.(health));
    }
    act(() => game.events?.onEnemiesDown?.(3));

    expect(screen.getByText(String(FULL))).toBeInTheDocument();
    expect(screen.getByText('Enemies down').parentElement).toHaveTextContent('Enemies down3');
  });

  it('plays a change of tuning on the game running, and starts the next game with it', async () => {
    const changed: Tuning = {
      ...DEFAULT_TUNING,
      squad: { ...DEFAULT_TUNING.squad, volleyGap: DEFAULT_TUNING.squad.volleyGap + 0.2 },
    };
    const view = render(<GameView />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    expect(game.startedWith).toEqual([DEFAULT_TUNING]);

    view.rerender(<GameView tuning={changed} />);
    expect(game.setTuning).toHaveBeenCalledExactlyOnceWith(changed);

    await fromTheMenu('Restart');
    await vi.waitFor(() => expect(game.made).toBe(2));
    expect(game.startedWith).toEqual([DEFAULT_TUNING, changed]);
  });

  it('draws the game with the project’s look unless it is given one', async () => {
    render(<GameView />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    expect(game.looks).toEqual([DEFAULT_LOOK]);
  });

  it('plays a change of look on the game running, and starts the next game with it', async () => {
    const view = render(<GameView />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    game.setLook.mockClear();

    view.rerender(<GameView look={LOOK_BEFORE} />);
    expect(game.setLook).toHaveBeenCalledExactlyOnceWith(LOOK_BEFORE);
    // The game running keeps running: a look is no reason to start another.
    expect(game.made).toBe(1);

    await fromTheMenu('Restart');
    await vi.waitFor(() => expect(game.made).toBe(2));
    expect(game.looks).toEqual([DEFAULT_LOOK, LOOK_BEFORE]);
  });

  it('puts the tools in their places: the toolbar, over the game, and beside it while a game is on', async () => {
    render(
      <GameView
        tools={{
          toolbar: <button>Tool</button>,
          overlay: <p>Over the game</p>,
          aside: <aside aria-label="Beside the game" />,
        }}
      />,
    );
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    expect(
      within(screen.getByRole('toolbar', { name: 'Game' })).getByRole('button', { name: 'Tool' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Over the game')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Beside the game' })).toBeInTheDocument();

    await fromTheMenu('Exit game');
    expect(screen.queryByText('Over the game')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('complementary', { name: 'Beside the game' }),
    ).not.toBeInTheDocument();
  });

  it('measures nothing of what frames cost when no one is shown it', async () => {
    render(<GameView />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    expect(game.events?.onStats).toBeUndefined();
  });

  it('waits, standing still, until the mouse is first taken', async () => {
    render(<GameView />);
    await vi.waitFor(() => expect(game.setPaused).toHaveBeenLastCalledWith(true));

    act(() => game.events?.onPointerLock?.(true));
    expect(game.setPaused).toHaveBeenLastCalledWith(false);
  });

  it('has the game focused as it opens, before it has loaded, and Enter on it takes the mouse', async () => {
    const user = userEvent.setup();
    render(<GameView />);
    const view = screen.getByRole('application');

    expect(view).toHaveFocus();
    expect(game.events).toBeNull();
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    await user.keyboard('{Enter}');
    expect(game.play).toHaveBeenCalledTimes(1);

    // Taken, Enter is the game's no more: nothing to take.
    act(() => game.events?.onPointerLock?.(true));
    await user.keyboard('{Enter}');
    expect(game.play).toHaveBeenCalledTimes(1);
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
    render(<GameView />);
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

  it('does not pause when the mouse is let go of to use the tools', async () => {
    render(<GameView tools={{ inUse: true }} />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    act(() => game.events?.onPointerLock?.(true));
    act(() => game.events?.onPointerLock?.(false));

    expect(screen.queryByRole('dialog', { name: 'Paused' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Click to play' })).toBeInTheDocument();
  });

  it('says the player is down, and back', async () => {
    render(<GameView />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    act(() => game.events?.onPlayerHealth?.(0));
    expect(screen.getByText('You’re down. Back in a moment…')).toBeInTheDocument();

    act(() => game.events?.onPlayerHealth?.(FULL));
    expect(screen.queryByText('You’re down. Back in a moment…')).not.toBeInTheDocument();
  });
});

/** What the page says when a game cannot be drawn. */
const CANNOT_START = 'The game couldn’t start. Your browser may not support WebGL.';

/** What makes a renderer, as the studio hands one over: never called here. */
const makeDrawer: MakeDrawer = () => {
  throw new Error('no renderer is made here');
};

describe('GameView, the tier it is drawn with', () => {
  it('hands the engine none of its own: the engine reads the player’s as it makes the game', async () => {
    // Whatever this browser keeps: the page that shows the game carries nothing of the tiers
    // (`storedQuality`, in the engine's chunk).
    localStorage.setItem(QUALITY_STORAGE_KEY, 'high');

    render(<GameView />);
    await vi.waitFor(() => expect(game.made).toBe(1));

    expect(game.qualities).toEqual([undefined]);
  });

  it('draws it with what it is given (the editor’s), whatever this browser keeps', async () => {
    localStorage.setItem(QUALITY_STORAGE_KEY, 'low');
    const scaled = qualityOf('high', 0.75);

    const view = render(<GameView quality={scaled} />);
    await vi.waitFor(() => expect(game.made).toBe(1));
    expect(game.qualities).toEqual([scaled]);

    // The same one handed over again starts nothing; another does.
    view.rerender(<GameView quality={scaled} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(game.made).toBe(1);

    view.rerender(<GameView quality={QUALITIES.high} />);
    await vi.waitFor(() => expect(game.made).toBe(2));
    expect(game.qualities).toEqual([scaled, QUALITIES.high]);
    expect(game.dispose).toHaveBeenCalledOnce();
  });
});

describe('GameView, the renderer it is given', () => {
  /** A failure is logged as well as shown: kept out of the tests' own output. */
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    return () => vi.restoreAllMocks();
  });

  it('gives the game nothing to make a renderer with unless it is handed something: today’s', async () => {
    render(<GameView />);
    await vi.waitFor(() => expect(game.made).toBe(1));

    expect(game.drawers).toEqual([undefined]);
  });

  it('waits for what it is handed, and gives the game that', async () => {
    const asked: ((drawer: MakeDrawer) => void)[] = [];
    const loadDrawer = () => new Promise<MakeDrawer>((resolve) => asked.push(resolve));
    render(<GameView loadDrawer={loadDrawer} />);
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    // The renderer's code has not come yet: no game is made without it.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(game.made).toBe(0);

    await act(async () => asked[0](makeDrawer));

    await vi.waitFor(() => expect(game.made).toBe(1));
    expect(game.drawers).toEqual([makeDrawer]);
  });

  it('makes the game again when it is handed another renderer', async () => {
    const view = render(<GameView loadDrawer={async () => undefined} />);
    await vi.waitFor(() => expect(game.made).toBe(1));

    view.rerender(<GameView loadDrawer={async () => makeDrawer} />);

    await vi.waitFor(() => expect(game.made).toBe(2));
    expect(game.drawers).toEqual([undefined, makeDrawer]);
    expect(game.dispose).toHaveBeenCalledOnce();
  });

  it('says the game could not start when the renderer’s code never comes', async () => {
    render(<GameView loadDrawer={() => Promise.reject(new Error('chunk not found'))} />);

    expect(await screen.findByText(CANNOT_START)).toBeInTheDocument();
    expect(game.made).toBe(0);
    expect(screen.queryByText('Click to play')).not.toBeInTheDocument();
  });

  it('says so when the renderer cannot start once the game is made, and lets go of the game', async () => {
    render(<GameView loadDrawer={async () => makeDrawer} />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    expect(screen.queryByText(CANNOT_START)).not.toBeInTheDocument();

    act(() => game.events?.onFailure?.(new Error('No adapter, and no WebGL 2 either')));

    expect(await screen.findByText(CANNOT_START)).toBeInTheDocument();
    expect(game.dispose).toHaveBeenCalledOnce();
    expect(screen.queryByText('Click to play')).not.toBeInTheDocument();
  });

  it('says so when the device is lost in the middle of a game, the mouse let go of', async () => {
    await playing(testRuns().runs);

    act(() => game.events?.onFailure?.(new Error('The WebGPU device was lost')));

    expect(await screen.findByText(CANNOT_START)).toBeInTheDocument();
    expect(game.dispose).toHaveBeenCalledOnce();
    // No pause menu over the words: there is no game to go back to.
    expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
  });

  it('lets go of a failed game once: leaving the page disposes of nothing more', async () => {
    const view = render(<GameView />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    act(() => game.events?.onFailure?.(new Error('lost')));
    await screen.findByText(CANNOT_START);

    view.unmount();

    expect(game.dispose).toHaveBeenCalledOnce();
  });

  it('shows the tools’ way out under the words, only when it has failed', async () => {
    render(<GameView tools={{ failed: <button>Back to WebGLRenderer</button> }} />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    expect(screen.queryByRole('button', { name: 'Back to WebGLRenderer' })).not.toBeInTheDocument();

    act(() => game.events?.onFailure?.(new Error('lost')));

    expect(
      await screen.findByRole('button', { name: 'Back to WebGLRenderer' }),
    ).toBeInTheDocument();
  });
});

describe('GameView, Help', () => {
  /** What a key of the list says it does: walking, the first row. */
  const WALK = 'walk forward / back';
  /** The number keys the list gives for taking up a weapon. */
  const switchKeys = (help: HTMLElement) =>
    [
      ...(within(help)
        .getByText(/weapon on that key/)
        .parentElement?.querySelectorAll('kbd') ?? []),
    ].map((key) => key.textContent);

  it('keeps the keys in Help: over the game, only Click to play while the mouse is free', async () => {
    render(<GameView />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    expect(screen.queryByText(WALK)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Click to play' })).toBeInTheDocument();
  });

  it('opens from the toolbar on the keys of her loadout, waiting, and Resume takes the mouse', async () => {
    const user = userEvent.setup();
    render(<GameView />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    await user.click(
      within(screen.getByRole('toolbar', { name: 'Game' })).getByRole('button', { name: 'Help' }),
    );
    const help = await screen.findByRole('dialog', { name: 'Help' });

    expect(within(help).getByText(WALK)).toBeInTheDocument();
    expect(switchKeys(help)).toEqual(
      defaultLoadout(defaultCharacter(CONTENT)).weapons.map((_, n) => String(n + 1)),
    );
    expect(screen.queryByRole('button', { name: 'Click to play' })).not.toBeInTheDocument();
    expect(game.setPaused).toHaveBeenLastCalledWith(true);

    await user.click(within(help).getByRole('button', { name: 'Resume' }));
    expect(game.play).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Help' })).not.toBeInTheDocument();
  });

  it('opens from the pause menu in its place, the game still paused, and goes back to it', async () => {
    const user = userEvent.setup();
    render(<GameView />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    act(() => game.events?.onPointerLock?.(true));
    act(() => game.events?.onPointerLock?.(false));

    const paused = await screen.findByRole('dialog', { name: 'Paused' });
    await user.click(within(paused).getByRole('button', { name: 'Help' }));
    expect(screen.getByRole('dialog', { name: 'Help' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Paused' })).not.toBeInTheDocument();
    expect(game.setPaused).toHaveBeenLastCalledWith(true);

    await user.click(screen.getByRole('button', { name: 'Back to menu' }));
    expect(screen.getByRole('dialog', { name: 'Paused' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Help' })).not.toBeInTheDocument();
    expect(game.setPaused).toHaveBeenLastCalledWith(true);
    expect(game.play).not.toHaveBeenCalled();
  });

  it('closes as the game takes the mouse again (a click on it)', async () => {
    const user = userEvent.setup();
    render(<GameView />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    await user.click(screen.getByRole('button', { name: 'Help' }));

    act(() => game.events?.onPointerLock?.(true));

    expect(screen.queryByRole('dialog', { name: 'Help' })).not.toBeInTheDocument();
    expect(game.setPaused).toHaveBeenLastCalledWith(false);
  });
});

describe('GameView, her health', () => {
  const her = defaultCharacter(CONTENT);
  /** The shipped tuning with the played character's health at `health`. */
  const withHealth = (health: number): Tuning => ({
    ...DEFAULT_TUNING,
    characters: {
      ...DEFAULT_TUNING.characters,
      [her.id]: { ...DEFAULT_TUNING.characters[her.id], health },
    },
  });
  /** The red glow of a hit, drawn while there has been one. */
  const flash = () => document.querySelector('.animate-damage-flash');

  it('starts full at the played character’s health, out of it, and goes back to it on a restart', async () => {
    await playing(testRuns().runs, withHealth(125));

    expect(screen.getByText('125')).toBeInTheDocument();
    expect(screen.getByText('of 125')).toBeInTheDocument();

    act(() => game.events?.onPlayerHealth?.(100));
    expect(screen.getByText('100')).toBeInTheDocument();
    expect(screen.getByText('of 125')).toBeInTheDocument();

    await fromTheMenu('Restart');
    await vi.waitFor(() => expect(game.made).toBe(2));
    expect(screen.getByText('125')).toBeInTheDocument();
  });

  it('shows her health as tuned while she plays, moved without a hit', async () => {
    const view = await playing(testRuns().runs);
    expect(screen.getByText(`of ${FULL}`)).toBeInTheDocument();

    const tougher = withHealth(125);
    view.rerender(<GameView runs={testRuns().runs} tuning={tougher} />);
    expect(game.setTuning).toHaveBeenLastCalledWith(tougher);
    act(() => game.events?.onHealthRetuned?.(125));

    expect(screen.getByText('125')).toBeInTheDocument();
    expect(screen.getByText('of 125')).toBeInTheDocument();

    view.rerender(<GameView runs={testRuns().runs} tuning={withHealth(50)} />);
    act(() => game.events?.onHealthRetuned?.(50));

    expect(screen.getByText('50')).toBeInTheDocument();
    expect(screen.getByText('of 50')).toBeInTheDocument();
    expect(flash()).toBeNull();

    // A step's drop is still a hit.
    act(() => game.events?.onPlayerHealth?.(30));
    expect(flash()).not.toBeNull();
  });
});

describe('GameView, changing the loadout', () => {
  it('offers no Change loadout where the page has no screen to pick it on', async () => {
    await playing(testRuns().runs);
    act(() => game.events?.onPointerLock?.(false));

    expect(await screen.findByRole('button', { name: 'Exit game' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change loadout' })).not.toBeInTheDocument();
  });

  it('ends the game from the pause menu as Exit does, then goes to the screen', async () => {
    const test = testRuns();
    const onChangeLoadout = vi.fn<() => void>();
    const view = render(<GameView runs={test.runs} onChangeLoadout={onChangeLoadout} />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    act(() => game.events?.onPointerLock?.(true));

    await fromTheMenu('Change loadout');

    expect(onChangeLoadout).toHaveBeenCalledTimes(1);
    expect(test.ended).toEqual(['exit']);
    // The page shows its screen in the game's place: nothing more is ended as it goes.
    view.unmount();
    expect(test.ended).toEqual(['exit']);
  });

  it('goes to the screen from the exit screen too, the game already ended', async () => {
    const user = userEvent.setup();
    const test = testRuns();
    const onChangeLoadout = vi.fn<() => void>();
    render(<GameView runs={test.runs} onChangeLoadout={onChangeLoadout} />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    act(() => game.events?.onPointerLock?.(true));
    await fromTheMenu('Exit game');

    expect(screen.getByRole('button', { name: 'Play again' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Change loadout' }));

    expect(onChangeLoadout).toHaveBeenCalledTimes(1);
    expect(test.ended).toEqual(['exit']);
  });
});

describe('GameView, given a loadout', () => {
  /** The character played when none is picked: the first. */
  const HER = defaultCharacter(CONTENT);
  // Her first and last weapons, the other way round: a pick of two, as the screen will make.
  const [first, , , last] = HER.arsenal;
  const TWO: Loadout = { character: HER.id, weapons: [last, first], drones: HER.loadout.drones };
  const labelOf = (id: string) => weaponOf(CONTENT.weapons, id).label;
  /** What the weapon bar lists, a key and a name each. */
  const bar = () =>
    within(screen.getByRole('list', { name: 'Weapons' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent);

  it('plays the first character’s own loadout with none given, and lists its weapons on her keys', async () => {
    render(<GameView />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    expect(game.loadouts).toEqual([defaultLoadout(HER)]);
    expect(bar()).toEqual(HER.loadout.weapons.map((id, n) => `${n + 1}${labelOf(id)}`));
  });

  it('plays the loadout it is given, and lists what it plays: two weapons on keys 1 and 2', async () => {
    render(<GameView loadout={TWO} />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    expect(game.loadouts).toEqual([TWO]);
    expect(bar()).toEqual([`1${labelOf(last)}`, `2${labelOf(first)}`]);
  });

  it('keeps the loadout through Restart and Play again', async () => {
    const view = render(<GameView loadout={TWO} />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    act(() => game.events?.onPointerLock?.(true));

    await fromTheMenu('Restart');
    await vi.waitFor(() => expect(game.made).toBe(2));
    act(() => game.events?.onPointerLock?.(true));
    await fromTheMenu('Exit game');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Play again' }));
    await vi.waitFor(() => expect(game.made).toBe(3));

    expect(game.loadouts).toEqual([TWO, TWO, TWO]);
    expect(bar()).toEqual([`1${labelOf(last)}`, `2${labelOf(first)}`]);
    view.unmount();
  });

  it('starts a new game with a loadout changed, not with the same weapons handed over again', async () => {
    const view = render(<GameView loadout={TWO} />);
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    view.rerender(<GameView loadout={{ ...TWO, weapons: [...TWO.weapons] }} />);
    expect(game.made).toBe(1);

    const other: Loadout = { ...TWO, weapons: [first, last] };
    view.rerender(<GameView loadout={other} />);
    await vi.waitFor(() => expect(game.made).toBe(2));
    expect(game.loadouts).toEqual([TWO, other]);
    expect(bar()).toEqual([`1${labelOf(first)}`, `2${labelOf(last)}`]);
  });
});
