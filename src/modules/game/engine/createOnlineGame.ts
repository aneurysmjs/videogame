import type { MakeDrawer } from '@/modules/game/engine/drawer';
import { createDrawnCamera } from '@/modules/game/engine/drawnCamera';
import { createHudReports, type HudEvents } from '@/modules/game/engine/hudReports';
import { createKeyboardInput } from '@/modules/game/engine/input';
import { createMatchEngine } from '@/modules/game/engine/matchEngine';
import { createMatchViews } from '@/modules/game/engine/matchViews';
import { createMouseLook } from '@/modules/game/engine/mouseLook';
import { createNameTags } from '@/modules/game/engine/nameTags';
import {
  createRemoteSource,
  type RemoteSource,
  type RemoteSourceEvents,
  type SeatShot,
} from '@/modules/game/engine/remoteSource';
import { createScopeView } from '@/modules/game/engine/scope';
import { createScopeControl } from '@/modules/game/engine/scopeControl';
import { createSoundPlayer } from '@/modules/game/engine/sound';
import type { AssetProgress, AssetStore } from '@/modules/game/infra/assetStore';
import { characterModel } from '@/modules/game/infra/characterModels';
import { CONTENT } from '@/modules/game/infra/content';
import { DEFAULT_LOOK } from '@/modules/game/infra/look';
import { propModelsOf, weaponModelsOf } from '@/modules/game/infra/propModels';
import { storedQuality } from '@/modules/game/infra/quality.storage';
import { SOUND_FILES } from '@/modules/game/infra/soundFiles';
import { characterTuningOf } from '@/modules/game/lib/character';
import { type Content, levelOf } from '@/modules/game/lib/content';
import type { Look } from '@/modules/game/lib/look';
import type { SeatFrame } from '@/modules/game/lib/matchFrame';
import type { Quality } from '@/modules/game/lib/quality';
import type { GameEvent } from '@/modules/game/lib/step/events';
import { aimSpeedOf } from '@/modules/game/lib/step/readouts';

/** The match's handle: what the server says goes to its source (`engine/remoteSource.ts`). */
export interface OnlineGame extends Pick<
  RemoteSource,
  'welcome' | 'state' | 'roster' | 'bufferDepth' | 'predictionStats'
> {
  /**
   * The name tag over each seat's character, by seat; `null` for none (her own, a free seat).
   * Drawn as text, never as markup.
   */
  setLabels(labels: readonly (string | null)[]): void;
  /**
   * Whether her keys and mouse play. While they don't (a menu is open), an input with nothing
   * pressed is sent each step, so she stops at once, and her prediction goes on with the server.
   */
  setActive(active: boolean): void;
  /**
   * Take the mouse: focus the game and lock the pointer to it. Call it from a click or a key
   * (not Escape): browsers lock the pointer only then.
   */
  play(): void;
  dispose(): void;
}

/** How the online game reports to the page. Called from the frame loop: keep them cheap. */
export interface OnlineGameEvents extends RemoteSourceEvents, HudEvents {
  /**
   * Her health changed (whole points, 0 = down; her character's `health` is full), as the server's
   * newest state has it: a drop is a hit.
   */
  onPlayerHealth?(health: number): void;
  /** Her health as she takes her seat, or returns to it: no hit, however little she has. */
  onHealthRetuned?(health: number): void;
  /** The pointer was locked to the game, or let go (Escape, another window). */
  onPointerLock?(locked: boolean): void;
  /** How far along the models' files are. */
  onLoading?(progress: AssetProgress): void;
  /**
   * The match can no longer be drawn: its renderer did not start, or lost its device (three.js's
   * new renderer alone). Told once, with the loop stopped: the page shows it.
   */
  onFailure?(error: unknown): void;
}

export interface CreateOnlineGameParams {
  /** The room's level, by its id, as its `welcome` names it. */
  level: string;
  events?: OnlineGameEvents;
  /** What the game is made of: what ships (`CONTENT`) unless a test gives its own. */
  content?: Content;
  /** The page's store of files, shared; without one, the game makes its own. */
  assets?: AssetStore;
  /**
   * How much of the picture it is drawn with (`lib/quality.ts`), as single-player's is. Unless
   * told, the tier the player picked, as this browser keeps it now (`storedQuality`), and with
   * none kept the device's own (`low` where the main pointer is a finger).
   */
  quality?: Quality;
  /** The look the picture is drawn with: single-player's (`DEFAULT_LOOK`) unless given. */
  look?: Look;
  /**
   * What makes the renderer it is drawn by (`engine/drawer.ts`): today's `WebGLRenderer` unless
   * given, and whatever is given where the quality keeps today's (the low tier).
   */
  drawer?: MakeDrawer;
}

/**
 * Start an online match's view inside `container`: the engine single-player is played in
 * (`engine/matchEngine.ts`), drawing the server's match (`engine/remoteSource.ts`) with a match's
 * views (`engine/matchViews.ts`), and a name tag over each of the others.
 *
 * Browser-only (WebGL, unless `drawer` gives three.js's new renderer, which starts after this
 * returns and tells `events.onFailure` if it cannot). Everything it creates is released by
 * `dispose()`. Her sounds, her scope, the camera's shake and kick and what the HUD is told are
 * single-player's own. The server steps the match, and the page her own part of it alone, so what only
 * a single-player game needs is not loaded: the physics engine, and what the engine has for the
 * enemies, the laser's cuts and the lights thrown.
 */
export function createOnlineGame(
  container: HTMLElement,
  {
    level: levelId,
    events = {},
    content = CONTENT,
    assets,
    quality = storedQuality(),
    look,
    drawer,
  }: CreateOnlineGameParams,
): OnlineGame {
  const level = levelOf(content, levelId);
  const source = createRemoteSource({ content, level: levelId, events });
  const engine = createMatchEngine(container, {
    stage: {
      level,
      props: content.props,
      models: propModelsOf(content.props),
      quality,
      look: look ?? DEFAULT_LOOK,
      drawer,
      onFailure: (error) => events.onFailure?.(error),
    },
    lens: content.camera.settings,
    controls: (target) => ({
      keyboard: createKeyboardInput(target),
      mouse: createMouseLook(target, {
        camera: content.camera.settings,
        onLockChange: (locked) => events.onPointerLock?.(locked),
      }),
    }),
    assets,
    onLoading: (progress) => events.onLoading?.(progress),
  });
  const { stage, store, follow, crowd, keyboard, mouse } = engine;
  const { renderer, scene } = stage;
  const { camera } = follow;

  /** What the frame is drawn from: the camera, turned by what only shows. The aim reads `camera`. */
  const drawn = createDrawnCamera();
  const scope = createScopeControl({ mouse, follow });
  const scopeView = createScopeView();
  // With a scope up a frame is drawn in passes: counted for the whole frame, not for its last.
  renderer.info.autoReset = false;
  const sound = createSoundPlayer(container, { sounds: content.sounds, library: SOUND_FILES });
  const hud = createHudReports(events);
  /** Her seat as last drawn, and her health as the page was last told it: `null` before either. */
  let hers: SeatFrame | null = null;
  let healthShown: number | null = null;
  /** Whose page this is, as last drawn. */
  let seatOfPage = 0;

  const views = createMatchViews(scene, {
    content,
    level,
    // Nobody yet: each is drawn from the first frame she is in.
    frame: source.frame({ alpha: 1, elapsed: 0, real: 0, owed: 0, step: 0 }),
    playerModel: ({ character }) => characterModel(character.model),
    weaponModels: weaponModelsOf(content.weapons),
    store,
    follow,
    lights: null,
    crowd,
  });
  /** Play what the match caused, as she hears and sees it. */
  function play(happened: readonly GameEvent[]) {
    for (const event of happened) {
      switch (event.kind) {
        case 'sound':
          sound.play(event.cue);
          break;
        case 'file':
          sound.playFile(event.file, event.heard);
          break;
        case 'loop':
          sound.loop(event.name, event.tone);
          break;
        case 'reloading':
          hud.reloading(event.seconds);
          break;
        case 'exploded':
          if (hers) {
            drawn.jolt({
              at: event.at,
              radius: event.radius,
              from: hers.state.player.position,
            });
          }
          break;
        // Her shots are everyone's shots' (`fire`); her health is read off her newest state; and a
        // pick is drawn from the switch it begins. There are no enemies.
      }
    }
  }

  /** Flash the muzzle of each weapon that fired, and kick the view for her own. */
  function fire(shots: readonly SeatShot[]) {
    for (const { seat, recoil } of shots) {
      views.seats[seat]?.player.fire(recoil);
      if (recoil && hers && seat === seatOfPage) {
        drawn.kick(recoil);
      }
    }
  }

  /** Tell the page her health when it changes, in whole points, as the HUD shows it. */
  function reportHealth({ state }: SeatFrame) {
    const health = Math.ceil(state.vitals.health);
    if (health !== healthShown) {
      if (healthShown === null) {
        events.onHealthRetuned?.(health);
      } else {
        events.onPlayerHealth?.(health);
      }
      healthShown = health;
    }
  }

  source.start({
    keyboard,
    mouse,
    follow,
    aimed: drawn.aimed,
    happened: play,
    fired: fire,
    quiet: sound.hush,
  });

  const tags = createNameTags(container, {
    camera,
    canvas: renderer.domElement,
    blocks: level.blocks,
  });

  engine.run({
    views,
    source: {
      ...source,
      frame(times) {
        const frame = source.frame(times);
        seatOfPage = frame.you;
        hers = frame.seats[frame.you];
        if (hers) {
          const { setup, state } = hers;
          scope.raise({ setup, state, real: times.real });
          // The mouse aims at the speed of the weapon in her hand, slower as a scope zooms in.
          mouse.setAimSpeed(aimSpeedOf(setup, state.armed) * scope.aimSpeed());
          hud.report({
            setup,
            state,
            fieldOfView: scope.fieldOfView(camera.fov),
            height: stage.height(),
            scoped: scope.through(),
          });
          reportHealth(hers);
        }

        return frame;
      },

      draw({ seats, real, alpha }) {
        // The camera is placed: the tags are put where it sees the heads, as turned this frame.
        camera.updateMatrixWorld();
        views.seats.forEach((seat, index) => {
          const played = seats[index];
          if (seat) {
            tags.place(index, {
              root: seat.player.root,
              // Of one who has left there is no tag to place.
              height: played ? characterTuningOf(played.setup).height : 0,
              seated: seat.seated(),
              connected: source.connected(index),
            });
          }
        });
        scopeView.draw({
          drawer: stage.drawer,
          scene,
          camera: drawn.turn({
            camera,
            real,
            // Her aim's turn is her own weapon's, between her own two steps.
            alpha: hers?.alpha ?? alpha,
            strength: follow.lens().shake,
          }),
          ...scope.drawn(),
          width: stage.width(),
          height: stage.height(),
          real,
        });
      },
    },
  });

  return {
    welcome(message) {
      // Told again as she takes the seat: no hit, whatever it was before.
      healthShown = null;
      source.welcome(message);
    },
    roster: source.roster,
    state: source.state,
    setLabels: tags.setLabels,
    setActive: source.setActive,
    play: () => mouse.lock(),
    bufferDepth: source.bufferDepth,
    predictionStats: source.predictionStats,

    dispose() {
      engine.stop();
      source.dispose();
      views.dispose();
      scopeView.dispose();
      sound.dispose();
      tags.dispose();
      engine.dispose();
    },
  };
}
