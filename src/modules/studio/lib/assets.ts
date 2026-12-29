import type { Manifest, ManifestEntry } from '@/modules/game/infra/assetManifest.schema';
import { type AssetProblem, checkModel, checkSurface } from '@/modules/game/lib/assetChecks';
import type { Budgets } from '@/modules/game/lib/budgets';
import { type ClipMap, mapClips } from '@/modules/game/lib/character';
import type { Content } from '@/modules/game/lib/content';
import { type GameCost, gameCosts } from '@/modules/game/lib/gameModels';
import { type Dressing, NO_DRESSING, wornByLevel } from '@/modules/game/lib/surface';
import { modelVideoBytes } from '@/modules/game/lib/videoMemory';
import { characterLabel } from '@/modules/studio/lib/characterLabel';

/**
 * What the workbench's Assets tab shows: every character file in the manifest, with what it costs
 * and what the checks say of it, and how much of the first download it all comes to. Pure: the
 * manifest (`MANIFEST`) holds what was read from each file (`inspection`), so the checks
 * (`checkModel`) run here as they run in `pnpm asset:add`, with the clips the definitions give
 * now.
 */

/**
 * A character: by her label, or, while she is the only one, `null`, named "the player" in the
 * admin's language where it is shown (`characterLabel`).
 */
export interface CharacterUser {
  kind: 'character';
  label: string | null;
}

/** A type of enemy, by its definition's label (content: shown as the file has it). */
export interface EnemyUser {
  kind: 'enemy';
  label: string;
}

/** A prop, by its definition's label: drawn with a file in `assets/props/`. */
export interface PropUser {
  kind: 'prop';
  label: string;
}

/** A weapon, by its definition's label: drawn with a file in `assets/weapons/`. */
export interface WeaponUser {
  kind: 'weapon';
  label: string;
}

/** A surface, by its definition's label: drawn with the maps of a file in `assets/surfaces/`. */
export interface SurfaceUser {
  kind: 'surface';
  label: string;
}

/** Who is drawn with a model's file. */
export type AssetUser = CharacterUser | EnemyUser | PropUser | WeaponUser | SurfaceUser;

/** One character file, as the Assets tab lists it. */
export interface AssetRow {
  /** Under `assets/`: `characters/player/model.glb`. */
  path: string;
  /** Its character's folder in `assets/characters/` (`player`), or a prop's or weapon's name (`wall`). */
  folder: string;
  /** How it is named in the list: the folder, and the clip's file for a clip of its own. */
  name: string;
  entry: ManifestEntry;
  /** Who is drawn with it: each character, each type of enemy, a prop, a weapon. */
  usedBy: AssetUser[];
  /** What the checks say of a model (most serious first); none for a clip. */
  problems: AssetProblem[];
  /**
   * The video memory one copy of it takes, in bytes (`modelVideoBytes`, the sum `pnpm assets`
   * prints): 0 for a clip, which is no picture.
   */
  video: number;
  /** Whether it is a surface's maps (`assets/surfaces/`): a prop to the budgets and the manifest. */
  surface: boolean;
}

export interface AssetRowsParams {
  content: Content;
  budgets: Budgets;
  /** The surfaces there are and what each level wears: none unless given. */
  dressing?: Dressing;
}

/** A character, the folder of its model and the clips its definition names. */
interface ModelUser {
  user: AssetUser;
  model: string;
  clips?: ClipMap;
}

/**
 * The folder of a character file (`characters/<folder>/…`), or a prop's or weapon's name
 * (`props/<name>.glb`, `weapons/<name>.glb`, `surfaces/<name>.glb`).
 */
function folderOf(path: string): string {
  const still = /^(?:props|weapons|surfaces)\/([^/]+)\.glb$/.exec(path)?.[1];

  return still ?? path.split('/')[1] ?? path;
}

/** How a file is named in the list: `player`, or `player: death` for one of its clip files. */
function nameOf(path: string): string {
  const clip = /\/animations\/([^/]+)\.glb$/.exec(path)?.[1];

  return clip ? `${folderOf(path)}: ${clip}` : folderOf(path);
}

/**
 * Every file in `manifest`, in order of path, with who uses it and what the checks say of it. A
 * model is checked with the clips its first user's definition gives, or, used by nobody yet or
 * by a definition that names none, the clips its names suggest (`mapClips`), as the intake does.
 */
export function assetRows(
  manifest: Manifest,
  { content, budgets, dressing = NO_DRESSING }: AssetRowsParams,
): AssetRow[] {
  // A surface's maps and a prop's model may share a name: each is used by its own kind alone.
  const surfaces: ModelUser[] = dressing.surfaces.map(({ label, model }) => ({
    user: { kind: 'surface', label },
    model,
  }));
  const users: ModelUser[] = [
    ...content.characters.map(({ id, model, clips }): ModelUser => ({
      user: { kind: 'character', label: characterLabel(content, id) },
      model,
      clips,
    })),
    ...content.enemies.map(({ label, model, clips }): ModelUser => ({
      user: { kind: 'enemy', label },
      model,
      clips,
    })),
    ...content.props.map(({ label, model }): ModelUser => ({
      user: { kind: 'prop', label },
      model,
    })),
    ...content.weapons.flatMap(({ label, model }): ModelUser[] =>
      model === undefined ? [] : [{ user: { kind: 'weapon', label }, model }],
    ),
  ];

  return Object.keys(manifest)
    .sort()
    .map((path) => {
      const entry = manifest[path];
      const folder = folderOf(path);
      const surface = path.startsWith('surfaces/');
      const using = (surface ? surfaces : users).filter(({ model }) => model === folder);
      const problems =
        entry.kind === 'clip' || entry.inspection === null
          ? []
          : [
              ...checkModel(entry.inspection, {
                kind: entry.kind,
                clips: using[0]?.clips ?? mapClips(entry.clips),
                budgets,
              }),
              // The same checks the intake runs on one (`scripts/add-asset.mts`).
              ...(surface ? checkSurface(entry.inspection) : []),
            ];

      return {
        path,
        folder,
        name: nameOf(path),
        entry,
        usedBy: using.map(({ user }) => user),
        problems,
        video:
          entry.kind === 'clip' || entry.inspection === null
            ? 0
            : modelVideoBytes(entry.inspection),
        surface,
      };
    });
}

/** How many of a row's problems are errors, warnings and notes. */
export interface ProblemCounts {
  errors: number;
  warnings: number;
  notes: number;
}

export function countProblems(problems: readonly AssetProblem[]): ProblemCounts {
  const count = (level: AssetProblem['level']) =>
    problems.filter((problem) => problem.level === level).length;

  return { errors: count('error'), warnings: count('warning'), notes: count('note') };
}

/** Each model folder's clips, by name, as the manifest has them (for `clipProblems`). */
export function modelClips(manifest: Manifest): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(manifest).flatMap(([path, entry]) => {
      const folder = /^characters\/([^/]+)\/model\.glb$/.exec(path)?.[1];
      return folder ? [[folder, entry.clips]] : [];
    }),
  );
}

/**
 * The weapon models there are, by name, as the manifest has them (each `weapons/<name>.glb`): for
 * `weaponModelProblems`.
 */
export function weaponModels(manifest: Manifest): string[] {
  return Object.keys(manifest).flatMap((path) => /^weapons\/([^/]+)\.glb$/.exec(path)?.[1] ?? []);
}

/** What a new player downloads of `assets/`, against what they should. */
export interface FirstDownload {
  /** The characters' files, from the manifest. */
  characters: number;
  /** The recordings, once measured (`null` until then). */
  sounds: number | null;
  /** Both, in bytes. */
  total: number;
  /** What it may come to (`Budgets.content`). */
  budget: number;
}

export interface FirstDownloadParams {
  /** Bytes of every recording in `assets/sounds/`, or `null` while they are being measured. */
  sounds: number | null;
  budgets: Budgets;
}

/**
 * Every file in `assets/` together, the characters' from the manifest and the sounds' as
 * measured: what a new player downloads besides the code (`Budgets.content`, which
 * `pnpm assets` and the budgets' test hold it to).
 */
export function firstDownload(
  manifest: Manifest,
  { sounds, budgets }: FirstDownloadParams,
): FirstDownload {
  const characters = Object.values(manifest).reduce((sum, { bytes }) => sum + bytes, 0);

  return { characters, sounds, total: characters + (sounds ?? 0), budget: budgets.content };
}

/** The heaviest game there is on the graphics card, against what a game may hold. */
export interface GameVideo {
  /** The game whose models take the most video memory, or `null` with no level or no character. */
  heaviest: GameCost | null;
  /** What a game's models may take together (`Budgets.game`). */
  budget: number;
}

/**
 * What the models of the heaviest game take on the graphics card (`gameCosts`: each level as
 * each character, every file counted once), against `Budgets.game`: the line `pnpm assets`
 * prints, from the same sum over what the manifest read of each file.
 */
export function gameVideo(
  rows: readonly AssetRow[],
  { content, budgets, dressing = NO_DRESSING }: AssetRowsParams,
): GameVideo {
  const [heaviest = null] = gameCosts({ ...content, worn: wornByLevel(dressing) }, rows);

  return { heaviest, budget: budgets.game };
}
