import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps, memo } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { CreateGameParams, GameEvents } from '@/modules/game/engine/createGame';
import type { MakeDrawer } from '@/modules/game/engine/drawer';
import type { MakeOverlay } from '@/modules/game/engine/frame';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import { DEFAULT_LOOK } from '@/modules/game/infra/look';
import { QUALITY_STORAGE_KEY, saveQualityTier } from '@/modules/game/infra/quality.storage';
import { TEST_TUNING } from '@/modules/game/lib/fixtures';
import { type Look, LOOK_BEFORE, LOOK_FIELDS } from '@/modules/game/lib/look';
import {
  lightingOf,
  QUALITIES,
  type Quality,
  qualityOf,
  RENDER_SCALE,
} from '@/modules/game/lib/quality';
import type { RendererChoice } from '@/modules/game/lib/renderer';
import type { GameStats } from '@/modules/game/lib/stats';
import type { Tuning } from '@/modules/game/lib/tuning';
import { EditableGame } from '@/modules/studio/components/EditableGame';
import { type StudioMessageKey, studioT } from '@/modules/studio/hooks/useStudioTranslation';
import type { TuningDraftSaver } from '@/modules/studio/hooks/useTuningDraftSaver';
import { loadLook, saveLook } from '@/modules/studio/infra/look.storage';
import { loadRenderer, saveRenderer } from '@/modules/studio/infra/renderer.storage';
import { loadRenderScale, saveRenderScale } from '@/modules/studio/infra/renderScale.storage';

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

// The renderers' code stands in: today's needs none, and each other is a thing of its own here.
const drawers = vi.hoisted(() => ({
  asked: [] as string[],
  /** What each was asked to draw with, in the order they were asked. */
  qualities: [] as Quality[],
  made: {} as Record<string, MakeDrawer>,
}));
vi.mock('@/modules/game/infra/loadDrawer', () => ({
  loadDrawer: async (choice: RendererChoice, quality: Quality): Promise<MakeDrawer | undefined> => {
    drawers.asked.push(choice);
    drawers.qualities.push(quality);
    if (choice === 'classic') {
      return undefined;
    }
    drawers.made[choice] ??= () => {
      throw new Error('no renderer is made here');
    };

    return drawers.made[choice];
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
  lighting: lightingOf(QUALITIES.medium, false),
  drawCalls: 84,
  shadowDraws: 41,
  copies: 36,
  triangles: 123_456,
  geometries: 40,
  textures: 12,
  pieces: 3,
  pieceTriangles: 24_932,
  lastCut: 0.0107,
  rays: { count: 12, time: 0.0096 },
  modelBytes: 10_700_000,
  drawnBy: { renderer: 'WebGLRenderer', backend: 'WebGL 2' },
  passes: null,
};

beforeEach(() => {
  game.events = null;
  game.made = [];
  drawers.asked = [];
  drawers.qualities = [];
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

  it('draws the game with today’s renderer, or with the one this browser kept', async () => {
    const view = render(
      <TooltipProvider>
        <EditableGame />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.made).toHaveLength(1));
    expect(game.made[0].drawer).toBeUndefined();
    view.unmount();

    saveRenderer('webgl2');
    render(
      <TooltipProvider>
        <EditableGame />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.made).toHaveLength(2));
    expect(game.made[1].drawer).toBe(drawers.made.webgl2);
    expect(drawers.asked).toEqual(['classic', 'webgl2']);
  });

  it('makes the game again with the renderer picked in the editor, and keeps the pick in this browser', async () => {
    const user = userEvent.setup();
    await openEditor();
    const section = screen.getByRole('region', { name: 'Renderer' });
    expect(game.made).toHaveLength(1);

    await user.click(within(section).getByRole('combobox', { name: 'Drawn by' }));
    await user.click(await screen.findByRole('option', { name: 'WebGPURenderer on WebGPU' }));

    await vi.waitFor(() => expect(game.made).toHaveLength(2));
    expect(game.made[1].drawer).toBe(drawers.made.webgpu);
    expect(loadRenderer()).toBe('webgpu');
    // The new game plays what the last one did: only what draws it changed.
    expect(game.made[1].tuning).toBe(game.made[0].tuning);
    expect(game.made[1].look).toEqual(game.made[0].look);
    // The editor stays open beside it, on the renderer picked.
    expect(within(section).getByRole('combobox', { name: 'Drawn by' })).toHaveTextContent(
      'WebGPURenderer on WebGPU',
    );

    // Its reset goes back to today's, and that is a new game too.
    await user.click(within(section).getByRole('button', { name: 'Reset all Renderer settings' }));
    await vi.waitFor(() => expect(game.made).toHaveLength(3));
    expect(game.made[2].drawer).toBeUndefined();
    expect(loadRenderer()).toBe('classic');
  });

  it('draws the game with this browser’s tier, at the render scale the editor kept', async () => {
    const view = render(
      <TooltipProvider>
        <EditableGame />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.made).toHaveLength(1));
    // Nothing kept: the device's own tier, as it ships.
    expect(game.made[0].quality).toBe(QUALITIES.medium);
    view.unmount();

    saveQualityTier('high');
    saveRenderScale(0.75);
    render(
      <TooltipProvider>
        <EditableGame />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.made).toHaveLength(2));
    expect(game.made[1].quality).toEqual(qualityOf('high', 0.75));
    // What fetches the renderer is told the same: the low tier fetches no other.
    expect(drawers.qualities).toEqual([QUALITIES.medium, qualityOf('high', 0.75)]);
  });

  it('makes the game again on the tier picked in the editor: the player’s own preference', async () => {
    const user = userEvent.setup();
    await openEditor();
    const section = screen.getByRole('region', { name: 'Renderer' });
    expect(game.made).toHaveLength(1);

    await user.click(within(section).getByRole('combobox', { name: 'Quality tier' }));
    await user.click(await screen.findByRole('option', { name: 'High' }));

    await vi.waitFor(() => expect(game.made).toHaveLength(2));
    expect(game.made[1].quality).toBe(QUALITIES.high);
    // Kept where the Preferences page keeps it, not with the studio's own.
    expect(localStorage.getItem(QUALITY_STORAGE_KEY)).toBe('high');
    // Only what it is drawn with changed.
    expect(game.made[1].tuning).toBe(game.made[0].tuning);
    expect(game.made[1].drawer).toBe(game.made[0].drawer);
  });

  it('makes the game again at the render scale set in the editor, and keeps it in this browser', async () => {
    const user = userEvent.setup();
    await openEditor();
    const section = screen.getByRole('region', { name: 'Renderer' });

    (await findSlider('Render scale', 'Renderer')).focus();
    await user.keyboard('{ArrowLeft}');

    await vi.waitFor(() => expect(game.made).toHaveLength(2));
    expect(game.made[1].quality?.tier).toBe('medium');
    expect(game.made[1].quality?.renderScale).toBeCloseTo(1 - RENDER_SCALE.step, 9);
    expect(loadRenderScale()).toBeCloseTo(1 - RENDER_SCALE.step, 9);
    // The player's tier is as it was: the scale is the studio's alone.
    expect(localStorage.getItem(QUALITY_STORAGE_KEY)).toBeNull();

    // Its reset goes back to the tier's own, and that is a new game too.
    await user.click(within(section).getByRole('button', { name: 'Reset all Renderer settings' }));
    await vi.waitFor(() => expect(game.made).toHaveLength(3));
    expect(game.made[2].quality).toBe(QUALITIES.medium);
    expect(loadRenderScale()).toBeNull();
  });

  it('says over the game which tier draws it, at what scale, through which passes', async () => {
    saveQualityTier('high');
    saveRenderScale(0.75);
    render(
      <TooltipProvider>
        <EditableGame />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    act(() => game.events?.onStats?.({ ...STATS, passes: ['world', 'copy', 'bloom', 'output'] }));

    const readout = await screen.findByRole('region', { name: 'Performance' });
    expect(within(readout).getByText('Quality').nextElementSibling).toHaveTextContent(
      'High · × 0.75',
    );
    expect(within(readout).getByText('Passes').nextElementSibling).toHaveTextContent(
      'world · copy · bloom · output',
    );
  });

  it('says so over a game on the new renderer, which has no pipeline for the high tier', async () => {
    saveQualityTier('high');
    saveRenderer('webgl2');
    render(
      <TooltipProvider>
        <EditableGame />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    act(() =>
      game.events?.onStats?.({
        ...STATS,
        drawnBy: { renderer: 'WebGPURenderer', backend: 'WebGL 2' },
        passes: null,
      }),
    );

    const readout = await screen.findByRole('region', { name: 'Performance' });
    expect(within(readout).getByText('Passes').nextElementSibling).toHaveTextContent(
      'None: no pipeline on this renderer',
    );
  });

  it('makes no game again for anything else the editor changes', async () => {
    await openEditor();
    const asked = drawers.asked.length;

    (await findSlider(EXPOSURE_LABEL, 'Look')).focus();
    await userEvent.setup().keyboard('{ArrowRight}');
    await vi.waitFor(() => expect(game.setLook).toHaveBeenCalled());

    expect(game.made).toHaveLength(1);
    expect(drawers.asked).toHaveLength(asked);
  });

  it('says over the game what draws it, against what was picked', async () => {
    saveRenderer('webgpu');
    render(
      <TooltipProvider>
        <EditableGame />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    // A browser with no WebGPU: three.js draws through its own WebGL 2, and says nothing.
    act(() =>
      game.events?.onStats?.({
        ...STATS,
        drawnBy: { renderer: 'WebGPURenderer', backend: 'WebGL 2' },
      }),
    );

    const readout = await screen.findByRole('region', { name: 'Performance' });
    expect(within(readout).getByText('Renderer').nextElementSibling).toHaveTextContent(
      'WebGPURenderer on WebGL 2: not what was picked',
    );
  });

  it('under a game the picked renderer could not draw, offers the way back to today’s', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const user = userEvent.setup();
    saveRenderer('webgpu');
    render(
      <TooltipProvider>
        <EditableGame />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.events).not.toBeNull());
    expect(screen.queryByRole('button', { name: 'Back to WebGLRenderer' })).not.toBeInTheDocument();

    act(() => game.events?.onFailure?.(new Error('The WebGPU device was lost')));
    await user.click(await screen.findByRole('button', { name: 'Back to WebGLRenderer' }));

    await vi.waitFor(() => expect(game.made).toHaveLength(2));
    expect(game.made[1].drawer).toBeUndefined();
    expect(loadRenderer()).toBe('classic');
    expect(screen.queryByRole('button', { name: 'Back to WebGLRenderer' })).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it('offers no way back where today’s renderer itself could not draw', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <TooltipProvider>
        <EditableGame />
      </TooltipProvider>,
    );
    await vi.waitFor(() => expect(game.events).not.toBeNull());

    act(() => game.events?.onFailure?.(new Error('The context was lost')));

    expect(
      await screen.findByText('The game couldn’t start. Your browser may not support WebGL.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back to WebGLRenderer' })).not.toBeInTheDocument();
    vi.restoreAllMocks();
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
