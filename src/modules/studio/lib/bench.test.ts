import { describe, expect, it } from 'vitest';
import {
  TEST_CONTENT,
  TEST_DRONE,
  TEST_INTERCEPTOR,
  TEST_MEDIC,
} from '@/modules/game/lib/fixtures';
import {
  LIGHTS_AS_EVER,
  lightingOf,
  QUALITIES,
  qualityOf,
  SHADOWS_AS_EVER,
} from '@/modules/game/lib/quality';
import type { FrameCounts, GpuTime, MeasuredFrame } from '@/modules/game/lib/stats';
import {
  BENCH_BUDGET,
  BENCH_STAGES,
  benchLoadout,
  benchPlan,
  type BenchPlan,
  benchQuality,
  benchSamples,
  benchSquad,
  benchSummary,
  budgetCheck,
  drawnFingerprint,
  percentile,
  spreadOf,
  stageAt,
} from '@/modules/studio/lib/bench';

const NO_COUNTS: FrameCounts = {
  drawCalls: 0,
  shadowDraws: 0,
  triangles: 0,
  geometries: 0,
  textures: 0,
  programs: 0,
  pieces: 0,
  pieceTriangles: 0,
  particles: 0,
  shots: 0,
  lights: 0,
  copies: 0,
};

interface FrameParams {
  /** Which frame, and the steps run by its end: both the frame's number unless given. */
  frame: number;
  step?: number;
  /** Seconds. */
  interval?: number;
  rules?: number;
  views?: number;
  submit?: number;
  work?: number;
  counts?: Partial<FrameCounts>;
  gpuTimes?: GpuTime[];
  /** Its views timed one by one: left out unless given, as a run that times none has it. */
  viewTimes?: Record<string, number>;
}

/** A frame as a run records it: 60 a second, costing nothing, unless told. */
function measured({
  frame,
  step = frame,
  interval = 1 / 60,
  rules = 0,
  views = 0,
  submit = 0,
  work = rules + views + submit,
  counts = {},
  gpuTimes = [],
  viewTimes,
}: FrameParams): MeasuredFrame {
  return {
    ...(viewTimes ? { viewTimes } : {}),
    at: frame / 60,
    interval,
    work,
    steps: 1,
    rules,
    views,
    submit,
    gpu: gpuTimes.at(-1)?.seconds ?? null,
    frame,
    step,
    counts: { ...NO_COUNTS, ...counts },
    gpuTimes,
  };
}

/** A run of two steps a stage: steps 0 and 1 the warm-up, 2 and 3 the patrol, and so on. */
const SHORT: BenchPlan = {
  stages: BENCH_STAGES.map((stage, index) => ({
    stage,
    from: index * 2,
    to: index * 2 + 2,
    mode: 'patrolling',
  })),
  steps: 10,
  marks: [1, 3, 5, 7, 9],
};

describe('benchPlan', () => {
  it('is a minute of five stages, one after the other, in steps of the rules', () => {
    const plan = benchPlan();

    expect(plan.stages.map(({ stage }) => stage)).toEqual([...BENCH_STAGES]);
    expect(plan.stages.map(({ from, to }) => to - from)).toEqual([300, 600, 1200, 900, 600]);
    expect(plan.stages[0].from).toBe(0);
    for (const [index, stage] of plan.stages.entries()) {
      expect(stage.from).toBe(plan.stages[index - 1]?.to ?? 0);
    }
    expect(plan.steps).toBe(3600);
  });

  it('has the enemies fight only while she does', () => {
    expect(benchPlan().stages.map(({ mode }) => mode)).toEqual([
      'patrolling',
      'patrolling',
      'fighting',
      'fighting',
      'patrolling',
    ]);
  });

  it('marks the middle of each stage, where the canvas is saved', () => {
    expect(benchPlan().marks).toEqual([150, 600, 1500, 2550, 3300]);
  });

  it('is shorter at a smaller scale, each stage a second at the least', () => {
    expect(benchPlan(0.25).stages.map(({ from, to }) => to - from)).toEqual([
      60, 180, 300, 240, 180,
    ]);
    expect(benchPlan(0.01).steps).toBe(300);
  });
});

describe('stageAt', () => {
  it('is the stage a step is in: the first before the run, the last after it', () => {
    const plan = benchPlan();

    expect(stageAt(plan, 0).stage).toBe('warmup');
    expect(stageAt(plan, 299).stage).toBe('warmup');
    expect(stageAt(plan, 300).stage).toBe('patrol');
    expect(stageAt(plan, 2099).stage).toBe('firefight');
    expect(stageAt(plan, 2100).stage).toBe('heavy');
    expect(stageAt(plan, 3599).stage).toBe('aftermath');
    expect(stageAt(plan, 9999).stage).toBe('aftermath');
    expect(stageAt(plan, -5).stage).toBe('warmup');
  });
});

describe('benchSquad', () => {
  it('flies every type once, in the content’s order, then the first armed one again', () => {
    const content = { ...TEST_CONTENT, drones: [TEST_MEDIC, TEST_DRONE, TEST_INTERCEPTOR] };

    expect(benchSquad(content)).toEqual([
      TEST_MEDIC.id,
      TEST_DRONE.id,
      TEST_INTERCEPTOR.id,
      TEST_DRONE.id,
    ]);
  });

  it('fills its slots with the one type there is', () => {
    expect(benchSquad(TEST_CONTENT)).toEqual(Array(4).fill(TEST_DRONE.id));
    expect(benchSquad(TEST_CONTENT, 2)).toEqual([TEST_DRONE.id, TEST_DRONE.id]);
  });

  it('fills them with the first type when none carries a weapon', () => {
    const content = { ...TEST_CONTENT, drones: [TEST_MEDIC] };

    expect(benchSquad(content)).toEqual(Array(4).fill(TEST_MEDIC.id));
  });
});

describe('benchLoadout', () => {
  it('is the first character with her whole arsenal on her keys, and the squad', () => {
    const [her] = TEST_CONTENT.characters;

    expect(benchLoadout(TEST_CONTENT)).toEqual({
      character: her.id,
      weapons: her.arsenal.slice(0, 4),
      drones: benchSquad(TEST_CONTENT),
    });
    expect(her.arsenal.length).toBeGreaterThan(her.carries.weapons);
  });
});

describe('benchQuality', () => {
  it('records a tier with no pipeline as it is: none asked for, a frame one draw', () => {
    for (const tier of ['low', 'medium'] as const) {
      const quality = QUALITIES[tier];
      const lighting = lightingOf(quality, false);

      expect(
        benchQuality({ quality, pixelRatio: 2, passes: null, lighting, probes: null }),
      ).toEqual({
        tier,
        renderScale: 1,
        pixelRatio: 2,
        pipeline: 'off',
        passes: null,
        shadows: lighting.sun,
        lights: lighting.lights,
        probes: null,
        lighting: 'tier',
      });
    }
  });

  it('records the shadows and the lights a run was drawn with: none of the first on low', () => {
    const medium = lightingOf(QUALITIES.medium, false);
    const low = lightingOf(QUALITIES.low, false);

    const recorded = benchQuality({
      quality: QUALITIES.medium,
      pixelRatio: 1,
      passes: null,
      lighting: medium,
      probes: null,
    });

    expect(recorded).toMatchObject({ shadows: SHADOWS_AS_EVER, lights: LIGHTS_AS_EVER });
    // Its own copies: the run's record does not change with the game's.
    expect(recorded.shadows).not.toBe(medium.sun);
    expect(recorded.lights).not.toBe(medium.lights);
    expect(
      benchQuality({
        quality: QUALITIES.low,
        pixelRatio: 1,
        passes: null,
        lighting: low,
        probes: null,
      }),
    ).toMatchObject({ shadows: null, lights: QUALITIES.low.lights, lighting: 'tier' });
  });

  it('says so where the renderer drew the shadows and lights a game always had, not the tier’s', () => {
    // A tier that asks for more than a game always had, as three.js's new renderer draws it.
    const asked = {
      ...QUALITIES.medium,
      sun: { mapSize: 4096, fitted: true },
      lights: { size: 8, beams: 2, flames: 2, blasts: 4 },
    };

    expect(
      benchQuality({
        quality: asked,
        pixelRatio: 1,
        passes: null,
        lighting: lightingOf(asked, true),
        probes: null,
      }),
    ).toMatchObject({ shadows: SHADOWS_AS_EVER, lights: LIGHTS_AS_EVER, lighting: 'renderer' });
    expect(
      benchQuality({
        quality: asked,
        pixelRatio: 1,
        passes: null,
        lighting: lightingOf(asked, false),
        probes: null,
      }),
    ).toMatchObject({ shadows: asked.sun, lights: asked.lights, lighting: 'tier' });
  });

  it('records the high tier’s passes as a frame went through them, at the scale it was drawn', () => {
    const passes = ['world', 'copy', 'bloom', 'output'];

    const quality = qualityOf('high', 0.75);
    const recorded = benchQuality({
      quality,
      pixelRatio: 1.5,
      passes,
      lighting: lightingOf(quality, false),
      probes: null,
    });

    expect(recorded).toMatchObject({
      tier: 'high',
      renderScale: 0.75,
      pixelRatio: 1.5,
      pipeline: 'on',
      passes,
      lighting: 'tier',
    });
    // Its own list: the run's record does not change with the game's.
    expect(recorded.passes).not.toBe(passes);
  });

  it('says so where a pipeline was asked for and none ran: three.js’s new renderer has none', () => {
    expect(
      benchQuality({
        quality: QUALITIES.high,
        pixelRatio: 1,
        passes: null,
        lighting: lightingOf(QUALITIES.high, true),
        probes: null,
      }),
    ).toMatchObject({
      tier: 'high',
      pipeline: 'unsupported',
      passes: null,
    });
  });
});

describe('percentile', () => {
  const hundred = Array.from({ length: 100 }, (_, index) => index + 1);

  it('is the value that share of them are at or under, never one made up', () => {
    expect(percentile(hundred, 0.5)).toBe(50);
    expect(percentile(hundred, 0.95)).toBe(95);
    expect(percentile(hundred, 0.99)).toBe(99);
    expect(percentile(hundred, 1)).toBe(100);
    expect(percentile(hundred, 0)).toBe(1);
    expect(percentile([3, 9], 0.95)).toBe(9);
  });

  it('is 0 of nothing', () => {
    expect(percentile([], 0.95)).toBe(0);
  });
});

describe('spreadOf', () => {
  it('says how times are spread, in whatever order they came', () => {
    expect(spreadOf([4, 1, 3, 2])).toEqual({ median: 2, p95: 4, p99: 4, worst: 4, mean: 2.5 });
  });

  it('is all zeros of nothing', () => {
    expect(spreadOf([])).toEqual({ median: 0, p95: 0, p99: 0, worst: 0, mean: 0 });
  });
});

describe('benchSummary', () => {
  /** A frame a step, steps 1 to 10: two a stage. */
  const frames = Array.from({ length: 10 }, (_, index) =>
    measured({ frame: index + 20, step: index + 1 }),
  );

  it('gives each frame to the stage of its last step', () => {
    const summary = benchSummary({ frames, saved: [] }, SHORT);

    expect(summary.stages.map(({ stage, frames: count }) => [stage, count])).toEqual([
      ['warmup', 2],
      ['patrol', 2],
      ['firefight', 2],
      ['heavy', 2],
      ['aftermath', 2],
    ]);
  });

  it('says what was made on a frame of the fight, and on which steps: not in the warm-up', () => {
    const none = { pipelines: 0, shaders: 0 };
    // Steps 1 and 2 are the warm-up's; the frames of steps 5 and 9 made something too.
    const made = frames.map(({ step }) =>
      step === 1
        ? { pipelines: 30, shaders: 60 }
        : step === 5 || step === 9
          ? { pipelines: 1, shaders: step === 9 ? 2 : 0 }
          : none,
    );

    expect(benchSummary({ frames, made, saved: [] }, SHORT).madeLate).toEqual({
      pipelines: 2,
      shaders: 2,
      steps: [5, 9],
    });
    // A run that counted nothing made nothing, as far as it knows.
    expect(benchSummary({ frames, saved: [] }, SHORT).madeLate).toEqual({
      pipelines: 0,
      shaders: 0,
      steps: [],
    });
  });

  it('sums up every stage but the warm-up as the whole run', () => {
    const slowStart = frames.map((frame) =>
      frame.step <= 2 ? { ...frame, interval: 0.2, rules: 0.05 } : frame,
    );
    const { overall, stages } = benchSummary({ frames: slowStart, saved: [] }, SHORT);

    expect(overall.stage).toBe('overall');
    expect(overall.frames).toBe(8);
    expect(overall.interval.worst).toBeCloseTo(1 / 60);
    expect(overall.rules.worst).toBe(0);
    expect(stages[0].interval.worst).toBe(0.2);
    expect(overall.hitches).toEqual({ over25: 0, over50: 0 });
    expect(stages[0].hitches).toEqual({ over25: 2, over50: 2 });
  });

  it('adds the three parts of the loop up as the CPU’s time', () => {
    const costly = frames.map((frame) => ({
      ...frame,
      rules: 0.001,
      views: 0.002,
      submit: 0.003,
      work: 0.0065,
    }));
    const { overall } = benchSummary({ frames: costly, saved: [] }, SHORT);

    expect(overall.cpu.median).toBeCloseTo(0.006);
    expect(overall.rules.median).toBe(0.001);
    expect(overall.views.median).toBe(0.002);
    expect(overall.submit.median).toBe(0.003);
    expect(overall.work.median).toBe(0.0065);
  });

  it('counts the frames that came late, by how late', () => {
    const late = frames.map((frame) =>
      frame.step === 5
        ? { ...frame, interval: 0.03 }
        : frame.step === 9
          ? { ...frame, interval: 0.07 }
          : frame,
    );
    const { overall } = benchSummary({ frames: late, saved: [] }, SHORT);

    expect(overall.hitches).toEqual({ over25: 2, over50: 1 });
  });

  it('counts a frame three refreshes late the same, whichever side of 50 ms its clock put it', () => {
    // Three refreshes of a 60 Hz display are 50 ms, a hundredth of a millisecond to either side.
    const refreshes = frames.map((frame) =>
      frame.step === 5
        ? { ...frame, interval: 0.04999 }
        : frame.step === 9
          ? { ...frame, interval: 0.05001 }
          : frame,
    );
    const { overall } = benchSummary({ frames: refreshes, saved: [] }, SHORT);

    expect(overall.hitches).toEqual({ over25: 2, over50: 0 });
  });

  it('names the longest frame: its own work, or the wait for it, whichever is more', () => {
    // 61 ms to make, begun on time: the next comes 50 ms late on a display of 60 a second.
    const long = frames.map((frame) =>
      frame.step === 5
        ? { ...frame, submit: 0.06, work: 0.061 }
        : frame.step === 6
          ? { ...frame, interval: 0.05 }
          : frame,
    );
    const { overall, stages } = benchSummary({ frames: long, saved: [] }, SHORT);

    expect(overall.interval.worst).toBe(0.05);
    expect(overall.longest).toBe(0.061);
    // Steps 5 and 6 are the firefight's: the patrol's longest is a frame of 60 a second.
    expect(stages[2].longest).toBe(0.061);
    expect(stages[1].longest).toBeCloseTo(1 / 60);

    const waited = frames.map((frame) => (frame.step === 9 ? { ...frame, interval: 0.07 } : frame));

    expect(benchSummary({ frames: waited, saved: [] }, SHORT).overall.longest).toBe(0.07);
  });

  it('leaves the frame after a saved image out of the intervals: reading it back held it up', () => {
    const held = frames.map((frame) =>
      frame.frame === 26 ? { ...frame, interval: 0.3, work: 0.2 } : frame,
    );
    const { overall } = benchSummary({ frames: held, saved: [25] }, SHORT);

    expect(overall.interval.worst).toBeCloseTo(1 / 60);
    expect(overall.hitches).toEqual({ over25: 0, over50: 0 });
    expect(overall.longest).toBeCloseTo(1 / 60);
    // Still one of the run's frames: what it cost and drew is counted.
    expect(overall.frames).toBe(8);
  });

  it('gives each of the GPU’s answers to the frame it is for, however late it came', () => {
    const answered = frames.map((frame) =>
      // Each frame carries the answer for the one three before it.
      frame.frame >= 23
        ? { ...frame, gpuTimes: [{ frame: frame.frame - 3, seconds: (frame.frame - 3) / 1000 }] }
        : frame,
    );
    const { stages, overall } = benchSummary({ frames: answered, saved: [] }, SHORT);

    // Frames 20 to 26 were answered for: the warm-up's two, the patrol's two, and three more.
    expect(stages.map(({ gpuFrames }) => gpuFrames)).toEqual([2, 2, 2, 1, 0]);
    expect(stages[1].gpu?.worst).toBe(0.023);
    expect(stages[4].gpu).toBeNull();
    expect(overall.gpuFrames).toBe(5);
    expect(overall.gpu?.worst).toBe(0.026);
  });

  it('has no GPU time where nothing timed it', () => {
    const { overall, budget } = benchSummary({ frames, saved: [] }, SHORT);

    expect(overall.gpu).toBeNull();
    expect(budget.gpu).toEqual({ limit: BENCH_BUDGET.gpu, value: null, met: null });
  });

  it('counts what was drawn, on average and at the most', () => {
    const drawn = frames.map((frame) => ({
      ...frame,
      counts: { ...frame.counts, drawCalls: frame.step * 10, particles: frame.step === 7 ? 40 : 0 },
    }));
    const { stages, overall } = benchSummary({ frames: drawn, saved: [] }, SHORT);

    expect(stages[1].counts.drawCalls).toEqual({ mean: 35, most: 40 });
    expect(stages[3].counts.particles).toEqual({ mean: 20, most: 40 });
    expect(overall.counts.drawCalls.most).toBe(100);
    expect(overall.counts.lights).toEqual({ mean: 0, most: 0 });
  });

  it('counts the draws into the shadow map apart, stage by stage', () => {
    const drawn = frames.map((frame) => ({
      ...frame,
      counts: { ...frame.counts, drawCalls: 90, shadowDraws: frame.step <= 4 ? 40 : 44 },
    }));
    const { stages, overall } = benchSummary({ frames: drawn, saved: [] }, SHORT);

    expect(stages[1].counts.shadowDraws).toEqual({ mean: 40, most: 40 });
    expect(stages[3].counts.shadowDraws).toEqual({ mean: 44, most: 44 });
    expect(overall.counts.shadowDraws.most).toBe(44);
    expect(benchSamples({ frames: drawn }).shadowDraws).toEqual(
      drawn.map(({ counts }) => counts.shadowDraws),
    );
  });

  it('counts what was drawn as copies of a shape, stage by stage', () => {
    const drawn = frames.map((frame) => ({
      ...frame,
      counts: { ...frame.counts, copies: frame.step <= 4 ? 96 : 96 + frame.step },
    }));
    const { stages, overall } = benchSummary({ frames: drawn, saved: [] }, SHORT);

    expect(stages[1].counts.copies).toEqual({ mean: 96, most: 96 });
    expect(stages[2].counts.copies).toEqual({ mean: 101.5, most: 102 });
    expect(overall.counts.copies.most).toBe(106);
    expect(benchSamples({ frames: drawn }).copies).toEqual(
      drawn.map(({ counts }) => counts.copies),
    );
  });

  it('does not put the copies in the fingerprint: they are among the draw calls and triangles', () => {
    const drawn = frames.map((frame) => ({
      ...frame,
      counts: { ...frame.counts, copies: 96 },
    }));

    expect(benchSummary({ frames: drawn, saved: [] }, SHORT).fingerprint).toBe(
      benchSummary({ frames, saved: [] }, SHORT).fingerprint,
    );
  });

  it('has no time by view where the run timed none', () => {
    const { stages, overall } = benchSummary({ frames, saved: [] }, SHORT);

    expect(overall.viewsBy).toBeNull();
    expect(stages.map((stage) => stage.viewsBy)).toEqual([null, null, null, null, null]);
  });

  it('spreads each view’s time over a stage’s frames, a frame it took none in counted as none', () => {
    const timed = frames.map((frame) =>
      measured({
        frame: frame.frame,
        step: frame.step,
        // The drones in every frame, the shots only in the firefight's second (step 6).
        viewTimes: {
          drones: frame.step * 0.00001,
          ...(frame.step === 6 ? { shots: 0.00004 } : {}),
        },
      }),
    );
    const { stages, overall } = benchSummary({ frames: timed, saved: [] }, SHORT);

    expect(Object.keys(overall.viewsBy ?? {})).toEqual(['drones', 'shots']);
    expect(stages[2].viewsBy?.drones.median).toBeCloseTo(0.00005, 12);
    expect(stages[2].viewsBy?.drones.p95).toBeCloseTo(0.00006, 12);
    expect(stages[2].viewsBy?.shots.mean).toBeCloseTo(0.00002, 12);
    expect(stages[2].viewsBy?.shots.worst).toBeCloseTo(0.00004, 12);
    // The patrol timed its drones and never drew a shot: it names only what it timed.
    expect(Object.keys(stages[1].viewsBy ?? {})).toEqual(['drones']);
    // Eight frames after the warm-up, one of them with shots.
    expect(overall.viewsBy?.shots.mean).toBeCloseTo(0.000005, 12);
    expect(overall.viewsBy?.shots.median).toBe(0);
  });

  it('is all zeros for a stage no frame was drawn in', () => {
    const { stages } = benchSummary({ frames: frames.slice(0, 4), saved: [] }, SHORT);

    expect(stages[4].frames).toBe(0);
    expect(stages[4].interval.p95).toBe(0);
    expect(stages[4].counts.drawCalls).toEqual({ mean: 0, most: 0 });
  });
});

describe('budgetCheck', () => {
  /** The whole run, every frame costing as told. */
  function overallOf(frame: Partial<FrameParams>) {
    const frames = Array.from({ length: 10 }, (_, index) =>
      measured({ ...frame, frame: index, step: index + 1 }),
    );

    return benchSummary({ frames, saved: [] }, SHORT).overall;
  }

  it('is met by a run inside every limit', () => {
    const check = budgetCheck(
      overallOf({
        rules: 0.001,
        views: 0.002,
        submit: 0.003,
        gpuTimes: [{ frame: 5, seconds: 0.004 }],
      }),
    );

    expect(check.interval.met).toBe(true);
    expect(check.cpu).toEqual({ limit: 0.008, value: expect.closeTo(0.006), met: true });
    expect(check.gpu.met).toBe(true);
    expect(check.longest.met).toBe(true);
  });

  it('is not by one over a limit', () => {
    const check = budgetCheck(
      overallOf({ interval: 0.06, rules: 0.004, views: 0.004, submit: 0.004 }),
    );

    expect(check.interval.met).toBe(false);
    expect(check.cpu.met).toBe(false);
    expect(check.longest.met).toBe(false);
  });

  it('holds a frame that took long to make against the longest frame, though none came late', () => {
    const frames = Array.from({ length: 10 }, (_, index) =>
      measured({ frame: index, step: index + 1, work: index === 6 ? 0.061 : 0.002 }),
    );
    const check = budgetCheck(benchSummary({ frames, saved: [] }, SHORT).overall);

    expect(check.interval.met).toBe(true);
    expect(check.longest).toEqual({ limit: 0.05, value: 0.061, met: false });
  });

  it('lets a time be two ticks of a page’s clock over', () => {
    expect(budgetCheck(overallOf({ interval: 1 / 60 + 0.0001 })).interval.met).toBe(true);
    expect(budgetCheck(overallOf({ interval: 1 / 60 + 0.0004 })).interval.met).toBe(false);
  });
});

describe('drawnFingerprint', () => {
  const drawn = [
    { step: 1, counts: { ...NO_COUNTS, drawCalls: 120, triangles: 90000, lights: 1 } },
    { step: 2, counts: { ...NO_COUNTS, drawCalls: 121, triangles: 90400, particles: 12 } },
  ];

  it('is eight hex digits, the same for the same frames', () => {
    expect(drawnFingerprint(drawn)).toMatch(/^[0-9a-f]{8}$/);
    expect(drawnFingerprint(drawn.map((frame) => ({ ...frame })))).toBe(drawnFingerprint(drawn));
  });

  it('is another once a frame drew anything else', () => {
    for (const key of [
      'drawCalls',
      'triangles',
      'particles',
      'shots',
      'pieces',
      'lights',
    ] as const) {
      const other = [drawn[0], { ...drawn[1], counts: { ...drawn[1].counts, [key]: 7 } }];

      expect(drawnFingerprint(other), key).not.toBe(drawnFingerprint(drawn));
    }
    expect(drawnFingerprint([drawn[0], { ...drawn[1], step: 3 }])).not.toBe(
      drawnFingerprint(drawn),
    );
    expect(drawnFingerprint(drawn.slice(0, 1))).not.toBe(drawnFingerprint(drawn));
  });

  it('does not read the shadow map’s draws apart: they are among the draw calls', () => {
    const counted = drawn.map((frame) => ({
      ...frame,
      counts: { ...frame.counts, shadowDraws: 48 },
    }));

    // A run from before they were counted has the fingerprint it always had.
    expect(drawnFingerprint(counted)).toBe(drawnFingerprint(drawn));
  });

  it('does not read what the GPU holds, which a browser may put there a frame late', () => {
    const held = drawn.map((frame) => ({
      ...frame,
      counts: { ...frame.counts, geometries: 300, textures: 80, programs: 40 },
    }));

    expect(drawnFingerprint(held)).toBe(drawnFingerprint(drawn));
  });

  it('is the run’s after the warm-up, whatever its frames cost', () => {
    const frames = Array.from({ length: 10 }, (_, index) =>
      measured({ frame: index, step: index + 1, counts: { drawCalls: 100 + index } }),
    );
    const slower = frames.map((frame) => ({ ...frame, interval: 0.03, rules: 0.004 }));
    const warmedOtherwise = frames.map((frame) =>
      frame.step <= 2 ? { ...frame, counts: { ...frame.counts, drawCalls: 5 } } : frame,
    );
    const first = benchSummary({ frames, saved: [] }, SHORT).fingerprint;

    expect(benchSummary({ frames: slower, saved: [] }, SHORT).fingerprint).toBe(first);
    expect(benchSummary({ frames: warmedOtherwise, saved: [] }, SHORT).fingerprint).toBe(first);
    expect(first).toBe(drawnFingerprint(frames.slice(2)));
  });
});

describe('benchSamples', () => {
  it('is the frames a column a number, times in ms to the microsecond', () => {
    const samples = benchSamples({
      frames: [
        measured({
          frame: 4,
          step: 1,
          interval: 0.0166667,
          rules: 0.0002004,
          views: 0.0021,
          submit: 0.0016,
          work: 0.004,
          counts: {
            drawCalls: 140,
            shadowDraws: 60,
            triangles: 80000,
            particles: 3,
            shots: 2,
            pieces: 1,
            lights: 1,
            copies: 36,
          },
        }),
        measured({ frame: 5, step: 2, gpuTimes: [{ frame: 4, seconds: 0.0052349 }] }),
      ],
    });

    expect(samples).toEqual({
      step: [1, 2],
      interval: [16.667, 16.667],
      work: [4, 0],
      rules: [0.2, 0],
      views: [2.1, 0],
      submit: [1.6, 0],
      gpu: [5.235, null],
      drawCalls: [140, 0],
      shadowDraws: [60, 0],
      triangles: [80000, 0],
      particles: [3, 0],
      shots: [2, 0],
      pieces: [1, 0],
      lights: [1, 0],
      copies: [36, 0],
      pipelines: [0, 0],
      shaders: [0, 0],
    });
  });

  it('says what each frame made for the GPU to draw with, where the run counted it', () => {
    const samples = benchSamples({
      frames: [measured({ frame: 4, step: 1 }), measured({ frame: 5, step: 2 })],
      made: [
        { pipelines: 2, shaders: 4 },
        { pipelines: 0, shaders: 0 },
      ],
    });

    expect(samples.pipelines).toEqual([2, 0]);
    expect(samples.shaders).toEqual([4, 0]);
  });
});
