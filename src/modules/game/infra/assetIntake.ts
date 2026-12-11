import { enemyDefinitionSchema, playerDefinitionSchema } from '@/modules/game/infra/content.schema';
import type { ModelKind } from '@/modules/game/lib/budgets';
import type { ClipMap } from '@/modules/game/lib/character';
import type { EnemyDefinition, PlayerDefinition } from '@/modules/game/lib/content';
import { stableJson } from '@/modules/game/lib/stableJson';

/**
 * What `pnpm asset:add` writes into `content/` for a model it brings in: pure, so it is tested
 * without files. The script reads the definitions, calls this, and writes what it gives.
 */

/** The player's definition, under `content/`. */
export const PLAYER_FILE = 'player.json';

/** Where the types of enemy are, under `content/`. */
export const ENEMIES_FOLDER = 'enemies';

/** A model's folder in `assets/characters/`, and a new type's file name: what may be a path. */
export const ASSET_ID = /^[a-z0-9][a-z0-9-]*$/;

export interface IntakeDefinitionsParams {
  /** The model's folder in `assets/characters/`. */
  id: string;
  kind: ModelKind;
  /** Which of its clips plays what. */
  clips: ClipMap;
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
 * - a player's: `player.json` takes the model and its clips;
 * - an enemy's: every type whose `model` is `id` takes its clips; with none, a new type in
 *   `enemies/<id>.json`, the first type's definition with its own id, name, place, model and
 *   clips, to tune in the editor.
 *
 * Only what changes is written. Keys keep their file's order (`stableJson`).
 */
export function intakeDefinitions({
  id,
  kind,
  clips,
  files,
}: IntakeDefinitionsParams): DefinitionWrite[] {
  if (!ASSET_ID.test(id)) {
    throw new Error(`"${id}" is no folder name: lowercase letters, digits and dashes.`);
  }

  const write = (path: string, value: unknown, like: unknown): DefinitionWrite[] => {
    const text = stableJson(value, like);
    return files[path] === text ? [] : [{ path, text }];
  };

  if (kind === 'player') {
    const current = JSON.parse(files[PLAYER_FILE]) as PlayerDefinition;
    const next = playerDefinitionSchema.parse({ ...current, model: id, clips });
    return write(PLAYER_FILE, next, current);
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
