import { act, type RenderResult, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { GameView } from '@/modules/game/components/GameView';
import type { GameEvents } from '@/modules/game/engine/createGame';
import type { BeginRunParams, GameRun, GameRuns } from '@/modules/game/hooks/useGameRuns';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import type { PersonalBest } from '@/modules/game/infra/runs.types';
import type { FinishedRun } from '@/modules/game/infra/runsRepository';
import type { PlayedGame, RunEnding } from '@/modules/game/lib/run';
import type { Tuning } from '@/modules/game/lib/tuning';
import { VITALS } from '@/modules/game/lib/vitals';

/** The game stands in (jsdom has no WebGL): the test reports to the page as the game would. */
const game = vi.hoisted(() => ({
  events: null as GameEvents | null,
  play: vi.fn<() => void>(),
  setPaused: vi.fn<(paused: boolean) => void>(),
  /** How many games were made: a Restart makes another. */
  made: 0,
  /** What the game says it has come to (`Game.played`). */
  played: { enemiesDown: 0, deaths: 0, gameSeconds: 0 } as PlayedGame,
}));
vi.mock('@/modules/game/engine/createGame', () => ({
  createGame: (_container: HTMLElement, options: { events: GameEvents }) => {
    game.events = options.events;
    game.made += 1;
    return {
      setTuning() {},
      setPaused: game.setPaused,
      play: game.play,
      played: () => game.played,
      dispose() {},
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
  game.made = 0;
  game.played = { enemiesDown: 0, deaths: 0, gameSeconds: 0 };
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
async function playing(runs: GameRuns, savedTuning?: Tuning) {
  const view = render(<GameView runs={runs} savedTuning={savedTuning} />);
  await vi.waitFor(() => expect(game.events).not.toBeNull());
  act(() => game.events?.onPointerLock?.(true));
  return view;
}

/** Opens the pause menu (the mouse let go of) and picks `item`. */
async function fromTheMenu(item: 'Restart' | 'Exit game') {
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
      drones: { ...DEFAULT_TUNING.drones, count: DEFAULT_TUNING.drones.count + 1 },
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
