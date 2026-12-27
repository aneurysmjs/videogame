import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  modulesReached,
  resolveThree,
  threeNodeSources,
  threeSources,
  type ThreeSources,
} from './threeNodeSources.ts';

/** A small package laid out as three.js is: a core, a renderer over it, and the node system. */
const FILES: Readonly<Record<string, string>> = {
  '/three/src/Three.js': `
    export * from './Three.Core.js';
    export { WebGLRenderer } from './renderers/WebGLRenderer.js';
  `,
  '/three/src/Three.Core.js': `
    export { Object3D } from './core/Object3D.js';
    import './core/sideEffect.js';
  `,
  '/three/src/core/Object3D.js': `import { Vector3 } from "../math/Vector3.js";`,
  '/three/src/core/sideEffect.js': ``,
  '/three/src/math/Vector3.js': ``,
  '/three/src/renderers/WebGLRenderer.js': `import { Object3D } from '../core/Object3D.js';`,
  '/three/src/Three.WebGPU.js': `
    export * from './Three.Core.js';
    export { default as WebGPURenderer } from './renderers/webgpu/WebGPURenderer.js';
  `,
  '/three/src/renderers/webgpu/WebGPURenderer.js': `
    import { Object3D } from '../../core/Object3D.js';
    import Renderer from '../common/Renderer.js';
  `,
  '/three/src/renderers/common/Renderer.js': `import { Vector3 } from '../../math/Vector3.js';`,
};

function read(file: string): string {
  const text = FILES[file];
  if (text === undefined) {
    throw new Error(`${file} is no file of the package`);
  }

  return text;
}

describe('modulesReached', () => {
  it('follows imports, re-exports and bare imports, each file once, the entry included', () => {
    expect([...modulesReached('/three/src/Three.js', read)].sort()).toEqual([
      '/three/src/Three.Core.js',
      '/three/src/Three.js',
      '/three/src/core/Object3D.js',
      '/three/src/core/sideEffect.js',
      '/three/src/math/Vector3.js',
      '/three/src/renderers/WebGLRenderer.js',
    ]);
  });
});

describe('resolveThree', () => {
  const sources: ThreeSources = threeSources('/three', read);

  it('reads three/webgpu and three/tsl from three.js’s source', () => {
    expect(resolveThree(sources, 'three/webgpu', '/app/src/nodes.ts')).toBe(
      '/three/src/Three.WebGPU.js',
    );
    expect(resolveThree(sources, 'three/tsl', '/app/src/nodes.ts')).toBe('/three/src/Three.TSL.js');
  });

  it('leaves three itself, and everything else, to the bundler', () => {
    expect(resolveThree(sources, 'three', '/app/src/stage.ts')).toBeNull();
    expect(resolveThree(sources, './drawer', '/app/src/stage.ts')).toBeNull();
    expect(resolveThree(sources, 'three/webgpu.js', undefined)).toBeNull();
  });

  it('sends the source’s imports of what the core is built from to the one core', () => {
    expect(
      resolveThree(
        sources,
        '../../core/Object3D.js',
        '/three/src/renderers/webgpu/WebGPURenderer.js',
      ),
    ).toBe('/three/build/three.core.js');
    expect(
      resolveThree(sources, '../../math/Vector3.js', '/three/src/renderers/common/Renderer.js'),
    ).toBe('/three/build/three.core.js');
    expect(resolveThree(sources, './Three.Core.js', '/three/src/Three.WebGPU.js')).toBe(
      '/three/build/three.core.js',
    );
  });

  it('leaves the source’s imports of the new renderer’s own modules where they are', () => {
    expect(
      resolveThree(
        sources,
        '../common/Renderer.js',
        '/three/src/renderers/webgpu/WebGPURenderer.js',
      ),
    ).toBeNull();
    expect(
      resolveThree(sources, './renderers/webgpu/WebGPURenderer.js', '/three/src/Three.WebGPU.js'),
    ).toBeNull();
  });

  it('sends nothing from outside the source to the core, whatever it is called', () => {
    expect(resolveThree(sources, './core/Object3D.js', '/app/src/Three.js')).toBeNull();
    expect(resolveThree(sources, './core/Object3D.js', undefined)).toBeNull();
  });
});

describe('three.js as installed', () => {
  const root = realpathSync(resolve('node_modules/three'));
  const sources = threeSources(root, (file) => readFileSync(file, 'utf8'));

  it('has the two entries the build reads, and the one core', () => {
    for (const file of [...Object.values(sources.entries), sources.core]) {
      expect(() => readFileSync(file, 'utf8')).not.toThrow();
    }
  });

  it('shares the scene’s own classes with the core, and none of the new renderer', () => {
    for (const shared of ['core/Object3D.js', 'materials/Material.js', 'math/Vector3.js']) {
      expect([shared, sources.shared.has(`${root}/src/${shared}`)]).toEqual([shared, true]);
    }
    for (const own of [
      'renderers/webgpu/WebGPURenderer.js',
      'renderers/common/Renderer.js',
      'nodes/core/Node.js',
      'materials/nodes/NodeMaterial.js',
    ]) {
      expect(() => readFileSync(`${root}/src/${own}`, 'utf8')).not.toThrow();
      expect([own, sources.shared.has(`${root}/src/${own}`)]).toEqual([own, false]);
    }
  });

  it('reaches every shared module by an import the source really has: none left unread', () => {
    // A file named by an import that the walk could not read would have thrown above.
    expect(sources.shared.size).toBeGreaterThan(100);
  });
});

describe('threeNodeSources', () => {
  it('is for the site’s client build alone, ahead of the bundler’s own resolving', () => {
    const plugin = threeNodeSources();

    expect(plugin.apply).toBe('build');
    expect(plugin.enforce).toBe('pre');
    const applies = plugin.applyToEnvironment as (environment: { name: string }) => boolean;
    expect(applies({ name: 'client' })).toBe(true);
    expect(applies({ name: 'ssr' })).toBe(false);
  });
});
