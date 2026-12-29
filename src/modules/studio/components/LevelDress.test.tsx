import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import { surfaceModelPath } from '@/modules/game/infra/surfaces';
import { testProp } from '@/modules/game/infra/testModel';
import {
  type Dressing,
  dressOf,
  dressProblems,
  type LevelDress as Dress,
  NO_DRESSING,
  plainDress,
  type SurfaceDefinition,
} from '@/modules/game/lib/surface';
import { LevelDress } from '@/modules/studio/components/LevelDress';
import { studioT } from '@/modules/studio/hooks/useStudioTranslation';

// Which surfaces have their maps in the project is read from its files: here, those whose maps
// are called `mapped-…` have them, and no other.
vi.mock('@/modules/game/infra/surfaces', async (importOriginal) => {
  const shipped = await importOriginal<typeof import('@/modules/game/infra/surfaces')>();

  return {
    ...shipped,
    surfaceModelsOf: (surfaces: readonly SurfaceDefinition[]) =>
      Object.fromEntries(
        surfaces.map(({ id, model }) => [
          id,
          model.startsWith('mapped-') ? `/surfaces/${model}.glb` : null,
        ]),
      ),
  };
});

const t = studioT('en');

/** A surface whose maps are not in the project. */
const CONCRETE: SurfaceDefinition = {
  id: 'concrete',
  label: 'Worn concrete',
  notes: '',
  model: 'worn-concrete',
  tile: 2,
  tinted: false,
};

/** Two whose maps are: one shown as it is, one tinted by each block's colour. */
const BRICK: SurfaceDefinition = {
  id: 'brick',
  label: 'Red brick',
  notes: '',
  model: 'mapped-brick',
  tile: 1.5,
  tinted: true,
};
const TILES: SurfaceDefinition = {
  ...BRICK,
  id: 'tiles',
  label: 'Tiles',
  model: 'mapped-tiles',
  tile: 3,
  tinted: false,
};

const SURFACES = [BRICK, CONCRETE, TILES];
const LEVELS = ['pit', 'yard'];

/** No level dressed yet. */
const UNDRESSED: Dressing = { surfaces: SURFACES, dress: [] };

/** The yard's floor in concrete and its walls in brick; the pit's floor in tiles. */
const YARD: Dress = {
  ...plainDress('yard'),
  notes: 'Concrete underfoot.',
  floor: 'concrete',
  blocks: { ...plainDress('yard').blocks, wall: 'brick' },
};
const DRESSED: Dressing = {
  surfaces: SURFACES,
  dress: [{ ...plainDress('pit'), floor: 'tiles' }, YARD],
};

/** A store whose files never come: no test here but the swatch's reads one. */
function waitingStore(): AssetStore {
  return {
    hold: vi.fn<AssetStore['hold']>(() => new Promise(() => {})),
    release: vi.fn<AssetStore['release']>(),
    progress: () => ({ loaded: 0, total: 0 }),
    subscribe: () => () => {},
    fetched: () => 0,
    dispose: () => {},
  };
}

interface HarnessProps {
  dressing: Dressing;
  level?: string;
  store?: AssetStore;
  onDressing: (dressing: Dressing) => void;
}

/** The picker with the dressing it changes held, as the workbench holds it. */
function Harness({ dressing: first, level = 'yard', store, onDressing }: HarnessProps) {
  const [dressing, setDressing] = useState(first);
  const [files] = useState(() => store ?? waitingStore());

  return (
    <LevelDress
      level={level}
      levels={LEVELS}
      dressing={dressing}
      onChange={(next) => {
        setDressing(next);
        onDressing(next);
      }}
      store={files}
    />
  );
}

interface RenderDressParams {
  level?: string;
  store?: AssetStore;
}

function renderDress(dressing: Dressing, params: RenderDressParams = {}) {
  const onDressing = vi.fn<(dressing: Dressing) => void>();
  const view = render(<Harness dressing={dressing} onDressing={onDressing} {...params} />);
  // Found once, and kept: the section is all a test here looks in.
  const section = screen.getByRole('region', { name: t('workbench.level.dress.title') });

  return { ...view, onDressing, section, user: userEvent.setup() };
}

/** The picker of what `wearer` wears ("Floor", "Walls"…), in `section`. */
function picker(section: HTMLElement, wearer: string): HTMLElement {
  return within(section).getByRole('combobox', { name: wearer });
}

/** Pick `option` in the picker of `wearer`. */
async function pick(user: ReturnType<typeof userEvent.setup>, wearer: HTMLElement, option: string) {
  await user.click(wearer);
  await user.click(await screen.findByRole('option', { name: option }));
}

describe('the Level tab’s surfaces', () => {
  it('says there is no surface yet, and how to make one, with none in the project', () => {
    const { section } = renderDress(NO_DRESSING);

    expect(within(section).getByText(t('workbench.level.dress.none'))).toBeVisible();
    expect(t('workbench.level.dress.none')).toMatch(/no surface in content\/surfaces\//);
    expect(within(section).queryByRole('combobox')).toBeNull();
  });

  it('offers a surface for the floor and for each kind of block, each plain until one is picked', () => {
    const { section } = renderDress(UNDRESSED);
    const pickers = within(section).getAllByRole('combobox');

    expect(within(section).queryByText(t('workbench.level.dress.none'))).toBeNull();
    expect(within(section).getByText(t('workbench.level.dress.hint'))).toBeVisible();
    expect(pickers).toHaveLength(5);
    for (const wearer of ['Floor', 'Walls', 'Pillars', 'Barricades', 'Blocks']) {
      expect(picker(section, wearer)).toHaveTextContent('Plain colour');
    }
  });

  it('lists every surface there is by its name, and plain, for a wearer', async () => {
    const { section, user } = renderDress(UNDRESSED);

    await user.click(picker(section, 'Floor'));
    const options = await screen.findAllByRole('option');

    expect(options.map((option) => option.textContent)).toEqual([
      'Plain colour',
      'Red brick',
      'Worn concrete',
      'Tiles',
    ]);
  });

  it('dresses the level’s floor in the surface picked: a dress for a level that had none', async () => {
    const { section, user, onDressing } = renderDress(UNDRESSED);
    const floor = picker(section, 'Floor');

    await pick(user, floor, 'Worn concrete');

    expect(onDressing).toHaveBeenCalledExactlyOnceWith({
      surfaces: SURFACES,
      dress: [{ ...plainDress('yard'), floor: 'concrete' }],
    });
    expect(floor).toHaveTextContent('Worn concrete');
  });

  it('dresses one kind of block, the level’s other wearers and the other levels as they were', async () => {
    const { section, user, onDressing } = renderDress(DRESSED);

    await pick(user, picker(section, 'Pillars'), 'Tiles');

    const [next] = onDressing.mock.lastCall ?? [];
    expect(next?.dress).toEqual([
      DRESSED.dress[0],
      { ...YARD, blocks: { ...YARD.blocks, pillar: 'tiles' } },
    ]);
    expect(next?.surfaces).toBe(SURFACES);
  });

  it('shows what the level wears already, and not what another level does', () => {
    const { section } = renderDress(DRESSED);

    expect(picker(section, 'Floor')).toHaveTextContent('Worn concrete');
    expect(picker(section, 'Walls')).toHaveTextContent('Red brick');
    expect(picker(section, 'Pillars')).toHaveTextContent('Plain colour');
    expect(within(section).queryByText('Tiles')).toBeNull();
  });

  it('puts a wearer back to its plain colour', async () => {
    const { section, user, onDressing } = renderDress(DRESSED);
    const walls = picker(section, 'Walls');

    await pick(user, walls, 'Plain colour');

    const [next] = onDressing.mock.lastCall ?? [];
    expect(next && dressOf(next, 'yard')).toEqual({
      ...YARD,
      blocks: { ...YARD.blocks, wall: null },
    });
    expect(walls).toHaveTextContent('Plain colour');
  });

  it('says where to put the maps of a surface worn that has none in the project', () => {
    const { section } = renderDress(DRESSED);
    const file = surfaceModelPath(CONCRETE.model);

    expect(file).toBe('src/modules/game/assets/surfaces/worn-concrete.glb');
    expect(within(section).getByText(t('workbench.level.dress.no_maps', { file }))).toBeVisible();
    expect(t('workbench.level.dress.no_maps', { file })).toContain(file);
  });

  it('says how far a surface with its maps repeats, and whether the blocks tint it', async () => {
    const { section, user } = renderDress(DRESSED);

    // The walls' brick, tinted; then tiles on the pillars, shown as they are.
    expect(
      within(section).getByText(t('workbench.level.dress.repeats_tinted', { metres: 1.5 })),
    ).toBeVisible();
    await pick(user, picker(section, 'Pillars'), 'Tiles');

    expect(
      within(section).getByText(t('workbench.level.dress.repeats', { metres: 3 })),
    ).toBeVisible();
    expect(t('workbench.level.dress.repeats', { metres: 3 })).toBe('Repeats every 3 m.');
  });

  it('lists what is wrong with the dressing, each problem a line', () => {
    const broken: Dressing = {
      surfaces: SURFACES,
      dress: [
        { ...YARD, floor: 'marble' },
        { ...plainDress('moon'), floor: 'tiles' },
      ],
    };
    const problems = dressProblems(broken, LEVELS);
    const { section } = renderDress(broken);

    expect(problems).toHaveLength(2);
    expect(
      within(section)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(problems);
  });

  it('lists no problem for a sound dressing', () => {
    const { section } = renderDress(DRESSED);

    expect(within(section).queryByRole('list')).toBeNull();
  });
});

describe('the Level tab’s surfaces, a surface’s picture', () => {
  const made: Blob[] = [];
  let revoke: Mock<(url: string) => void>;
  const createObjectURL = URL.createObjectURL;
  const revokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    made.length = 0;
    revoke = vi.fn<(url: string) => void>();
    // jsdom makes no object urls: each picture gets one of these.
    URL.createObjectURL = (blob: Blob) => `blob:swatch-${made.push(blob)}`;
    URL.revokeObjectURL = revoke;
  });

  afterEach(() => {
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
  });

  /** A store that hands out one file, a model with a colour map, for any url. */
  async function storeOfMaps(): Promise<AssetStore> {
    const file = (await testProp({ textureSide: 8 })).slice().buffer;

    return { ...waitingStore(), hold: vi.fn<AssetStore['hold']>(async () => file) };
  }

  /** The squares that show a picture, in `container`. */
  function swatches(container: HTMLElement): HTMLElement[] {
    return [...container.querySelectorAll<HTMLElement>('[style*="background-image"]')];
  }

  it('shows the colour map of each surface worn that has its maps, read from its file', async () => {
    const store = await storeOfMaps();
    const { container } = renderDress(DRESSED, { store });

    // The walls' brick: the floor's concrete has no maps to read.
    await waitFor(() => expect(swatches(container)).toHaveLength(1));

    expect(swatches(container)[0]).toHaveStyle({ backgroundImage: 'url(blob:swatch-1)' });
    expect(store.hold).toHaveBeenCalledExactlyOnceWith('/surfaces/mapped-brick.glb');
    expect(made.map(({ type }) => type)).toEqual(['image/png']);
  });

  it('lets go of the file and of the picture when the wearer is put in another surface, or the tab goes', async () => {
    const store = await storeOfMaps();
    const { container, section, user, unmount } = renderDress(DRESSED, { store });
    await waitFor(() => expect(swatches(container)).toHaveLength(1));

    await pick(user, picker(section, 'Walls'), 'Tiles');

    expect(store.release).toHaveBeenCalledExactlyOnceWith('/surfaces/mapped-brick.glb');
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:swatch-1');
    // The tiles' own file is held in its place, and its picture shown.
    await waitFor(() =>
      expect(swatches(container)[0]).toHaveStyle({ backgroundImage: 'url(blob:swatch-2)' }),
    );
    expect(store.hold).toHaveBeenLastCalledWith('/surfaces/mapped-tiles.glb');

    unmount();

    expect(store.release).toHaveBeenLastCalledWith('/surfaces/mapped-tiles.glb');
    expect(store.release).toHaveBeenCalledTimes(2);
    expect(revoke).toHaveBeenLastCalledWith('blob:swatch-2');
  });

  it('shows an empty square for a file with no colour map in it, and for one that does not come', async () => {
    const plain = (await testProp({ textureSide: 0 })).slice().buffer;
    const store: AssetStore = {
      ...waitingStore(),
      hold: vi.fn<AssetStore['hold']>(async (url) => {
        if (url.includes('brick')) {
          return plain;
        }
        throw new Error(`${url}: 404`);
      }),
    };
    const dressing: Dressing = { surfaces: SURFACES, dress: [{ ...YARD, floor: 'tiles' }] };
    const { container } = renderDress(dressing, { store });

    await waitFor(() => expect(store.hold).toHaveBeenCalledTimes(2));
    // Long enough for a picture to have been made of either, had there been one.
    await act(() => new Promise<void>((done) => setTimeout(done, 0)));

    expect(swatches(container)).toEqual([]);
    expect(made).toEqual([]);
  });
});
