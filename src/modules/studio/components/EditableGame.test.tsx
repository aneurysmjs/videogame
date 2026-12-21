import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { CreateGameParams, GameEvents } from '@/modules/game/engine/createGame';
import type { MakeOverlay } from '@/modules/game/engine/frame';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import type { GameStats } from '@/modules/game/lib/stats';
import type { Tuning } from '@/modules/game/lib/tuning';
import { VITALS } from '@/modules/game/lib/vitals';
import { EditableGame } from '@/modules/studio/components/EditableGame';
import type { TuningDraftSaver } from '@/modules/studio/hooks/useTuningDraftSaver';

/** The game stands in (jsdom has no WebGL): the test reports to the page as the game would. */
const game = vi.hoisted(() => ({
  events: null as GameEvents | null,
  /** What each game was made with, in the order they were made. */
  made: [] as CreateGameParams[],
  setTuning: vi.fn<(tuning: Tuning) => void>(),
  setOverlay: vi.fn<(make: MakeOverlay | null) => void>(),
}));
vi.mock('@/modules/game/engine/createGame', () => ({
  createGame: (_container: HTMLElement, options: CreateGameParams) => {
    game.events = options.events ?? null;
    game.made.push(options);
    return {
      setTuning: game.setTuning,
      setOverlay: game.setOverlay,
      setPaused() {},
      play() {},
      played: () => ({ enemiesDown: 0, deaths: 0, gameSeconds: 0 }),
      dispose() {},
    };
  },
}));

// The physics debug view stands in too: the game is given this, once it has loaded.
const debugView = vi.hoisted(() => ({ make: () => ({ sync() {}, dispose() {} }) }));
vi.mock('@/modules/studio/engine/physicsDebug', () => ({ createPhysicsDebug: debugView.make }));

// The editor's model previews need WebGL too: they count how often they are started.
const previews = vi.hoisted(() => ({ created: vi.fn<() => void>() }));
vi.mock('@/modules/studio/engine/modelPreview', () => ({
  createModelPreview: () => {
    previews.created();
    return { play() {}, setTurn() {}, dispose() {} };
  },
}));

// Each slider panel counts the times it is drawn: how often the editor is.
const panels = vi.hoisted(() => ({ drawn: vi.fn<() => void>() }));
vi.mock('@/modules/studio/components/TuningPanel', async (load) => {
  const { TuningPanel } = await load<typeof import('@/modules/studio/components/TuningPanel')>();
  return {
    TuningPanel: (props: Parameters<typeof TuningPanel>[0]) => {
      panels.drawn();
      return TuningPanel(props);
    },
  };
});

/** A report of what frames cost, as the game makes one. */
const STATS: GameStats = {
  frames: {
    rate: 60,
    interval: { average: 1 / 60, worst: 0.0312 },
    work: { average: 0.0041, worst: 0.009 },
    stepsPerFrame: 1,
  },
  drawCalls: 84,
  triangles: 123_456,
  geometries: 40,
  textures: 12,
  pieces: 3,
  pieceTriangles: 24_932,
  lastCut: 0.0107,
  rays: { count: 12, time: 0.0096 },
  modelBytes: 10_700_000,
};

beforeEach(() => {
  game.events = null;
  game.made = [];
  game.setTuning.mockClear();
  game.setOverlay.mockClear();
  previews.created.mockClear();
  panels.drawn.mockClear();
});

interface OpenEditor {
  previewsStarted: number;
  panelsDrawn: number;
}

/** The admin's game, running, with the editor open and its previews started. */
async function openEditor(draft?: TuningDraftSaver): Promise<OpenEditor> {
  const user = userEvent.setup();
  render(
    <TooltipProvider>
      <EditableGame draft={draft} />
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

/** The slider labelled `name`, found through its label (Base UI hides its thumbs in jsdom). */
async function findSlider(name: string): Promise<HTMLInputElement> {
  const label = await screen.findByText(name, { selector: '[data-slot=field-label]' });
  const slider = document.querySelector<HTMLInputElement>(
    `input[type=range][aria-labelledby="${label.id}"]`,
  );

  if (!slider) {
    throw new Error(`No slider is labelled "${name}"`);
  }

  return slider;
}

describe('EditableGame', () => {
  it('draws the physics debug view over the game from its toolbar, and stops', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <EditableGame />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    const button = await screen.findByRole('button', { name: 'Physics debug' });

    expect(button).toHaveAttribute('aria-pressed', 'false');
    // Off, the game is never given one.
    expect(game.setOverlay).not.toHaveBeenCalled();

    await user.click(button);
    await vi.waitFor(() => expect(game.setOverlay).toHaveBeenLastCalledWith(debugView.make));
    expect(button).toHaveAttribute('aria-pressed', 'true');
    // What its colours are, beside what frames cost.
    expect(screen.getByRole('region', { name: 'Physics debug' })).toBeInTheDocument();

    await user.click(button);
    expect(game.setOverlay).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole('region', { name: 'Physics debug' })).not.toBeInTheDocument();
  });

  it('opens the editor beside the game from the toolbar, and says it is open', async () => {
    await openEditor();

    const button = screen.getByRole('button', { name: 'Editor' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(button.getAttribute('aria-controls') ?? '')).toBeInTheDocument();
  });

  it('plays the editor’s change on the game, and keeps it in the draft', async () => {
    const draft: TuningDraftSaver = {
      keep: vi.fn<(tuning: Tuning) => void>(),
      discard: vi.fn<() => void>(),
      status: undefined,
    };
    await openEditor(draft);
    const user = userEvent.setup();

    (await findSlider('Drones')).focus();
    await user.keyboard('{ArrowRight}');

    const changed = DEFAULT_TUNING.drones.count + 1;
    await vi.waitFor(() => expect(game.setTuning.mock.lastCall?.[0].drones.count).toBe(changed));
    expect(vi.mocked(draft.keep).mock.lastCall?.[0].drones.count).toBe(changed);
  });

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

  it('does not pause when the admin lets go of the mouse to use the editor', async () => {
    await openEditor();

    act(() => game.events?.onPointerLock?.(true));
    act(() => game.events?.onPointerLock?.(false));

    expect(screen.queryByRole('dialog', { name: 'Paused' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Click to play' })).toBeInTheDocument();
  });

  it('shows the page’s screen in the game’s place with the editor’s latest, and plays its pick after', async () => {
    const user = userEvent.setup();
    const draft: TuningDraftSaver = {
      keep: vi.fn<(tuning: Tuning) => void>(),
      discard: vi.fn<() => void>(),
      status: undefined,
    };
    const screenOf = (tuning: Tuning) => <p>screen: {tuning.drones.count} drones</p>;
    const view = render(
      <TooltipProvider>
        <EditableGame draft={draft} />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    await user.click(await screen.findByRole('button', { name: 'Editor' }));
    (await findSlider('Drones')).focus();
    await user.keyboard('{ArrowRight}');
    const changed = DEFAULT_TUNING.drones.count + 1;
    await vi.waitFor(() => expect(game.setTuning.mock.lastCall?.[0].drones.count).toBe(changed));

    view.rerender(
      <TooltipProvider>
        <EditableGame draft={draft} setup={screenOf} />
      </TooltipProvider>,
    );
    expect(screen.getByText(`screen: ${changed} drones`)).toBeInTheDocument();
    expect(screen.queryByRole('application')).not.toBeInTheDocument();

    const picked = { character: 'player', weapons: ['laser'] };
    view.rerender(
      <TooltipProvider>
        <EditableGame draft={draft} loadout={picked} onChangeWeapons={() => {}} />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.made).toHaveLength(2));
    expect(game.made[1].loadout).toBe(picked);
    expect(game.made[1].tuning?.drones.count).toBe(changed);
  });

  it('measures what frames cost, and shows it over the game', async () => {
    render(
      <TooltipProvider>
        <EditableGame />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    expect(screen.queryByRole('region', { name: 'Performance' })).not.toBeInTheDocument();

    act(() => game.events?.onStats?.(STATS));

    expect(await screen.findByRole('region', { name: 'Performance' })).toBeInTheDocument();
  });
});
