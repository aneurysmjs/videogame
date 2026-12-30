import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import type { CreateGameParams, Game } from '@/modules/game/engine/createGame';
import { createAssetStore } from '@/modules/game/infra/assetStore';
import { type Content, defaultTuning, levelOf } from '@/modules/game/lib/content';
import {
  TEST_CONTENT,
  TEST_DRONE,
  TEST_HER_FOUR,
  TEST_LEVEL_DEFINITION,
  TEST_MEDIC,
} from '@/modules/game/lib/fixtures';
import { at } from '@/modules/game/lib/level';
import { lightingOf, QUALITIES } from '@/modules/game/lib/quality';
import { ArenaTab, type ArenaTabProps } from '@/modules/studio/components/ArenaTab';
import { MAX_SEED, MIN_SEED } from '@/modules/studio/infra/arena.schema';
import { arenaContent } from '@/modules/studio/lib/arena';

/** The game stands in: jsdom has no WebGL. Each game started is kept, with its handle. */
/** The game's handle, every method a mock. */
type GameMock = { [Method in keyof Game]: Mock<Game[Method]> };

/** A game the tab started: what it was given, and its handle. */
interface StartedGame {
  params: CreateGameParams;
  handle: GameMock;
}

const games = vi.hoisted(() => ({ started: [] as StartedGame[] }));

vi.mock('@/modules/game/engine/createGame', () => ({
  createGame: (_container: HTMLElement, params: CreateGameParams) => {
    const handle: GameMock = {
      setTuning: vi.fn<Game['setTuning']>(),
      setLook: vi.fn<Game['setLook']>(),
      setDrones: vi.fn<Game['setDrones']>(),
      setPaused: vi.fn<Game['setPaused']>(),
      setTimeScale: vi.fn<Game['setTimeScale']>(),
      stepOnce: vi.fn<Game['stepOnce']>(),
      setEnemyMode: vi.fn<Game['setEnemyMode']>(),
      setUntouchable: vi.fn<Game['setUntouchable']>(),
      respawnEnemies: vi.fn<Game['respawnEnemies']>(),
      setCamera: vi.fn<Game['setCamera']>(),
      lookFrom: vi.fn<Game['lookFrom']>(),
      setOverlay: vi.fn<Game['setOverlay']>(),
      drawnBy: vi.fn<Game['drawnBy']>(() => ({ renderer: 'WebGLRenderer', backend: 'WebGL 2' })),
      passes: vi.fn<Game['passes']>(() => null),
      held: vi.fn<Game['held']>(() => ({
        maps: { count: 0, bytes: 0 },
        targets: { count: 0, bytes: 0 },
        meshes: { count: 0, bytes: 0 },
        bytes: 0,
        shared: true,
      })),
      pixelRatio: vi.fn<Game['pixelRatio']>(() => 1),
      lighting: vi.fn<Game['lighting']>(() => lightingOf(QUALITIES.medium, false)),
      probes: vi.fn<Game['probes']>(() => null),
      play: vi.fn<Game['play']>(),
      played: vi.fn<Game['played']>(() => ({ enemiesDown: 0, deaths: 0, gameSeconds: 0 })),
      dispose: vi.fn<Game['dispose']>(),
    };
    games.started.push({ params, handle });
    return handle;
  },
}));

// The physics debug view stands in too: the game is given this, once it has loaded.
const debugView = vi.hoisted(() => ({ make: () => ({ sync() {}, dispose() {} }) }));
vi.mock('@/modules/studio/engine/physicsDebug', () => ({ createPhysicsDebug: debugView.make }));

const STORE = createAssetStore();
const [SOLDIER, RUNNER] = TEST_CONTENT.enemies;

/** The test content with an arena of six patrols beside its level of two. */
const CONTENT: Content = {
  ...TEST_CONTENT,
  levels: [
    {
      ...TEST_LEVEL_DEFINITION,
      id: 'arena',
      name: 'Arena',
      enemies: Array.from({ length: 6 }, (_, index) => ({ patrol: [at(index - 3, -5)] })),
    },
    TEST_LEVEL_DEFINITION,
  ],
};

const [HER] = TEST_CONTENT.characters;
/** A second character: her weapons the other way round, and more health than hers. */
const HIM = {
  ...HER,
  id: 'him',
  label: 'Him',
  order: HER.order + 1,
  arsenal: [...HER.arsenal].reverse(),
  tuning: { ...HER.tuning, health: HER.tuning.health + 25 },
};
/** The arena's content with the two of them. */
const TWO: Content = { ...CONTENT, characters: [HER, HIM] };
/** The arena's content with a second type of drone, the Medic. */
const WITH_MEDIC: Content = { ...CONTENT, drones: [TEST_DRONE, TEST_MEDIC] };
/** Her whole arsenal on keys 1 to 4 (`TEST_HER_FOUR`), and no drones: the arena as it opens. */
const NO_DRONES = { ...TEST_HER_FOUR, drones: [] };

/** How many patrols the level the game was started on has: its enemies. */
function patrolsPlayed(params: CreateGameParams): number {
  return params.content ? levelOf(params.content, params.level).enemies.length : 0;
}

/** The game running now. */
function current() {
  const game = games.started.at(-1);
  if (!game) {
    throw new Error('No game was started');
  }
  return game;
}

async function renderArena(props: Partial<ArenaTabProps> = {}) {
  render(<ArenaTab content={CONTENT} store={STORE} {...props} />);
  await vi.waitFor(() => expect(games.started).toHaveLength(1));
  await screen.findByRole('button', { name: 'Pause' });
}

describe('the Arena tab', () => {
  beforeEach(() => {
    games.started = [];
  });

  it('plays the real game in the arena, one type of enemy, the player untouchable', async () => {
    await renderArena();
    const { params, handle } = current();

    expect(params.level).toBe('arena');
    // Three of its six patrols, and every enemy the one type, whatever the level spawns.
    expect(patrolsPlayed(params)).toBe(3);
    expect(params.content && levelOf(params.content, 'arena').enemyTypes).toBe('all');
    expect(params.content?.enemies.map(({ id }) => id)).toEqual([SOLDIER.id]);
    expect(params.enemyMode).toBe('fighting');
    expect(params.untouchable).toBe(true);
    const played = arenaContent(CONTENT, { type: SOLDIER.id, level: 'arena', count: 3 });
    expect(params.tuning).toEqual(played && defaultTuning(played));
    expect(params.assets).toBe(STORE);
    // Her whole arsenal, on keys 1 to 4: every weapon of hers can be tried, over her cap of two.
    // No drones fly until the switch says so.
    expect(params.loadout).toEqual(NO_DRONES);
    // Every arena opens on the same short seed.
    expect(params.seed).toBe(MIN_SEED);
    expect(screen.getByLabelText('Seed')).toHaveValue(String(MIN_SEED));
    expect(handle.setTimeScale).toHaveBeenCalledWith(1);
  });

  it('has no character to pick while there is one', async () => {
    await renderArena();

    expect(screen.queryByRole('combobox', { name: 'Character' })).not.toBeInTheDocument();
  });

  it('plays the character picked, of two, in a new game: his whole arsenal, all of his health', async () => {
    const user = userEvent.setup();
    await renderArena({ content: TWO });
    const first = current();
    const picker = screen.getByRole('combobox', { name: 'Character' });

    // The first until another is picked.
    expect(picker).toHaveTextContent(HER.label);
    expect(first.params.loadout).toEqual(NO_DRONES);
    expect(await screen.findByText(`of ${HER.tuning.health}`)).toBeInTheDocument();

    await user.click(picker);
    await user.click(await screen.findByRole('option', { name: HIM.label }));

    await vi.waitFor(() => expect(games.started).toHaveLength(2));
    expect(first.handle.dispose).toHaveBeenCalled();
    expect(current().params.loadout).toEqual({
      character: HIM.id,
      weapons: HIM.arsenal,
      drones: [],
    });
    expect(current().params.tuning?.characters[HIM.id].health).toBe(HIM.tuning.health);
    expect(current().params.seed).toBe(first.params.seed);
    // All of it, out of his.
    expect((await screen.findByText(`of ${HIM.tuning.health}`)).parentElement).toHaveTextContent(
      `${HIM.tuning.health} of ${HIM.tuning.health}`,
    );
  });

  it('changes what the enemies do, the speed, the drones and the player in the game running', async () => {
    const user = userEvent.setup();
    await renderArena();
    const { handle } = current();

    await user.click(screen.getByRole('button', { name: 'Frozen' }));
    await user.click(screen.getByRole('button', { name: '¼×' }));
    await user.click(screen.getByRole('switch', { name: 'Drones' }));
    await user.click(screen.getByRole('switch', { name: 'Untouchable' }));

    expect(handle.setEnemyMode).toHaveBeenLastCalledWith('frozen');
    expect(handle.setTimeScale).toHaveBeenLastCalledWith(0.25);
    // Her own drones fly in the game running: the switch changes no setting.
    expect(handle.setDrones).toHaveBeenLastCalledWith(HER.loadout.drones);
    expect(handle.setTuning).not.toHaveBeenCalled();
    expect(handle.setUntouchable).toHaveBeenLastCalledWith(false);
    // The same game throughout.
    expect(games.started).toHaveLength(1);
  });

  it('flies her own drones while the switch is on, none while it is off, as a game starts too', async () => {
    const user = userEvent.setup();
    await renderArena();
    const { handle } = current();
    const drones = screen.getByRole('switch', { name: 'Drones' });

    await user.click(drones);
    expect(handle.setDrones).toHaveBeenLastCalledWith(HER.loadout.drones);

    // A new game starts with them flying.
    await user.click(screen.getByRole('button', { name: '5' }));
    await vi.waitFor(() => expect(games.started).toHaveLength(2));
    expect(current().params.loadout).toEqual(TEST_HER_FOUR);

    await user.click(drones);
    expect(current().handle.setDrones).toHaveBeenLastCalledWith([]);
    expect(games.started).toHaveLength(2);
  });

  it('picks the type in each of her slots while her drones fly, and flies them in slot order', async () => {
    const user = userEvent.setup();
    await renderArena({ content: WITH_MEDIC });
    const { handle } = current();
    const drones = screen.getByRole('switch', { name: 'Drones' });

    // No slots to pick while none fly.
    expect(screen.queryByRole('combobox', { name: 'Drone 1' })).not.toBeInTheDocument();
    await user.click(drones);

    // One a slot of hers, each opening on her own loadout's.
    const pickers = screen.getAllByRole('combobox', { name: /^Drone \d+$/ });
    expect(pickers).toHaveLength(HER.carries.drones);
    for (const picker of pickers) {
      expect(picker).toHaveTextContent(TEST_DRONE.label);
    }

    await user.click(screen.getByRole('combobox', { name: 'Drone 2' }));
    await user.click(await screen.findByRole('option', { name: TEST_MEDIC.label }));

    const squad = [TEST_DRONE.id, TEST_MEDIC.id, ...HER.loadout.drones.slice(2)];
    expect(handle.setDrones).toHaveBeenLastCalledWith(squad);
    // In the game running.
    expect(games.started).toHaveLength(1);

    // A new game starts with them.
    await user.click(screen.getByRole('button', { name: '5' }));
    await vi.waitFor(() => expect(games.started).toHaveLength(2));
    expect(current().params.loadout).toEqual({ ...TEST_HER_FOUR, drones: squad });

    // Off, none fly and the slots go; on again, they fly as they were picked.
    await user.click(drones);
    expect(current().handle.setDrones).toHaveBeenLastCalledWith([]);
    expect(screen.queryByRole('combobox', { name: 'Drone 1' })).not.toBeInTheDocument();
    await user.click(drones);
    expect(current().handle.setDrones).toHaveBeenLastCalledWith(squad);
  });

  it('opens another character’s slots on his own drones, as many as he has', async () => {
    const user = userEvent.setup();
    const him = {
      ...HIM,
      carries: { ...HIM.carries, drones: 2 },
      loadout: { ...HIM.loadout, drones: [TEST_MEDIC.id, TEST_DRONE.id] },
    };
    await renderArena({ content: { ...WITH_MEDIC, characters: [HER, him] } });

    await user.click(screen.getByRole('switch', { name: 'Drones' }));
    await user.click(screen.getByRole('combobox', { name: 'Drone 1' }));
    await user.click(await screen.findByRole('option', { name: TEST_MEDIC.label }));
    await user.click(screen.getByRole('combobox', { name: 'Character' }));
    await user.click(await screen.findByRole('option', { name: him.label }));

    await vi.waitFor(() => expect(games.started).toHaveLength(2));
    expect(current().params.loadout?.drones).toEqual(him.loadout.drones);
    const [first, second, ...more] = screen.getAllByRole('combobox', { name: /^Drone \d+$/ });
    expect(first).toHaveTextContent(TEST_MEDIC.label);
    expect(second).toHaveTextContent(TEST_DRONE.label);
    expect(more).toEqual([]);
  });

  it('pauses, and goes a step at a time while paused', async () => {
    const user = userEvent.setup();
    await renderArena();
    const { handle } = current();
    const step = screen.getByRole('button', { name: 'One step' });

    expect(step).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Pause' }));
    expect(handle.setPaused).toHaveBeenLastCalledWith(true);

    await user.click(step);
    await user.click(step);
    expect(handle.stepOnce).toHaveBeenCalledTimes(2);

    screen.getByRole('application').focus();
    await user.keyboard('{Escape}');
    expect(handle.setPaused).toHaveBeenLastCalledWith(false);
    expect(step).toBeDisabled();
  });

  it('brings every enemy back', async () => {
    const user = userEvent.setup();
    await renderArena();

    await user.click(screen.getByRole('button', { name: 'Bring them all back' }));

    expect(current().handle.respawnEnemies).toHaveBeenCalledOnce();
  });

  it('draws the physics debug view over the game while switched on, every game it starts', async () => {
    const user = userEvent.setup();
    await renderArena();
    const first = current();

    expect(screen.getByRole('switch', { name: 'Physics debug' })).not.toBeChecked();
    expect(first.handle.setOverlay).not.toHaveBeenCalled();

    await user.click(screen.getByRole('switch', { name: 'Physics debug' }));
    await vi.waitFor(() =>
      expect(first.handle.setOverlay).toHaveBeenLastCalledWith(debugView.make),
    );
    expect(screen.getByRole('region', { name: 'Physics debug' })).toBeInTheDocument();

    // A new game is drawn over as it starts.
    await user.click(screen.getByRole('button', { name: '5' }));
    await vi.waitFor(() => expect(games.started).toHaveLength(2));
    expect(current().handle.setOverlay).toHaveBeenCalledWith(debugView.make);

    await user.click(screen.getByRole('switch', { name: 'Physics debug' }));
    expect(current().handle.setOverlay).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole('region', { name: 'Physics debug' })).not.toBeInTheDocument();
  });

  it('starts a new game for another count or another type, with the same seed', async () => {
    const user = userEvent.setup();
    await renderArena();
    const first = current();

    await user.click(screen.getByRole('button', { name: '5' }));

    await vi.waitFor(() => expect(games.started).toHaveLength(2));
    expect(first.handle.dispose).toHaveBeenCalled();
    expect(patrolsPlayed(current().params)).toBe(5);
    expect(current().params.seed).toBe(first.params.seed);

    await user.click(screen.getByRole('combobox', { name: 'Type of enemy' }));
    await user.click(await screen.findByRole('option', { name: RUNNER.label }));

    await vi.waitFor(() => expect(games.started).toHaveLength(3));
    expect(current().params.content?.enemies.map(({ id }) => id)).toEqual([RUNNER.id]);
  });

  it('plays another level, as many enemies as it has patrols at most', async () => {
    const user = userEvent.setup();
    await renderArena();

    await user.click(screen.getByRole('combobox', { name: 'Level' }));
    await user.click(await screen.findByRole('option', { name: TEST_LEVEL_DEFINITION.name }));

    await vi.waitFor(() => expect(current().params.level).toBe(TEST_LEVEL_DEFINITION.id));
    // Its two patrols: the count of 3 follows it down, and only 1 and 2 are offered.
    expect(patrolsPlayed(current().params)).toBe(2);
    expect(screen.getByRole('button', { name: '2' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: '3' })).not.toBeInTheDocument();
  });

  it('opens on the level it is given (Play here), with as many enemies as asked', async () => {
    await renderArena({ initialLevel: TEST_LEVEL_DEFINITION.id, initialCount: 2 });

    expect(current().params.level).toBe(TEST_LEVEL_DEFINITION.id);
    expect(patrolsPlayed(current().params)).toBe(2);
    expect(screen.getByRole('application')).toHaveAccessibleName(
      expect.stringMatching(/^Arena: Test level, 2 × Soldier\./),
    );
  });

  it('replays a seed when asked, and refuses one that is not a whole number', async () => {
    const user = userEvent.setup();
    await renderArena();
    const seed = screen.getByLabelText('Seed');

    await user.clear(seed);
    await user.type(seed, '123');
    // Typing starts nothing: the seed is played once asked.
    expect(games.started).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Restart' }));

    await vi.waitFor(() => expect(games.started).toHaveLength(2));
    expect(current().params.seed).toBe(123);
    await screen.findByText(/Playing seed 123\./);

    await user.clear(seed);
    await user.type(seed, 'abc{Enter}');

    expect(
      await screen.findByText(`A seed is a whole number from ${MIN_SEED} to ${MAX_SEED}.`),
    ).toBeInTheDocument();
    expect(games.started).toHaveLength(2);
  });

  it('gives a new short seed, another than the one playing', async () => {
    const user = userEvent.setup();
    await renderArena();

    for (let game = 2; game <= 6; game++) {
      const before = current().params.seed;
      await user.click(screen.getByRole('button', { name: 'New' }));

      await vi.waitFor(() => expect(games.started).toHaveLength(game));
      const seed = current().params.seed ?? 0;
      expect(seed).not.toBe(before);
      expect(seed).toBeGreaterThanOrEqual(MIN_SEED);
      expect(seed).toBeLessThanOrEqual(MAX_SEED);
      expect(screen.getByLabelText('Seed')).toHaveValue(String(seed));
    }
  });
});
