// Takes one animation out of a .glb (an earlier export of a character, a Meshy "All Added" file)
// and gives it to a character, as a file of its own or into a model:
//
//   node scripts/take-animation.mts <from.glb> <animation> <character> <file> [options]
//   node scripts/take-animation.mts old-player.glb Dead player death
//   node scripts/take-animation.mts <from.glb> <animation> --into <model.glb> [options]
//
// The first writes src/modules/game/assets/characters/player/animations/death.glb: that clip and
// nothing else (no mesh), called by what it plays (the names are in that folder's README). It
// will not write over a file that is there. --into adds the clip to <model.glb> under its own
// name, the rest of the file kept, and writes the file where it is: a download from Meshy, before
// `pnpm asset:add` brings it in, so a definition's `clips` can keep naming it. Run it with only
// <from.glb> to list the animations in a file.
//
// The clip is fitted to the character's own skeleton (its model.glb, or <model.glb>). Two exports
// of the same character are not rigged alike: Meshy puts the joints a few centimetres apart and
// turns the bones a few degrees differently each time, and a clip played on a skeleton it was not
// made for bends the body a little wrong everywhere (and squeezes it: the bones' lengths come with
// the clip). So every bone is made to turn, from how the new skeleton rests, as much as it turned
// from how the old one rested; the hips travel as far, scaled to how high the new ones are; and
// each foot is put back where it was, its leg bent to reach. It is for another export of the
// same character: both files must name their bones alike, and be about the same size.
//
// That holds while the two rest alike. A model that rests in another pose (its arms down in an A
// where the old ones were out in a T) needs:
//
//   --like Walking,Running   clips both files have, the same motion Meshy fitted to each: every
//                            bone is fitted as Meshy fitted those (its turn is the old one's times
//                            a turn learnt from them, which they hold to within a few degrees)
//   --by-pose                with no clip both files have: the arms, hands and fingers are fitted
//                            as if the model rested as the other does, each bone turned first the
//                            way the other's points (arms down in an A raised to its T)
//   --own-stride             the feet are not put back where they were: the legs turn as fitted,
//                            so a clip that moves takes the new legs' length, as Meshy's own do
//   --fingers Walking,Running  the bones the clip does not move (fingers, where the old skeleton
//                            had none) held as they are on average in those clips of the model

import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type Animation,
  type Document,
  type Node,
  NodeIO,
  type TypedArray,
} from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { Matrix4, Quaternion, Vector3 } from 'three';

const CHARACTERS = fileURLToPath(
  new URL('../src/modules/game/assets/characters/', import.meta.url),
);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** What `map` holds for `key`, which it must: the script is wrong, not the file, if it doesn't. */
function lookup<K, V>(map: ReadonlyMap<K, V>, key: K): V {
  const value = map.get(key);
  if (value === undefined) {
    throw new Error(`Nothing for ${String(key)}`);
  }

  return value;
}

/** How a clip moves one node one way: its keys' times and values, and whether it steps. */
interface Track {
  times: TypedArray;
  values: TypedArray;
  step: boolean;
}

/** What a clip does to one node. */
interface NodeTracks {
  rotation?: Track;
  translation?: Track;
}

const args = process.argv.slice(2);

/** The value given after `flag` (taken out of the arguments with it), if it was given. */
function option(flag: string): string | undefined {
  const at = args.indexOf(flag);
  if (at < 0) {
    return undefined;
  }
  const [, value] = args.splice(at, 2);
  if (!value || value.startsWith('--')) {
    fail(`${flag} needs a value.`);
  }

  return value;
}

/** Whether `flag` was given (taken out of the arguments). */
function given(flag: string): boolean {
  const at = args.indexOf(flag);
  if (at >= 0) {
    args.splice(at, 1);
  }

  return at >= 0;
}

const into = option('--into');
const like = option('--like')?.split(',') ?? [];
const fingersFrom = option('--fingers')?.split(',') ?? [];
const ownStride = given('--own-stride');
const byPose = given('--by-pose');
const [from, animation, character, file] = args;
const unknown = args.filter((arg) => arg.startsWith('--'));

if (unknown.length > 0 || args.length > (into ? 2 : 4)) {
  fail(`Not understood: ${(unknown.length > 0 ? unknown : args.slice(into ? 2 : 4)).join(' ')}`);
}

if (!from || !existsSync(from)) {
  fail(
    'Usage: node scripts/take-animation.mts <from.glb> <animation> (<character> <file> | --into <model.glb>) [--like <clips> | --by-pose] [--own-stride] [--fingers <clips>]',
  );
}

if (byPose && like.length > 0) {
  fail('--by-pose is for files with no clip in common: give it or --like, not both.');
}

const source = await io.read(resolve(from));
const clips = source.getRoot().listAnimations();
const names = clips.map((clip) => clip.getName()).join(', ');

if (!animation) {
  console.log(`The animations in ${from}: ${names || 'none'}`);
  process.exit(0);
}

const clip = clips.find((candidate) => candidate.getName() === animation);
const modelPath = into ? resolve(into) : join(CHARACTERS, character ?? '', 'model.glb');
const outPath = into ? modelPath : join(CHARACTERS, character ?? '', 'animations', `${file}.glb`);
/** What the fitted clip is called: what it plays, or into a model its own name. */
const fittedName = into ? animation : file;

if (!clip) {
  fail(`No animation "${animation}" in ${from}. It has: ${names || 'none'}`);
}
if (!into && (!character || !file)) {
  fail('Say whose it is and what it plays: … <character> <file>, such as: player death');
}
if (!existsSync(modelPath)) {
  fail(`No model to fit it to: ${modelPath}`);
}
if (!into && existsSync(outPath)) {
  fail(`${outPath} is already there. Remove it first if this is to take its place.`);
}

interface KeysAround {
  before: number;
  after: number;
  share: number;
}

/** The keys either side of `time`, and how far from the one before to the one after it is. */
function keysAround({ times, step }: Track, time: number): KeysAround {
  let after = 0;
  while (after < times.length - 1 && times[after] < time) {
    after++;
  }
  const before = Math.max(0, times[after] <= time ? after : after - 1);
  const span = times[after] - times[before];
  const share = step || span <= 0 ? 0 : (time - times[before]) / span;

  return { before, after, share };
}

/** A rotation track's value at `time`: between the keys either side of it. */
function turnAt(track: Track, time: number): Quaternion {
  const { before, after, share } = keysAround(track, time);
  const key = (index: number) => new Quaternion().fromArray(track.values, index * 4);

  return key(before).slerp(key(after), share);
}

/** A translation track's value at `time`. */
function placeAt(track: Track, time: number): Vector3 {
  const { before, after, share } = keysAround(track, time);
  const key = (index: number) => new Vector3().fromArray(track.values, index * 3);

  return key(before).lerp(key(after), share);
}

/** What `moving` does to each node it moves, by the node's name. */
function tracksOf(moving: Animation): Map<string, NodeTracks> {
  const found = new Map<string, NodeTracks>();
  for (const channel of moving.listChannels()) {
    const node = channel.getTargetNode();
    const path = channel.getTargetPath();
    const sampler = channel.getSampler();
    const interpolation = sampler?.getInterpolation();

    if (!node || !sampler || (path !== 'rotation' && path !== 'translation')) {
      continue;
    }
    if (interpolation !== 'LINEAR' && interpolation !== 'STEP') {
      fail(`"${moving.getName()}" is keyed in ${interpolation}, which this does not read.`);
    }

    const input = sampler.getInput()?.getArray();
    const output = sampler.getOutput()?.getArray();
    if (!input || !output) {
      fail(`"${moving.getName()}" has a track with no keys.`);
    }

    const track = found.get(node.getName()) ?? {};
    track[path] = { times: input, values: output, step: interpolation === 'STEP' };
    found.set(node.getName(), track);
  }

  return found;
}

/** What the clip does to each node it moves, by the node's name. */
const tracks = tracksOf(clip);

const times = [
  ...new Set(
    [...tracks.values()].flatMap(({ rotation, translation }) =>
      [rotation, translation].flatMap((track) => (track ? Array.from(track.times) : [])),
    ),
  ),
].sort((a, b) => a - b);

const target = await io.read(modelPath);
if (
  into &&
  target
    .getRoot()
    .listAnimations()
    .some((own) => own.getName() === fittedName)
) {
  fail(`${into} has an animation called "${fittedName}" already.`);
}
const byName = (document: Document) =>
  new Map(
    document
      .getRoot()
      .listNodes()
      .map((node) => [node.getName(), node]),
  );
const sourceNodes = byName(source);
const quaternion = (values: ArrayLike<number>) => new Quaternion().fromArray(values);
const vector = (values: ArrayLike<number>) => new Vector3().fromArray(values);
const matrix = (values: ArrayLike<number>) => new Matrix4().fromArray(values);
const turnOf = (placed: Matrix4) =>
  new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(placed));
const placeOf = (placed: Matrix4) => new Vector3().setFromMatrixPosition(placed);
const swing = (from: Vector3, to: Vector3) =>
  new Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());

/** The model's bones the clip turns, parents before children. */
const bones: Node[] = [];
target
  .getRoot()
  .listScenes()[0]
  ?.traverse((node) => {
    if (tracks.get(node.getName())?.rotation && sourceNodes.has(node.getName())) {
      bones.push(node);
    }
  });
const turned = new Set(bones);
const left = [...tracks.keys()].filter((name) => !bones.some((bone) => bone.getName() === name));

if (bones.length === 0) {
  fail(`None of the bones "${animation}" moves is in ${modelPath}: the two are not rigged alike.`);
}

/** Each bone as it rests in each file. A file rests as its mesh was made: Meshy's do. */
const rests = new Map(
  bones.map((bone) => {
    const old = matrix(lookup(sourceNodes, bone.getName()).getWorldMatrix());
    const rest = matrix(bone.getWorldMatrix());

    return [
      bone,
      {
        unrest: old.clone().invert(),
        turn: turnOf(rest),
        place: placeOf(rest),
        apart: turnOf(old).angleTo(turnOf(rest)),
      },
    ];
  }),
);

/** The bones of the arms, down to the fingertips: what rests in a T in one file and an A in another. */
const ARM = /arm|hand/i;

/** Which way a bone points at rest: from its joint to its first child's that both files have. */
interface RestWays {
  own: Vector3;
  old: Vector3;
}

/** The way `bone` points at rest in the model and in the other file; `null` at a chain's end. */
function restWaysOf(bone: Node): RestWays | null {
  const old = lookup(sourceNodes, bone.getName());
  const child = bone.listChildren().find((own) => sourceNodes.has(own.getName()));
  const oldChild = child && lookup(sourceNodes, child.getName());

  return child && oldChild?.getParentNode() === old
    ? {
        own: vector(child.getWorldTranslation()).sub(vector(bone.getWorldTranslation())),
        old: vector(oldChild.getWorldTranslation()).sub(vector(old.getWorldTranslation())),
      }
    : null;
}

if (byPose) {
  // Parents come first: a bone at a chain's end (a fingertip) is turned as the one above it is.
  const raised = new Map<Node, Quaternion>();
  for (const bone of bones) {
    if (ARM.test(bone.getName())) {
      const ways = restWaysOf(bone);
      const above = bone.getParentNode();
      const raise = ways
        ? swing(ways.own, ways.old)
        : ((above && raised.get(above)) ?? new Quaternion());
      raised.set(bone, raise);
      lookup(rests, bone).turn.premultiply(raise);
    }
  }
}

/**
 * The bones that carry the whole body (the hips): the clip moves them, and nothing it turns is
 * above them. They travel as far as they did, scaled to how high the model's own are.
 */
const carriers = new Map<
  Node,
  { track: Track; from: Vector3; oldTurn: Quaternion; turnBack: Quaternion; scale: number }
>();
for (const bone of bones) {
  const track = lookup(tracks, bone.getName()).translation;
  const old = lookup(sourceNodes, bone.getName());
  const [oldParent, parent] = [old.getParentNode(), bone.getParentNode()];
  const [oldHeight, height] = [old.getWorldTranslation()[1], bone.getWorldTranslation()[1]];

  if (track && !(parent && turned.has(parent))) {
    carriers.set(bone, {
      track,
      from: vector(old.getTranslation()),
      oldTurn: quaternion(oldParent?.getWorldRotation() ?? [0, 0, 0, 1]),
      turnBack: quaternion(parent?.getWorldRotation() ?? [0, 0, 0, 1]).invert(),
      scale:
        ((oldParent?.getWorldScale()[0] ?? 1) / (parent?.getWorldScale()[0] ?? 1)) *
        (Math.abs(oldHeight) > 1e-6 ? height / oldHeight : 1),
    });
  }
}

/** The legs: a foot, and the two bones above it, when the clip turns all three. */
const legs = bones.flatMap((foot): [Node, Node, Node][] => {
  const lower = foot.getParentNode();
  const upper = lower?.getParentNode();
  const isFoot = /foot/i.test(foot.getName()) && !/foot/i.test(lower?.getName() ?? '');

  return isFoot && upper && lower && turned.has(upper) && turned.has(lower)
    ? [[upper, lower, foot]]
    : [];
});

/** Where a node is at `time`, in its file's space, with all above it (`known` keeps each). */
type Placer = (node: Node, time: number, known: Map<Node, Matrix4>) => Matrix4;

/** Where the nodes of a file are as `moving` (a clip's tracks) moves them. */
function posedBy(moving: ReadonlyMap<string, NodeTracks>): Placer {
  const placed: Placer = (node, time, known) => {
    if (!known.has(node)) {
      const track = moving.get(node.getName()) ?? {};
      const parent = node.getParentNode();
      const own = new Matrix4().compose(
        track.translation ? placeAt(track.translation, time) : vector(node.getTranslation()),
        track.rotation ? turnAt(track.rotation, time) : quaternion(node.getRotation()),
        vector(node.getScale()),
      );

      known.set(node, parent ? placed(parent, time, known).clone().multiply(own) : own);
    }

    return lookup(known, node);
  };

  return placed;
}

/** Where a node of the old file is at `time`, in the model's space, with all above it. */
const placedAt = posedBy(tracks);

/** The turn halfway among `turns`, each taken the way round nearer the first. */
function average(turns: Quaternion[]): Quaternion {
  const sum = new Quaternion(0, 0, 0, 0);
  for (const turn of turns) {
    const way = turn.dot(turns[0]) < 0 ? -1 : 1;
    sum.set(sum.x + way * turn.x, sum.y + way * turn.y, sum.z + way * turn.z, sum.w + way * turn.w);
  }

  return sum.normalize();
}

/** A clip's length: its last key. */
const lengthOf = (moving: Animation) =>
  Math.max(...moving.listSamplers().map((sampler) => sampler.getInput()?.getMax([])[0] ?? 0));

/** A clip of `document` by its name, which it must have. */
function clipOf(document: Document, name: string, why: string): Animation {
  return (
    document
      .getRoot()
      .listAnimations()
      .find((candidate) => candidate.getName() === name) ??
    fail(`${why} ${name}: no such clip in ${document === source ? from : modelPath}.`)
  );
}

/** How many frames of each --like clip the turns are learnt from. */
const LEARN_FRAMES = 60;

/**
 * With --like: each bone's turn in the model is the old one's times a turn of its own, learnt
 * from clips both files have (one motion, fitted to each skeleton by Meshy): over their frames,
 * the turn that takes the old bone's to the model's. Meshy fits a clip so, and it holds over
 * the frames to within a few degrees (the legs, which Meshy also bends to reach, and the
 * shoulders, turned a little differently from one of its clips to the next, stray most).
 */
const learnt = new Map<Node, Quaternion>();
const strays = new Map<Node, number>();
if (like.length > 0) {
  const samples = new Map(bones.map((bone): [Node, Quaternion[]] => [bone, []]));
  for (const name of like) {
    const [oldClip, ownClip] = [clipOf(source, name, '--like'), clipOf(target, name, '--like')];
    const [oldAt, ownAt] = [posedBy(tracksOf(oldClip)), posedBy(tracksOf(ownClip))];
    const end = Math.min(lengthOf(oldClip), lengthOf(ownClip));
    for (let frame = 0; frame <= LEARN_FRAMES; frame++) {
      const time = (end * frame) / LEARN_FRAMES;
      const [oldKnown, ownKnown] = [new Map<Node, Matrix4>(), new Map<Node, Matrix4>()];
      for (const bone of bones) {
        const was = turnOf(oldAt(lookup(sourceNodes, bone.getName()), time, oldKnown));
        const is = turnOf(ownAt(bone, time, ownKnown));
        lookup(samples, bone).push(was.invert().multiply(is));
      }
    }
  }
  for (const [bone, turns] of samples) {
    const kept = average(turns);
    learnt.set(bone, kept);
    strays.set(bone, Math.max(...turns.map((turn) => turn.angleTo(kept))));
  }
}

/**
 * With --fingers: the model's bones the clip does not move but those clips of the model do (its
 * fingers, where the old skeleton had none), each held as it is on average in them.
 */
const held = new Map<Node, Quaternion>();
const fingerKeys = new Map<Node, Quaternion[]>();
for (const channel of fingersFrom.flatMap((name) =>
  clipOf(target, name, '--fingers').listChannels(),
)) {
  const node = channel.getTargetNode();
  const values = channel.getSampler()?.getOutput()?.getArray();
  if (node && !turned.has(node) && channel.getTargetPath() === 'rotation' && values) {
    const keys = fingerKeys.get(node) ?? [];
    for (let index = 0; index < values.length; index += 4) {
      keys.push(quaternion(values.slice(index, index + 4)));
    }
    fingerKeys.set(node, keys);
  }
}
for (const [node, turns] of fingerKeys) {
  held.set(node, average(turns));
}

/** How far a rest pose may point a bone away from the other's before the fit is warned about. */
const REST_POSE_APART = (15 * Math.PI) / 180;

/** The bone that points furthest from where it points in the other file's rest, and how far. */
interface PoseApart {
  bone: string;
  angle: number;
}

/** Each bone's way from its joint to its first child's, at rest in both files: the worst apart. */
function restPoseApart(): PoseApart {
  let worst: PoseApart = { bone: '', angle: 0 };
  for (const bone of bones) {
    const ways = restWaysOf(bone);
    const angle = ways ? ways.own.angleTo(ways.old) : 0;
    if (angle > worst.angle) {
      worst = { bone: bone.getName(), angle };
    }
  }

  return worst;
}

interface HangParams {
  turn?: Quaternion;
  place?: Vector3;
}

/** A node of the model under what is `above` it, turned to `turn` (in the model's space). */
function hang(
  above: Matrix4,
  node: Node,
  { turn, place = vector(node.getTranslation()) }: HangParams,
): Matrix4 {
  const own = turn ? turnOf(above).invert().multiply(turn) : quaternion(node.getRotation());

  return above.clone().multiply(new Matrix4().compose(place, own, vector(node.getScale())));
}

const rotations = new Map(bones.map((bone): [Node, number[]] => [bone, []]));
const travels = new Map([...carriers.keys()].map((bone): [Node, number[]] => [bone, []]));
let short = 0;

for (const time of times) {
  // What the old clip does to the part of the body that goes with each bone, from how it
  // rests: the model's own bone turns as much, from how it rests itself.
  const known = new Map<Node, Matrix4>();
  const moves = new Map(
    bones.map((bone) => [
      bone,
      placedAt(lookup(sourceNodes, bone.getName()), time, known)
        .clone()
        .multiply(lookup(rests, bone).unrest),
    ]),
  );
  const turns = new Map(
    bones.map((bone) => [
      bone,
      learnt.size > 0
        ? turnOf(placedAt(lookup(sourceNodes, bone.getName()), time, known)).multiply(
            lookup(learnt, bone),
          )
        : turnOf(lookup(moves, bone)).multiply(lookup(rests, bone).turn),
    ]),
  );
  const places = new Map(
    [...carriers].map(([bone, { track, from, oldTurn, turnBack, scale }]) => [
      bone,
      placeAt(track, time)
        .sub(from)
        .applyQuaternion(oldTurn)
        .multiplyScalar(scale)
        .applyQuaternion(turnBack)
        .add(vector(bone.getTranslation())),
    ]),
  );

  const placed = new Map<Node, Matrix4>();
  const settle = (node: Node | null): Matrix4 => {
    if (!node) {
      return new Matrix4();
    }
    if (!placed.has(node)) {
      const above = settle(node.getParentNode());

      placed.set(node, hang(above, node, { turn: turns.get(node), place: places.get(node) }));
    }

    return lookup(placed, node);
  };

  // Turning alike is not standing alike: the two skeletons' knees and ankles are not at the
  // same places in the body, so the same turns leave the feet somewhere else, off the floor.
  // Each foot goes where it was (it is turned as it was, so all of it is), and the leg bends
  // to reach, its knee kept the way it pointed. Meshy fits a clip to a skeleton the same way.
  // With --own-stride they stay where the legs, turned as learnt, take them.
  for (const [upper, lower, foot] of ownStride ? [] : legs) {
    const thigh = hang(settle(upper.getParentNode()), upper, { turn: turns.get(upper) });
    const shin = hang(thigh, lower, { turn: turns.get(lower) });
    const [hip, knee] = [placeOf(thigh), placeOf(shin)];
    const ankle = vector(foot.getTranslation()).applyMatrix4(shin);
    const wanted = lookup(rests, foot).place.clone().applyMatrix4(lookup(moves, foot)).sub(hip);
    const [thighLong, shinLong] = [hip.distanceTo(knee), knee.distanceTo(ankle)];
    const reach = Math.min(
      Math.max(wanted.length(), Math.abs(thighLong - shinLong) + 1e-4),
      thighLong + shinLong - 1e-4,
    );
    const along = wanted.clone().normalize();
    const forward = (thighLong ** 2 - shinLong ** 2 + reach ** 2) / (2 * reach);
    const bent = knee.clone().sub(hip);
    const aside = bent.clone().addScaledVector(along, -bent.dot(along));
    const kneeNow = hip
      .clone()
      .addScaledVector(along, forward)
      .addScaledVector(aside.normalize(), Math.sqrt(Math.max(0, thighLong ** 2 - forward ** 2)));
    const ankleNow = hip.clone().addScaledVector(along, reach);

    short = Math.max(short, Math.abs(wanted.length() - reach));
    turns.set(upper, swing(bent, kneeNow.clone().sub(hip)).multiply(lookup(turns, upper)));
    turns.set(lower, swing(ankle.sub(knee), ankleNow.sub(kneeNow)).multiply(lookup(turns, lower)));
  }

  for (const bone of bones) {
    const local = turnOf(settle(bone.getParentNode())).invert().multiply(lookup(turns, bone));
    const keys = lookup(rotations, bone);
    const last = keys.length >= 4 ? quaternion(keys.slice(-4)) : null;

    // The same turn either way round: keep to the side the key before was on.
    if (last && last.dot(local) < 0) {
      local.set(-local.x, -local.y, -local.z, -local.w);
    }
    keys.push(...local.normalize().toArray());
    travels.get(bone)?.push(...lookup(places, bone).toArray());
  }
}

// The model's file without its mesh is the clip's file: the same bones, by the same names.
// An animation's keys outlive it unless its channels and samplers go first. --into keeps it all.
const root = target.getRoot();
if (!into) {
  for (const property of [
    ...root.listAnimations().flatMap((own) => [...own.listChannels(), ...own.listSamplers(), own]),
    ...root.listMeshes(),
    ...root.listSkins(),
    ...root.listMaterials(),
    ...root.listTextures(),
  ]) {
    property.dispose();
  }
  for (const extension of root.listExtensionsUsed()) {
    extension.dispose();
  }
  await target.transform(prune({ keepLeaves: true }));
}

const buffer = root.listBuffers()[0] ?? target.createBuffer();
const numbers = (type: 'SCALAR' | 'VEC3' | 'VEC4', values: number[]) =>
  target.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buffer);
const keyTimes = numbers('SCALAR', times);
const fitted = target.createAnimation(fittedName);

interface AddParams {
  path: 'rotation' | 'translation';
  values: number[];
  /** The keys' times, if not the clip's every key's. */
  at?: ReturnType<typeof numbers>;
}

const add = (bone: Node, { path, values, at = keyTimes }: AddParams) => {
  const sampler = target
    .createAnimationSampler()
    .setInput(at)
    .setOutput(numbers(path === 'rotation' ? 'VEC4' : 'VEC3', values))
    .setInterpolation('LINEAR');

  fitted.addSampler(sampler);
  fitted.addChannel(
    target.createAnimationChannel().setTargetNode(bone).setTargetPath(path).setSampler(sampler),
  );
};

for (const bone of bones) {
  add(bone, { path: 'rotation', values: lookup(rotations, bone) });
  const travel = travels.get(bone);
  if (travel) {
    add(bone, { path: 'translation', values: travel });
  }
}
// A bone held still needs a key at either end, not one at every time the clip has.
const ends = held.size > 0 ? numbers('SCALAR', [times[0], times.at(-1) ?? times[0]]) : keyTimes;
for (const [node, turn] of held) {
  add(node, { path: 'rotation', values: [...turn.toArray(), ...turn.toArray()], at: ends });
}

writeFileSync(outPath, await io.writeBinary(target));

const inDegrees = (angle: number) => ((angle * 180) / Math.PI).toFixed(1);
const apart = Math.max(...[...rests.values()].map(({ apart: angle }) => angle));
const degrees = inDegrees(apart);
console.log(
  into
    ? `${into}: "${fittedName}" added, ${(times.at(-1) ?? 0).toFixed(2)} s, ${bones.length} bones.`
    : `${character}/animations/${file}.glb: "${animation}", ${(times.at(-1) ?? 0).toFixed(2)} s, ${bones.length} bones.`,
);
if (learnt.size > 0) {
  const worst = [...strays]
    .sort(([, one], [, other]) => other - one)
    .slice(0, 4)
    .map(([bone, angle]) => `${bone.getName()} ${inDegrees(angle)}°`);
  console.log(
    `Fitted as Meshy fitted ${like.join(', ')}: each bone's turn learnt from them strays at most ${worst.join(', ')}.`,
  );
} else {
  console.log(
    apart > 0.002
      ? `The two skeletons rest up to ${degrees}° apart: the clip was fitted to the model's.`
      : 'The two skeletons rest alike: the clip is as it was.',
  );
  const pose = restPoseApart();
  if (byPose) {
    console.log('The arms were fitted from the pose the other file rests in (--by-pose).');
  } else if (pose.angle > REST_POSE_APART) {
    console.warn(
      `The two rest in other poses (${pose.bone} points ${inDegrees(pose.angle)}° away): fitted so, the clip bends the body wrong. Give --like and a clip both files have, or --by-pose with none.`,
    );
  }
}
console.log(
  ownStride
    ? 'The feet were left where the legs take them (--own-stride).'
    : legs.length > 0
      ? `${legs.length} feet put where they were${short > 0.005 ? `, but for ${(short * 100).toFixed(1)} cm at the worst: the model's legs are not the length for it` : ''}.`
      : 'No feet found by name (…Foot): the legs were turned as they were, and may not reach the floor.',
);
if (held.size > 0) {
  console.log(
    `${held.size} bones the clip does not move held as they are on average in ${fingersFrom.join(', ')}.`,
  );
}
if (left.length > 0) {
  console.warn(`Not in the model, so left out: ${left.join(', ')}`);
}
