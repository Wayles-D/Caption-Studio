/**
 * DUPLICATE, COPY EDITS, PASTE EDITS (V2.9.25) — for EVERY object, from one
 * table. Each kind (a picture, a shape, a text or scene, a caption, a list
 * card, a sound or music clip, an effect on a detected object) says here how
 * it is found, how it is copied, and which GROUPS of edits it has — and how
 * each group is read from it and written to it. Duplicate, Copy edits and
 * Paste edits exist once, on top of the table, for the timeline's buttons,
 * the keyboard and anything else; a new kind of object gets all three by
 * adding a row.
 *
 *   Duplicate     the copy is STACKED on the original: the same moment, in
 *                 the row just under it on the timeline (V2.9.27 — it used to
 *                 start where the original ended), and the same place on the
 *                 video; from there it is dragged wherever it should go. A
 *                 caption belongs to the words spoken, so its copy is a free
 *                 TEXT with the same words, look and motion.
 *   Copy edits    what was done to an object, by group (below), kept until
 *                 something else is copied.
 *   Paste edits   onto one or several objects: only the groups both share;
 *                 keyframes keep their distance from each object's START, so
 *                 a flicker 1 s in lands 1 s into every object it goes on.
 *                 Pasted keyframes replace the target's; one Undo.
 */
import { create } from 'zustand';
import { appState, updateState, asOneUndo } from '../state.js';
import { normalizeKeyframeList, shiftKeyframeTimes, KEYFRAME_PROPERTIES, TEXT_NUMBER_KEYFRAME_PROPERTIES, TEXT_STYLE_KEYFRAME_PROPERTIES, PHRASE_FIELD_TO_PROPERTY } from '../../../shared/keyframes.js';
import { TRANSFORM_3D_KEYFRAME_PROPERTIES } from '../../../shared/transform3d.js';
import { layerKeyframeProperties } from '../../../shared/layerKeyframes.js';
import { effectKeyframeProperties } from '../../../shared/objects/effectKeyframes.js';
import { normalizeObjectEffect } from '../../../shared/objects/effects.js';
import { captionOverrideKey, getWordTransformKey } from '../../../shared/captionTransform.js';
import { textElementFromCaption, shiftTextElementAnimation, normalizeTextElement } from '../../../shared/textElement.js';
import { normalizeImageLayer } from '../../../shared/imageLayer.js';
import { normalizeShapeLayer } from '../../../shared/shapeLayer.js';
import { timelineTimeAt, getTimelineTime } from '../timelineClock.js';
import { parseRef } from './objectGroups.js';
import { getSelectedRefs } from './canvasTransform.js';
import * as imageLayers from './imageLayers.js';
import * as shapeLayers from './shapeLayers.js';
import * as graphicLayers from './graphicLayers.js';
import { normalizeGraphicLayer } from '../../../shared/graphicLayer.js';
import * as textElements from './textElements.js';
import * as listCards from './listCards.js';
import * as audioTimeline from './audioTimeline.js';
import * as objectEffects from './objectEffects.js';
import { placeAboveInLayerOrder } from './layerStack.js';

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const toast = (message) => window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: message }));

// ── The groups, in the order the Paste sheet lists them ──────────────────────
export const EDIT_GROUPS = [
  { id: 'position', label: 'Position and size', hint: 'Where it sits, its scale, turn and stretch' },
  { id: 'opacity', label: 'Opacity' },
  { id: 'keyframes', label: 'Keyframes', hint: 'Its animation: flickers, moves, fades' },
  { id: 'motion', label: 'Motion', hint: 'Its way in, way out and loop' },
  { id: 'threeD', label: '3D' },
  { id: 'textLook', label: 'Text look', hint: 'Font, colours, outline, box, shadow' },
  { id: 'wordLooks', label: 'Word looks', hint: 'What each word was given, word by word' },
  { id: 'frameLook', label: 'Border, shadow and corners' },
  { id: 'fill', label: 'Fill' },
  { id: 'cardLook', label: 'Card look', hint: 'Card colour, text colour and shape' },
  { id: 'sound', label: 'Volume and fades' },
  { id: 'effectLook', label: 'Effect look' },
  { id: 'graphicLook', label: 'Graphic look', hint: 'Its colours and how it comes in and goes out' }
];

// What a text's style keeps for its place, motion or turn — never part of its "look".
const TEXT_NOT_LOOK = new Set(['position', 'customPosX', 'customPosY', 'rotation', 'captionScaleMultiplier', 'opacity', 'textStretch',
  'captionAnimationType', 'captionAnimationDuration', 'captionAnimationEasing', 'captionAnimationIntensity']);
const CAPTION_MOTION = ['animationType', 'animationDuration', 'animationEasing', 'animationIntensity', 'textMotion', 'textMotionExit', 'textMotionLoop'];
// A caption's motion fields under a text's style keys (as textElementFromCaption names them).
const TEXT_MOTION = { animationType: 'captionAnimationType', animationDuration: 'captionAnimationDuration', animationEasing: 'captionAnimationEasing', animationIntensity: 'captionAnimationIntensity' };

const WORDY = [...KEYFRAME_PROPERTIES, ...TEXT_NUMBER_KEYFRAME_PROPERTIES, ...TRANSFORM_3D_KEYFRAME_PROPERTIES];

/** Keyframes with only the properties `allowed` keeps; entries left empty go. */
function keepProperties(list, allowed) {
  const keep = new Set(allowed);
  return (list || []).map((k) => ({ ...k, values: Object.fromEntries(Object.entries(k.values || {}).filter(([p]) => keep.has(p))) }))
    .filter((k) => Object.keys(k.values).length);
}

/** Keyframes as distances from the object's start (`origin` is where its clock's zero is). */
const relative = (list, origin) => (origin ? shiftKeyframeTimes(clone(list) || [], -origin) : clone(list) || []);
const absolute = (list, origin) => normalizeKeyframeList(origin ? shiftKeyframeTimes(list, origin) : list).list;

// ── Pictures and shapes: one shape of data, one row each ─────────────────────
function layerKind(type, api, normalize, listKey) {
  const get = (id) => (appState[listKey] || []).find((l) => l.id === id) || null;
  return {
    type,
    get,
    groups: (l) => ['position', 'opacity', 'keyframes', 'motion', 'threeD', 'frameLook', ...(type === 'shape' ? ['fill'] : [])]
      .filter((g) => g !== 'keyframes' || l.keyframes?.length).filter((g) => g !== 'threeD' || l.transform3d),
    read(l) {
      const t = l.transform;
      return {
        position: { positionX: t.x, positionY: t.y, scale: t.scale, rotation: t.rotation, width: t.width, ...(type === 'shape' ? { height: t.height } : {}) },
        opacity: t.opacity,
        keyframes: clone(l.keyframes || []),
        motion: { family: 'layer', motions: clone(l.motions || []) },
        threeD: clone(l.transform3d),
        frameLook: { cornerRadius: l.appearance.cornerRadius, border: clone(l.appearance.border), shadow: clone(l.appearance.shadow) },
        ...(type === 'shape' ? { fill: clone(l.appearance.fill) } : {})
      };
    },
    accepts: (edits) => ['position', 'opacity', 'keyframes', 'threeD', 'frameLook', ...(edits.motion?.family === 'layer' ? ['motion'] : []), ...(type === 'shape' ? ['fill'] : [])],
    write(id, edits, groups) {
      const l = get(id);
      if (!l) return;
      const next = clone(l);
      const p = edits.position;
      if (groups.has('position') && p) {
        Object.assign(next.transform, { x: p.positionX ?? next.transform.x, y: p.positionY ?? next.transform.y, scale: p.scale ?? next.transform.scale, rotation: p.rotation ?? next.transform.rotation });
        if (p.width != null && edits.fromLayer) next.transform.width = p.width;
        if (p.height != null && type === 'shape' && edits.fromLayer) next.transform.height = p.height;
      }
      if (groups.has('opacity') && edits.opacity != null) next.transform.opacity = edits.opacity;
      if (groups.has('keyframes')) next.keyframes = keepProperties(edits.keyframes, [...layerKeyframeProperties(type), ...TRANSFORM_3D_KEYFRAME_PROPERTIES]);
      if (groups.has('motion') && edits.motion?.family === 'layer') next.motions = clone(edits.motion.motions);
      if (groups.has('threeD')) next.transform3d = clone(edits.threeD);
      if (groups.has('frameLook') && edits.frameLook) Object.assign(next.appearance, clone(edits.frameLook));
      if (groups.has('fill') && edits.fill) next.appearance.fill = clone(edits.fill);
      updateState({ [listKey]: (appState[listKey] || []).map((x) => (x.id === id ? normalize(next) : x)) }, { recordHistory: true });
    },
    duplicate(id, at) {
      const l = get(id);
      if (!l) return null;
      const length = l.end - l.start;
      const start = at ?? l.start;
      const delta = start - l.start;
      const copy = normalize({ ...clone(l), id: undefined, start, end: start + length, ...(Number.isFinite(l.timeOrigin) ? { timeOrigin: l.timeOrigin + delta } : {}) });
      const list = appState[listKey] || [];
      const idx = list.findIndex((x) => x.id === id);
      updateState({ [listKey]: [...list.slice(0, idx + 1), copy, ...list.slice(idx + 1)], ...placeAboveInLayerOrder(copy.id, id) }, { recordHistory: true });
      api.select(copy.id);
      return copy;
    }
  };
}

// ── Graphics (V2.9.29): their place, opacity and keyframes like any layer;
// their colours and way in / out as a "Graphic look" between graphics.
function graphicKind() {
  const listKey = 'graphicLayers';
  const get = (id) => (appState[listKey] || []).find((g) => g.id === id) || null;
  const layer = layerKind('graphic', { select: graphicLayers.selectGraphicLayer }, normalizeGraphicLayer, listKey);
  return {
    ...layer,
    groups: (g) => ['position', 'opacity', 'keyframes', 'graphicLook'].filter((x) => x !== 'keyframes' || g.keyframes?.length),
    read(g) {
      const t = g.transform;
      return {
        position: { positionX: t.x, positionY: t.y, scale: t.scale, rotation: t.rotation },
        opacity: t.opacity,
        keyframes: clone(g.keyframes || []),
        graphicLook: { style: clone(g.style), animIn: g.animIn, animOut: g.animOut, ...(g.buildFor != null ? { buildFor: g.buildFor } : {}) }
      };
    },
    accepts: () => ['position', 'opacity', 'keyframes', 'graphicLook'],
    write(id, edits, groups) {
      const g = get(id);
      if (!g) return;
      const next = clone(g);
      const p = edits.position;
      if (groups.has('position') && p) Object.assign(next.transform, { x: p.positionX ?? next.transform.x, y: p.positionY ?? next.transform.y, scale: p.scale ?? next.transform.scale, rotation: p.rotation ?? next.transform.rotation });
      if (groups.has('opacity') && edits.opacity != null) next.transform.opacity = edits.opacity;
      if (groups.has('keyframes')) next.keyframes = keepProperties(edits.keyframes, layerKeyframeProperties('graphic'));
      // The look: the colours this kind has (a pill's accent onto a tile's), and its timings.
      if (groups.has('graphicLook') && edits.graphicLook) {
        Object.keys(next.style).forEach((k) => { if (edits.graphicLook.style?.[k] != null) next.style[k] = edits.graphicLook.style[k]; });
        next.animIn = edits.graphicLook.animIn ?? next.animIn;
        next.animOut = edits.graphicLook.animOut ?? next.animOut;
        if (next.buildFor != null && edits.graphicLook.buildFor != null) next.buildFor = edits.graphicLook.buildFor;
      }
      updateState({ [listKey]: (appState[listKey] || []).map((x) => (x.id === id ? normalizeGraphicLayer(next) : x)) }, { recordHistory: true });
    }
  };
}

// ── The table ────────────────────────────────────────────────────────────────
const KINDS = {
  image: layerKind('image', { select: imageLayers.selectImageLayer }, normalizeImageLayer, 'imageLayers'),
  shape: layerKind('shape', { select: shapeLayers.selectShapeLayer }, normalizeShapeLayer, 'shapeLayers'),
  graphic: graphicKind(),

  text: {
    type: 'text',
    get: (id) => textElements.getTextElement(id),
    groups: (el) => ['position', 'opacity', 'motion', 'textLook', 'wordLooks', 'keyframes', 'threeD']
      .filter((g) => g !== 'keyframes' || el.keyframes?.length).filter((g) => g !== 'threeD' || el.transform3d)
      .filter((g) => g !== 'wordLooks' || Object.keys(el.wordTransforms || {}).length),
    read(el) {
      const s = el.style || {};
      return {
        position: { positionX: s.customPosX, positionY: s.customPosY, scale: s.captionScaleMultiplier, rotation: s.rotation, stretch: s.textStretch },
        opacity: s.opacity ?? 100,
        keyframes: relative(el.keyframes, el.start),
        motion: { family: 'text', fields: Object.fromEntries(Object.entries(TEXT_MOTION).map(([c, t]) => [c, s[t]]).filter(([, v]) => v != null)) },
        threeD: clone(el.transform3d),
        textLook: Object.fromEntries(Object.entries(s).filter(([k]) => !TEXT_NOT_LOOK.has(k))),
        wordLooks: Object.keys(el.wordTransforms || {}).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))).map((k) => clone(el.wordTransforms[k]))
      };
    },
    accepts: (edits) => ['position', 'opacity', 'keyframes', 'threeD', 'textLook', 'wordLooks', ...(edits.motion?.family !== 'layer' ? ['motion'] : [])],
    write(id, edits, groups) {
      const el = textElements.getTextElement(id);
      if (!el) return;
      const style = { ...el.style };
      const p = edits.position;
      if (groups.has('position') && p) {
        if (p.positionX != null || p.positionY != null) Object.assign(style, { position: 'manual', customPosX: p.positionX ?? style.customPosX ?? 50, customPosY: p.positionY ?? style.customPosY ?? 50 });
        if (p.scale != null) style.captionScaleMultiplier = p.scale;
        if (p.rotation != null) style.rotation = p.rotation;
        if (p.stretch != null) style.textStretch = p.stretch;
      }
      if (groups.has('opacity') && edits.opacity != null) style.opacity = edits.opacity;
      if (groups.has('motion') && edits.motion?.fields) Object.entries(edits.motion.fields).forEach(([c, v]) => { if (TEXT_MOTION[c]) style[TEXT_MOTION[c]] = v; });
      if (groups.has('textLook') && edits.textLook) {
        Object.keys(style).forEach((k) => { if (!TEXT_NOT_LOOK.has(k)) delete style[k]; });
        Object.assign(style, clone(edits.textLook));
      }
      const patch = { style };
      if (groups.has('keyframes')) patch.keyframes = absolute(keepProperties(edits.keyframes, [...WORDY, ...TEXT_STYLE_KEYFRAME_PROPERTIES]), el.start);
      if (groups.has('threeD')) patch.transform3d = clone(edits.threeD);
      if (groups.has('wordLooks') && edits.wordLooks?.length) patch.wordTransforms = wordEntries(edits.wordLooks, (el.text || '').split(/\s+/).filter(Boolean).length, (i) => `w${i}`);
      textElements.updateTextElement(id, patch);
    },
    duplicate(id, at) {
      const el = textElements.getTextElement(id);
      if (!el) return null;
      const start = at ?? el.start;
      const delta = start - el.start;
      // Its own copy: linked sounds stay with the original.
      const copy = normalizeTextElement({ ...clone(el), ...shiftTextElementAnimation(el, delta), id: undefined, start, end: el.end + delta, soundIds: undefined });
      updateState({ textElements: [...(appState.textElements || []), copy].sort((a, b) => a.start - b.start) }, { recordHistory: true });
      textElements.selectTextElement(copy.id);
      return copy;
    }
  },

  caption: {
    type: 'caption',
    get: (id) => (appState.captionEvents || []).find((e) => e.id === id) || null,
    groups(event) {
      const entry = captionEntry(event.id);
      return ['position', 'opacity', 'motion', 'wordLooks', 'keyframes', 'threeD']
        .filter((g) => g !== 'keyframes' || entry.keyframes?.length).filter((g) => g !== 'threeD' || entry.transform3d)
        .filter((g) => g !== 'wordLooks' || event.wordIndices.some((i) => appState.captionTransforms?.[getWordTransformKey(i)]));
    },
    read(event) {
      const e = captionEntry(event.id);
      return {
        position: { positionX: e.customPosX, positionY: e.customPosY, scale: e.captionScaleMultiplier, rotation: e.rotation, stretch: e.textStretch },
        opacity: e.opacity ?? 100,
        keyframes: relative(e.keyframes, event.start),
        motion: { family: 'text', fields: Object.fromEntries(CAPTION_MOTION.filter((k) => e[k] != null).map((k) => [k, clone(e[k])])) },
        threeD: clone(e.transform3d),
        wordLooks: event.wordIndices.map((i) => clone(appState.captionTransforms?.[getWordTransformKey(i)] || null))
      };
    },
    accepts: (edits) => ['position', 'opacity', 'keyframes', 'threeD', 'wordLooks', ...(edits.motion?.family !== 'layer' ? ['motion'] : [])],
    write(id, edits, groups) {
      const event = KINDS.caption.get(id);
      if (!event) return;
      const key = captionOverrideKey(id);
      const transforms = { ...(appState.captionTransforms || {}) };
      const entry = { ...(transforms[key] || {}) };
      const p = edits.position;
      if (groups.has('position') && p) {
        if (p.positionX != null) entry.customPosX = p.positionX;
        if (p.positionY != null) entry.customPosY = p.positionY;
        if (p.scale != null) entry.captionScaleMultiplier = p.scale;
        if (p.rotation != null) entry.rotation = p.rotation;
        if (p.stretch != null) entry.textStretch = p.stretch;
      }
      if (groups.has('opacity') && edits.opacity != null) entry.opacity = edits.opacity;
      // A text's motion carries only the way in; a caption's carries all of it.
      if (groups.has('motion') && edits.motion?.fields) Object.entries(edits.motion.fields).forEach(([k, v]) => { if (CAPTION_MOTION.includes(k)) entry[k] = clone(v); });
      if (groups.has('keyframes')) entry.keyframes = absolute(keepProperties(edits.keyframes, [...Object.values(PHRASE_FIELD_TO_PROPERTY), ...TRANSFORM_3D_KEYFRAME_PROPERTIES]), event.start);
      if (groups.has('threeD')) { if (edits.threeD) entry.transform3d = clone(edits.threeD); else delete entry.transform3d; }
      transforms[key] = entry;
      if (groups.has('wordLooks') && edits.wordLooks?.length) {
        Object.assign(transforms, wordEntries(edits.wordLooks, event.wordIndices.length, (i) => getWordTransformKey(event.wordIndices[i])));
      }
      updateState({ captionTransforms: transforms }, { recordHistory: true });
    },
    // A caption is the words being spoken: its copy is a free text with the
    // same words, look, motion and keyframes, stacked under it.
    duplicate(id, at) {
      const event = KINDS.caption.get(id);
      if (!event) return null;
      const transform = captionEntry(id);
      const element = textElementFromCaption({ kind: 'overlay', event, words: appState.words || [], transform });
      if (!element.text.trim()) return null;
      // Its stretch, curve and 3D too, which a converted caption does not carry.
      ['textStretch', 'textCurve', 'textCurveAmount'].forEach((k) => { if (transform[k] != null) element.style[k] = transform[k]; });
      if (transform.transform3d) element.transform3d = clone(transform.transform3d);
      const own = {};
      (element.timing || []).forEach((t, i) => {
        const entry = t.wordIndex != null ? appState.captionTransforms?.[getWordTransformKey(t.wordIndex)] : null;
        if (entry) own[getWordTransformKey(i)] = clone(entry);
      });
      if (Object.keys(own).length) element.wordTransforms = own;
      // On the timeline's clock, at the caption's own moment.
      const shownStart = timelineTimeAt(event.start);
      const shownEnd = timelineTimeAt(event.end);
      const start = at ?? shownStart;
      const placed = { ...element, start, end: start + Math.max(0.1, shownEnd - shownStart), source: undefined };
      const copy = normalizeTextElement({ ...placed, ...shiftTextElementAnimation(element, start - event.start) });
      updateState({ textElements: [...(appState.textElements || []), copy].sort((a, b) => a.start - b.start) }, { recordHistory: true });
      textElements.selectTextElement(copy.id);
      return copy;
    }
  },

  // One card of a list: its look, size and turn. (A whole list follows the
  // words spoken, as captions do, so it is not duplicated.)
  listcard: {
    type: 'listcard',
    get(id) {
      const [listId, itemId] = id.split('|');
      const item = listCards.getList(listId)?.items?.find((i) => i.id === itemId);
      return item ? { listId, itemId, item } : null;
    },
    groups: () => ['position', 'opacity', 'cardLook'],
    read({ item }) {
      return {
        position: { scale: item.scale, rotation: item.rotation },
        opacity: item.opacity ?? 100,
        cardLook: { cardColour: item.cardColour, textColour: item.textColour, shape: item.shape }
      };
    },
    accepts: () => ['position', 'opacity', 'cardLook'],
    write(id, edits, groups) {
      const found = KINDS.listcard.get(id);
      if (!found) return;
      const patch = {};
      if (groups.has('position') && edits.position) {
        if (edits.position.scale != null) patch.scale = edits.position.scale;
        if (edits.position.rotation != null) patch.rotation = edits.position.rotation;
      }
      if (groups.has('opacity') && edits.opacity != null) patch.opacity = edits.opacity;
      if (groups.has('cardLook') && edits.cardLook) Object.entries(edits.cardLook).forEach(([k, v]) => { if (v != null) patch[k] = v; });
      if (Object.keys(patch).length) listCards.updateListItems(found.listId, [found.itemId], patch);
    }
  },

  sound: {
    type: 'sound',
    get: (id) => (appState.soundEvents || []).find((e) => e.id === id) || (appState.audioTracks || []).find((t) => t.id === id) || null,
    groups: (c) => ['sound', ...(c.keyframes?.length ? ['keyframes'] : [])],
    read: (c) => ({ sound: { volume: c.volume, fadeIn: c.fadeIn, fadeOut: c.fadeOut }, keyframes: clone(c.keyframes || []) }),
    accepts: () => ['sound', 'keyframes'],
    write(id, edits, groups) {
      const track = (appState.audioTracks || []).some((t) => t.id === id);
      const clip = KINDS.sound.get(id);
      if (!clip) return;
      const patch = { keyframes: groups.has('keyframes') ? keepProperties(edits.keyframes, ['volume']) : clip.keyframes || [] };
      if (groups.has('sound') && edits.sound) Object.assign(patch, edits.sound);
      if (track) audioTimeline.updateAudioTrack(id, patch); else audioTimeline.updateSoundEvent(id, patch);
    },
    duplicate(id, at) {
      const clip = KINDS.sound.get(id);
      if (!clip) return null;
      const isTrack = (appState.audioTracks || []).some((t) => t.id === id);
      const start = at ?? clip.startTime;
      // A copy of its own: not tied to a word, a text or an AI moment.
      const { id: _id, startTime: _start, attachedTo: _attached, eventKey: _key, eventType: _type, ...rest } = clone(clip);
      if (isTrack) return audioTimeline.addAudioTrack(rest, { ...rest, startTime: start });
      return audioTimeline.addSoundEvent(clip.soundId, start, { ...rest, source: 'manual', userModified: true });
    }
  },

  effect: {
    type: 'effect',
    get: (id) => (appState.objectEffects || []).find((e) => e.id === id) || null,
    groups: (fx) => [...(fx.appearance && 'opacity' in fx.appearance ? ['opacity'] : []), 'effectLook', ...(fx.keyframes?.length ? ['keyframes'] : [])],
    read: (fx) => ({
      opacity: fx.appearance?.opacity ?? 100,
      keyframes: clone(fx.keyframes || []),
      effectLook: { type: fx.type, appearance: clone(fx.appearance), fadeIn: fx.fadeIn, fadeOut: fx.fadeOut }
    }),
    accepts: () => ['opacity', 'keyframes', 'effectLook'],
    write(id, edits, groups) {
      const fx = KINDS.effect.get(id);
      if (!fx) return;
      const patch = { keyframes: groups.has('keyframes') ? keepProperties(edits.keyframes, effectKeyframeProperties(fx)) : fx.keyframes || [] };
      // Its look only from an effect of the same kind (a glow's look means nothing to a blur).
      if (groups.has('effectLook') && edits.effectLook?.type === fx.type) Object.assign(patch, { appearance: clone(edits.effectLook.appearance), fadeIn: edits.effectLook.fadeIn, fadeOut: edits.effectLook.fadeOut });
      if (groups.has('opacity') && edits.opacity != null && fx.appearance && 'opacity' in fx.appearance) patch.appearance = { ...(patch.appearance || fx.appearance), opacity: edits.opacity };
      objectEffects.updateObjectEffect(id, patch);
    },
    duplicate(id, at) {
      const fx = KINDS.effect.get(id);
      if (!fx) return null;
      const length = fx.end - fx.start;
      const start = at ?? fx.start;
      const copy = normalizeObjectEffect({ ...clone(fx), id: undefined, start, end: start + length });
      updateState({ objectEffects: [...(appState.objectEffects || []), copy] }, { recordHistory: true });
      objectEffects.selectObjectEffect(copy.id);
      return copy;
    }
  }
};

const captionEntry = (eventId) => appState.captionTransforms?.[captionOverrideKey(eventId)] || {};

/** Word looks laid onto `count` words in order (a shorter copy repeats), as entries under `keyOf(i)`. */
function wordEntries(looks, count, keyOf) {
  const usable = looks.filter(Boolean);
  if (!usable.length || !count) return {};
  return Object.fromEntries(Array.from({ length: count }, (_, i) => {
    const look = clone(looks[i % looks.length] || usable[i % usable.length]);
    // Its own place in its own caption; keyframes are the Keyframes group's.
    delete look.offsetXPx; delete look.offsetYPx; delete look.keyframes; delete look.path;
    return [keyOf(i), look];
  }));
}

// ── What is selected ─────────────────────────────────────────────────────────
/** The selected objects as [{ kind, id }] — on the video (one or several), else a sound or an effect. */
export function selectedObjects() {
  const refs = getSelectedRefs();
  if (refs.length) return refs.map((ref) => { const { type, id } = parseRef(ref); return { kind: type, id }; }).filter((o) => KINDS[o.kind]?.get(o.id));
  if (appState.selectedAudioClipId && KINDS.sound.get(appState.selectedAudioClipId)) return [{ kind: 'sound', id: appState.selectedAudioClipId }];
  if (appState.selectedObjectEffectId && KINDS.effect.get(appState.selectedObjectEffectId)) return [{ kind: 'effect', id: appState.selectedObjectEffectId }];
  return [];
}

const NAMES = { image: 'image', shape: 'shape', graphic: 'graphic', text: 'text', caption: 'caption', listcard: 'card', sound: 'sound', effect: 'effect' };
const nameOf = (objects) => (objects.length > 1 ? `${objects.length} objects` : NAMES[objects[0]?.kind] || 'object');

// ── Duplicate ────────────────────────────────────────────────────────────────
/** Duplicates one object (stacked on it, or starting at `at`). Returns the copy. */
export function duplicateObject(kind, id, at = null) {
  return KINDS[kind]?.duplicate?.(id, at) || null;
}

/** What Duplicate would copy now, as a word for the button, or null. */
export function duplicatableSelection() {
  const objects = selectedObjects().filter((o) => KINDS[o.kind].duplicate);
  return objects.length ? nameOf(objects) : null;
}

/**
 * Duplicates the selection — each copy stacked on its original (or, with
 * `at`, starting at that timeline time: Paste at the playhead). One Undo.
 */
export function duplicateSelection({ at = null } = {}) {
  const objects = selectedObjects().filter((o) => KINDS[o.kind].duplicate);
  if (!objects.length) return false;
  asOneUndo(() => objects.forEach((o) => KINDS[o.kind].duplicate(o.id, at)));
  return true;
}

// ── Copy edits / Paste edits ─────────────────────────────────────────────────
/** The copied edits (one object's), and the whole object Ctrl+C copied. Kept for the session. */
export const useEditClipboard = create(() => ({ edits: null, object: null, pasteOpen: false }));

export function copyEdits() {
  const [source] = selectedObjects();
  if (!source) return false;
  const kind = KINDS[source.kind];
  const data = kind.get(source.id);
  const groups = kind.groups(data);
  const edits = { ...kind.read(data), fromKind: source.kind, fromLayer: source.kind === 'image' || source.kind === 'shape', groups };
  useEditClipboard.setState({ edits });
  toast(`Copied the ${NAMES[source.kind]}'s edits. Select something and choose Paste edits.`);
  return true;
}

/** The groups the copied edits can put on every selected object, in sheet order. */
export function pastableGroups(objects = selectedObjects()) {
  const { edits } = useEditClipboard.getState();
  if (!edits || !objects.length) return [];
  return EDIT_GROUPS.filter((g) => edits.groups.includes(g.id) && objects.every((o) => KINDS[o.kind].accepts(edits).includes(g.id)));
}

export const canPasteEdits = () => pastableGroups().length > 0;

/** Pastes the chosen groups onto every selected object. One Undo. */
export function pasteEdits(groupIds) {
  const { edits } = useEditClipboard.getState();
  const objects = selectedObjects();
  const allowed = new Set(pastableGroups(objects).map((g) => g.id));
  const groups = new Set(groupIds.filter((g) => allowed.has(g)));
  if (!edits || !objects.length || !groups.size) return false;
  asOneUndo(() => objects.forEach((o) => KINDS[o.kind].write(o.id, edits, groups)));
  toast(`Pasted onto the ${nameOf(objects)}.`);
  return true;
}

export const openPasteEdits = () => { if (canPasteEdits()) useEditClipboard.setState({ pasteOpen: true }); };
export const closePasteEdits = () => useEditClipboard.setState({ pasteOpen: false });

// ── Copy / paste a whole object (Ctrl+C, Ctrl+V) ─────────────────────────────
export function copyObjects() {
  const objects = selectedObjects().filter((o) => KINDS[o.kind].duplicate);
  if (!objects.length) return false;
  useEditClipboard.setState({ object: objects });
  toast(`Copied the ${nameOf(objects)}. Ctrl+V puts a copy at the playhead.`);
  return true;
}

/** A copy of what Ctrl+C copied, starting at the playhead. One Undo. */
export function pasteObjects() {
  const objects = (useEditClipboard.getState().object || []).filter((o) => KINDS[o.kind].get(o.id));
  if (!objects.length) return false;
  const at = getTimelineTime();
  asOneUndo(() => objects.forEach((o) => KINDS[o.kind].duplicate(o.id, at)));
  return true;
}
