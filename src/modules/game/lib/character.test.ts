import { describe, expect, it } from 'vitest';
import {
  blendToward,
  clipLabel,
  easeToward,
  GAIT,
  gaitOf,
  liftedAir,
  jumpPhases,
  castClips,
  CLIP_FILES,
  clipFileUse,
  jumpShows,
  jumpTime,
  mapClips,
  namedClips,
  pickClip,
  SETTLED,
  slotClips,
  sortClips,
  stayInPlace,
} from '@/modules/game/lib/character';

/** A velocity of `speed` m/s, `toward` radians round from where she faces (0 ahead, π behind). */
const moving = (speed: number, toward = 0) => ({
  x: speed * Math.sin(toward),
  y: 0,
  z: speed * Math.cos(toward),
});

describe('gaitOf', () => {
  const tuning = { runFrom: 3.5, stride: 1.4, runStride: 2.8, backStride: 1.2 };
  const base = {
    facing: 0,
    grounded: true,
    alive: true,
    cycles: { walk: 1, run: 0.7, back: 0.9 },
    tuning,
    jumpSpeed: 8,
  };

  it('stands still when not moving, or barely', () => {
    expect(gaitOf({ ...base, velocity: moving(0) })).toEqual({ moving: null, rate: 0, air: null });
    expect(gaitOf({ ...base, velocity: moving(GAIT.walkingSpeed / 2) }).moving).toBeNull();
  });

  it('walks below the running speed, the clip paced so the feet keep up', () => {
    // 2.1 m/s over a 1.4 m stride is 1.5 loops a second; a 1 s clip plays 1 a second at rate 1.
    expect(gaitOf({ ...base, velocity: moving(2.1) })).toEqual({
      moving: 'walk',
      rate: expect.closeTo(1.5),
      air: null,
    });
  });

  it('runs from the running speed, paced by the run’s own stride', () => {
    // 5.6 m/s over 2.8 m is 2 loops a second; a 0.7 s clip plays 1.43 a second at rate 1.
    expect(gaitOf({ ...base, velocity: moving(5.6) })).toEqual({
      moving: 'run',
      rate: expect.closeTo(1.4),
      air: null,
    });
    expect(gaitOf({ ...base, velocity: moving(3.5) }).moving).toBe('run');
  });

  it('walks backward when moving away from where she faces, at any speed', () => {
    expect(gaitOf({ ...base, velocity: moving(3.6, Math.PI) }).moving).toBe('back');
    // Back and to one side, as S with Q or E.
    expect(gaitOf({ ...base, velocity: moving(3, Math.PI * 0.75) }).moving).toBe('back');
    // Straight sideways is not backward.
    expect(gaitOf({ ...base, velocity: moving(3, Math.PI / 2) }).moving).toBe('walk');
  });

  it('reads backward against where she faces, not against the world', () => {
    const facingAway = { ...base, facing: Math.PI };

    expect(gaitOf({ ...facingAway, velocity: moving(3) }).moving).toBe('back');
    expect(gaitOf({ ...facingAway, velocity: moving(3, Math.PI) }).moving).toBe('walk');
  });

  it('walks for a clip the model lacks', () => {
    const walkOnly = { ...base, cycles: { walk: 1, run: null, back: null } };

    expect(gaitOf({ ...walkOnly, velocity: moving(6) }).moving).toBe('walk');
    expect(gaitOf({ ...walkOnly, velocity: moving(3, Math.PI) }).moving).toBe('walk');
  });

  it('keeps every clip within its playing limits', () => {
    const short = { ...base, cycles: { ...base.cycles, walk: 0.1 } };

    expect(gaitOf({ ...short, velocity: moving(0.6) }).rate).toBe(GAIT.minRate);
    expect(gaitOf({ ...base, velocity: moving(40) }).rate).toBe(GAIT.maxRate);
  });

  it('is in the air while not on the ground: 0 leaving it, 0.5 at the top, 1 coming down', () => {
    const air = (y: number) => gaitOf({ ...base, grounded: false, velocity: { x: 0, y, z: 0 } });

    expect(air(8).air).toBe(0);
    expect(air(0).air).toBe(0.5);
    expect(air(-8).air).toBe(1);
    // Falling further than she rose: still coming down.
    expect(air(-30).air).toBe(1);
    expect(air(2).air).toBeCloseTo(0.375);
  });

  it('stays near the start of the jump while her drones lift her: she stands on them', () => {
    const lifted = (rising: number) => liftedAir({ rising, liftSpeed: 7 });
    const alone = (y: number) =>
      gaitOf({ ...base, grounded: false, velocity: { x: 0, y, z: 0 } }).air ?? 1;

    // As they take her, and all the way up: never as far as the jump itself would have her.
    expect(lifted(7)).toBe(0);
    expect(lifted(3.5)).toBeCloseTo(GAIT.liftAir / 2);
    expect(lifted(0)).toBe(GAIT.liftAir);
    for (const rising of [7, 5, 3.5, 2, 0.5, 0]) {
      expect(lifted(rising)).toBeLessThanOrEqual(alone(rising));
    }
    // Well short of the top of a jump, where her legs are tucked up.
    expect(GAIT.liftAir).toBeLessThan(0.25);
    // Faster than it left, or falling: within the same bounds.
    expect(lifted(9)).toBe(0);
    expect(lifted(-3)).toBe(GAIT.liftAir);
  });

  it('holds the stride in the air, and remembers how she was moving', () => {
    expect(gaitOf({ ...base, grounded: false, velocity: moving(5) })).toEqual({
      moving: 'run',
      rate: 0,
      air: 0.5,
    });
  });

  it('stands while down, even in the air', () => {
    expect(gaitOf({ ...base, alive: false, velocity: moving(5) }).moving).toBeNull();
    expect(gaitOf({ ...base, alive: false, grounded: false, velocity: moving(5) }).air).toBeNull();
  });
});

describe('jumpPhases', () => {
  // Hips height over a jump: stand, crouch, spring up, come down, crouch to land, stand.
  const times = [0, 0.25, 0.5, 0.6, 0.8, 1, 1.1, 1.3, 1.6, 1.9];
  const heights = [90, 64, 90, 120, 140, 117, 87, 64, 86, 90];

  it('takes off when the hips are back at standing height, lands when they drop to it again', () => {
    expect(jumpPhases({ times, heights })).toEqual({ takeoff: 0.5, landing: 1.1, duration: 1.9 });
  });

  it('is no jump if the hips never rise clearly above standing', () => {
    expect(jumpPhases({ times: [0, 0.5, 1], heights: [90, 91, 90] })).toBeNull();
    expect(jumpPhases({ times: [0, 1], heights: [90, 140] })).toBeNull();
  });

  it('takes off from the start with no crouch, and lands at the end if it never comes down', () => {
    expect(jumpPhases({ times: [0, 0.5, 1], heights: [90, 140, 100] })).toEqual({
      takeoff: 0,
      landing: 1,
      duration: 1,
    });
  });
});

describe('jumpTime and jumpShows', () => {
  const phases = { takeoff: 0.5, landing: 1.1, duration: 1.9 };

  it('in the air, holds the clip between takeoff and landing, as far through as the jump', () => {
    expect(jumpTime({ phases, air: 0, sinceLanding: 0 })).toBe(0.5);
    expect(jumpTime({ phases, air: 0.5, sinceLanding: 0 })).toBeCloseTo(0.8);
    expect(jumpTime({ phases, air: 1, sinceLanding: 0 })).toBeCloseTo(1.1);
    expect(jumpShows({ phases, air: 0.3, sinceLanding: 0, moving: true })).toBe(1);
  });

  it('after landing, plays the landing through to the end of the clip, standing still', () => {
    expect(jumpTime({ phases, air: null, sinceLanding: 0.3 })).toBeCloseTo(1.4);
    expect(jumpShows({ phases, air: null, sinceLanding: 0.3, moving: false })).toBe(1);
    expect(jumpShows({ phases, air: null, sinceLanding: 0.9, moving: false })).toBe(0);
    expect(jumpTime({ phases, air: null, sinceLanding: 5 })).toBe(1.9);
  });

  it('gives way to the walk at once when she lands moving', () => {
    expect(jumpShows({ phases, air: null, sinceLanding: 0, moving: true })).toBe(0);
  });

  it('never shows before the first jump', () => {
    expect(jumpShows({ phases, air: null, sinceLanding: Infinity, moving: false })).toBe(0);
  });
});

describe('stayInPlace', () => {
  const close = (values: number[]) => values.map((value) => expect.closeTo(value));

  it('takes out what a clip travels, so it ends where it began', () => {
    // A walk backward recorded across the floor: a metre back in a second, at a steady pace.
    const still = stayInPlace({ times: [0, 0.25, 0.5, 0.75, 1], values: [0, -25, -50, -75, -100] });

    expect(still).toEqual(close([0, 0, 0, 0, 0]));
  });

  it('keeps the sway within the stride', () => {
    // Half a metre of travel, with the hips ahead of it at one key and behind it at the next.
    const still = stayInPlace({ times: [0, 0.25, 0.5, 0.75, 1], values: [4, 18.5, 29, 39.5, 54] });

    expect(still).toEqual(close([4, 6, 4, 2, 4]));
  });

  it('leaves a clip recorded on the spot as it was', () => {
    const values = [3, 5, 3, 1, 3];

    expect(stayInPlace({ times: [0, 0.25, 0.5, 0.75, 1], values })).toEqual(values);
  });

  it('spreads the travel by time, not by key, and from wherever the keys start', () => {
    const still = stayInPlace({ times: [0.5, 0.6, 1.5], values: [10, 11, 20] });

    expect(still).toEqual(close([10, 10, 10]));
  });

  it('copes with one key, none, and keys all at one moment', () => {
    expect(stayInPlace({ times: [0], values: [7] })).toEqual([7]);
    expect(stayInPlace({ times: [], values: [] })).toEqual([]);
    expect(stayInPlace({ times: [1, 1], values: [2, 9] })).toEqual([2, 9]);
  });
});

describe('pickClip', () => {
  // The clips of a Meshy "All Added" download, in its order.
  const meshy = [
    'Running',
    'Walking',
    'Dead',
    'Groovy_Walk',
    'Hip_Hop_Dance_3',
    'Idle',
    'Regular_Jump',
    'Walk_Backward',
  ];

  it('takes the plainest name first, whatever the order', () => {
    expect(pickClip(meshy, [/^walk(ing)?$/i, /^run(ning)?$/i, /walk|run|jog/i])).toBe(1);
    expect(pickClip(['Groovy_Walk', 'Walking'], [/^walk(ing)?$/i, /walk/i])).toBe(1);
  });

  it('falls back to looser names, then to nothing', () => {
    expect(pickClip(meshy, [/^jump(ing)?$/i, /jump|leap/i])).toBe(6);
    expect(pickClip(['Hip_Hop_Dance_3', 'Dead'], [/^jump(ing)?$/i, /jump|leap/i])).toBeNull();
    expect(pickClip([], [/idle/i])).toBeNull();
  });
});

/** A clip as far as these tests care: its name. */
interface NamedClip {
  name: string;
}

/** What plays what among clips called `names`, as their names: a model's own file. */
function castNames(names: string[]) {
  const cast = castClips(sortClips(names.map((name) => ({ name }))));
  const named = <Part extends string>(clips: Record<Part, NamedClip | null>) =>
    Object.fromEntries(
      Object.entries<NamedClip | null>(clips).map(([part, clip]) => [part, clip?.name ?? null]),
    );

  return { parts: named(cast.parts), aimed: named(cast.aimed) };
}

describe('sortClips and castClips', () => {
  // The player's file with its weapon clips, as Meshy names them, in its order.
  const armed = [
    'Running',
    'Walking',
    'Idle_11',
    'Regular_Jump',
    'Run_and_Shoot',
    'Walk_Backward_While_Shooting_inplace',
    'Walking_Woman',
  ];

  it('gives each part its clip, and the run another one for when the weapon is up', () => {
    const cast = castNames(armed);

    expect(cast.parts).toEqual({
      idle: 'Idle_11',
      walk: 'Walking',
      run: 'Running',
      back: 'Walk_Backward_While_Shooting_inplace',
      jump: 'Regular_Jump',
      death: null,
      throw: null,
    });
    // Her only walk backward was made shooting: it plays weapon up or not, as the part's own.
    expect(cast.aimed).toEqual({ idle: null, walk: null, run: 'Run_and_Shoot', back: null });
  });

  it('keeps a clip made with the weapon up for when it is, whatever order they come in', () => {
    const cast = castNames([
      'Run_and_Shoot',
      'Running',
      'Walk_Backward_While_Shooting',
      'Walk_Backward',
      'Idle_Aiming',
      'Idle',
      'Rifle_Walk',
      'Walking',
    ]);

    expect(cast.parts).toMatchObject({
      run: 'Running',
      back: 'Walk_Backward',
      idle: 'Idle',
      walk: 'Walking',
    });
    expect(cast.aimed).toEqual({
      idle: 'Idle_Aiming',
      walk: 'Rifle_Walk',
      run: 'Run_and_Shoot',
      back: 'Walk_Backward_While_Shooting',
    });
  });

  it('plays a part with a clip made weapon up when the model has no other', () => {
    const cast = castNames(['Run_and_Shoot', 'Firing_Rifle_Idle', 'Jump_and_Shoot']);

    expect(cast.parts).toMatchObject({
      run: 'Run_and_Shoot',
      idle: 'Firing_Rifle_Idle',
      jump: 'Jump_and_Shoot',
      walk: null,
    });
    expect(cast.aimed).toEqual({ idle: null, walk: null, run: null, back: null });
  });

  it('reads "fire" and "aim" as words, not as part of another', () => {
    const cast = castNames(['Campfire_Idle', 'Claiming_Walk', 'Idle', 'Walking']);

    expect(cast.parts).toMatchObject({ idle: 'Idle', walk: 'Walking' });
    expect(cast.aimed).toEqual({ idle: null, walk: null, run: null, back: null });
  });

  it('gives a model with no clips nothing', () => {
    expect(sortClips([])).toEqual({ down: {}, up: {} });
    expect(castNames([])).toEqual({
      parts: {
        idle: null,
        walk: null,
        run: null,
        back: null,
        jump: null,
        death: null,
        throw: null,
      },
      aimed: { idle: null, walk: null, run: null, back: null },
    });
  });
});

describe('clipFileUse', () => {
  it("reads what a clip is for in its file's name", () => {
    expect(clipFileUse('run')).toEqual({ part: 'run', up: false });
    expect(clipFileUse('death')).toEqual({ part: 'death', up: false });
    expect(clipFileUse('aim-run')).toEqual({ part: 'run', up: true });
    expect(clipFileUse('Aim-Back')).toEqual({ part: 'back', up: true });
  });

  it('knows every name in CLIP_FILES, and no other', () => {
    expect(CLIP_FILES).toEqual([
      'idle',
      'walk',
      'run',
      'back',
      'jump',
      'death',
      'throw',
      'aim-idle',
      'aim-walk',
      'aim-run',
      'aim-back',
    ]);
    expect(CLIP_FILES.map((name) => clipFileUse(name) !== null)).not.toContain(false);
    // Nobody jumps, dies or throws with a clip of its own for the weapon; a dance is not a part.
    for (const name of ['aim-jump', 'aim-death', 'aim-throw', 'dance', 'running', 'aim-', '']) {
      expect(clipFileUse(name)).toBeNull();
    }
  });
});

describe('slotClips', () => {
  it('sorts the clips of files by their names, and leaves out those it plays nothing by', () => {
    expect(
      slotClips({ run: 'a', 'aim-run': 'b', death: 'c', dance: 'd', 'aim-jump': 'e' }),
    ).toEqual({ down: { run: 'a', death: 'c' }, up: { run: 'b' } });
  });

  it('lets a file win over a clip of the model for the same part and the same weapon', () => {
    // The model has a run, and a walk backward only made shooting; files add a plain one, and a
    // run made shooting.
    const own = sortClips(
      ['Running', 'Walk_Backward_While_Shooting', 'Run_and_Shoot'].map((name) => ({ name })),
    );
    const given = slotClips({ back: { name: 'back' }, 'aim-run': { name: 'aim-run' } });
    const cast = castClips({
      down: { ...own.down, ...given.down },
      up: { ...own.up, ...given.up },
    });

    expect(cast.parts.run?.name).toBe('Running');
    expect(cast.aimed.run?.name).toBe('aim-run');
    // The plain file takes the part, and the model's shooting one is now for the weapon up.
    expect(cast.parts.back?.name).toBe('back');
    expect(cast.aimed.back?.name).toBe('Walk_Backward_While_Shooting');
  });
});

describe('easeToward', () => {
  it('moves toward the target without passing it, and stays put with no time', () => {
    const eased = easeToward({ current: 0, target: 1, frameTime: 0.016, seconds: 0.1 });

    expect(eased).toBeGreaterThan(0);
    expect(eased).toBeLessThan(1);
    expect(easeToward({ current: 0.3, target: 1, frameTime: 0, seconds: 0.1 })).toBeCloseTo(0.3);
  });

  it('gets the same place in one long frame as in many short ones', () => {
    let stepped = 0;
    for (let frame = 0; frame < 10; frame += 1) {
      stepped = easeToward({ current: stepped, target: 1, frameTime: 0.01, seconds: 0.2 });
    }

    expect(stepped).toBeCloseTo(
      easeToward({ current: 0, target: 1, frameTime: 0.1, seconds: 0.2 }),
    );
  });
});

describe('blendToward', () => {
  it('eases as easeToward does while it is far from where it is going', () => {
    const blend = { current: 1, target: 0, frameTime: 0.016, seconds: 0.15 };

    expect(blendToward(blend)).toBe(easeToward(blend));
  });

  it('is there once it is as good as there, going down or coming up', () => {
    const near = SETTLED / 2;

    expect(blendToward({ current: near, target: 0, frameTime: 0.016, seconds: 0.15 })).toBe(0);
    expect(blendToward({ current: 1 - near, target: 1, frameTime: 0.016, seconds: 0.15 })).toBe(1);
  });

  it('reaches its target in a few seconds of frames, where easing alone never does', () => {
    let blended = 1;
    let eased = 1;
    for (let frame = 0; frame < 180; frame += 1) {
      blended = blendToward({ current: blended, target: 0, frameTime: 1 / 60, seconds: 0.15 });
      eased = easeToward({ current: eased, target: 0, frameTime: 1 / 60, seconds: 0.15 });
    }

    expect(blended).toBe(0);
    expect(eased).toBeGreaterThan(0);
  });

  it('stays where it is once there', () => {
    expect(blendToward({ current: 1, target: 1, frameTime: 0.016, seconds: 0.15 })).toBe(1);
    expect(blendToward({ current: 0, target: 0, frameTime: 0.016, seconds: 0.15 })).toBe(0);
  });
});

describe('clipLabel', () => {
  it('reads a clip name as words', () => {
    expect(clipLabel('Fall_Dead_from_Abdominal_Injury')).toBe('Fall Dead from Abdominal Injury');
    expect(clipLabel('Idle')).toBe('Idle');
  });
});

describe('mapClips', () => {
  it("names what each of a model's clips plays, the weapon-up ones as aim-", () => {
    const names = [
      'Running',
      'Walking',
      'Walking_Woman',
      'Idle_11',
      'Regular_Jump',
      'Run_and_Shoot',
      'Walk_Backward_While_Shooting_inplace',
    ];

    expect(mapClips(names)).toEqual({
      idle: 'Idle_11',
      walk: 'Walking',
      run: 'Running',
      jump: 'Regular_Jump',
      'aim-run': 'Run_and_Shoot',
      'aim-back': 'Walk_Backward_While_Shooting_inplace',
    });
  });

  it('leaves out what a model has no clip for', () => {
    expect(mapClips(['Dance', 'Walking'])).toEqual({ walk: 'Walking' });
    expect(mapClips([])).toEqual({});
  });
});

describe('namedClips', () => {
  it("gives a model's clips under the names a map gives them, as files of their own are", () => {
    const clips = [{ name: 'Walking' }, { name: 'Sprint' }];

    expect(namedClips(clips, { walk: 'Walking', run: 'Sprint', idle: 'Gone' })).toEqual({
      walk: clips[0],
      run: clips[1],
    });
  });

  it('lets a map undo a guess the names got wrong', () => {
    const clips = [{ name: 'Walking' }, { name: 'Walking_Woman' }];
    const { parts } = castClips(slotClips(namedClips(clips, { walk: 'Walking_Woman' })));

    expect(parts.walk).toBe(clips[1]);
  });
});
