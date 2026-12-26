import { WorldState } from '../../sim/engine.ts';

/**
 * Lazily builds a base world once, stores its serialized JSON string (immutable,
 * zero shared mutable references across tests), and returns a fresh deserialized
 * WorldState on every call.
 */
export function cachedWorldFactory(buildBase: () => WorldState): () => WorldState {
  let cached: string | null = null;
  return () => {
    if (cached === null) {
      cached = buildBase().serialize();
    }
    return WorldState.deserialize(cached);
  };
}

const keyedCache = new Map<string, string>();

/**
 * Keyed variant of {@link cachedWorldFactory} for test files that use multiple
 * preset or seed combinations. Each key is built once and deserialized fresh per call.
 */
export function cachedWorldFromKey(key: string, buildBase: () => WorldState): WorldState {
  let cached = keyedCache.get(key);
  if (cached === undefined) {
    cached = buildBase().serialize();
    keyedCache.set(key, cached);
  }
  return WorldState.deserialize(cached);
}
