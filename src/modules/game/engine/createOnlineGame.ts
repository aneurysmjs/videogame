import * as THREE from 'three';
import {
  type CharacterView,
  createCharacterView,
  type PlayerLook,
  turnCharacter,
} from '@/modules/game/engine/character';
import { createFollowCamera } from '@/modules/game/engine/followCamera';
import { createKeyboardInput } from '@/modules/game/engine/input';
import { createMouseLook } from '@/modules/game/engine/mouseLook';
import { createStage } from '@/modules/game/engine/stage';
import {
  type AssetProgress,
  type AssetStore,
  createAssetStore,
} from '@/modules/game/infra/assetStore';
import { characterModel } from '@/modules/game/infra/characterModels';
import { CONTENT } from '@/modules/game/infra/content';
import { modelFileSize, propModelsOf, weaponModelsOf } from '@/modules/game/infra/propModels';
import { type Clock, START_CLOCK, STEP, tick } from '@/modules/game/lib/clock';
import { carriedBy, type Content, defaultTuning, levelOf } from '@/modules/game/lib/content';
import { applyControls, headingToward } from '@/modules/game/lib/controls';
import type { Vec3 } from '@/modules/game/lib/level';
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
import type { StateMessage, WelcomeMessage } from '@/modules/game/lib/online/protocol';
import { NOTHING_PRESSED, type StepControls } from '@/modules/game/lib/onlineClient/inputs';
import { aimPoint } from '@/modules/game/lib/shooting';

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

export interface OnlineGame {
  /**
   * Seated, the first time or again (a return, a new join): a new buffer and view clock at the
   * rates it gives, her seat, and the camera cut to her rather than glide there.
   */
  welcome(message: WelcomeMessage): void;
  /** A state, put in the buffer at its tick: drawn a little later, between its neighbours. */
  state(message: StateMessage): void;
  /**
   * The name tag over each seat's character, by seat; `null` for none (her own, a free seat).
   * Drawn as text, never as markup.
   */
  setLabels(labels: readonly (string | null)[]): void;
  /**
   * Whether her keys and mouse play (not while a menu is open). Going from playing to not, one
   * input with nothing pressed is sent, so she stops at once.
   */
  setActive(active: boolean): void;
  /**
   * Take the mouse: focus the game and lock the pointer to it. Call it from a click or a key
   * (not Escape): browsers lock the pointer only then.
   */
  play(): void;
  /** Ticks between the newest state and the moment drawn, or `null` before any state. */
  bufferDepth(): number | null;
  dispose(): void;
}

/** How the online game reports to the page. Called from the frame loop: keep them cheap. */
export interface OnlineGameEvents {
  /** One step's controls, 60 a second while she plays: for the connection to send. */
  onInput?(controls: StepControls): void;
  /** The pointer was locked to the game, or let go (Escape, another window). */
  onPointerLock?(locked: boolean): void;
  /** How far along the models' files are. */
  onLoading?(progress: AssetProgress): void;
}

export interface CreateOnlineGameParams {
  /** The room's level, by its id, as its `welcome` names it. */
  level: string;
  events?: OnlineGameEvents;
  /** What the game is made of: what ships (`CONTENT`) unless a test gives its own. */
  content?: Content;
  /** The page's store of files, shared; without one, the game makes its own. */
  assets?: AssetStore;
  /** Draw as a phone can: no shadows. Unless told, a device whose main pointer is a finger. */
  lowTier?: boolean;
}

/**
 * Start an online match's view inside `container`: the level, a character for each seat drawn
 * where the server's states put it, and the camera behind her own. It simulates nobody, not even
 * her: each step it reads her keys, the camera and what the crosshair is on, and hands them to the
 * page as an input to send (`events.onInput`). The states the page hands back are drawn a little
 * in the past, sliding between the two either side of the moment drawn (`lib/online/
 * interpolation.ts`). Browser-only (WebGL). Everything it creates is released by `dispose()`.
 *
 * Built from what single-player is built from (the stage, the following camera, the keyboard and
 * the mouse), with a frame of its own: no rules run here, so there are no enemies, drones, shots or
 * sounds to draw.
 */
export function createOnlineGame(
  container: HTMLElement,
  {
    level: levelId,
    events = {},
    content = CONTENT,
    assets,
    lowTier = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
  }: CreateOnlineGameParams,
): OnlineGame {
  const level = levelOf(content, levelId);
  /** The shipped tuning: what the server moves everyone with, and what she is drawn at. */
  const { character: drawn } = defaultTuning(content);
  const store = assets ?? createAssetStore({ sizeOf: modelFileSize });
  const stopLoading = store.subscribe(() => events.onLoading?.(store.progress()));
  const stage = createStage(container, {
    level,
    props: content.props,
    models: propModelsOf(content.props),
    store,
    lowTier,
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
  stage.fit(camera);

  // Every seat is drawn as the player is: her model, her gun.
  const model = characterModel(content.player.model);
  const hers = carriedBy(content.player, content.weapons);
  const look: PlayerLook = {
    hold: hers.hold,
    design: hers.design,
    weaponModel: weaponModelsOf(content.weapons)[hers.weapon.id] ?? null,
    clips: content.player.clips,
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
  /** Cut the camera to her at the next frame: the first, and after each `welcome`. */
  let snap = true;
  /** Seats seen in the last frame: a seat drawn for the first time is turned at once. */
  const seen: boolean[] = [];
  let active = true;
  /** The fixed steps owed: 60 inputs a second, whatever the screen's rate. */
  let steps: Clock = START_CLOCK;

  /** One input with nothing pressed: she stops at once, rather than when the server gives up. */
  const still = () =>
    events.onInput?.({ intent: NOTHING_PRESSED, yaw: mouse.orbit().yaw, pointing: null });
  const onVisibility = () => {
    if (document.hidden && active) {
      still();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  /** One step's input: her keys, the camera's yaw, and the heading to what the crosshair is on. */
  function step(at: Vec3 | null) {
    const orbit = mouse.orbit();
    const intent = input.read();
    const ray = follow.aimRay();
    const pointedAt =
      at &&
      aimPoint({ origin: ray.origin, direction: ray.direction, level, minDistance: ray.near });
    events.onInput?.({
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

  renderer.setAnimationLoop((timestamp) => {
    timer.update(timestamp);
    const ticked = tick(steps, { frameTime: timer.getDelta(), scale: 1, paused: false });
    steps = ticked.clock;
    const { real } = ticked;

    clock = advanceClock(clock, { buffer, elapsed: real, rates });
    const drawnSeats =
      clock.tick === null
        ? []
        : sampleSeats(buffer, { tick: clock.tick, tickRate: rates.tickRate });
    if (clock.tick !== null) {
      buffer = pruneBuffer(buffer, clock.tick);
    }
    drawSeats(drawnSeats, real);

    const mine = drawnSeats[you] ? views[you] : undefined;
    if (active) {
      const at = mine ? mine.root.position : null;
      for (let count = 0; count < ticked.steps; count++) {
        step(at);
      }
    }
    follow.place({ character: mine?.root ?? standIn, frameTime: real, snap });
    snap = snap && !mine;

    for (let seat = 0; seat < views.length; seat++) {
      const view = views[seat];
      if (view) {
        placeTag(seat, { root: view.root, connected: drawnSeats[seat]?.connected ?? true });
      }
    }
    renderer.render(scene, camera);
  });

  return {
    welcome(message) {
      buffer = EMPTY_BUFFER;
      clock = START_VIEW_CLOCK;
      rates = { tickRate: message.tickRate, sendRate: message.sendRate };
      you = message.you;
      snap = true;
      seen.length = 0;
    },

    state(message) {
      buffer = bufferState(buffer, message);
    },

    setLabels(next) {
      labels = next;
    },

    setActive(next) {
      if (active && !next) {
        still();
      }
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

    dispose() {
      renderer.setAnimationLoop(null);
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

/** What a name tag is placed by: the character's root, and whether its player is connected. */
interface TagPlace {
  root: THREE.Object3D;
  connected: boolean;
}
