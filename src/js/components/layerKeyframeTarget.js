/**
 * AN IMAGE OR A SHAPE AS A KEYFRAME TARGET (V2.9.0) — what the timeline's ◆,
 * its diamonds and its number fields need (keyframeEngine.js dispatches here
 * for a selected picture or shape), on top of shared/layerKeyframes.js.
 *
 * The layer's keyframe times count from its own start; the timeline speaks in
 * timeline time, so every time crosses that boundary here and nowhere else.
 */
import { appState } from '../state.js';
import { getTimelineTime } from '../timelineClock.js';
import { removeKeyframeEntry, moveKeyframeEntry, findKeyframeEntryNear, setKeyframeEntryEasing } from '../../../shared/keyframes.js';
import {
  layerAtTime, keyframeLayerNow, readLayerValue, writeLayerValue, localTime, hasLayerKeyframes
} from '../../../shared/layerKeyframes.js';
import * as imageLayers from './imageLayers.js';
import * as shapeLayers from './shapeLayers.js';
import * as graphicLayers from './graphicLayers.js';

const TARGETS = {
  image: { selected: () => appState.selectedImageLayerId, get: imageLayers.getImageLayer, update: imageLayers.updateImageLayer },
  shape: { selected: () => appState.selectedShapeLayerId, get: shapeLayers.getShapeLayer, update: shapeLayers.updateShapeLayer },
  // A graphic (V2.9.29): keyed exactly as a shape is.
  graphic: { selected: () => appState.selectedGraphicLayerId, get: graphicLayers.getGraphicLayer, update: graphicLayers.updateGraphicLayer }
};

/** The selected picture or shape, if one is: { type, layer, api }. */
export function selectedLayerTarget() {
  for (const type of ['graphic', 'shape', 'image']) {
    const api = TARGETS[type];
    const id = api.selected();
    const layer = id ? api.get(id) : null;
    if (layer) return { type, layer, api };
  }
  return null;
}

const now = () => getTimelineTime();

/** ◆ on one picture or shape by id (V2.9.8 — a member of a multi-selection). */
export function keyframeLayerAtPlayhead(type, id) {
  const api = TARGETS[type];
  const layer = api ? api.get(id) : null;
  if (layer) api.update(id, { keyframes: keyframeLayerNow(layer, type, now()) }, { recordHistory: true });
}

/** ◆ — one keyframe at the playhead holding how it looks right now (or that keyframe refreshed). */
export function addOrUpdateLayerKeyframeAtPlayhead() {
  const target = selectedLayerTarget();
  if (!target) return;
  target.api.update(target.layer.id, { keyframes: keyframeLayerNow(target.layer, target.type, now()) }, { recordHistory: true });
}

export function hasLayerKeyframeAtPlayhead() {
  const target = selectedLayerTarget();
  return !!target && !!findKeyframeEntryNear(target.layer.keyframes, localTime(target.layer, now()));
}

export function currentLayerHasKeyframes() {
  return hasLayerKeyframes(selectedLayerTarget()?.layer);
}

/** A value as it is drawn at the playhead (the timeline's number fields). */
export function getCurrentLayerValue(property) {
  const target = selectedLayerTarget();
  return target ? readLayerValue(layerAtTime(target.layer, now()), property) : undefined;
}

/** A value typed into the timeline's number fields — a keyframe when the layer is keyframed (see updateShapeLayer). */
export function setLayerValue(property, value, { recordHistory = true } = {}) {
  const target = selectedLayerTarget();
  if (!target || readLayerValue(target.layer, property) === undefined) return;
  const next = writeLayerValue(target.layer, property, value);
  const { id, ...rest } = next;
  target.api.update(id, { transform: rest.transform, appearance: rest.appearance }, { recordHistory });
}

/** Its keyframes, in timeline time (where the diamonds go). */
export function getLayerKeyframeEntries() {
  const target = selectedLayerTarget();
  if (!target || !hasLayerKeyframes(target.layer)) return [];
  return target.layer.keyframes.map((k) => ({ ...k, t: k.t + target.layer.start }));
}

export function getLayerKeyframeTimestamps() {
  return getLayerKeyframeEntries().map((k) => k.t).sort((a, b) => a - b);
}

export function deleteLayerKeyframeAt(time) {
  const target = selectedLayerTarget();
  if (!target) return;
  const next = removeKeyframeEntry(target.layer.keyframes, localTime(target.layer, time));
  if (next !== target.layer.keyframes) target.api.update(target.layer.id, { keyframes: next }, { recordHistory: true });
}

/** The curve into the selected picture's/shape's keyframe at `time` (V2.9.41). */
export function setLayerKeyframeEasingAt(time, easing) {
  const target = selectedLayerTarget();
  if (!target) return;
  const next = setKeyframeEntryEasing(target.layer.keyframes, localTime(target.layer, time), easing);
  if (next !== target.layer.keyframes) target.api.update(target.layer.id, { keyframes: next }, { recordHistory: true });
}

export function moveLayerKeyframeAt(oldTime, newTime) {
  const target = selectedLayerTarget();
  if (!target) return;
  const next = moveKeyframeEntry(target.layer.keyframes, localTime(target.layer, oldTime), localTime(target.layer, newTime));
  if (next !== target.layer.keyframes) target.api.update(target.layer.id, { keyframes: next }, { recordHistory: true });
}
