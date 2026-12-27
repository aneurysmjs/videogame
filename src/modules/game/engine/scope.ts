import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  positionGeometry,
  screenCoordinate,
  select,
  smoothstep,
  sRGBTransferEOTF,
  texture,
  uniform,
  varying,
  vec3,
  vec4,
} from 'three/tsl';
import { type Node, NodeMaterial, type TextureNode } from 'three/webgpu';
import type { Drawer, LensTarget } from '@/modules/game/engine/drawer';
import { catchUp } from '@/modules/game/lib/camera';
import {
  lensAt,
  lensFieldOfView,
  raisedAt,
  SCOPE,
  zoomAt,
  zoomedFieldOfView,
} from '@/modules/game/lib/scope';

/** The colours of the weapon whose scope it is: its body, and the strip that glows on it. */
export interface ScopeColours {
  body: string;
  accent: string;
}

export interface DrawScopeParams {
  /** What draws the frame (`engine/drawer.ts`): the same one every frame. */
  drawer: Drawer;
  scene: THREE.Scene;
  /** The camera the frame is drawn from: the game's, turned by what only shows (`drawnCamera`). */
  camera: THREE.PerspectiveCamera;
  /** How far up the scope is (`lib/scope.ts`): at 0 the frame is drawn as it always was. */
  share: number;
  /** How many times nearer its lens shows what she aims at, all the way up (its `zoom`). */
  zoom: number;
  /** The colours of the weapon whose scope it is: its rear, under the eyepiece, is drawn in them. */
  colours: ScopeColours;
  /** The view's size, in CSS pixels. */
  width: number;
  height: number;
  /** Real seconds since the last frame: the scope's shadow follows how fast the view turns. */
  real: number;
}

/**
 * Drawing a frame with a scope up, over the frame as it always was: what she sees through it.
 */
export interface ScopeView {
  /**
   * Draw a frame: the scene from `camera`; then, with the scope up at all, the scope over it (its
   * eyepiece and the weapon's rear coming up from below, then the lens showing the zoomed view).
   * The first frame it draws also has made what the scope is drawn with, long before a scope
   * comes up.
   */
  draw(params: DrawScopeParams): void;
  dispose(): void;
}

/** How the scope is drawn: numbers of the view, not of the game. */
const SIGHT = {
  /** The eyepiece's colour: a scope is black whatever the weapon under it. */
  eyepiece: '#17191d',
  /** The largest side the lens is drawn at, in device pixels. */
  maxLens: 2048,
  /** Of the view's height: how far below its place the weapon starts as it comes up. */
  rise: 0.9,
  /**
   * Seconds of turning the scope's shadow shows: the dark edge of the lens slides the other way
   * as she turns, as far as the view turned in that long, and back once she stops.
   */
  shadowLag: 0.02,
  /** The furthest the shadow slides, in lens radii. */
  maxShadow: 0.3,
  /** Seconds the shadow takes to follow. */
  shadowTrail: 0.08,
  /** How far the eyepiece and the weapon's rear lag behind as she turns, of the shadow's slide. */
  sway: 0.12,
} as const;

/** How large the scope is drawn to have made what draws it, unseen: a pixel holds a million. */
const UNSEEN = 1e-6;

/** What the lens's shader is given: the zoomed view, and how a frame lays the lens out. */
interface LensInputs {
  /** The zoomed view (`lensTarget`). */
  view: TextureNode;
  /** The middle of the screen and the lens's radius, in device pixels. */
  center: Node<'vec2'>;
  radius: Node<'float'>;
  /** How far the scope's shadow has slid, in lens radii. */
  shadow: Node<'vec2'>;
  /** How much of the lens shows, 0 to 1. */
  shown: Node<'float'>;
  /** Past a half when the view holds colours as the screen shows them, not light. */
  encoded: Node<'float'>;
  /**
   * Where the view holds light nothing has put through the look's curve (a pipeline's square,
   * `LensTarget.develop`): what the lens puts it through itself. Left out, the view is shown as
   * it is.
   */
  develop?: LensTarget['develop'];
}

/**
 * The lens, as nodes (`engine/nodes.ts`): the zoomed view, sampled where each pixel falls on the
 * screen, darker to its edge.
 */
function lensColour({
  view,
  center,
  radius,
  shadow,
  shown,
  encoded,
  develop,
}: LensInputs): Node<'vec4'> {
  const local = varying(positionGeometry.xy);
  // The zoomed view is drawn square round the middle of the screen, as large as the lens: each
  // pixel takes what lands on it there, wherever the eyepiece has swayed to.
  const uv = screenCoordinate.sub(center).div(radius.mul(2)).add(0.5);
  // Its colours part a little toward the edge, as a lens's do.
  const apart = uv.sub(0.5).mul(local.dot(local)).mul(0.012);
  const seen = vec3(view.sample(uv.add(apart)).r, view.sample(uv).g, view.sample(uv.sub(apart)).b);
  // Under a tone curve the view holds colours as the screen shows them (lensTarget): back to
  // light, for what follows and the colour space after it.
  // A pipeline's square holds light the frame's passes were not laid on: the grading and the
  // curve are laid on here, as the frame's last pass lays them on what is round the scope.
  const light = develop
    ? develop(seen)
    : (select(
        encoded.greaterThan(0.5),
        sRGBTransferEOTF(seen) as Node<'vec3'>,
        seen,
      ) as Node<'vec3'>);
  // A touch cooler and dimmer than the eye sees, and dark toward the edge, the dark sliding the
  // other way as she turns (the scope's shadow), with a thin black rim where the glass ends.
  const edge = smoothstep(0.72, 1.02, local.sub(shadow).length());
  const rim = smoothstep(0.94, 1.0, local.length());
  const dimmed = light
    .mul(vec3(0.93, 0.97, 1.03))
    .mul(edge.mul(0.92).oneMinus().mul(rim.oneMinus()));

  return vec4(dimmed, shown);
}

/**
 * The eyepiece's outline, in lens radii, from inside the tube round its lip and back along its
 * outside: turned about its axis, it is the black ring round the lens.
 */
const EYEPIECE: readonly [number, number][] = [
  [0.98, -0.3],
  [1.0, 0],
  [1.04, 0.07],
  [1.12, 0.1],
  [1.22, 0.09],
  [1.3, 0.04],
  [1.33, -0.05],
  [1.31, -0.4],
];

/** A part of the weapon's rear: a rounded block, in lens radii, where it sits under the lens. */
interface Block {
  size: [number, number, number];
  at: [number, number, number];
  colour: 'body' | 'accent' | 'eyepiece';
}

/**
 * The weapon's rear, under the eyepiece: the scope's mount, the receiver it sits on, and the strip
 * that glows along the receiver's top (the weapon's accent, as its body has one).
 */
const REAR: readonly Block[] = [
  { size: [0.62, 0.5, 0.7], at: [0, -1.28, -0.45], colour: 'eyepiece' },
  { size: [1.25, 2.4, 1.2], at: [0, -2.7, -0.9], colour: 'body' },
  { size: [0.1, 0.05, 1], at: [0, -1.49, -0.75], colour: 'accent' },
];

/**
 * What draws the scope over a frame: the lens (the scene drawn a second time, zoomed, into a
 * square the lens's size), and the eyepiece and the weapon's rear in a scene of their own, lit on
 * their own and drawn last, over everything, so nothing in the world ever passes in front of them.
 * Laid out in CSS pixels (an orthographic camera over the view); the lens is `SCOPE.lens` of the
 * view's height in radius, in the middle, where the crosshair is. While the scope is down it costs
 * the frame nothing: the frame is drawn as it always was.
 */
export function createScopeView(): ScopeView {
  /**
   * The square the zoomed view is drawn into (`Drawer.lensTarget`), made with the first frame,
   * and whether it was made for a look with a tone curve.
   */
  let lens: LensTarget | null = null;
  let curved = false;
  /** Whether the lens's shader develops its square itself (a pipeline's): set with the first. */
  let developing = false;
  /** What the lens shows until its square is made: nothing. */
  const blank = new THREE.Texture();
  const lensCamera = new THREE.PerspectiveCamera();

  const sight = new THREE.Scene();
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, -10_000, 10_000);
  const hemisphere = new THREE.HemisphereLight('#e8f0ff', '#2c2c2c', 1.6);
  const sun = new THREE.DirectionalLight('#ffffff', 2.4);
  sun.position.set(-0.6, 1, 1.4);
  sight.add(hemisphere, sun, sun.target);

  /** Everything that comes up with the weapon, scaled to the lens's radius. */
  const rig = new THREE.Group();
  sight.add(rig);

  /** What a frame gives the lens's shader, each by its name. */
  const view = texture(blank).setName('lensView');
  const center = uniform(new THREE.Vector2()).setName('lensCenter');
  const radius = uniform(1).setName('lensRadius');
  const shadow = uniform(new THREE.Vector2()).setName('lensShadow');
  const shown = uniform(0).setName('lensShown');
  const encoded = uniform(0).setName('lensEncoded');
  const lensMaterial = new NodeMaterial();
  const inputs: LensInputs = { view, center, radius, shadow, shown, encoded };
  lensMaterial.colorNode = lensColour(inputs);
  // Put out as it is, and nothing fogs the scope: the view has been through the curve as it was
  // drawn, or, where a pipeline draws the frame, as the lens develops it (`LensTarget.develop`).
  lensMaterial.toneMapped = false;
  lensMaterial.fog = false;
  lensMaterial.transparent = true;
  lensMaterial.depthWrite = false;
  const glass = new THREE.Mesh(new THREE.CircleGeometry(1, 96), lensMaterial);
  rig.add(glass);

  const materials = {
    eyepiece: new THREE.MeshStandardMaterial({
      color: SIGHT.eyepiece,
      roughness: 0.65,
      metalness: 0.15,
    }),
    body: new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.35 }),
    accent: new THREE.MeshStandardMaterial({ emissiveIntensity: 0.7, roughness: 0.4 }),
  };

  const eyepiece = new THREE.Mesh(
    new THREE.LatheGeometry(
      EYEPIECE.map(([radius, along]) => new THREE.Vector2(radius, along)),
      96,
    ).rotateX(Math.PI / 2),
    materials.eyepiece,
  );
  // Turned so its axis points at the camera: its lip toward her, the lens inside it.
  eyepiece.material.side = THREE.DoubleSide;
  rig.add(eyepiece);

  for (const { size, at, colour } of REAR) {
    const [width, height, depth] = size;
    const block = new THREE.Mesh(
      new RoundedBoxGeometry(width, height, depth, 3, Math.min(width, height, depth) * 0.2),
      materials[colour],
    );
    block.position.set(...at);
    rig.add(block);
  }

  /** The colours the weapon's rear was last drawn in: set again only when they change. */
  let drawnIn: ScopeColours | null = null;
  /** Which way the view faced at the last frame, and where the scope's shadow has slid to. */
  const facing = new THREE.Vector3();
  let faced = false;
  const slid = new THREE.Vector2();
  const aheadNow = new THREE.Vector3();
  const turned = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const buffer = new THREE.Vector2();

  /** Colour the weapon's rear as the weapon in her hand is. */
  function colour(colours: ScopeColours) {
    if (drawnIn?.body === colours.body && drawnIn.accent === colours.accent) {
      return;
    }
    drawnIn = colours;
    materials.body.color.set(colours.body);
    materials.accent.color.set(colours.accent);
    materials.accent.emissive.set(colours.accent);
  }

  /**
   * How far the scope's shadow has slid, in lens radii: the other way from how far the view turned
   * over the last `SIGHT.shadowLag` seconds, followed over `SIGHT.shadowTrail`.
   */
  function slide(camera: THREE.PerspectiveCamera, real: number, halfAngle: number) {
    camera.getWorldDirection(aheadNow);
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    let x = 0;
    let y = 0;

    if (faced && real > 0 && halfAngle > 0) {
      // The turn since the last frame, along the view's right and up, as a rate.
      turned.subVectors(aheadNow, facing);
      const perLens = SIGHT.shadowLag / real / halfAngle;
      x = THREE.MathUtils.clamp(-turned.dot(right) * perLens, -SIGHT.maxShadow, SIGHT.maxShadow);
      y = THREE.MathUtils.clamp(-turned.dot(up) * perLens, -SIGHT.maxShadow, SIGHT.maxShadow);
    }
    facing.copy(aheadNow);
    faced = true;
    const along = catchUp(SIGHT.shadowTrail, real);
    slid.set(slid.x + (x - slid.x) * along, slid.y + (y - slid.y) * along);
  }

  /**
   * The lens's square for the look `drawer` draws with now: made with the first frame, and again
   * when the look gains a tone curve or loses its own (the editor's doing).
   */
  function squareFor({ renderer, lensTarget }: Drawer): THREE.RenderTarget {
    const wanted = renderer.toneMapping !== THREE.NoToneMapping;
    if (lens === null || curved !== wanted) {
      curved = wanted;
      lens?.target.dispose();
      lens = lensTarget(curved);
      view.value = lens.target.texture;
      encoded.value = lens.encoded ? 1 : 0;
      if (lens.develop && !developing) {
        // Before anything is made for the lens: its shader is written with what develops it.
        developing = true;
        lensMaterial.colorNode = lensColour({ ...inputs, develop: lens.develop });
        lensMaterial.needsUpdate = true;
      }
    }

    return lens.target;
  }

  /** Draw the zoomed view into the lens's square, the shadows as the frame drew them. */
  function drawLens({ drawer, scene, camera, share, zoom, height }: DrawScopeParams) {
    const { renderer } = drawer;
    const target = squareFor(drawer);
    const side = Math.min(
      SIGHT.maxLens,
      Math.max(1, Math.round(2 * SCOPE.lens * height * renderer.getPixelRatio())),
    );
    if (target.width !== side) {
      target.setSize(side, side);
    }

    lensCamera.copy(camera, false);
    lensCamera.fov = lensFieldOfView(zoomedFieldOfView(camera.fov, zoomAt(zoom, share)));
    lensCamera.aspect = 1;
    lensCamera.updateProjectionMatrix();
    lensCamera.updateMatrixWorld();

    renderer.setRenderTarget(target);
    drawer.drawAgain(scene, lensCamera);
    renderer.setRenderTarget(null);

    return lensCamera.fov / 2;
  }

  /** Lay the scope out over a view `width` by `height` CSS pixels, its lens `across` in radius. */
  function layOut(width: number, height: number) {
    flat.left = -width / 2;
    flat.right = width / 2;
    flat.top = height / 2;
    flat.bottom = -height / 2;
    flat.updateProjectionMatrix();
  }

  /** Draw the scope's own scene over the frame: nothing in the world passes in front of it. */
  function drawSight({ renderer }: Drawer) {
    const clearedWas = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(sight, flat);
    renderer.autoClear = clearedWas;
  }

  /**
   * Have made what the scope is drawn with, for a renderer that makes nothing without drawing
   * it (`Drawer.compile`): the zoomed view drawn once into its square, and the scope's own scene
   * once over the frame, too small to cover a pixel. What three.js makes for a draw it keeps
   * only while something is drawn with it, so the scope's scene is what holds it.
   */
  function drawUnseen(params: DrawScopeParams) {
    drawLens({ ...params, share: 1 });
    layOut(params.width, params.height);
    rig.scale.setScalar(UNSEEN);
    rig.position.set(0, 0, 0);
    glass.visible = true;
    shown.value = 0;
    drawSight(params.drawer);
  }

  /** Whether the programs of what the scope draws have been made: see `draw`. */
  let made = false;

  return {
    draw(params) {
      const { drawer, scene, camera, share, width, height, real } = params;
      const { renderer } = drawer;
      // The lens's square is there before anything is made for the lens.
      squareFor(drawer);
      drawer.ahead(scene);
      drawer.draw(scene, camera);

      if (!made) {
        // With the game's first frame, not the scope's first. three.js writes the lens's shader
        // from its nodes, in JavaScript, the first time its program is asked for, which made the
        // first frame through a scope 2 to 3 ms longer than it was with a shader of its own.
        // Made here, with the eyepiece's and the weapon's rear's, nothing is left to that frame.
        made = true;
        if (!drawer.compile(sight, flat)) {
          drawUnseen(params);
        }
      }

      if (share <= 0) {
        // Down, it starts from still the next time it comes up.
        faced = false;
        slid.set(0, 0);

        return;
      }

      const showing = lensAt(share);
      const halfAngle = showing > 0 ? THREE.MathUtils.degToRad(drawLens(params)) : 0;
      slide(camera, real, halfAngle);
      colour(params.colours);

      const across = SCOPE.lens * height;
      layOut(width, height);

      // It comes up from below as the weapon comes up to her eye, and lags a little as she turns.
      rig.scale.setScalar(across);
      rig.position.set(
        slid.x * SIGHT.sway * across,
        slid.y * SIGHT.sway * across - (1 - raisedAt(share)) * SIGHT.rise * height,
        0,
      );
      glass.visible = showing > 0;
      renderer.getDrawingBufferSize(buffer);
      center.value.set(buffer.x / 2, buffer.y / 2);
      radius.value = across * renderer.getPixelRatio();
      shadow.value.copy(slid);
      shown.value = showing;

      drawSight(drawer);
    },

    dispose() {
      lens?.target.dispose();
      blank.dispose();
      sight.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
        }
      });
      lensMaterial.dispose();
      for (const material of Object.values(materials)) {
        material.dispose();
      }
    },
  };
}
