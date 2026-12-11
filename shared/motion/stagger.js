/**
 * STAGGER (Motion engine V2, V2.9.31) — when each of several parts starts:
 * the words of a caption, the letters of a word, the items of a list, the
 * pieces of a graphic. GSAP's stagger model, the one motion designers know:
 *
 *   {
 *     each:  0.06            seconds between one part and the next
 *     from:  'start'         where the wave begins: 'start' | 'end' |
 *                            'center' | 'edges' | 'random' | a part's index
 *     ease:  'linear'        how the delays are spread (an easing name,
 *                            ./easing.js): 'ease-in' bunches the late ones
 *     seed:  0               for 'random': the same seed, the same order
 *   }
 *
 * A plain number is `{ each: number, from: 'start' }` (the stored form of
 * older projects). Pure and deterministic: the preview and the export get
 * the same delays.
 */
import { applyEasing } from './easing.js';
import { random01 } from './noise.js';

export const STAGGER_ORIGINS = ['start', 'end', 'center', 'edges', 'random'];
export const STAGGER_ORIGIN_LABELS = { start: 'First to last', end: 'Last to first', center: 'From the middle', edges: 'From the ends', random: 'Random' };

/** A complete stagger, or null for none. */
export function normalizeStagger(raw) {
  if (raw == null || raw === false) return null;
  const spec = typeof raw === 'number' ? { each: raw } : raw;
  const each = Number(spec.each);
  if (!Number.isFinite(each) || each <= 0) return null;
  const from = STAGGER_ORIGINS.includes(spec.from) || Number.isInteger(spec.from) ? spec.from : 'start';
  return { each, from, ease: typeof spec.ease === 'string' ? spec.ease : 'linear', seed: Number.isFinite(spec.seed) ? spec.seed : 0 };
}

/** How far part `index` of `count` is from where the wave begins, in steps (0 for the first to go). */
function distance(index, count, from, seed) {
  const last = count - 1;
  if (from === 'end') return last - index;
  if (from === 'center') return Math.abs(index - last / 2);
  if (from === 'edges') return last / 2 - Math.abs(index - last / 2);
  if (from === 'random') {
    // A seeded shuffle: each part's rank among its siblings' random keys.
    const key = random01(index, seed);
    let rank = 0;
    for (let j = 0; j < count; j++) if (random01(j, seed) < key) rank++;
    return rank;
  }
  if (Number.isInteger(from)) return Math.abs(index - Math.max(0, Math.min(last, from)));
  return index;
}

/** The largest distance any part has — the length of the wave in steps. */
function span(count, from) {
  const last = Math.max(0, count - 1);
  if (from === 'center' || from === 'edges') return last / 2;
  if (Number.isInteger(from)) { const f = Math.max(0, Math.min(last, from)); return Math.max(f, last - f); }
  return last;
}

/** Seconds after the first part that part `index` of `count` starts. */
export function staggerDelay(index, count, raw) {
  const s = normalizeStagger(raw);
  if (!s || count <= 1) return 0;
  const steps = span(count, s.from);
  if (steps <= 0) return 0;
  const d = distance(index, count, s.from, s.seed);
  // Spread over the whole wave with the stagger's own easing.
  return applyEasing(d / steps, s.ease) * steps * s.each;
}

/** How long the whole wave takes (seconds from the first part's start to the last's). */
export function staggerLength(count, raw) {
  const s = normalizeStagger(raw);
  return s && count > 1 ? span(count, s.from) * s.each : 0;
}
