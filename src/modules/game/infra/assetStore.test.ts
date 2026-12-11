import { describe, expect, it, vi } from 'vitest';
import { createAssetStore, type FetchBytes } from '@/modules/game/infra/assetStore';

/** A fetch the test finishes by hand: each url's request waits until `finish(url)`. */
function slowFetch() {
  const waiting = new Map<
    string,
    {
      done: (bytes: ArrayBuffer) => void;
      fail: (error: Error) => void;
      progress: (loaded: number) => void;
    }
  >();
  const fetchBytes = vi.fn<FetchBytes>(
    (url, onProgress) =>
      new Promise((done, fail) => waiting.set(url, { done, fail, progress: onProgress })),
  );
  const settle = () => new Promise((done) => setTimeout(done, 0));

  return {
    fetchBytes,
    async finish(url: string, size = 10) {
      waiting.get(url)?.done(new ArrayBuffer(size));
      await settle();
    },
    async fail(url: string) {
      waiting.get(url)?.fail(new Error(`${url}: 404`));
      await settle();
    },
    progress(url: string, loaded: number) {
      waiting.get(url)?.progress(loaded);
    },
  };
}

describe('createAssetStore', () => {
  it('fetches a file once, however many ask for it', async () => {
    const server = slowFetch();
    const store = createAssetStore({ fetchBytes: server.fetchBytes });

    const first = store.hold('/model.glb');
    const second = store.hold('/model.glb');
    await server.finish('/model.glb');

    expect(server.fetchBytes).toHaveBeenCalledTimes(1);
    expect(await first).toBe(await second);
  });

  it('keeps a file while anyone holds it, and lets it go when the last lets go', async () => {
    const server = slowFetch();
    const store = createAssetStore({ fetchBytes: server.fetchBytes });
    void store.hold('/model.glb');
    void store.hold('/model.glb');
    await server.finish('/model.glb');

    store.release('/model.glb');
    void store.hold('/model.glb');
    expect(server.fetchBytes).toHaveBeenCalledTimes(1);

    store.release('/model.glb');
    store.release('/model.glb');
    void store.hold('/model.glb');
    expect(server.fetchBytes).toHaveBeenCalledTimes(2);
  });

  it('does not keep a file that failed: the next ask tries again', async () => {
    const server = slowFetch();
    const store = createAssetStore({ fetchBytes: server.fetchBytes });

    const failed = store.hold('/gone.glb');
    // Handled at once: it rejects while the test is still failing the fetch.
    failed.catch(() => undefined);
    await server.fail('/gone.glb');

    await expect(failed).rejects.toThrow('404');
    void store.hold('/gone.glb');
    expect(server.fetchBytes).toHaveBeenCalledTimes(2);
  });

  it('lets go at once of a file whose fetch ends after it was disposed', async () => {
    const server = slowFetch();
    const store = createAssetStore({ fetchBytes: server.fetchBytes });
    void store.hold('/model.glb');

    store.dispose();
    await server.finish('/model.glb');

    await expect(store.hold('/model.glb')).rejects.toThrow('disposed');
    expect(store.progress()).toEqual({ loaded: 0, total: 0 });
  });

  it('says how far along the files asked for are, against the sizes it was told', async () => {
    const server = slowFetch();
    const sizes: Record<string, number> = { '/a.glb': 100, '/b.glb': 300 };
    const store = createAssetStore({ fetchBytes: server.fetchBytes, sizeOf: (url) => sizes[url] });
    const told = vi.fn<() => void>();
    store.subscribe(told);

    void store.hold('/a.glb');
    void store.hold('/b.glb');
    expect(store.progress()).toEqual({ loaded: 0, total: 400 });

    server.progress('/b.glb', 150);
    expect(store.progress()).toEqual({ loaded: 150, total: 400 });

    await server.finish('/a.glb', 100);
    await server.finish('/b.glb', 300);
    expect(store.progress()).toEqual({ loaded: 400, total: 400 });
    expect(told).toHaveBeenCalled();
    expect(store.fetched()).toBe(400);

    // Once everything is in, the next file starts a bar of its own.
    void store.hold('/c.glb');
    expect(store.progress()).toEqual({ loaded: 0, total: 0 });
    await server.finish('/c.glb', 50);
    expect(store.progress()).toEqual({ loaded: 50, total: 50 });
  });
});
