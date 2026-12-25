import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  createHeatView,
  type HeatView,
  type HeatViewSyncParams,
} from '@/modules/game/engine/heatView';
import { STEP } from '@/modules/game/lib/clock';
import { HEAT_LOOK } from '@/modules/game/lib/heatLook';
import type { Vec3 } from '@/modules/game/lib/level';
import type { HerHeats } from '@/modules/game/lib/step/readouts';

const MUZZLE: Vec3 = { x: 2, y: 1.4, z: -3 };

const OVERHEATED: HerHeats = { 4: { level: 1, overheated: true } };

interface Viewed {
  scene: THREE.Scene;
  view: HeatView;
  /** One frame of `seconds` (a step's by default), her laser on 4 in her hand unless said. */
  frame(heats: HerHeats, params?: Partial<HeatViewSyncParams>): void;
}

function viewed(): Viewed {
  const scene = new THREE.Scene();
  const view = createHeatView(scene);
  const camera = new THREE.PerspectiveCamera();

  return {
    scene,
    view,
    frame: (heats, params = {}) =>
      view.sync({
        heats,
        armed: 4,
        drawn: true,
        muzzle: MUZZLE,
        elapsed: STEP,
        camera,
        ...params,
      }),
  };
}

/** Where the smoke's puffs are drawn: its layer is the first mesh the view adds. */
function puffHeights(scene: THREE.Scene): number[] {
  const geometry = (scene.children[0] as THREE.Mesh).geometry as THREE.InstancedBufferGeometry;
  const centre = geometry.getAttribute('center') as THREE.InstancedBufferAttribute;

  return Array.from({ length: geometry.instanceCount }, (_, n) => centre.getY(n));
}

describe('createHeatView', () => {
  it('draws nothing for a weapon cold, and adds two layers to the scene, both let go of', () => {
    const { scene, view, frame } = viewed();

    frame({ 4: null });

    expect(scene.children).toHaveLength(2);
    expect(view.puffs()).toBe(0);
    expect(view.glow()).toBe(0);

    view.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('glows at its muzzle as it heats, brighter the hotter, before it smokes', () => {
    const { view, frame } = viewed();

    frame({ 4: { level: 0.3, overheated: false } });
    expect(view.glow()).toBe(0);

    frame({ 4: { level: 0.7, overheated: false } });
    const warm = view.glow();
    frame({ 4: { level: 0.95, overheated: false } });

    expect(warm).toBeGreaterThan(0);
    expect(view.glow()).toBeGreaterThan(warm);
    expect(view.puffs()).toBe(0);
  });

  it('vents a burst of smoke as it overheats, then smokes on, the puffs rising', () => {
    const { scene, view, frame } = viewed();

    frame({ 4: { level: 0.99, overheated: false } });
    frame(OVERHEATED);
    // Left at the muzzle, they fade in from the next frame.
    frame(OVERHEATED);
    expect(view.puffs()).toBe(HEAT_LOOK.smoke.burst);

    for (let n = 0; n < 29; n++) {
      frame(OVERHEATED);
    }
    // Half a second more at full heat.
    expect(view.puffs()).toBe(HEAT_LOOK.smoke.burst + HEAT_LOOK.smoke.rate / 2);
    expect(view.glow()).toBeGreaterThan(0.5);
    expect(Math.max(...puffHeights(scene))).toBeGreaterThan(MUZZLE.y + 0.2);
  });

  it('stops smoking once it can fire again, and its smoke fades away', () => {
    const { view, frame } = viewed();

    frame(OVERHEATED);
    frame({ 4: { level: 0.2, overheated: false } });
    const left = view.puffs();
    frame({ 4: null }, { elapsed: HEAT_LOOK.smoke.lasts });

    expect(left).toBe(HEAT_LOOK.smoke.burst);
    expect(view.puffs()).toBe(0);
    expect(view.glow()).toBe(0);
  });

  it('smokes and glows only from the weapon in her hand, and not while she is down', () => {
    const { view, frame } = viewed();

    frame(OVERHEATED, { armed: 1 });
    expect([view.puffs(), view.glow()]).toEqual([0, 0]);

    frame(OVERHEATED, { drawn: false });
    expect([view.puffs(), view.glow()]).toEqual([0, 0]);
  });

  it('vents no second burst as it is taken up again still overheated', () => {
    const { view, frame } = viewed();

    frame(OVERHEATED);
    frame(OVERHEATED, { armed: 1 });
    frame(OVERHEATED, { armed: 1 });
    frame(OVERHEATED);

    expect(view.puffs()).toBe(HEAT_LOOK.smoke.burst);
  });

  it('stands still while the game is paused', () => {
    const { scene, view, frame } = viewed();

    frame(OVERHEATED);
    frame(OVERHEATED, { elapsed: 0.2 });
    const heights = puffHeights(scene);
    const puffs = view.puffs();
    frame(OVERHEATED, { elapsed: 0 });

    expect(view.puffs()).toBe(puffs);
    expect(puffHeights(scene)).toEqual(heights);
  });
});
