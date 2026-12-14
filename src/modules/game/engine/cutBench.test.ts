import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Document, type TypedArray } from '@gltf-transform/core';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  type BenchBody,
  crossCuts,
  cutBenchLines,
  type CutBenchPlan,
  loadBenchBody,
  loadBenchGeometry,
  randomPlane,
  runCutBench,
  runShapeChecks,
  shapeCheckLines,
} from '@/modules/game/engine/cutBench';
import { sphereWithGap } from '@/modules/game/engine/testShapes';
import { ASSETS_DIR, GLB, untexturedModel } from '@/modules/game/infra/assetFacts';
import { shrinkModel } from '@/modules/game/infra/assetShrink';

/** A little of everything, so the bench runs in a test's time. */
const SMALL: CutBenchPlan = {
  cuts: 4,
  warmUp: 1,
  sequence: 3,
  rays: 5,
  slowStep: 2,
  fastFlick: 3,
  steps: 3,
  poses: 3,
  spheres: [{ around: 8, down: 5 }],
  sphereCuts: 2,
  shapeCuts: 5,
};

/** A body of sorts: a skinned cylinder 1.8 tall on one bone, standing on the floor. */
function skinnedBody(): BenchBody {
  const geometry = new THREE.CylinderGeometry(0.3, 0.3, 1.8, 24, 6).translate(0, 0.9, 0);
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute(
    'skinIndex',
    new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4),
  );
  geometry.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4),
  );
  const bone = new THREE.Bone();
  const skinned = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
  skinned.add(bone);
  skinned.bind(new THREE.Skeleton([bone]));
  skinned.updateMatrixWorld(true);

  return { name: 'test body', skinned };
}

describe('randomPlane', () => {
  const box = new THREE.Box3(new THREE.Vector3(-1, 0, -2), new THREE.Vector3(1, 3, 2));

  it('is the same plane for the same draw, and another for the next', () => {
    const first = randomPlane({ box, seed: 1, draw: 4 });

    expect(randomPlane({ box, seed: 1, draw: 4 }).equals(first)).toBe(true);
    expect(randomPlane({ box, seed: 1, draw: 5 }).equals(first)).toBe(false);
    expect(randomPlane({ box, seed: 2, draw: 4 }).equals(first)).toBe(false);
  });

  it('goes through the box, at any angle', () => {
    for (let draw = 0; draw < 50; draw++) {
      const plane = randomPlane({ box, seed: 1, draw });

      expect(plane.normal.length()).toBeCloseTo(1);
      expect(plane.intersectsBox(box)).toBe(true);
    }
  });
});

describe('runCutBench', () => {
  it('times a cut, its stages, rays and posing, and says what the cuts left', async () => {
    let pauses = 0;
    const report = await runCutBench({
      body: skinnedBody(),
      plan: SMALL,
      pause: async () => {
        pauses += 1;
      },
    });

    expect(report.body).toEqual({
      name: 'test body',
      triangles: 24 * 6 * 2 + 24 * 2,
      vertices: expect.any(Number),
      height: expect.closeTo(1.8, 6),
    });
    expect(report.cut.cuts).toBe(4);
    expect(report.cut.time.worst).toBeGreaterThanOrEqual(report.cut.time.median);
    // The faces that close the cut are triangles the body did not have.
    expect(report.cut.added).toBeGreaterThan(0);
    expect(report.cut.heap).toBeNull();
    expect(report.stages.map(({ stage }) => stage).sort()).toEqual(
      ['copy', 'lumps', 'marks', 'pieces', 'points', 'recentre', 'split'].sort(),
    );
    expect(report.stages.map(({ median }) => median)).toEqual(
      report.stages.map(({ median }) => median).sort((a, b) => b - a),
    );
    expect(report.sequence).toMatchObject({ cuts: 3, pieces: 4, open: 0 });
    expect(report.scaling).toEqual([{ triangles: 2 * 8 * 4, median: expect.any(Number) }]);
    // A cylinder is one lump on either side of any cut: two pieces, one lump each.
    for (const count of report.pieces) {
      expect(count).toMatchObject({ pieces: 2, onSide: 1, crumbs: 0, lumps: 2 });
    }
    expect(report.flaws).toMatchObject({ pieces: 8, flawed: 0 });
    // The page is let draw itself between cuts.
    expect(pauses).toBeGreaterThanOrEqual(SMALL.warmUp + SMALL.cuts);
  });

  it('counts the heap a cut allocates where the runtime says', async () => {
    let bytes = 0;
    const report = await runCutBench({
      body: skinnedBody(),
      plan: SMALL,
      allocated: () => (bytes += 1000),
    });

    // Asked once before a run of nothing but cuts and once after: what is between, a cut each.
    expect(report.cut.cuts).toBeGreaterThan(1);
    expect(report.cut.heap).toBe(1000 / report.cut.cuts);
  });

  it('says it all in lines of text', async () => {
    const lines = cutBenchLines(await runCutBench({ body: skinnedBody(), plan: SMALL }));

    expect(lines[0]).toMatch(/^test body: 336 triangles, .* 1\.80 m tall \(seed 1\)$/);
    expect(lines).toContain('  Heap: not measured here');
    expect(lines.join('\n')).toMatch(/One cut of the body \(4 random cuts\): .* ms on average/);
    expect(lines.join('\n')).toMatch(/Physics points for the pieces +\d+\.\d\d ms/);
    expect(lines.join('\n')).toMatch(/Lumps: found, measured, joined +\d+\.\d\d ms/);
    expect(lines.join('\n')).toMatch(
      /Pieces a cut \(F1\): level at 0\.25 of its height: 2 pieces, 1 below, 0 crumbs, 2 lumps/,
    );
  });
});

describe('runShapeChecks', () => {
  it('cuts each test shape, the stem along its underside and the sphere with a gap', () => {
    const checks = runShapeChecks({ cuts: 5 });
    const [up, down] = checks.stem;
    const [throughGap, clearOfGap] = checks.gap;

    expect(checks.runs.map(({ run }) => run.pieces)).toEqual([6, 6, 6, 6, 6]);
    expect(checks.runs.map(({ run }) => run.closing.open)).toEqual([0, 0, 0, 0, 0]);
    expect(down.cutFace).toBeCloseTo(0.25);
    expect(up.cutFace).toBeCloseTo(0.25);
    for (const { sides } of [clearOfGap, throughGap]) {
      expect(sides.every((side) => side.cutFace > 1)).toBe(true);
    }
    const lines = shapeCheckLines(checks).join('\n');
    expect(lines).toMatch(/normal up: the stem's cut face 0\.2500/);
    expect(lines).toMatch(/box: 5 cuts, 6 pieces, 0 open .* \d+ outlines, 0 mended across a gap/);
  });
});

describe('crossCuts', () => {
  it('counts the open edges before and after each cut across a model', () => {
    expect(crossCuts({ name: 'box', geometry: new THREE.BoxGeometry(1, 1, 3), cuts: 3 })).toEqual({
      name: 'box',
      openEdges: 0,
      shells: 1,
      after: [0, 0, 0],
    });
    expect(crossCuts({ name: 'gap', geometry: sphereWithGap(0.01).geometry, cuts: 1 })).toEqual(
      expect.objectContaining({ openEdges: 3, shells: 1 }),
    );
  });

  it('leaves no edge of a weapon open that its model did not have, cut across it', async () => {
    // Before phase 2 of the slicer's plan, Iron reaper's three cuts left 0, 16 and 6 open.
    const folder = join(process.cwd(), ASSETS_DIR, 'weapons');
    const files = readdirSync(folder).filter((file) => file.endsWith('.glb'));

    /** Each model's cuts that left more open edges than it had. */
    const worse: Record<string, number[]> = {};
    for (const file of files) {
      const geometry = await loadBenchGeometry(await untexturedModel(join(folder, file)));
      const { openEdges, after } = crossCuts({ name: file, geometry, cuts: 3 });
      worse[file] = after.filter((left) => left > openEdges);
    }

    expect(files.length).toBeGreaterThan(0);
    expect(worse).toEqual(Object.fromEntries(files.map((file) => [file, []])));
  });
});

/** A box 1.8 tall skinned to one bone, as a .glb with 32-bit points. */
async function skinnedBoxFile(): Promise<Uint8Array> {
  const box = new THREE.BoxGeometry(0.6, 1.8, 0.4).translate(0, 0.9, 0);
  const count = box.getAttribute('position').count;
  const document = new Document();
  const buffer = document.createBuffer();
  const accessor = (type: 'SCALAR' | 'VEC3' | 'VEC4' | 'MAT4', array: TypedArray) =>
    document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const primitive = document
    .createPrimitive()
    .setAttribute(
      'POSITION',
      accessor('VEC3', new Float32Array(box.getAttribute('position').array)),
    )
    .setAttribute('JOINTS_0', accessor('VEC4', new Uint8Array(count * 4)))
    .setAttribute(
      'WEIGHTS_0',
      accessor('VEC4', new Float32Array(Array.from({ length: count }, () => [1, 0, 0, 0]).flat())),
    )
    .setIndices(accessor('SCALAR', new Uint16Array(box.getIndex()?.array ?? [])));
  const hips = document.createNode('Hips');
  const skin = document
    .createSkin()
    .addJoint(hips)
    .setInverseBindMatrices(accessor('MAT4', new Float32Array(new THREE.Matrix4().toArray())));
  const body = document
    .createNode('Body')
    .setMesh(document.createMesh('Body').addPrimitive(primitive))
    .setSkin(skin);
  document.createScene().addChild(hips).addChild(body);

  return GLB.writeBinary(document);
}

describe('loadBenchBody', () => {
  it('gives the skinned body of a model as shipped, back in 32-bit metres', async () => {
    const { bytes } = await shrinkModel(await skinnedBoxFile());
    const body = await loadBenchBody(bytes.slice().buffer, 'box');

    expect(body.name).toBe('box');
    expect(body.skinned.geometry.getAttribute('position').array).toBeInstanceOf(Float32Array);
    const report = await runCutBench({ body, plan: SMALL });
    expect(report.body.height).toBeCloseTo(1.8, 3);
  });

  it('says so when the model has no skinned mesh', async () => {
    const document = new Document();
    document.createScene().addChild(document.createNode('Empty'));
    const bytes = await GLB.writeBinary(document);

    await expect(loadBenchBody(bytes.slice().buffer, 'empty')).rejects.toThrow(
      'empty: no skinned mesh in the model',
    );
  });
});
