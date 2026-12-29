import { ARM_BONE_NAMES, ARM_BONES, isArmBone } from '@/modules/game/lib/arm';
import { type Budgets, MB, type ModelKind } from '@/modules/game/lib/budgets';
import { type ClipMap, GROUND_PARTS } from '@/modules/game/lib/character';
import { modelVideoBytes } from '@/modules/game/lib/videoMemory';

/**
 * What makes a model one the game can use, as plain functions over what was read from its file
 * (`inspectModel`, `infra/assetIntake.ts`). `pnpm asset:add` runs them on a download before it
 * lands and on the file it would write; the suite runs them on every model shipped
 * (`infra/assetManifest.test.ts`). An error stops the intake; a warning is printed and it goes
 * on; a note only says what the game will do about it.
 */

/** A clip of the model's own file. */
export interface ClipFacts {
  name: string;
  /** In seconds. */
  duration: number;
  /**
   * How far its root bone ends from where it began, over the floor, as a share of how high the
   * root is at rest: about 1 for a clip that carries the body its own height across the floor.
   */
  travel: number;
}

/** What is in a model's file, as the checks need it. */
export interface ModelInspection {
  bytes: number;
  triangles: number;
  vertices: number;
  /** Edges not shared by exactly two triangles, its seams welded: 0 for a closed mesh. */
  openEdges: number;
  /**
   * Whether a skinned mesh's points are stored as integers (quantized) with no record of how to
   * put them back (`lib/quantization.ts`): shrinking quantizes with one, someone else's tool
   * without.
   */
  quantized: boolean;
  /** Each texture's longest side, in pixels. */
  textureSides: number[];
  /** The glTF extensions it uses. */
  extensions: string[];
  /** Each skin's root bones: those whose parent is no bone of the skin. */
  skinRoots: string[][];
  /** Every bone's name. */
  bones: string[];
  clips: ClipFacts[];
  /** Data in the file that nothing in it uses: dropped by shrinking. */
  unusedBytes: number;
}

export type ProblemLevel = 'error' | 'warning' | 'note';

export interface AssetProblem {
  level: ProblemLevel;
  message: string;
}

export interface CheckModelParams {
  kind: ModelKind;
  /** Which of its clips plays what (`mapClips`, or the definition's `clips`). */
  clips: ClipMap;
  budgets: Budgets;
}

/** Extensions three.js cannot read without a decoder the game does not ship. */
const NEEDS_DECODER: Record<string, string> = {
  KHR_draco_mesh_compression: 'Draco compression',
  EXT_meshopt_compression: 'meshopt compression',
  KHR_texture_basisu: 'Basis textures (KTX2)',
};

/** Vertices a triangle, past which a mesh was clearly never welded (a welded one has about 0.5). */
const UNWELDED = 1.5;

/**
 * The same for a prop, past which nothing is shared (3 is none). A hard-edged model keeps its own
 * corners on every flat face, welded or not: a box has 24 for 12 triangles, 2 a triangle.
 */
const UNWELDED_PROP = 2.5;

/** A clip that loops carrying the body more than this (`ClipFacts.travel`) gets a note. */
const TRAVELS = 0.25;

/**
 * How the laser takes a model: `closed`, it is cut and every cut must close, so an open mesh is
 * an error; `open`, it is cut with what holds it and a cut through an open part is left open, a
 * warning; `never`, nothing cuts it, and its mesh may be anything.
 */
export type Cutting = 'closed' | 'open' | 'never';

/** How the laser takes each kind of model. Something new to cut (a missile) is `closed`. */
export const CUTTING: Record<ModelKind, Cutting> = {
  enemy: 'closed',
  weapon: 'open',
  player: 'never',
  prop: 'never',
};

/** What an open mesh is for a model of `kind`, by `CUTTING`: nothing when it is closed. */
function openMesh(model: ModelInspection, kind: ModelKind): AssetProblem | null {
  const edges = `Its mesh is open (${model.openEdges} edges with no triangle on one side)`;

  if (model.openEdges === 0 || CUTTING[kind] === 'never') {
    return null;
  }

  return CUTTING[kind] === 'closed'
    ? { level: 'error', message: `${edges}: the laser could not close a cut through it.` }
    : {
        level: 'warning',
        message: `${edges}: the laser cuts it, and leaves a cut through there open.`,
      };
}

function megabytes(bytes: number): string {
  return `${(bytes / MB).toFixed(2)} MB`;
}

/**
 * Everything wrong with a model of `kind`, most serious first. Errors: a compression the game
 * cannot decode, a skin that is not one tree, an open mesh the laser cuts (`CUTTING`),
 * vertices quantized with no way back, over its budget (its bytes, its triangles, the video
 * memory its maps and mesh take). Warnings: no arms to hold a weapon with, no walk or no idle,
 * never welded, a texture over the budget (shrinking resizes it), data nothing uses (shrinking
 * drops it). Notes: a looping clip that travels (the game keeps it on the spot).
 *
 * A prop is drawn still, at rest, as many times as blocks name it (`engine/props.ts`): it needs
 * no skin, arms or clips, and its mesh may be open (the laser does not cut props). A rig or a
 * clip in it is only a note: the game draws it as it stands. A weapon is checked as a prop, with
 * its own budgets, and an open mesh is a warning (`CUTTING`): the laser cuts it, and leaves a
 * cut through an open part open.
 */
export function checkModel(
  model: ModelInspection,
  { kind, clips, budgets }: CheckModelParams,
): AssetProblem[] {
  const problems: AssetProblem[] = [];
  const error = (message: string) => problems.push({ level: 'error', message });
  const warning = (message: string) => problems.push({ level: 'warning', message });
  const note = (message: string) => problems.push({ level: 'note', message });

  for (const extension of model.extensions) {
    if (extension in NEEDS_DECODER) {
      error(
        `It uses ${NEEDS_DECODER[extension]} (${extension}), which the game cannot decode: export it without.`,
      );
    }
  }

  if (kind === 'prop' || kind === 'weapon') {
    return [...problems, ...stillProblems(model, { kind, budgets })].sort(byLevel);
  }

  const [roots = []] = model.skinRoots;
  if (model.skinRoots.length === 0) {
    error('It has no skin: the game needs a rigged model.');
  } else if (roots.length !== 1) {
    error(
      `Its skeleton has ${roots.length} roots (${roots.join(', ')}): the game needs one, the hips, to keep loops on the spot.`,
    );
  }

  const open = openMesh(model, kind);
  if (open) {
    problems.push(open);
  }
  if (model.quantized) {
    error(
      'Its vertices were quantized by another tool, with no record of how to put them back: the game closes its hands and cuts it in metres. Bring in the download as it came.',
    );
  }

  if (model.bytes > budgets.bytes[kind]) {
    error(`It is ${megabytes(model.bytes)}, over the ${megabytes(budgets.bytes[kind])} budget.`);
  }
  if (model.triangles > budgets.triangles[kind]) {
    error(`It has ${model.triangles} triangles, over the ${budgets.triangles[kind]} budget.`);
  }
  const video = videoProblem(model, budgets.video[kind]);
  if (video) {
    problems.push(video);
  }

  const sides = ['Right', 'Left'] as const;
  const missing = sides.flatMap((side) =>
    ARM_BONES.filter((bone) => !model.bones.some((name) => isArmBone(name, bone, side))).map(
      (bone) => `${side}${ARM_BONE_NAMES[bone]}`,
    ),
  );
  if (missing.length > 0) {
    warning(`Arm bones missing (${missing.join(', ')}): its weapon is drawn with no hands on it.`);
  }

  if (!clips.walk && !clips.run && !clips['aim-walk'] && !clips['aim-run']) {
    warning('It has no walk and no run: it would glide.');
  }
  if (!clips.idle && !clips['aim-idle']) {
    warning('It has no idle: standing, it holds its walk still, mid-stride.');
  }

  if (model.triangles > 0 && model.vertices / model.triangles > UNWELDED) {
    warning(
      `${(model.vertices / model.triangles).toFixed(2)} vertices a triangle: it was never welded (shrinking welds it).`,
    );
  }

  const largest = Math.max(0, ...model.textureSides);
  if (largest > budgets.textureSide[kind]) {
    warning(
      `A texture is ${largest} px: over ${budgets.textureSide[kind]} px (shrinking resizes it, but the source could be fixed).`,
    );
  }

  if (model.unusedBytes > 0) {
    warning(
      `${megabytes(model.unusedBytes)} of data that nothing in it uses (shrinking drops it).`,
    );
  }

  const looping = new Set(
    GROUND_PARTS.flatMap((part) => [clips[part], clips[`aim-${part}`]]).filter(Boolean),
  );
  for (const clip of model.clips) {
    if (looping.has(clip.name) && clip.travel > TRAVELS) {
      note(
        `${clip.name} travels across the floor (${clip.travel.toFixed(2)} of its hips' height): the game keeps it on the spot.`,
      );
    }
  }

  return problems.sort(byLevel);
}

/**
 * A model that takes more video memory than its kind may (`Budgets.video`), counted as the game
 * holds it (`modelVideoBytes`): its maps uncompressed with their mipmaps, and its mesh. An
 * error: shrinking makes a map smaller than its side's budget, never fewer of them. The intake
 * checks a download with no such budget (its maps are not yet shrunk), and the file it would
 * write with it.
 */
function videoProblem(model: ModelInspection, budget: number): AssetProblem | null {
  const video = modelVideoBytes(model);

  return video > budget
    ? {
        level: 'error',
        message: `It takes ${megabytes(video)} of video memory (its ${model.textureSides.length} maps uncompressed, with their mipmaps, and its mesh), over the ${megabytes(budget)} budget: fewer or smaller maps.`,
      }
    : null;
}

const ORDER: Record<ProblemLevel, number> = { error: 0, warning: 1, note: 2 };

/** Errors first, then warnings, then notes. */
function byLevel(a: AssetProblem, b: AssetProblem): number {
  return ORDER[a.level] - ORDER[b.level];
}

/** What is wrong with a prop, past what any model is checked for (its extensions). */
interface StillProblemsParams {
  kind: 'prop' | 'weapon';
  budgets: Budgets;
}

function stillProblems(
  model: ModelInspection,
  { kind, budgets }: StillProblemsParams,
): AssetProblem[] {
  const problems: AssetProblem[] = [];
  const budget = {
    bytes: budgets.bytes[kind],
    triangles: budgets.triangles[kind],
    side: budgets.textureSide[kind],
  };
  const video = videoProblem(model, budgets.video[kind]);
  if (video) {
    problems.push(video);
  }

  if (model.bytes > budget.bytes) {
    problems.push({
      level: 'error',
      message: `It is ${megabytes(model.bytes)}, over the ${megabytes(budget.bytes)} budget.`,
    });
  }
  if (model.triangles > budget.triangles) {
    problems.push({
      level: 'error',
      message: `It has ${model.triangles} triangles, over the ${budget.triangles} budget: every copy is drawn, so remesh it lower in Meshy.`,
    });
  }
  if (model.triangles > 0 && model.vertices / model.triangles > UNWELDED_PROP) {
    problems.push({
      level: 'warning',
      message: `${(model.vertices / model.triangles).toFixed(2)} vertices a triangle: it was never welded (shrinking welds it).`,
    });
  }
  const largest = Math.max(0, ...model.textureSides);
  if (largest > budget.side) {
    problems.push({
      level: 'warning',
      message: `A texture is ${largest} px: over ${budget.side} px (shrinking resizes it).`,
    });
  }
  if (model.unusedBytes > 0) {
    problems.push({
      level: 'warning',
      message: `${megabytes(model.unusedBytes)} of data that nothing in it uses (shrinking drops it).`,
    });
  }
  const open = openMesh(model, kind);
  if (open) {
    problems.push(open);
  }
  if (model.skinRoots.length > 0 || model.clips.length > 0) {
    problems.push({
      level: 'note',
      message: `It is rigged or has clips: a ${kind} is drawn still, as it stands at rest.`,
    });
  }

  return problems;
}

/**
 * What is wrong with a surface's maps (`lib/surface.ts`), past what a prop is checked for: a
 * surface is its maps, so a file with none is no surface. The game reads its first material and
 * draws nothing of its mesh.
 */
export function checkSurface(model: ModelInspection): AssetProblem[] {
  return model.textureSides.length === 0
    ? [
        {
          level: 'error',
          message:
            'It has no texture: a surface is its maps (a colour map at least), repeated over what wears it.',
        },
      ]
    : [];
}

/** Whether any of `problems` stops the intake. */
export function hasErrors(problems: readonly AssetProblem[]): boolean {
  return problems.some(({ level }) => level === 'error');
}
