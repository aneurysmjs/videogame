import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EditorToolbar } from '@/modules/game/components/EditorToolbar';
import { DEFAULT_TUNING, type Tuning, TUNING_FIELDS } from '@/modules/game/lib/tuning';

function renderToolbar(initialTuning: Tuning = DEFAULT_TUNING) {
  const onTuningChange = vi.fn<(tuning: Tuning) => void>();
  const onOpenMenu = vi.fn<() => void>();
  render(
    <EditorToolbar
      initialTuning={initialTuning}
      onTuningChange={onTuningChange}
      onOpenMenu={onOpenMenu}
    />,
  );
  return { onTuningChange, onOpenMenu };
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

/** The last tuning the toolbar reported. */
function latest(onTuningChange: ReturnType<typeof renderToolbar>['onTuningChange']): Tuning {
  return onTuningChange.mock.lastCall?.[0] as Tuning;
}

describe('EditorToolbar', () => {
  it('shows the drones and enemies settings and the menu, and how many drones there are', () => {
    renderToolbar();
    const toolbar = screen.getByRole('toolbar', { name: 'Editor' });

    expect(within(toolbar).getByRole('button', { name: /Drones/ })).toHaveTextContent('4');
    expect(within(toolbar).getByRole('button', { name: /Enemies/ })).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: /Menu/ })).toBeInTheDocument();
  });

  it('leaves only the menu for a player who may not edit', () => {
    render(
      <EditorToolbar
        onTuningChange={vi.fn<(tuning: Tuning) => void>()}
        onOpenMenu={vi.fn<() => void>()}
        canEdit={false}
      />,
    );
    const toolbar = screen.getByRole('toolbar', { name: 'Game' });

    expect(within(toolbar).getAllByRole('button')).toHaveLength(1);
    expect(within(toolbar).getByRole('button', { name: /Menu/ })).toBeInTheDocument();
    expect(screen.queryByRole('toolbar', { name: 'Editor' })).not.toBeInTheDocument();
  });

  it('opens a slider for every drone setting, each named by its label', async () => {
    const user = userEvent.setup();
    renderToolbar();

    await user.click(screen.getByRole('button', { name: /Drones/ }));

    for (const field of TUNING_FIELDS.drones) {
      expect(await findSlider(field.label)).toBeInTheDocument();
    }
    expect(screen.getAllByRole('slider', { hidden: true })).toHaveLength(
      TUNING_FIELDS.drones.length,
    );
  });

  it('reports a change as the slider moves, and shows the new value', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderToolbar();

    await user.click(screen.getByRole('button', { name: /Drones/ }));
    const count = await findSlider('Drones');
    count.focus();
    await user.keyboard('{ArrowRight}{ArrowRight}');

    await vi.waitFor(() => expect(latest(onTuningChange).drones.count).toBe(6));
    expect(latest(onTuningChange).enemies).toEqual(DEFAULT_TUNING.enemies);
    expect(screen.getByRole('button', { name: /Drones/ })).toHaveTextContent('6');
  });

  it('starts from the tuning it is given', async () => {
    const user = userEvent.setup();
    renderToolbar({ ...DEFAULT_TUNING, enemies: { ...DEFAULT_TUNING.enemies, maxHealth: 7 } });

    await user.click(screen.getByRole('button', { name: /Enemies/ }));

    expect(await findSlider('Hits to take down')).toHaveValue('7');
  });

  it('puts a group back to its defaults', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderToolbar({
      drones: { ...DEFAULT_TUNING.drones, count: 9, range: 20 },
      enemies: { ...DEFAULT_TUNING.enemies, boltSpeed: 40 },
    });

    await user.click(screen.getByRole('button', { name: /Drones/ }));
    await user.click(await screen.findByRole('button', { name: 'Reset to defaults' }));

    await vi.waitFor(() => expect(latest(onTuningChange).drones).toEqual(DEFAULT_TUNING.drones));
    // Only the group it is in.
    expect(latest(onTuningChange).enemies.boltSpeed).toBe(40);
  });

  it('opens the menu', async () => {
    const user = userEvent.setup();
    const { onOpenMenu } = renderToolbar();

    await user.click(screen.getByRole('button', { name: /Menu/ }));

    expect(onOpenMenu).toHaveBeenCalledTimes(1);
  });
});
