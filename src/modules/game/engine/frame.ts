import type * as THREE from 'three';
import type { Crowd } from '@/modules/game/engine/crowd';
import type { LightPool } from '@/modules/game/engine/lightPool';
import type { PhysicsWorld } from '@/modules/game/engine/physicsWorld';
import type { ViewMeter } from '@/modules/game/engine/viewMeter';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import type { GameState } from '@/modules/game/lib/step/state';
import type { Tuning } from '@/modules/game/lib/tuning';

/** What every view draws from, once a frame, after the steps. */
export interface GameFrame {
  /** The game as the last step left it; `state.before` as that step began. */
  state: GameState;
  /**
   * What it is played on now (the level, the content, her weapons, the tuning): as the handle's
   * setters have left it, so a view reads it here and never keeps one of its own.
   */
  setup: GameSetup;
  /** `setup.tuning`. */
  tuning: Tuning;
  /** How far the frame is from `state.before` (0) to `state` (1). */
  alpha: number;
  /** Game time since the last frame: what the game does slows and stops with it. */
  elapsed: number;
  /** Real time since the last frame: what answers the player (the camera) goes by it. */
  real: number;
  /** Game time owed to the rules: shots are drawn that far on from their last step. */
  owed: number;
  /** The player came back in a step of this frame: the camera cuts to her. */
  respawned: boolean;
  /** Placed by the first view (the player's), and read by those after it. */
  camera: THREE.Camera;
  /** Steps the rules have run since the game began: the game's own clock, in whole steps. */
  step: number;
}

/** Something the game draws: brought up to date each frame, released with the game. */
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
