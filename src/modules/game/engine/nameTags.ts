import * as THREE from 'three';
import type { Box } from '@/modules/game/lib/level';
import { PLAYER_SIZE } from '@/modules/game/lib/physics';
import { clearLine } from '@/modules/game/lib/ray';

/** How far over her head a name tag sits, past her height, in metres. */
const TAG_ABOVE = 0.35;

/**
 * The parts of a character looked for to tell whether any of her is in view: shares of her height,
 * and how far to each side of her middle as the camera sees her, in metres.
 */
const LOOKED_FOR = {
  heights: [0.1, 0.5, 0.95],
  sides: [0, -PLAYER_SIZE.width / 2, PLAYER_SIZE.width / 2],
} as const;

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

export interface NameTagsParams {
  /** What the view is seen from. */
  camera: THREE.Camera;
  /** The view's canvas: how large it is shown. */
  canvas: HTMLCanvasElement;
  /** The level's blocks: a character wholly behind them has no tag. */
  blocks: readonly Box[];
}

/** What a name tag is placed by: the character's root, and how its player is. */
export interface TagPlace {
  root: THREE.Object3D;
  /** How tall the character is, in metres. */
  height: number;
  /** Whether its player is in the match: one who has left has no tag. */
  seated: boolean;
  connected: boolean;
}

export interface NameTags {
  /** Each seat's label, by seat; `null` for none. Drawn as text, never as markup. */
  setLabels(labels: readonly (string | null)[]): void;
  /** Put a seat's tag over its character's head, once the camera is placed. */
  place(seat: number, at: TagPlace): void;
  dispose(): void;
}

/** The name tags over the players of a match: over the view, each over its character's head. */
export function createNameTags(
  container: HTMLElement,
  { camera, canvas, blocks }: NameTagsParams,
): NameTags {
  const layer = document.createElement('div');
  Object.assign(layer.style, {
    position: 'absolute',
    inset: '0',
    pointerEvents: 'none',
    overflow: 'hidden',
  });
  container.append(layer);
  const tags: HTMLElement[] = [];
  let labels: readonly (string | null)[] = [];
  const tagOf = (seat: number): HTMLElement => {
    const existing = tags[seat];
    if (existing) {
      return existing;
    }
    const tag = document.createElement('div');
    Object.assign(tag.style, TAG_STYLE);
    layer.append(tag);
    tags[seat] = tag;
    return tag;
  };
  const head = new THREE.Vector3();
  const eye = new THREE.Vector3();

  /** Whether the camera sees any of a character: her tag over a wall would say where she hides. */
  const inSight = ({ position }: THREE.Object3D, height: number): boolean => {
    eye.setFromMatrixPosition(camera.matrixWorld);
    const across = { x: position.z - eye.z, z: eye.x - position.x };
    const length = Math.hypot(across.x, across.z) || 1;

    return LOOKED_FOR.sides.some((side) => {
      const x = position.x + (across.x / length) * side;
      const z = position.z + (across.z / length) * side;

      return LOOKED_FOR.heights.some((share) =>
        clearLine(eye, { x, y: position.y + height * share, z }, blocks),
      );
    });
  };

  return {
    setLabels(next) {
      labels = next;
    },

    /** Hidden where there is no label, the head is off the view, or blocks hide all of her. */
    place(seat, { root, height, seated, connected }) {
      const label = labels[seat] ?? null;
      if (label === null && !tags[seat]) {
        return;
      }
      const tag = tagOf(seat);
      head.set(root.position.x, root.position.y + height + TAG_ABOVE, root.position.z);
      head.project(camera);
      const shown =
        label !== null &&
        seated &&
        root.visible &&
        head.z < 1 &&
        Math.abs(head.x) <= 1.2 &&
        inSight(root, height);
      tag.style.display = shown ? '' : 'none';
      if (!shown) {
        return;
      }
      if (tag.textContent !== label) {
        tag.textContent = label;
      }
      const x = ((head.x + 1) / 2) * canvas.clientWidth;
      const y = ((1 - head.y) / 2) * canvas.clientHeight;
      tag.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      tag.style.opacity = connected ? '1' : '0.6';
    },

    dispose: () => layer.remove(),
  };
}
