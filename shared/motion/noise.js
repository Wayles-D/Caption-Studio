/**
 * NOISE AND WIGGLE (Motion engine V2, V2.9.31) — organic, never-repeating
 * movement that is still DETERMINISTIC: the same seed and time always give
 * the same value, so a wiggling object is exactly where the preview showed
 * it when the export draws that frame (After Effects' wiggle(), Motion's
 * Random Motion behaviour — done the way a frame-by-frame renderer must).
 *
 * Smooth 1D value noise: a hashed random value at every whole step, eased
 * between with a quintic fade (Perlin's), summed over octaves. Range is
 * [-1, 1], continuous and smooth in time.
 */

/** A well-mixed 32-bit hash of an integer and a seed → [0, 1). */
function hash01(n, seed) {
  let h = (Math.imul(n | 0, 0x27d4eb2d) ^ Math.imul(seed | 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

/** A seed from anything (a number, or a string such as an object's id). */
export function seedOf(value) {
  if (Number.isFinite(value)) return Math.floor(value * 1000) | 0;
  const s = String(value ?? '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h | 0;
}

/** A seeded random number in [0, 1) for index `i` — for random orders and scatters. */
export const random01 = (i, seed = 0) => hash01(i, seed);

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** Smooth noise at `x` in [-1, 1] (one octave). */
export function noise1(x, seed = 0) {
  const i = Math.floor(x);
  const f = x - i;
  const a = hash01(i, seed) * 2 - 1;
  const b = hash01(i + 1, seed) * 2 - 1;
  return a + (b - a) * fade(f);
}

/** Fractal noise: `octaves` layers, each twice as fast and half as strong. Range [-1, 1]. */
export function fractalNoise(x, seed = 0, octaves = 2) {
  let sum = 0; let amp = 1; let freq = 1; let norm = 0;
  for (let o = 0; o < Math.max(1, octaves); o++) {
    sum += noise1(x * freq, seed + o * 7919) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/**
 * After Effects' wiggle: a value that wanders around 0 by up to about
 * `amplitude`, changing direction roughly `frequency` times a second.
 * `channel` gives each axis its own path from one seed.
 */
export function wiggle(time, { frequency = 2, amplitude = 1, seed = 0, channel = 0, octaves = 2 } = {}) {
  return fractalNoise(time * frequency, seed + channel * 104729, octaves) * amplitude;
}
