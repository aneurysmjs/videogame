import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CutMarks } from '@/modules/game/engine/cutLook';
import { dequantize } from '@/modules/game/engine/dequantize';
import {
  type CutPlane,
  type CutStage,
  type Sliceable,
  type SlicedSolid,
  sliceSolid,
  type StageTimer,
} from '@/modules/game/engine/fragments';
import { type Closing, measureGeometry, sliceGeometry } from '@/modules/game/engine/geometrySlicer';
import {
  areaOf,
  lumpsOf,
  openEdgesOf,
  openingOf,
  triangleCount,
  zeroAreaTriangles,
} from '@/modules/game/engine/meshChecks';
import { firstHit, type RayReach } from '@/modules/game/engine/meshRay';
import { createPosedMesh, type PosedMesh } from '@/modules/game/engine/pose';
import { STEM, stemWithCap, sphereWithGap, TEST_SOLIDS } from '@/modules/game/engine/testShapes';
import { chance } from '@/modules/game/lib/hash';

/**
 * The cut bench: what a cut costs and what it leaves, measured the same way wherever it runs.
 * `pnpm bench:cuts` (`scripts/bench-cuts.mts`) runs it in Node on the shipped models, and the
 * workbench's Cuts tab runs it in the browser (`benchInPage`, `engine/cutBenchPage.ts`), so a
 * phone can be timed on the very same work.
 * Every number of the slicer's review comes out of it; nothing here is used by the game.
 *
 * Its cuts are random but seeded (`chance`): the same seed cuts the same places every run.
 */

/** How much the bench measures: how many cuts, rays and poses, and of what. */
export interface CutBenchPlan {
  /** Cuts of the body timed, after `warmUp` that are not (the JIT settles first). */
  cuts: number;
  warmUp: number;
  /** Cuts in a row, each of one of the pieces so far, to see the triangles grow. */
  sequence: number;
  /** Rays timed against the body, one at a time. */
  rays: number;
  /** The rays of a step: the aim and one beam pass (a slow sweep), the aim and twelve (a flick). */
  slowStep: number;
  fastFlick: number;
  /** Steps timed for each of those. */
  steps: number;
  /** Times the body is posed. */
  poses: number;
  /** Spheres cut alone, for how the split grows with the mesh: segments round and down. */
  spheres: readonly SphereSegments[];
  /** Cuts of each of those. */
  sphereCuts: number;
  /** Cuts of each test shape, each of one of its pieces so far. */
  shapeCuts: number;
}

/** A sphere of `around × down` segments: `2 · around · (down − 1)` triangles. */
export interface SphereSegments {
  around: number;
  down: number;
}

/** What `pnpm bench:cuts` and the Cuts tab measure. */
export const CUT_BENCH: CutBenchPlan = {
  cuts: 60,
  warmUp: 5,
  sequence: 30,
  rays: 200,
  slowStep: 2,
  fastFlick: 13,
  steps: 30,
  poses: 50,
  // 2,400, 10,000, 40,000 and 160,000 triangles.
  spheres: [
    { around: 40, down: 31 },
    { around: 100, down: 51 },
    { around: 200, down: 101 },
    { around: 400, down: 201 },
  ],
  sphereCuts: 5,
  shapeCuts: 100,
};

/** The seed the bench cuts with unless told another. */
export const BENCH_SEED = 1;

/**
 * The character whose cuts are timed: the soldier, 10,000 triangles as every shipped character,
 * on which the review's numbers were taken.
 */
export const BENCH_BODY = 'enemy-type-1';

/** How the bench's cuts mark their pieces, as the game's do: at one time, the plain face. */
const BENCH_MARKS: CutMarks = { now: 0, faceOf: () => 0 };

/** A surface whose areas sum to more than this fraction of its size squared is not closed. */
const CLOSED = 1e-6;
/** What each stage of a cut is called in the report, as the slicer's review named them. */
export const STAGE_LABELS: Record<CutStage, string> = {
  points: 'Physics points for the pieces',
  split: 'Split and close the meshes',
  copy: 'Copy into the cut frame',
  marks: 'Mark the cut (scars)',
  lumps: 'Lumps: found, measured, joined',
  pieces: 'Meshes of the pieces',
  recentre: 'Recentre the pieces',
};

function median(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function averageOf(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Milliseconds taken by `work`. */
function timeOf(work: () => void): number {
  const start = performance.now();
  work();

  return performance.now() - start;
}

/** The box round a geometry. */
function boxOf(geometry: THREE.BufferGeometry): THREE.Box3 {
  geometry.computeBoundingBox();

  return (geometry.boundingBox as THREE.Box3).clone();
}

function sizeOf(geometry: THREE.BufferGeometry): number {
  geometry.computeBoundingSphere();

  return geometry.boundingSphere?.radius ?? 1;
}

export interface RandomPlaneParams {
  /** The plane goes through the middle three fifths of this box, every way. */
  box: THREE.Box3;
  seed: number;
  /** Which plane of the seed's: the same draw is the same plane. */
  draw: number;
}

/** A plane at any angle through the middle of `box`: random, but the same for the same draw. */
export function randomPlane({ box, seed, draw }: RandomPlaneParams): THREE.Plane {
  const roll = (k: number) => chance([seed, draw, k]);
  const point = new THREE.Vector3(
    THREE.MathUtils.lerp(box.min.x, box.max.x, 0.2 + 0.6 * roll(0)),
    THREE.MathUtils.lerp(box.min.y, box.max.y, 0.2 + 0.6 * roll(1)),
    THREE.MathUtils.lerp(box.min.z, box.max.z, 0.2 + 0.6 * roll(2)),
  );
  // Even over the sphere: an even height, and an even turn round it.
  const y = 2 * roll(3) - 1;
  const turn = 2 * Math.PI * roll(4);
  const ring = Math.sqrt(1 - y * y);

  return new THREE.Plane().setFromNormalAndCoplanarPoint(
    new THREE.Vector3(ring * Math.cos(turn), y, ring * Math.sin(turn)),
    point,
  );
}

export interface CutAgainParams {
  geometry: THREE.BufferGeometry;
  cuts: number;
  seed: number;
  /** Each plane turned round: the same places, the other normal. */
  turned?: boolean;
}

/** What `cuts` cuts in a row did to a solid. */
export interface CutRun {
  cuts: number;
  pieces: number;
  /** Pieces made whose surface was not closed (`openingOf`), and the worst opening of all. */
  open: number;
  worstOpening: number;
  /** The pieces' volume together, over the whole's: 1 when nothing is lost. */
  volumeKept: number;
  /** Triangles in all the pieces at the end, and how many of those have no area (F5). */
  triangles: number;
  zeroArea: number;
  /** Pieces at the end whose edges do not all pair up, though their area closes (F6). */
  unpaired: number;
  /** How the cuts were closed, all together: outlines, mended across a gap, fanned, left open. */
  closing: Closing;
}

/**
 * Cut `geometry` `cuts` times, each time a piece picked at random from those so far, on a random
 * plane through it, as a solid cut up by the laser is. The whole is taken as all one surface, so
 * every piece has two material slots: the surface, and the faces cuts gave it.
 */
export function cutAgainAndAgain({ geometry, cuts, seed, turned = false }: CutAgainParams): CutRun {
  const whole = geometry.clone();
  whole.clearGroups();
  const closed = sizeOf(whole) ** 2 * CLOSED;
  const volume = measureGeometry(whole).volume;
  const pieces = [whole];
  const closing: Closing = { outlines: 0, mended: 0, fanned: 0, open: 0 };
  let made = 0;
  let open = 0;
  let worstOpening = 0;

  // A plane that misses a piece (a sliver, seen at a slant) is not a cut: draw another.
  for (let draw = 0; made < cuts && draw < cuts * 10; draw++) {
    const at = Math.floor(chance([seed, draw, 5]) * pieces.length);
    const plane = randomPlane({ box: boxOf(pieces[at]), seed, draw });
    const cut = sliceGeometry(pieces[at], turned ? plane.negate() : plane, {
      capMaterialIndex: 1,
    });
    const { front, back } = cut;

    if (!front || !back) {
      continue;
    }

    closing.outlines += cut.closing.outlines;
    closing.mended += cut.closing.mended;
    closing.fanned += cut.closing.fanned;
    closing.open += cut.closing.open;

    for (const piece of [front, back]) {
      const opening = openingOf(piece);
      open += opening > closed ? 1 : 0;
      worstOpening = Math.max(worstOpening, opening);
    }
    pieces.splice(at, 1, front, back);
    made += 1;
  }

  return {
    cuts: made,
    pieces: pieces.length,
    open,
    worstOpening,
    volumeKept: pieces.reduce((sum, piece) => sum + measureGeometry(piece).volume, 0) / volume,
    triangles: pieces.reduce((sum, piece) => sum + triangleCount(piece), 0),
    zeroArea: pieces.reduce((sum, piece) => sum + zeroAreaTriangles(piece), 0),
    unpaired: pieces.filter((piece) => openEdgesOf(piece) > 0).length,
    closing,
  };
}

/** A character to cut: its name and its skinned body, as loaded. */
export interface BenchBody {
  name: string;
  skinned: THREE.SkinnedMesh;
}

/**
 * A character's `model.glb` as the bench cuts it: parsed, put back in 32-bit metres
 * (`dequantize`, as the game does), its largest skinned mesh. In Node, its textures must be
 * taken out first: there is nothing there to decode an image.
 */
export async function loadBenchBody(bytes: ArrayBuffer, name: string): Promise<BenchBody> {
  const gltf = await new GLTFLoader().parseAsync(bytes, '');
  dequantize(gltf.scene);
  gltf.scene.updateMatrixWorld(true);
  const found: THREE.SkinnedMesh[] = [];
  gltf.scene.traverse((object) => {
    if (object instanceof THREE.SkinnedMesh) {
      found.push(object);
    }
  });
  const [skinned] = found.sort(
    (a, b) => b.geometry.getAttribute('position').count - a.geometry.getAttribute('position').count,
  );

  if (!skinned) {
    throw new Error(`${name}: no skinned mesh in the model`);
  }

  return { name, skinned };
}

/**
 * A model's meshes as one geometry of points alone, where the file puts them (a weapon's or a
 * prop's `.glb`, put back in 32-bit metres): for counting what cuts across it leave open.
 */
export async function loadBenchGeometry(bytes: ArrayBuffer): Promise<THREE.BufferGeometry> {
  const gltf = await new GLTFLoader().parseAsync(bytes, '');
  dequantize(gltf.scene);
  gltf.scene.updateMatrixWorld(true);
  const meshes: THREE.BufferGeometry[] = [];
  gltf.scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      const points = new THREE.BufferGeometry();
      points.setAttribute('position', object.geometry.getAttribute('position').clone());
      points.setIndex(object.geometry.getIndex());
      meshes.push((points.index ? points.toNonIndexed() : points).applyMatrix4(object.matrixWorld));
    }
  });

  return mergeGeometries(meshes);
}

/** A body ready to cut: posed as the game poses one, a solid, and the box round it. */
interface BenchSolid {
  posed: PosedMesh;
  solid: Sliceable;
  box: THREE.Box3;
}

function solidOf({ skinned }: BenchBody): BenchSolid {
  const surface = new THREE.MeshStandardMaterial();
  const posed = createPosedMesh(skinned, surface);
  posed.update();
  // At the origin, unturned: the cut's frame is the world, as the body's box is.
  const root = new THREE.Group();

  return {
    posed,
    solid: { root, parts: [{ mesh: posed.mesh, surface }] },
    box: boxOf(posed.mesh.geometry).applyMatrix4(posed.mesh.matrixWorld),
  };
}

function disposeOf(sliced: SlicedSolid | null) {
  for (const piece of sliced?.pieces ?? []) {
    for (const { geometry } of piece.parts) {
      geometry.dispose();
    }
  }
}

/** Milliseconds, in the middle and at either end. */
export interface Timing {
  average: number;
  median: number;
  worst: number;
}

function timingOf(times: readonly number[]): Timing {
  return { average: averageOf(times), median: median(times), worst: Math.max(0, ...times) };
}

/** What the body is. */
export interface BodyFacts {
  name: string;
  triangles: number;
  vertices: number;
  /** Metres from its feet to the top of its head, as posed. */
  height: number;
}

/** What one cut of the whole body costs. */
export interface CutCost {
  /** Cuts timed (a plane that only grazes it is no cut, and not counted). */
  cuts: number;
  time: Timing;
  /** Bytes of heap a cut allocates, on average: `null` where the runtime does not say. */
  heap: number | null;
  /** Triangles the two pieces have more than the body, on average. */
  added: number;
}

/** One stage of a cut, timed inside the cut: its median, in milliseconds. */
export interface StageCost {
  stage: CutStage;
  median: number;
}

/** Rays against the body: one, and a step's worth at either end. Medians, in milliseconds. */
export interface RayCost {
  one: number;
  slowStep: number;
  fastFlick: number;
}

/** The split alone (`sliceGeometry`) on a sphere of `triangles`: its median, in milliseconds. */
export interface ScalePoint {
  triangles: number;
  median: number;
}

/**
 * What one cut of the body left (F1): its pieces, how many of them are on the side looked at,
 * the crumbs among them, and the separate lumps in all of them (as many as pieces, when each lump
 * is a piece of its own).
 */
export interface PieceCount {
  cut: string;
  /** The side looked at: "below", "that side". */
  side: string;
  pieces: number;
  onSide: number;
  crumbs: number;
  lumps: number;
}

/** Pieces of the timed cuts whose surface is not closed (F4): how many, and the worst opening. */
export interface FlawCount {
  pieces: number;
  flawed: number;
  /** In square metres. */
  worst: number;
}

export interface CutBenchReport {
  body: BodyFacts;
  seed: number;
  /** What was measured: how many cuts, rays, poses. */
  plan: CutBenchPlan;
  cut: CutCost;
  /** The costliest first. */
  stages: StageCost[];
  /** `plan.sequence` cuts in a row, each of one of the pieces so far. */
  sequence: CutRun;
  ray: RayCost;
  /** Posing the body (`createPosedMesh.update`): its median, in milliseconds. */
  pose: number;
  scaling: ScalePoint[];
  pieces: PieceCount[];
  flaws: FlawCount;
}

export interface CutBenchParams {
  body: BenchBody;
  seed?: number;
  /** Bytes allocated on the heap so far, where the runtime says (Node's `v8`); else no heap. */
  allocated?: () => number;
  /** Between two measures: a page lets itself be drawn, Node goes straight on. */
  pause?: () => Promise<void>;
  /** How much to measure: `CUT_BENCH`, or less for a test. */
  plan?: CutBenchPlan;
}

const NO_PAUSE = async () => {};

interface TimeCutsParams {
  plan: CutBenchPlan;
  seed: number;
  allocated?: () => number;
  pause: () => Promise<void>;
}

interface CutsTimed {
  cut: CutCost;
  stages: StageCost[];
  flaws: FlawCount;
}

/** A value for each stage of a cut, each made anew. */
function perStage<T>(make: () => T): Record<CutStage, T> {
  return {
    copy: make(),
    split: make(),
    marks: make(),
    lumps: make(),
    pieces: make(),
    recentre: make(),
    points: make(),
  };
}

interface HeapOfCutsParams {
  cuts: readonly CutPlane[];
  allocated: () => number;
}

/**
 * The heap a cut allocates, on average: the same cuts again, one after another with nothing in
 * between, each let go of. V8 counts what it allocates a buffer at a time, so a cut weighed on
 * its own was charged for whatever ran before it; over a run of nothing but cuts, that evens
 * out. A typed array's numbers are not on this heap, only the array.
 */
function heapOfCuts(solid: Sliceable, { cuts, allocated }: HeapOfCutsParams): number {
  if (cuts.length === 0) {
    return 0;
  }

  const before = allocated();
  for (const cut of cuts) {
    disposeOf(sliceSolid(solid, cut, { marks: BENCH_MARKS }));
  }

  return (allocated() - before) / cuts.length;
}

/** Time `plan.cuts` random cuts of the whole body, each stage inside each cut. */
async function timeCuts(
  { posed, solid, box }: BenchSolid,
  { plan, seed, allocated, pause }: TimeCutsParams,
): Promise<CutsTimed> {
  const bodyTriangles = triangleCount(posed.mesh.geometry);
  const closed = (box.getSize(new THREE.Vector3()).length() / 2) ** 2 * CLOSED;
  const stages = Object.keys(STAGE_LABELS) as CutStage[];
  const times = perStage<number[]>(() => []);
  const whole: number[] = [];
  const cutsMade: CutPlane[] = [];
  const added: number[] = [];
  const flaws: FlawCount = { pieces: 0, flawed: 0, worst: 0 };

  const draws = (plan.warmUp + plan.cuts) * 4;

  for (let draw = 0; whole.length < plan.cuts && draw < draws; draw++) {
    const plane = randomPlane({ box, seed, draw });
    const point = plane.coplanarPoint(new THREE.Vector3());
    const spent = perStage(() => 0);
    const time: StageTimer = (stage, work) => {
      const start = performance.now();
      const done = work();
      spent[stage] += performance.now() - start;
      return done;
    };
    const cut: CutPlane = { point: { x: point.x, y: point.y, z: point.z }, normal: plane.normal };
    const start = performance.now();
    const sliced = sliceSolid(solid, cut, { marks: BENCH_MARKS, time });
    const took = performance.now() - start;

    if (sliced && draw >= plan.warmUp) {
      whole.push(took);
      cutsMade.push(cut);
      for (const stage of stages) {
        times[stage].push(spent[stage]);
      }
      const parts = sliced.pieces.flatMap((piece) => piece.parts);
      added.push(
        parts.reduce((sum, { geometry }) => sum + triangleCount(geometry), 0) - bodyTriangles,
      );
      for (const { geometry } of parts) {
        const opening = openingOf(geometry);
        flaws.pieces += 1;
        flaws.flawed += opening > closed ? 1 : 0;
        flaws.worst = Math.max(flaws.worst, opening > closed ? opening : 0);
      }
    }
    disposeOf(sliced);
    await pause();
  }

  return {
    cut: {
      cuts: whole.length,
      time: timingOf(whole),
      heap: allocated ? heapOfCuts(solid, { cuts: cutsMade, allocated }) : null,
      added: averageOf(added),
    },
    stages: stages
      .map((stage) => ({ stage, median: median(times[stage]) }))
      .sort((a, b) => b.median - a.median),
    flaws,
  };
}

interface PlannedParams {
  plan: CutBenchPlan;
  seed: number;
}

/** Rays from all round the body at random points on it, as the beam's are, met as it meets them. */
function timeRays({ posed, box }: BenchSolid, { plan, seed }: PlannedParams): RayCost {
  const beam: RayReach = { ray: new THREE.Ray(), near: 0, far: Infinity };
  const center = box.getCenter(new THREE.Vector3());
  const reach = box.getSize(new THREE.Vector3()).length() * 1.5;
  const origin = new THREE.Vector3();
  const target = new THREE.Vector3();
  const rayAt = (draw: number) => {
    const plane = randomPlane({ box, seed: seed + 1, draw });
    plane.coplanarPoint(target);
    origin.copy(center).addScaledVector(plane.normal, reach);
    beam.ray.set(origin, target.sub(origin).normalize());
    firstHit(posed.mesh, beam);
  };
  const stepOf = (rays: number, step: number) =>
    timeOf(() => {
      for (let ray = 0; ray < rays; ray++) {
        rayAt(step * rays + ray);
      }
    });

  return {
    one: median(Array.from({ length: plan.rays }, (_, draw) => timeOf(() => rayAt(draw)))),
    slowStep: median(Array.from({ length: plan.steps }, (_, step) => stepOf(plan.slowStep, step))),
    fastFlick: median(
      Array.from({ length: plan.steps }, (_, step) => stepOf(plan.fastFlick, step)),
    ),
  };
}

/** The split alone on spheres of more and more triangles. */
function timeScaling({ plan, seed }: PlannedParams): ScalePoint[] {
  return plan.spheres.map(({ around, down }) => {
    const sphere = new THREE.SphereGeometry(1, around, down);
    const box = boxOf(sphere);
    const times = Array.from({ length: plan.sphereCuts }, (_, draw) => {
      const plane = randomPlane({ box, seed, draw });
      const start = performance.now();
      const { front, back } = sliceGeometry(sphere, plane);
      const took = performance.now() - start;
      for (const piece of [front, back]) {
        if (piece !== sphere) {
          piece?.dispose();
        }
      }
      return took;
    });
    const point = { triangles: triangleCount(sphere), median: median(times) };
    sphere.dispose();

    return point;
  });
}

interface CountPiecesParams {
  cut: string;
  side: string;
  point: THREE.Vector3;
  normal: THREE.Vector3;
}

/** The pieces a level cut leaves below it, and an upright one beside it, as the game cuts (F1). */
function countPieces({ solid, box }: BenchSolid): PieceCount[] {
  const size = box.getSize(new THREE.Vector3());
  const piecesOf = ({ cut, side, point, normal }: CountPiecesParams): PieceCount => {
    const sliced = sliceSolid(solid, { point, normal });
    const pieces = sliced?.pieces ?? [];
    const count: PieceCount = {
      cut,
      side,
      pieces: pieces.length,
      onSide: pieces.filter((piece) => piece.side === -1).length,
      crumbs: pieces.filter((piece) => piece.crumb).length,
      lumps: pieces
        .flatMap((piece) => piece.parts)
        .reduce((sum, { geometry }) => sum + lumpsOf(geometry), 0),
    };
    disposeOf(sliced);

    return count;
  };
  const level = (fraction: number): PieceCount =>
    piecesOf({
      cut: `level at ${fraction} of its height`,
      side: 'below',
      point: new THREE.Vector3(0, box.min.y + size.y * fraction, 0),
      normal: new THREE.Vector3(0, 1, 0),
    });

  return [
    level(0.25),
    level(0.45),
    piecesOf({
      cut: 'upright, 0.25 of its width to one side',
      side: 'that side',
      point: new THREE.Vector3(box.min.x + size.x * 0.25, 0, 0),
      normal: new THREE.Vector3(1, 0, 0),
    }),
  ];
}

/** What a cut left, as a line's words: "3 pieces, 2 below, 0 crumbs, 3 lumps". */
export function piecesLine({ pieces, onSide, side, crumbs, lumps }: PieceCount): string {
  return `${pieces} pieces, ${onSide} ${side}, ${crumbs} crumbs, ${lumps} lumps`;
}

/**
 * Measure what cutting `body` costs: a cut and each of its stages, cuts in a row, rays, posing,
 * and how the split grows with the mesh; and what its cuts leave: pieces and crumbs, open pieces.
 */
export async function runCutBench({
  body,
  seed = BENCH_SEED,
  allocated,
  pause = NO_PAUSE,
  plan = CUT_BENCH,
}: CutBenchParams): Promise<CutBenchReport> {
  const bench = solidOf(body);
  const geometry = bench.posed.mesh.geometry;
  const timed = await timeCuts(bench, { plan, seed, allocated, pause });
  await pause();
  const ray = timeRays(bench, { plan, seed });
  await pause();
  const pose = median(Array.from({ length: plan.poses }, () => timeOf(() => bench.posed.update())));
  await pause();
  const scaling = timeScaling({ plan, seed });
  await pause();
  const sequence = cutAgainAndAgain({
    geometry: geometry.clone().applyMatrix4(bench.posed.mesh.matrixWorld),
    cuts: plan.sequence,
    seed,
  });
  const pieces = countPieces(bench);
  bench.posed.dispose();

  return {
    body: {
      name: body.name,
      triangles: triangleCount(geometry),
      vertices: geometry.getAttribute('position').count,
      height: bench.box.max.y - bench.box.min.y,
    },
    seed,
    plan,
    ...timed,
    sequence,
    ray,
    pose,
    scaling,
    pieces,
  };
}

/** A cut along a face lying in its plane (F2): what the stem was left with. */
export interface StemCut {
  /** The cut plane's normal points up (into the cap) or down (into the stem). */
  normal: 'up' | 'down';
  /** Area of the stem's faces made by the cut: the top of the stem, 0.25, when right. */
  cutFace: number;
  openEdges: number;
  opening: number;
}

/** A sphere with a gap, cut (F3): each side's cut face, open edges and opening. */
export interface GapCut {
  where: 'through the gap' | 'clear of the gap';
  /** The area the missing triangle leaves open, whatever the cut. */
  gap: number;
  sides: GapSide[];
}

export interface GapSide {
  cutFace: number;
  openEdges: number;
  opening: number;
}

/** What the slicer does to the test shapes: cut again and again, and the stem and the gap. */
export interface ShapeChecks {
  seed: number;
  cuts: number;
  runs: ShapeRun[];
  stem: StemCut[];
  gap: GapCut[];
}

export interface ShapeRun {
  name: string;
  run: CutRun;
}

/** Cut the stem's cap off along its underside, the plane's normal up or down. */
export function cutStem(normal: StemCut['normal']): StemCut {
  const up = normal === 'up';
  const { front, back } = sliceGeometry(
    stemWithCap(),
    new THREE.Plane(new THREE.Vector3(0, up ? 1 : -1, 0), up ? -STEM.underside : STEM.underside),
    { capMaterialIndex: 1 },
  );
  const stem = (up ? back : front) as THREE.BufferGeometry;

  return {
    normal,
    cutFace: areaOf(stem, 1),
    openEdges: openEdgesOf(stem),
    opening: openingOf(stem),
  };
}

/** Where `cutGap` cuts the sphere: through its missing triangle, and clear of it. */
export const GAP_CUTS = { through: 0.01, clear: -0.3 } as const;

/** Cut a sphere with a gap level, through the gap or clear of it. */
export function cutGap(where: GapCut['where']): GapCut {
  const { geometry, gap } = sphereWithGap(GAP_CUTS.through);
  const y = where === 'through the gap' ? GAP_CUTS.through : GAP_CUTS.clear;
  const { front, back } = sliceGeometry(geometry, new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), {
    capMaterialIndex: 1,
  });

  return {
    where,
    gap,
    sides: [front, back].map((side) => ({
      cutFace: side ? areaOf(side, 1) : 0,
      openEdges: side ? openEdgesOf(side) : 0,
      opening: side ? openingOf(side) : 0,
    })),
  };
}

export interface ShapeChecksParams {
  seed?: number;
  /** Cuts of each test shape. */
  cuts?: number;
}

/** Cut each test shape again and again, and the stem and the sphere with a gap (F2, F3). */
export function runShapeChecks({
  seed = BENCH_SEED,
  cuts = CUT_BENCH.shapeCuts,
}: ShapeChecksParams = {}): ShapeChecks {
  return {
    seed,
    cuts,
    runs: TEST_SOLIDS.map(({ name, make }) => ({
      name,
      run: cutAgainAndAgain({ geometry: make(), cuts, seed }),
    })),
    stem: [cutStem('up'), cutStem('down')],
    gap: [cutGap('through the gap'), cutGap('clear of the gap')],
  };
}

/** What cuts across a model left open: its open edges and shells before, and each piece's after. */
export interface CrossCuts {
  name: string;
  openEdges: number;
  shells: number;
  /** Open edges of the pieces each cut left, a cut at a time. */
  after: number[];
}

export interface CrossCutsParams {
  name: string;
  geometry: THREE.BufferGeometry;
  /** Cuts across its longest side, evenly spaced. */
  cuts: number;
}

/** Cut a model across its longest side at even places, one cut at a time, each of the whole. */
export function crossCuts({ name, geometry, cuts }: CrossCutsParams): CrossCuts {
  const box = boxOf(geometry);
  const size = box.getSize(new THREE.Vector3());
  const axis = size.x >= size.y && size.x >= size.z ? 'x' : size.y >= size.z ? 'y' : 'z';
  const normal = new THREE.Vector3().setComponent(['x', 'y', 'z'].indexOf(axis), 1);

  return {
    name,
    openEdges: openEdgesOf(geometry),
    shells: lumpsOf(geometry),
    after: Array.from({ length: cuts }, (_, cut) => {
      const at = box.min[axis] + (size[axis] * (cut + 1)) / (cuts + 1);
      const { front, back } = sliceGeometry(geometry, new THREE.Plane(normal, -at));

      return [front, back].reduce((sum, piece) => sum + (piece ? openEdgesOf(piece) : 0), 0);
    }),
  };
}

const ms = (value: number) => `${value.toFixed(2)} ms`;
const count = (value: number) => Math.round(value).toLocaleString('en');
const percent = (value: number) => `${(value * 100).toFixed(3)}%`;

/** The bench's report as lines of text: what `pnpm bench:cuts` prints and the Cuts tab shows. */
export function cutBenchLines(report: CutBenchReport): string[] {
  const { body, cut, sequence, ray, plan } = report;
  const stageWidth = Math.max(...Object.values(STAGE_LABELS).map((label) => label.length));

  return [
    `${body.name}: ${count(body.triangles)} triangles, ${count(body.vertices)} vertices, ${body.height.toFixed(2)} m tall (seed ${report.seed})`,
    `One cut of the body (${cut.cuts} random cuts): ${ms(cut.time.average)} on average, ${ms(cut.time.median)} median, ${ms(cut.time.worst)} at worst`,
    cut.heap === null
      ? '  Heap: not measured here'
      : `  Heap: ${(cut.heap / 1e6).toFixed(2)} MB a cut`,
    `  Triangles added: ${count(cut.added)} a cut`,
    '  Stages, median, timed inside the cut:',
    ...report.stages.map(
      ({ stage, median: time }) => `    ${STAGE_LABELS[stage].padEnd(stageWidth)}  ${ms(time)}`,
    ),
    `  Stages together: ${ms(report.stages.reduce((sum, stage) => sum + stage.median, 0))}`,
    `${plan.sequence} cuts in a row: ${count(body.triangles)} → ${count(sequence.triangles)} triangles, in ${sequence.pieces} pieces`,
    `One ray against the body: ${ms(ray.one)}; a step's rays: ${ms(ray.slowStep)} (${plan.slowStep} rays, a slow sweep) to ${ms(ray.fastFlick)} (${plan.fastFlick} rays, a fast flick)`,
    `Posing the body: ${ms(report.pose)} for ${count(body.vertices)} vertices`,
    `The split alone, by triangles: ${report.scaling.map(({ triangles, median: time }) => `${count(triangles)}: ${ms(time)}`).join(', ')}`,
    `Pieces a cut (F1): ${report.pieces.map((count) => `${count.cut}: ${piecesLine(count)}`).join('; ')}`,
    `Open pieces (F4): ${report.flaws.flawed} of ${report.flaws.pieces}${report.flaws.flawed ? `, the worst ${(report.flaws.worst * 1e4).toFixed(2)} cm²` : ''}`,
  ];
}

/** The shape checks as lines of text. */
export function shapeCheckLines(checks: ShapeChecks): string[] {
  const area = (value: number) => value.toFixed(4);

  return [
    `Test shapes, ${checks.cuts} cuts each, each of one of the pieces so far (seed ${checks.seed}):`,
    ...checks.runs.map(
      ({ name, run }) =>
        `  ${name}: ${run.cuts} cuts, ${run.pieces} pieces, ${run.open} open (worst ${run.worstOpening.toExponential(1)}), ${percent(run.volumeKept)} of the volume kept; ${count(run.zeroArea)} of ${count(run.triangles)} triangles with no area (F5); ${run.unpaired} pieces whose edges do not pair up (F6); ${count(run.closing.outlines)} outlines, ${run.closing.mended} mended across a gap, ${run.closing.fanned} fanned, ${run.closing.open} left open`,
    ),
    'A cap on a stem, cut along its underside (F2):',
    ...checks.stem.map(
      (stem) =>
        `  normal ${stem.normal}: the stem's cut face ${area(stem.cutFace)} (0.2500 is right), ${stem.openEdges} open edges, opening ${area(stem.opening)}`,
    ),
    'A sphere with a gap, cut level (F3):',
    ...checks.gap.map(
      ({ where, gap, sides }) =>
        `  ${where} (the gap is ${area(gap)}): ${sides.map((side) => `cut face ${area(side.cutFace)}, ${side.openEdges} open edges, opening ${area(side.opening)}`).join(' | ')}`,
    ),
  ];
}

/** Cuts across a model as a line of text. */
export function crossCutLines({ name, openEdges, shells, after }: CrossCuts): string[] {
  return [
    `${name}: ${openEdges} open edges in ${shells} shells; cut across ${after.length} times, each cut left ${after.join(', ')} open edges`,
  ];
}
