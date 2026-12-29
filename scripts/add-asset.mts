// Brings a model from Meshy.ai into the game, in one command:
//
//   pnpm asset:add <download.glb> --as <id> --kind character|enemy|prop|weapon|surface [--dry]
//                  [--replace] [--clip <slot>=<clip name>]… [--fit stretch|contain|tile]
//                  [--tile <metres>] [--tinted] [--source <text>] [--licence <text>]
//
// It reads the download and says what is in it, checks it against what the game needs
// (lib/assetChecks.ts: an error stops, a warning is printed), works out which clip plays what,
// and shrinks it without changing how it looks (infra/assetShrink.ts). Then it writes:
// - assets-raw/<id>.glb: the download as it was (git ignores assets-raw/);
// - src/modules/game/assets/characters/<id>/model.glb (a prop: assets/props/<id>.glb; a weapon:
//   assets/weapons/<id>.glb, laid first with its butt at its held end and its barrel along +z,
//   infra/weaponModel.ts): the shrunk model;
// - its entry in src/modules/game/assets/manifest.json, with --source and --licence;
// - its definition's `clips` in content/ (an enemy with no definition yet gets one, copied from
//   the first type's, to tune in the editor; a character likewise, content/characters/<id>.json
//   copied from the first character's, and every character drawn with it takes its clips); a prop's
//   definition, content/props/<id>.json, fitted to its blocks as --fit says (stretch unless told).
//   A level's block then names it (`"prop": "<id>"`), in the file or the workbench's Level tab.
//   A weapon's definition, content/weapons/<id>.json (a new one copied from the first weapon's,
//   to fit in the workbench): a character then carries it (`"weapon": "<id>"`).
//   A surface's maps (scripts/make-surface.mts makes them from a photo; any .glb whose first
//   material has a colour map will do): assets/surfaces/<id>.glb, held to a prop's budgets, and
//   its definition, content/surfaces/<id>.json, repeating every --tile metres (2 unless told),
//   a block's colour kept over it as a tint with --tinted. A level's dress then names it
//   (content/dress/<level>.json), in the file or the workbench's Level tab.
//
// --dry does all the reading, checking and shrinking, and writes nothing. --clip walk=Walking
// overrides a guess (slots: idle, walk, run, back, jump, death, and aim-idle … aim-back for the
// same with the weapon up). A model already in assets/ is replaced only with --replace.
// Animations in files of their own still go in <id>/animations/, then `pnpm characters`.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';
import type * as Facts from '../src/modules/game/infra/assetFacts.ts';
import type * as Intake from '../src/modules/game/infra/assetIntake.ts';
import type * as Shrink from '../src/modules/game/infra/assetShrink.ts';
import type * as WeaponModel from '../src/modules/game/infra/weaponModel.ts';
import type * as Checks from '../src/modules/game/lib/assetChecks.ts';
import type * as BudgetsModule from '../src/modules/game/lib/budgets.ts';
import type * as Character from '../src/modules/game/lib/character.ts';
import type * as PropFitModule from '../src/modules/game/lib/propFit.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ASSETS = join(ROOT, 'src/modules/game/assets');
const CONTENT = join(ROOT, 'src/modules/game/content');
const RAW = join(ROOT, 'assets-raw');
const USAGE =
  'Usage: pnpm asset:add <download.glb> --as <id> --kind character|enemy|prop|weapon|surface [--dry] [--replace] [--clip <slot>=<name>]… [--fit stretch|contain|tile] [--tile <metres>] [--tinted] [--source <text>] [--licence <text>]';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    as: { type: 'string' },
    kind: { type: 'string' },
    dry: { type: 'boolean', default: false },
    replace: { type: 'boolean', default: false },
    clip: { type: 'string', multiple: true, default: [] },
    fit: { type: 'string' },
    tile: { type: 'string' },
    tinted: { type: 'boolean' },
    source: { type: 'string', default: 'Meshy.ai' },
    licence: { type: 'string' },
  },
});
const [download] = positionals;
const id = values.as;
const kind = values.kind;
if (
  !download ||
  !id ||
  (kind !== 'character' &&
    kind !== 'enemy' &&
    kind !== 'prop' &&
    kind !== 'weapon' &&
    kind !== 'surface') ||
  positionals.length > 1
) {
  fail(USAGE);
}
if (!existsSync(download)) {
  fail(`No file ${download}`);
}

// The project's code, loaded as the game loads it (its `@/` imports resolve): the checks and the
// definitions' schemas are the very ones the game and the tests use.
const vite = await createServer({
  root: ROOT,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false },
  resolve: { alias: { '@': join(ROOT, 'src') } },
});
const load = <Module,>(path: string) => vite.ssrLoadModule(path) as Promise<Module>;
const facts = await load<typeof Facts>('/src/modules/game/infra/assetFacts.ts');
const { shrinkModel } = await load<typeof Shrink>('/src/modules/game/infra/assetShrink.ts');
const { layWeapon } = await load<typeof WeaponModel>('/src/modules/game/infra/weaponModel.ts');
const { intakeDefinitions, ASSET_ID, modelKindOf, STILL_FOLDERS } = await load<typeof Intake>(
  '/src/modules/game/infra/assetIntake.ts',
);
// What the budgets and the manifest call it: a character's model is the player's kind.
const modelKind = modelKindOf(kind);
const { checkModel, checkSurface, hasErrors } = await load<typeof Checks>(
  '/src/modules/game/lib/assetChecks.ts',
);
const { BUDGETS, MB } = await load<typeof BudgetsModule>('/src/modules/game/lib/budgets.ts');
const { mapClips, CLIP_FILES } = await load<typeof Character>('/src/modules/game/lib/character.ts');
const { PROP_FITS } = await load<typeof PropFitModule>('/src/modules/game/lib/propFit.ts');

const megabytes = (bytes: number) => `${(bytes / MB).toFixed(2)} MB`;

/** Print problems under a heading; whether any of them is an error. */
function report(heading: string, problems: Checks.AssetProblem[]): boolean {
  console.log(`\n${heading}:${problems.length === 0 ? ' nothing to say.' : ''}`);
  for (const { level, message } of problems) {
    (level === 'error' ? console.error : console.log)(`  ${level}: ${message}`);
  }
  return hasErrors(problems);
}

try {
  if (!ASSET_ID.test(id)) {
    fail(`--as ${id}: a folder name is lowercase letters, digits and dashes.`);
  }
  const fit = values.fit as PropFitModule.PropFit | undefined;
  if (fit !== undefined && (kind !== 'prop' || !PROP_FITS.includes(fit))) {
    fail(`--fit ${fit}: a prop's, one of ${PROP_FITS.join(', ')}.`);
  }
  const tile = values.tile === undefined ? undefined : Number(values.tile);
  if (kind !== 'surface' && (tile !== undefined || values.tinted !== undefined)) {
    fail("--tile and --tinted are a surface's.");
  }
  if (tile !== undefined && !(tile > 0)) {
    fail(`--tile ${values.tile}: the metres one repeat of its maps covers.`);
  }
  // A prop, a weapon and a surface are drawn still: no clip.
  const folder = STILL_FOLDERS[kind];
  const still = folder !== undefined;
  if (still && values.clip.length > 0) {
    fail(`--clip: a ${kind} plays no clip.`);
  }
  const target = still ? `${folder}/${id}.glb` : `characters/${id}/model.glb`;
  if (!values.dry && !values.replace && existsSync(join(ASSETS, target))) {
    fail(`${target} is already there: add --replace to put this one in its place.`);
  }

  const raw = readFileSync(download);
  const before = await facts.inspectModel(raw);
  console.log(
    `${download}: ${megabytes(raw.length)}, ${before.triangles} triangles, ${before.vertices} vertices, ${before.bones.length} bones, textures ${before.textureSides.join(', ') || 'none'} px`,
  );
  console.log(
    `Clips: ${before.clips.map(({ name, duration }) => `${name} (${duration.toFixed(2)} s)`).join(', ') || 'none'}`,
  );

  // Which clip plays what: the names' guess, then what --clip says. A prop or a weapon plays none.
  const clips: Character.ClipMap = still
    ? {}
    : { ...mapClips(before.clips.map(({ name }) => name)) };
  for (const given of values.clip) {
    const [slot, name] = given.split('=');
    if (!CLIP_FILES.includes(slot) || !name) {
      fail(`--clip ${given}: give <slot>=<clip name>, the slot one of ${CLIP_FILES.join(', ')}.`);
    }
    if (!before.clips.some((clip) => clip.name === name)) {
      fail(`--clip ${given}: the model has no clip called "${name}".`);
    }
    clips[slot] = name;
  }
  console.log(
    `\nPlays: ${
      Object.entries(clips)
        .map(([slot, name]) => `${slot}: ${name}`)
        .join(', ') || 'nothing'
    }`,
  );

  // The download is checked for what it is; its size, and what its maps take on the graphics
  // card, only matter once shrunk.
  const none = { player: Infinity, enemy: Infinity, prop: Infinity, weapon: Infinity };
  const unlimited = { ...BUDGETS, bytes: none, video: none };
  const downloadFails = report('The download', [
    ...checkModel(before, { kind: modelKind, clips, budgets: unlimited }),
    ...(kind === 'surface' ? checkSurface(before) : []),
  ]);

  // A weapon is laid in its own frame first: its butt at the origin, its barrel along +z.
  let laid: Uint8Array = raw;
  if (kind === 'weapon') {
    try {
      const weapon = await layWeapon(raw);
      laid = weapon.bytes;
      console.log(
        `\nLaid along its barrel: ${weapon.length.toFixed(2)} long, its thinner end forward as the muzzle (scaled to its muzzle in the game).`,
      );
    } catch (error) {
      fail(`\nNot added: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const shrunk = await shrinkModel(laid, { textureSide: BUDGETS.textureSide[modelKind] });
  const after = await facts.inspectModel(shrunk.bytes);
  console.log(
    `\nShrunk: ${megabytes(raw.length)} → ${megabytes(shrunk.bytes.length)}${shrunk.steps.length ? ` (${shrunk.steps.join(', ')})` : ''}`,
  );
  const shrunkFails = report(
    'As shipped',
    checkModel(after, { kind: modelKind, clips, budgets: BUDGETS }).filter(
      ({ level }) => level === 'error',
    ),
  );

  const shipped = (await facts.readAssetFacts(ASSETS)).filter(({ path }) => path !== target);
  const total = shipped.reduce((sum, asset) => sum + asset.bytes, 0) + shrunk.bytes.length;
  console.log(
    `\nassets/ with it: ${megabytes(total)} of ${megabytes(BUDGETS.content)} (${megabytes(BUDGETS.content - total)} left)`,
  );

  if (downloadFails || shrunkFails || total > BUDGETS.content) {
    fail('\nNot added: fix what is above and run it again.');
  }

  // The definitions, as they are and as they will be.
  const jsonIn = (folder: string) =>
    existsSync(join(CONTENT, folder))
      ? readdirSync(join(CONTENT, folder))
          .filter((file) => file.endsWith('.json'))
          .map((file) => `${folder}/${file}`)
      : [];
  const files = Object.fromEntries(
    [
      ...jsonIn('characters'),
      ...jsonIn('enemies'),
      ...jsonIn('props'),
      ...jsonIn('weapons'),
      ...jsonIn('surfaces'),
    ].map((path) => [path, readFileSync(join(CONTENT, path), 'utf8')]),
  );
  const writes = intakeDefinitions({
    id,
    kind,
    clips,
    files,
    fit,
    surface: { tile, tinted: values.tinted },
  });

  if (values.dry) {
    console.log(
      `\n--dry: nothing written. It would write ${target}${writes.map(({ path }) => `, content/${path}`).join('')} and its manifest entry.`,
    );
  } else {
    mkdirSync(RAW, { recursive: true });
    copyFileSync(download, join(RAW, `${id}.glb`));
    if (still) {
      mkdirSync(join(ASSETS, folder), { recursive: true });
    } else {
      mkdirSync(join(ASSETS, 'characters', id, 'animations'), { recursive: true });
      const keep = join(ASSETS, 'characters', id, 'animations', '.gitkeep');
      if (!existsSync(keep)) {
        writeFileSync(keep, '');
      }
    }
    writeFileSync(join(ASSETS, target), shrunk.bytes);
    for (const { path, text } of writes) {
      mkdirSync(dirname(join(CONTENT, path)), { recursive: true });
      writeFileSync(join(CONTENT, path), text);
      console.log(`content/${path}: written`);
    }
    await facts.refreshManifest(ASSETS, {
      [target]: { kind: modelKind, source: values.source, licence: values.licence ?? null },
    });
    console.log(`${target}: written, with its manifest entry. The game has it at the next reload.`);
    if (kind === 'weapon') {
      console.log(
        `A character carries it with "weapon": "${id}" in its definition, or pick it in the workbench's Fit tab (Carries), and fit its points there.`,
      );
    }
    if (kind === 'surface') {
      console.log(
        `A level wears it once its dress names it: content/dress/<level>.json, or the workbench's Level tab (Surfaces).`,
      );
    }
  }
} finally {
  await vite.close();
}
