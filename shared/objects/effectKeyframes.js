/**
 * KEYFRAMES ON OBJECT EFFECTS (V2.9.1) — an outline that thickens, a glow
 * that swells, a spotlight that tightens, a blur that clears, all with the
 * shared engine (shared/keyframes.js) and the same ◆ as everything else.
 *
 * Like images, shapes and sounds, a keyframe's `t` counts from the effect's
 * own start, so moving the effect takes its animation along (and
 * shiftForNewStart, shared/layerKeyframes.js, keeps it in place through a
 * trim of its start or a split — it works on anything with a start and
 * keyframes).
 *
 * Applied once, in resolveObjectEffects (./effects.js), which both the
 * preview and the exporter call. A keyframed BLUR's strength is held to steps
 * of 0.1: the export blurs with one ffmpeg pass per distinct strength, so a
 * smooth strength would mean a pass per frame; eleven steps keep it to at
 * most eleven, and the preview uses the same steps so the two match.
 */
import { evaluatePropertyAtTime, upsertKeyframeEntry, normalizeKeyframeList } from '../keyframes.js';

/** Each keyframable property: the appearance field it drives. */
export const EFFECT_PROPERTY_FIELDS = {
  opacity: 'opacity',
  thickness: 'thickness',
  intensity: 'intensity',
  radius: 'radius',
  strength: 'strength',
  feather: 'feather',
  padding: 'padding',
  cornerRadius: 'cornerRadius',
  effectColor: 'color'
};

/** The ranges the appearance fields are held to (./effects.js's RANGES). */
const RANGES = {
  thickness: [1, 40], opacity: [0, 1], padding: [0, 1], cornerRadius: [0, 0.5],
  intensity: [0, 1], radius: [2, 120], strength: [0, 1], feather: [0, 200]
};

export const BLUR_STRENGTH_STEP = 0.1;
export const stepBlurStrength = (s) => Math.round(s / BLUR_STRENGTH_STEP) * BLUR_STRENGTH_STEP;

export const hasEffectKeyframes = (effect) => Array.isArray(effect?.keyframes) && effect.keyframes.length > 0;

/**
 * A FLICKER's keyframes are hard steps (V2.9.37): a value holds, then
 * switches outright at the next keyframe — a light snapping on and off.
 */
export const FLICKER_KEYFRAME_EASING = 'steps(1)';

/** The easing a new keyframe on this effect gets: a flicker's steps, otherwise the usual. */
export const keyframeEasingFor = (effect) => (effect?.type === 'flicker' ? FLICKER_KEYFRAME_EASING : undefined);

/** The properties this effect actually has (a blur has no colour, a flicker no strength). */
export function effectKeyframeProperties(effect) {
  return Object.keys(EFFECT_PROPERTY_FIELDS).filter((p) => effect?.appearance?.[EFFECT_PROPERTY_FIELDS[p]] !== undefined);
}

export function readEffectValue(effect, property) {
  return effect?.appearance?.[EFFECT_PROPERTY_FIELDS[property]];
}

/** A copy with one appearance value set (held to its range). */
export function writeEffectValue(effect, property, value) {
  const field = EFFECT_PROPERTY_FIELDS[property];
  const range = RANGES[field];
  const v = typeof value === 'number' && range ? Math.max(range[0], Math.min(range[1], value)) : value;
  return { ...effect, appearance: { ...effect.appearance, [field]: v } };
}

/** Its keyframes made safe on load; absent when it has none. */
export function effectKeyframesField(raw) {
  const { list } = normalizeKeyframeList(raw);
  return Array.isArray(list) && list.length ? { keyframes: list } : {};
}

/** The effect as it looks at timeline `time`. The same object back when it has no keyframes. */
export function effectAtTime(effect, time) {
  if (!hasEffectKeyframes(effect) || !Number.isFinite(time)) return effect;
  const t = time - effect.start;
  let out = effect;
  for (const property of effectKeyframeProperties(effect)) {
    let value = evaluatePropertyAtTime(effect.keyframes, property, t);
    if (value === undefined) continue;
    if (property === 'strength' && effect.type === 'blur') value = stepBlurStrength(value);
    out = writeEffectValue(out, property, value);
  }
  return out;
}

/** ◆ — a keyframe at the playhead holding how the effect looks now. */
export function keyframeEffectNow(effect, time) {
  const shown = effectAtTime(effect, time);
  const values = {};
  effectKeyframeProperties(shown).forEach((p) => { values[p] = readEffectValue(shown, p); });
  return upsertKeyframeEntry(effect.keyframes, time - effect.start, values, keyframeEasingFor(effect));
}

/** An edit to a keyframed effect's look becomes a keyframe at the playhead; its resting look stays. */
export function routeEffectEdit(before, next, time) {
  if (!hasEffectKeyframes(before) || !next || next.type !== before.type) return next;
  const shown = effectAtTime(before, time);
  const changed = {};
  for (const property of effectKeyframeProperties(before)) {
    const now = readEffectValue(next, property);
    if (now !== undefined && now !== readEffectValue(before, property) && now !== readEffectValue(shown, property)) changed[property] = now;
  }
  if (!Object.keys(changed).length) return next;
  let out = next;
  Object.keys(changed).forEach((p) => { out = writeEffectValue(out, p, readEffectValue(before, p)); });
  return { ...out, keyframes: upsertKeyframeEntry(before.keyframes, time - before.start, changed, keyframeEasingFor(before)) };
}

/** Every blur strength a keyframed blur reaches (stepped) — one export pass each. */
export function blurStrengthsOf(effect) {
  const values = [effect.appearance?.strength ?? 0.5];
  (effect.keyframes || []).forEach((k) => { if (Number.isFinite(k?.values?.strength)) values.push(k.values.strength); });
  const lo = stepBlurStrength(Math.min(...values));
  const hi = stepBlurStrength(Math.max(...values));
  const out = [];
  for (let s = lo; s <= hi + 1e-9; s += BLUR_STRENGTH_STEP) out.push(Math.round(s * 10) / 10);
  return out;
}
