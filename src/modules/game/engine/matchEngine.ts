import * as THREE from 'three';
import type { Controls } from '@/modules/game/engine/controls';
import { createCrowd, type Crowd } from '@/modules/game/engine/crowd';
import { createFollowCamera, type FollowCamera } from '@/modules/game/engine/followCamera';
import type { FrameView } from '@/modules/game/engine/frame';
import type { FrameStats } from '@/modules/game/engine/frameStats';
import { seesInterface } from '@/modules/game/engine/layers';
import type { LightPool } from '@/modules/game/engine/lightPool';
import type { MatchViews } from '@/modules/game/engine/matchViews';
import { createStage, type Stage, type CreateStageParams } from '@/modules/game/engine/stage';
import type { ViewMeter } from '@/modules/game/engine/viewMeter';
import {
  type AssetProgress,
  type AssetStore,
  createAssetStore,
} from '@/modules/game/infra/assetStore';
import { modelFileSize } from '@/modules/game/infra/propModels';
import type { CameraSettings } from '@/modules/game/lib/camera';
import {
  type Clock,
  START_CLOCK,
  stepOnce as askForStep,
  tick,
  type TickParams,
} from '@/modules/game/lib/clock';
import type { FrameTimes, MatchFrame } from '@/modules/game/lib/matchFrame';

/**
 * The engine a match is played in, whoever steps it: the level on its stage, the player's keys and
 * mouse, the camera behind her, and the loop (input, steps, frame, views, draw). Where the match
 * comes from is its source's (`MatchSource`): a single-player game steps the rules on the page
 * (`engine/localSource.ts`), an online match is the server's (`engine/remoteSource.ts`).
 */

/** Where a match comes from, and how its frames are finished: asked by the loop, in this order. */
export interface MatchSource {
  /** A frame begins, at `timestamp` (`requestAnimationFrame`'s): told before anything else. */
  begins?(timestamp: number): void;
  /** How fast game time passes in the frame that begins, and whether it does. */
  pace(): Pick<TickParams, 'scale' | 'paused'>;
  /** `real` seconds passed since the last frame: told before the frame's steps. */
  passed?(real: number): void;
  /** One fixed step (`STEP`): as many a frame as its time asks for. */
  step(): void;
  /** The match as it is drawn now, after the frame's steps. */
  frame(times: FrameTimes): MatchFrame;
  /** Draw the scene, every view brought up to date with `frame`. */
  draw(frame: MatchFrame): void;
}

export interface RunParams {
  source: MatchSource;
  /** What draws the match, made in the stage's scene. */
  views: Pick<MatchViews, 'sync'>;
  /** What is drawn over it now (`Game.setOverlay`), from her game. */
  overlay?: () => FrameView | null;
  /** The lights it throws: given out once every view has offered its own. */
  lights?: LightPool | null;
  /** What times the views, and what measures the frames, for a page that wants them. */
  meter?: ViewMeter | null;
  stats?: FrameStats | null;
}

export interface MatchEngineParams {
  /** The level and how it is drawn (`engine/stage.ts`): its files come from the engine's store. */
  stage: Omit<CreateStageParams, 'store'>;
  /** How the camera is set up: the content's (`content.camera.settings`). */
  lens: CameraSettings;
  /** Makes what she is played from, on the game's element. */
  controls(target: HTMLElement): Controls;
  /** The page's store of files, shared; without one, the engine makes its own. */
  assets?: AssetStore;
  /** How far along the models' files are, as that changes. */
  onLoading?(progress: AssetProgress): void;
  /** Seconds every frame covers: the real time since the last unless given (a benchmark's). */
  frameTime?: number;
}

export interface MatchEngine extends Controls {
  stage: Stage;
  /** Where the models' files come from. */
  store: AssetStore;
  /** The camera behind the player whose page this is. */
  follow: FollowCamera;
  /** What is drawn in copies (`engine/crowd.ts`), shared by every view of the match. */
  crowd: Crowd;
  /** Start the loop: once, when what it runs is made. */
  run(params: RunParams): void;
  /** Run one step at the next frame, if the source is paused then. */
  stepOnce(): void;
  /** How many steps have run. */
  steps(): number;
  /** Stop the loop: nothing is stepped or drawn from here on. */
  stop(): void;
  /** Release everything the engine made; what was made for its scene, before it. */
  dispose(): void;
}

/** Make the engine in `container`: nothing runs until `run`. Browser-only. */
export function createMatchEngine(
  container: HTMLElement,
  {
    stage: stageParams,
    lens,
    controls,
    assets,
    onLoading,
    frameTime: fixedFrameTime,
  }: MatchEngineParams,
): MatchEngine {
  const store = assets ?? createAssetStore({ sizeOf: modelFileSize });
  const stopLoading = store.subscribe(() => onLoading?.(store.progress()));
  // The renderer, its canvas in the container, and the scene with the level in it.
  const stage = createStage(container, { ...stageParams, store });
  const { renderer, scene } = stage;
  const { keyboard, mouse } = controls(container);
  const follow = createFollowCamera({ lens, mouse, blocks: stageParams.level.blocks });
  const { camera } = follow;
  // The interface is drawn with the world, or after it where a pipeline draws the frame.
  seesInterface(camera);
  const crowd = createCrowd(scene);
  stage.fit(camera);

  const timer = new THREE.Timer();
  // Page Visibility: a hidden tab resumes with a zero delta instead of one huge frame.
  timer.connect(document);
  /** How much game time is owed to the steps, and the single steps asked for while paused. */
  let clock: Clock = START_CLOCK;
  let stepsRun = 0;
  /** Where the frame is seen from: the lights are given out by what shows from there. */
  const eye = new THREE.Vector3();

  return {
    stage,
    store,
    follow,
    crowd,
    keyboard,
    mouse,

    run({ source, views, overlay, lights = null, meter = null, stats = null }) {
      stage.loop((timestamp) => {
        const started = performance.now();
        source.begins?.(timestamp);
        renderer.info.reset();
        timer.update(timestamp);
        // Paused, no time passes: nothing steps but what was asked for one at a time, and nothing
        // is saved up to step on resuming. Slowed, the steps come less often, and so does the
        // animation.
        const ticked = tick(clock, {
          frameTime: fixedFrameTime ?? timer.getDelta(),
          ...source.pace(),
        });
        clock = ticked.clock;
        const { elapsed, real, alpha } = ticked;
        source.passed?.(real);

        for (let count = 0; count < ticked.steps; count++) {
          source.step();
          stepsRun += 1;
        }

        // What answers the player (the camera) goes by real time; what the game does (the bodies,
        // the beam, the pieces) by game time, so it slows and stops with the game.
        const frame = source.frame({ alpha, elapsed, real, owed: clock.owed, step: stepsRun });
        stats?.syncBegins();
        views.sync(frame, camera);
        const hers = frame.seats[frame.you];
        if (hers) {
          overlay?.()?.sync({ ...hers, camera });
        }
        if (lights) {
          // Every view has said what would throw light: the pool lights what its rule picks.
          meter?.begin();
          lights.light(camera.getWorldPosition(eye));
          meter?.end('lights');
        }
        // And has added what it draws in copies: they are handed over, all at once.
        meter?.begin();
        crowd.show(camera);
        meter?.end('copies');
        stats?.syncEnded();

        stats?.drawBegins();
        source.draw(frame);
        stats?.drawEnded();
        stats?.drawn({ timestamp, started, steps: ticked.steps, step: stepsRun });
      });
    },

    stepOnce() {
      clock = askForStep(clock);
    },

    steps: () => stepsRun,
    stop: () => stage.loop(null),

    dispose() {
      stage.loop(null);
      stopLoading();
      crowd.dispose();
      keyboard.dispose();
      mouse.dispose();
      timer.dispose();
      // The props' models, the scene's meshes, the renderer, its GL context and the canvas.
      stage.dispose();
      if (!assets) {
        store.dispose();
      }
    },
  };
}
