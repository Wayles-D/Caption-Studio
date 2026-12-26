/**
 * GRAPHIC LAYERS in the editor (V2.9.29) — adding, editing, moving,
 * trimming, removing and selecting the ready-made graphics (a highlight
 * label, a lower-third, a tag pill, a typed card, an icon tile). The model
 * and drawing live in shared/graphicLayer.js; their place in the layer stack
 * is shared/visualLayers.js. Written as graphics are (shapeLayers.js): every
 * write undoable and saved with the project; keyframed edits key at the playhead.
 * V2.9.30: a caption or a word becomes a graphic (convertCaptionToGraphic).
 */
import { setMotionInList } from '../../../shared/motion/motion.js';
import { appState, updateState, subscribe } from '../state.js';
import { createGraphicLayer, normalizeGraphicLayer, isGraphicKind, graphicFromCaption, DEFAULT_GRAPHIC_DURATION } from '../../../shared/graphicLayer.js';
import { resolveCaptionPhrases } from '../../../shared/captionEvent.js';
import { captionOverrideKey, migrateCaptionTransformKeys } from '../../../shared/captionTransform.js';
import { breakWordOutOfCaption } from './captionEvents.js';
import { getPlayheadTime } from './textElements.js';
import { getTimelineDuration, timelineSpanAt } from '../timelineClock.js';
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

/** Sets one slot (entrance, emphasis, exit, loop) of its motion list (shared/motion); preset 'none' clears it. */
export function setGraphicLayerMotion(id, kind, fields, options) {
  const g = getGraphicLayer(id);
  if (!g) return null;
  return updateGraphicLayer(id, { motions: setMotionInList(g.motions || [], kind, fields) }, options);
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
  // ...and of a pick in progress (V2.9.30): the user has moved on.
  if (appState[key]) cancelGraphicPick();
}));
subscribe('selectedGraphicLayerId', () => { if (appState.selectedGraphicLayerId) cancelGraphicPick(); });

// --- A caption or a word becomes a graphic (V2.9.30) --------------------------------

/**
 * Where a caption sits on the video, centred, in % — its own placement if it
 * was moved, otherwise the captions' (Top / Centre / Bottom, or a manual
 * spot). The graphic made from it goes there.
 */
function captionPlace(own) {
  if (own?.customPosX != null || own?.customPosY != null) {
    return { x: Number(own.customPosX ?? appState.customPosX ?? 50), y: Number(own.customPosY ?? appState.customPosY ?? 85) };
  }
  const position = appState.position || 'bottom';
  if (position === 'manual') return { x: Number(appState.customPosX ?? 50), y: Number(appState.customPosY ?? 85) };
  return { x: 50, y: position === 'top' ? 14 : position === 'center' ? 50 : 84 };
}

/**
 * A caption BECOMES a graphic of `kind` — the caption capsule's and the
 * gallery's action. Its words fill the graphic over the caption's own span,
 * where the caption sat; the caption leaves the Captions lane in the same
 * write (so the words are never shown twice and there is nothing to switch
 * off), and ONE Undo puts the caption back. The graphic is then an ordinary
 * one: dragged anywhere, restyled, keyframed.
 */
export function convertCaptionToGraphic(captionEventId, kind, { recordHistory = true } = {}) {
  const events = appState.captionEvents || [];
  const event = events.find((e) => e.id === captionEventId);
  if (!event || !isGraphicKind(kind)) return null;
  const words = appState.words || [];
  const transforms = migrateCaptionTransformKeys(appState.captionTransforms || {}, events);
  const key = captionOverrideKey(event.id);
  const own = transforms[key] || null;
  // Where the caption plays on the EDITED timeline (V2.9.74: it used the
  // recording's own time, so after a cut the graphic landed off its words).
  const span = timelineSpanAt(event.start, event.end);
  if (!span) return null;
  const graphic = graphicFromCaption({
    kind,
    words: event.wordIndices.map((i) => words[i]?.word ?? words[i]?.text ?? ''),
    start: span.start,
    end: span.end,
    ...captionPlace(own)
  });
  if (!graphic) return null;
  const nextEvents = events.filter((e) => e.id !== captionEventId);
  const nextTransforms = { ...transforms };
  if (own) delete nextTransforms[key];
  updateState({
    captionEvents: nextEvents,
    phrases: resolveCaptionPhrases(words, nextEvents),
    captionTransforms: nextTransforms,
    graphicLayers: [...getGraphicLayers(), graphic],
    selectedCaptionEventId: null
  }, { recordHistory });
  selectGraphicLayer(graphic.id);
  return graphic;
}

/**
 * ONE WORD as a graphic: broken out of its caption (if it is not alone
 * already), then that one-word caption becomes the graphic — one Undo for
 * both, as textElements.js's wordToOverlay does it.
 */
export function wordToGraphic(wordIndex, kind) {
  const holding = () => (appState.captionEvents || []).find((e) => (e.wordIndices || []).includes(wordIndex));
  const event = holding();
  if (!event) return null;
  let recorded = false;
  if (event.wordIndices.length > 1) {
    if (!breakWordOutOfCaption(wordIndex)) return null;
    recorded = true;
  }
  const alone = holding();
  return alone ? convertCaptionToGraphic(alone.id, kind, { recordHistory: !recorded }) : null;
}

/**
 * Opens the Graphics gallery to pick a graphic FOR a caption
 * ({ captionEventId, text }) or a word ({ wordIndex, text }): its cards then
 * turn that caption or word into the piece instead of adding a new one.
 */
export function pickGraphicFor(target) {
  updateState({ graphicPickFor: target, selectedGraphicLayerId: null }, { recordHistory: false });
  window.dispatchEvent(new CustomEvent('bhynd:open-graphics'));
}

export function cancelGraphicPick() {
  if (appState.graphicPickFor) updateState({ graphicPickFor: null }, { recordHistory: false });
}

/** A gallery card: the caption or word being picked for becomes it — or, picking for nothing, a new one at the playhead. */
export function chooseGraphic(kind) {
  const target = appState.graphicPickFor;
  if (!target) return addGraphicLayer(kind);
  cancelGraphicPick();
  return target.wordIndex != null ? wordToGraphic(target.wordIndex, kind) : convertCaptionToGraphic(target.captionEventId, kind);
}
