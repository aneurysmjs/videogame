import * as THREE from 'three';
import type { Look, ToneCurve } from '@/modules/game/lib/look';
import { type SkyColours, skyPixels } from '@/modules/game/lib/sky';

/**
 * The look of the picture, put on a renderer and a scene (`lib/look.ts` says what a look is):
 * the tone curve and the exposure, the surroundings that light and are reflected, and the two
 * lights' strengths. One place for the game's stage and the studio's model preview, so the Fit
 * tab shows a model as the game does.
 */

/**
 * The level's surroundings. The horizon is the colour of the background and of the fog, so what
 * a metal reflects is the sky that is seen. The ground is the colour the sky light has always
 * given from below (`createLights`), darker than the floor in the sun: with the sunlit floor's
 * own colour (`#7da16b`) nearly twice the green came up from below, and skin out of the sun
 * turned green.
 */
export const SKY: SkyColours = {
  horizon: '#9ccbea',
  zenith: '#7fb5e4',
  ground: '#5d7a4a',
};

/** The surroundings' picture: small, for they are a smooth run of colours with no detail. */
const ENVIRONMENT_SIZE = { width: 256, height: 128 } as const;

/**
 * The `soft` curve's two numbers: where it starts to bend, of white, and how far a colour pales
 * as it does. The curve is written twice, for three.js's classic materials (below) and for what
 * is drawn as nodes (`softToneMapping`, `engine/nodes.ts`): both read these.
 */
export const SOFT = { start: 0.8, paling: 0.15 } as const;

/**
 * The `soft` curve: Khronos PBR Neutral's roll-off (from four fifths of white the brightest
 * channel is brought under white, the others with it, paling a little as it goes) without the
 * twenty-fifth of white Neutral first takes off every colour. Neutral takes it for the sheen a
 * surface has under a studio's white surroundings; here it only blackened what was dark (her
 * suit lost its folds). Below four fifths of white a colour comes out as it went in.
 *
 * This is the curve three.js's classic materials read. What is drawn as nodes reads the same
 * curve written as nodes (`softToneMapping`, `engine/nodes.ts`), from the same two numbers
 * (`SOFT`): both stay until no classic material is left.
 */
const SOFT_CURVE = /* glsl */ `
vec3 CustomToneMapping( vec3 color ) {
  const float start = ${SOFT.start.toFixed(2)};
  const float paling = ${SOFT.paling.toFixed(2)};
  color *= toneMappingExposure;
  float peak = max( color.r, max( color.g, color.b ) );
  if ( peak < start ) return color;
  float d = 1.0 - start;
  float newPeak = 1.0 - d * d / ( peak + d - start );
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / ( paling * ( peak - newPeak ) + 1.0 );
  return mix( color, vec3( newPeak ), g );
}
`;

/** The curve three.js leaves for a game to write, as it ships: it does nothing. */
const CUSTOM_CURVE = 'vec3 CustomToneMapping( vec3 color ) { return color; }';

// three.js has one custom curve for the whole page, read from its shader chunks as a program is
// made: it is written here once, before any renderer makes one.
if (THREE.ShaderChunk.tonemapping_pars_fragment.includes(CUSTOM_CURVE)) {
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
    CUSTOM_CURVE,
    SOFT_CURVE,
  );
}

const CURVES: Record<Exclude<ToneCurve, 'none'>, THREE.ToneMapping> = {
  soft: THREE.CustomToneMapping,
  neutral: THREE.NeutralToneMapping,
  agx: THREE.AgXToneMapping,
  aces: THREE.ACESFilmicToneMapping,
};

/** The two lights of a scene: the whole sky's, and the sun's. */
export interface Lights {
  sky: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
}

/**
 * The two lights, in the level's colours and with the sun where it stands: as strong as a look
 * says once one is applied (`createPicture`). Whoever draws shadows sets the sun's up.
 */
export function createLights(): Lights {
  const sky = new THREE.HemisphereLight('#cfe8ff', '#5d7a4a', 0);
  const sun = new THREE.DirectionalLight('#fff4e0', 0);
  sun.position.set(15, 25, 10);

  return { sky, sun };
}

/**
 * How three.js is to bring light under the screen's white. With no curve and the exposure left
 * at 1 it does nothing at all, and the materials' programs are those the game always had; with no
 * curve and another exposure, light is multiplied and still clips.
 */
function toneMapping({ curve, exposure }: Look): THREE.ToneMapping {
  if (curve === 'none') {
    return exposure === 1 ? THREE.NoToneMapping : THREE.LinearToneMapping;
  }

  return CURVES[curve];
}

/** The surroundings as a renderer lights and reflects with them. */
export interface Surroundings {
  /** What a scene is given as its environment. */
  texture: THREE.Texture;
  dispose(): void;
}

/** What makes a renderer's surroundings from their picture, which it keeps or lets go of. */
export type MakeSurroundings = (picture: THREE.DataTexture) => Surroundings;

/**
 * The surroundings' picture (`skyPixels`): the whole sky and the ground under it, in linear
 * light, laid out as a map of the world is.
 */
function skyPicture(): THREE.DataTexture {
  const { width, height } = ENVIRONMENT_SIZE;
  const picture = new THREE.DataTexture(
    Uint16Array.from(skyPixels(SKY, ENVIRONMENT_SIZE), THREE.DataUtils.toHalfFloat),
    width,
    height,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  picture.mapping = THREE.EquirectangularReflectionMapping;
  picture.colorSpace = THREE.LinearSRGBColorSpace;
  picture.magFilter = THREE.LinearFilter;
  picture.minFilter = THREE.LinearFilter;
  picture.needsUpdate = true;

  return picture;
}

/**
 * The surroundings as today's renderer lights and reflects with them: their picture, blurred
 * once for every roughness a surface may have. three.js's new renderer blurs the picture itself,
 * the first time a scene is drawn with it (`engine/nodeDrawer.ts`).
 */
export function classicSurroundings(renderer: THREE.WebGLRenderer): MakeSurroundings {
  return (picture) => {
    const generator = new THREE.PMREMGenerator(renderer);
    const environment = generator.fromEquirectangular(picture);
    generator.dispose();
    picture.dispose();

    return { texture: environment.texture, dispose: () => environment.dispose() };
  };
}

/** What of a renderer a look is put on: both of three.js's have them. */
export interface Toned {
  toneMapping: THREE.ToneMapping;
  toneMappingExposure: number;
}

export interface PictureParams {
  renderer: Toned;
  scene: THREE.Scene;
  lights: Lights;
  /** The surroundings as `renderer` lights with them (`classicSurroundings` for today's). */
  surroundings: MakeSurroundings;
}

/** A renderer and a scene drawn with a look. */
export interface Picture {
  /** Draw with `look` from the next frame on. */
  set(look: Look): void;
  /** Release the surroundings' picture. The renderer, the scene and the lights are the caller's. */
  dispose(): void;
}

/**
 * What draws `scene` on `renderer` with a look, and with another whenever it is given one. The
 * surroundings' picture is made the first time a look has them light anything: at once, as a
 * game is set up, for a look that does, so no frame of the game waits for it.
 */
export function createPicture({ renderer, scene, lights, surroundings }: PictureParams): Picture {
  let environment: Surroundings | null = null;

  return {
    set(look) {
      renderer.toneMapping = toneMapping(look);
      renderer.toneMappingExposure = look.exposure;

      if (look.environment > 0) {
        environment ??= surroundings(skyPicture());
        scene.environment = environment.texture;
        scene.environmentIntensity = look.environment;
      } else {
        // Without one, the materials' programs are those that never read an environment.
        scene.environment = null;
      }

      lights.sky.intensity = look.sky;
      lights.sun.intensity = look.sun;
    },

    dispose() {
      scene.environment = null;
      environment?.dispose();
      environment = null;
    },
  };
}
