import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMadeTrace } from '@/modules/studio/engine/benchTrace';

/** What a call was made on, and with what: the browser's own function, standing in. */
interface Call {
  on: unknown;
  args: unknown[];
}

/** The browser's two APIs as far as the trace counts them: jsdom has neither. */
function fakeApis() {
  const calls: Call[] = [];
  const method = (answer: string) =>
    function browsers(this: unknown, ...args: unknown[]) {
      calls.push({ on: this, args });

      return answer;
    };

  const gl = { linkProgram: method('linked'), compileShader: method('compiled') };
  const gpu = {
    createRenderPipeline: method('pipeline'),
    createRenderPipelineAsync: method('pipeline, later'),
    createComputePipeline: method('compute'),
    createComputePipelineAsync: method('compute, later'),
    createShaderModule: method('module'),
    createBuffer: method('buffer'),
  };
  vi.stubGlobal('WebGL2RenderingContext', { prototype: gl });
  vi.stubGlobal('GPUDevice', { prototype: gpu });

  return { calls, gl, gpu, context: Object.create(gl), device: Object.create(gpu) };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createMadeTrace', () => {
  it('counts the programs linked and the shaders compiled, and calls the browser’s own', () => {
    const { calls, context } = fakeApis();
    const trace = createMadeTrace();

    expect(context.compileShader('vertex')).toBe('compiled');
    expect(context.compileShader('fragment')).toBe('compiled');
    expect(context.linkProgram('program')).toBe('linked');

    expect(trace.take()).toEqual({ pipelines: 1, shaders: 2 });
    expect(calls).toEqual([
      { on: context, args: ['vertex'] },
      { on: context, args: ['fragment'] },
      { on: context, args: ['program'] },
    ]);
    trace.dispose();
  });

  it('counts the pipelines and the shader modules a device makes, at once or later', () => {
    const { device } = fakeApis();
    const trace = createMadeTrace();

    device.createShaderModule({});
    device.createRenderPipeline({});
    device.createRenderPipelineAsync({});
    device.createComputePipeline({});
    device.createComputePipelineAsync({});
    // Not something to draw with.
    device.createBuffer({});

    expect(trace.take()).toEqual({ pipelines: 4, shaders: 1 });
    trace.dispose();
  });

  it('gives what was made since it was last asked', () => {
    const { context } = fakeApis();
    const trace = createMadeTrace();

    context.linkProgram('one');
    expect(trace.take()).toEqual({ pipelines: 1, shaders: 0 });
    expect(trace.take()).toEqual({ pipelines: 0, shaders: 0 });

    context.linkProgram('two');
    context.linkProgram('three');
    expect(trace.take()).toEqual({ pipelines: 2, shaders: 0 });
    trace.dispose();
  });

  it('puts the browser’s own functions back, and counts nothing more', () => {
    const { gl, gpu, context } = fakeApis();
    const before = { ...gl, ...gpu };
    const trace = createMadeTrace();
    expect(gl.linkProgram).not.toBe(before.linkProgram);

    trace.dispose();

    expect({ ...gl, ...gpu }).toEqual(before);
    context.linkProgram('after');
    expect(trace.take()).toEqual({ pipelines: 0, shaders: 0 });
    // Twice does no harm (a run that ends and is then disposed of).
    expect(() => trace.dispose()).not.toThrow();
  });

  it('leaves what another put there since: a second trace goes on counting', () => {
    const { context } = fakeApis();
    const first = createMadeTrace();
    const second = createMadeTrace();

    first.dispose();
    context.linkProgram('still counted by the second');

    expect(second.take()).toEqual({ pipelines: 1, shaders: 0 });
    second.dispose();
  });

  it('counts nothing, and breaks nothing, where the browser has neither API', () => {
    const trace = createMadeTrace();

    expect(trace.take()).toEqual({ pipelines: 0, shaders: 0 });
    expect(() => trace.dispose()).not.toThrow();
  });
});
