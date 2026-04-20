/**
 * Deterministic pseudo-random helpers. Same seed → same sequence, so repeated
 * renders of the same port/date produce stable numbers instead of jittering.
 *
 * We keep this tiny and dependency-free. Mulberry32 + FNV-1a 32-bit string hash.
 */

export function hashSeed(...parts: (string | number)[]): number {
  // FNV-1a 32-bit
  let h = 0x811c9dc5;
  const s = parts.map(String).join("|");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random in [min, max] using the provided rng. */
export function rand(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

export function randInt(rng: () => number, min: number, max: number): number {
  return Math.round(rand(rng, min, max));
}

export function jitter(rng: () => number, amplitude: number): number {
  return (rng() * 2 - 1) * amplitude;
}
