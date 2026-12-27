/**
 * Which renderer of three.js draws a game. A player's game is drawn by the first, and is offered
 * no choice: the others are the admin's to try, from the editor beside the game and from the
 * workbench's Benchmark tab (phase 3 of the rendering plan).
 *
 * - `classic`: `WebGLRenderer`, with its handler for the game's node materials. What ships.
 * - `webgpu`: `WebGPURenderer` on WebGPU. Where the browser has none, three.js falls back to
 *   its own WebGL 2 without a word: what is drawing says so (`DrawnBy`).
 * - `webgl2`: `WebGPURenderer` on its WebGL 2 backend, asked for by name.
 */
export const RENDERERS = ['classic', 'webgpu', 'webgl2'] as const;

export type RendererChoice = (typeof RENDERERS)[number];

/** What draws a game unless an admin picks another. */
export const DEFAULT_RENDERER: RendererChoice = 'classic';

/**
 * `value` as a choice of renderer: the default for anything that is not one (nothing kept, a
 * renderer taken away since, something else left under the key).
 */
export function parseRenderer(value: unknown): RendererChoice {
  return RENDERERS.find((renderer) => renderer === value) ?? DEFAULT_RENDERER;
}

/** What is drawing a game: the renderer of three.js, and the browser's API it draws through. */
export interface DrawnBy {
  renderer: 'WebGLRenderer' | 'WebGPURenderer';
  backend: 'WebGL 2' | 'WebGPU';
}

/** What a choice is drawn by where the browser has everything it asks for. */
export const ASKED_FOR: Readonly<Record<RendererChoice, DrawnBy>> = {
  classic: { renderer: 'WebGLRenderer', backend: 'WebGL 2' },
  webgpu: { renderer: 'WebGPURenderer', backend: 'WebGPU' },
  webgl2: { renderer: 'WebGPURenderer', backend: 'WebGL 2' },
};

/**
 * Whether what draws is not what `choice` asked for: WebGPU asked for where there is none (the
 * new renderer on its own WebGL 2), or a device that keeps today's renderer whatever is asked
 * (a phone).
 */
export function fellBack(choice: RendererChoice, { renderer, backend }: DrawnBy): boolean {
  const asked = ASKED_FOR[choice];

  return asked.renderer !== renderer || asked.backend !== backend;
}
