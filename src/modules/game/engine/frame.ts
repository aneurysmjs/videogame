import type * as THREE from 'three';
import type { Crowd } from '@/modules/game/engine/crowd';
import type { LightPool } from '@/modules/game/engine/lightPool';
import type { PhysicsWorld } from '@/modules/game/engine/physicsWorld';
import type { ViewMeter } from '@/modules/game/engine/viewMeter';
import type { SeatFrame } from '@/modules/game/lib/matchFrame';
import type { GameSetup } from '@/modules/game/lib/step/setup';

/**
 * What a seat's views draw from, once a frame, after the steps: her game (`SeatFrame`), and the
 * camera it is seen from. The views of what only a game of one has draw from it too.
 */
export interface GameFrame extends SeatFrame {
  /** Placed by the view of the player whose page this is, and read by those after it. */
  camera: THREE.Camera;
}

/** Something drawn of a seat's game: brought up to date each frame, released with the game. */
export interface FrameView {
  sync(frame: GameFrame): void;
  dispose(): void;
}

/**
 * What a game lends something drawn over it from outside (`Game.setOverlay`: the admin's
 * physics debug view): its scene, and what it plays on and with, as they are when asked.
 */
export interface OverlayParams {
  scene: THREE.Scene;
  /** What the game is played on now (the level, the content, the tuning). */
  setup(): GameSetup;
  /** The physics engine's world, once it is in; `null` until then, or without it. */
  physics(): PhysicsWorld | null;
  /**
   * Whether what draws the game fogs every material's light (three.js's new renderer,
   * `Drawer.nodes`): a view that makes a cut's look is told (`createFragmentView`).
   */
  fogInLight: boolean;
  /**
   * Whether what gives off light is drawn brighter than the screen's white, for a bloom to
   * spread (`Drawer.glows`, `engine/glow.ts`): a view that draws a beam or a drone is told.
   */
  glows: boolean;
  /**
   * The game's lights (`engine/lightPool.ts`): what is drawn over a game may offer it sources
   * of its own, lit by the same rule as the game's (the benchmark's other players, when told).
   */
  lights: LightPool;
  /**
   * The game's copies (`engine/crowd.ts`): what is drawn over a game adds its drones and its
   * shots to the shapes the game's own are drawn with, and the game shows them all once a
   * frame, after it and its overlay have drawn.
   */
  crowd: Crowd;
  /**
   * What times each view where the game is told to (`engine/viewMeter.ts`): views drawn over
   * the game are timed with its own, name by name. `null` in every game but a benchmark's.
   */
  meter: ViewMeter | null;
}

/** Makes a view drawn over a game: synced after the game's own views, released with the game. */
export type MakeOverlay = (params: OverlayParams) => FrameView;
