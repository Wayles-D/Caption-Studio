/**
 * MUSIC GOES DOWN WHILE SOMEONE TALKS (V2.9.139). Pure: when talking happens is
 * worked out by the editor (src/js/components/autoDuck.js) as stretches of the
 * TIMELINE, sent along with the sounds, and both the preview (Web Audio ramps)
 * and the export (ffmpeg's volume) read the level from here.
 *
 * Each stretch is a straight ramp down that has finished when the first word
 * starts, held, and a slower ramp back up after the last. Stretches closer than
 * the two ramps are one, so the music never bobs between two sentences.
 *
 *   duck = { level: 0..1, tracks: [ids], spans: [[from, to], ...] }
 */
export const DUCK_DOWN = 0.3;
export const DUCK_UP = 0.7;
const JOIN = DUCK_DOWN + DUCK_UP + 0.2;

/** How far down: a share of the level the music is set to. */
export const DUCK_LEVELS = { little: 0.6, normal: 0.35, lots: 0.18 };
export const cleanDuckAmount = (v) => (v in DUCK_LEVELS ? v : null);

/** Stretches in order, close ones joined. */
export function joinTalk(spans) {
  const out = [];
  (Array.isArray(spans) ? spans : []).map((s) => [Number(s?.[0]), Number(s?.[1])]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .sort((x, y) => x[0] - y[0])
    .forEach(([a, b]) => { const last = out[out.length - 1]; if (last && a - last[1] < JOIN) last[1] = Math.max(last[1], b); else out.push([Math.max(0, a), b]); });
  return out;
}

/** A safe value, or null when it would change nothing. */
export function normalizeDuck(raw) {
  const level = Number(raw?.level);
  const tracks = (Array.isArray(raw?.tracks) ? raw.tracks : []).filter((t) => typeof t === 'string');
  const spans = joinTalk(raw?.spans);
  return Number.isFinite(level) && level >= 0 && level < 1 && tracks.length && spans.length ? { level, tracks, spans } : null;
}
export const isDucked = (duck, trackId) => !!duck && duck.tracks.includes(trackId);

/** The music's level (1 = as set) at timeline second `t`. */
export function duckGain(duck, t) {
  const down = duck.spans.reduce((m, [a, b]) => Math.max(m, Math.min(1, Math.max(0, Math.min((t - (a - DUCK_DOWN)) / DUCK_DOWN, (b + DUCK_UP - t) / DUCK_UP)))), 0);
  return 1 - (1 - duck.level) * down;
}

/** The corners of that line for a clip of `length` seconds that starts at `start`: [{ t (clip seconds), v }]. */
export function duckPoints(duck, start, length) {
  const times = new Set([0, length]);
  duck.spans.forEach(([a, b]) => [a - DUCK_DOWN, a, b, b + DUCK_UP].forEach((t) => { const local = t - start; if (local > 0 && local < length) times.add(local); }));
  return [...times].sort((a, b) => a - b).map((t) => ({ t, v: duckGain(duck, start + t) }));
}

/** The same line for ffmpeg's volume filter (`t` = clip seconds), or null when nobody talks during the clip. */
export function duckExpression(duck, start, length = Infinity) {
  const n = (v) => v.toFixed(4);
  const terms = duck.spans.filter(([a, b]) => b + DUCK_UP > start && a - DUCK_DOWN < start + length)
    .map(([a, b]) => `clip(min((t-${n(a - DUCK_DOWN - start)})/${n(DUCK_DOWN)},(${n(b + DUCK_UP - start)}-t)/${n(DUCK_UP)}),0,1)`.replace(/t--/g, 't+'));
  return terms.length ? `1-${n(1 - duck.level)}*(${terms.join('+')})` : null;
}
