import {
  characterDefinitionSchema,
  enemyDefinitionSchema,
  propDefinitionSchema,
  weaponDefinitionSchema,
} from '@/modules/game/infra/content.schema';
import { surfaceDefinitionSchema } from '@/modules/game/infra/surfaces.schema';
import type { ModelKind } from '@/modules/game/lib/budgets';
import type { ClipMap } from '@/modules/game/lib/character';
import type {
  CharacterDefinition,
  EnemyDefinition,
  PropDefinition,
  WeaponDefinition,
} from '@/modules/game/lib/content';
import type { PropFit } from '@/modules/game/lib/propFit';
import { stableJson } from '@/modules/game/lib/stableJson';
import type { SurfaceDefinition } from '@/modules/game/lib/surface';

/**
 * What `pnpm asset:add` writes into `content/` for a model it brings in: pure, so it is tested
 * without files. The script reads the definitions, calls this, and writes what it gives.
 */

/** Where the characters are, under `content/`. */
export const CHARACTERS_FOLDER = 'characters';

/** Where the types of enemy are, under `content/`. */
export const ENEMIES_FOLDER = 'enemies';

/** Where the props are, under `content/` (and their models, under `assets/`). */
export const PROPS_FOLDER = 'props';

/** Where the weapons are, under `content/` (and their models, under `assets/`). */
export const WEAPONS_FOLDER = 'weapons';

/** Where the surfaces are, under `content/` (and their maps, under `assets/`). */
export const SURFACES_FOLDER = 'surfaces';

/** Metres a new surface's maps cover unless told: a photo of about two metres of wall or ground. */
export const SURFACE_TILE_DEFAULT = 2;

/** A model's folder in `assets/characters/`, and a new type's file name: what may be a path. */
export const ASSET_ID = /^[a-z0-9][a-z0-9-]*$/;

/**
 * What a model is brought in as (`pnpm asset:add --kind`): a character a player plays, a type of
 * enemy, a prop, a weapon, or a surface's maps (`lib/surface.ts`).
 */
export type IntakeKind = 'character' | 'enemy' | 'prop' | 'weapon' | 'surface';

/** The kinds drawn still, with no clip: each a file of its own in its folder under `assets/`. */
export const STILL_FOLDERS: Partial<Record<IntakeKind, string>> = {
  prop: PROPS_FOLDER,
  weapon: WEAPONS_FOLDER,
  surface: SURFACES_FOLDER,
};

/**
 * The budgets a model brought in as `kind` is held to, and its manifest entry's kind: a
 * character's are the player's (`ModelKind`, which the budgets name by the model's path), and a
 * surface's a prop's (its maps are a prop's, on a square).
 */
export function modelKindOf(kind: IntakeKind): ModelKind {
  if (kind === 'surface') {
    return 'prop';
  }

  return kind === 'character' ? 'player' : kind;
}

/** What `pnpm asset:add` was told of a surface: what is left out stays, or is the default. */
export interface SurfaceGiven {
  /** Metres one repeat of its maps covers (`--tile`). */
  tile?: number;
  /** Whether a block keeps its colour over it (`--tinted`). */
  tinted?: boolean;
}

export interface IntakeDefinitionsParams {
  /** The model's folder in `assets/characters/`, or its name in `assets/props/` or `weapons/`. */
  id: string;
  kind: IntakeKind;
  /** Which of its clips plays what (a prop plays none). */
  clips: ClipMap;
  /** A prop's fit to its box (`lib/propFit.ts`): a new prop's, or the new one for a prop there. */
  fit?: PropFit;
  /** A surface's repeat and tint: a new surface's, or the new ones for a surface there. */
  surface?: SurfaceGiven;
  /** The definitions as they are: path under `content/` → its text. */
  files: Readonly<Record<string, string>>;
}

/** A definition to write: its path under `content/`, and its text. */
export interface DefinitionWrite {
  path: string;
  text: string;
}

/** `kebab-case` as a name to read: `big-brute` → `Big brute`. */
function labelOf(id: string): string {
  const words = id.split('-').join(' ');

  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The definitions to write for model `id`, each checked by its schema:
 * - a prop's: a new prop in `props/<id>.json`, fitted as `fit` says (`stretch` unless told); a
 *   prop already there takes the new `fit`, if one is given;
 * - a weapon's: the weapon `weapons/<id>.json` takes it as its `model`; with none, a new weapon
 *   there with its own id, name and model, and what every weapon has (its look, points, shot, cut
 *   face, tuning and fire) the first weapon's (by id), none of that one's own parts (a magazine,
 *   a hitscan…), to fit in the workbench and tune in the editor;
 * - a character's: every character whose `model` is `id` takes its clips; with none, a new
 *   character in `characters/<id>.json`, the first character's definition (by `order`) with her
 *   own id, name, place, model and clips, to tune in the editor;
 * - an enemy's: every type whose `model` is `id` takes its clips; with none, a new type in
 *   `enemies/<id>.json`, the first type's definition with its own id, name, place, model and
 *   clips, to tune in the editor;
 * - a surface's: a new surface in `surfaces/<id>.json`, repeating every `surface.tile` metres
 *   (`SURFACE_TILE_DEFAULT` unless told) and tinted or not; a surface already there takes what
 *   `surface` gives. No level wears it until its dress says so (the workbench's Level tab).
 *
 * Only what changes is written. Keys keep their file's order (`stableJson`).
 */
export function intakeDefinitions({
  id,
  kind,
  clips,
  files,
  fit,
  surface = {},
}: IntakeDefinitionsParams): DefinitionWrite[] {
  if (!ASSET_ID.test(id)) {
    throw new Error(`"${id}" is no folder name: lowercase letters, digits and dashes.`);
  }

  const write = (path: string, value: unknown, like: unknown): DefinitionWrite[] => {
    const text = stableJson(value, like);
    return files[path] === text ? [] : [{ path, text }];
  };

  if (kind === 'prop') {
    const path = `${PROPS_FOLDER}/${id}.json`;
    const current = files[path] === undefined ? null : (JSON.parse(files[path]) as PropDefinition);
    const next = propDefinitionSchema.parse(
      current
        ? { ...current, fit: fit ?? current.fit }
        : {
            id,
            label: labelOf(id),
            notes:
              'Brought in by pnpm asset:add: say here what it is, and which blocks it dresses.',
            model: id,
            fit: fit ?? 'stretch',
          },
    );
    return write(path, next, current ?? undefined);
  }

  if (kind === 'surface') {
    const path = `${SURFACES_FOLDER}/${id}.json`;
    const current =
      files[path] === undefined ? null : (JSON.parse(files[path]) as SurfaceDefinition);
    const next = surfaceDefinitionSchema.parse(
      current
        ? {
            ...current,
            tile: surface.tile ?? current.tile,
            tinted: surface.tinted ?? current.tinted,
          }
        : {
            id,
            label: labelOf(id),
            notes:
              'Brought in by pnpm asset:add: say here what it is a picture of, and how much of it.',
            model: id,
            tile: surface.tile ?? SURFACE_TILE_DEFAULT,
            tinted: surface.tinted ?? false,
          },
    );
    return write(path, next, current ?? undefined);
  }

  if (kind === 'weapon') {
    const path = `${WEAPONS_FOLDER}/${id}.json`;
    if (files[path] !== undefined) {
      const current = JSON.parse(files[path]) as WeaponDefinition;
      // In the schema's order, as the files are: its model after its look.
      return write(path, weaponDefinitionSchema.parse({ ...current, model: id }), undefined);
    }
    const [first] = Object.entries(files)
      .filter(([each]) => each.startsWith(`${WEAPONS_FOLDER}/`))
      .map(([, each]) => JSON.parse(each) as WeaponDefinition)
      .sort((a, b) => a.id.localeCompare(b.id));
    if (!first) {
      throw new Error(`There is no weapon in content/${WEAPONS_FOLDER}/ to start a new one from.`);
    }
    // Of the first, only what every weapon has: its parts of its own (a magazine, a hitscan, a
    // handling, a launcher…) would make the new one a copy of it.
    const { look, points, shot, cutFace, tuning, fire } = first;
    const definition = weaponDefinitionSchema.parse({
      id,
      label: labelOf(id),
      notes: `Brought in by pnpm asset:add, with ${first.label}'s look, points, shots and fire to start from, and none of its own parts (a magazine, a hitscan…: add what it has to this file): fit its points in the workbench, tune it in the editor, and say here what it is.`,
      look,
      model: id,
      points,
      shot,
      cutFace,
      tuning,
      fire,
    });
    return write(path, definition, undefined);
  }

  if (kind === 'character') {
    return characterDefinitions({ id, clips, files, write });
  }

  const enemies = Object.entries(files)
    .filter(([path]) => path.startsWith(`${ENEMIES_FOLDER}/`))
    .map(([path, text]) => ({ path, definition: JSON.parse(text) as EnemyDefinition }))
    .sort((a, b) => a.definition.order - b.definition.order);
  const users = enemies.filter(({ definition }) => definition.model === id);

  if (users.length > 0) {
    return users.flatMap(({ path, definition }) =>
      write(path, enemyDefinitionSchema.parse({ ...definition, clips }), definition),
    );
  }

  const [first] = enemies;
  if (!first) {
    throw new Error(
      `There is no type of enemy in content/${ENEMIES_FOLDER}/ to start a new one from.`,
    );
  }
  const path = `${ENEMIES_FOLDER}/${id}.json`;
  if (files[path] !== undefined || enemies.some(({ definition }) => definition.id === id)) {
    throw new Error(`A type of enemy is already called "${id}", with another model.`);
  }

  const definition = enemyDefinitionSchema.parse({
    ...first.definition,
    id,
    label: labelOf(id),
    order: Math.max(...enemies.map(({ definition: each }) => each.order)) + 1,
    notes: `Brought in by pnpm asset:add, with ${first.definition.label}'s numbers, weapon and sounds to start from: tune it in the editor, and say here what makes it itself.`,
    model: id,
    clips,
  });

  return write(path, definition, first.definition);
}

/** Writes a definition at a path, in the key order of `like`: what changed only. */
type Write = (path: string, value: unknown, like: unknown) => DefinitionWrite[];

interface CharacterDefinitionsParams {
  id: string;
  clips: ClipMap;
  files: Readonly<Record<string, string>>;
  write: Write;
}

/**
 * A character model's definitions (`intakeDefinitions`): every character whose `model` is `id`
 * takes its clips; with none, a new character in `characters/<id>.json`, the first character's (by
 * `order`) with her own id, name, place, model and clips.
 */
function characterDefinitions({
  id,
  clips,
  files,
  write,
}: CharacterDefinitionsParams): DefinitionWrite[] {
  const characters = Object.entries(files)
    .filter(([path]) => path.startsWith(`${CHARACTERS_FOLDER}/`))
    .map(([path, text]) => ({ path, definition: JSON.parse(text) as CharacterDefinition }))
    .sort((a, b) => a.definition.order - b.definition.order);
  const users = characters.filter(({ definition }) => definition.model === id);

  if (users.length > 0) {
    return users.flatMap(({ path, definition }) =>
      write(path, characterDefinitionSchema.parse({ ...definition, clips }), definition),
    );
  }

  const [first] = characters;
  if (!first) {
    throw new Error(
      `There is no character in content/${CHARACTERS_FOLDER}/ to start a new one from.`,
    );
  }
  const path = `${CHARACTERS_FOLDER}/${id}.json`;
  if (files[path] !== undefined || characters.some(({ definition }) => definition.id === id)) {
    throw new Error(`A character is already called "${id}", with another model.`);
  }

  const definition = characterDefinitionSchema.parse({
    ...first.definition,
    id,
    label: labelOf(id),
    order: Math.max(...characters.map(({ definition: each }) => each.order)) + 1,
    notes: `Brought in by pnpm asset:add, with ${first.definition.label}'s numbers, holds and weapons to start from: fit her in the workbench, tune her in the editor, and say here what makes her herself.`,
    model: id,
    clips,
  });

  return write(path, definition, first.definition);
}
