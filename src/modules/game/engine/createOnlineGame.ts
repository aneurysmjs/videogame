import * as THREE from 'three';
import {
  type CharacterView,
  createCharacterView,
  type PlayerLook,
  turnCharacter,
} from '@/modules/game/engine/character';
import type { MakeDrawer } from '@/modules/game/engine/drawer';
import { createFollowCamera } from '@/modules/game/engine/followCamera';
import { createKeyboardInput } from '@/modules/game/engine/input';
import { seesInterface } from '@/modules/game/engine/layers';
import { createMouseLook } from '@/modules/game/engine/mouseLook';
import { createStage } from '@/modules/game/engine/stage';
import {
  type AssetProgress,
  type AssetStore,
  createAssetStore,
} from '@/modules/game/infra/assetStore';
import { characterModel } from '@/modules/game/infra/characterModels';
import { CONTENT } from '@/modules/game/infra/content';
import { DEFAULT_LOOK } from '@/modules/game/infra/look';
import { modelFileSize, propModelsOf, weaponModelsOf } from '@/modules/game/infra/propModels';
import { storedQuality } from '@/modules/game/infra/quality.storage';
import { type Clock, START_CLOCK, STEP, tick } from '@/modules/game/lib/clock';
import { type Content, defaultTuning, levelOf } from '@/modules/game/lib/content';
import { applyControls, headingToward } from '@/modules/game/lib/controls';
import type { Vec3 } from '@/modules/game/lib/level';
import { defaultCharacter } from '@/modules/game/lib/loadout';
import type { Look } from '@/modules/game/lib/look';
import {
  advanceClock,
  type DrawnSeat,
  EMPTY_BUFFER,
  pruneBuffer,
  type Rates,
  sampleSeats,
  START_VIEW_CLOCK,
  type StateBuffer,
  bufferState,
  type ViewClock,
} from '@/modules/game/lib/online/interpolation';
import type { PlayerInput, StateMessage, WelcomeMessage } from '@/modules/game/lib/online/protocol';
import type { RoomSetup } from '@/modules/game/lib/online/room';
import { NOTHING_PRESSED, type StepControls } from '@/modules/game/lib/onlineClient/inputs';
import {
  type Correction,
  type Corrections,
  drawnPlayer,
  fadeGap,
  type Prediction,
  predictInput,
  predictionSetup,
  restartPrediction,
  START_PREDICTION,
  takeState,
} from '@/modules/game/lib/onlineClient/prediction';
import type { FrameNote } from '@/modules/game/lib/onlineClient/report';
import type { PlayerState } from '@/modules/game/lib/physics';
import type { Quality } from '@/modules/game/lib/quality';
import { aimPoint } from '@/modules/game/lib/shooting';
import { carriedOf } from '@/modules/game/lib/weaponRegistry';

/** How far over her head a name tag sits, past her height, in metres. */
const TAG_ABOVE = 0.35;

/** How a name tag looks: drawn as text, over the view, never taking the pointer. */
const TAG_STYLE: Partial<CSSStyleDeclaration> = {
  position: 'absolute',
  left: '0',
  top: '0',
  padding: '2px 8px',
  borderRadius: '9999px',
  background: 'rgb(15 23 42 / 0.7)',
  color: 'white',
  font: '500 12px/1.5 system-ui, sans-serif',
  whiteSpace: 'nowrap',
  pointerEvents: 'none',
  willChange: 'transform',
};

/** How her prediction is going, for the admin's readout. */
export interface PredictionStats {
  /** How far ahead of the server's answer she is: the inputs it has not used yet, in ms. */
  ahead: number;
  /** What the server's states set right, by kind, since the match began. */
  corrections: Corrections;
}

export interface OnlineGame {
  /**
   * Seated, the first time or again (a return, a new join): a new buffer and view clock at the
   * rates it gives, her seat, her prediction started again, and the camera cut to her rather than
   * glide there.
   */
  welcome(message: WelcomeMessage): void;
  /**
   * A state: put in the buffer at its tick, for the others, drawn a little later between its
   * neighbours; and taken as the server's answer for her, which sets her prediction right.
   */
  state(message: StateMessage): void;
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
  /** Ticks between the newest state and the moment drawn, or `null` before any state. */
  bufferDepth(): number | null;
  predictionStats(): PredictionStats;
  dispose(): void;
}

/** How the online game reports to the page. Called from the frame loop: keep them cheap. */
export interface OnlineGameEvents {
  /**
   * One step's controls, 60 a second: for the connection to send. It answers with the input it
   * sent, as the server reads it, or `null` for none: she is predicted by what it gives back.
   */
  onInput?(controls: StepControls): PlayerInput | null;
  /** The pointer was locked to the game, or let go (Escape, another window). */
  onPointerLock?(locked: boolean): void;
  /** How far along the models' files are. */
  onLoading?(progress: AssetProgress): void;
  /** A frame drawn, at its time, with how far ahead she was: for the page's report. */
  onFrame?(frame: FrameNote): void;
  /** A state set her right: for the page's report. */
  onCorrection?(correction: Correction): void;
  /** The player marked a glitch (key G), once a press: for the page's report. */
  onMark?(): void;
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
 * Start an online match's view inside `container`: the level, a character for each seat, and the
 * camera behind her own. Each step it reads her keys, the camera and what the crosshair is on,
 * and hands them to the page as an input to send (`events.onInput`).
 *
 * - **Her own character is predicted** (`lib/onlineClient/prediction.ts`): each input the page
 *   sends steps her at once, as the server will, and each state the page hands back sets her
 *   right. A correction is drawn away over a tenth of a second, unless it is too far.
 * - **The others are drawn a little in the past**, sliding between the two states either side of
 *   the moment drawn (`lib/online/interpolation.ts`).
 *
 * Browser-only (WebGL, unless `drawer` gives three.js's new renderer, which starts after this
 * returns and tells `events.onFailure` if it cannot). Everything it creates is released by
 * `dispose()`. Built from what
 * single-player is built from (the stage, the following camera, the keyboard and the mouse), with
 * a frame of its own: only her steps run here, so there are no enemies, drones, shots or sounds to
 * draw.
 */
export function createOnlineGame(
  container: HTMLElement,
  {
    level: levelId,
    events = {},
    content = CONTENT,
    assets,
    quality = storedQuality(),
    look: picture = DEFAULT_LOOK,
    drawer,
  }: CreateOnlineGameParams,
): OnlineGame {
  const level = levelOf(content, levelId);
  /** Who every seat plays online: the first character (`defaultCharacter`), as the server has it. */
  const hero = defaultCharacter(content);
  /** Her shipped tuning: what the server moves everyone with, and what she is drawn at. */
  const drawn = defaultTuning(content).characters[hero.id];
  const store = assets ?? createAssetStore({ sizeOf: modelFileSize });
  const stopLoading = store.subscribe(() => events.onLoading?.(store.progress()));
  const stage = createStage(container, {
    level,
    props: content.props,
    models: propModelsOf(content.props),
    store,
    quality,
    look: picture,
    drawer,
    onFailure: (error) => events.onFailure?.(error),
  });
  const { renderer, scene } = stage;

  const input = createKeyboardInput(container);
  const mouse = createMouseLook(container, {
    camera: content.camera.settings,
    onLockChange: (locked) => events.onPointerLock?.(locked),
  });
  const follow = createFollowCamera({
    lens: content.camera.settings,
    mouse,
    blocks: level.blocks,
  });
  const { camera } = follow;
  // As single-player's sees: the interface with the world (`engine/layers.ts`).
  seesInterface(camera);
  stage.fit(camera);

  // Every seat is drawn as she is: her model, the first weapon of her own loadout.
  const model = characterModel(hero.model);
  const [hers] = carriedOf(hero, content.weapons);
  const look: PlayerLook = {
    hold: hers.hold,
    design: hers.design,
    weaponModel: weaponModelsOf(content.weapons)[hers.weapon.id] ?? null,
    clips: hero.clips,
  };
  /** Each seat's character, made as the seat is first drawn. */
  const views: (CharacterView | undefined)[] = [];
  const viewOf = (seat: number): CharacterView => {
    const existing = views[seat];
    if (existing) {
      return existing;
    }
    const view = createCharacterView(model, look, store);
    views[seat] = view;
    scene.add(view.root);
    return view;
  };
  /** What the camera follows before her character is drawn: the level's spawn. */
  const standIn = new THREE.Object3D();
  standIn.position.set(level.spawn.x, level.spawn.y, level.spawn.z);

  // The name tags: over the view, each placed over its character's head every frame.
  const tagLayer = document.createElement('div');
  Object.assign(tagLayer.style, {
    position: 'absolute',
    inset: '0',
    pointerEvents: 'none',
    overflow: 'hidden',
  });
  container.append(tagLayer);
  const tags: HTMLElement[] = [];
  let labels: readonly (string | null)[] = [];
  const tagOf = (seat: number): HTMLElement => {
    const existing = tags[seat];
    if (existing) {
      return existing;
    }
    const tag = document.createElement('div');
    Object.assign(tag.style, TAG_STYLE);
    tagLayer.append(tag);
    tags[seat] = tag;
    return tag;
  };
  const head = new THREE.Vector3();

  /** Put seat `seat`'s tag over `root`'s head, or hide it: no label, or the head is off the view. */
  function placeTag(seat: number, { root, connected }: TagPlace) {
    const label = labels[seat] ?? null;
    if (label === null && !tags[seat]) {
      return;
    }
    const tag = tagOf(seat);
    head.set(root.position.x, root.position.y + drawn.height + TAG_ABOVE, root.position.z);
    head.project(camera);
    const shown = label !== null && root.visible && head.z < 1 && Math.abs(head.x) <= 1.2;
    tag.style.display = shown ? '' : 'none';
    if (!shown) {
      return;
    }
    if (tag.textContent !== label) {
      tag.textContent = label;
    }
    const { clientWidth: width, clientHeight: height } = renderer.domElement;
    const x = ((head.x + 1) / 2) * width;
    const y = ((1 - head.y) / 2) * height;
    tag.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    tag.style.opacity = connected ? '1' : '0.6';
  }

  let buffer: StateBuffer = EMPTY_BUFFER;
  let clock: ViewClock = START_VIEW_CLOCK;
  let rates: Rates = { tickRate: 60, sendRate: 60 };
  /** Her seat, as the last `welcome` said. */
  let you = 0;
  /** The room as the server plays it, worked out at each `welcome`: what she is predicted on. */
  let setup: RoomSetup | null = null;
  let prediction: Prediction = START_PREDICTION;
  /**
   * Cut the camera to her at the next frame: the first, after each `welcome`, and after a
   * correction too far to draw away.
   */
  let snap = true;
  /** Seats seen in the last frame: a seat drawn for the first time is turned at once. */
  const seen: boolean[] = [];
  let active = true;
  /** The fixed steps owed: 60 inputs a second, whatever the screen's rate. */
  let steps: Clock = START_CLOCK;

  /** How far ahead of the server's answer she is, in ms, or `null` before its first. */
  const ahead = (): number | null =>
    prediction.answer === null ? null : prediction.pending.length * STEP * 1000;

  /** Hand `controls` to the page to send, and step her by what it sent. */
  function send(controls: StepControls) {
    const sent = events.onInput?.(controls) ?? null;
    if (sent !== null && setup !== null) {
      prediction = predictInput(prediction, { input: sent, setup, seat: you });
    }
  }

  /**
   * One input with nothing pressed: she stops at once, rather than when the server gives up. `menu`
   * says it is sent because a menu is open, for the page's report.
   */
  const still = (menu: boolean) =>
    send({ intent: NOTHING_PRESSED, yaw: mouse.orbit().yaw, pointing: null, menu });
  // A hidden tab draws no frames, so it sends no steps: one still input, and the server holds
  // her there. Her prediction goes on from the states that still come.
  const onVisibility = () => {
    if (document.hidden) {
      still(false);
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  /** One step's input: her keys, the camera's yaw, and the heading to what the crosshair is on. */
  function step() {
    for (let mark = input.readMarkKey(); mark > 0; mark--) {
      events.onMark?.();
    }
    if (!active) {
      still(true);
      return;
    }
    const orbit = mouse.orbit();
    const intent = input.read();
    const ray = follow.aimRay();
    // Where she will be as the server takes this input: where she is predicted.
    const at: Vec3 | null = prediction.player?.position ?? null;
    const pointedAt =
      at &&
      aimPoint({ origin: ray.origin, direction: ray.direction, level, minDistance: ray.near });
    send({
      intent,
      yaw: orbit.yaw,
      pointing: pointedAt ? headingToward(at, pointedAt) : null,
    });
    // The arrow keys turn the camera here as the server turns it, from the same yaw.
    const turned = applyControls(intent, {
      aim: { cameraYaw: orbit.yaw, heading: 0 },
      pointing: null,
      dt: STEP,
    });
    mouse.setOrbit({ ...orbit, yaw: turned.cameraYaw });
  }

  /** Put each seat's character where the moment drawn has it, and hide the free seats'. */
  function drawSeats(drawnSeats: readonly (DrawnSeat | null)[], frameTime: number) {
    const count = Math.max(drawnSeats.length, views.length);
    for (let seat = 0; seat < count; seat++) {
      const now = drawnSeats[seat] ?? null;
      const view = now ? viewOf(seat) : views[seat];
      if (!view) {
        continue;
      }
      view.root.visible = now !== null;
      if (now) {
        const { player } = now;
        view.root.position.set(player.position.x, player.position.y, player.position.z);
        if (seen[seat]) {
          turnCharacter(view.root, player.facing, frameTime);
        } else {
          view.root.rotation.y = player.facing;
        }
        view.sync({ player, alive: true, frameTime, tuning: drawn, aim: null });
      }
      seen[seat] = now !== null;
    }
  }

  const timer = new THREE.Timer();
  // Page Visibility: a hidden tab comes back with a zero delta instead of one huge frame.
  timer.connect(document);

  stage.loop((timestamp) => {
    events.onFrame?.({ at: timestamp, ahead: ahead() });
    timer.update(timestamp);
    const ticked = tick(steps, { frameTime: timer.getDelta(), scale: 1, paused: false });
    steps = ticked.clock;
    const { real } = ticked;

    // Her steps first: what she pressed moves her in the frame drawn next.
    for (let count = 0; count < ticked.steps; count++) {
      step();
    }
    prediction = fadeGap(prediction, real);

    clock = advanceClock(clock, { buffer, elapsed: real, rates });
    const sampled =
      clock.tick === null
        ? []
        : sampleSeats(buffer, { tick: clock.tick, tickRate: rates.tickRate });
    if (clock.tick !== null) {
      buffer = pruneBuffer(buffer, clock.tick);
    }
    const drawnSeats = withOwn(sampled, {
      own: drawnPlayer(prediction, ticked.alpha),
      seat: you,
    });
    drawSeats(drawnSeats, real);

    const mine = drawnSeats[you] ? views[you] : undefined;
    follow.place({ character: mine?.root ?? standIn, frameTime: real, snap });
    snap = snap && !mine;

    for (let seat = 0; seat < views.length; seat++) {
      const view = views[seat];
      if (view) {
        placeTag(seat, { root: view.root, connected: drawnSeats[seat]?.connected ?? true });
      }
    }
    stage.drawer.ahead(scene);
    stage.drawer.draw(scene, camera);
  });

  return {
    welcome(message) {
      buffer = EMPTY_BUFFER;
      clock = START_VIEW_CLOCK;
      rates = { tickRate: message.tickRate, sendRate: message.sendRate };
      you = message.you;
      setup = predictionSetup({
        level,
        seats: message.seats.length,
        speed: hero.tuning.speed,
      });
      // A new socket counts its inputs from 1 again: what was predicted on the last one is gone.
      prediction = restartPrediction(prediction);
      snap = true;
      seen.length = 0;
    },

    state(message) {
      buffer = bufferState(buffer, message);
      const seat = message.seats[you];
      if (seat && setup !== null) {
        const taken = takeState(prediction, { seat, tick: message.tick, setup, index: you });
        prediction = taken.prediction;
        snap = snap || (taken.correction?.snapped ?? false);
        if (taken.correction) {
          events.onCorrection?.(taken.correction);
        }
      }
    },

    setLabels(next) {
      labels = next;
    },

    setActive(next) {
      active = next;
    },

    play() {
      mouse.lock();
    },

    bufferDepth() {
      const { states } = buffer;
      return clock.tick === null || states.length === 0
        ? null
        : states[states.length - 1].tick - clock.tick;
    },

    predictionStats() {
      return {
        ahead: prediction.pending.length * STEP * 1000,
        corrections: prediction.corrections,
      };
    },

    dispose() {
      stage.loop(null);
      document.removeEventListener('visibilitychange', onVisibility);
      stopLoading();
      for (const view of views) {
        view?.dispose();
      }
      tagLayer.remove();
      input.dispose();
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

/** Her own seat, to draw where her prediction has her. */
interface OwnSeat {
  /** Her state as drawn, or `null` before the first state: then the states draw her. */
  own: PlayerState | null;
  seat: number;
}

/** `seats` as the states draw them, with her own drawn where her prediction has her. */
function withOwn(
  seats: readonly (DrawnSeat | null)[],
  { own, seat: you }: OwnSeat,
): readonly (DrawnSeat | null)[] {
  if (own === null) {
    return seats;
  }

  return Array.from({ length: Math.max(seats.length, you + 1) }, (_, seat) =>
    seat === you ? { connected: true, player: own } : (seats[seat] ?? null),
  );
}

/** What a name tag is placed by: the character's root, and whether its player is connected. */
interface TagPlace {
  root: THREE.Object3D;
  connected: boolean;
}
