// What the laser's cut costs, and what it leaves, measured on the shipped models: the numbers of
// the slicer's review and plan, from one command:
//
//   pnpm bench:cuts        (or: node scripts/bench-cuts.mts [--seed <n>])
//
// It cuts enemy-type-1's body, posed as the game poses one, at random but seeded places, and
// times a cut and each of its stages, cuts in a row, rays and posing, and the split alone on
// spheres from 2,400 to 160,000 triangles. Then what cuts leave: separate lumps and open pieces
// in every shipped character, the test shapes cut again and again and the three the slicer gets
// wrong (src/modules/game/engine/testShapes.ts), and open edges in every weapon's model cut
// across. The work is src/modules/game/engine/cutBench.ts, which the workbench's Cuts tab runs in
// a browser too, to time a phone on the same cuts.
//
// It writes nothing. The timings are this machine's and move a little from run to run; every
// other number is the same each run for the same seed.

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { getHeapStatistics } from 'node:v8';
import { createServer } from 'vite';
import type * as Bench from '../src/modules/game/engine/cutBench.ts';
import { GLB } from '../src/modules/game/infra/assetFacts.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHARACTERS = join(ROOT, 'src/modules/game/assets/characters');
const WEAPONS = join(ROOT, 'src/modules/game/assets/weapons');
/** Cuts across each weapon's model. */
const CROSS_CUTS = 3;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/**
 * A model's bytes with its textures taken out: Node has nothing to decode an image with, and a
 * cut never looks at one.
 */
async function untextured(path: string): Promise<ArrayBuffer> {
  const document = await GLB.read(path);
  for (const texture of document.getRoot().listTextures()) {
    texture.dispose();
  }

  return (await GLB.writeBinary(document)).slice().buffer;
}

const { values } = parseArgs({ options: { seed: { type: 'string' } } });
const seed = values.seed === undefined ? undefined : Number(values.seed);
if (seed !== undefined && !Number.isInteger(seed)) {
  fail('Usage: node scripts/bench-cuts.mts [--seed <a whole number>]');
}

const characters = readdirSync(CHARACTERS).filter((name) =>
  existsSync(join(CHARACTERS, name, 'model.glb')),
);
const weapons = readdirSync(WEAPONS).filter((file) => file.endsWith('.glb'));

// The bench as the game's code (its `@/` imports resolve): the very slicer the game cuts with.
const vite = await createServer({
  root: ROOT,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false },
  resolve: { alias: { '@': join(ROOT, 'src') } },
});

try {
  const bench = (await vite.ssrLoadModule('/src/modules/game/engine/cutBench.ts')) as typeof Bench;
  const timedBody = bench.BENCH_BODY;
  if (!characters.includes(timedBody)) {
    fail(`No ${timedBody}/model.glb in ${CHARACTERS}: nothing to time the cuts on.`);
  }
  const bodyOf = async (name: string) =>
    bench.loadBenchBody(await untextured(join(CHARACTERS, name, 'model.glb')), name);
  const allocated = () => getHeapStatistics().total_allocated_bytes;

  const timed = await bench.runCutBench({ body: await bodyOf(timedBody), seed, allocated });
  console.log(bench.cutBenchLines(timed).join('\n'));

  // Every other character, for what its cuts leave: nothing timed but the cuts.
  const leaving: Bench.CutBenchPlan = {
    ...bench.CUT_BENCH,
    sequence: 1,
    rays: 1,
    steps: 1,
    poses: 1,
    spheres: [],
  };
  console.log('\nWhat the cuts of each character leave:');
  for (const name of characters) {
    const report =
      name === timedBody
        ? timed
        : await bench.runCutBench({ body: await bodyOf(name), seed, plan: leaving });
    console.log(
      `  ${name}: open pieces (F4) ${report.flaws.flawed} of ${report.flaws.pieces}${report.flaws.flawed ? `, the worst ${(report.flaws.worst * 1e4).toFixed(2)} cm²` : ''}; separate lumps (F1) ${report.lumps.map(({ lumps }) => lumps).join(', ')}`,
    );
  }

  console.log(`\n${bench.shapeCheckLines(bench.runShapeChecks({ seed })).join('\n')}`);

  console.log('\nWeapons cut across (F3):');
  for (const file of weapons) {
    const geometry = await bench.loadBenchGeometry(await untextured(join(WEAPONS, file)));
    const cuts = bench.crossCuts({ name: file, geometry, cuts: CROSS_CUTS });
    console.log(`  ${bench.crossCutLines(cuts).join('\n  ')}`);
  }
} finally {
  await vite.close();
}
