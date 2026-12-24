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
