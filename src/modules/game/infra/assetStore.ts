/**
 * One store for the game's files (models, and clips in files of their own): each is fetched once
 * however many ask for it, and its bytes kept while anyone holds it. The game's views and the
 * editor's model preview share one (`GameView` makes it), so opening the preview fetches nothing
 * the game already has. Each user parses the bytes into a model of its own (`loadModel`), since
 * the game changes its copy (fitted, its hands closed) and the preview shows the file as it is.
 *
 * It also says how far along the fetching is, for the loading bar: bytes so far against the
 * files' sizes in the manifest (a server may send a file compressed, and then without its size).
 * No three.js, no React: plain `fetch`.
 */

/** How far along the files asked for since the store was last idle are, in bytes. */
export interface AssetProgress {
  loaded: number;
  total: number;
}

/** Fetch a file's bytes, saying how many have come so far. */
export type FetchBytes = (
  url: string,
  onProgress: (loaded: number) => void,
) => Promise<ArrayBuffer>;

/** A file's size in bytes, when it is known before it is fetched (the manifest's). */
export type SizeOf = (url: string) => number | undefined;

export interface CreateAssetStoreParams {
  fetchBytes?: FetchBytes;
  sizeOf?: SizeOf;
}

export interface AssetStore {
  /**
   * The bytes of the file at `url`, fetched once however many ask, and kept until each that
   * asked has let go (`release`). Rejects when the fetch fails (a later ask tries again).
   */
  hold(url: string): Promise<ArrayBuffer>;
  /** One holder lets go of `url`; with none left, its bytes go. */
  release(url: string): void;
  progress(): AssetProgress;
  /** Called whenever `progress` changes; returns how to stop. */
  subscribe(listener: () => void): () => void;
  /** Bytes fetched since it was made, every fetch counted. */
  fetched(): number;
  /** Let go of everything; a fetch that ends after this is let go of at once. */
  dispose(): void;
}

interface Entry {
  bytes: Promise<ArrayBuffer>;
  holders: number;
  /** What it is expected to weigh, then what it did. */
  size: number;
  loaded: number;
  done: boolean;
}

/** `fetch`, reading the body piece by piece to report progress. */
export const fetchWithProgress: FetchBytes = async (url, onProgress) => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url}: ${response.status} ${response.statusText}`);
  }
  if (!response.body) {
    const whole = await response.arrayBuffer();
    onProgress(whole.byteLength);
    return whole;
  }

  const reader = response.body.getReader();
  const pieces: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    pieces.push(value);
    loaded += value.length;
    onProgress(loaded);
  }

  const whole = new Uint8Array(loaded);
  let at = 0;
  for (const piece of pieces) {
    whole.set(piece, at);
    at += piece.length;
  }
  return whole.buffer;
};

export function createAssetStore({
  fetchBytes = fetchWithProgress,
  sizeOf = () => undefined,
}: CreateAssetStoreParams = {}): AssetStore {
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  /** The entries since the store was last idle: what the bar counts. */
  let batch = new Set<Entry>();
  let fetchedBytes = 0;
  let disposed = false;

  const notify = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const start = (url: string): Entry => {
    if ([...batch].every(({ done }) => done)) {
      batch = new Set();
    }
    const entry: Entry = {
      bytes: Promise.resolve(new ArrayBuffer(0)),
      holders: 0,
      size: sizeOf(url) ?? 0,
      loaded: 0,
      done: false,
    };
    entry.bytes = fetchBytes(url, (loaded) => {
      entry.loaded = Math.min(loaded, entry.size || loaded);
      notify();
    }).then(
      (bytes) => {
        fetchedBytes += bytes.byteLength;
        entry.size = bytes.byteLength;
        entry.loaded = bytes.byteLength;
        entry.done = true;
        notify();
        return bytes;
      },
      (error: unknown) => {
        // Not kept: the next ask fetches again. It no longer counts toward the bar.
        if (entries.get(url) === entry) {
          entries.delete(url);
        }
        batch.delete(entry);
        notify();
        throw error;
      },
    );
    entries.set(url, entry);
    batch.add(entry);
    notify();

    return entry;
  };

  return {
    hold(url) {
      if (disposed) {
        return Promise.reject(new Error('The asset store is disposed.'));
      }
      const entry = entries.get(url) ?? start(url);
      entry.holders += 1;

      return entry.bytes;
    },
    release(url) {
      const entry = entries.get(url);
      if (!entry) {
        return;
      }
      entry.holders -= 1;
      if (entry.holders <= 0) {
        entries.delete(url);
      }
    },
    progress() {
      let loaded = 0;
      let total = 0;
      for (const entry of batch) {
        loaded += entry.loaded;
        total += Math.max(entry.size, entry.loaded);
      }
      return { loaded, total };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    fetched: () => fetchedBytes,
    dispose() {
      disposed = true;
      entries.clear();
      batch = new Set();
      listeners.clear();
    },
  };
}
