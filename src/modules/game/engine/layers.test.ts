import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  asInterface,
  expectInterface,
  INTERFACE_LAYER,
  seesInterface,
} from '@/modules/game/engine/layers';

describe('the interface’s layer', () => {
  it('is not the world’s: a camera sees the world alone until told', () => {
    const camera = new THREE.PerspectiveCamera();
    const bar = new THREE.Mesh();
    asInterface(new THREE.Scene(), bar);

    expect(INTERFACE_LAYER).not.toBe(0);
    expect(bar.layers.test(camera.layers)).toBe(false);
  });

  it('is seen with the world by a camera the game is drawn from', () => {
    const camera = new THREE.PerspectiveCamera();
    const wall = new THREE.Mesh();
    const bar = new THREE.Mesh();
    asInterface(new THREE.Scene(), bar);

    seesInterface(camera);

    expect(bar.layers.test(camera.layers)).toBe(true);
    expect(wall.layers.test(camera.layers)).toBe(true);
  });

  it('takes a mesh out of the world: a camera that sees the world alone no longer draws it', () => {
    const world = new THREE.PerspectiveCamera();
    const bar = new THREE.Mesh();
    expect(bar.layers.test(world.layers)).toBe(true);

    asInterface(new THREE.Scene(), bar);

    expect(bar.layers.test(world.layers)).toBe(false);
  });

  it('marks each object it is given, and nothing under them: a layer is each object’s own', () => {
    const group = new THREE.Group();
    const child = new THREE.Mesh();
    group.add(child);
    const other = new THREE.Mesh();

    asInterface(new THREE.Scene(), group, other);

    expect(group.layers.mask).toBe(1 << INTERFACE_LAYER);
    expect(other.layers.mask).toBe(1 << INTERFACE_LAYER);
    expect(child.layers.mask).toBe(1);
  });

  it('goes with a copy of what was marked', () => {
    const bar = new THREE.Mesh();
    asInterface(new THREE.Scene(), bar);

    expect(bar.clone().layers.mask).toBe(1 << INTERFACE_LAYER);
  });
});

describe('expectInterface', () => {
  it('keeps nothing in a scene nobody asked: no pipeline, nothing held', () => {
    const scene = new THREE.Scene();

    asInterface(scene, new THREE.Mesh());

    expect(scene.userData).toEqual({});
  });

  it('gives what a scene gained since it was asked, each once, in the order it came', () => {
    const scene = new THREE.Scene();
    const before = new THREE.Mesh();
    asInterface(scene, before);
    const fresh = expectInterface(scene);
    const [bar, fill, marker] = [new THREE.Mesh(), new THREE.Mesh(), new THREE.Mesh()];

    expect(fresh.take()).toEqual([]);
    asInterface(scene, bar, fill);
    asInterface(scene, marker);

    expect(fresh.take()).toEqual([bar, fill, marker]);
    expect(fresh.take()).toEqual([]);

    const later = new THREE.Mesh();
    asInterface(scene, later);
    expect(fresh.take()).toEqual([later]);
  });

  it('keeps each scene’s own: what another gains is not this one’s', () => {
    const one = new THREE.Scene();
    const other = new THREE.Scene();
    const fresh = expectInterface(one);
    const others = expectInterface(other);
    const bar = new THREE.Mesh();

    asInterface(other, bar);

    expect(fresh.take()).toEqual([]);
    expect(others.take()).toEqual([bar]);
  });
});
