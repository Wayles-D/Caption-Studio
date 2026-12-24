/**
 * COLOUR OVER TIME AND PER PART (V2.9.60) — what colour grade the video wears
 * at any moment, decided here once for the preview (gradeRenderer.js), the
 * export (backend/utils/videoGradeFilter.js), the speaker scenes
 * (backend/utils/sceneFrames.js) and the Colour panel.
 *
 * Stored on appState.videoTransform, so it rides with Undo, the project, the
 * render cache and the export:
 *
 *   grade                 the whole video's grade (V2.9.33), used while it has
 *                         no colour keyframes
 *   keyframes[].values.grade
 *                         COLOUR KEYFRAMES: a whole grade held by one of the
 *                         video's own keyframes (shared/keyframes.js), in
 *                         timeline time, so its diamond, moving, deleting and
 *                         curve are the Video chip's own. Between two, the
 *                         picture flows from one grade to the next.
 *   gradeParts[segmentId] A PART'S OWN grade: that piece of the picture
 *                         (timelineMap.js segment) wears it whatever the whole
 *                         video does.
 *
 * The flow between two keyframes MIXES the two grades' pictures (each grade
 * baked into its own table): the preview mixes two tables in its shader, the
 * export blends two lut3d streams by the same amount, so both agree. A grade
 * is not a list of numbers that can be eased one by one (a LUT, a curve), and
 * mixing pictures is what a dissolve between two looks shows anyway.
 */
import { getPropertyTrack } from './keyframes.js';
import { applyEasing } from './motion/easing.js';
import { normalizeGrade, isNeutralGrade, defaultGrade, applyGradeToPixels, WHEELS, CURVE_CHANNELS, HSL_RANGES } from './grade.js';

export const GRADE_PROPERTY = 'grade';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** The colour keyframes, in time order: [{ t, grade, easing }]. */
export function gradeKeysOf(videoTransform) {
  return getPropertyTrack(videoTransform?.keyframes, GRADE_PROPERTY)
    .filter((k) => isPlainObject(k.v))
    .map((k) => ({ t: k.t, grade: k.v, easing: k.e }));
}

export const hasGradeKeys = (videoTransform) => gradeKeysOf(videoTransform).length > 0;

/** The parts' own grades as stored ({ id: grade }), damaged entries dropped. */
export function normalizeGradeParts(raw) {
  if (!isPlainObject(raw)) return null;
  const out = {};
  Object.entries(raw).forEach(([id, grade]) => { if (id && isPlainObject(grade)) out[id] = normalizeGrade(grade); });
  return Object.keys(out).length ? out : null;
}

/**
 * Where the parts with their own grade are on the timeline: [{ id, start, end,
 * grade }], from the picture's pieces (resolved segments with timelineStart
 * and timelineEnd). A part whose piece is gone is simply not shown.
 */
export function partGradeSpans(videoTransform, segments) {
  const parts = videoTransform?.gradeParts;
  if (!isPlainObject(parts) || !Array.isArray(segments)) return [];
  return segments
    .filter((s) => s && isPlainObject(parts[s.id]) && s.timelineEnd > s.timelineStart)
    .map((s) => ({ id: s.id, start: s.timelineStart, end: s.timelineEnd, grade: parts[s.id] }));
}

/** The part at timeline time `t`, if it has its own grade. */
export function partAt(spans, t) {
  return spans.find((s) => t >= s.start && t < s.end) || null;
}

/**
 * THE WHOLE VIDEO'S colour at timeline time `t`: { a, b, mix } — the picture
 * is `a`'s grade, mixed `mix` (0..1) of the way to `b`'s. `b` is null when
 * nothing is flowing. A grade of null is "as shot".
 */
export function wholeGradeStateAt(videoTransform, t) {
  const keys = gradeKeysOf(videoTransform);
  if (!keys.length) return { a: videoTransform?.grade || null, b: null, mix: 0 };
  if (keys.length === 1 || t <= keys[0].t) return { a: keys[0].grade, b: null, mix: 0 };
  const last = keys[keys.length - 1];
  if (t >= last.t) return { a: last.grade, b: null, mix: 0 };
  for (let i = 0; i < keys.length - 1; i++) {
    const from = keys[i];
    const to = keys[i + 1];
    if (t >= from.t && t < to.t) {
      const span = to.t - from.t;
      // The curve into a keyframe is that keyframe's own (as every other keyframe).
      const mix = clamp01(applyEasing(span > 0 ? (t - from.t) / span : 1, to.easing));
      if (mix <= 0) return { a: from.grade, b: null, mix: 0 };
      if (mix >= 1) return { a: to.grade, b: null, mix: 0 };
      return { a: from.grade, b: to.grade, mix };
    }
  }
  return { a: last.grade, b: null, mix: 0 };
}

/** The colour at timeline time `t`, a part's own first (see wholeGradeStateAt). */
export function gradeStateAt(videoTransform, t, segments = null) {
  const part = partAt(partGradeSpans(videoTransform, segments), t);
  if (part) return { a: part.grade, b: null, mix: 0, part: part.id };
  return wholeGradeStateAt(videoTransform, t);
}

/** Whether the state changes the picture at all. */
export function gradeStateIsNeutral(state) {
  if (!state) return true;
  if (!state.b || state.mix <= 0) return isNeutralGrade(state.a);
  return isNeutralGrade(state.a) && isNeutralGrade(state.b);
}

/** Every grade the video uses anywhere, whole video, keyframes and parts. */
export function gradesInUse(videoTransform, segments = null) {
  const keys = gradeKeysOf(videoTransform);
  const whole = keys.length ? keys.map((k) => k.grade) : [videoTransform?.grade || null];
  return [...whole, ...partGradeSpans(videoTransform, segments).map((p) => p.grade)];
}

/** Whether any moment of the video is graded. */
export function isGradedAnywhere(videoTransform, segments = null) {
  return gradesInUse(videoTransform, segments).some((g) => !isNeutralGrade(g));
}

/** Whether the colour changes over time or by part (more than one grade on the timeline). */
export function hasGradeTimeline(videoTransform, segments = null) {
  return hasGradeKeys(videoTransform) || partGradeSpans(videoTransform, segments).length > 0;
}

const lerp = (a, b, k) => a + (b - a) * k;

/**
 * Two grades' SETTINGS mixed `k` of the way from `a` to `b`: where an edit
 * starts when it is made between two keyframes (a new keyframe there begins
 * from what is seen). Numbers ease; a curve eases point by point when both
 * have the same points, else holds; the LUT and the look name hold to the
 * nearer side.
 */
export function mixGradeParams(a, b, k) {
  const A = normalizeGrade(a || defaultGrade());
  const B = normalizeGrade(b || defaultGrade());
  const t = clamp01(k);
  const near = t < 0.5 ? A : B;
  const out = structuredClone(near);
  out.amount = lerp(A.amount, B.amount, t);
  Object.keys(A.basic).forEach((f) => { out.basic[f] = lerp(A.basic[f], B.basic[f], t); });
  WHEELS.forEach((w) => {
    Object.keys(A.wheels[w]).forEach((f) => { out.wheels[w][f] = lerp(A.wheels[w][f], B.wheels[w][f], t); });
  });
  CURVE_CHANNELS.forEach((c) => {
    const pa = A.curves[c]; const pb = B.curves[c];
    if (pa.length === pb.length) out.curves[c] = pa.map((p, i) => [lerp(p[0], pb[i][0], t), lerp(p[1], pb[i][1], t)]);
  });
  HSL_RANGES.forEach((r) => {
    Object.keys(A.hsl[r]).forEach((f) => { out.hsl[r][f] = lerp(A.hsl[r][f], B.hsl[r][f], t); });
  });
  return normalizeGrade(out);
}

/** The settings seen at `t` (a keyframe's own, or two mixed): what the controls show. */
export function gradeParamsAt(videoTransform, t) {
  const s = wholeGradeStateAt(videoTransform, t);
  return s.b ? mixGradeParams(s.a, s.b, s.mix) : normalizeGrade(s.a || defaultGrade());
}

/** `data` (RGBA bytes) in the state's colour: the two grades' pictures mixed. */
export function applyGradeStateToPixels(data, state) {
  if (gradeStateIsNeutral(state)) return data;
  if (!state.b || state.mix <= 0) return applyGradeToPixels(data, state.a);
  const other = applyGradeToPixels(new Uint8ClampedArray(data), state.b);
  if (!isNeutralGrade(state.a)) applyGradeToPixels(data, state.a);
  const m = state.mix;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i] + (other[i] - data[i]) * m;
    data[i + 1] = data[i + 1] + (other[i + 1] - data[i + 1]) * m;
    data[i + 2] = data[i + 2] + (other[i + 2] - data[i + 2]) * m;
  }
  return data;
}

/** The transform with part `toId` wearing part `fromId`'s own grade (a split's new half), or null when there is none. */
export function copyPartGrade(videoTransform, fromId, toId) {
  const grade = videoTransform?.gradeParts?.[fromId];
  if (!grade || !toId) return null;
  return { ...videoTransform, gradeParts: { ...videoTransform.gradeParts, [toId]: grade } };
}

/** The transform with no colour keyframes (their other values stay). */
export function withoutGradeKeyframes(videoTransform) {
  const next = { ...(videoTransform || {}) };
  if (!Array.isArray(next.keyframes)) return next;
  const keyframes = next.keyframes
    .map((k) => {
      if (!k?.values?.[GRADE_PROPERTY]) return k;
      const values = { ...k.values };
      delete values[GRADE_PROPERTY];
      return Object.keys(values).length ? { ...k, values } : null;
    })
    .filter(Boolean);
  if (keyframes.length) next.keyframes = keyframes; else delete next.keyframes;
  return next;
}
