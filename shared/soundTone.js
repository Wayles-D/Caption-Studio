/**
 * A SOUND'S TONE (V2.9.61): how it sounds, not how loud. Four plain controls
 * on every sound effect, music or voice track and every part of the video's
 * own sound:
 *
 *   muffle  0–100   as if behind a wall or under water (a low-pass filter
 *                   sliding from 20 kHz down to 300 Hz)
 *   thin    0–100   as if through a phone or a radio (a high-pass filter
 *                   sliding from 20 Hz up to 1.8 kHz)
 *   bass   -100–100 the low end, ±12 dB (a low shelf at 150 Hz)
 *   treble -100–100 the top end, ±12 dB (a high shelf at 4 kHz)
 *
 * Stored on the clip as `tone` (absent when as recorded) and keyframed like
 * its volume: a keyframe's values may hold any of the four, times counted
 * from the clip's start (shared/audioKeyframes.js). Once any tone field is
 * keyframed, a tone change becomes a keyframe at the playhead.
 *
 * The SAME filters run in both places: the preview with Web Audio's
 * BiquadFilterNodes (src/js/components/audioEngine.js), the export with
 * FFmpeg's lowpass / highpass / lowshelf / highshelf, Butterworth Q and
 * slope-1 shelves in both, so what is heard is what is exported. A tone that
 * changes over time is followed by the preview with ramps between samples and
 * by the export with asendcmd at the same sample times (toneStages).
 */
import { evaluatePropertyAtTime, getPropertyTrack, upsertKeyframeEntry, TIME_EPSILON_SECONDS } from './keyframes.js';

export const TONE_FIELDS = ['muffle', 'thin', 'bass', 'treble'];
export const TONE_RANGE = { muffle: [0, 100], thin: [0, 100], bass: [-100, 100], treble: [-100, 100] };
export const NEUTRAL_TONE = Object.freeze({ muffle: 0, thin: 0, bass: 0, treble: 0 });

/** The filters' fixed points (the same numbers in the preview and the export). */
export const TONE_FILTER = {
  lowpassOpen: 20000, lowpassClosed: 300,
  highpassOpen: 20, highpassClosed: 1800,
  bassHz: 150, trebleHz: 4000, shelfDb: 12,
  butterworthQ: Math.SQRT1_2
};

/**
 * Starting points: each only sets the four controls, which stay editable.
 * Phone call ≈ the 300–3400 Hz telephone band.
 */
export const TONE_PRESETS = [
  { id: 'phone', label: 'Phone call', tone: { muffle: 42, thin: 67, bass: -30, treble: 0 } },
  { id: 'next-room', label: 'Next room', tone: { muffle: 70, thin: 0, bass: 25, treble: -40 } },
  { id: 'radio', label: 'Radio', tone: { muffle: 30, thin: 55, bass: -20, treble: 20 } },
  { id: 'underwater', label: 'Underwater', tone: { muffle: 88, thin: 0, bass: 40, treble: -60 } }
];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** A tone made safe: every field present, in range. */
export function normalizeTone(raw) {
  const t = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  TONE_FIELDS.forEach((f) => { out[f] = clamp(num(t[f]), ...TONE_RANGE[f]); });
  return out;
}

export const isNeutralTone = (tone) => !tone || TONE_FIELDS.every((f) => Math.abs(num(tone[f])) < 0.5);

/** For a clip's normaliser: `{ tone }` when it changes anything, else nothing. */
export function toneField(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const tone = normalizeTone(raw);
  return isNeutralTone(tone) ? {} : { tone };
}

/** Whether any of the four is keyframed on this clip. */
export const hasToneKeyframes = (clip) => TONE_FIELDS.some((f) => getPropertyTrack(clip?.keyframes, f).length > 0);

/** Whether the clip changes its tone anywhere (its own tone, or a keyframe that is not neutral). */
export function clipHasTone(clip) {
  if (!clip) return false;
  if (!isNeutralTone(clip.tone)) return true;
  return TONE_FIELDS.some((f) => getPropertyTrack(clip.keyframes, f).some((k) => Math.abs(num(k.v)) >= 0.5));
}

/** The tone at `localT` seconds into the clip: its keyframes', else its own. */
export function toneAt(clip, localT) {
  const own = normalizeTone(clip?.tone);
  const out = {};
  TONE_FIELDS.forEach((f) => {
    const v = evaluatePropertyAtTime(clip?.keyframes, f, localT);
    out[f] = v !== undefined ? clamp(num(v), ...TONE_RANGE[f]) : own[f];
  });
  return out;
}

/** Which preset this tone is, if exactly one (for the summary line). */
export function presetOf(tone) {
  if (isNeutralTone(tone)) return null;
  const t = normalizeTone(tone);
  return TONE_PRESETS.find((p) => TONE_FIELDS.every((f) => Math.abs(p.tone[f] - t[f]) < 0.5)) || null;
}

// ── From the four controls to the filters ────────────────────────────────

/** The filters' settings for a tone: cut-offs in Hz, shelf gains in dB. */
export function toneFilterParams(tone) {
  const t = normalizeTone(tone);
  const F = TONE_FILTER;
  return {
    lowpass: F.lowpassOpen * Math.pow(F.lowpassClosed / F.lowpassOpen, t.muffle / 100),
    highpass: F.highpassOpen * Math.pow(F.highpassClosed / F.highpassOpen, t.thin / 100),
    bassDb: (t.bass / 100) * F.shelfDb,
    trebleDb: (t.treble / 100) * F.shelfDb
  };
}

// ── Editing ──────────────────────────────────────────────────────────────

/** Every tone field that is keyframed on the clip. */
const keyedFields = (clip) => TONE_FIELDS.filter((f) => getPropertyTrack(clip?.keyframes, f).length > 0);

/** `field` written into every keyframe of the list (their easings kept). */
function fillField(list, field, value) {
  return (list || []).map((k) => (k && k.values ? { ...k, values: { ...k.values, [field]: value } } : k));
}

/**
 * A tone change. Not keyframed: the clip's own tone. Keyframed (any tone
 * field has a keyframe): a keyframe at the playhead (`localT`); a field
 * keyframed for the first time keeps, in the other keyframes, the value it
 * had there, so only the moment at the playhead changes.
 */
export function routeToneEdit(before, next, localT) {
  if (!next || !('tone' in next) || next.tone === before?.tone) return next;
  // A change that writes the keyframes itself (as recorded, a whole new set) is taken as it is.
  if (!hasToneKeyframes(before) || next.keyframes !== before?.keyframes) {
    const { tone, ...rest } = next;
    return isNeutralTone(tone) ? rest : { ...rest, tone: normalizeTone(tone) };
  }
  const wanted = normalizeTone(next.tone);
  const was = toneAt(before, localT);
  const keyed = keyedFields(before);
  let list = next.keyframes || before.keyframes || [];
  const patch = {};
  TONE_FIELDS.forEach((f) => {
    if (Math.abs(wanted[f] - was[f]) < 1e-9) return;
    if (!keyed.includes(f)) list = fillField(list, f, normalizeTone(before.tone)[f]);
    patch[f] = wanted[f];
  });
  if (!Object.keys(patch).length) return { ...next, tone: before.tone };
  const at = list.find((k) => Math.abs(k.t - localT) <= TIME_EPSILON_SECONDS);
  const keyframes = at
    ? list.map((k) => (k === at ? { ...k, values: { ...k.values, ...patch } } : k))
    : upsertKeyframeEntry(list, localT, { ...toneAt({ ...before, keyframes: list }, localT), ...patch });
  const out = { ...next, keyframes };
  if (before.tone) out.tone = before.tone; else delete out.tone;
  return out;
}

/**
 * ◆ on a sound: the values a new keyframe holds. Its volume always; its tone
 * too when it has one (so keyframing a muffled clip keeps it muffled there).
 */
export function soundKeyframeValues(clip, localT, volume) {
  const values = { volume };
  if (clipHasTone(clip) || hasToneKeyframes(clip)) Object.assign(values, toneAt(clip, localT));
  return values;
}

/** Back to as recorded: the clip's tone and every tone keyframe value removed. */
export function withoutTone(clip) {
  const { tone, ...rest } = clip || {};
  if (!Array.isArray(rest.keyframes)) return rest;
  const keyframes = rest.keyframes
    .map((k) => {
      const values = { ...k.values };
      TONE_FIELDS.forEach((f) => { delete values[f]; });
      return { ...k, values };
    })
    .filter((k) => Object.keys(k.values).length > 0);
  if (keyframes.length) rest.keyframes = keyframes; else delete rest.keyframes;
  return rest;
}

// ── Over time, as samples ────────────────────────────────────────────────

export const TONE_SAMPLE_SECONDS = 0.03;

/**
 * The tone through `[0, duration]` as points {t, tone}: where it holds, one
 * point; where it changes, a point every `step` seconds (the filters' cut-offs
 * slide on a curve, so straight ramps between keyframes alone would not
 * follow). `toneOf(t)` is the tone at t.
 */
export function sampleTone(toneOf, duration, changeTimes, step = TONE_SAMPLE_SECONDS) {
  const end = Math.max(0, num(duration));
  const times = new Set([0, end]);
  const marks = [...new Set((changeTimes || []).filter((t) => t >= 0 && t <= end))].sort((a, b) => a - b);
  marks.forEach((t) => times.add(t));
  for (let i = 0; i < marks.length - 1; i++) {
    const a = marks[i];
    const b = marks[i + 1];
    const same = TONE_FIELDS.every((f) => Math.abs(toneOf(a)[f] - toneOf(b - 1e-6)[f]) < 1e-6);
    if (same) continue;
    for (let t = a + step; t < b - 1e-6; t += step) times.add(t);
  }
  return [...times].sort((x, y) => x - y).map((t) => ({ t, tone: toneOf(t) }));
}

/** A clip's tone over its own seconds (keyframe times as the change points). */
export function clipToneSamples(clip, duration, step) {
  const marks = (clip?.keyframes || []).map((k) => k.t);
  return sampleTone((t) => toneAt(clip, t), duration, marks, step);
}

// ── The export: FFmpeg filter stages ──────────────────────────────────────

const hz = (v) => Math.round(v);
const db = (v) => Math.round(v * 10) / 10;
const sec = (v) => Number(v).toFixed(3);

/**
 * The filter stages that give a tone over a stretch, for an FFmpeg audio
 * chain whose `t` is seconds into it. `samples` = [{t, tone}] (sampleTone).
 * A tone that holds: plain filters, only the ones that change something. One
 * that moves: all four, named `<kind>@<name>N`, driven by asendcmd with a
 * command wherever a setting changes. [] when it is as recorded throughout.
 */
export function toneStages(samples, name) {
  if (!samples?.length || samples.every((s) => isNeutralTone(s.tone))) return [];
  const F = TONE_FILTER;
  const q = F.butterworthQ.toFixed(4);
  const p0 = toneFilterParams(samples[0].tone);
  const moving = samples.some((s) => TONE_FIELDS.some((f) => Math.abs(s.tone[f] - samples[0].tone[f]) > 1e-6));
  if (!moving) {
    const t = normalizeTone(samples[0].tone);
    const out = [];
    if (t.thin >= 0.5) out.push(`highpass=f=${hz(p0.highpass)}:t=q:w=${q}`);
    if (t.muffle >= 0.5) out.push(`lowpass=f=${hz(p0.lowpass)}:t=q:w=${q}`);
    if (Math.abs(t.bass) >= 0.5) out.push(`lowshelf=g=${db(p0.bassDb)}:f=${F.bassHz}:t=s:w=1`);
    if (Math.abs(t.treble) >= 0.5) out.push(`highshelf=g=${db(p0.trebleDb)}:f=${F.trebleHz}:t=s:w=1`);
    return out;
  }
  const names = { hp: `highpass@${name}h`, lp: `lowpass@${name}l`, ls: `lowshelf@${name}b`, hs: `highshelf@${name}t` };
  const commands = [];
  let last = { hp: hz(p0.highpass), lp: hz(p0.lowpass), ls: db(p0.bassDb), hs: db(p0.trebleDb) };
  samples.slice(1).forEach((s) => {
    const p = toneFilterParams(s.tone);
    const now = { hp: hz(p.highpass), lp: hz(p.lowpass), ls: db(p.bassDb), hs: db(p.trebleDb) };
    if (now.hp !== last.hp) commands.push(`${sec(s.t)} ${names.hp} f ${now.hp}`);
    if (now.lp !== last.lp) commands.push(`${sec(s.t)} ${names.lp} f ${now.lp}`);
    if (now.ls !== last.ls) commands.push(`${sec(s.t)} ${names.ls} g ${now.ls}`);
    if (now.hs !== last.hs) commands.push(`${sec(s.t)} ${names.hs} g ${now.hs}`);
    last = now;
  });
  return [
    // Commands land on frame starts: small frames so they land on time.
    'asetnsamples=n=512:p=0',
    // One command per entry, so no commas; `;` escaped for the filtergraph parser.
    `asendcmd=c='${commands.join('\\;')}'`,
    `${names.hp}=f=${hz(p0.highpass)}:t=q:w=${q}`,
    `${names.lp}=f=${hz(p0.lowpass)}:t=q:w=${q}`,
    `${names.ls}=g=${db(p0.bassDb)}:f=${F.bassHz}:t=s:w=1`,
    `${names.hs}=g=${db(p0.trebleDb)}:f=${F.trebleHz}:t=s:w=1`
  ];
}
