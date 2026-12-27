import type { RendererChoice } from '@/modules/game/lib/renderer';
import type { StudioMessageKey } from '@/modules/studio/hooks/useStudioTranslation';

/** A renderer's name and what it is, in the studio's text: the pickers' options. */
export interface RendererText {
  label: StudioMessageKey;
  hint: StudioMessageKey;
}

/** Each choice of renderer (`lib/renderer.ts`) as the editor and the Benchmark tab name it. */
export const RENDERER_KEYS: Readonly<Record<RendererChoice, RendererText>> = {
  classic: { label: 'renderer.classic.label', hint: 'renderer.classic.hint' },
  webgpu: { label: 'renderer.webgpu.label', hint: 'renderer.webgpu.hint' },
  webgl2: { label: 'renderer.webgl2.label', hint: 'renderer.webgl2.hint' },
};
