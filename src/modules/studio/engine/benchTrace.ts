import type { Made } from '@/modules/studio/lib/bench';

/**
 * What a page makes for the GPU to draw with, counted where the browser is asked for it: on
 * WebGL the programs linked and the shaders compiled, on WebGPU the pipelines and the shader
 * modules made. A run of the benchmark reads it after every frame (`engine/benchRun.ts`), so its
 * record says which frame made what: a program made on a frame of the fight is a frame that
 * waits for it.
 *
 * It counts by standing in for the browser's own functions, on their prototypes, for as long as
 * it lives: whatever renderer draws is counted, three.js knowing nothing of it. `dispose` puts
 * the browser's back. A browser without one of the two APIs (and jsdom, with neither) has
 * nothing to stand in for there.
 */
export interface MadeTrace {
  /** What was made since this was last asked, or since the trace began. */
  take(): Made;
  dispose(): void;
}

/** The functions counted, by the global that holds their prototype. */
const COUNTED: Readonly<Record<string, Readonly<Record<string, keyof Made>>>> = {
  WebGL2RenderingContext: { linkProgram: 'pipelines', compileShader: 'shaders' },
  GPUDevice: {
    createRenderPipeline: 'pipelines',
    createRenderPipelineAsync: 'pipelines',
    createComputePipeline: 'pipelines',
    createComputePipelineAsync: 'pipelines',
    createShaderModule: 'shaders',
  },
};

type AnyFunction = (this: unknown, ...args: unknown[]) => unknown;

/** `name` of `prototype` calling `count` first, until what is returned is called. */
function counted(prototype: object, name: string, count: () => void): () => void {
  const original: unknown = Reflect.get(prototype, name);
  if (typeof original !== 'function') {
    return () => undefined;
  }
  // A method of the browser's: it is called on the context, or the device, it belongs to.
  const standIn: AnyFunction = function standIn(...args) {
    count();

    return Reflect.apply(original, this, args);
  };
  Reflect.set(prototype, name, standIn);

  return () => {
    // Only if nothing else has stood in since.
    if (Reflect.get(prototype, name) === standIn) {
      Reflect.set(prototype, name, original);
    }
  };
}

export function createMadeTrace(): MadeTrace {
  let made: Made = { pipelines: 0, shaders: 0 };
  const restore: (() => void)[] = [];

  for (const [holder, names] of Object.entries(COUNTED)) {
    const prototype: unknown = Reflect.get(globalThis, holder)?.prototype;
    if (typeof prototype !== 'object' || prototype === null) {
      continue;
    }
    for (const [name, kind] of Object.entries(names)) {
      restore.push(
        counted(prototype, name, () => {
          made = { ...made, [kind]: made[kind] + 1 };
        }),
      );
    }
  }

  return {
    take() {
      const taken = made;
      made = { pipelines: 0, shaders: 0 };

      return taken;
    },

    dispose() {
      for (const each of restore.splice(0)) {
        each();
      }
    },
  };
}
