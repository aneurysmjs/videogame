/**
 * What the game's files may cost, and the check that says which go over. Every new player
 * downloads all of `assets/` (the files are hashed and cached for a year, so a returning one
 * downloads nothing), and Firebase's free plan serves 360 MB a day: at 12 MB, 30 first visits.
 *
 * A file costs twice: its bytes on the way in, and the graphics card's memory once a game holds
 * it (`lib/videoMemory.ts`: a 600 KB WebP of 2,048 px is 22.4 MB there). Both are under a
 * budget here.
 *
 * `infra/assetFacts.ts` reads the files on disk; `infra/assetFacts.test.ts` fails the suite on
 * any problem `overBudget` finds, or `gameOverBudget` (`lib/gameModels.ts`: what one game holds
 * at once), and `pnpm assets` prints the same report.
 *
 * Imports nothing, so a Node script can import it as it is.
 */

/** Megabytes as Firebase counts them: 1,000,000 bytes. */
export const MB = 1_000_000;

/** Kilobytes, counted the same way: 1,000 bytes. */
export const KB = 1_000;

/** What a file under `assets/` is, from where it is (`assetKind` in `infra/assetFacts.ts`). */
export type AssetKind = 'player' | 'enemy' | 'prop' | 'weapon' | 'clip' | 'sound' | 'portrait';

/**
 * What a file costs: its size, and for a model, its triangles, its largest texture's side and the
 * video memory one copy of it takes.
 */
export interface AssetFacts {
  /** From `assets/`, as `characters/player/model.glb` or `props/wall.glb`. */
  path: string;
  kind: AssetKind;
  bytes: number;
  /** 0 for a file with no mesh. */
  triangles: number;
  /** In pixels; 0 for a file with no texture. */
  textureSide: number;
  /**
   * Bytes of the graphics card's memory one copy takes (`modelVideoBytes`): its maps as they are
   * uploaded, and its mesh. 0 for a file the card never holds: a clip, a sound, a portrait.
   */
  video: number;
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
  /** One model of each kind on the graphics card, in bytes (`AssetFacts.video`, `modelVideoBytes`). */
  video: Record<Models, number>;
  /**
   * Every model one game holds, each counted once, in bytes of video memory: its character, its
   * level's enemies, props and surfaces, and the weapons they may carry (`gameModels`).
   */
  game: number;
  /** One character's portrait (`portraits/<id>.webp`, the loadout screen's cards), in bytes. */
  portrait: number;
}

export const BUDGETS: Budgets = {
  // About 9.2 MB today. The code (about 1.6 MB) comes on top.
  content: 12 * MB,
  // Shrunk and quantized (`pnpm characters`, `pnpm asset:add`), the largest is 2.88 MB.
  bytes: { player: 3.5 * MB, enemy: 3.5 * MB, prop: 0.5 * MB, weapon: 0.5 * MB },
  // A prop's copies are all drawn: forty walls of two segments each at 5,000 are 400,000. A
  // weapon's too, one in every enemy's hands.
  triangles: { player: 30_000, enemy: 15_000, prop: 5_000, weapon: 5_000 },
  textureSide: { player: 2048, enemy: 2048, prop: 1024, weapon: 1024 },
  // What a file at its other budgets takes with the three maps every model has (its colour, its
  // roughness and metal, its normals): a character's three at 2,048 px are 67.1 MB and its mesh
  // at most 1.6 MB; a prop's or a weapon's three at 1,024 px are 16.8 MB and its mesh 0.3 MB. A
  // fourth map of their side (a glow) does not fit: it is taken on purpose, here. What fits is
  // the mask of a suit's lights the intake makes (`LIGHTS`, `infra/assetShrink.ts`): 512 px,
  // 1.4 MB, which leaves a character's mesh 1.49 MB: an enemy's 15,000 triangles on any
  // vertices it has, her 30,000 on 27,355 vertices at most. The largest today are 67.6 MB (a
  // character) and 17.0 MB (the Iron Reaper).
  video: { player: 70 * MB, enemy: 70 * MB, prop: 18 * MB, weapon: 18 * MB },
  // The heaviest game today holds 214 MB of models (the yard as Alice: her model, the two its
  // enemies are drawn with, and the wall). 384 MB leaves room for the floor's and the blocks'
  // surfaces (17 MB each at their budget), one more character (67 MB) and two weapons' models
  // (17 MB each), and not for a second new character: by then a map follows its use, or is
  // compressed. With what a game draws into (34 MB on the medium tier, 254 MB on the high one at
  // 1920 by 1080) that is a game under 700 MB on the card. Where the least device stands, a
  // phone on the low tier whose card's memory is its own, is not measured here: 384 MB is no
  // promise that it holds there.
  game: 384 * MB,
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

  for (const { path, kind, bytes, triangles, textureSide, video } of assets) {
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
    if (video > budgets.video[kind]) {
      problems.push(
        `${path}: ${megabytes(video)} of video memory, over the ${megabytes(budgets.video[kind])} for ${MODEL_NAMES[kind]}`,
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
