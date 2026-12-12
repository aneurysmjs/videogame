import type * as THREE from 'three';
import type { GameState } from '@/modules/game/lib/game';
import type { Tuning } from '@/modules/game/lib/tuning';

/** What every view draws from, once a frame, after the steps. */
export interface GameFrame {
  /** The game as the last step left it; `state.before` as that step began. */
  state: GameState;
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
}

/** Something the game draws: brought up to date each frame, released with the game. */
export interface FrameView {
  sync(frame: GameFrame): void;
  dispose(): void;
}
