// What the game's files cost, against their budgets (src/modules/game/lib/budgets.ts):
//
//   pnpm assets
//
// One line a file in src/modules/game/assets/ (its size, and for a model its triangles, its
// largest texture and the video memory one copy of it takes), the total a new player downloads,
// what the heaviest game's models take of the graphics card's memory, and every budget gone
// over. After a build it also gives the whole site's size, the code included. It exits with 1
// when a budget is gone over; the same check fails the tests
// (src/modules/game/infra/assetFacts.test.ts).

import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  ASSETS_DIR,
  readAssetFacts,
  readModelUsers,
} from '../src/modules/game/infra/assetFacts.ts';
import { BUDGETS, MB, overBudget } from '../src/modules/game/lib/budgets.ts';
import { gameCosts, gameOverBudget } from '../src/modules/game/lib/gameModels.ts';

const BUILT = 'dist/client';

function megabytes(bytes: number): string {
  return `${(bytes / MB).toFixed(2)} MB`;
}

function sizeOf(dir: string): number {
  return readdirSync(dir, { withFileTypes: true }).reduce(
    (sum, entry) =>
      sum +
      (entry.isDirectory() ? sizeOf(join(dir, entry.name)) : statSync(join(dir, entry.name)).size),
    0,
  );
}

const facts = await readAssetFacts(ASSETS_DIR);

console.table(
  facts.map(({ path, kind, bytes, triangles, textureSide, video }) => ({
    file: path,
    kind,
    size: megabytes(bytes),
    triangles: triangles || '',
    texture: textureSide ? `${textureSide} px` : '',
    'video memory': video ? megabytes(video) : '',
  })),
);

const total = facts.reduce((sum, asset) => sum + asset.bytes, 0);
console.log(`\nassets/: ${megabytes(total)} of ${megabytes(BUDGETS.content)}`);
if (existsSync(BUILT)) {
  console.log(`${BUILT}, as last built: ${megabytes(sizeOf(BUILT))}, the code included`);
}

// What one game holds of the graphics card's memory, its models counted once each: the heaviest.
const users = readModelUsers();
const [heaviest] = gameCosts(users, facts);
if (heaviest) {
  console.log(
    `A game's models on the graphics card, the heaviest (${heaviest.level} as ${heaviest.character}, ${heaviest.files.length} files): ${megabytes(heaviest.video)} of ${megabytes(BUDGETS.game)}`,
  );
}

const problems = [...overBudget(facts), ...gameOverBudget(users, facts)];
if (problems.length > 0) {
  console.error(`\nOver budget:\n${problems.map((problem) => `  ${problem}`).join('\n')}`);
  process.exitCode = 1;
} else {
  console.log('Every file is within its budget.');
}
