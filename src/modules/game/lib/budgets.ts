/**
 * What the game's files may cost, and the check that says which go over. Every new player
 * downloads all of `assets/` (the files are hashed and cached for a year, so a returning one
 * downloads nothing), and Firebase's free plan serves 360 MB a day: at 12 MB, 30 first visits.
 *
 * `infra/assetFacts.ts` reads the files on disk; `infra/assetFacts.test.ts` fails the suite on
 * any problem `overBudget` finds, and `pnpm assets` prints the same report.
 *
 * Imports nothing, so a Node script can import it as it is.
 */

/** Megabytes as Firebase counts them: 1,000,000 bytes. */
export const MB = 1_000_000;

/** Kilobytes, counted the same way: 1,000 bytes. */
export const KB = 1_000;

/** What a file under `assets/` is, from where it is (`assetKind` in `infra/assetFacts.ts`). */
export type AssetKind = 'player' | 'enemy' | 'prop' | 'weapon' | 'clip' | 'sound' | 'portrait';

/** What a file costs: its size, and for a model, its triangles and its largest texture's side. */
export interface AssetFacts {
  /** From `assets/`, as `characters/player/model.glb` or `props/wall.glb`. */
  path: string;
  kind: AssetKind;
  bytes: number;
  /** 0 for a file with no mesh. */
  triangles: number;
  /** In pixels; 0 for a file with no texture. */
  textureSide: number;
}

/**
 * The kinds of model, each with budgets of its own. A prop is drawn many times over (every block
 * that names it, `engine/props.ts`), so it gets far less than a character; so is a weapon (every
 * character carrying it).
 */
export type ModelKind = 'player' | 'enemy' | 'prop' | 'weapon';

type Models = ModelKind;

export interface Budgets {
  /** Every file in `assets/` together, in bytes: what a new player downloads besides the code. */
  content: number;
  /** One model of each kind, in bytes. A clip or a sound has no limit of its own. */
  bytes: Record<Models, number>;
  triangles: Record<Models, number>;
  /** A texture's longest side, in pixels. */
  textureSide: Record<Models, number>;
  /** One character's portrait (`portraits/<id>.webp`, the loadout screen's cards), in bytes. */
  portrait: number;
}

export const BUDGETS: Budgets = {
  // About 8 MB today. The code (about 1.6 MB) comes on top.
  content: 12 * MB,
  // Shrunk and quantized (`pnpm characters`, `pnpm asset:add`), the largest is 2.88 MB.
  bytes: { player: 3.5 * MB, enemy: 3.5 * MB, prop: 0.5 * MB, weapon: 0.5 * MB },
  // A prop's copies are all drawn: forty walls of two segments each at 5,000 are 400,000. A
  // weapon's too, one in every enemy's hands.
  triangles: { player: 30_000, enemy: 15_000, prop: 5_000, weapon: 5_000 },
  textureSide: { player: 2048, enemy: 2048, prop: 1024, weapon: 1024 },
  // A 256 px WebP from the workbench's Fit tab is about 20 KB.
  portrait: 32 * KB,
};

/**
 * What the pieces of the laser's cuts may cost a frame (phase 6 of the slicer's plan: the phone
 * budget). The same on every device, so a game plays out the same on a phone and a computer.
 */
export interface PieceBudget {
  /**
   * Triangles held in the pieces not yet going, together: past it, the oldest go early, as past
   * `FRAGMENTS.limit` pieces (`addFragments`, `lib/fragments.ts`).
   */
  triangles: number;
  /** Cuts made in one step: the rest wait for the next steps, in turn (`sweepLaser`). */
  cutsAStep: number;
  /**
   * Draw calls 40 pieces may take, drawn as a phone draws them: no shadows at all
   * (`engine/fragments.test.ts` counts them). A piece is a call a material: a soldier's top
   * with the rifle in its hands four (body, rifle, sight, cut), its legs two, so 40 pieces of
   * soldiers cut once each at the chest take 120. Swept so in the arena, 40 took 106.
   */
  drawCalls: number;
}

export const PIECE_BUDGET: PieceBudget = {
  triangles: 150_000,
  cutsAStep: 1,
  drawCalls: 120,
};

function megabytes(bytes: number): string {
  return `${(bytes / MB).toFixed(2)} MB`;
}

function kilobytes(bytes: number): string {
  return `${(bytes / KB).toFixed(1)} KB`;
}

/** How a message names each kind of model. */
const MODEL_NAMES: Record<Models, string> = {
  player: 'the player',
  enemy: 'an enemy',
  prop: 'a prop',
  weapon: 'a weapon',
};

function isModel(kind: AssetKind): kind is Models {
  return kind === 'player' || kind === 'enemy' || kind === 'prop' || kind === 'weapon';
}

/** Every budget the files go over, one line each, saying by how much. Empty when all is well. */
export function overBudget(assets: readonly AssetFacts[], budgets: Budgets = BUDGETS): string[] {
  const problems: string[] = [];

  for (const { path, kind, bytes, triangles, textureSide } of assets) {
    if (kind === 'portrait' && bytes > budgets.portrait) {
      problems.push(
        `${path}: ${kilobytes(bytes)}, over the ${kilobytes(budgets.portrait)} for a portrait`,
      );
    }
    if (!isModel(kind)) {
      continue;
    }
    if (bytes > budgets.bytes[kind]) {
      problems.push(
        `${path}: ${megabytes(bytes)}, over the ${megabytes(budgets.bytes[kind])} for ${MODEL_NAMES[kind]}`,
      );
    }
    if (triangles > budgets.triangles[kind]) {
      problems.push(
        `${path}: ${triangles} triangles, over the ${budgets.triangles[kind]} for ${MODEL_NAMES[kind]}`,
      );
    }
    if (textureSide > budgets.textureSide[kind]) {
      problems.push(
        `${path}: a ${textureSide} px texture, over the ${budgets.textureSide[kind]} px for ${MODEL_NAMES[kind]}`,
      );
    }
  }

  const total = assets.reduce((sum, asset) => sum + asset.bytes, 0);
  if (total > budgets.content) {
    problems.push(
      `assets/: ${megabytes(total)} in all, over the ${megabytes(budgets.content)} a new player should download`,
    );
  }

  return problems;
}
