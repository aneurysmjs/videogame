import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { getI18n } from '@/lib/i18n';
import type { Locale } from '@/lib/locale';
import type { CharacterModel, EnemyModels } from '@/modules/game/infra/characterModels';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import { DEFAULT_LOOK, LOOK_DEFINITION } from '@/modules/game/infra/look';
import { settingsReadBy } from '@/modules/game/lib/drones';
import { type Look, LOOK_FIELDS } from '@/modules/game/lib/look';
import type { RendererChoice } from '@/modules/game/lib/renderer';
import { type Tuning, TUNING_FIELDS, WEAPON_GROUPS } from '@/modules/game/lib/tuning';
import { carriersOf, firesBeam, readsShots, weaponOf } from '@/modules/game/lib/weaponRegistry';
import type { SaveContent } from '@/modules/studio/components/ContentActions';
import { EditorSidebar } from '@/modules/studio/components/EditorSidebar';
import { type StudioMessageKey, studioT } from '@/modules/studio/hooks/useStudioTranslation';
import { EDITOR_WIDTH } from '@/modules/studio/lib/editorWidth';

// The preview's engine needs WebGL, which jsdom hasn't: it stays loading here, counting the
// previews started.
const previews = vi.hoisted(() => ({ created: vi.fn<() => void>() }));
vi.mock('@/modules/studio/engine/modelPreview', () => ({
  createModelPreview: () => {
    previews.created();
    return { play() {}, setTurn() {}, dispose() {} };
  },
}));

// sonner's stylesheet (97 rules, put in the page as it is imported) leaves this file's page: each
// query reads the computed style of every element it looks at, which matches every rule, and no
// test here looks at a toast. It is about a quarter of the file’s time on one CPU.
beforeAll(() => {
  for (const style of document.querySelectorAll('style')) {
    if (style.textContent?.includes('[data-sonner-toaster]')) {
      style.remove();
    }
  }
});

/** The sounds folder, as the editor is given it: file name → url. */
/** The shipped types of enemy, as the editor names and finds them. */
const [FIRST, SECOND] = CONTENT.enemies;
/** The characters, as shipped: Alice, first, whom the Character section opens on, and Moltar. */
const [HER, HIM] = CONTENT.characters;
/** The types of drone, as shipped: the Sentinel, first, whom the Drones section opens on, and the Medic. */
const [DRONE, MEDIC] = CONTENT.drones;
const SOUNDS = { 'enemy-type-2_voice-1.mp3': '/voice.mp3', 'step.wav': '/step.wav' };

interface RenderSidebarParams {
  initialTuning?: Tuning;
  /** The look the editor opens on: the project's unless given. */
  initialLook?: Look;
  /** Each character's model, by its id: none unless given. */
  characterModels?: Record<string, CharacterModel | null>;
  enemyModels?: Partial<EnemyModels>;
  width?: number;
  soundFiles?: Record<string, string>;
  onSave?: SaveContent;
  /** The player's language; English without one, as every other test. */
  locale?: Locale;
  /** What draws the game, and what a pick of another calls: no Renderer section without. */
  renderer?: RendererChoice;
  onRendererChange?: (renderer: RendererChoice) => void;
}

function renderSidebar({
  initialTuning = DEFAULT_TUNING,
  initialLook,
  characterModels = {},
  enemyModels = {},
  width = EDITOR_WIDTH.initial,
  soundFiles = SOUNDS,
  onSave,
  locale = 'en',
  renderer,
  onRendererChange,
}: RenderSidebarParams = {}) {
  const onTuningChange = vi.fn<(tuning: Tuning) => void>();
  const onLookChange = vi.fn<(look: Look) => void>();
  const onAsItWas = vi.fn<(asItWas: boolean) => void>();
  const onWidthChange = vi.fn<(width: number) => void>();
  const onClose = vi.fn<() => void>();
  render(
    <I18nextProvider i18n={getI18n(locale)}>
      <EditorSidebar
        characterModels={characterModels}
        enemyModels={enemyModels}
        initialTuning={initialTuning}
        onTuningChange={onTuningChange}
        initialLook={initialLook}
        onLookChange={onLookChange}
        onAsItWas={onAsItWas}
        width={width}
        onWidthChange={onWidthChange}
        onClose={onClose}
        soundFiles={soundFiles}
        onSave={onSave}
        renderer={renderer}
        onRendererChange={onRendererChange}
      />
    </I18nextProvider>,
  );
  return { onTuningChange, onLookChange, onAsItWas, onWidthChange, onClose };
}

// The sidebar is large, and grows with every weapon, so the tests here look inside the section they
// act on and keep an element while it stays. A query by role and name over the whole sidebar reads
// the computed style of every candidate and of each of its ancestors, and jsdom works those out
// again after every change: each such query takes about a tenth of a second on a fast machine and
// several times that on a slow runner, where tests that asked the whole sidebar again and again ran
// past their 5 s and failed the game server's deploy (the multiplayer plan's decision 67).

/** A section of the editor, by its name, inside `where` (the whole page by default). */
function region(name: string, where: HTMLElement = document.body): HTMLElement {
  return within(where).getByRole('region', { name });
}

/**
 * A slider, found through the visible label that names it (`aria-labelledby`), in `section` if
 * given, a section or its name (each type of enemy has the same settings). Not by role and name:
 * Base UI keeps a thumb hidden until it has measured the track, jsdom has no layout to measure,
 * and Testing Library gives a hidden element no name.
 */
async function findSlider(name: string, section?: string | HTMLElement): Promise<HTMLInputElement> {
  const where =
    section === undefined
      ? screen
      : within(typeof section === 'string' ? region(section) : section);
  const label = await where.findByText(name, { selector: '[data-slot=field-label]' });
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

/** Pick a type of enemy in the Enemies section (`enemies`, found if not given), by its name. */
async function pickType(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
  enemies: HTMLElement = region('Enemies'),
) {
  await user.click(within(enemies).getByRole('combobox', { name: 'Type of enemy' }));
  await user.click(await screen.findByRole('option', { name: new RegExp(`^${name} `) }));
}

interface ChooseParams {
  name: string;
  option: string;
  /** The section, or the part of one, that holds the Select. */
  where: HTMLElement;
}

/** Pick an option in the Select named `name`, inside `where`. */
async function choose(
  user: ReturnType<typeof userEvent.setup>,
  { name, option, where }: ChooseParams,
) {
  await user.click(within(where).getByRole('combobox', { name }));
  await user.click(await screen.findByRole('option', { name: option }));
}

/** The last tuning the sidebar reported. */
function latest(onTuningChange: ReturnType<typeof renderSidebar>['onTuningChange']): Tuning {
  return onTuningChange.mock.lastCall?.[0] as Tuning;
}

describe('EditorSidebar', () => {
  it('has a section for the look, the character, the drones, the enemies and the weapons, in that order', () => {
    renderSidebar();
    const editor = screen.getByRole('complementary', { name: 'Editor' });
    const sections = within(editor)
      .getAllByRole('region')
      .filter((region) => region.parentElement?.closest('section') === null);

    // One section for every type of enemy, however many there are, and one for every weapon.
    expect(sections).toHaveLength(5);
    expect(within(editor).getByRole('region', { name: 'Look' })).toBe(sections[0]);
    expect(within(editor).getByRole('region', { name: 'Character' })).toBe(sections[1]);
    expect(within(editor).getByRole('region', { name: 'Drones' })).toBe(sections[2]);
    expect(within(editor).getByRole('region', { name: 'Enemies' })).toBe(sections[3]);
    expect(within(editor).getByRole('region', { name: 'Weapons' })).toBe(sections[4]);
    // Their sounds are a part of it.
    expect(within(sections[3]).getByRole('region', { name: 'Sounds' })).toBeInTheDocument();
  });

  it('has a section for the renderer after the look, only when it is given a way to change it', async () => {
    const user = userEvent.setup();
    const onRendererChange = vi.fn<(renderer: RendererChoice) => void>();
    const { onTuningChange, onLookChange } = renderSidebar({
      renderer: 'webgpu',
      onRendererChange,
    });
    const editor = screen.getByRole('complementary', { name: 'Editor' });
    const sections = within(editor)
      .getAllByRole('region')
      .filter((region) => region.parentElement?.closest('section') === null);

    expect(sections).toHaveLength(6);
    expect(sections[0]).toBe(within(editor).getByRole('region', { name: 'Look' }));
    const renderer = sections[1];
    expect(renderer).toBe(within(editor).getByRole('region', { name: 'Renderer' }));
    expect(within(renderer).getByRole('combobox', { name: 'Drawn by' })).toHaveTextContent(
      'WebGPURenderer on WebGPU',
    );

    const told = onTuningChange.mock.calls.length;
    await user.click(within(renderer).getByRole('button', { name: 'Reset all Renderer settings' }));

    expect(onRendererChange).toHaveBeenCalledExactlyOnceWith('classic');
    // No setting of the game, and no part of its look: neither hears of it.
    expect(onTuningChange).toHaveBeenCalledTimes(told);
    expect(onLookChange).not.toHaveBeenCalled();
  });

  it('opens the look on the one it is given, and reports a change of it: no setting of the game', async () => {
    const user = userEvent.setup();
    const [exposure] = LOOK_FIELDS;
    const brighter: Look = { ...DEFAULT_LOOK, exposure: DEFAULT_LOOK.exposure + 4 * exposure.step };
    const { onLookChange, onTuningChange } = renderSidebar({ initialLook: brighter });
    const look = region('Look');
    const slider = await findSlider(studioT('en')(exposure.label as StudioMessageKey), look);

    expect(slider).toHaveValue(String(brighter.exposure));
    slider.focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() =>
      expect(onLookChange.mock.lastCall?.[0].exposure).toBeCloseTo(
        brighter.exposure + exposure.step,
        9,
      ),
    );
    expect(onTuningChange).not.toHaveBeenCalled();
  });

  it('counts the look among what differs from the project, and saves it to look.json', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn<SaveContent>(async () => {});
    const [exposure] = LOOK_FIELDS;
    renderSidebar({ onSave });
    const look = region('Look');

    expect(screen.getByText('Same as the project’s files.')).toBeInTheDocument();
    expect(within(look).queryByText('Changed')).not.toBeInTheDocument();

    (await findSlider(studioT('en')(exposure.label as StudioMessageKey), look)).focus();
    await user.keyboard('{ArrowRight}');

    expect(await screen.findByText('Differs from the project’s look.json.')).toBeInTheDocument();
    expect(within(look).getByText('Changed')).toBeInTheDocument();

    // The file as written: its notes as they are, the look as the sliders have it.
    await user.click(screen.getByRole('button', { name: 'Save to project' }));
    expect(onSave).toHaveBeenCalledWith([
      {
        kind: 'look',
        definition: {
          notes: LOOK_DEFINITION.notes,
          look: {
            ...DEFAULT_LOOK,
            exposure: expect.closeTo(DEFAULT_LOOK.exposure + exposure.step, 9),
          },
        },
      },
    ]);

    await user.click(within(look).getByRole('button', { name: 'Reset all Look settings' }));
    expect(await screen.findByText('Same as the project’s files.')).toBeInTheDocument();
  });

  it('hands on the switch that draws the game as it was', async () => {
    const user = userEvent.setup();
    const { onAsItWas, onLookChange } = renderSidebar();

    await user.click(within(region('Look')).getByRole('switch', { name: 'As it was' }));

    expect(onAsItWas).toHaveBeenLastCalledWith(true, expect.anything());
    expect(onLookChange).not.toHaveBeenCalled();
    // Not a part of the look: nothing differs from the project by it.
    expect(screen.getByText('Same as the project’s files.')).toBeInTheDocument();
  });

  it('shows every setting of every section at once, each named by its label', async () => {
    renderSidebar();
    // The weapon picked first: its shots' settings where they are read, and those of every part it
    // has. A hitscan weapon's shots have no speed, none of them flying, unless an enemy carries it
    // too.
    const [first] = CONTENT.weapons;
    const flies = !first.hitscan || CONTENT.enemies.some(({ weapon }) => weapon === first.id);
    const itsSettings =
      WEAPON_GROUPS.filter((group) => DEFAULT_TUNING[group][first.id]).reduce(
        (count, group) => count + TUNING_FIELDS[group].length,
        0,
      ) - (flies ? 0 : 1);

    for (const [name, count] of [
      ['Character', TUNING_FIELDS.characters.length],
      // The squad's settings, then those of the first type's that its capabilities read.
      ['Drones', TUNING_FIELDS.squad.length + settingsReadBy(DRONE).size],
      ['Enemies', TUNING_FIELDS.enemies.length],
      ['Weapons', itsSettings],
    ] as const) {
      const section = screen.getByRole('region', { name });
      expect(within(section).getAllByRole('slider', { hidden: true })).toHaveLength(count);
    }
    expect(await findSlider('Run speed')).toBeInTheDocument();
    // Hers, its first group: every weapon fires.
    const weapons = screen.getByRole('region', { name: 'Weapons' });
    expect(await findSlider('Fire rate', weapons)).toBeInTheDocument();
  });

  it('edits the character picked by her label, her settings alone, reset and saved to her file', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn<SaveContent>(async () => {});
    const { onTuningChange } = renderSidebar({ onSave });
    const character = region('Character');

    // Two characters: a picker, on the first.
    expect(within(character).getByRole('combobox', { name: 'Character' })).toHaveTextContent(
      HER.label,
    );
    await choose(user, { name: 'Character', option: HIM.label, where: character });

    // His own sliders, at his file's numbers.
    const health = await findSlider('Health', character);
    expect(health).toHaveValue(String(HIM.tuning.health));
    health.focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() =>
      expect(latest(onTuningChange).characters[HIM.id].health).toBe(HIM.tuning.health + 5),
    );
    expect(latest(onTuningChange).characters[HER.id]).toEqual(DEFAULT_TUNING.characters[HER.id]);
    expect(screen.getByText(`Differs from the project’s characters/${HIM.id}.json.`)).toBeVisible();

    // Save to project writes his file alone.
    await user.click(screen.getByRole('button', { name: 'Save to project' }));
    expect(onSave).toHaveBeenCalledWith([
      expect.objectContaining({
        kind: 'characters',
        id: HIM.id,
        definition: expect.objectContaining({
          tuning: { ...HIM.tuning, health: HIM.tuning.health + 5 },
        }),
      }),
    ]);

    // His reset, named for him, puts him back.
    await user.click(
      within(character).getByRole('button', { name: `Reset all ${HIM.label} settings` }),
    );
    await vi.waitFor(() =>
      expect(latest(onTuningChange).characters[HIM.id]).toEqual(DEFAULT_TUNING.characters[HIM.id]),
    );
    expect(health).toHaveValue(String(HIM.tuning.health));
  });

  it('says where each model goes while there is none', async () => {
    const user = userEvent.setup();
    renderSidebar();
    const character = screen.getByRole('region', { name: 'Character' });
    const enemies = screen.getByRole('region', { name: 'Enemies' });

    expect(within(character).getByText(/No model yet/)).toHaveTextContent(
      'you play as the capsule. Add a .glb at src/modules/game/assets/characters/player/model.glb',
    );
    expect(within(enemies).getByText(/No model yet/)).toHaveTextContent(
      `${FIRST.label} is drawn as a robot. Add a .glb at src/modules/game/assets/characters/${FIRST.model}/model.glb`,
    );

    await pickType(user, `${SECOND.label}`, enemies);
    expect(within(enemies).getByText(/No model yet/)).toHaveTextContent(
      `${SECOND.label} is drawn as a robot. Add a .glb at src/modules/game/assets/characters/${SECOND.model}/model.glb`,
    );
  });

  it('shows each model in its own section, and the picked type of enemy’s', async () => {
    const user = userEvent.setup();
    renderSidebar({
      characterModels: { [HER.id]: { url: '/player.glb', animations: {} } },
      enemyModels: {
        [FIRST.id]: { url: '/enemy-type-1.glb', animations: {} },
        [SECOND.id]: { url: '/enemy-type-2.glb', animations: {} },
      },
    });

    for (const [name, folder] of [
      ['Character', 'player'],
      ['Enemies', FIRST.model],
    ]) {
      const section = screen.getByRole('region', { name });
      const note = within(section).getByText(/Drawn with your model/);
      // Where the model is, and where its animations in files of their own go.
      expect(note).toHaveTextContent(`characters/${folder}/model.glb`);
      expect(note).toHaveTextContent(`characters/${folder}/animations/`);
      // And shown, by the 3D preview (its own tests: ModelPreview.test.tsx).
      expect(within(section).getByText('Loading the model…')).toBeInTheDocument();
    }
    expect(region('Drones')).not.toHaveTextContent('model');

    const enemies = region('Enemies');
    await pickType(user, `${SECOND.label}`, enemies);
    expect(within(enemies).getByText(/Drawn with your model/)).toHaveTextContent(
      `${SECOND.model}/model.glb`,
    );
  });

  it('keeps its model previews going when the page around it draws again', async () => {
    previews.created.mockClear();
    // The shipped models, as the game passes them: by not passing any.
    const sidebar = () => <EditorSidebar onTuningChange={() => {}} onClose={() => {}} />;
    const { rerender } = render(sidebar());
    await vi.waitFor(() => expect(previews.created).toHaveBeenCalled());
    const started = previews.created.mock.calls.length;

    // As the game view does on every hit the player takes (its HUD changed).
    rerender(sidebar());
    rerender(sidebar());
    await new Promise((done) => setTimeout(done, 50));

    expect(previews.created).toHaveBeenCalledTimes(started);
  });

  it('reports a change as the slider moves', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar();

    const gap = await findSlider('Gap between turns', 'Drones');
    gap.focus();
    await user.keyboard('{ArrowRight}{ArrowRight}');

    await vi.waitFor(() =>
      expect(latest(onTuningChange).squad.volleyGap).toBeCloseTo(
        DEFAULT_TUNING.squad.volleyGap + 0.1,
        9,
      ),
    );
    expect(latest(onTuningChange).enemies).toEqual(DEFAULT_TUNING.enemies);
  });

  it('has no slider for how many drones fly: the loadout says it', async () => {
    renderSidebar();
    const drones = region('Drones');

    expect(await findSlider('Gap between turns', drones)).toBeInTheDocument();
    expect(
      within(drones).queryByText('Drones', { selector: '[data-slot=field-label]' }),
    ).not.toBeInTheDocument();
  });

  it('starts from the tuning it is given, for each type of enemy', async () => {
    const user = userEvent.setup();
    renderSidebar({
      initialTuning: {
        ...DEFAULT_TUNING,
        enemies: {
          ...DEFAULT_TUNING.enemies,
          [SECOND.id]: { ...DEFAULT_TUNING.enemies[SECOND.id], health: 175 },
        },
      },
    });

    // The enemies' Health: the character has one too.
    expect(await findSlider('Health', 'Enemies')).toHaveValue(
      String(DEFAULT_TUNING.enemies[FIRST.id].health),
    );
    await pickType(user, `${SECOND.label}`);
    expect(await findSlider('Health', 'Enemies')).toHaveValue('175');
  });

  it('tunes the picked type of enemy, and only that one', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar();

    await pickType(user, `${SECOND.label}`);
    const health = await findSlider('Health', 'Enemies');
    health.focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() =>
      expect(latest(onTuningChange).enemies[SECOND.id].health).toBe(
        DEFAULT_TUNING.enemies[SECOND.id].health + 5,
      ),
    );
    expect(latest(onTuningChange).enemies[FIRST.id]).toEqual(DEFAULT_TUNING.enemies[FIRST.id]);
  });

  it('says what share of the enemies spawn as each type, as the shares change', async () => {
    const user = userEvent.setup();
    renderSidebar({
      initialTuning: {
        ...DEFAULT_TUNING,
        // The first two types half each, any others none.
        enemies: Object.fromEntries(
          CONTENT.enemies.map(({ id }, index) => [
            id,
            { ...DEFAULT_TUNING.enemies[id], share: index < 2 ? 1 : 0 },
          ]),
        ),
      },
    });
    const enemies = region('Enemies');
    const spawns = () => within(enemies).getByText(/of enemies spawn as/);

    expect(spawns()).toHaveTextContent(`50% of enemies spawn as ${FIRST.label}`);

    await pickType(user, `${SECOND.label}`, enemies);
    const share = await findSlider('How often', enemies);
    share.focus();
    await user.keyboard('{ArrowRight}{ArrowRight}');

    await vi.waitFor(() =>
      expect(spawns()).toHaveTextContent(`75% of enemies spawn as ${SECOND.label}`),
    );
    // Each type's share is in the picker too.
    await user.click(within(enemies).getByRole('combobox', { name: 'Type of enemy' }));
    expect(await screen.findByRole('option', { name: `${FIRST.label} 25%` })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: `${SECOND.label} 75%` })).toBeInTheDocument();
  });

  it('tunes the picked weapon, and only that one, saying who carries it', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar();
    const section = screen.getByRole('region', { name: 'Weapons' });
    // The weapon the second type carries: her assault rifle, the runner's too, as shipped.
    const weapon = weaponOf(CONTENT.weapons, SECOND.weapon);
    const everyone = [...CONTENT.characters, ...CONTENT.enemies, ...CONTENT.drones];
    const carriers = carriersOf(CONTENT, SECOND.weapon).map(
      (id) => everyone.find((each) => each.id === id)?.label ?? id,
    );
    expect(carriers.length).toBeGreaterThan(1);

    await choose(user, { name: 'Weapon', option: weapon.label, where: section });
    expect(
      within(section).getByText(
        `Carried by ${new Intl.ListFormat('en', { type: 'conjunction' }).format(carriers)}.`,
      ),
    ).toBeInTheDocument();
    (await findSlider('Shot speed', section)).focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() =>
      expect(latest(onTuningChange).weapons[weapon.id].speed).toBe(
        DEFAULT_TUNING.weapons[weapon.id].speed + 1,
      ),
    );
    expect(latest(onTuningChange).enemies).toEqual(DEFAULT_TUNING.enemies);
    for (const other of CONTENT.weapons.filter(({ id }) => id !== weapon.id)) {
      expect(latest(onTuningChange).weapons[other.id]).toEqual(DEFAULT_TUNING.weapons[other.id]);
    }
    expect(
      screen.getByText(`Differs from the project’s weapons/${weapon.id}.json.`),
    ).toBeInTheDocument();

    await user.click(
      within(section).getByRole('button', { name: `Reset all ${weapon.label} settings` }),
    );
    await vi.waitFor(() => expect(latest(onTuningChange).weapons).toEqual(DEFAULT_TUNING.weapons));
    expect(
      within(section).getByRole('button', { name: 'Reset all Weapons settings' }),
    ).toBeDisabled();
  });

  it('tunes how often a beam may come on, and its heat: it fires no shots, so it has no speed nor damage', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar();
    const section = screen.getByRole('region', { name: 'Weapons' });
    // Her laser as shipped: the weapon that fires a beam.
    const laser = CONTENT.weapons.find(firesBeam)!;
    const [rate] = TUNING_FIELDS.fires;

    await choose(user, { name: 'Weapon', option: laser.label, where: section });
    expect(within(section).queryByText('Shot speed')).toBeNull();
    expect(within(section).queryByText('Damage')).toBeNull();
    const firing = within(section).getByRole('region', { name: 'Firing' });
    expect(within(firing).getAllByRole('slider', { hidden: true })).toHaveLength(
      TUNING_FIELDS.fires.length,
    );
    const heat = within(section).getByRole('region', { name: 'Heat' });
    expect(within(heat).getAllByRole('slider', { hidden: true })).toHaveLength(
      TUNING_FIELDS.heats.length,
    );
    (await findSlider('Fire rate', firing)).focus();
    await user.keyboard('{ArrowLeft}');
    (await findSlider('Beam time', heat)).focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() => {
      expect(latest(onTuningChange).fires[laser.id].rate).toBe(
        DEFAULT_TUNING.fires[laser.id].rate - rate.step,
      );
      expect(latest(onTuningChange).heats[laser.id].beam).toBe(
        DEFAULT_TUNING.heats[laser.id].beam + TUNING_FIELDS.heats[0].step,
      );
    });
    expect(latest(onTuningChange).weapons).toEqual(DEFAULT_TUNING.weapons);
    expect(
      screen.getByText(`Differs from the project’s weapons/${laser.id}.json.`),
    ).toBeInTheDocument();
  });

  it('tunes how far a hitscan weapon’s shots reach: they hit at once, so it has no speed', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar();
    const section = screen.getByRole('region', { name: 'Weapons' });
    const carried = (id: string) => CONTENT.enemies.some((each) => each.weapon === id);
    // A weapon of hers alone that hits at once: her PTR41, as shipped.
    const gun = CONTENT.weapons.find((weapon) => weapon.hitscan && !carried(weapon.id))!;
    const [range] = TUNING_FIELDS.hitscans;

    await choose(user, { name: 'Weapon', option: gun.label, where: section });
    expect(within(section).queryByText('Shot speed')).toBeNull();
    expect(await findSlider('Damage', section)).toBeInTheDocument();
    const hitscan = within(section).getByRole('region', { name: 'Hitscan' });
    expect(within(hitscan).getAllByRole('slider', { hidden: true })).toHaveLength(
      TUNING_FIELDS.hitscans.length,
    );
    (await findSlider('Range', hitscan)).focus();
    await user.keyboard('{ArrowLeft}');

    await vi.waitFor(() =>
      expect(latest(onTuningChange).hitscans[gun.id].range).toBe(
        DEFAULT_TUNING.hitscans[gun.id].range - range.step,
      ),
    );
    expect(latest(onTuningChange).weapons).toEqual(DEFAULT_TUNING.weapons);
    expect(
      screen.getByText(`Differs from the project’s weapons/${gun.id}.json.`),
    ).toBeInTheDocument();

    // A weapon whose shots fly has no such part, and keeps its speed.
    const flying = CONTENT.weapons.find((weapon) => !weapon.hitscan && readsShots(weapon))!;
    await choose(user, { name: 'Weapon', option: flying.label, where: section });
    expect(within(section).queryByRole('region', { name: 'Hitscan' })).toBeNull();
    expect(await findSlider('Shot speed', section)).toBeInTheDocument();

    // One that hits at once in her hands and an enemy carries too keeps both: in an enemy's
    // hands its shots fly. Her assault rifle, as shipped.
    const shared = CONTENT.weapons.find((weapon) => weapon.hitscan && carried(weapon.id))!;
    await choose(user, { name: 'Weapon', option: shared.label, where: section });
    expect(within(section).getByRole('region', { name: 'Hitscan' })).toBeInTheDocument();
    expect(await findSlider('Shot speed', section)).toBeInTheDocument();
  });

  it('tunes how a charge is planted and its blast, under its weapon: it has no shots to tune', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar();
    const section = screen.getByRole('region', { name: 'Weapons' });
    const c4 = CONTENT.weapons.find((weapon) => weapon.plant)!;
    const arm = TUNING_FIELDS.plants.find(({ key }) => key === 'arm')!;

    await choose(user, { name: 'Weapon', option: c4.label, where: section });
    expect(within(section).queryByText('Shot speed')).toBeNull();
    const plant = within(section).getByRole('region', { name: 'Plant' });
    expect(within(plant).getAllByRole('slider', { hidden: true })).toHaveLength(
      TUNING_FIELDS.plants.length,
    );
    (await findSlider('Arming time', plant)).focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() =>
      expect(latest(onTuningChange).plants[c4.id].arm).toBeCloseTo(
        DEFAULT_TUNING.plants[c4.id].arm + arm.step,
      ),
    );
    expect(
      screen.getByText(`Differs from the project’s weapons/${c4.id}.json.`),
    ).toBeInTheDocument();
  });

  it('tunes how a weapon handles and how fast she aims with it, under its weapon', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar();
    const section = screen.getByRole('region', { name: 'Weapons' });
    // Her assault rifle as shipped: the weapon that handles.
    const gun = CONTENT.weapons.find((weapon) => weapon.handling)!;
    const [spread] = TUNING_FIELDS.handlings;
    const [speed] = TUNING_FIELDS.aims;

    await choose(user, { name: 'Weapon', option: gun.label, where: section });
    const handling = within(section).getByRole('region', { name: 'Handling' });
    expect(within(handling).getAllByRole('slider', { hidden: true })).toHaveLength(
      TUNING_FIELDS.handlings.length,
    );
    (await findSlider('Spread', handling)).focus();
    await user.keyboard('{ArrowRight}');
    (await findSlider('Aim speed', region('Aim', section))).focus();
    await user.keyboard('{ArrowLeft}');

    await vi.waitFor(() => {
      expect(latest(onTuningChange).handlings[gun.id].spread).toBeCloseTo(
        DEFAULT_TUNING.handlings[gun.id].spread + spread.step,
      );
      expect(latest(onTuningChange).aims[gun.id].speed).toBeCloseTo(
        DEFAULT_TUNING.aims[gun.id].speed - speed.step,
      );
    });
    expect(
      screen.getByText(`Differs from the project’s weapons/${gun.id}.json.`),
    ).toBeInTheDocument();

    // A weapon with no handling has no such part.
    const steady = CONTENT.weapons.find((weapon) => !weapon.handling)!;
    await choose(user, { name: 'Weapon', option: steady.label, where: section });
    expect(within(section).queryByRole('region', { name: 'Handling' })).toBeNull();
  });

  it('tunes what a weapon’s scope shows and how quickly, under its weapon', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar();
    const section = screen.getByRole('region', { name: 'Weapons' });
    // A weapon she looks through, as shipped.
    const scoped = CONTENT.weapons.find((weapon) => weapon.scope)!;
    const [zoom] = TUNING_FIELDS.scopes;

    await choose(user, { name: 'Weapon', option: scoped.label, where: section });
    const scope = region('Scope', section);
    expect(within(scope).getAllByRole('slider', { hidden: true })).toHaveLength(
      TUNING_FIELDS.scopes.length,
    );
    (await findSlider('Zoom', scope)).focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() => {
      expect(latest(onTuningChange).scopes[scoped.id].zoom).toBeCloseTo(
        DEFAULT_TUNING.scopes[scoped.id].zoom + zoom.step,
      );
    });

    // A weapon she cannot look through has no such part.
    const bare = CONTENT.weapons.find((weapon) => !weapon.scope)!;
    await choose(user, { name: 'Weapon', option: bare.label, where: section });
    expect(within(section).queryByRole('region', { name: 'Scope' })).toBeNull();
  });

  it('tunes how fast she switches to a weapon and from it, under its weapon', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar();
    const section = screen.getByRole('region', { name: 'Weapons' });
    // Her slowest weapon to take up: the one switched to slowest.
    const [heavy] = CONTENT.weapons
      .filter((weapon) => weapon.switch)
      .sort((a, b) => a.switch!.equip - b.switch!.equip);
    const [equip, unequip] = TUNING_FIELDS.switches;

    await choose(user, { name: 'Weapon', option: heavy.label, where: section });
    const part = within(section).getByRole('region', { name: 'Switch' });
    expect(within(part).getAllByRole('slider', { hidden: true })).toHaveLength(
      TUNING_FIELDS.switches.length,
    );
    (await findSlider('Equip speed', part)).focus();
    await user.keyboard('{ArrowRight}');
    (await findSlider('Unequip speed', part)).focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() => {
      // Turned up, faster.
      expect(latest(onTuningChange).switches[heavy.id]).toEqual({
        equip: DEFAULT_TUNING.switches[heavy.id].equip + equip.step,
        unequip: DEFAULT_TUNING.switches[heavy.id].unequip + unequip.step,
      });
    });
    expect(
      screen.getByText(`Differs from the project’s weapons/${heavy.id}.json.`),
    ).toBeInTheDocument();

    // A weapon no one switches to (an enemy's) has no such part.
    const theirs = CONTENT.weapons.find((weapon) => !weapon.switch)!;
    await choose(user, { name: 'Weapon', option: theirs.label, where: section });
    expect(within(section).queryByRole('region', { name: 'Switch' })).toBeNull();
  });

  it('tunes a launcher’s rockets under its weapon, and resets them with it', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar();
    const section = screen.getByRole('region', { name: 'Weapons' });
    // The launchers as shipped: a weapon with rockets, and one without.
    const launcher = CONTENT.weapons.find((weapon) => weapon.launcher)!;
    const gun = CONTENT.weapons.find((weapon) => !weapon.launcher)!;
    const radius = TUNING_FIELDS.launchers.find(({ key }) => key === 'blastRadius')!;

    await choose(user, { name: 'Weapon', option: gun.label, where: section });
    expect(within(section).queryByRole('region', { name: 'Rockets' })).toBeNull();
    await choose(user, { name: 'Weapon', option: launcher.label, where: section });
    expect(within(section).getByRole('region', { name: 'Rockets' })).toBeInTheDocument();
    (await findSlider('Blast radius', section)).focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() =>
      expect(latest(onTuningChange).launchers[launcher.id].blastRadius).toBe(
        DEFAULT_TUNING.launchers[launcher.id].blastRadius + radius.step,
      ),
    );
    expect(latest(onTuningChange).weapons).toEqual(DEFAULT_TUNING.weapons);
    expect(
      screen.getByText(`Differs from the project’s weapons/${launcher.id}.json.`),
    ).toBeInTheDocument();

    await user.click(
      within(section).getByRole('button', { name: `Reset all ${launcher.label} settings` }),
    );
    await vi.waitFor(() =>
      expect(latest(onTuningChange).launchers).toEqual(DEFAULT_TUNING.launchers),
    );
    expect(
      within(section).getByRole('button', { name: 'Reset all Weapons settings' }),
    ).toBeDisabled();
  });

  // The grenade launcher as shipped: a magazine, a recoil, a salvo and grenades, and no rockets. Two
  // tests, not one: each change redraws the whole sidebar, and one test that did all of this ran
  // past its 5 s on a slow machine.
  const lobber = CONTENT.weapons.find((weapon) => weapon.salvo)!;

  it('shows a magazine, a recoil, a salvo and grenades only under a weapon that has them', async () => {
    const user = userEvent.setup();
    renderSidebar();
    const section = region('Weapons');
    // A weapon with none of them: only how often it fires.
    const plain = CONTENT.weapons.find(
      ({ magazine, recoil, launcher, grenade, salvo }) =>
        !magazine && !recoil && !launcher && !grenade && !salvo,
    )!;

    await choose(user, { name: 'Weapon', option: plain.label, where: section });
    expect(within(section).getByRole('region', { name: 'Firing' })).toBeInTheDocument();
    for (const part of ['Magazine', 'Recoil', 'Salvo', 'Grenades']) {
      expect(within(section).queryByRole('region', { name: part })).toBeNull();
    }
    await choose(user, { name: 'Weapon', option: lobber.label, where: section });
    expect(within(section).queryByRole('region', { name: 'Rockets' })).toBeNull();
    for (const [part, group] of [
      ['Firing', 'fires'],
      ['Magazine', 'magazines'],
      ['Recoil', 'recoils'],
      ['Salvo', 'salvos'],
      ['Grenades', 'grenades'],
    ] as const) {
      expect(within(region(part, section)).getAllByRole('slider', { hidden: true })).toHaveLength(
        TUNING_FIELDS[group].length,
      );
    }
  });

  it('tunes a thrown grenade’s loft, shrapnel and blast shape, shown only for a weapon that has them', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar();
    const section = region('Weapons');
    const thrown = CONTENT.weapons.find((weapon) => weapon.throw)!;
    const { id } = thrown;

    await choose(user, { name: 'Weapon', option: lobber.label, where: section });
    for (const part of ['Throw', 'Shrapnel', 'Blast shape']) {
      expect(within(section).queryByRole('region', { name: part })).toBeNull();
    }
    await choose(user, { name: 'Weapon', option: thrown.label, where: section });

    (await findSlider('Loft', region('Throw', section))).focus();
    await user.keyboard('{ArrowRight}');
    (await findSlider('Pieces', region('Shrapnel', section))).focus();
    await user.keyboard('{ArrowRight}');
    const shape = region('Blast shape', section);
    (await findSlider('Inner radius', shape)).focus();
    await user.keyboard('{ArrowRight}');
    await choose(user, { name: 'Falloff', option: 'Linear: evenly to the edge', where: shape });

    await vi.waitFor(() => {
      const tuned = latest(onTuningChange);
      expect(tuned.throws[id].loft).toBe(DEFAULT_TUNING.throws[id].loft + 1);
      expect(tuned.shrapnels[id].count).toBe(DEFAULT_TUNING.shrapnels[id].count + 1);
      expect(tuned.blasts[id]).toEqual({
        innerRadius: DEFAULT_TUNING.blasts[id].innerRadius + 0.25,
        falloff: 'linear',
      });
    });
    expect(screen.getByText(`Differs from the project’s weapons/${id}.json.`)).toBeInTheDocument();
  });

  it('tunes the grenade launcher’s magazine, recoil and grenades under it, and resets them with it', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar();
    const section = region('Weapons');

    await choose(user, { name: 'Weapon', option: lobber.label, where: section });
    const [firing, magazine, recoil, salvo, grenades] = [
      'Firing',
      'Magazine',
      'Recoil',
      'Salvo',
      'Grenades',
    ].map((part) => region(part, section));

    (await findSlider('Rounds', magazine)).focus();
    await user.keyboard('{ArrowRight}');
    (await findSlider('Fuse', grenades)).focus();
    await user.keyboard('{ArrowLeft}');
    (await findSlider('View kick', recoil)).focus();
    await user.keyboard('{ArrowRight}');
    (await findSlider('Circle radius', salvo)).focus();
    await user.keyboard('{ArrowRight}');
    (await findSlider('Fire rate', firing)).focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() => {
      const tuned = latest(onTuningChange);
      expect(tuned.magazines[lobber.id].rounds).toBe(
        DEFAULT_TUNING.magazines[lobber.id].rounds + 1,
      );
      expect(tuned.grenades[lobber.id].fuse).toBeCloseTo(
        DEFAULT_TUNING.grenades[lobber.id].fuse - 0.1,
      );
      expect(tuned.recoils[lobber.id].view).toBeCloseTo(
        DEFAULT_TUNING.recoils[lobber.id].view + 0.1,
      );
      expect(tuned.salvos[lobber.id].radius).toBeCloseTo(
        DEFAULT_TUNING.salvos[lobber.id].radius + 0.5,
      );
      // Turned up, it fires faster.
      expect(tuned.fires[lobber.id].rate).toBe(
        DEFAULT_TUNING.fires[lobber.id].rate + TUNING_FIELDS.fires[0].step,
      );
    });
    expect(latest(onTuningChange).weapons).toEqual(DEFAULT_TUNING.weapons);
    expect(
      screen.getByText(`Differs from the project’s weapons/${lobber.id}.json.`),
    ).toBeInTheDocument();

    await user.click(
      within(section).getByRole('button', { name: `Reset all ${lobber.label} settings` }),
    );
    await vi.waitFor(() => {
      const reset = latest(onTuningChange);
      expect(reset.magazines).toEqual(DEFAULT_TUNING.magazines);
      expect(reset.recoils).toEqual(DEFAULT_TUNING.recoils);
      expect(reset.grenades).toEqual(DEFAULT_TUNING.grenades);
      expect(reset.salvos).toEqual(DEFAULT_TUNING.salvos);
      expect(reset.fires).toEqual(DEFAULT_TUNING.fires);
    });
    expect(
      within(section).getByRole('button', { name: 'Reset all Weapons settings' }),
    ).toBeDisabled();
  });

  it('puts the picked type of enemy back to its defaults, and only that type', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar({
      initialTuning: {
        ...DEFAULT_TUNING,
        enemies: {
          ...DEFAULT_TUNING.enemies,
          [FIRST.id]: { ...DEFAULT_TUNING.enemies[FIRST.id], sightRange: 40 },
          [SECOND.id]: { ...DEFAULT_TUNING.enemies[SECOND.id], sightRange: 40 },
        },
      },
    });

    const enemies = region('Enemies');
    await pickType(user, `${SECOND.label}`, enemies);
    const resetType = within(enemies).getByRole('button', {
      name: `Reset all ${SECOND.label} settings`,
    });
    await user.click(resetType);

    await vi.waitFor(() =>
      expect(latest(onTuningChange).enemies[SECOND.id]).toEqual(DEFAULT_TUNING.enemies[SECOND.id]),
    );
    expect(latest(onTuningChange).enemies[FIRST.id].sightRange).toBe(40);
    expect(resetType).toBeDisabled();
    // Every type at once, from the section's header.
    await user.click(within(enemies).getByRole('button', { name: 'Reset all Enemies settings' }));
    await vi.waitFor(() => expect(latest(onTuningChange).enemies).toEqual(DEFAULT_TUNING.enemies));
  });

  it('puts one setting back to its default, and only that one', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar({
      initialTuning: {
        ...DEFAULT_TUNING,
        characters: {
          ...DEFAULT_TUNING.characters,
          [HER.id]: { ...DEFAULT_TUNING.characters[HER.id], speed: 3, height: 2 },
        },
      },
    });

    const speed = DEFAULT_TUNING.characters[HER.id].speed;
    await user.click(
      within(region('Character')).getByRole('button', { name: /^Reset Run speed to / }),
    );

    await vi.waitFor(() => expect(latest(onTuningChange).characters[HER.id].speed).toBe(speed));
    expect(latest(onTuningChange).characters[HER.id].height).toBe(2);
    expect(await findSlider('Run speed')).toHaveValue(String(speed));
  });

  it('has nothing to reset for a setting already at its default', () => {
    renderSidebar();

    // The default, with as many decimals as the slider's step (0.1).
    const speed = DEFAULT_TUNING.characters[HER.id].speed.toFixed(1);

    expect(
      within(region('Character')).getByRole('button', { name: `Reset Run speed to ${speed} m/s` }),
    ).toBeDisabled();
  });

  it('puts a whole section back to its defaults, and only that section', async () => {
    const user = userEvent.setup();
    const { onTuningChange } = renderSidebar({
      initialTuning: {
        ...DEFAULT_TUNING,
        characters: {
          ...DEFAULT_TUNING.characters,
          [HER.id]: { ...DEFAULT_TUNING.characters[HER.id], speed: 3 },
        },
        drones: {
          ...DEFAULT_TUNING.drones,
          [DRONE.id]: { ...DEFAULT_TUNING.drones[DRONE.id], range: 20 },
        },
        squad: { ...DEFAULT_TUNING.squad, volleyGap: 1.5 },
        enemies: {
          ...DEFAULT_TUNING.enemies,
          [FIRST.id]: { ...DEFAULT_TUNING.enemies[FIRST.id], sightRange: 40 },
        },
      },
    });

    const resetDrones = within(region('Drones')).getByRole('button', {
      name: 'Reset all Drones settings',
    });
    await user.click(resetDrones);

    await vi.waitFor(() => expect(latest(onTuningChange).drones).toEqual(DEFAULT_TUNING.drones));
    expect(latest(onTuningChange).squad).toEqual(DEFAULT_TUNING.squad);
    expect(latest(onTuningChange).enemies[FIRST.id].sightRange).toBe(40);
    expect(latest(onTuningChange).characters[HER.id].speed).toBe(3);
    expect(resetDrones).toBeDisabled();
  });

  it('tunes the gun a type of drone carries with the weapons, naming the type, and saves it to its file', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn<SaveContent>(async () => {});
    const { onTuningChange } = renderSidebar({ onSave });
    const section = region('Weapons');
    const gun = weaponOf(CONTENT.weapons, DRONE.weapons[0]);

    // How often a drone fires is its gun's: the Drones section has no time between shots.
    expect(within(region('Drones')).queryByText('Time between shots')).not.toBeInTheDocument();

    await choose(user, { name: 'Weapon', option: gun.label, where: section });
    expect(within(section).getByText(`Carried by ${DRONE.label}.`)).toBeInTheDocument();
    (await findSlider('Fire rate', section)).focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() =>
      expect(latest(onTuningChange).fires[gun.id].rate).toBe(DEFAULT_TUNING.fires[gun.id].rate + 1),
    );
    await user.click(screen.getByRole('button', { name: 'Save to project' }));

    expect(onSave).toHaveBeenCalledWith([
      expect.objectContaining({
        kind: 'weapons',
        id: gun.id,
        definition: expect.objectContaining({ fire: { ...gun.fire, rate: gun.fire.rate + 1 } }),
      }),
    ]);
  });

  it('has nothing to reset in a section already at its defaults', () => {
    renderSidebar();
    const enemies = within(region('Enemies'));

    expect(enemies.getByRole('button', { name: 'Reset all Enemies settings' })).toBeDisabled();
    expect(
      enemies.getByRole('button', { name: `Reset all ${FIRST.label} settings` }),
    ).toBeDisabled();
  });

  it('marks a section whose settings differ from the project’s files, and says which', async () => {
    const user = userEvent.setup();
    renderSidebar();
    const drones = region('Drones');

    expect(within(drones).queryByText('Changed')).not.toBeInTheDocument();
    expect(screen.getByText('Same as the project’s files.')).toBeInTheDocument();

    (await findSlider('Gap between turns', drones)).focus();
    await user.keyboard('{ArrowRight}');

    expect(await within(drones).findByText('Changed')).toBeInTheDocument();
    expect(screen.getByText('Differs from the project’s squad.json.')).toBeInTheDocument();
    expect(within(region('Enemies')).queryByText('Changed')).not.toBeInTheDocument();

    await user.click(within(drones).getByRole('button', { name: 'Reset all Drones settings' }));

    expect(within(drones).queryByText('Changed')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();

    // A type's own setting is its own file's.
    (await findSlider('Range', drones)).focus();
    await user.keyboard('{ArrowRight}');

    expect(
      await screen.findByText(`Differs from the project’s drones/${DRONE.id}.json.`),
    ).toBeInTheDocument();
  });

  it('saves to the project only when it is given a way to', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn<SaveContent>(async () => {});
    renderSidebar();

    expect(screen.queryByRole('button', { name: 'Save to project' })).not.toBeInTheDocument();
    cleanup();

    renderSidebar({ onSave });
    (await findSlider('Gap between turns', 'Drones')).focus();
    await user.keyboard('{ArrowRight}');
    await user.click(screen.getByRole('button', { name: 'Save to project' }));

    // The squad's file as written: its gap, and no count (how many fly is the loadout's).
    expect(onSave).toHaveBeenCalledWith([
      expect.objectContaining({
        kind: 'squad',
        definition: expect.objectContaining({
          tuning: { volleyGap: expect.closeTo(DEFAULT_TUNING.squad.volleyGap + 0.05, 9) },
        }),
      }),
    ]);
  });

  it('picks a type of drone, shows it the sliders its capabilities read alone, and saves its file', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn<SaveContent>(async () => {});
    const { onTuningChange } = renderSidebar({ onSave });
    const drones = region('Drones');
    const shown = () =>
      within(drones)
        .queryAllByText(/./, { selector: '[data-slot=field-label]' })
        .map((label) => label.textContent);

    // Two types: a picker, on the Sentinel, its lap and range, and nothing of a repair.
    expect(within(drones).getByRole('combobox', { name: 'Type of drone' })).toHaveTextContent(
      DRONE.label,
    );
    expect(shown()).toEqual(
      expect.arrayContaining(['Gap between turns', 'Orbit speed', 'Orbit size', 'Range']),
    );
    expect(shown()).not.toContain('Repair rate');
    expect(shown()).not.toContain('Repair range');

    // The Medic: its repair, and none of an orbiter's or a shooter's.
    await choose(user, { name: 'Type of drone', option: MEDIC.label, where: drones });
    const rate = await findSlider('Repair rate', drones);
    expect(await findSlider('Repair range', drones)).toHaveValue(String(MEDIC.tuning.repairRange));
    for (const unread of ['Orbit speed', 'Orbit size', 'Range']) {
      expect(shown()).not.toContain(unread);
    }
    expect(rate).toHaveValue(String(MEDIC.tuning.repairRate));
    rate.focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() =>
      expect(latest(onTuningChange).drones[MEDIC.id].repairRate).toBe(
        MEDIC.tuning.repairRate + 0.5,
      ),
    );
    expect(latest(onTuningChange).drones[DRONE.id]).toEqual(DEFAULT_TUNING.drones[DRONE.id]);
    expect(screen.getByText(`Differs from the project’s drones/${MEDIC.id}.json.`)).toBeVisible();

    // Save to project writes the Medic's file alone, every setting of it.
    await user.click(screen.getByRole('button', { name: 'Save to project' }));
    expect(onSave).toHaveBeenCalledWith([
      expect.objectContaining({
        kind: 'drones',
        id: MEDIC.id,
        definition: expect.objectContaining({
          tuning: { ...MEDIC.tuning, repairRate: MEDIC.tuning.repairRate + 0.5 },
        }),
      }),
    ]);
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

  it("speaks the player's language, with paths and types named as the files have them", () => {
    const russian = studioT('ru');
    renderSidebar({ locale: 'ru' });
    const character = screen.getByRole('region', { name: russian('editor.character.title') });
    const enemies = screen.getByRole('region', { name: russian('editor.enemies.title') });

    expect(
      within(character).getByText(russian('editor.character.no_model'), { exact: false }),
    ).toHaveTextContent('src/modules/game/assets/characters/player/model.glb');
    expect(
      within(enemies).getByText(russian('editor.enemies.no_model', { type: FIRST.label }), {
        exact: false,
      }),
    ).toHaveTextContent(`src/modules/game/assets/characters/${FIRST.model}/model.glb`);
    expect(
      within(enemies).getByRole('button', {
        name: russian('editor.enemies.reset_type', { type: FIRST.label }),
      }),
    ).toBeDisabled();
  });

  it('closes', async () => {
    const user = userEvent.setup();
    const { onClose } = renderSidebar();

    await user.click(screen.getByRole('button', { name: 'Close the editor' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
  describe('sounds', () => {
    it('has a sound for each animation of the picked type, and its behaviour sounds', async () => {
      const user = userEvent.setup();
      renderSidebar();
      const enemies = region('Enemies');
      const sounds = within(region('Sounds', enemies));

      for (const part of ['Idle', 'Walk', 'Run', 'Walk backward', 'Death']) {
        expect(sounds.getByRole('combobox', { name: part })).toHaveTextContent('None');
      }
      // The first type says nothing by default; the second has its voice.
      expect(sounds.queryByRole('group', { name: 'Behaviour sound 1' })).toBeNull();

      await pickType(user, `${SECOND.label}`, enemies);

      // Another type's sounds: a panel of their own.
      const voice = within(region('Sounds', enemies)).getByRole('group', {
        name: 'Behaviour sound 1',
      });
      expect(within(voice).getByRole('combobox', { name: 'Sound' })).toHaveTextContent(
        'enemy-type-2_voice-1',
      );
      expect(within(voice).getByRole('combobox', { name: 'When' })).toHaveTextContent('Any time');
      const { min, max } = DEFAULT_TUNING.enemySounds[SECOND.id].behaviours[0];
      expect(within(voice).getByText(`${min}–${max} s`)).toBeInTheDocument();
    });

    it('gives an animation a sound, for the picked type only', async () => {
      const user = userEvent.setup();
      const { onTuningChange } = renderSidebar();
      const sounds = region('Sounds');

      expect(within(sounds).queryByText('Walk volume')).toBeNull();
      await choose(user, { name: 'Walk', option: 'step', where: sounds });

      await vi.waitFor(() =>
        expect(latest(onTuningChange).enemySounds[FIRST.id].animations.walk.file).toBe('step.wav'),
      );
      expect(latest(onTuningChange).enemySounds[SECOND.id]).toEqual(
        DEFAULT_TUNING.enemySounds[SECOND.id],
      );
      // With a sound comes how loud it is.
      const volume = await findSlider('Walk volume', sounds);
      volume.focus();
      await user.keyboard('{ArrowLeft}');
      await vi.waitFor(() =>
        expect(latest(onTuningChange).enemySounds[FIRST.id].animations.walk.volume).toBeCloseTo(
          DEFAULT_TUNING.enemySounds[FIRST.id].animations.walk.volume - 0.05,
        ),
      );

      await choose(user, { name: 'Walk', option: 'None', where: sounds });
      await vi.waitFor(() =>
        expect(latest(onTuningChange).enemySounds[FIRST.id].animations.walk.file).toBe(''),
      );
    });

    it('adds behaviour sounds, sets when they play, and removes them', async () => {
      const user = userEvent.setup();
      const { onTuningChange } = renderSidebar();
      const behaviours = () => latest(onTuningChange).enemySounds[FIRST.id].behaviours;
      const sounds = region('Sounds');

      await user.click(within(sounds).getByRole('button', { name: 'Add a sound' }));
      const added = await within(sounds).findByRole('group', { name: 'Behaviour sound 1' });
      await choose(user, { name: 'When', option: 'Fighting', where: added });

      await vi.waitFor(() => expect(behaviours()).toHaveLength(1));
      await vi.waitFor(() => expect(behaviours()[0].when).toBe('chase'));
      expect(behaviours()[0].file).toBe('enemy-type-2_voice-1.mp3');

      // Shorter: the longest wait comes down a step.
      const every = await findSlider('Every', added);
      const thumbs = document.querySelectorAll<HTMLInputElement>(
        `input[type=range][aria-labelledby="${every.getAttribute('aria-labelledby')}"]`,
      );
      thumbs[1].focus();
      await user.keyboard('{ArrowLeft}');
      await vi.waitFor(() => expect(behaviours()[0].max).toBe(44));
      expect(within(added).getByText('20–44 s')).toBeInTheDocument();

      await user.click(within(added).getByRole('button', { name: 'Remove Behaviour sound 1' }));
      await vi.waitFor(() => expect(behaviours()).toEqual([]));
    });

    it('takes no more than its limit of behaviour sounds', async () => {
      const user = userEvent.setup();
      renderSidebar();
      const sounds = region('Sounds');
      // One button throughout: what it says changes once the limit is reached.
      const add = within(sounds).getByRole('button', { name: 'Add a sound' });

      for (let added = 0; added < 8; added += 1) {
        await user.click(add);
      }

      expect(add).toHaveAccessibleName('Up to 8 sounds');
      expect(add).toBeDisabled();
      expect(within(sounds).getAllByRole('group', { name: /^Behaviour sound / })).toHaveLength(8);
    });

    it('plays a sound to hear it first', async () => {
      const user = userEvent.setup();
      const play = vi.fn<() => Promise<void>>(() => Promise.resolve());
      const played: string[] = [];
      vi.stubGlobal(
        'Audio',
        // A constructor: `new Audio(url)` gives back what it returns.
        vi.fn<(url: string) => object>(function (url) {
          played.push(url);
          return { play, pause() {}, volume: 1 };
        }),
      );
      renderSidebar();
      const sounds = region('Sounds');
      const playWalk = within(sounds).getByRole('button', { name: 'Play the Walk sound' });

      expect(playWalk).toBeDisabled();
      await choose(user, { name: 'Walk', option: 'step', where: sounds });
      await user.click(playWalk);

      expect(played).toEqual(['/step.wav']);
      expect(play).toHaveBeenCalled();
      vi.unstubAllGlobals();
    });

    it('keeps a sound no longer in the folder, marked missing', async () => {
      const user = userEvent.setup();
      renderSidebar({ soundFiles: { 'step.wav': '/step.wav' } });
      const enemies = region('Enemies');

      await pickType(user, `${SECOND.label}`, enemies);

      const voice = within(region('Sounds', enemies)).getByRole('group', {
        name: 'Behaviour sound 1',
      });
      expect(within(voice).getByRole('combobox', { name: 'Sound' })).toHaveTextContent(
        'enemy-type-2_voice-1 (missing)',
      );
      expect(within(voice).getByRole('button', { name: 'Play Behaviour sound 1' })).toBeDisabled();
    });

    it('puts the picked type’s sounds back with its other settings', async () => {
      const user = userEvent.setup();
      const { onTuningChange } = renderSidebar();
      const enemies = region('Enemies');
      const sounds = region('Sounds', enemies);
      const resetType = within(enemies).getByRole('button', {
        name: `Reset all ${FIRST.label} settings`,
      });

      await choose(user, { name: 'Walk', option: 'step', where: sounds });
      await user.click(within(sounds).getByRole('button', { name: 'Add a sound' }));
      await vi.waitFor(() => expect(resetType).not.toBeDisabled());

      await user.click(resetType);

      await vi.waitFor(() =>
        expect(latest(onTuningChange).enemySounds).toEqual(DEFAULT_TUNING.enemySounds),
      );
      expect(within(sounds).queryByRole('group', { name: 'Behaviour sound 1' })).toBeNull();
      expect(
        within(enemies).getByRole('button', { name: 'Reset all Enemies settings' }),
      ).toBeDisabled();
    });
  });
});
