/**
 * IMAGE LAYERS in the editor — adding (importing a picture), editing,
 * stacking, duplicating, removing and selecting them, plus the preview's
 * decoded-picture cache. The model and drawing live in shared/imageLayer.js.
 *
 * Every write goes through writeImageLayers → updateState, so an edit is
 * undoable like any other (imageLayers is a document key — see
 * src/store/imageLayerStore.js), and saved with the project. Gestures write
 * with recordHistory:false while live and commit once at the end, the same
 * split every other drag in the editor uses.
 *
 * The list's ORDER is the stacking order within a placement (later = on top),
 * so unlike text elements it is never re-sorted by time.
 */
import { appState, updateState } from '../state.js';
import { getComposition } from './compositionView.js';
import { createImageLayer, normalizeImageLayer, normalizeImageAnimation, IMAGE_ACCEPT, IMAGE_PLAYBACK_MODES } from '../../../shared/imageLayer.js';
import { imageUploadProblem } from '../../../shared/imageFormats.js';
import { setMotionInList } from '../../../shared/motion/motion.js';
import { rememberImageFile, getSavedImageFile } from '../projectPersistence.js';
import { getPlayheadTime } from './textElements.js';
import { placeAboveInLayerOrder } from './layerStack.js';
import { getTimelineDuration } from '../timelineClock.js';
import { routeLayerEdit, shiftForNewStart } from '../../../shared/layerKeyframes.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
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

function writeImageLayers(next, recordHistory = true) {
  updateState({ imageLayers: next }, { recordHistory });
}

export function getImageLayers() {
  return appState.imageLayers || [];
}

export function getImageLayer(id) {
  return getImageLayers().find((img) => img.id === id) || null;
}

// --- The preview's pictures ------------------------------------------------------
//
// One decoded <img> per asset, shared by every layer that uses it, made from
// the file in hand (an import) or the saved copy (after a reload). Never
// re-decoded per frame. `onReady` is called once a picture finishes decoding
// so the (possibly paused) preview can redraw.

const pictures = new Map(); // assetId → { img, ready }
let onPictureReady = null;

export function setImagePictureListener(fn) {
  onPictureReady = fn;
}

function loadPicture(assetId, blob) {
  const entry = { img: new Image(), ready: false };
  pictures.set(assetId, entry);
  entry.img.onload = () => {
    entry.ready = true;
    if (onPictureReady) onPictureReady();
  };
  entry.img.src = URL.createObjectURL(blob);
  return entry;
}

/** The decoded picture for an asset, or null while it loads (or if it can't be found). */
export function getImagePicture(assetId) {
  const entry = pictures.get(assetId);
  if (entry) return entry.ready ? entry.img : null;
  // Not in memory: the saved copy (a reopened project). Marked pending so it
  // is only looked up once.
  pictures.set(assetId, { img: null, ready: false });
  getSavedImageFile(assetId).then((blob) => { if (blob) loadPicture(assetId, blob); });
  return null;
}

/** A blob URL for an asset's picture, for thumbnails (null until it has loaded). */
export function getImagePictureUrl(assetId) {
  const entry = pictures.get(assetId);
  return entry?.ready ? entry.img.src : null;
}

/** A stored picture from the server, as a blob — what the preview draws when the server converted the file sent. */
async function fetchStoredPicture(assetId) {
  const res = await fetch(`${API_BASE_URL}/api/upload/image/${encodeURIComponent(assetId)}`).catch(() => null);
  if (!res?.ok) throw new Error('The picture was added but could not be shown. Please try again.');
  return res.blob();
}

/** Keeps a picture on this device (reloads, re-sending) and decodes it for drawing. */
function keepPicture(assetId, blob) {
  rememberImageFile(assetId, blob);
  loadPicture(assetId, blob);
}

// --- Creating ----------------------------------------------------------------------

/**
 * A picture brought into the project WITHOUT placing it: checked here
 * (shared/imageFormats.js — a video or a random file never reaches the
 * server), uploaded, saved on this device, and decoded for drawing. An image
 * LAYER is one use of it (importImageFile below); a replaced BACKGROUND
 * (shared/objects/subject.js), a shape's fill and a list card's picture are
 * others — they want the asset, not a layer.
 *
 * Any image format: the server keeps PNG/JPEG/WebP as sent and converts the
 * rest (backend/utils/imageNormalize.js). When it converted, the preview
 * draws the SERVER's picture, never the original file, so the preview and
 * the export draw the same pixels; the size is the server's measurement for
 * the same reason (and a browser cannot measure a HEIC or TIFF itself). A
 * moving picture also brings its frames' sprite sheet and timing.
 * @returns {Promise<{assetId:string, width:number, height:number, name:string, animation:object|null}>}
 */
export async function importImageAsset(file) {
  const problem = imageUploadProblem(file);
  if (problem) throw new Error(problem);
  const form = new FormData();
  form.append('image', file);
  const res = await fetch(`${API_BASE_URL}/api/upload/image`, { method: 'POST', body: form }).catch(() => null);
  if (!res) throw new Error('The picture could not be uploaded. Check your connection and try again.');
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload?.assetId) {
    // The server's message is written for people; anything else gets a plain one.
    throw new Error(typeof payload?.message === 'string' && payload.message ? payload.message : 'The picture could not be added just now. Please try again.');
  }
  const animation = normalizeImageAnimation(payload.animation);
  const [picture, sheet] = await Promise.all([
    payload.converted ? fetchStoredPicture(payload.assetId) : file,
    animation ? fetchStoredPicture(animation.assetId) : null
  ]);
  keepPicture(payload.assetId, picture);
  if (sheet) keepPicture(animation.assetId, sheet);
  return { assetId: payload.assetId, width: payload.width, height: payload.height, name: file.name, animation };
}

export async function importImageFile(file, { start = getPlayheadTime() } = {}) {
  const { assetId, width, height, animation } = await importImageAsset(file);
  const payload = { assetId };

  // The CANVAS's shape (shared/composition.js), which is no longer always the video's.
  const comp = getComposition();
  const frameAspect = comp.width / comp.height;
  const duration = videoDuration();
  const at = clampToTimeline(start);
  const layer = createImageLayer({
    assetId: payload.assetId,
    name: file.name,
    naturalWidth: width,
    naturalHeight: height,
    // A moving picture plays (looping) from the start; its panel can change that.
    ...(animation ? { animation } : {}),
    start: at,
    duration: duration > 0 ? Math.max(MIN_DURATION, Math.min(3, duration - at)) : 3,
    frameAspect
  });
  writeImageLayers([...getImageLayers(), layer]);
  selectImageLayer(layer.id);
  return layer;
}

// --- Editing -----------------------------------------------------------------------

/** Replaces top-level fields (start, end, enabled, layer, name...). */
export function updateImageLayer(id, patch, { recordHistory = true } = {}) {
  const layers = getImageLayers();
  const idx = layers.findIndex((img) => img.id === id);
  if (idx === -1) return null;
  const next = layers.slice();
  const edited = { ...layers[idx], ...patch };
  // Keyframed (V2.9.0): a changed look becomes a keyframe at the playhead.
  // A patch that sets the keyframes itself (◆, undoing a drag) is taken as is.
  next[idx] = normalizeImageLayer('keyframes' in patch ? edited : routeLayerEdit(layers[idx], edited, getPlayheadTime()));
  writeImageLayers(next, recordHistory);
  return next[idx];
}

/**
 * Merges into one nested group — 'transform', 'crop', or 'appearance' (and
 * its 'border' / 'shadow') — leaving every other field as it is.
 */
export function patchImageLayer(id, group, fields, options) {
  const layer = getImageLayer(id);
  if (!layer) return null;
  if (group === 'border' || group === 'shadow') {
    return updateImageLayer(id, { appearance: { ...layer.appearance, [group]: { ...layer.appearance[group], ...fields } } }, options);
  }
  return updateImageLayer(id, { [group]: { ...layer[group], ...fields } }, options);
}

/**
 * One of its motions — `kind` 'entrance', 'exit' or 'loop' (V2.6.3): a preset
 * id (or 'none'), duration and easing, in the motion list's slot for that
 * kind (shared/motion's setMotionInList).
 */
export function setImageLayerMotion(id, kind, fields, options) {
  const layer = getImageLayer(id);
  if (!layer) return null;
  return updateImageLayer(id, { motions: setMotionInList(layer.motions, kind, fields) }, options);
}

/** How a moving picture plays: 'loop', 'once' or 'still' (shared/imageLayer.js's IMAGE_PLAYBACK_MODES). */
export function setImageLayerPlayback(id, playback) {
  const layer = getImageLayer(id);
  if (!layer?.animation || !IMAGE_PLAYBACK_MODES.includes(playback)) return null;
  return updateImageLayer(id, { playback });
}

/** Its entrance — setImageLayerMotion's entrance slot. */
export function setImageLayerEntrance(id, fields, options) {
  return setImageLayerMotion(id, 'entrance', fields, options);
}

/** Moves the whole clip, keeping its length. */
export function moveImageLayer(id, start, options) {
  const layer = getImageLayer(id);
  if (!layer) return null;
  const length = layer.end - layer.start;
  const d = videoDuration();
  const maxStart = d > 0 ? Math.max(0, d - length) : Number.MAX_SAFE_INTEGER;
  const nextStart = Math.max(0, Math.min(maxStart, start));
  // Its animation origin (a split's later half) moves with it.
  const origin = Number.isFinite(layer.timeOrigin) ? { timeOrigin: layer.timeOrigin + (nextStart - layer.start) } : {};
  return updateImageLayer(id, { start: nextStart, end: nextStart + length, ...origin }, options);
}

/** Trims one edge, in timeline time. */
export function trimImageLayer(id, edge, time, options) {
  const layer = getImageLayer(id);
  if (!layer) return null;
  const t = clampToTimeline(time);
  if (edge === 'start') {
    // Its keyframes stay where they are on the timeline (they count from its start).
    const start = Math.min(t, layer.end - MIN_DURATION);
    return updateImageLayer(id, { start, ...shiftForNewStart(layer, start) }, options);
  }
  return updateImageLayer(id, { end: Math.max(t, layer.start + MIN_DURATION) }, options);
}

// Its place among everything else is the one layer stack's
// (shared/visualLayers.js, ./layerStack.js). The `layer` field V1.3 wrote
// ('under-captions' / 'under-text' / 'over-text') is still READ — it places
// the picture in the derived default order of a project nobody has
// restacked — but nothing writes it any more.

/** A copy with its own identity, placed directly above the original and selected. */
export function duplicateImageLayer(id) {
  const layers = getImageLayers();
  const idx = layers.findIndex((img) => img.id === id);
  if (idx === -1) return null;
  // A deep copy (via JSON — the layer is plain data), so editing the copy can
  // never reach into the original's nested transform/crop/appearance.
  const copy = normalizeImageLayer({ ...JSON.parse(JSON.stringify(layers[idx])), id: undefined });
  const next = layers.slice();
  next.splice(idx + 1, 0, copy);
  updateState({ imageLayers: next, ...placeAboveInLayerOrder(copy.id, id) }, { recordHistory: true });
  selectImageLayer(copy.id);
  return copy;
}

export function removeImageLayer(id) {
  const layers = getImageLayers();
  if (!layers.some((img) => img.id === id)) return;
  updateState({
    imageLayers: layers.filter((img) => img.id !== id),
    ...(appState.selectedImageLayerId === id ? { selectedImageLayerId: null } : {})
  }, { recordHistory: true });
}

export function removeSelectedImageLayer() {
  const id = appState.selectedImageLayerId;
  if (!id) return false;
  removeImageLayer(id);
  return true;
}

// --- Selecting ---------------------------------------------------------------------

/**
 * Makes an image THE selection. Text, caption and audio selections are
 * released in the same write — one thing is selected at a time, so Delete and
 * the on-video handles always mean this.
 */
export function selectImageLayer(id) {
  if (!id) {
    if (appState.selectedImageLayerId) updateState({ selectedImageLayerId: null }, { recordHistory: false });
    return;
  }
  updateState({
    selectedImageLayerId: id,
    selectedShapeLayerId: null,
    selectedObjectEffectId: null,
    selectedTextElementId: null,
    selectedCaptionEventId: null,
    selectedAudioClipId: null
  }, { recordHistory: false });
}

export function getSelectedImageLayer() {
  return getImageLayer(appState.selectedImageLayerId);
}

/**
 * Opens the file picker and imports the chosen picture at the playhead. A
 * failure is reported as an app toast ('bhynd:toast', shown by App.jsx), not
 * only to the console — an upload that silently does nothing looks broken.
 */
/** Opens the file picker and adds the chosen picture — at the playhead, or at `start` when given (e.g. the next beat). */
export function promptForImageFile({ start } = {}) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = IMAGE_ACCEPT;
  input.style.display = 'none';
  input.id = 'image-file-input-transient';
  document.body.appendChild(input);
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;
    try {
      await importImageFile(file, start != null ? { start } : undefined);
    } catch (err) {
      console.error('[ImageImport]', err);
      window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: `Image not added — ${err.message}` }));
    }
  });
  input.click();
}
