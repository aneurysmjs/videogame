import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { createFollowCamera } from '@/modules/game/engine/followCamera';
import type { KeyboardInput } from '@/modules/game/engine/input';
import { createLocalSource } from '@/modules/game/engine/localSource';
import { createMouseLook } from '@/modules/game/engine/mouseLook';
import { STEP } from '@/modules/game/lib/clock';
import { defaultTuning, type LevelDefinition } from '@/modules/game/lib/content';
import { TEST_CONTENT, TEST_HER_FOUR, TEST_LEVEL_DEFINITION } from '@/modules/game/lib/fixtures';
import type { AimTurn } from '@/modules/game/lib/handling';
import type { FrameTimes } from '@/modules/game/lib/matchFrame';
import type { GameEvent } from '@/modules/game/lib/step/events';
import { createBoxLaserPort } from '@/modules/game/lib/testLaserPort';
import type { Tuning } from '@/modules/game/lib/tuning';

/** Every type of the test content as it is tuned: whoever spawns has a row. */
const TUNING = defaultTuning(TEST_CONTENT);

const TIMES: FrameTimes = { alpha: 0.5, elapsed: STEP, real: STEP, owed: 0, step: 1 };

/** Her keys: `forward` held or not, and nothing else pressed. */
const keys = (forward: number): KeyboardInput => ({
  read: () => ({ forward, strafe: 0, turn: 0, jump: false }),
  running: () => false,
  readWeaponKey: () => null,
  readSwapKey: () => false,
  readReloadKey: () => false,
  readDetonateKey: () => false,
  readMarkKey: () => 0,
  dispose: () => undefined,
});

/** The test level with nothing but one enemy, pacing toward her where she spawns. */
const ONE_ENEMY: LevelDefinition = {
  ...TEST_LEVEL_DEFINITION,
  blocks: [],
  spawn: { x: 0, y: 0, z: 3 },
  enemies: [
    {
      patrol: [
        { x: 0, y: 0, z: -4 },
        { x: 0, y: 0, z: 0 },
      ],
    },
  ],
};

/** `TUNING` with every character's health at `health`. */
const withHealth = (health: number): Tuning => ({
  ...TUNING,
  characters: Object.fromEntries(
    Object.entries(TUNING.characters).map(([id, hers]) => [id, { ...hers, health }]),
  ),
});

/** A game on the fixtures, started, with no stage and nothing drawn. */
function started(forward = 0, level = TEST_LEVEL_DEFINITION) {
  const source = createLocalSource({
    content: { ...TEST_CONTENT, levels: [level] },
    level: level.id,
    tuning: TUNING,
    seed: 3,
    loadout: TEST_HER_FOUR,
  });
  const settings = TEST_CONTENT.camera.settings;
  const mouse = createMouseLook(document.createElement('div'), { camera: settings });
  const follow = createFollowCamera({
    lens: settings,
    mouse,
    blocks: source.setup().level.blocks,
  });
  const happened = vi.fn<(events: readonly GameEvent[]) => void>();
  const aimed = vi.fn<(from: AimTurn | null, to: AimTurn | null) => void>();
  const laser = createBoxLaserPort();
  onTestFinished(() => {
    source.dispose();
    mouse.dispose();
  });

  return {
    source,
    happened,
    aimed,
    start: () =>
      source.start({
        keyboard: keys(forward),
        mouse,
        follow,
        // The boxes stand in for the meshes: no test here cuts anything.
        laser: laser as never,
        stats: null,
        aimed,
        happened,
      }),
  };
}

describe('createLocalSource', () => {
  it('steps the game by her keys, a new state each step, and tells what each caused', () => {
    const { source, happened, aimed, start } = started(1);
    start();
    const first = source.state();

    for (let n = 0; n < 30; n++) {
      source.step();
    }

    expect(source.state()).not.toBe(first);
    const { position } = source.state().player;
    expect(
      Math.hypot(position.x - first.player.position.x, position.z - first.player.position.z),
    ).toBeGreaterThan(0.5);
    expect(happened).toHaveBeenCalledTimes(30);
    expect(aimed).toHaveBeenCalledTimes(30);
  });

  it('is not stepped before it is started', () => {
    expect(() => started().source.step()).toThrow(/once it is started/);
  });

  it('gives its game as a frame of a match of one, as the last step left it', () => {
    const { source, start } = started();
    start();
    source.step();
    const { you, seats } = source.frame(TIMES);

    expect(you).toBe(0);
    expect(seats).toHaveLength(1);
    expect(seats[0]).toMatchObject({ ...TIMES, yours: true, respawned: false });
    expect(seats[0].state).toBe(source.state());
    expect(seats[0].setup).toBe(source.setup());
  });

  it('cuts to her in the one frame after she comes back', () => {
    const { source, happened, start } = started(0, ONE_ENEMY);
    start();
    // One point of health and no drones to look after her: the first hit puts her down.
    source.setTuning(withHealth(1));
    source.setDrones([]);
    const came = () =>
      happened.mock.calls.flatMap(([events]) => events).some(({ kind }) => kind === 'respawned');
    for (let n = 0; n < 60 * 30 && !came(); n++) {
      source.step();
    }

    expect(came()).toBe(true);
    expect(source.tally().deaths).toBe(1);
    expect(source.frame(TIMES).seats[0].respawned).toBe(true);
    expect(source.frame(TIMES).seats[0].respawned).toBe(false);
  });

  it('says how fast time passes: the speed it is set to, within its limits, and whether at all', () => {
    const { source } = started();
    expect(source.pace()).toEqual({ scale: 1, paused: false });

    source.setTimeScale(0.25);
    source.setPaused(true);
    expect(source.pace()).toEqual({ scale: 0.25, paused: true });
    expect(source.paused()).toBe(true);
    source.setPaused(false);
    expect(source.pace().paused).toBe(false);
  });

  it('goes on under new tuning, other drones and another mode, without a step', () => {
    const { source } = started();
    const { health } = TUNING.characters[source.setup().character.id];
    const tuning = withHealth(2 * health);
    source.setTuning(tuning);
    source.setDrones([]);
    source.setEnemyMode('frozen');
    source.setUntouchable(true);

    expect(source.state().vitals.health).toBe(2 * health);
    expect(source.state().drones).toEqual([]);
    expect(source.setup()).toMatchObject({ tuning, drones: [], mode: 'frozen', untouchable: true });
  });

  it('makes its physics world once the engine is in, and none once disposed', async () => {
    const played = started();
    const left = started();
    played.start();
    left.start();
    expect(played.source.physics()).toBeNull();
    left.source.dispose();

    await vi.waitFor(() => expect(played.source.physics()).not.toBeNull());
    expect(left.source.physics()).toBeNull();
  });
});
