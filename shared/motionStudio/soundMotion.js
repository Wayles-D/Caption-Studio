/**
 * MOTION THAT FOLLOWS THE SOUND (Motion Studio, V2.9.63) — After Effects'
 * "convert audio to keyframes", made simple: a part's size, height, turn,
 * opacity or glow pulses on the beats, or rises and falls with how loud the
 * sound is. The result is ordinary keyframes, so the preview and the export
 * match by construction and every key can be changed afterwards.
 *
 * Pure:
 *   loudnessEnvelope(samples, rate)    PCM → [{ time, strength }] (source seconds, 0..1)
 *   beatPulse(beats, opts)             beats → [{ t, s, e }]  (how far up, 0..1, per key)
 *   loudnessCurve(points, opts)        loudness → [{ t, s, e }]
 *   heardLevels(levelAt, length)       a level at any moment → the levels loud() reads (0..100)
 *   soundKeyframes(target, base, amount, curve)   → { k: [{ t, v, e }] } for the property
 */

/** What can move with the sound, and how far "all the way" takes it (amount 1 at its loudest). */
export const SOUND_TARGETS = [
  { path: 'transform.scale', label: 'Size', value: (base, k, s) => base * (1 + 0.6 * k * s) },
  { path: 'transform.y', label: 'Up and down', value: (base, k, s) => base - 200 * k * s },
  { path: 'transform.rotation', label: 'Turn', value: (base, k, s) => base + 30 * k * s },
  { path: 'transform.opacity', label: 'Opacity', value: (base, k, s) => base * (1 - k + k * s) },
  { path: 'effects.glow', label: 'Glow', value: (base, k, s) => base + 80 * k * s }
];
export const soundTarget = (path) => SOUND_TARGETS.find((x) => x.path === path) || null;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;

/**
 * How loud a sound is over time: RMS in windows of 1/fps s, as a share of its
 * own loud parts (the 95th percentile = 1), quieter than -45 dB = 0.
 */
export function loudnessEnvelope(samples, sampleRate, fps = 30) {
  const win = Math.max(1, Math.round(sampleRate / fps));
  const levels = [];
  for (let at = 0; at < samples.length; at += win) {
    let sum = 0; const end = Math.min(samples.length, at + win);
    for (let i = at; i < end; i += 1) sum += samples[i] * samples[i];
    const rms = Math.sqrt(sum / Math.max(1, end - at));
    levels.push(rms < 0.0056 ? 0 : rms);
  }
  const sorted = levels.filter((v) => v > 0).sort((a, b) => a - b);
  const loud = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
  return levels.map((v, i) => ({ time: round(i / fps), strength: loud > 0 ? clamp(v / loud, 0, 1) : 0 }));
}

/**
 * A pulse on every beat between 0 and `length` (scene seconds): up to the
 * beat's strength exactly on it, back down within `settle` seconds (sooner
 * when the next beat comes first). `even` makes every pulse the same height.
 */
export function beatPulse(beats, { length, settle = 0.25, even = false } = {}) {
  const list = beats.filter((b) => b.time >= 0 && b.time <= length).sort((a, b) => a.time - b.time);
  const keys = [];
  const push = (t, s, e) => { if (!keys.length || t > keys[keys.length - 1].t + 1e-3) keys.push({ t: round(t), s: round(s, 3), e }); };
  list.forEach((b, i) => {
    const next = list[i + 1]?.time ?? Infinity;
    const height = even ? 1 : 0.4 + 0.6 * clamp(Number(b.strength) || 0, 0, 1);
    push(Math.max(0, b.time - 0.04), 0, 'linear');
    push(b.time, height, 'linear');
    push(Math.min(b.time + settle, next - 0.04, length), 0, 'cubic-out');
  });
  return keys;
}

/**
 * Loudness as a curve: quick to rise, slower to fall (`smooth` 0..1 sets how
 * slow), sampled `rate` times a second, then thinned so a key is kept only
 * where a straight line between its neighbours would miss by more than 2%.
 */
export function loudnessCurve(points, { length, smooth = 0.5, rate = 20 } = {}) {
  const inside = points.filter((p) => p.time >= -0.5 && p.time <= length + 0.5).sort((a, b) => a.time - b.time);
  if (!inside.length) return [];
  const at = (t) => {
    let lo = 0; let hi = inside.length - 1;
    if (t <= inside[0].time) return inside[0].strength;
    if (t >= inside[hi].time) return inside[hi].strength;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (inside[mid].time <= t) lo = mid; else hi = mid; }
    const p = (t - inside[lo].time) / Math.max(1e-6, inside[hi].time - inside[lo].time);
    return inside[lo].strength + (inside[hi].strength - inside[lo].strength) * p;
  };
  const step = 1 / rate;
  const fall = clamp(smooth, 0, 1) * 0.85;
  const rise = clamp(smooth, 0, 1) * 0.3;
  const raw = [];
  let level = 0;
  for (let t = 0; t <= length + 1e-9; t += step) {
    const target = at(t);
    level = target > level ? level + (target - level) * (1 - rise) : level + (target - level) * (1 - fall);
    raw.push({ t: round(Math.min(t, length)), s: round(level, 3), e: 'linear' });
  }
  // Thin out keys a straight line already gives.
  const kept = [raw[0]];
  for (let i = 1; i < raw.length - 1; i += 1) {
    const a = kept[kept.length - 1]; const b = raw[i + 1];
    const p = (raw[i].t - a.t) / (b.t - a.t);
    if (Math.abs(a.s + (b.s - a.s) * p - raw[i].s) > 0.02) kept.push(raw[i]);
  }
  if (raw.length > 1) kept.push(raw[raw.length - 1]);
  return kept;
}

/** The property's keyframes for a curve: `base` when quiet, `amount` (0..1) of the way at the loudest. */
export function soundKeyframes(path, base, amount, curve) {
  const target = soundTarget(path);
  if (!target || !curve.length) return null;
  const k = clamp(Number(amount) || 0, 0, 1);
  return { k: curve.map((c) => ({ t: c.t, v: round(target.value(base, k, c.s), 4), e: c.e })) };
}

/**
 * What loud() in a motion's code reads (V2.9.114): how loud it is, 0..100, so
 * many times a second, from a little before the motion starts (a wave may look
 * back) to its end. Up at once, down gently, as an eye expects of a sound.
 * `levelAt(t)`: 0..1 at a moment of the motion.
 */
export const LOUD_RATE = 20;
export const LOUD_BEFORE = 1;
const MAX_LEVELS = 72000; // an hour
export function heardLevels(levelAt, length) {
  const out = []; let level = 0;
  const n = Math.min(MAX_LEVELS, Math.ceil((length + LOUD_BEFORE) * LOUD_RATE) + 2);
  for (let i = 0; i < n; i += 1) {
    level = Math.max(clamp(Number(levelAt(i / LOUD_RATE - LOUD_BEFORE)) || 0, 0, 1), level * 0.74);
    out.push(Math.round(level * 100));
  }
  return out;
}
export const cleanLevels = (raw) => (Array.isArray(raw) ? raw.slice(0, MAX_LEVELS).map((v) => (Number.isFinite(v) ? clamp(Math.round(v), 0, 100) : 0)) : []);
/** Whether a piece of code asks how loud it is. */
export const asksLoud = (code) => typeof code === 'string' && /\bloud\s*\(/.test(code);

/** The code that keeps a property moving with the voice, live (the "The voice" choice); marked, so it is known again. */
const VOICE_MARK = '/* moves with the voice */ ';
export const isVoiceCode = (code) => typeof code === 'string' && code.startsWith(VOICE_MARK);
export function voiceCode(path, amount) {
  const k = round(clamp(Number(amount) || 0, 0, 1), 2);
  const code = { 'transform.scale': `value * (1 + ${round(0.6 * k)} * loud())`, 'transform.y': `value - ${round(200 * k)} * loud()`, 'transform.rotation': `value + ${round(30 * k)} * loud()`,
    'transform.opacity': `value * (${round(1 - k)} + ${k} * loud())`, 'effects.glow': `value + ${round(80 * k)} * loud()` }[path];
  return code ? VOICE_MARK + code : null;
}
