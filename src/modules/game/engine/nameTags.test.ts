import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createNameTags } from '@/modules/game/engine/nameTags';

/** Tags over a view seen from three metres back, looking at the origin. */
function tagged() {
  const container = document.createElement('div');
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, 1.5, 3);
  camera.updateMatrixWorld();
  const tags = createNameTags(container, {
    camera,
    canvas: document.createElement('canvas'),
    height: 1.7,
  });
  const root = new THREE.Object3D();

  return { container, tags, root, shown: () => [...(container.firstElementChild?.children ?? [])] };
}

describe('createNameTags', () => {
  it('shows a label as text, fainter while its player is away', () => {
    const { tags, root, shown } = tagged();
    tags.setLabels([null, '<b>Ben</b>']);
    tags.place(0, { root, seated: true, connected: true });
    tags.place(1, { root, seated: true, connected: true });

    const [tag, ...others] = shown() as HTMLElement[];
    expect(others).toEqual([]);
    expect(tag.textContent).toBe('<b>Ben</b>');
    expect(tag.style).toMatchObject({ display: '', opacity: '1' });

    tags.place(1, { root, seated: true, connected: false });
    expect(tag.style.opacity).toBe('0.6');
  });

  it('hides one with no label, one not drawn, and one behind the camera', () => {
    const { tags, root, shown } = tagged();
    const hidden = () => (shown()[0] as HTMLElement).style.display === 'none';
    const place = () => tags.place(0, { root, seated: true, connected: true });
    tags.setLabels(['Ana']);
    place();
    expect(hidden()).toBe(false);

    root.visible = false;
    place();
    expect(hidden()).toBe(true);

    root.visible = true;
    root.position.z = 10;
    place();
    expect(hidden()).toBe(true);

    root.position.z = 0;
    tags.setLabels([null]);
    place();
    expect(hidden()).toBe(true);
  });

  it('takes its tags away', () => {
    const { container, tags } = tagged();
    tags.dispose();
    expect(container.childElementCount).toBe(0);
  });
});
