/**
 * GRAPHIC LAYERS in the editor (V2.9.29) — adding, editing, moving,
 * trimming, removing and selecting the ready-made graphics (a highlight
 * label, a lower-third, a tag pill, a typed card, an icon tile). The model
 * and drawing live in shared/graphicLayer.js; their place in the layer stack
 * is shared/visualLayers.js. Written as graphics are (shapeLayers.js): every
 * write undoable and saved with the project; keyframed edits key at the playhead.
 */
import { appState, updateState, subscribe } from '../state.js';
import { createGraphicLayer, normalizeGraphicLayer, isGraphicKind, DEFAULT_GRAPHIC_DURATION } from '../../../shared/graphicLayer.js';
import { getPlayheadTime } from './textElements.js';
import { getTimelineDuration } from '../timelineClock.js';
import { routeLayerEdit, shiftForNewStart } from '../../../shared/layerKeyframes.js';

const MIN_DURATION = 0.1;

function videoDuration() {
  // The TIMELINE's length (the edited video's — src/js/timelineClock.js).
  const d = getTimelineDuration();
  return d > 0 ? d : (appState.videoDuration || 0);
}

function clampToTimeline(time) {
  const d = videoDuration();
  return Math.max(0, d > 0 ? Math.min(d, time) : time);
}

export function getGraphicLayers() {
  return appState.graphicLayers || [];
}

export function getGraphicLayer(id) {
  return getGraphicLayers().find((s) => s.id === id) || null;
}

/** A new graphic of a kind at the playhead, on top of the stack, selected. */
export function addGraphicLayer(kind = 'highlight', { start = getPlayheadTime() } = {}) {
  if (!isGraphicKind(kind)) return null;
  const at = clampToTimeline(start);
  const d = videoDuration();
  const graphic = createGraphicLayer({ kind, start: at, duration: d > 0 ? Math.max(MIN_DURATION, Math.min(DEFAULT_GRAPHIC_DURATION, d - at)) : DEFAULT_GRAPHIC_DURATION });
  updateState({ graphicLayers: [...getGraphicLayers(), graphic] }, { recordHistory: true });
  selectGraphicLayer(graphic.id);
  return graphic;
}

/** Replaces top-level fields (start, end, enabled, kind...). */
export function updateGraphicLayer(id, patch, { recordHistory = true } = {}) {
  const graphics = getGraphicLayers();
  const idx = graphics.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  const next = graphics.slice();
  const edited = { ...graphics[idx], ...patch };
  // Keyframed (V2.9.0): a changed look becomes a keyframe at the playhead.
  // A patch that sets the keyframes itself (◆, undoing a drag) is taken as is.
  next[idx] = normalizeGraphicLayer('keyframes' in patch ? edited : routeLayerEdit(graphics[idx], edited, getPlayheadTime()));
  updateState({ graphicLayers: next }, { recordHistory });
  return next[idx];
}

/** Merges into one group: 'transform', 'content' (its words, icon) or 'style' (its colours, font). */
export function patchGraphicLayer(id, group, fields, options) {
  const graphic = getGraphicLayer(id);
  if (!graphic) return null;
  return updateGraphicLayer(id, { [group]: { ...graphic[group], ...fields } }, options);
}

export function moveGraphicLayer(id, start, options) {
  const graphic = getGraphicLayer(id);
  if (!graphic) return null;
  const length = graphic.end - graphic.start;
  const d = videoDuration();
  const maxStart = d > 0 ? Math.max(0, d - length) : Number.MAX_SAFE_INTEGER;
  const nextStart = Math.max(0, Math.min(maxStart, start));
  // Its animation origin (a split's later half) moves with it.
  const origin = Number.isFinite(graphic.timeOrigin) ? { timeOrigin: graphic.timeOrigin + (nextStart - graphic.start) } : {};
  return updateGraphicLayer(id, { start: nextStart, end: nextStart + length, ...origin }, options);
}

export function trimGraphicLayer(id, edge, time, options) {
  const graphic = getGraphicLayer(id);
  if (!graphic) return null;
  const t = clampToTimeline(time);
  if (edge === 'start') {
    // Its keyframes stay where they are on the timeline (they count from its start).
    const start = Math.min(t, graphic.end - MIN_DURATION);
    return updateGraphicLayer(id, { start, ...shiftForNewStart(graphic, start) }, options);
  }
  return updateGraphicLayer(id, { end: Math.max(t, graphic.start + MIN_DURATION) }, options);
}


export function removeGraphicLayer(id) {
  const graphics = getGraphicLayers();
  if (!graphics.some((s) => s.id === id)) return;
  updateState({
    graphicLayers: graphics.filter((s) => s.id !== id),
    ...(appState.selectedGraphicLayerId === id ? { selectedGraphicLayerId: null } : {})
  }, { recordHistory: true });
}

export function removeSelectedGraphicLayer() {
  const id = appState.selectedGraphicLayerId;
  if (!id) return false;
  removeGraphicLayer(id);
  return true;
}

/** Makes a graphic THE selection — every other selection is released in the same write. */
export function selectGraphicLayer(id) {
  if (!id) {
    if (appState.selectedGraphicLayerId) updateState({ selectedGraphicLayerId: null }, { recordHistory: false });
    return;
  }
  updateState({
    selectedGraphicLayerId: id,
    selectedShapeLayerId: null,
    selectedObjectEffectId: null,
    selectedImageLayerId: null,
    selectedTextElementId: null,
    selectedCaptionEventId: null,
    selectedAudioClipId: null
  }, { recordHistory: false });
}

export function getSelectedGraphicLayer() {
  return getGraphicLayer(appState.selectedGraphicLayerId);
}

// Picking anything else lets go of a picked graphic (every other kind's own
// select releases the others it knows; graphics are released here, once).
const OTHER_SELECTIONS = ['selectedShapeLayerId', 'selectedImageLayerId', 'selectedTextElementId', 'selectedCaptionEventId', 'selectedAudioClipId', 'selectedObjectEffectId', 'selectedVideoSoundId', 'selectedVideoSegmentId'];
OTHER_SELECTIONS.forEach((key) => subscribe(key, () => {
  if (appState[key] && appState.selectedGraphicLayerId) updateState({ selectedGraphicLayerId: null }, { recordHistory: false });
}));
