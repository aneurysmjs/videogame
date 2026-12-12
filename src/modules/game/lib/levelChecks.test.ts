import { describe, expect, it } from 'vitest';
import { TEST_LEVEL } from '@/modules/game/lib/fixtures';
import { at, block, type Block, type Level, pillar, type Vec3 } from '@/modules/game/lib/level';
import { type LevelCheck, type LevelProblem, validateLevel } from '@/modules/game/lib/levelChecks';

/** Which rules `problems` break, each once, in order. */
function checksOf(problems: readonly LevelProblem[]): LevelCheck[] {
  return [...new Set(problems.map(({ check }) => check))];
}

/** The problems with `level` that break `check`. */
function breaking(level: Level, check: LevelCheck): LevelProblem[] {
  return validateLevel(level).filter((problem) => problem.check === check);
}

/** The test level with `blocks` added. */
function withBlocks(...blocks: Block[]): Level {
  return { ...TEST_LEVEL, blocks: [...TEST_LEVEL.blocks, ...blocks] };
}

/** The test level with block `index` changed. */
function withBlock(index: number, change: (block: Block) => Block): Level {
  return {
    ...TEST_LEVEL,
    blocks: TEST_LEVEL.blocks.map((each, at) => (at === index ? change(each) : each)),
  };
}

/** A wall of the test level's kind, from one corner on the floor to the other. */
function wallFrom(from: Vec3, to: Vec3): Block {
  return {
    min: { x: from.x, y: 0, z: from.z },
    max: { x: to.x, y: 2.6, z: to.z },
    kind: 'wall',
    color: '#000',
  };
}

describe('validateLevel', () => {
  it('finds nothing wrong with a level that keeps every rule', () => {
    expect(validateLevel(TEST_LEVEL)).toEqual([]);
  });

  it('finds a patrol that runs into a block, and says where', () => {
    // Pillar 4 stands at (6, 0), two wide: the patrol meets it, grown by half a body, both ways.
    const level = {
      ...TEST_LEVEL,
      enemies: [...TEST_LEVEL.enemies, { patrol: [at(3, 0), at(9, 0)] }],
    };
    const [there, back] = breaking(level, 'patrol');

    expect(there).toMatchObject({ patrols: [2], blocks: [4] });
    expect(there.points[0].x).toBeCloseTo(5 - 0.55);
    expect(there.message).toMatch(/Patrol 2: its way from point 0 runs into pillar 4 \(at 6, 0\)/);
    expect(back.points[0].x).toBeCloseTo(7 + 0.55);
  });

  it('finds a patrol point off the floor', () => {
    const level = { ...TEST_LEVEL, enemies: [{ patrol: [at(-3, -3), at(9.5, -3)] }] };

    expect(breaking(level, 'patrol')).toEqual([
      expect.objectContaining({ patrols: [0], points: [at(9.5, -3)] }),
    ]);
  });

  it('finds an enemy that starts on top of the player', () => {
    const level = { ...TEST_LEVEL, enemies: [{ patrol: [at(1, 6), at(1, 9)] }] };

    expect(checksOf(validateLevel(level))).toEqual(['start']);
    expect(breaking(level, 'start')[0]).toMatchObject({ patrols: [0], points: [at(1, 6)] });
  });

  it('finds a wall that hides nobody, a pillar off the floor and a barricade too tall to shoot over', () => {
    // Block 5 is a wall, 0 a pillar, 7 the barricade.
    const low = withBlock(5, (wall) => ({ ...wall, max: { ...wall.max, y: 1.2 } }));
    const floating = withBlock(0, (each) => ({
      ...each,
      min: { ...each.min, y: 0.5 },
      max: { ...each.max, y: 3.5 },
    }));
    const tall = withBlock(7, (barricade) => ({ ...barricade, max: { ...barricade.max, y: 1.5 } }));

    expect(breaking(low, 'cover')).toEqual([expect.objectContaining({ blocks: [5] })]);
    expect(breaking(floating, 'cover')).toEqual([expect.objectContaining({ blocks: [0] })]);
    expect(breaking(tall, 'cover')).toEqual([expect.objectContaining({ blocks: [7] })]);
    expect(breaking(tall, 'cover')[0].message).toMatch(/barricade 7 .* is not shot over/);
  });

  it('finds a level with nowhere to hide, and one where cover is all at one end', () => {
    const bare = {
      ...TEST_LEVEL,
      blocks: TEST_LEVEL.blocks.filter((each) => each.max.y < 2),
    };
    const lopsided = { ...TEST_LEVEL, blocks: [pillar(-6, -6)] };

    expect(breaking(bare, 'hiding')[0].message).toMatch(/nowhere to hide/);
    const problems = breaking(lopsided, 'hiding');
    // The farthest corner is beyond what enemies fight from; most of the floor a long run.
    expect(problems.map(({ message }) => message)).toEqual([
      expect.stringMatching(/places are 12 or more/),
      expect.stringMatching(/Half the floor/),
      expect.stringMatching(/A tenth of the floor/),
    ]);
    expect(problems[0].points).toContainEqual(at(9, 9));
  });

  it('finds floor closed off from the spawn, and a spawn inside a block', () => {
    // Two walls from the edges round the corner past (6, 6): an enemy could stand in there, and
    // nobody could walk in.
    const closed = withBlocks(wallFrom(at(3, 3), at(10, 3.8)), wallFrom(at(3, 3), at(3.8, 10)));
    const [problem] = breaking(closed, 'reach');

    expect(problem.points.length).toBeGreaterThan(0);
    expect(problem.points.every(({ x, z }) => x > 3.8 && z > 3.8)).toBe(true);

    const buried = { ...TEST_LEVEL, spawn: at(6, 0) };
    expect(breaking(buried, 'reach')).toEqual([
      expect.objectContaining({ points: [at(6, 0)], message: expect.stringMatching(/spawn/) }),
    ]);
  });

  it('finds two blocks too close to walk between, and a block too close to the edge', () => {
    // Pillar 4 stands at (6, 0): one a unit from it, past it on x, is also a unit from the edge.
    const level = withBlocks(block({ x: 2, z: 8.5, width: 1, depth: 1, height: 3, color: '#000' }));
    const problems = breaking(level, 'room');

    // 2 to 2.5 against the pillar at (6, 6)'s 5..7: far apart; but 9 to 10 is a gap of 1 to the edge.
    expect(problems).toEqual([expect.objectContaining({ blocks: [9] })]);
    expect(problems[0].message).toMatch(/to the edge of the map/);

    const pair = withBlocks(pillar(6, 3));
    // 1 to 2 from pillar 4 at (6, 0) on z, and from pillar 3 at (6, 6).
    expect(breaking(pair, 'room').map(({ blocks }) => blocks)).toEqual([
      [3, 9],
      [4, 9],
    ]);
  });

  it('lets blocks touch, and stand against the edge: neither leaves a gap', () => {
    const touching = withBlocks(pillar(6, 2), wallFrom(at(7, -2), at(10, -1)));

    expect(breaking(touching, 'room')).toEqual([]);
  });
});
