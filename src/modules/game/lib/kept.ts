/**
 * `make` remembering its last answer: asked again for the very same `key` (the same object, or an
 * equal value), it gives back what it made, and makes anew for another. For what is worked out
 * from something that is replaced rather than changed (the tuning, a game's setup), and asked for
 * every frame: made once a change, and never behind it.
 */
export function keptFor<K, V>(make: (key: K) => V): (key: K) => V {
  let kept: Kept<K, V> | null = null;

  return (key) => {
    if (kept === null || !Object.is(kept.key, key)) {
      kept = { key, value: make(key) };
    }

    return kept.value;
  };
}

/** What was last made, and what it was made for. */
interface Kept<K, V> {
  key: K;
  value: V;
}

/**
 * `make` remembering its answer for every `key` it was asked for, for as long as that key lives
 * (a `WeakMap`: a key let go of takes its answer with it). For what is worked out from something
 * that is replaced rather than changed, when several are in use at once (each game's setup, a
 * test's many): made once a key, never behind it, and no key pushes another's answer out.
 */
export function keptForEach<K extends object, V>(make: (key: K) => V): (key: K) => V {
  const kept = new WeakMap<K, V>();

  return (key) => {
    const had = kept.get(key);
    if (had !== undefined || kept.has(key)) {
      return had as V;
    }

    const made = make(key);
    kept.set(key, made);

    return made;
  };
}
