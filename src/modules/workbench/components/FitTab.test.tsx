import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getI18n, type MessageKey } from '@/lib/i18n';
import type { PreviewFit } from '@/modules/game/engine/modelPreview';
import { MANIFEST } from '@/modules/game/infra/assetManifest';
import { CONTENT } from '@/modules/game/infra/content';
import { mapClips } from '@/modules/game/lib/character';
import { TUNING_FIELDS, type TuningField } from '@/modules/game/lib/tuning';
import { HOLD_FIELDS } from '@/modules/game/lib/weapon';
import { Workbench } from '@/modules/workbench/components/Workbench';
import { modelClips } from '@/modules/workbench/lib/assets';

/** The engine stands in: jsdom has no WebGL. Each test sees what the tab asked of it. */
const engine = vi.hoisted(() => ({
  started: [] as { model: { url: string }; fit: PreviewFit; motion?: string; stance?: string }[],
  setFit: vi.fn<(fit: PreviewFit) => void>(),
  setMotion: vi.fn<(motion: string) => void>(),
  setStance: vi.fn<(stance: string) => void>(),
  dispose: vi.fn<() => void>(),
}));

vi.mock('@/modules/game/engine/modelPreview', () => ({
  createFitPreview: (_container: HTMLElement, params: (typeof engine.started)[number]) => {
    engine.started.push(params);
    return {
      setFit: engine.setFit,
      setMotion: engine.setMotion,
      setStance: engine.setStance,
      resetTarget() {},
      dispose: engine.dispose,
    };
  },
  createModelPreview: () => ({ play() {}, setTurn() {}, dispose() {} }),
}));

const SIDE = HOLD_FIELDS.find(({ key }) => key === 'side');

/** A row's label as the form shows it, in English (a row keeps the key of its label). */
function labelOf(row: TuningField | undefined): string {
  return getI18n('en').t((row?.label ?? '') as MessageKey);
}

const SIDE_LABEL = labelOf(SIDE);
const HEIGHT_LABEL = labelOf(HOLD_FIELDS.find(({ key }) => key === 'height'));
const STRIDE_LABEL = labelOf(TUNING_FIELDS.character.find(({ key }) => key === 'stride'));

/** The fit the preview was last given. */
function shown(): PreviewFit | undefined {
  return engine.setFit.mock.lastCall?.[0];
}

/** A slider in the part of the form called `group`, by its label (see EditorSidebar.test). */
async function findSlider(name: string, group: string): Promise<HTMLInputElement> {
  const label = await within(screen.getByRole('region', { name: group })).findByText(name, {
    selector: '[data-slot=field-label]',
  });
  const slider = document.querySelector<HTMLInputElement>(
    `input[type=range][aria-labelledby="${label.id}"]`,
  );
  if (!slider) {
    throw new Error(`No slider is labelled "${name}"`);
  }
  return slider;
}

async function renderFit() {
  render(<Workbench initialTab="fit" />);
  await vi.waitFor(() => expect(engine.started).toHaveLength(1));
}

describe('the Fit tab', () => {
  beforeEach(() => {
    engine.started = [];
    vi.clearAllMocks();
  });

  it('shows the player as her definition has her, weapon aimed', async () => {
    await renderFit();
    const [{ fit, stance, motion }] = engine.started;

    expect(fit.hold).toEqual(CONTENT.player.hold);
    expect(fit.design).toEqual(CONTENT.player.weapon);
    expect(fit.clips).toEqual(CONTENT.player.clips);
    expect(fit.look.height).toBe(CONTENT.player.tuning.height);
    expect([motion, stance]).toEqual(['stand', 'aimed']);
    expect(screen.getByText('Same as the project’s files.')).toBeInTheDocument();
  });

  it('moves the weapon as a slider moves, and says the definition now differs', async () => {
    const user = userEvent.setup();
    await renderFit();
    const resetAll = screen.getByRole('button', { name: 'Reset all' });
    expect(resetAll).toBeDisabled();

    (await findSlider(SIDE_LABEL, 'Hold')).focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() =>
      expect(shown()?.hold.side).toBeCloseTo(CONTENT.player.hold.side + (SIDE?.step ?? 0)),
    );
    expect(shown()?.hold.length).toBe(CONTENT.player.hold.length);
    expect(screen.getByText('Differs from the project’s player.json.')).toBeInTheDocument();
    // The same preview, shown the change: it never starts again for a slider.
    expect(engine.started).toHaveLength(1);

    expect(resetAll).toBeEnabled();
  });

  it('puts every setting back at once with Reset all', async () => {
    const user = userEvent.setup();
    await renderFit();

    (await findSlider(SIDE_LABEL, 'Hold')).focus();
    await user.keyboard('{ArrowRight}');
    (await findSlider(STRIDE_LABEL, 'Look')).focus();
    await user.keyboard('{ArrowRight}');
    const clips = within(screen.getByRole('region', { name: 'Clips' }));
    await user.click(clips.getByRole('combobox', { name: 'Walk' }));
    await user.click(await screen.findByRole('option', { name: 'None' }));
    await vi.waitFor(() => expect(shown()?.clips?.walk).toBeUndefined());

    await user.click(screen.getByRole('button', { name: 'Reset all' }));

    await vi.waitFor(() => expect(shown()?.hold).toEqual(CONTENT.player.hold));
    expect(shown()?.look.stride).toBe(CONTENT.player.tuning.stride);
    expect(shown()?.clips).toEqual(CONTENT.player.clips);
    expect(screen.getByText('Same as the project’s files.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset all' })).toBeDisabled();
    // The sliders show the project's values again.
    expect(await findSlider(SIDE_LABEL, 'Hold')).toHaveValue(String(CONTENT.player.hold.side));
    // The same preview, shown the project's character: nothing is loaded again.
    expect(engine.started).toHaveLength(1);
  });

  it('picks which clip plays each part, or guesses them from the names', async () => {
    const user = userEvent.setup();
    await renderFit();
    const clips = within(screen.getByRole('region', { name: 'Clips' }));

    await user.click(clips.getByRole('combobox', { name: 'Walk' }));
    await user.click(await screen.findByRole('option', { name: 'None' }));

    const { walk: _, ...withoutWalk } = CONTENT.player.clips ?? {};
    await vi.waitFor(() => expect(shown()?.clips).toEqual(withoutWalk));

    await user.click(clips.getByRole('button', { name: 'Guess from the names' }));

    await vi.waitFor(() =>
      expect(shown()?.clips).toEqual(mapClips(modelClips(MANIFEST)[CONTENT.player.model])),
    );
  });

  it('shows the character moving, and the weapon carried as picked', async () => {
    const user = userEvent.setup();
    await renderFit();

    await user.click(screen.getByRole('button', { name: 'Walk' }));
    await user.click(screen.getByRole('button', { name: 'Lowered' }));

    expect(engine.setMotion).toHaveBeenLastCalledWith('walk');
    expect(engine.setStance).toHaveBeenLastCalledWith('lowered');
  });

  it('fits each type of enemy, with no say in how high it holds its weapon', async () => {
    const user = userEvent.setup();
    await renderFit();
    const [, second] = CONTENT.enemies;

    await user.click(screen.getByRole('combobox', { name: 'Character' }));
    await user.click(await screen.findByRole('option', { name: second.label }));

    await vi.waitFor(() => expect(engine.started).toHaveLength(2));
    expect(engine.started[1].fit.hold).toEqual(second.hold);
    const hold = within(screen.getByRole('region', { name: 'Hold' }));
    expect(hold.queryByText(HEIGHT_LABEL, { selector: '[data-slot=field-label]' })).toBeNull();
    expect(hold.getByText(SIDE_LABEL, { selector: '[data-slot=field-label]' })).toBeVisible();
  });
});
