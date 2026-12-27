/**
 * Which of three.js's two renderers is drawing, as a hook or a build of nodes is handed it: a
 * file of its own, importing nothing, so what asks (a fade, a speck) brings no node system with
 * it into a chunk that draws no nodes (the studio's previews).
 */

/**
 * What of a renderer says which it is: three.js's own mark of its new one. A hook of three.js
 * is typed as given today's renderer whichever draws, so the question takes any object.
 */
export interface KindOfRenderer {
  readonly isWebGPURenderer?: boolean;
}

/**
 * Whether `renderer` is three.js's new one (`WebGPURenderer`, on either of its backends): every
 * material drawn as nodes, each putting out light, the tone curve laid on after. It also keeps
 * nothing a draw made once nothing is drawn with it (`engine/nodeDrawer.ts`). Not for a hook
 * called with no renderer at all (a test's).
 */
export function drawsLight(renderer: object | null | undefined): boolean {
  return (renderer as KindOfRenderer | null | undefined)?.isWebGPURenderer === true;
}
