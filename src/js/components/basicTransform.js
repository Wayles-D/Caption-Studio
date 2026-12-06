/**
 * THE BASIC CARD's targets (V2.9.24, src/components/BasicCard.jsx). EVERY
 * visual object is moved, sized, turned and faded through the one card; each
 * object says here WHICH of those apply to it and how they are read and
 * written — so a picture shows Size, a shape Width and Height, a word no
 * position, and nothing is ever offered twice. A target is:
 *
 *   { key, fields: [{ key, label, id, min, max, step, format }],
 *     get(field), set(field, value, options), keyed() }
 *
 * Each write goes through that object's own write path, so on an object with
 * keyframes a change becomes a keyframe at the playhead (as everywhere else)
 * and Undo works as it always has. Opacity is the WHOLE object's — letters,
 * outline, box and shadow together — not a text colour's own alpha.
 */
import { appState, updateState, asOneUndo } from '../state.js';
import { addOrUpdateKeyframeAtPlayhead } from './keyframeEngine.js';
import { captionOverrideKey } from '../../../shared/captionTransform.js';
import { layerAtTime } from '../../../shared/layerKeyframes.js';
import { getTimelineTime, seekTimeline } from '../timelineClock.js';
import { writeCaptionFields, captionValueNow, getCurrentValueForProperty, setPropertyValueForCurrentSelection } from './canvasTransform.js';
import { getCurrentTextElementValue, setTextElementValue, getTextElement, updateTextElement } from './textElements.js';
import { getCurrentVideoValue, setVideoValue, getVideoFades, setVideoFades } from './videoTransform.js';
import { getImageLayer, patchImageLayer, updateImageLayer } from './imageLayers.js';
import { getShapeLayer, patchShapeLayer, updateShapeLayer } from './shapeLayers.js';
import { getGraphicLayer, patchGraphicLayer, updateGraphicLayer } from './graphicLayers.js';
import { ADJUST_FIELDS, ADJUST_LABELS, normalizeAdjust, normalizeFade } from '../../../shared/adjust.js';

const pct = (v) => `${Math.round(v * 10) / 10}%`;
const times = (v) => `${Math.round(v * 100)}%`;
const deg = (v) => `${Math.round(v)}°`;

/** The usual fields, with the ids each panel's controls have always had. */
const field = {
  x: (id, [min, max] = [0, 100]) => ({ key: 'positionX', label: 'Position X', id, min, max, step: 0.5, format: pct }),
  y: (id, [min, max] = [0, 100]) => ({ key: 'positionY', label: 'Position Y', id, min, max, step: 0.5, format: pct }),
  scale: (id, max = 5) => ({ key: 'scale', label: 'Scale', id, min: 0.1, max, step: 0.01, format: times }),
  rotation: (id) => ({ key: 'rotation', label: 'Rotation', id, min: -180, max: 180, step: 1, format: deg }),
  opacity: (id) => ({ key: 'opacity', label: 'Opacity', id, min: 0, max: 100, step: 1, format: (v) => `${Math.round(v)}%` }),
  // Wider or narrower without getting taller (shared/captionGraphics.js clampStretch).
  stretch: (id) => ({ key: 'stretch', label: 'Stretch', id, min: 0.3, max: 4, step: 0.01, format: times })
};

const CAPTION_FIELD = { positionX: 'customPosX', positionY: 'customPosY', rotation: 'rotation', scale: 'captionScaleMultiplier', opacity: 'opacity', stretch: 'textStretch' };
const CAPTION_DEFAULTS = { positionX: 50, positionY: 50, scale: 1, rotation: 0, opacity: 100, stretch: 1 };

// A FLICKER the way editors make one by hand: opacity keyframes in pairs a
// frame apart, so it snaps off and on (a bad neon, a glitch). [frame, opacity].
const FRAME = 1 / 30;
const FLICKER = [[0, 100], [1, 15], [3, 15], [4, 100], [6, 100], [7, 5], [8, 5], [9, 100], [12, 100], [13, 35], [14, 35], [15, 100]];

/**
 * Writes a flicker as ordinary opacity keyframes from the playhead (about half
 * a second) on the SELECTED object — the one the timeline's Keyframe button
 * works on, which is the one this card shows. One Undo; every keyframe can
 * then be moved or deleted like any other. The playhead comes back.
 */
export function flickerFromPlayhead(target) {
  const t0 = getTimelineTime();
  asOneUndo(() => {
    FLICKER.forEach(([frame, opacity]) => {
      seekTimeline(t0 + frame * FRAME);
      addOrUpdateKeyframeAtPlayhead();
      target.set('opacity', opacity, { recordHistory: true });
    });
  });
  seekTimeline(t0);
}

/** One caption (eventId), or — with no eventId — every caption. */
export function captionBasicTarget(eventId) {
  const fields = [field.x('caption-positionX'), field.y('caption-positionY'), field.scale('caption-scale'), field.rotation('caption-rotation'), field.opacity('caption-opacity')];
  if (eventId) {
    const entry = () => appState.captionTransforms?.[captionOverrideKey(eventId)] || {};
    return {
      key: `caption:${eventId}`,
      // One caption can be stretched too (its side handles do the same).
      fields: [...fields.slice(0, 3), field.stretch('caption-stretch'), ...fields.slice(3)],
      flicker: true,
      get: (p) => captionValueNow(eventId, p) ?? CAPTION_DEFAULTS[p],
      set: (p, v, options) => writeCaptionFields(eventId, { [CAPTION_FIELD[p]]: v }, options),
      keyed: () => !!entry().keyframes?.length
    };
  }
  // EVERY caption: the style's own position and rotation, and the base
  // opacity and size each caption's own multiplies (shared/captionTransform.js).
  const GLOBAL = {
    positionX: () => (appState.position === 'manual' ? appState.customPosX : 50),
    positionY: () => (appState.position === 'manual' ? appState.customPosY : 85),
    rotation: () => appState.rotation ?? 0,
    scale: () => appState.captionScale ?? 1,
    opacity: () => appState.captionOpacity ?? 100
  };
  return {
    key: 'caption:all',
    fields,
    get: (p) => GLOBAL[p](),
    set: (p, v, options) => {
      if (p === 'positionX' || p === 'positionY') {
        updateState({ position: 'manual', customPosX: p === 'positionX' ? v : GLOBAL.positionX(), customPosY: p === 'positionY' ? v : GLOBAL.positionY() }, options);
      } else if (p === 'rotation') updateState({ rotation: v }, options);
      else if (p === 'scale') updateState({ captionScale: v }, options);
      else updateState({ captionOpacity: v }, options);
    },
    keyed: () => false
  };
}

/** The word (or words) selected in a caption. It moves by dragging on the video, so no position here. */
export function wordBasicTarget() {
  return {
    key: 'word',
    flicker: true,
    fields: [field.scale('word-scale'), field.rotation('word-rotation'), field.opacity('word-opacity')],
    get: (p) => getCurrentValueForProperty(p) ?? CAPTION_DEFAULTS[p],
    // Each step its own history entry; the card folds a drag into one Undo.
    set: (p, v) => setPropertyValueForCurrentSelection(p, v),
    keyed: () => false
  };
}

/** A text element (overlay, manual caption, scene card) — the selected one. */
export function textBasicTarget(id) {
  return {
    key: `text:${id}`,
    flicker: true,
    fields: [field.x('textel-pos-x'), field.y('textel-pos-y'), field.scale('textel-scale'), field.stretch('textel-stretch'), field.rotation('textel-rotation'), field.opacity('textel-opacity')],
    get: (p) => getCurrentTextElementValue(p, id) ?? CAPTION_DEFAULTS[p],
    set: (p, v, options) => setTextElementValue(p, v, options),
    keyed: () => !!getTextElement(id)?.keyframes?.length
  };
}

/** The video itself, placed on the canvas. */
export function videoBasicTarget() {
  return {
    key: 'video',
    fields: [field.x('video-x', [-100, 100]), field.y('video-y', [-100, 100]), field.scale('video-scale', 3), field.rotation('video-rotation'), field.opacity('video-opacity')],
    get: (p) => getCurrentVideoValue(p) ?? (p === 'positionX' || p === 'positionY' ? 0 : CAPTION_DEFAULTS[p]),
    set: (p, v, options) => setVideoValue(p, v, options),
    keyed: () => !!appState.videoTransform?.keyframes?.length
  };
}

/** A picture or a shape layer: its transform at the playhead, written through its own patch. */
function layerTarget(kind, id, get, patch, extra) {
  const T = { positionX: 'x', positionY: 'y', scale: 'scale', rotation: 'rotation', opacity: 'opacity', width: 'width', height: 'height' };
  const shown = () => { const layer = get(id); return layer ? layerAtTime(layer, getTimelineTime()) : null; };
  return {
    key: `${kind}:${id}`,
    fields: extra,
    flicker: true,
    get: (p) => shown()?.transform?.[T[p]] ?? CAPTION_DEFAULTS[p] ?? 0,
    set: (p, v, options) => patch(id, 'transform', { [T[p]]: v }, options),
    keyed: () => !!get(id)?.keyframes?.length
  };
}

export function imageBasicTarget(id) {
  return layerTarget('image', id, getImageLayer, patchImageLayer, [
    field.x('img-x'), field.y('img-y'),
    { key: 'width', label: 'Size', id: 'img-width', min: 5, max: 150, step: 1, format: pct },
    field.scale('img-scale'), field.rotation('img-rotation'), field.opacity('img-opacity')
  ]);
}

export function shapeBasicTarget(id, { kind } = {}) {
  const line = kind === 'line';
  return layerTarget('shape', id, getShapeLayer, patchShapeLayer, [
    field.x('shape-x'), field.y('shape-y'),
    { key: 'width', label: line ? 'Length' : 'Width', id: 'shape-width', min: 1, max: 150, step: 0.5, format: pct },
    { key: 'height', label: line ? 'Thickness' : 'Height', id: 'shape-height', min: 0.5, max: 150, step: 0.5, format: pct },
    field.scale('shape-scale'), field.rotation('shape-rotation'), field.opacity('shape-opacity')
  ]);
}

/** A graphic (V2.9.29): its place, size (scale), turn and opacity — keyframed as a shape's. */
export function graphicBasicTarget(id) {
  return layerTarget('graphic', id, getGraphicLayer, patchGraphicLayer, [
    field.x('gfx-x'), field.y('gfx-y'), field.scale('gfx-scale'), field.rotation('gfx-rotation'), field.opacity('gfx-opacity')
  ]);
}

// --- ADJUST (V2.9.27, shared/adjust.js) --------------------------------------
// The video's and a picture's colour, on the same card (BasicCard titled
// "Adjust"): each value keyframes like any other once the object is keyed.

const signed = (v) => { const n = Math.round(v); return n > 0 ? `+${n}` : String(n); };
const adjustFields = (prefix) => ADJUST_FIELDS.map((f) => ({ key: f, label: ADJUST_LABELS[f], id: `${prefix}-${f}`, min: -100, max: 100, step: 1, format: signed }));

export function videoAdjustTarget() {
  return {
    key: 'video-adjust',
    fields: adjustFields('video'),
    get: (p) => getCurrentVideoValue(p) ?? 0,
    set: (p, v, options) => setVideoValue(p, v, options),
    keyed: () => !!appState.videoTransform?.keyframes?.length
  };
}

export function imageAdjustTarget(id) {
  const shown = () => { const layer = getImageLayer(id); return layer ? layerAtTime(layer, getTimelineTime()) : null; };
  return {
    key: `image-adjust:${id}`,
    fields: adjustFields('img'),
    get: (p) => shown()?.adjust?.[p] ?? 0,
    // Through the picture's own update, so a keyed picture keys its colour at the playhead.
    set: (p, v, options) => updateImageLayer(id, { adjust: { ...normalizeAdjust(getImageLayer(id)?.adjust), [p]: v } }, options),
    keyed: () => !!getImageLayer(id)?.keyframes?.length
  };
}

/** A picture's colour back to as shot: its values and its colour keyframes. One Undo. */
export function resetImageAdjust(id) {
  const layer = getImageLayer(id);
  if (!layer) return;
  const keyframes = (layer.keyframes || [])
    .map((k) => ({ ...k, values: Object.fromEntries(Object.entries(k.values || {}).filter(([p]) => !ADJUST_FIELDS.includes(p))) }))
    .filter((k) => Object.keys(k.values).length);
  updateImageLayer(id, { adjust: undefined, keyframes });
}

// --- FADES (V2.9.27) -----------------------------------------------------------
// A fade in and a fade out on every object, as one shared card (FadesCard):
// each target reads { fadeIn, fadeOut } (seconds) and writes either.

export function videoFadesTarget() {
  return { key: 'video-fades', get: getVideoFades, set: (fields, options) => setVideoFades(fields, options) };
}

export function layerFadesTarget(kind, id) {
  const get = kind === 'image' ? getImageLayer : kind === 'graphic' ? getGraphicLayer : getShapeLayer;
  const update = kind === 'image' ? updateImageLayer : kind === 'graphic' ? updateGraphicLayer : updateShapeLayer;
  return {
    key: `${kind}-fades:${id}`,
    get: () => ({ fadeIn: normalizeFade(get(id)?.fadeIn), fadeOut: normalizeFade(get(id)?.fadeOut) }),
    // `keyframes` passed as they are, so a fade length never becomes a keyframe.
    set: (fields, options) => update(id, { ...fields, keyframes: get(id)?.keyframes }, options)
  };
}

export function textFadesTarget(id) {
  return {
    key: `text-fades:${id}`,
    get: () => ({ fadeIn: normalizeFade(getTextElement(id)?.fadeIn), fadeOut: normalizeFade(getTextElement(id)?.fadeOut) }),
    set: (fields, options) => updateTextElement(id, fields, options)
  };
}

/** One caption's fades (its own replace every caption's), or — with no eventId — every caption's. */
export function captionFadesTarget(eventId) {
  if (eventId) {
    const own = () => appState.captionTransforms?.[captionOverrideKey(eventId)] || {};
    return {
      key: `caption-fades:${eventId}`,
      get: () => ({ fadeIn: normalizeFade(own().fadeIn ?? appState.captionFadeIn), fadeOut: normalizeFade(own().fadeOut ?? appState.captionFadeOut) }),
      set: (fields, options) => writeCaptionFields(eventId, fields, options)
    };
  }
  return {
    key: 'caption-fades:all',
    get: () => ({ fadeIn: normalizeFade(appState.captionFadeIn), fadeOut: normalizeFade(appState.captionFadeOut) }),
    set: (fields, options) => updateState(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k === 'fadeIn' ? 'captionFadeIn' : 'captionFadeOut', v])), options)
  };
}
