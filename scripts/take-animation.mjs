// Takes one animation out of a .glb (an earlier export of a character, a Meshy "All Added" file)
// and gives it to a character as a file of its own:
//
//   node scripts/take-animation.mjs <from.glb> <animation> <character> <file>
//   node scripts/take-animation.mjs old-player.glb Dead player death
//
// writes src/modules/game/assets/characters/player/animations/death.glb: that clip and nothing
// else (no mesh), called by what it plays (the names are in that folder's README). Run it with
// only <from.glb> to list the animations in a file.
//
// The clip is fitted to the character's own skeleton (its model.glb). Two exports of the same
// character are not rigged alike: Meshy puts the joints a few centimetres apart and turns the
// bones a few degrees differently each time, and a clip played on a skeleton it was not made for
// bends the body a little wrong everywhere (and squeezes it: the bones' lengths come with the
// clip). So every bone is made to turn, from how the new skeleton rests, as much as it turned
// from how the old one rested; the hips travel as far, scaled to how high the new ones are; and
// each foot is put back where it was, its leg bent to reach. It is for another export of the
// same character: both files must name their bones alike, and be about the same size.

import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { Matrix4, Quaternion, Vector3 } from 'three';

const CHARACTERS = fileURLToPath(
  new URL('../src/modules/game/assets/characters/', import.meta.url),
);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

function fail(message) {
  console.error(message);
  process.exit(1);
}

const [from, animation, character, file] = process.argv.slice(2);

if (!from || !existsSync(from)) {
  fail('Usage: node scripts/take-animation.mjs <from.glb> <animation> <character> <file>');
}

const source = await io.read(resolve(from));
const clips = source.getRoot().listAnimations();
const names = clips.map((clip) => clip.getName()).join(', ');

if (!animation) {
  console.log(`The animations in ${from}: ${names || 'none'}`);
  process.exit(0);
}

const clip = clips.find((candidate) => candidate.getName() === animation);
const modelPath = join(CHARACTERS, character ?? '', 'model.glb');
const outPath = join(CHARACTERS, character ?? '', 'animations', `${file}.glb`);

if (!clip) {
  fail(`No animation "${animation}" in ${from}. It has: ${names || 'none'}`);
}
if (!character || !file) {
  fail('Say whose it is and what it plays: … <character> <file>, such as: player death');
}
if (!existsSync(modelPath)) {
  fail(`No model to fit it to: ${modelPath}`);
}
if (existsSync(outPath)) {
  fail(`${outPath} is already there. Remove it first if this is to take its place.`);
}

/** A track's value at `time`: between the keys either side of it. */
function sample({ times, values, size, step }, time) {
  let after = 0;
  while (after < times.length - 1 && times[after] < time) {
    after++;
  }
  const before = Math.max(0, times[after] <= time ? after : after - 1);
  const at = (key) => Array.from(values.slice(key * size, key * size + size));
  const span = times[after] - times[before];
  const share = step || span <= 0 ? 0 : (time - times[before]) / span;

  if (size === 4) {
    return new Quaternion(...at(before)).slerp(new Quaternion(...at(after)), share);
  }

  return new Vector3(...at(before)).lerp(new Vector3(...at(after)), share);
}

/** What the clip does to each node it moves, by the node's name. */
const tracks = new Map();
for (const channel of clip.listChannels()) {
  const node = channel.getTargetNode();
  const path = channel.getTargetPath();
  const sampler = channel.getSampler();
  const interpolation = sampler?.getInterpolation();

  if (!node || !sampler || (path !== 'rotation' && path !== 'translation')) {
    continue;
  }
  if (interpolation !== 'LINEAR' && interpolation !== 'STEP') {
    fail(`"${animation}" is keyed in ${interpolation}, which this does not read.`);
  }

  const track = tracks.get(node.getName()) ?? {};
  track[path] = {
    times: sampler.getInput().getArray(),
    values: sampler.getOutput().getArray(),
    size: path === 'rotation' ? 4 : 3,
    step: interpolation === 'STEP',
  };
  tracks.set(node.getName(), track);
}

const times = [
  ...new Set(
    [...tracks.values()].flatMap((track) =>
      Object.values(track).flatMap(({ times: keys }) => Array.from(keys)),
    ),
  ),
].sort((a, b) => a - b);

const target = await io.read(modelPath);
const byName = (document) =>
  new Map(
    document
      .getRoot()
      .listNodes()
      .map((node) => [node.getName(), node]),
  );
const sourceNodes = byName(source);
const quaternion = (values) => new Quaternion(...values);
const vector = (values) => new Vector3(...values);
const matrix = (values) => new Matrix4().fromArray(values);
const turnOf = (placed) =>
  new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(placed));
const placeOf = (placed) => new Vector3().setFromMatrixPosition(placed);
const swing = (from, to) =>
  new Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());

/** The model's bones the clip turns, parents before children. */
const bones = [];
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
    const old = matrix(sourceNodes.get(bone.getName()).getWorldMatrix());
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

/**
 * The bones that carry the whole body (the hips): the clip moves them, and nothing it turns is
 * above them. They travel as far as they did, scaled to how high the model's own are.
 */
const carriers = new Map();
for (const bone of bones) {
  const track = tracks.get(bone.getName()).translation;
  const old = sourceNodes.get(bone.getName());
  const [oldParent, parent] = [old.getParentNode(), bone.getParentNode()];
  const [oldHeight, height] = [old.getWorldTranslation()[1], bone.getWorldTranslation()[1]];

  if (track && !turned.has(parent)) {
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
const legs = bones
  .filter((bone) => /foot/i.test(bone.getName()) && !/foot/i.test(bone.getParentNode()?.getName()))
  .map((foot) => [foot.getParentNode()?.getParentNode(), foot.getParentNode(), foot])
  .filter(([upper, lower]) => turned.has(upper) && turned.has(lower));

/** Where a node of the old file is at `time`, in the model's space, with all above it. */
function placedAt(node, time, known) {
  if (!known.has(node)) {
    const track = tracks.get(node.getName()) ?? {};
    const parent = node.getParentNode();
    const own = new Matrix4().compose(
      track.translation ? sample(track.translation, time) : vector(node.getTranslation()),
      track.rotation ? sample(track.rotation, time) : quaternion(node.getRotation()),
      vector(node.getScale()),
    );

    known.set(node, parent ? placedAt(parent, time, known).clone().multiply(own) : own);
  }

  return known.get(node);
}

/** A node of the model under what is `above` it, turned to `turn` (in the model's space). */
function hang(above, node, { turn, place = vector(node.getTranslation()) }) {
  const own = turn ? turnOf(above).invert().multiply(turn) : quaternion(node.getRotation());

  return above.clone().multiply(new Matrix4().compose(place, own, vector(node.getScale())));
}

const rotations = new Map(bones.map((bone) => [bone, []]));
const travels = new Map([...carriers.keys()].map((bone) => [bone, []]));
let short = 0;

for (const time of times) {
  // What the old clip does to the part of the body that goes with each bone, from how it
  // rests: the model's own bone turns as much, from how it rests itself.
  const known = new Map();
  const moves = new Map(
    bones.map((bone) => [
      bone,
      placedAt(sourceNodes.get(bone.getName()), time, known)
        .clone()
        .multiply(rests.get(bone).unrest),
    ]),
  );
  const turns = new Map(
    bones.map((bone) => [bone, turnOf(moves.get(bone)).multiply(rests.get(bone).turn)]),
  );
  const places = new Map(
    [...carriers].map(([bone, { track, from, oldTurn, turnBack, scale }]) => [
      bone,
      sample(track, time)
        .sub(from)
        .applyQuaternion(oldTurn)
        .multiplyScalar(scale)
        .applyQuaternion(turnBack)
        .add(vector(bone.getTranslation())),
    ]),
  );

  const placed = new Map();
  const settle = (node) => {
    if (!placed.has(node)) {
      const parent = node.getParentNode();
      const above = parent ? settle(parent) : new Matrix4();

      placed.set(node, hang(above, node, { turn: turns.get(node), place: places.get(node) }));
    }

    return placed.get(node);
  };

  // Turning alike is not standing alike: the two skeletons' knees and ankles are not at the
  // same places in the body, so the same turns leave the feet somewhere else, off the floor.
  // Each foot goes where it was (it is turned as it was, so all of it is), and the leg bends
  // to reach, its knee kept the way it pointed. Meshy fits a clip to a skeleton the same way.
  for (const [upper, lower, foot] of legs) {
    const thigh = hang(settle(upper.getParentNode()), upper, { turn: turns.get(upper) });
    const shin = hang(thigh, lower, { turn: turns.get(lower) });
    const [hip, knee] = [placeOf(thigh), placeOf(shin)];
    const ankle = vector(foot.getTranslation()).applyMatrix4(shin);
    const wanted = rests.get(foot).place.clone().applyMatrix4(moves.get(foot)).sub(hip);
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
    turns.set(upper, swing(bent, kneeNow.clone().sub(hip)).multiply(turns.get(upper)));
    turns.set(lower, swing(ankle.sub(knee), ankleNow.sub(kneeNow)).multiply(turns.get(lower)));
  }

  for (const bone of bones) {
    const parent = bone.getParentNode();
    const local = turnOf(parent ? settle(parent) : new Matrix4())
      .invert()
      .multiply(turns.get(bone));
    const keys = rotations.get(bone);
    const last = keys.length >= 4 ? quaternion(keys.slice(-4)) : null;

    // The same turn either way round: keep to the side the key before was on.
    if (last && last.dot(local) < 0) {
      local.set(-local.x, -local.y, -local.z, -local.w);
    }
    keys.push(...local.normalize().toArray());
    travels.get(bone)?.push(...places.get(bone).toArray());
  }
}

// The model's file without its mesh is the clip's file: the same bones, by the same names.
// An animation's keys outlive it unless its channels and samplers go first.
const root = target.getRoot();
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

const buffer = root.listBuffers()[0] ?? target.createBuffer();
const numbers = (type, values) =>
  target.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buffer);
const keyTimes = numbers('SCALAR', times);
const fitted = target.createAnimation(file);
const add = (bone, { path, values }) => {
  const sampler = target
    .createAnimationSampler()
    .setInput(keyTimes)
    .setOutput(numbers(path === 'rotation' ? 'VEC4' : 'VEC3', values))
    .setInterpolation('LINEAR');

  fitted.addSampler(sampler);
  fitted.addChannel(
    target.createAnimationChannel().setTargetNode(bone).setTargetPath(path).setSampler(sampler),
  );
};

for (const bone of bones) {
  add(bone, { path: 'rotation', values: rotations.get(bone) });
  if (travels.has(bone)) {
    add(bone, { path: 'translation', values: travels.get(bone) });
  }
}

writeFileSync(outPath, await io.writeBinary(target));

const apart = Math.max(...[...rests.values()].map(({ apart: angle }) => angle));
const degrees = ((apart * 180) / Math.PI).toFixed(1);
console.log(
  `${character}/animations/${file}.glb: "${animation}", ${times.at(-1).toFixed(2)} s, ${bones.length} bones.`,
);
console.log(
  apart > 0.002
    ? `The two skeletons rest up to ${degrees}° apart: the clip was fitted to the model's.`
    : 'The two skeletons rest alike: the clip is as it was.',
);
console.log(
  legs.length > 0
    ? `${legs.length} feet put where they were${short > 0.005 ? `, but for ${(short * 100).toFixed(1)} cm at the worst: the model's legs are not the length for it` : ''}.`
    : 'No feet found by name (…Foot): the legs were turned as they were, and may not reach the floor.',
);
if (left.length > 0) {
  console.warn(`Not in the model, so left out: ${left.join(', ')}`);
}
