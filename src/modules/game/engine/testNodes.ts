import type * as THREE from 'three';
import type { Node } from 'three/webgpu';

/**
 * For tests of what is drawn as nodes (`engine/nodes.ts`): **what a node material reads**, found
 * by walking its nodes. three.js writes a node material's shader as it is first drawn, which
 * takes WebGL; a test asks the nodes instead what a frame gives them (a value by its name,
 * `setName`) and which of a vertex's attributes they read. What the nodes then work out is
 * pixels: the frames hold that, not a test.
 *
 * A walk stops at a function of nodes (`Fn`): what one reads inside is not found.
 */

/** A node as a walk reads it: three.js's typings name few of these. */
interface Walked {
  isNode?: boolean;
  name?: string;
  /** A uniform's value, or a texture node's texture. */
  value?: unknown;
  /** A list of uniforms' values. */
  array?: unknown;
  /** What it stands for, of a fog or a material (a reference). */
  object?: unknown;
  /** The attribute of a vertex it reads. */
  getAttributeName?(): string;
}

/** Every node `from` is made of, itself with them. */
export function walk(from: Node): Node[] {
  const found = new Set<Node>();
  from.traverse((node) => found.add(node));

  return [...found];
}

/** Every node `material` is drawn with: each of its nodes, walked to its leaves. */
export function nodesOf(material: THREE.Material): Node[] {
  const slots = Object.values(material).filter(
    (slot): slot is Node => (slot as Walked | null)?.isNode === true,
  );

  return [...new Set(slots.flatMap(walk))];
}

/**
 * What the node named `name` holds now, among `nodes`: a uniform's value, a list of uniforms'
 * values, a texture node's texture. Throws when no node has the name.
 */
export function held<T>(nodes: Node[], name: string): T {
  const node = nodes.find((one) => one.name === name) as Walked | undefined;

  if (!node) {
    throw new Error(`No node is named ${name}.`);
  }

  return (node.array ?? node.value) as T;
}

/** Whether a node named `name` is among `nodes`. */
export function reads(nodes: Node[], name: string): boolean {
  return nodes.some((one) => one.name === name);
}

/** The attributes of a vertex that `nodes` read, by name. */
export function attributesRead(nodes: Node[]): string[] {
  const names = nodes.flatMap((node) => {
    const name = (node as Walked).getAttributeName?.();

    return name === undefined ? [] : [name];
  });

  return [...new Set(names)];
}

/** Whether a node among `nodes` stands for something of `object` (a fog's near, its far). */
export function refersTo(nodes: Node[], object: object): boolean {
  return nodes.some((node) => (node as Walked).object === object);
}
