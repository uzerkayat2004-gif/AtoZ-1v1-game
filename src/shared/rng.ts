/**
 * 32-bit FNV-1a string hash returning an unsigned 32-bit integer.
 */
export function hash32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Deterministic 32-bit PRNG returning floats in [0, 1).
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Canonical seeded RNG for daily challenges.
 */
export function createDailySeededRng(dayKey: string, challengeId: string): () => number {
  return mulberry32(hash32(`${dayKey}:${challengeId}`));
}

export function seededRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}
