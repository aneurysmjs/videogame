import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EditorSidebar } from '@/modules/game/components/EditorSidebar';
import type { CharacterModel } from '@/modules/game/infra/characterModels';
import { EDITOR_WIDTH } from '@/modules/game/lib/editorWidth';
import { DEFAULT_TUNING, type Tuning, TUNING_FIELDS } from '@/modules/game/lib/tuning';

// The preview's engine needs WebGL, which jsdom hasn't: it stays loading here.
vi.mock('@/modules/game/engine/modelPreview', () => ({
  createModelPreview: () => ({ play() {}, setTurn() {}, dispose() {} }),
}));

function renderSidebar({
  initialTuning = DEFAULT_TUNING,
  playerModel = null,
  enemyModel = null,
  width = EDITOR_WIDTH.initial,
}: {
  initialTuning?: Tuning;
  playerModel?: CharacterModel | null;
  enemyModel?: CharacterModel | null;
  width?: number;
} = {}) {
  const onTuningChange = vi.fn<(tuning: Tuning) => void>();
  const onWidthChange = vi.fn<(width: number) => void>();
  const onClose = vi.fn<() => void>();
  render(
    <EditorSidebar
      playerModel={playerModel}
      enemyModel={enemyModel}
      initialTuning={initialTuning}
      onTuningChange={onTuningChange}
      width={width}
      onWidthChange={onWidthChange}
      onClose={onClose}
    />,
  );
  return { onTuningChange, onWidthChange, onClose };
}

/**
 * A slider, found through the visible label that names it (`aria-labelledby`). Not by role and
 * name: Base UI keeps a thumb hidden until it has measured the track, jsdom has no layout to
 * measure, and Testing Library gives a hidden element no name.
 */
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

/** The sidebar's draggable edge. jsdom has no pointer capture to give, so it gets a stand-in. */
function edge(): HTMLElement {
  const handle = screen.getByRole('separator', { name: 'Resize the editor' });
  handle.setPointerCapture = () => {};
  return handle;
}

/** The last tuning the sidebar reported. */
function latest(onTuningChange: ReturnType<typeof renderSidebar>['onTuningChange']): Tuning {
  return onTuningChange.mock.lastCall?.[0] as Tuning;
}

describe('EditorSidebar', () => {
  it('has a section for the character, the drones and the enemies, one after another', () => {
    renderSidebar();
    const editor = screen.getByRole('complementary', { name: 'Editor' });
    const sections = within(editor).getAllByRole('region');

    expect(sections).toHaveLength(3);
    expect(within(editor).getByRole('region', { name: 'Character' })).toBe(sections[0]);
    expect(within(editor).getByRole('region', { name: 'Drones' })).toBe(sections[1]);
    expect(within(editor).getByRole('region', { name: 'Enemies' })).toBe(sections[2]);
  });

  it('shows every setting of every section at once, each named by its label', async () => {
    renderSidebar();

    for (const group of ['character', 'drones', 'enemies'] as const) {
      const section = screen.getByRole('region', { name: new RegExp(group, 'i') });
      expect(within(section).getAllByRole('slider', { hidden: true })).toHaveLength(
        TUNING_FIELDS[group].length,
      );
    }
    expect(await findSlider('Run speed')).toBeInTheDocument();
    expect(await findSlider('Bolt damage')).toBeInTheDocument();
  });

  it('says where each model goes while there is none', () => {
    renderSidebar();
    const character = screen.getByRole('region', { name: 'Character' });
    const enemies = screen.getByRole('region', { name: 'Enemies' });

    expect(within(character).getByText(/No model yet/)).toHaveTextContent(
      'you play as the capsule. Add a .glb at src/modules/game/assets/characters/player.glb',
    );
    expect(within(enemies).getByText(/No model yet/)).toHaveTextContent(
      'enemies are robots. Add a .glb at src/modules/game/assets/characters/enemy-type-1.glb',
    );
  });

  it('shows each model in its own section', () => {
    renderSidebar({
      playerModel: { url: '/player.glb', animations: [] },
      enemyModel: { url: '/enemy-type-1.glb', animations: [] },
    });

    for (const [name, file] of [
      ['Character', 'player.glb'],
      ['Enemies', 'enemy-type-1.glb'],
    ]) {
      const section = screen.getByRole('region', { name });
      expect(within(section).getByText(/Drawn with your model/)).toHaveTextContent(file);
      // And shown, by the 3D preview (its own tests: ModelPreview.test.tsx).
      expect(within(section).getByText('Loading the model…')).toBeInTheDocument();
    }
    expect(screen.queryByRole('region', { name: 'Drones' })).not.toHaveTextContent('model');
  });

  it('reports a change as the slider moves', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar();

    const count = await findSlider('Drones');
    count.focus();
    await user.keyboard('{ArrowRight}{ArrowRight}');

    await vi.waitFor(() => expect(latest(onTuningChange).drones.count).toBe(6));
    expect(latest(onTuningChange).enemies).toEqual(DEFAULT_TUNING.enemies);
  });

  it('starts from the tuning it is given', async () => {
    renderSidebar({
      initialTuning: {
        ...DEFAULT_TUNING,
        enemies: { ...DEFAULT_TUNING.enemies, maxHealth: 7 },
      },
    });

    expect(await findSlider('Hits to take down')).toHaveValue('7');
  });

  it('puts one setting back to its default, and only that one', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar({
      initialTuning: {
        ...DEFAULT_TUNING,
        character: { ...DEFAULT_TUNING.character, speed: 3, height: 2 },
      },
    });

    await user.click(screen.getByRole('button', { name: 'Reset Run speed to 6.0 m/s' }));

    await vi.waitFor(() => expect(latest(onTuningChange).character.speed).toBe(6));
    expect(latest(onTuningChange).character.height).toBe(2);
    expect(await findSlider('Run speed')).toHaveValue('6');
  });

  it('has nothing to reset for a setting already at its default', () => {
    renderSidebar();

    expect(screen.getByRole('button', { name: 'Reset Run speed to 6.0 m/s' })).toBeDisabled();
  });

  it('puts a whole section back to its defaults, and only that section', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar({
      initialTuning: {
        character: { ...DEFAULT_TUNING.character, speed: 3 },
        drones: { ...DEFAULT_TUNING.drones, count: 9, range: 20 },
        enemies: { ...DEFAULT_TUNING.enemies, boltSpeed: 40 },
      },
    });

    await user.click(screen.getByRole('button', { name: 'Reset all Drones settings' }));

    await vi.waitFor(() => expect(latest(onTuningChange).drones).toEqual(DEFAULT_TUNING.drones));
    expect(latest(onTuningChange).enemies.boltSpeed).toBe(40);
    expect(latest(onTuningChange).character.speed).toBe(3);
    expect(screen.getByRole('button', { name: 'Reset all Drones settings' })).toBeDisabled();
  });

  it('has nothing to reset in a section already at its defaults', () => {
    renderSidebar();

    expect(screen.getByRole('button', { name: 'Reset all Enemies settings' })).toBeDisabled();
  });

  it('is as wide as it is told', () => {
    renderSidebar({ width: 480 });

    expect(screen.getByRole('complementary', { name: 'Editor' })).toHaveStyle({ width: '480px' });
    expect(screen.getByRole('separator', { name: 'Resize the editor' })).toHaveAttribute(
      'aria-valuenow',
      '480',
    );
  });

  it('widens when its edge is dragged left, and narrows when dragged right', () => {
    const { onWidthChange } = renderSidebar({ width: 400 });
    const handle = edge();

    fireEvent.pointerDown(handle, { button: 0, clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 900, pointerId: 1 });
    expect(onWidthChange).toHaveBeenLastCalledWith(500);

    fireEvent.pointerMove(handle, { clientX: 1050, pointerId: 1 });
    expect(onWidthChange).toHaveBeenLastCalledWith(350);

    // Let go, and moving no longer resizes.
    fireEvent.pointerUp(handle, { pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 500, pointerId: 1 });
    expect(onWidthChange).toHaveBeenCalledTimes(2);
  });

  it('never resizes past its limits', () => {
    const { onWidthChange } = renderSidebar({ width: 400 });
    const handle = edge();

    fireEvent.pointerDown(handle, { button: 0, clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 1900, pointerId: 1 });

    expect(onWidthChange).toHaveBeenLastCalledWith(EDITOR_WIDTH.min);
  });

  it('resizes with the arrow keys, and goes back to its first width on a double-click', async () => {
    const user = userEvent.setup();
    const { onWidthChange } = renderSidebar({ width: 400 });
    const handle = edge();

    handle.focus();
    await user.keyboard('{ArrowLeft}');
    expect(onWidthChange).toHaveBeenLastCalledWith(400 + EDITOR_WIDTH.step);
    await user.keyboard('{ArrowRight}');
    expect(onWidthChange).toHaveBeenLastCalledWith(400 - EDITOR_WIDTH.step);

    await user.dblClick(handle);
    expect(onWidthChange).toHaveBeenLastCalledWith(EDITOR_WIDTH.initial);
  });

  it('closes', async () => {
    const user = userEvent.setup();
    const { onClose } = renderSidebar();

    await user.click(screen.getByRole('button', { name: 'Close the editor' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
