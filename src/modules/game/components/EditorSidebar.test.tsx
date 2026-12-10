import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EditorSidebar } from '@/modules/game/components/EditorSidebar';
import { DEFAULT_TUNING, type Tuning, TUNING_FIELDS } from '@/modules/game/lib/tuning';

function renderSidebar(initialTuning: Tuning = DEFAULT_TUNING) {
  const onTuningChange = vi.fn<(tuning: Tuning) => void>();
  const onClose = vi.fn<() => void>();
  render(
    <EditorSidebar
      initialTuning={initialTuning}
      onTuningChange={onTuningChange}
      onClose={onClose}
    />,
  );
  return { onTuningChange, onClose };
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

/** The last tuning the sidebar reported. */
function latest(onTuningChange: ReturnType<typeof renderSidebar>['onTuningChange']): Tuning {
  return onTuningChange.mock.lastCall?.[0] as Tuning;
}

describe('EditorSidebar', () => {
  it('has a tab for the drones and one for the enemies, and starts on the drones', () => {
    renderSidebar();
    const editor = screen.getByRole('complementary', { name: 'Editor' });

    expect(within(editor).getByRole('tab', { name: /Drones/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(within(editor).getByRole('tab', { name: /Enemies/ })).toBeInTheDocument();
  });

  it('shows a slider for every drone setting, each named by its label', async () => {
    renderSidebar();

    for (const field of TUNING_FIELDS.drones) {
      expect(await findSlider(field.label)).toBeInTheDocument();
    }
    expect(screen.getAllByRole('slider', { hidden: true })).toHaveLength(
      TUNING_FIELDS.drones.length,
    );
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
    const user = userEvent.setup();
    renderSidebar({ ...DEFAULT_TUNING, enemies: { ...DEFAULT_TUNING.enemies, maxHealth: 7 } });

    await user.click(screen.getByRole('tab', { name: /Enemies/ }));

    expect(await findSlider('Hits to take down')).toHaveValue('7');
  });

  it('keeps a change made on one tab when you go to the other and back', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar();

    const count = await findSlider('Drones');
    count.focus();
    await user.keyboard('{ArrowRight}');
    await user.click(screen.getByRole('tab', { name: /Enemies/ }));
    await user.click(screen.getByRole('tab', { name: /Drones/ }));

    expect(await findSlider('Drones')).toHaveValue('5');
    expect(latest(onTuningChange).drones.count).toBe(5);
  });

  it('puts a group back to its defaults', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar({
      drones: { ...DEFAULT_TUNING.drones, count: 9, range: 20 },
      enemies: { ...DEFAULT_TUNING.enemies, boltSpeed: 40 },
    });

    await user.click(screen.getByRole('button', { name: 'Reset to defaults' }));

    await vi.waitFor(() => expect(latest(onTuningChange).drones).toEqual(DEFAULT_TUNING.drones));
    // Only the group it is in.
    expect(latest(onTuningChange).enemies.boltSpeed).toBe(40);
  });

  it('closes', async () => {
    const user = userEvent.setup();
    const { onClose } = renderSidebar();

    await user.click(screen.getByRole('button', { name: 'Close the editor' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
