/**
 * OBJECT-AWARE EFFECTS — a visual treatment that follows a TRACKED object
 * (shared/objects/tracking.js): an outline, a glow, a spotlight, a blur.
 * The user tracks an object once; every effect on it reads that ONE track,
 * so nothing is keyframed by hand and nothing is tracked twice.
 *
 *   ObjectEffect
 *   ├── id          'ofx…'
 *   ├── type        'outline' | 'glow' | 'spotlight' | 'blur'
 *   ├── trackKey    the track it follows — a KEY into the project's tracks
 *   │               (tracking.js's trackCacheKey), never a copy of them
 *   ├── label       the object's name when the effect was made ("Person")
 *   ├── start, end  its own span on the timeline, within or across the track's
 *   ├── enabled
 *   ├── fade        seconds it fades in and out at its own edges
 *   ├── fadeIn/Out  each edge's own fade (V2.5.0) — absent, both are `fade`
 *   └── appearance  per type (EFFECT_DEFAULTS) — colour, thickness, padding…
 *
 * THE CHAIN — each step its own function, so each can change alone:
 *
 *   track ──effectStateAt──▶ where the object is now, and how sure (presence)
 *         ──effectGeometry──▶ the effect's region on the canvas (padded,
 *                             rotated with the video, in canvas pixels)
 *         ──drawObjectEffects──▶ pixels (the same call in the preview and the export)
 *
 * Tracking says WHERE; the effect says WHAT; the renderer says HOW. Nothing
 * here tracks, nothing here writes to a track, and the drawing never asks a
 * track anything — it is handed a region.
 *
 * THE REGION is the tracked box today. A future segmentation mask slots in
 * at effectGeometry (a region with a mask instead of a rounded rectangle):
 * the outline would trace it, the blur and spotlight would be cut by it —
 * the policy, the timing and both renderers stay as they are.
 *
 * CONFIDENCE AND LOSS (effectStateAt, EFFECT_POLICY):
 *   tracked                   → full strength
 *   tracked, low confidence   → 75%
 *   uncertain (held, crossing, partly hidden) → per type: outline and glow
 *                               soften to 55%, a spotlight to 85% (it dims the
 *                               whole frame — softer would pump its
 *                               brightness), a blur stays full (privacy)
 *   no claim (lost, gone, hidden in a gap, past the track's end)
 *                             → holds the LAST REAL SIGHTING for holdSeconds
 *                               (fading; a blur at full), then nothing.
 *   The strength blends between neighbouring samples — it never jumps.
 *   Never extrapolated: an effect is never drawn somewhere the track does not
 *   put the object, and it does not fly off after a lost one.
 */
import { getTrackAtTime } from './tracking.js';
import { videoBoxToComposition } from './coordinates.js';
import { BACKGROUND_MODES, SUBJECT_LOOKS } from './subject.js';
import { effectAlpha, colouredMaskLayer, cellsPerReferencePixel } from './effectShapes.js';
import { videoToComposition } from './coordinates.js';
import { effectKeyframesField, effectAtTime, blurStrengthsOf, hasEffectKeyframes, FLICKER_KEYFRAME_EASING } from './effectKeyframes.js';
import { subjectFlashBeat } from '../cutEffects.js';
import { REVEAL_PRESETS, REVEAL_PRESET_IDS, REVEAL_RHYTHMS, revealStateAt } from './reveal.js';

export const OBJECT_EFFECT_TYPES = ['outline', 'glow', 'spotlight', 'blur', 'flicker', 'reveal', 'background'];
export const OBJECT_EFFECT_LABELS = { outline: 'Outline', glow: 'Glow', spotlight: 'Spotlight', blur: 'Blur', flicker: 'Flicker', reveal: 'Flicker reveal', background: 'Background', flash: 'Subject flash' };
/**
 * Every type a stored or made-up effect may have. 'flash' (V2.9.37) is made
 * only by a Subject flash at a cut (shared/cutEffects.js
 * cutFlashObjectEffects), never added by hand, so it is not offered above.
 */
const VALID_EFFECT_TYPES = [...OBJECT_EFFECT_TYPES, 'flash'];
/**
 * Types that need the object's exact PIXELS, not just its box — they do
 * nothing without a segmentation of their track (shared/objects/subject.js).
 */
export const MASK_EFFECT_TYPES = ['background'];

/**
 * The tracks whose MASKS these effects need: anything replacing a background,
 * and anything taking the object's own shape (effectShapes.js). Empty when no
 * effect wants pixels, so a project that uses none sends none.
 */
export function effectMaskTrackKeys(effects) {
  return [...new Set((effects || [])
    .filter((e) => e.enabled !== false && (MASK_EFFECT_TYPES.includes(e.type) || e.appearance?.shape === 'object'))
    .map((e) => e.trackKey))];
}
export const MIN_EFFECT_DURATION = 0.1;

export const EFFECT_POLICY = {
  /** How long the last real sighting is held once the track has no claim. */
  holdSeconds: 0.3,
  /**
   * Strength while the tracker is uncertain (holding its prediction), per
   * type. An outline or glow says "this is the object", so it says it more
   * quietly when unsure. A spotlight dims the WHOLE frame, so softening it
   * pumps the brightness of everything (measured on the crowd clip) — it
   * barely softens. A blur is privacy: when unsure is exactly when it must
   * not let go.
   */
  uncertainPresence: { outline: 0.55, glow: 0.55, spotlight: 0.85, blur: 1, flicker: 0.55, reveal: 1, background: 1 },
  /** Whether the held last sighting fades out (privacy blur holds at full, then stops). */
  holdFades: { outline: true, glow: true, spotlight: true, blur: false, flicker: true, reveal: false, background: false },
  /** Below this a tracked sample counts as low confidence. */
  lowConfidence: 0.5,
  lowConfidencePresence: 0.75
};

/**
 * Per-type appearance. Lengths are in "reference pixels": pixels on a canvas
 * whose shorter side is 1080 — scaled to the real canvas (effectUnit), so an
 * effect looks the same in a small preview and a 4K export. Padding and
 * corner radius are fractions of the object's size.
 */
export const EFFECT_DEFAULTS = {
  outline: { shape: 'object', color: '#10E9A0', thickness: 6, opacity: 1, padding: 0.06, cornerRadius: 0.12 },
  glow: { shape: 'object', color: '#10E9A0', intensity: 0.7, radius: 28, opacity: 1, padding: 0.04, cornerRadius: 0.2 },
  spotlight: { shape: 'object', color: '#000000', strength: 0.6, feather: 40, padding: 0.12, cornerRadius: 0.35 },
  blur: { shape: 'object', strength: 0.5, padding: 0.06, cornerRadius: 0.2 },
  /**
   * FLICKER (reworked V2.9.37): the object itself goes SOLID in its colour —
   * a person turned fully white, in their own shape — at its Opacity. When it
   * is on is up to its OPACITY KEYFRAMES (added with it: a burst of hard
   * on/off steps, the way editors cut this by hand); with none, it strobes
   * by itself at `rate`, `intensity` deciding how harshly.
   *
   * It pairs with the flicker SOUNDS already in the library ("Flicker (1)",
   * "Flicker (2)", "Light Flicker").
   */
  flicker: { shape: 'object', color: '#FFFFFF', rate: 9, intensity: 0.85, opacity: 1, radius: 26, padding: 0.01, cornerRadius: 0.2 },
  // SUBJECT FLICKER REVEAL (V2.9.68, ./reveal.js): the person strobes over a
  // dark frame, then the room is revealed. Starts as the Cinematic flicker.
  reveal: { shape: 'object', preset: 'cinematic', ...REVEAL_PRESETS.find((p) => p.id === 'cinematic').values, color: '#FFFFFF', backColor: '#000000', radius: 26, padding: 0.02, cornerRadius: 0.2 },
  // Subject isolation (shared/objects/subject.js): what goes BEHIND the
  // object once its own pixels are kept. No padding or corner radius — its
  // region is the mask, not a rectangle.
  // CUT-OUT LOOKS (pro edits 2): a moving WAVE behind the person
  // (waveColor over the base colour), and the person drawn as a SILHOUETTE
  // in subjectColor instead of as filmed.
  background: { mode: 'transparent', color: '#000000', opacity: 1, imageAssetId: '', expand: 2, feather: 2, waveColor: '#2F80ED', subject: 'video', subjectColor: '#000000' },
  // SUBJECT FLASH (V2.9.37, at a cut): the object alone, strobing over a
  // covered frame — see drawSubjectFlashes.
  flash: { shape: 'object', flashes: 3, look: 'lit', color: '#FFFFFF', backColor: '#000000', opacity: 1, brightness: 1, intensity: 0.8, radius: 26, padding: 0.02, cornerRadius: 0.2 }
};

const RANGES = {
  thickness: [1, 40], opacity: [0, 1], padding: [0, 1], cornerRadius: [0, 0.5],
  intensity: [0, 1], radius: [2, 120], strength: [0, 1], feather: [0, 200],
  expand: [0, 40], rate: [1, 30], flashes: [1, 8], brightness: [0, 1],
  speed: [1, 30], flickerLength: [0, 5], flash: [0, 1], darkness: [0, 1], revealAt: [0, 5], revealLength: [0, 5], glow: [0, 1]
};

export { FLICKER_KEYFRAME_EASING };

/** One burst: [seconds from its start, on?] — on, off, on, off, a longer on, then off (the object as filmed again). */
export const FLICKER_BURST = [[0, true], [0.08, false], [0.16, true], [0.24, false], [0.36, true], [0.52, false]];

/**
 * The flicker's opacity keyframes with one more burst starting `at` seconds
 * into the effect (its keyframe times count from its start): ON at `on`,
 * OFF at 0. Kept inside `length`; keyframes already there stay, one at the
 * very same time is replaced.
 */
export function flickerBurstKeyframes(keyframes, at, on = 1, length = Infinity) {
  let list = Array.isArray(keyframes) ? keyframes.filter((k) => k && Number.isFinite(k.t)) : [];
  FLICKER_BURST.forEach(([dt, lit]) => {
    const t = +(at + dt).toFixed(3);
    if (t < 0 || t > length + 1e-6) return;
    const i = list.findIndex((k) => Math.abs(k.t - t) < 1e-3);
    const entry = { t, easing: FLICKER_KEYFRAME_EASING, values: { opacity: lit ? on : 0 } };
    if (i === -1) list = [...list, entry];
    else list = list.map((k, j) => (j === i ? { ...k, easing: FLICKER_KEYFRAME_EASING, values: { ...k.values, opacity: entry.values.opacity } } : k));
  });
  return list.sort((a, b) => a.t - b.t);
}

/**
 * HOW HARD THE FLICKER BURNS at one instant, 0 to 1.
 *
 * A flicker is not a sine: a faulty light is mostly ON, snaps OFF for an
 * instant, stutters, then holds. So the time line is cut into slots at the
 * effect's rate a second, and each slot takes its value from a hash of its
 * index - the same slot always gives the same value, so the PREVIEW AND THE
 * EXPORT flicker identically and a re-render never shimmers differently.
 * The value HOLDS across a slot rather than fading, which is what reads as
 * a flicker rather than a pulse.
 *
 * Intensity pushes the pattern towards fully on/fully off: low is a gentle
 * wavering, high is a hard strobe.
 */
export function flickerAt(time, rate = 9, intensity = 0.85, seed = 0) {
  const slot = Math.floor(Math.max(0, time) * Math.max(1, rate));
  let h = ((slot + 1) * 2654435761 + seed * 40503) >>> 0;
  h ^= h >>> 13;
  h = (h * 1274126177) >>> 0;
  const r = (h >>> 8) / 16777216;
  const hard = Math.min(1, Math.max(0, intensity));
  const soft = r < 0.22 ? r / 0.22 : 0.55 + 0.45 * ((r - 0.22) / 0.78);
  const strobe = r < 0.22 ? 0 : 0.6 + 0.4 * r;
  return Math.max(0, Math.min(1, soft * (1 - hard) + strobe * hard));
}

/** Appearance fields that are not numbers and not colours. */
const CHOICES = { mode: BACKGROUND_MODES, shape: ['object', 'box'], subject: SUBJECT_LOOKS, look: ['lit', 'silhouette'], preset: [...REVEAL_PRESET_IDS, 'custom'], rhythm: REVEAL_RHYTHMS };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finite = (v, d) => (Number.isFinite(+v) && v !== null && v !== '' ? +v : d);
const isColor = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

let seq = 0;
function newId() {
  seq = (seq + 1) % 1e6;
  return `ofx${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** A stored or new effect, made whole and in range — or null if it is not one. */
export function normalizeObjectEffect(raw) {
  if (!raw || typeof raw !== 'object' || !VALID_EFFECT_TYPES.includes(raw.type)) return null;
  if (typeof raw.trackKey !== 'string' || !raw.trackKey) return null;
  const start = Math.max(0, finite(raw.start, 0));
  const end = Math.max(start + MIN_EFFECT_DURATION, finite(raw.end, start + 3));
  const defaults = EFFECT_DEFAULTS[raw.type];
  const given = raw.appearance && typeof raw.appearance === 'object' ? raw.appearance : {};
  const appearance = {};
  Object.entries(defaults).forEach(([k, d]) => {
    if (k === 'color' || k === 'waveColor' || k === 'subjectColor' || k === 'backColor') appearance[k] = isColor(given[k]) ? given[k] : d;
    else if (CHOICES[k]) appearance[k] = CHOICES[k].includes(given[k]) ? given[k] : d;
    // An asset id is an opaque string (an image the project already holds).
    else if (k === 'imageAssetId') appearance[k] = typeof given[k] === 'string' ? given[k].slice(0, 200) : d;
    else appearance[k] = clamp(finite(given[k], d), ...(RANGES[k] || [-Infinity, Infinity]));
  });
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
    type: raw.type,
    trackKey: raw.trackKey,
    label: typeof raw.label === 'string' ? raw.label.slice(0, 60) : '',
    start,
    end,
    enabled: raw.enabled !== false,
    fade: clamp(finite(raw.fade, 0.2), 0, 2),
    // Each edge its own fade (V2.5.0): split in two, the halves must not dip
    // at the cut — the left keeps the fade in, the right the fade out. An
    // effect made before has `fade` alone, which is both.
    fadeIn: clamp(finite(raw.fadeIn, finite(raw.fade, 0.2)), 0, 2),
    fadeOut: clamp(finite(raw.fadeOut, finite(raw.fade, 0.2)), 0, 2),
    appearance,
    // V2.9.1: its keyframes (./effectKeyframes.js) — times from its own start.
    ...effectKeyframesField(raw.keyframes)
  };
}

/** A list of effects — an array or its JSON string (the export's transport) — normalized; junk dropped. */
export function normalizeObjectEffectList(raw) {
  let list = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw); } catch { return []; }
  }
  return Array.isArray(list) ? list.map(normalizeObjectEffect).filter(Boolean) : [];
}

export function createObjectEffect({ type, trackKey, label = '', start, end, appearance = {} }) {
  return normalizeObjectEffect({ type, trackKey, label, start, end, appearance: { ...EFFECT_DEFAULTS[type], ...appearance } });
}

/** Half-open, like every other timed thing: [start, end). */
export function isObjectEffectActive(effect, time) {
  return !!effect && effect.enabled !== false && time >= effect.start && time < effect.end;
}

// --- Where, and how sure ----------------------------------------------------------

/** The last sample at or before `time` (index), or -1. */
function sampleAtOrBefore(samples, time) {
  if (!samples.length || samples[0].time > time) return -1;
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid].time <= time) lo = mid; else hi = mid - 1;
  }
  return lo;
}

const typed = (v, type) => (v && typeof v === 'object' ? v[type] ?? v.outline : v);

/**
 * The tracked object at `time` as an effect of `type` should see it — the
 * policy above. The strength BLENDS between neighbouring samples (an outline
 * eases from full to softened across a step; it never jumps).
 * @returns {{box:object, presence:number, state:'tracked'|'uncertain'|'held'}|null}
 */
export function trackedRegionAt(track, time, policy = EFFECT_POLICY, type = 'outline') {
  if (!track?.samples?.length) return null;
  const samples = track.samples;
  const weight = (smp) => (smp.state === 'uncertain' ? typed(policy.uncertainPresence, type)
    : smp.confidence < policy.lowConfidence ? policy.lowConfidencePresence : 1);
  const s = getTrackAtTime(track, time);
  if (s) {
    const i = sampleAtOrBefore(samples, time);
    const a = samples[Math.max(0, i)];
    const b = samples[Math.min(samples.length - 1, i + 1)];
    const f = b.time > a.time ? Math.min(1, Math.max(0, (time - a.time) / (b.time - a.time))) : 0;
    const presence = weight(a) + (weight(b) - weight(a)) * f;
    return { box: s.box, presence, state: s.state };
  }
  // No claim here. Before the track starts: nothing (no one has seen it yet).
  if (time < track.startTime) return null;
  // After the last real sighting (the track's end, or the edge of a gap):
  // hold it briefly — fading, or (a privacy blur) at full — then let go.
  let i = sampleAtOrBefore(samples, time);
  while (i >= 0 && samples[i].state !== 'tracked') i--;
  if (i < 0) return null;
  const since = time - samples[i].time;
  if (since > policy.holdSeconds) return null;
  const at = getTrackAtTime(track, samples[i].time) || samples[i];
  const fades = typed(policy.holdFades, type) !== false;
  return { box: at.box, presence: fades ? Math.max(0, 1 - since / policy.holdSeconds) : 1, state: 'held' };
}

/**
 * The effect at `time`: null when it is not on (outside its own span,
 * disabled, or its object is not there); otherwise the object's box and the
 * effect's strength (0-1) — the track's presence times its own fade.
 *
 * TWO TIMES once the video is edited (V2.5.0, shared/timelineMap.js): the
 * effect's own span and fades are on the TIMELINE, where it was placed; the
 * object it follows was tracked in the ORIGINAL, so the track (and the mask)
 * are read at `sourceTime`. Uncut, the two are the same moment.
 */
export function effectStateAt(effect, track, time, policy = EFFECT_POLICY, sourceTime = time) {
  if (!isObjectEffectActive(effect, time)) return null;
  const region = trackedRegionAt(track, sourceTime, policy, effect.type);
  if (!region) return null;
  const fadeIn = effect.fadeIn ?? effect.fade ?? 0;
  const fadeOut = effect.fadeOut ?? effect.fade ?? 0;
  const edge = Math.min(1, fadeIn > 0 ? (time - effect.start) / fadeIn : 1, fadeOut > 0 ? (effect.end - time) / fadeOut : 1);
  const presence = region.presence * Math.max(0, edge);
  return presence > 0.001 ? { ...region, presence } : null;
}

// --- The region on the canvas ------------------------------------------------------

/** Reference pixels → this canvas's pixels (see EFFECT_DEFAULTS). */
export function effectUnit(canvasWidth, canvasHeight) {
  return Math.min(canvasWidth, canvasHeight) / 1080;
}

/**
 * The effect's region on a canvas of `canvasWidth`×`canvasHeight` pixels: the
 * object's box carried through the video's placement (shared/objects/
 * coordinates.js — the video's box, offset, scale and rotation in the
 * composition), padded, as a rotated rounded rectangle.
 * @param {object} placement coordinates.js's Placement (composition units)
 * @returns {{cx:number, cy:number, width:number, height:number, angle:number, radius:number}} canvas pixels / radians
 */
export function effectGeometry(effect, box, placement, canvasWidth, canvasHeight) {
  const [tl, tr, , bl] = videoBoxToComposition(box, placement).map((p) => ({ x: p.x * canvasWidth, y: p.y * canvasHeight }));
  const ux = tr.x - tl.x;
  const uy = tr.y - tl.y;
  const vx = bl.x - tl.x;
  const vy = bl.y - tl.y;
  const w = Math.hypot(ux, uy);
  const h = Math.hypot(vx, vy);
  const a = effect.appearance || {};
  // Padding by the object's overall size, the same on every side.
  const pad = (a.padding || 0) * Math.sqrt(w * h);
  const width = w + 2 * pad;
  const height = h + 2 * pad;
  return {
    cx: tl.x + (ux + vx) / 2,
    cy: tl.y + (uy + vy) / 2,
    width,
    height,
    angle: Math.atan2(uy, ux),
    radius: Math.min(width, height) * (a.cornerRadius || 0)
  };
}

/**
 * Every effect on screen at `time`, resolved: its region and strength.
 * Effects whose track is missing are skipped (an effect never draws from a
 * track it cannot find — see the editor's unlinked state).
 * @param {object[]} effects  normalized ObjectEffects
 * @param {Map|object} tracks trackKey → track
 * @param {(time:number) => object} placementAt  the video's placement at a time
 * @param {(effect:object, time:number) => object|null} [maskAt]  the object's
 *        SEGMENTATION mask there (V2.0). Given one, the effect takes the
 *        object's own shape instead of its box — see effectShapes.js. Without
 *        it (no segmentation, or a caller that has none) nothing changes.
 */
/**
 * `shapeCoveredAt(effect, sourceTime)` (optional, V2.9.39): whether the
 * object's shape is known around this moment (its segmentation spans it).
 * Where it is but no mask comes back — the object hidden, or not itself —
 * the item is marked `shapeHidden`, and a SHAPE effect (flicker, subject
 * flash) draws nothing for it instead of its tracked box.
 */
export function resolveObjectEffects(effects, tracks, time, placementAt, canvasWidth, canvasHeight, policy = EFFECT_POLICY, maskAt = null, sourceTime = time, shapeCoveredAt = null) {
  const get = (k) => (tracks instanceof Map ? tracks.get(k) : tracks?.[k]);
  const out = [];
  let placement = null;
  for (const keyframed of effects || []) {
    if (!isObjectEffectActive(keyframed, time)) continue;
    // As it looks at this moment of its keyframes (V2.9.1) — preview and export alike.
    const effect = effectAtTime(keyframed, time);
    const track = get(effect.trackKey);
    if (!track) continue;
    const state = effectStateAt(effect, track, time, policy, sourceTime);
    if (!state) continue;
    placement = placement || placementAt(time);
    const item = { effect, state, time, sourceTime, geometry: effectGeometry(effect, state.box, placement, canvasWidth, canvasHeight), placement };
    // THE OBJECT'S OWN SHAPE, where it is known and the user wants it.
    const mask = maskAt && effect.appearance?.shape !== 'box' ? maskAt(effect, sourceTime) : null;
    if (!mask && maskAt && effect.appearance?.shape !== 'box' && shapeCoveredAt?.(effect, sourceTime)) item.shapeHidden = true;
    if (mask) {
      const a = videoToComposition({ x: mask.frame.x, y: mask.frame.y }, placement);
      const b = videoToComposition({ x: mask.frame.x + mask.frame.width, y: mask.frame.y }, placement);
      const frameCanvasWidth = Math.hypot((b.x - a.x) * canvasWidth, (b.y - a.y) * canvasHeight);
      item.mask = mask;
      item.cell = cellsPerReferencePixel(mask, effectUnit(canvasWidth, canvasHeight), frameCanvasWidth);
    }
    out.push(item);
  }
  return out;
}

/** The blur's Gaussian sigma, in this canvas's pixels — the same number the export's gblur gets. */
export function blurSigma(effect, canvasWidth, canvasHeight) {
  return Math.round((3 + 37 * (effect.appearance?.strength ?? 0.5)) * effectUnit(canvasWidth, canvasHeight) * 10) / 10;
}

// --- Pixels ------------------------------------------------------------------------

/**
 * Traces the region (a rotated rounded rectangle) in ABSOLUTE canvas
 * coordinates — no transform — moved `shiftX` to the right. Absolute because
 * a canvas shadow's offset ignores the transform: the shadow tricks below
 * draw the shape far off-canvas and keep only its shadow.
 */
function traceRegion(ctx, g, shiftX = 0) {
  const c = Math.cos(g.angle);
  const s = Math.sin(g.angle);
  const at = (x, y) => [g.cx + x * c - y * s + shiftX, g.cy + x * s + y * c];
  const hw = g.width / 2;
  const hh = g.height / 2;
  const r = Math.max(0, Math.min(g.radius, hw, hh));
  ctx.beginPath();
  ctx.moveTo(...at(-hw + r, -hh));
  ctx.arcTo(...at(hw, -hh), ...at(hw, hh), r);
  ctx.arcTo(...at(hw, hh), ...at(-hw, hh), r);
  ctx.arcTo(...at(-hw, hh), ...at(-hw, -hh), r);
  ctx.arcTo(...at(-hw, -hh), ...at(hw, -hh), r);
  ctx.closePath();
}

function rgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp(alpha, 0, 1)})`;
}

function reset(ctx) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.shadowColor = 'rgba(0,0,0,0)';
  if ('filter' in ctx) ctx.filter = 'none';
}

const FAR = 100000;

const state_ = (item) => item.state.presence;

/** The effect's own shape, as a coloured layer — or null when it has no mask. */
function shapedLayer(item, colour, createOffscreenCanvas, canvasWidth, canvasHeight) {
  if (!item.mask) return null;
  const alpha = effectAlpha(item.effect.type, item.mask, item.effect.appearance, item.cell);
  if (!alpha) return null;
  return colouredMaskLayer(item.mask, alpha, colour, item.placement, canvasWidth, canvasHeight, createOffscreenCanvas);
}

function drawOutline(ctx, { effect, state, geometry }, unit) {
  const a = effect.appearance;
  ctx.globalAlpha = a.opacity * state.presence;
  ctx.strokeStyle = a.color;
  ctx.lineWidth = a.thickness * unit;
  ctx.lineJoin = 'round';
  traceRegion(ctx, geometry);
  ctx.stroke();
}

function drawGlow(ctx, { effect, state, geometry }, unit) {
  const a = effect.appearance;
  // Only the SHADOW of a ring drawn far off-canvas lands here: a soft halo
  // with no hard line in it.
  ctx.shadowColor = rgba(a.color, a.opacity * state.presence * (0.35 + 0.65 * a.intensity));
  ctx.shadowBlur = a.radius * unit;
  ctx.shadowOffsetX = -FAR;
  ctx.strokeStyle = '#000';
  ctx.lineWidth = Math.max(2, a.radius * unit * 0.35);
  const passes = a.intensity > 0.66 ? 3 : a.intensity > 0.33 ? 2 : 1;
  for (let i = 0; i < passes; i++) {
    traceRegion(ctx, geometry, FAR);
    ctx.stroke();
  }
}

/** All spotlights at once: one dimming, a feathered hole per object — overlapping spotlights don't dim twice. */
function drawSpotlights(ctx, items, unit, canvasWidth, canvasHeight, createOffscreenCanvas) {
  if (!items.length) return;
  const layer = createOffscreenCanvas(canvasWidth, canvasHeight);
  const lc = layer.getContext('2d');
  reset(lc);
  const strongest = items.reduce((m, it) => (it.effect.appearance.strength * it.state.presence > m.effect.appearance.strength * m.state.presence ? it : m), items[0]);
  lc.fillStyle = rgba(strongest.effect.appearance.color, strongest.effect.appearance.strength * strongest.state.presence);
  lc.fillRect(0, 0, canvasWidth, canvasHeight);
  lc.globalCompositeOperation = 'destination-out';
  items.forEach((item) => {
    const { effect, state, geometry } = item;
    lc.globalAlpha = 1;
    // The object's own shape punched out of the dimming, where it is known.
    if (item.mask) {
      const alpha = effectAlpha('spotlight', item.mask, effect.appearance, item.cell);
      if (alpha) {
        const layer = colouredMaskLayer(item.mask, alpha, '#000', item.placement, canvasWidth, canvasHeight, createOffscreenCanvas);
        lc.globalAlpha = clamp(state.presence / Math.max(0.001, strongest.state.presence), 0, 1);
        lc.drawImage(layer, 0, 0);
        lc.globalAlpha = 1;
        return;
      }
    }
    lc.shadowColor = `rgba(0,0,0,${clamp(state.presence / Math.max(0.001, strongest.state.presence), 0, 1)})`;
    lc.shadowBlur = effect.appearance.feather * unit;
    lc.shadowOffsetX = -FAR;
    lc.fillStyle = '#000';
    traceRegion(lc, geometry, FAR);
    lc.fill();
  });
  reset(ctx);
  ctx.drawImage(layer, 0, 0);
}

/**
 * Draws the effects resolved by resolveObjectEffects onto `ctx` (a canvas of
 * canvasWidth×canvasHeight), bottom to top: blurs, spotlights, glows,
 * outlines. The ONE draw the preview and the export both make.
 *
 * Blur needs the VIDEO's pixels, which each side has differently, so it is
 * handed in: `drawBlurred(ctx, traceClip, sigma, alpha)` — the preview draws
 * the video frame there, clipped and filtered. The export gives none: its
 * blur is done on the video itself (the compositor's masked gblur, cut by
 * drawObjectEffectMasks below) before this layer goes on top.
 */
export function drawObjectEffects(ctx, resolved, { canvasWidth, canvasHeight, createOffscreenCanvas, drawBlurred = null }) {
  if (!resolved?.length) return;
  const unit = effectUnit(canvasWidth, canvasHeight);
  const of = (type) => resolved.filter((r) => r.effect.type === type);
  ctx.save();
  try {
    if (drawBlurred) {
      of('blur').forEach((r) => {
        reset(ctx);
        const shaped = r.mask ? shapedLayer(r, '#fff', createOffscreenCanvas, canvasWidth, canvasHeight) : null;
        drawBlurred(ctx, () => traceRegion(ctx, r.geometry), blurSigma(r.effect, canvasWidth, canvasHeight), r.state.presence, shaped);
      });
    }
    drawSpotlights(ctx, of('spotlight'), unit, canvasWidth, canvasHeight, createOffscreenCanvas);
    of('glow').forEach((r) => {
      reset(ctx);
      const a = r.effect.appearance;
      const layer = shapedLayer(r, a.color, createOffscreenCanvas, canvasWidth, canvasHeight);
      if (layer) {
        ctx.globalAlpha = Math.min(1, a.opacity * state_(r) * (0.35 + 0.65 * a.intensity));
        ctx.drawImage(layer, 0, 0);
        ctx.globalAlpha = 1;
        return;
      }
      drawGlow(ctx, r, unit);
    });
    of('flicker').forEach((r) => {
      reset(ctx);
      const a = r.effect.appearance;
      // Keyframed (as it is added): its Opacity keyframes say when it is on.
      // None: it strobes by itself.
      const burn = hasEffectKeyframes(r.effect) ? 1 : flickerAt(r.time ?? 0, a.rate, a.intensity, (r.effect.id || '').length);
      const strength = Math.min(1, a.opacity * state_(r) * burn);
      // Segmented, but hidden here: nothing — a white box is not the object.
      if (strength <= 0.01 || r.shapeHidden) return;
      // The object itself goes SOLID in the colour, in its own shape — at
      // full Opacity, a person turned fully white. (The V1 look, a halo and a
      // faint tint, read as an outline, not as the object flashing.)
      ctx.globalAlpha = strength;
      const body = shapedLayer(r, a.color, createOffscreenCanvas, canvasWidth, canvasHeight);
      if (body) ctx.drawImage(body, 0, 0);
      else {
        // No segmentation: the tracked box, so it still does something.
        ctx.fillStyle = a.color;
        traceRegion(ctx, r.geometry);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    });
    drawSubjectFlashes(ctx, [...of('flash'), ...of('reveal')], { canvasWidth, canvasHeight, createOffscreenCanvas });
    of('outline').forEach((r) => {
      reset(ctx);
      const a = r.effect.appearance;
      const layer = shapedLayer(r, a.color, createOffscreenCanvas, canvasWidth, canvasHeight);
      if (layer) {
        ctx.globalAlpha = Math.min(1, a.opacity * state_(r));
        ctx.drawImage(layer, 0, 0);
        ctx.globalAlpha = 1;
        return;
      }
      drawOutline(ctx, r, unit);
    });
  } finally {
    reset(ctx);
    ctx.restore();
  }
}

/**
 * SUBJECT FLASH (V2.9.37) and FLICKER REVEAL (V2.9.68): every such object at
 * once — one covered frame with all of them showing through it, so two
 * people flashing at one moment never cover each other. Each item says how
 * it looks now (flashLook): whether it shows (ON), how dark the frame is
 * around it, how far it is lit with its colour and its halo. ON objects show
 * through the cover; an OFF beat covers the frame, objects and all. Where an
 * object has no cut-out shape yet, its tracked box stands in.
 */
function flashLook(r) {
  const a = r.effect.appearance;
  const t = (r.time ?? 0) - r.effect.start;
  if (r.effect.type === 'reveal') return revealStateAt(t, a);
  const beat = subjectFlashBeat(t, r.effect.end - r.effect.start, a.flashes);
  if (!beat) return null;
  // The cover is the Opacity setting itself: how sure the tracker is changes
  // how strongly an object shows, never how dark the rest of the frame goes.
  return { on: beat.on, cover: a.opacity, fill: a.brightness ?? 1, glow: a.look !== 'silhouette' ? a.intensity * Math.max(a.brightness ?? 1, 0.25) : 0 };
}

function drawSubjectFlashes(ctx, items, { canvasWidth, canvasHeight, createOffscreenCanvas }) {
  if (!items.length) return;
  const live = items.map((r) => ({ r, look: flashLook(r) })).filter((x) => x.look);
  if (!live.length) return;
  const lead = live[0].r.effect.appearance;
  const cover = Math.min(1, Math.max(...live.map((x) => x.look.cover)));
  // An object segmented but hidden at this moment does not show: the cover hides it, as on an OFF beat.
  const on = live.filter((x) => x.look.on && !x.r.shapeHidden);
  if (cover > 0.001) {
    // The covered frame, with the ON objects' shapes punched out of it.
    const layer = createOffscreenCanvas(canvasWidth, canvasHeight);
    const lc = layer.getContext('2d');
    reset(lc);
    lc.fillStyle = lead.backColor;
    lc.fillRect(0, 0, canvasWidth, canvasHeight);
    lc.globalCompositeOperation = 'destination-out';
    on.forEach(({ r }) => {
      const body = shapedLayer(r, '#000', createOffscreenCanvas, canvasWidth, canvasHeight);
      if (body) lc.drawImage(body, 0, 0);
      else { lc.fillStyle = '#000'; traceRegion(lc, r.geometry); lc.fill(); }
    });
    reset(ctx);
    ctx.globalAlpha = cover;
    ctx.drawImage(layer, 0, 0);
  }
  // The objects themselves: FILLED with the colour, in their own shape, as
  // far as `fill` says — 1 is solid (a person gone fully white), 0 the
  // object as filmed — with a halo thrown off the shape where `glow` asks.
  on.forEach(({ r, look }) => {
    reset(ctx);
    const a = r.effect.appearance;
    const fill = Math.min(1, Math.max(0, look.fill));
    if (look.glow > 0.001 && r.mask) {
      const halo = effectAlpha('glow', r.mask, a, r.cell);
      if (halo) {
        ctx.globalAlpha = Math.min(1, state_(r) * look.glow);
        ctx.drawImage(colouredMaskLayer(r.mask, halo, a.color, r.placement, canvasWidth, canvasHeight, createOffscreenCanvas), 0, 0);
      }
    }
    if (fill <= 0.01) return;
    // Not dimmed by how sure the tracker is: a fill half there reads as a ghost, not a flash.
    ctx.globalAlpha = fill;
    const body = shapedLayer(r, a.color, createOffscreenCanvas, canvasWidth, canvasHeight);
    if (body) ctx.drawImage(body, 0, 0);
    else { ctx.fillStyle = a.color; traceRegion(ctx, r.geometry); ctx.fill(); }
  });
  reset(ctx);
}

/**
 * The export's blur MASK for one blur strength: each blur region in white,
 * as opaque as the effect is present. The compositor lays a Gaussian-blurred
 * copy of the video over the video through this mask.
 */
export function drawObjectEffectMasks(ctx, resolved, { canvasWidth, canvasHeight, sigma, createOffscreenCanvas = null }) {
  reset(ctx);
  resolved
    .filter((r) => r.effect.type === 'blur' && blurSigma(r.effect, canvasWidth, canvasHeight) === sigma)
    .forEach((r) => {
      ctx.globalAlpha = r.state.presence;
      // The object's own shape, where it is known: the blur then follows the
      // person, not the rectangle they stand in.
      if (r.mask && createOffscreenCanvas) {
        const alpha = effectAlpha('blur', r.mask, r.effect.appearance, r.cell);
        if (alpha) {
          ctx.drawImage(colouredMaskLayer(r.mask, alpha, '#fff', r.placement, canvasWidth, canvasHeight, createOffscreenCanvas), 0, 0);
          ctx.globalAlpha = 1;
          return;
        }
      }
      ctx.fillStyle = '#fff';
      traceRegion(ctx, r.geometry);
      ctx.fill();
    });
  reset(ctx);
}

/** The distinct blur strengths among `effects` on a canvas of this size — one masked blur pass each in the export. */
export function blurSigmas(effects, canvasWidth, canvasHeight) {
  // A keyframed blur passes through several (stepped) strengths: a pass for each.
  return [...new Set((effects || []).filter((e) => e.type === 'blur' && e.enabled !== false).flatMap((e) => (hasEffectKeyframes(e)
    ? blurStrengthsOf(e).map((strength) => blurSigma({ appearance: { strength } }, canvasWidth, canvasHeight))
    : [blurSigma(e, canvasWidth, canvasHeight)])))];
}

/** Every instant an effect switches on or off. */
export function objectEffectBoundaryTimes(effects) {
  const times = new Set();
  (effects || []).forEach((e) => { times.add(e.start); times.add(e.end); });
  return [...times].sort((a, b) => a - b);
}
