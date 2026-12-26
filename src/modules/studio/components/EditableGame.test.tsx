import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps, memo } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { CreateGameParams, GameEvents } from '@/modules/game/engine/createGame';
import type { MakeOverlay } from '@/modules/game/engine/frame';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import { DEFAULT_LOOK } from '@/modules/game/infra/look';
import { TEST_TUNING } from '@/modules/game/lib/fixtures';
import { type Look, LOOK_BEFORE, LOOK_FIELDS } from '@/modules/game/lib/look';
import type { GameStats } from '@/modules/game/lib/stats';
import type { Tuning } from '@/modules/game/lib/tuning';
import { EditableGame } from '@/modules/studio/components/EditableGame';
import { type StudioMessageKey, studioT } from '@/modules/studio/hooks/useStudioTranslation';
import type { TuningDraftSaver } from '@/modules/studio/hooks/useTuningDraftSaver';
import { loadLook, saveLook } from '@/modules/studio/infra/look.storage';

/** The game stands in (jsdom has no WebGL): the test reports to the page as the game would. */
const game = vi.hoisted(() => ({
  events: null as GameEvents | null,
  /** What each game was made with, in the order they were made. */
  made: [] as CreateGameParams[],
  setTuning: vi.fn<(tuning: Tuning) => void>(),
  setLook: vi.fn<(look: Look) => void>(),
  setOverlay: vi.fn<(make: MakeOverlay | null) => void>(),
}));
vi.mock('@/modules/game/engine/createGame', () => ({
  createGame: (_container: HTMLElement, options: CreateGameParams) => {
    game.events = options.events ?? null;
    game.made.push(options);
    return {
      setTuning: game.setTuning,
      setLook: game.setLook,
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

// What the editor draws, counted three ways: its own top (through `DraftStatus`, which the top
// draws itself); each place a slider panel is held, by the panel's group (drawn with the section
// round it); and each panel itself (memoized, as the panel is: drawn only when its props change).
const draws = vi.hoisted(() => ({
  top: vi.fn<() => void>(),
  held: vi.fn<(group: string) => void>(),
  panel: vi.fn<() => void>(),
}));
vi.mock('@/modules/studio/components/DraftStatus', async (load) => {
  const { DraftStatus } = await load<typeof import('@/modules/studio/components/DraftStatus')>();
  return {
    DraftStatus: (props: ComponentProps<typeof DraftStatus>) => {
      draws.top();
      return <DraftStatus {...props} />;
    },
  };
});
vi.mock('@/modules/studio/components/TuningPanel', async (load) => {
  const { TuningPanel } = await load<typeof import('@/modules/studio/components/TuningPanel')>();
  type Props = ComponentProps<typeof TuningPanel>;
  const Panel = memo(function CountedPanel(props: Props) {
    draws.panel();
    return <TuningPanel {...props} />;
  });
  return {
    TuningPanel: (props: Props) => {
      draws.held(props.group);
      return <Panel {...props} />;
    },
  };
});

/** What the editor has drawn so far, as the stand-ins above count it. */
function drawn() {
  const held: Record<string, number> = {};
  for (const [group] of draws.held.mock.calls) {
    held[group] = (held[group] ?? 0) + 1;
  }
  return { top: draws.top.mock.calls.length, held, panels: draws.panel.mock.calls.length };
}

/** A report of what frames cost, as the game makes one. */
const STATS: GameStats = {
  frames: {
    rate: 60,
    interval: { average: 1 / 60, worst: 0.0312 },
    work: { average: 0.0041, worst: 0.009 },
    stepsPerFrame: 1,
    parts: { rules: 0.0002, views: 0.0021, submit: 0.0016 },
    gpu: { average: 0.0052, worst: 0.0081 },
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
  game.setLook.mockClear();
  game.setOverlay.mockClear();
  localStorage.clear();
  previews.created.mockClear();
  draws.top.mockClear();
  draws.held.mockClear();
  draws.panel.mockClear();
});

interface OpenEditor {
  previewsStarted: number;
  drawn: ReturnType<typeof drawn>;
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
    drawn: drawn(),
  };
}

/**
 * The slider labelled `name`, in the section named `section` if given, found through its label
 * (Base UI hides its thumbs in jsdom).
 */
async function findSlider(name: string, section?: string): Promise<HTMLInputElement> {
  const where =
    section === undefined ? screen : within(screen.getByRole('region', { name: section }));
  const label = await where.findByText(name, { selector: '[data-slot=field-label]' });
  const slider = document.querySelector<HTMLInputElement>(
    `input[type=range][aria-labelledby="${label.id}"]`,
  );

  if (!slider) {
    throw new Error(`No slider is labelled "${name}"`);
  }

  return slider;
}

/** The squad's slider in the Drones section (the enemies have one of that name too). */
const GAP = 'Gap between turns';

/** The look's first slider, as the editor names it. */
const [EXPOSURE] = LOOK_FIELDS;
const EXPOSURE_LABEL = studioT('en')(EXPOSURE.label as StudioMessageKey);

/** A health to report: hers in the fixtures, full. */
const FULL = TEST_TUNING.characters['test-player'].health;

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

    (await findSlider(GAP, 'Drones')).focus();
    await user.keyboard('{ArrowRight}');

    const changed = DEFAULT_TUNING.squad.volleyGap + 0.05;
    await vi.waitFor(() =>
      expect(game.setTuning.mock.lastCall?.[0].squad.volleyGap).toBeCloseTo(changed, 9),
    );
    expect(vi.mocked(draft.keep).mock.lastCall?.[0].squad.volleyGap).toBeCloseTo(changed, 9);
  });

  it('draws the game with the project’s look, or with the one this browser kept', async () => {
    const view = render(
      <TooltipProvider>
        <EditableGame />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.made).toHaveLength(1));
    expect(game.made[0].look).toEqual(DEFAULT_LOOK);
    view.unmount();

    const kept: Look = { ...DEFAULT_LOOK, exposure: DEFAULT_LOOK.exposure + 0.5 };
    saveLook(kept);
    render(
      <TooltipProvider>
        <EditableGame />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.made).toHaveLength(2));
    expect(game.made[1].look).toEqual(kept);
  });

  it('plays the editor’s change of look on the game, and keeps it in this browser alone', async () => {
    const draft: TuningDraftSaver = {
      keep: vi.fn<(tuning: Tuning) => void>(),
      discard: vi.fn<() => void>(),
      status: undefined,
    };
    await openEditor(draft);
    const user = userEvent.setup();
    const kept = vi.mocked(draft.keep).mock.calls.length;
    const tuned = game.setTuning.mock.calls.length;

    (await findSlider(EXPOSURE_LABEL, 'Look')).focus();
    await user.keyboard('{ArrowRight}');

    const brighter = DEFAULT_LOOK.exposure + EXPOSURE.step;
    await vi.waitFor(() =>
      expect(game.setLook.mock.lastCall?.[0].exposure).toBeCloseTo(brighter, 9),
    );
    expect(loadLook()?.exposure).toBeCloseTo(brighter, 9);
    // No setting of the game changed: nothing more for the game's tuning or the account's draft.
    expect(game.setTuning.mock.calls).toHaveLength(tuned);
    expect(vi.mocked(draft.keep).mock.calls).toHaveLength(kept);
  });

  it('draws the game as it was while the editor’s switch is on, and with its look again after', async () => {
    await openEditor();
    const user = userEvent.setup();
    const asItWas = within(screen.getByRole('region', { name: 'Look' })).getByRole('switch', {
      name: 'As it was',
    });

    await user.click(asItWas);
    await vi.waitFor(() => expect(game.setLook).toHaveBeenLastCalledWith(LOOK_BEFORE));
    // Never a part of the look: nothing is kept by it.
    expect(loadLook()).toBeNull();

    await user.click(asItWas);
    await vi.waitFor(() => expect(game.setLook).toHaveBeenLastCalledWith(DEFAULT_LOOK));

    // Closed with the switch on, the editor leaves the game its look: the switch is out of sight.
    await user.click(asItWas);
    await vi.waitFor(() => expect(game.setLook).toHaveBeenLastCalledWith(LOOK_BEFORE));
    await user.click(screen.getByRole('button', { name: 'Editor' }));
    await vi.waitFor(() => expect(game.setLook).toHaveBeenLastCalledWith(DEFAULT_LOOK));
  });

  it('draws only the moved slider’s section as a slider moves, and no panel again', async () => {
    const { previewsStarted, drawn: before } = await openEditor();
    const user = userEvent.setup();

    (await findSlider(GAP, 'Drones')).focus();
    await user.keyboard('{ArrowRight}{ArrowRight}');

    // Played on the game, which hands the editor its new tuning each time: the editor reads it
    // only as it opens, so its top is not drawn again.
    const changed = DEFAULT_TUNING.squad.volleyGap + 0.1;
    await vi.waitFor(() =>
      expect(game.setTuning.mock.lastCall?.[0].squad.volleyGap).toBeCloseTo(changed, 9),
    );
    const after = drawn();
    expect(after.top).toBe(before.top);
    // The Drones section draws its header again (whether it can be reset), and with it the places
    // of its two panels (the squad's and the type's), and no other section does. No panel is
    // drawn: the slider moved draws itself.
    expect({ ...after.held, drones: 0, squad: 0 }).toEqual({ ...before.held, drones: 0, squad: 0 });
    expect(after.panels).toBe(before.panels);
    expect(previews.created).toHaveBeenCalledTimes(previewsStarted);
  });

  it('shows each hit, the healing after it and the score, without drawing the editor again', async () => {
    const { previewsStarted, drawn: before } = await openEditor();

    // Read off the HUD: the editor's Health slider shows a number too.
    const shown = () => screen.getByText(`of ${FULL}`).parentElement;
    act(() => game.events?.onPlayerHealth?.(FULL - 20));
    expect(shown()).toHaveTextContent(`${FULL - 20} of ${FULL}`);
    // Coming back a point at a time, as the game reports it.
    for (let health = FULL - 19; health <= FULL; health += 1) {
      act(() => game.events?.onPlayerHealth?.(health));
    }
    act(() => game.events?.onEnemiesDown?.(3));

    expect(shown()).toHaveTextContent(`${FULL} of ${FULL}`);
    expect(screen.getByText('Enemies down').parentElement).toHaveTextContent('Enemies down3');
    expect(drawn()).toEqual(before);
    expect(previews.created).toHaveBeenCalledTimes(previewsStarted);
  });

  it('does not draw the editor again for what the game view itself changes', async () => {
    const { previewsStarted, drawn: before } = await openEditor();

    // The mouse taken and let go of: the game view shows or hides its controls hint.
    act(() => game.events?.onPointerLock?.(true));
    act(() => game.events?.onPointerLock?.(false));

    expect(drawn()).toEqual(before);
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
    const screenOf = (tuning: Tuning) => <p>screen: {tuning.squad.volleyGap.toFixed(2)} s</p>;
    const view = render(
      <TooltipProvider>
        <EditableGame draft={draft} />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    await user.click(await screen.findByRole('button', { name: 'Editor' }));
    (await findSlider(GAP, 'Drones')).focus();
    await user.keyboard('{ArrowRight}');
    const changed = DEFAULT_TUNING.squad.volleyGap + 0.05;
    await vi.waitFor(() =>
      expect(game.setTuning.mock.lastCall?.[0].squad.volleyGap).toBeCloseTo(changed, 9),
    );

    view.rerender(
      <TooltipProvider>
        <EditableGame draft={draft} setup={screenOf} />
      </TooltipProvider>,
    );
    expect(screen.getByText(`screen: ${changed.toFixed(2)} s`)).toBeInTheDocument();
    expect(screen.queryByRole('application')).not.toBeInTheDocument();

    const picked = { character: 'player', weapons: ['laser'], drones: ['sentinel', 'sentinel'] };
    view.rerender(
      <TooltipProvider>
        <EditableGame draft={draft} loadout={picked} onChangeLoadout={() => {}} />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.made).toHaveLength(2));
    expect(game.made[1].loadout).toBe(picked);
    expect(game.made[1].tuning?.squad.volleyGap).toBeCloseTo(changed, 9);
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
