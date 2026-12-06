/**
 * KEYFRAMES ON IMAGES AND SHAPES (V2.9.0) — the same engine and the same ◆
 * as captions and text (shared/keyframes.js), on a picture or a shape.
 *
 * TIME IS THE OBJECT'S OWN: a keyframe's `t` is seconds from the layer's
 * start, not a moment on the timeline. Moving the clip, or a cut earlier in
 * the video moving it (a ripple), therefore takes its animation along with
 * nothing to update. Two edits do change where its start is — trimming the
 * start and splitting — and both keep every keyframe where it was on the
 * timeline (shiftForNewStart).
 *
 * What can be keyframed (each maps to one field of the layer):
 *   both    position X/Y, width, scale, rotation, opacity, border width and
 *           colour, corner roundness, shadow blur, opacity and colour
 *   shapes  height (a shape stretches; a picture keeps its proportions),
 *           fill colour, icon colour
 *
 * The preview and the exporter both draw a layer through layerAtTime, so a
 * keyframed layer looks the same in both.
 */
import {
  evaluatePropertyAtTime, upsertKeyframeEntry, normalizeKeyframeList, getPropertyTrack,
  getInterpolatedKeyframeTimeRange, shiftKeyframeTimes
} from './keyframes.js';

/** Each keyframable property: where it lives on the layer, and the range it is held to. */
export const LAYER_PROPERTY_FIELDS = {
  positionX: { path: ['transform', 'x'], label: 'Position X' },
  positionY: { path: ['transform', 'y'], label: 'Position Y' },
  width: { path: ['transform', 'width'], label: 'Width', min: 0.5, max: 400 },
  height: { path: ['transform', 'height'], label: 'Height', min: 0.2, max: 400, shapesOnly: true },
  scale: { path: ['transform', 'scale'], label: 'Scale', min: 0.05, max: 20 },
  rotation: { path: ['transform', 'rotation'], label: 'Rotation' },
  opacity: { path: ['transform', 'opacity'], label: 'Opacity', min: 0, max: 100 },
  fillColor: { path: ['appearance', 'fill', 'color'], label: 'Fill colour', shapesOnly: true },
  iconColor: { path: ['appearance', 'fill', 'iconColor'], label: 'Icon colour', shapesOnly: true },
  borderWidth: { path: ['appearance', 'border', 'width'], label: 'Border width', min: 0, max: 60 },
  borderColor: { path: ['appearance', 'border', 'color'], label: 'Border colour' },
  cornerRadius: { path: ['appearance', 'cornerRadius'], label: 'Corners', min: 0, max: 50 },
  shadowBlur: { path: ['appearance', 'shadow', 'blur'], label: 'Shadow blur', min: 0, max: 100 },
  shadowOpacity: { path: ['appearance', 'shadow', 'opacity'], label: 'Shadow opacity', min: 0, max: 100 },
  shadowColor: { path: ['appearance', 'shadow', 'color'], label: 'Shadow colour' },
  // A picture inside a shape (V2.9.18): a slow push-in or pan inside a circle.
  pictureZoom: { path: ['appearance', 'fill', 'zoom'], label: 'Picture zoom', min: 1, max: 5, shapesOnly: true },
  picturePanX: { path: ['appearance', 'fill', 'panX'], label: 'Picture left / right', min: -100, max: 100, shapesOnly: true },
  picturePanY: { path: ['appearance', 'fill', 'panY'], label: 'Picture up / down', min: -100, max: 100, shapesOnly: true },
  pictureRotation: { path: ['appearance', 'fill', 'rotation'], label: 'Picture turn', min: -180, max: 180, shapesOnly: true },
  // A picture's colour (V2.9.27, shared/adjust.js).
  brightness: { path: ['adjust', 'brightness'], label: 'Brightness', min: -100, max: 100, imagesOnly: true },
  contrast: { path: ['adjust', 'contrast'], label: 'Contrast', min: -100, max: 100, imagesOnly: true },
  saturation: { path: ['adjust', 'saturation'], label: 'Saturation', min: -100, max: 100, imagesOnly: true },
  warmth: { path: ['adjust', 'warmth'], label: 'Warmth', min: -100, max: 100, imagesOnly: true }
};

/** The properties a layer of this type can keyframe. */
export function layerKeyframeProperties(type) {
  // A graphic (V2.9.29): its place, size, turn and opacity — its look is its template's.
  if (type === 'graphic') return ['positionX', 'positionY', 'scale', 'rotation', 'opacity'];
  return Object.keys(LAYER_PROPERTY_FIELDS).filter((p) => (type === 'shape' ? !LAYER_PROPERTY_FIELDS[p].imagesOnly : !LAYER_PROPERTY_FIELDS[p].shapesOnly));
}

/** The properties the ◆ button captures — its whole look at that moment, minus what it does not use. */
function snapshotProperties(layer, type) {
  return layerKeyframeProperties(type).filter((p) => {
    if (p === 'iconColor') return layer?.appearance?.fill?.kind === 'icon';
    if (p.startsWith('picture')) return layer?.appearance?.fill?.kind === 'image';
    return readLayerValue(layer, p) !== undefined;
  });
}

export function readLayerValue(layer, property) {
  const field = LAYER_PROPERTY_FIELDS[property];
  if (!field || !layer) return undefined;
  return field.path.reduce((o, k) => (o == null ? undefined : o[k]), layer);
}

/** A copy of `layer` with one field set — copying only the objects on the way to it. */
export function writeLayerValue(layer, property, value) {
  const { path, min, max } = LAYER_PROPERTY_FIELDS[property];
  const v = typeof value === 'number' && (min != null || max != null) ? Math.max(min ?? -Infinity, Math.min(max ?? Infinity, value)) : value;
  const set = (obj, i) => ({ ...(obj || {}), [path[i]]: i === path.length - 1 ? v : set(obj?.[path[i]], i + 1) });
  return set(layer, 0);
}

export const hasLayerKeyframes = (layer) => Array.isArray(layer?.keyframes) && layer.keyframes.length > 0;

/** A layer's keyframes, made safe on load (shared/keyframes.js's normalizeKeyframeList); absent when it has none. */
export function layerKeyframesField(raw) {
  const { list } = normalizeKeyframeList(raw);
  return Array.isArray(list) && list.length ? { keyframes: list } : {};
}

/** Where its own clock is at timeline time `time`. */
export const localTime = (layer, time) => time - (Number(layer?.start) || 0);

/**
 * The layer as it looks at timeline `time`: every keyframed property at its
 * value then, everything else as it is. The SAME object back when it has no
 * keyframes, so a layer that never used them draws exactly as before.
 */
export function layerAtTime(layer, time) {
  if (!hasLayerKeyframes(layer) || !Number.isFinite(time)) return layer;
  const t = localTime(layer, time);
  let out = layer;
  for (const property of Object.keys(LAYER_PROPERTY_FIELDS)) {
    const value = evaluatePropertyAtTime(layer.keyframes, property, t);
    if (value !== undefined) out = writeLayerValue(out, property, value);
  }
  return out;
}

/** The ◆ button: one keyframe at the playhead holding everything the layer looks like right now. */
export function keyframeLayerNow(layer, type, time) {
  const shown = layerAtTime(layer, time);
  const values = {};
  snapshotProperties(shown, type).forEach((p) => { values[p] = readLayerValue(shown, p); });
  return upsertKeyframeEntry(layer.keyframes, localTime(layer, time), values);
}

/**
 * AN EDIT TO A KEYFRAMED LAYER becomes a keyframe at the playhead: `next` is
 * the layer as the edit would leave it; each keyframable value it changes is
 * written into a keyframe at the playhead instead, and the layer's own
 * (resting) value stays as it was — so changing a value at 2s animates to it
 * rather than repainting the whole clip. A layer without keyframes is not
 * animated, so an edit just changes it (the ◆ switches animation on).
 */
export function routeLayerEdit(before, next, time) {
  if (!hasLayerKeyframes(before) || !next) return next;
  const shown = layerAtTime(before, time);
  const changed = {};
  for (const property of Object.keys(LAYER_PROPERTY_FIELDS)) {
    const now = readLayerValue(next, property);
    // Compared with what is DRAWN at the playhead, and with the stored value:
    // a slider showing the animated value, or a drag starting from where the
    // layer is drawn, both arrive as "this value now".
    if (now !== undefined && now !== readLayerValue(before, property) && now !== readLayerValue(shown, property)) changed[property] = now;
  }
  if (!Object.keys(changed).length) return next;
  let out = next;
  Object.keys(changed).forEach((p) => { out = writeLayerValue(out, p, readLayerValue(before, p)); });
  return { ...out, keyframes: upsertKeyframeEntry(before.keyframes, localTime(before, time), changed) };
}

/**
 * Its start moves (trimming the start, or the later half of a split) but its
 * keyframes must stay where they are on the timeline: shift them back by the
 * same amount. Keyframes that end up before the new start are kept (they
 * shape the animation into the first frame) — the evaluator holds/interpolates
 * across them as before.
 */
export function shiftForNewStart(layer, newStart) {
  if (!hasLayerKeyframes(layer)) return {};
  const delta = (Number(layer.start) || 0) - newStart;
  return delta ? { keyframes: shiftKeyframeTimes(layer.keyframes, delta) } : {};
}

/** Where its keyframes MOVE it, in timeline time — what the exporter samples frame by frame. */
export function layerKeyframeSpans(layer) {
  const range = hasLayerKeyframes(layer) ? getInterpolatedKeyframeTimeRange(layer) : null;
  if (!range) return [];
  const start = Math.max(layer.start, layer.start + range.min);
  const end = Math.min(layer.end, layer.start + range.max);
  return end > start ? [{ start, end }] : [];
}

/** Whether `property` is keyframed on this layer (the panels mark it). */
export const isLayerPropertyKeyframed = (layer, property) => getPropertyTrack(layer?.keyframes, property).length > 0;
