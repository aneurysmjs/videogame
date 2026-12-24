import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MANIFEST } from '@/modules/game/infra/assetManifest';
import { CONTENT } from '@/modules/game/infra/content';
import { mapClips } from '@/modules/game/lib/character';
import { TUNING_FIELDS, type TuningField } from '@/modules/game/lib/tuning';
import { HOLD_FIELDS, POINT_FIELDS } from '@/modules/game/lib/weapon';
import { carriedBy, carriedOf, carriersOf } from '@/modules/game/lib/weaponRegistry';
import { Workbench } from '@/modules/studio/components/Workbench';
import type { PreviewFit } from '@/modules/studio/engine/modelPreview';
import { type StudioMessageKey, studioT } from '@/modules/studio/hooks/useStudioTranslation';
import type { SavePortrait } from '@/modules/studio/infra/contentSave';
import { modelClips } from '@/modules/studio/lib/assets';

/** The engine stands in: jsdom has no WebGL. Each test sees what the tab asked of it. */
const engine = vi.hoisted(() => ({
  started: [] as {
    model: { url: string };
    fit: PreviewFit;
    motion?: string;
    stance?: string;
    onLoad?: () => void;
  }[],
  setFit: vi.fn<(fit: PreviewFit) => void>(),
  setMotion: vi.fn<(motion: string) => void>(),
  setStance: vi.fn<(stance: string) => void>(),
  portrait: vi.fn<(fit: PreviewFit) => Promise<Blob | null>>(),
  dispose: vi.fn<() => void>(),
}));

vi.mock('@/modules/studio/engine/modelPreview', () => ({
  createFitPreview: (_container: HTMLElement, params: (typeof engine.started)[number]) => {
    engine.started.push(params);
    // Its model is in at once.
    params.onLoad?.();
    return {
      setFit: engine.setFit,
      setMotion: engine.setMotion,
      setStance: engine.setStance,
      resetTarget() {},
      portrait: engine.portrait,
      dispose: engine.dispose,
    };
  },
  createModelPreview: () => ({ play() {}, setTurn() {}, dispose() {} }),
}));

// sonner's stylesheet (97 rules, put in the page as the workbench imports it) leaves this file's
// page, as in EditorSidebar.test: each query by role reads the computed style of every element it
// looks at, which matches every rule, and no test here looks at a toast. It is a fifth to a quarter
// of the file's time, on the Mac and on one CPU.
beforeAll(() => {
  for (const style of document.querySelectorAll('style')) {
    if (style.textContent?.includes('[data-sonner-toaster]')) {
      style.remove();
    }
  }
});

const SIDE = HOLD_FIELDS.find(({ key }) => key === 'side');

/** A row's label as the form shows it, in English (a row keeps the key of its label). */
function labelOf(row: TuningField | undefined): string {
  return studioT('en')((row?.label ?? '') as StudioMessageKey);
}

const SIDE_LABEL = labelOf(SIDE);
const MUZZLE = POINT_FIELDS.find(({ key }) => key === 'muzzle');
const MUZZLE_LABEL = labelOf(MUZZLE);
/** The player's weapons as the project's files have her carry them. */
const [HER] = CONTENT.characters;
const CARRIED = carriedOf(HER, CONTENT.weapons);
/** Her first weapon, on key 1, as the project's files have her carry it. */
const HERS = CARRIED[0];
/** Her launcher, on her shoulder (its hold of its own), as the project's files have it. */
const LAUNCHER = CARRIED.find(({ weapon }) => HER.holds?.[weapon.id] !== undefined);
const HEIGHT_LABEL = labelOf(HOLD_FIELDS.find(({ key }) => key === 'height'));
const STRIDE_LABEL = labelOf(TUNING_FIELDS.characters.find(({ key }) => key === 'stride'));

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

async function renderFit(onSavePortrait?: SavePortrait) {
  render(<Workbench initialTab="fit" onSavePortrait={onSavePortrait} />);
  await vi.waitFor(() => expect(engine.started).toHaveLength(1));
}

/** A picture `length` bytes long, of `type`: a WebP's header, or a PNG's. */
function picture(length: number, type = 'image/webp'): Blob {
  const bytes = new Uint8Array(length);
  const header = type === 'image/webp' ? 'RIFF\0\0\0\0WEBPVP8L' : '\x89PNG\r\n\x1a\n';
  bytes.set([...header].map((letter) => letter.charCodeAt(0)));
  return new Blob([bytes], { type });
}

/** The preview's part of the tab, where the Portrait button and what it took are. */
const preview = () => within(screen.getByRole('region', { name: 'Preview' }));

// jsdom makes no object urls: a picture shown or downloaded gets this one.
beforeAll(() => {
  URL.createObjectURL = () => 'blob:portrait';
  URL.revokeObjectURL = () => {};
});

describe('the Fit tab', () => {
  beforeEach(() => {
    engine.started = [];
    vi.clearAllMocks();
  });

  it('shows the player as her definition has her, weapon aimed', async () => {
    await renderFit();
    const [{ fit, stance, motion }] = engine.started;

    expect(fit.hold).toEqual(HERS.hold);
    expect(fit.design).toEqual(HERS.design);
    expect(fit.clips).toEqual(HER.clips);
    expect(fit.look.height).toBe(HER.tuning.height);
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
      expect(shown()?.hold.side).toBeCloseTo(HER.hold.side + (SIDE?.step ?? 0)),
    );
    expect(shown()?.hold.length).toBe(HERS.hold.length);
    expect(
      screen.getByText('Differs from the project’s characters/player.json.'),
    ).toBeInTheDocument();
    // The same preview, shown the change: it never starts again for a slider.
    expect(engine.started).toHaveLength(1);

    expect(resetAll).toBeEnabled();
  });

  it('puts every setting back at once with Reset all', async () => {
    const user = userEvent.setup();
    await renderFit();
    // Found once, and kept: a query by role over the whole tab is slow in jsdom (see
    // EditorSidebar.test).
    const resetAll = screen.getByRole('button', { name: 'Reset all' });

    (await findSlider(SIDE_LABEL, 'Hold')).focus();
    await user.keyboard('{ArrowRight}');
    (await findSlider(STRIDE_LABEL, 'Look')).focus();
    await user.keyboard('{ArrowRight}');
    const clips = within(screen.getByRole('region', { name: 'Clips' }));
    await user.click(clips.getByRole('combobox', { name: 'Walk' }));
    await user.click(await screen.findByRole('option', { name: 'None' }));
    await vi.waitFor(() => expect(shown()?.clips?.walk).toBeUndefined());

    await user.click(resetAll);

    await vi.waitFor(() => expect(shown()?.hold).toEqual(HERS.hold));
    expect(shown()?.look.stride).toBe(HER.tuning.stride);
    expect(shown()?.clips).toEqual(HER.clips);
    expect(screen.getByText('Same as the project’s files.')).toBeInTheDocument();
    expect(resetAll).toBeDisabled();
    // The sliders show the project's values again.
    expect(await findSlider(SIDE_LABEL, 'Hold')).toHaveValue(String(HER.hold.side));
    // The same preview, shown the project's character: nothing is loaded again.
    expect(engine.started).toHaveLength(1);
  });

  it("moves the weapon's muzzle in the weapon's own file, and Reset all puts it back", async () => {
    const user = userEvent.setup();
    await renderFit();

    (await findSlider(MUZZLE_LABEL, 'Weapon')).focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() =>
      expect(shown()?.hold.length).toBeCloseTo(HERS.hold.length + (MUZZLE?.step ?? 0)),
    );
    // Where her shots leave from moved; where she holds it did not.
    expect(shown()?.hold.side).toBe(HERS.hold.side);
    expect(
      screen.getByText(`Differs from the project’s weapons/${HERS.weapon.id}.json.`),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reset all' }));
    await vi.waitFor(() => expect(shown()?.hold).toEqual(HERS.hold));
    expect(screen.getByText('Same as the project’s files.')).toBeInTheDocument();
  });

  it('carries another weapon with one line of the definition, and says who else carries it', async () => {
    const user = userEvent.setup();
    await renderFit();
    // A weapon that is someone else's and not in her arsenal: the Sentinel's gun, as shipped.
    const other = CONTENT.weapons.find(
      ({ id }) => !HER.arsenal.includes(id) && carriersOf(CONTENT, id).length > 0,
    )!;
    const first = [...CONTENT.enemies, ...CONTENT.drones].find(
      ({ id }) => id === carriersOf(CONTENT, other.id)[0],
    )!;
    const theirs = carriedBy({ hold: HER.hold, weapon: other.id }, CONTENT.weapons);
    const weapon = within(screen.getByRole('region', { name: 'Weapon' }));

    expect(carriersOf(CONTENT, other.id)).toHaveLength(1);
    await user.click(weapon.getByRole('combobox', { name: 'Carries' }));
    await user.click(await screen.findByRole('option', { name: other.label }));

    await vi.waitFor(() => expect(shown()?.design).toEqual(theirs.design));
    // Held where she holds a weapon, to that weapon's muzzle.
    expect(shown()?.hold).toEqual({ ...HERS.hold, length: theirs.hold.length });
    expect(
      screen.getByText('Differs from the project’s characters/player.json.'),
    ).toBeInTheDocument();
    expect(
      weapon.getByText(
        // Named by her label: there is more than one character.
        `Carried by ${HER.label} and ${first.label}: a change here changes it for each.`,
      ),
    ).toBeInTheDocument();
    // Its sliders are that weapon's now.
    expect(await findSlider(MUZZLE_LABEL, 'Weapon')).toHaveValue(String(theirs.hold.length));
  });

  it('fits where she holds her launcher, at its hold of its own, showing it in her hands as it moves', async () => {
    const user = userEvent.setup();
    await renderFit();
    const shoulder = LAUNCHER?.hold;

    (await findSlider(SIDE_LABEL, 'Hold of its own')).focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() => expect(shown()?.design).toEqual(LAUNCHER?.design));
    expect(shown()?.hold).toEqual({
      ...shoulder,
      side: expect.closeTo((shoulder?.side ?? 0) + (SIDE?.step ?? 0)),
    });
    expect(
      screen.getByText('Differs from the project’s characters/player.json.'),
    ).toBeInTheDocument();

    // Her own hold is her weapon's: moving it puts that back in her hands, held where it was.
    (await findSlider(SIDE_LABEL, 'Hold')).focus();
    await user.keyboard('{ArrowRight}');
    await vi.waitFor(() => expect(shown()?.design).toEqual(HERS.design));
    expect(shown()?.hold.side).toBeCloseTo(HERS.hold.side + (SIDE?.step ?? 0));
    expect(shown()?.hold.height).toBe(HERS.hold.height);
  });

  it('puts either of her weapons in her hands, as picked', async () => {
    const user = userEvent.setup();
    await renderFit();

    await user.click(screen.getByRole('button', { name: LAUNCHER?.weapon.label }));
    await vi.waitFor(() => expect(shown()?.hold).toEqual(LAUNCHER?.hold));
    expect(shown()?.design).toEqual(LAUNCHER?.design);

    await user.click(screen.getByRole('button', { name: HERS.weapon.label }));
    await vi.waitFor(() => expect(shown()?.hold).toEqual(HERS.hold));
  });

  it('picks which clip plays each part, or guesses them from the names', async () => {
    const user = userEvent.setup();
    await renderFit();
    const clips = within(screen.getByRole('region', { name: 'Clips' }));

    await user.click(clips.getByRole('combobox', { name: 'Walk' }));
    await user.click(await screen.findByRole('option', { name: 'None' }));

    const { walk: _, ...withoutWalk } = HER.clips ?? {};
    await vi.waitFor(() => expect(shown()?.clips).toEqual(withoutWalk));

    await user.click(clips.getByRole('button', { name: 'Guess from the names' }));

    await vi.waitFor(() =>
      expect(shown()?.clips).toEqual(mapClips(modelClips(MANIFEST)[HER.model])),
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
    expect(engine.started[1].fit.hold).toEqual(carriedBy(second, CONTENT.weapons).hold);
    const hold = within(screen.getByRole('region', { name: 'Hold' }));
    expect(hold.queryByText(HEIGHT_LABEL, { selector: '[data-slot=field-label]' })).toBeNull();
    expect(hold.getByText(SIDE_LABEL, { selector: '[data-slot=field-label]' })).toBeVisible();
    // No launcher to switch to, nor a place to hold one.
    expect(screen.queryByRole('region', { name: 'Hold of its own' })).toBeNull();
    expect(screen.queryByText('In her hands')).toBeNull();
  });

  it('offers a Portrait for a character, none for an enemy', async () => {
    const user = userEvent.setup();
    await renderFit();
    expect(preview().getByRole('button', { name: 'Portrait' })).toBeEnabled();

    await user.click(screen.getByRole('combobox', { name: 'Character' }));
    await user.click(await screen.findByRole('option', { name: CONTENT.enemies[0].label }));

    await vi.waitFor(() =>
      expect(preview().queryByRole('button', { name: 'Portrait' })).toBeNull(),
    );
  });

  it('takes the portrait holding the weapon he carries, shows it and its size, and saves it', async () => {
    const user = userEvent.setup();
    let saved = (_path: string) => {};
    const save = vi.fn<SavePortrait>(
      () =>
        new Promise((done) => {
          saved = done;
        }),
    );
    engine.portrait.mockResolvedValue(picture(19_400));
    await renderFit(save);

    // Even with her launcher in her hands, the portrait holds the weapon she carries.
    await user.click(preview().getByRole('button', { name: LAUNCHER?.weapon.label }));
    await user.click(preview().getByRole('button', { name: 'Portrait' }));

    expect(engine.portrait).toHaveBeenCalledOnce();
    expect(engine.portrait.mock.lastCall?.[0].design).toEqual(HERS.design);
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.lastCall?.[0]).toBe(HER.id);
    // Shown at once, before it is saved.
    const shown = preview().getByRole('img', { name: `${HER.label}’s portrait` });
    expect(shown).toHaveAttribute('src', 'blob:portrait');
    expect(preview().getByText('19.4 KB')).toBeInTheDocument();
    const status = preview().getByRole('status');
    expect(status).toHaveTextContent(`Saving to src/modules/game/assets/portraits/${HER.id}.webp…`);

    saved(`src/modules/game/assets/portraits/${HER.id}.webp`);

    await vi.waitFor(() =>
      expect(status).toHaveTextContent(
        `Saved to src/modules/game/assets/portraits/${HER.id}.webp.`,
      ),
    );
    expect(preview().getByText('19.4 KB')).toBeInTheDocument();
  });

  it('says why a picture that is not a WebP goes nowhere: Safari’s PNG', async () => {
    const user = userEvent.setup();
    const save = vi.fn<SavePortrait>();
    engine.portrait.mockResolvedValue(picture(19_400, 'image/png'));
    await renderFit(save);

    await user.click(preview().getByRole('button', { name: 'Portrait' }));

    expect(await preview().findByRole('status')).toHaveTextContent(
      'This browser made image/png, not a WebP: nothing was saved.',
    );
    expect(save).not.toHaveBeenCalled();
  });

  it('offers no save outside pnpm dev: the portrait is downloaded, to commit by hand', async () => {
    const user = userEvent.setup();
    const downloads: string[] = [];
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        downloads.push(`${this.download} ${this.href}`);
      });
    engine.portrait.mockResolvedValue(picture(19_400));
    await renderFit();

    await user.click(preview().getByRole('button', { name: 'Portrait' }));

    expect(await preview().findByRole('status')).toHaveTextContent(
      `Downloaded as ${HER.id}.webp: put it in src/modules/game/assets/portraits and commit it.`,
    );
    expect(downloads).toEqual([`${HER.id}.webp blob:portrait`]);
    expect(preview().getByText('19.4 KB')).toBeInTheDocument();
    click.mockRestore();
  });
});
