/**
 * SURFACES in the editor (V2.9.70) — a flat thing in the video (a road, a
 * wall, a screen) marked by its four corners, followed through the video, and
 * layers PINNED into it.
 *
 *   1. Mark      startMarking() puts four corners on the paused frame
 *                (surfaceOverlay.js lets the person drag them onto the surface)
 *   2. Track     trackMarkedSurface() follows them forward and back with
 *                OpenCV in a worker (../objects/surfaceWorker.js), a frame step
 *                at a time — shared/objects/surfaceTracker.js
 *   3. Pin       pinLayer() reads the surface across a layer's time and bakes
 *                its corners ON THE CANVAS into the layer (shared/objects/pin.js),
 *                so the preview and the export draw it there by themselves.
 *
 * The surface's corners live in the ORIGINAL video's seconds and frame
 * (like an object track); a pin's live in timeline seconds and the canvas —
 * the video's cuts, place, zoom and turn already applied when it was pinned.
 * Tracking runs only when asked, never per frame, never in export.
 */
import { appState, updateState } from '../state.js';
import { normalizeSurfaceTrack, newSurfaceKey, surfaceAt, isConvexQuad } from '../../../shared/objects/surface.js';
import { trackSurface, SURFACE_TRACK_CONFIG } from '../../../shared/objects/surfaceTracker.js';
import { STICK_STEP } from '../../../shared/objects/stick.js';
import { videoToComposition } from '../../../shared/objects/coordinates.js';
import { getDetectionSource, grabRegion, getCacheKey } from './objectDetection.js';
import { getTrackAtTime } from '../../../shared/objects/tracking.js';
import { currentPlacement } from './objectOverlay.js';
import { getSourceTime, pictureSourceAt, isPictureBlankAt } from '../timelineClock.js';
import { getTextElements, updateTextElement } from './textElements.js';
import { getImageLayers, updateImageLayer } from './imageLayers.js';
import { getShapeLayers, updateShapeLayer } from './shapeLayers.js';
import { getGraphicLayers, updateGraphicLayer } from './graphicLayers.js';

// --- The surfaces --------------------------------------------------------------

/** The current video's surfaces, oldest first. */
export function getSurfaces() {
  const videoKey = getDetectionSource()?.key;
  if (!videoKey) return [];
  return Object.values(appState.surfaceTracks || {})
    .map(normalizeSurfaceTrack)
    .filter((s) => s && s.source.videoKey === videoKey)
    .sort((a, b) => a.key.localeCompare(b.key));
}

export function getSurface(key) {
  return getSurfaces().find((s) => s.key === key) || null;
}

export function getSelectedSurface() {
  return getSurface(appState.selectedSurfaceKey);
}

export function selectSurface(key) {
  updateState({ selectedSurfaceKey: key || null }, { recordHistory: false });
}

/** Takes a surface away. Layers already pinned into it keep their corners. */
export function deleteSurface(key) {
  const rest = { ...(appState.surfaceTracks || {}) };
  delete rest[key];
  updateState({ surfaceTracks: rest, ...(appState.selectedSurfaceKey === key ? { selectedSurfaceKey: null } : {}) }, { recordHistory: false });
}

function nextLabel() {
  const used = getSurfaces().map((s) => +(/^Surface (\d+)$/.exec(s.label)?.[1] || 0));
  return `Surface ${Math.max(0, ...used) + 1}`;
}

// --- Marking -------------------------------------------------------------------

// Where new corners start: a floor-like shape in the middle of the frame,
// clockwise from top-left, for the person to drag onto the real corners.
const START_CORNERS = [[0.35, 0.45], [0.65, 0.45], [0.75, 0.75], [0.25, 0.75]];

/**
 * Puts four corners on the frame at the playhead (paused): new ones, or — for
 * `key` — that surface's corners here, to correct them and track again.
 */
export function startMarking(key = null) {
  const video = document.getElementById('preview-video');
  if (video && !video.paused) video.pause();
  const time = getSourceTime();
  const existing = key ? getSurface(key) : null;
  const corners = (existing && surfaceAt(existing, time)) || START_CORNERS.map((c) => [...c]);
  updateState({ surfaceMark: { time, corners, key: existing ? key : null }, selectedSurfaceKey: existing ? key : appState.selectedSurfaceKey }, { recordHistory: false });
}

export function isMarking() {
  return !!appState.surfaceMark;
}

/** One corner dragged to `pt` (0-1 of the video frame). Refused when it would fold the four. */
export function moveMarkCorner(i, pt) {
  const mark = appState.surfaceMark;
  if (!mark) return false;
  const corners = mark.corners.map((c, j) => (j === i ? [Math.min(1, Math.max(0, pt[0])), Math.min(1, Math.max(0, pt[1]))] : c));
  if (!isConvexQuad(corners)) return false;
  updateState({ surfaceMark: { ...mark, corners } }, { recordHistory: false });
  return true;
}

export function cancelMarking() {
  updateState({ surfaceMark: null }, { recordHistory: false });
}

// --- Tracking ------------------------------------------------------------------

let worker = null;
let seq = 0;
const pending = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('../objects/surfaceWorker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const { id, result, error } = e.data || {};
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    if (error) p.reject(new Error(error)); else p.resolve(result);
  };
  worker.onerror = (e) => {
    pending.forEach((p) => p.reject(new Error(e.message || 'the surface tracker could not start')));
    pending.clear();
    worker = null;
  };
  return worker;
}

function step(prev, next, corners, carry, exclude) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, prev, next, corners, carry, exclude });
  });
}

/** The video's frame at `time`, grey, SURFACE_TRACK_CONFIG.frameWidth wide. */
async function grabGrey(time, width, height) {
  const { image } = await grabRegion(time, { x: 0, y: 0, width: 1, height: 1 }, width, height);
  const rgba = image.data;
  const grey = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < grey.length; i++, j += 4) grey[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return { data: grey, width, height };
}

/**
 * The things tracked in Objects for this video (V2.9.71): their pixels never
 * count as the surface's, so a car or a person moving across a plain road or
 * wall cannot take its corners along. Their boxes at `time` (original
 * seconds), grown a little.
 */
export function trackedObjectsToIgnore() {
  const cacheKey = getCacheKey();
  return Object.values(appState.objectTracks || {}).filter((t) => t?.source?.detectionCacheKey === cacheKey && t.samples?.length);
}

function ignoredBoxesAt(tracks, time) {
  return tracks.map((t) => getTrackAtTime(t, time)?.box).filter(Boolean)
    .map((b) => ({ x: b.x - 0.02, y: b.y - 0.02, width: b.width + 0.04, height: b.height + 0.04 }));
}

function setStatus(patch) {
  updateState({ surfaceStatus: { ...(appState.surfaceStatus || {}), ...patch } }, { recordHistory: false });
}

let job = null;
let cancelled = false;

export function isSurfaceTracking() {
  return !!job;
}

/** Stops a running track; what was followed so far is kept. */
export function cancelSurfaceTracking() {
  if (job) cancelled = true;
}

/**
 * Follows the marked corners through the video (or only `span`, which must
 * hold the marked moment) and keeps the surface — a new one, or the one
 * being corrected (its pins keep their old corners until pinned again).
 */
export async function trackMarkedSurface({ span = null } = {}) {
  if (job) return job;
  const mark = appState.surfaceMark;
  const source = getDetectionSource();
  if (!mark || !source) return null;
  cancelled = false;
  job = (async () => {
    setStatus({ state: 'tracking', done: 0, total: 0, message: null });
    try {
      const width = Math.min(SURFACE_TRACK_CONFIG.frameWidth, source.width);
      const height = Math.max(1, Math.round((source.height * width) / source.width));
      const ignore = trackedObjectsToIgnore();
      const raw = await trackSurface({
        grab: (t) => grabGrey(t, width, height),
        step,
        exclude: ignore.length ? (t) => ignoredBoxesAt(ignore, t) : null,
        corners: mark.corners,
        time: mark.time,
        duration: source.duration,
        span,
        onProgress: (done, total) => setStatus({ done, total }),
        isCancelled: () => cancelled || getDetectionSource()?.key !== source.key
      });
      if (getDetectionSource()?.key !== source.key) return null; // the video changed meanwhile
      const key = mark.key || newSurfaceKey();
      const label = (mark.key && getSurface(mark.key)?.label) || nextLabel();
      const track = normalizeSurfaceTrack({ ...raw, key, label, source: { videoKey: source.key } });
      if (!track) throw new Error('the tracker returned nothing usable');
      updateState({ surfaceTracks: { ...(appState.surfaceTracks || {}), [key]: track }, surfaceMark: null, selectedSurfaceKey: key }, { recordHistory: false });
      setStatus({ state: 'done', message: null });
      return track;
    } catch (err) {
      console.warn('[Surfaces] Tracking failed — editing is unaffected:', err);
      setStatus({ state: 'failed', message: err?.message || String(err) });
      return null;
    }
  })();
  job.finally(() => { job = null; setStatus({}); });
  return job;
}

const END_WORDS = {
  'video-start': 'the start of the video',
  'video-end': 'the end of the video',
  lost: 'it couldn’t be followed further',
  cancelled: 'you stopped it'
};

/** A surface in plain words, for the panel. */
export function describeSurface(track) {
  if (!track) return null;
  const words = (end, dir) => (end?.reason === 'span' ? `the ${dir < 0 ? 'start' : 'end'} of the part you chose` : END_WORDS[end?.reason] || 'the end of what could be followed');
  const lost = track.ends.forward?.reason === 'lost' || track.ends.backward?.reason === 'lost';
  const why = [track.ends.backward, track.ends.forward].find((e) => e?.reason === 'lost' && e.why)?.why;
  return {
    title: lost ? 'Tracked — lost in places' : 'Tracked',
    detail: `From ${track.startTime.toFixed(1)}s (${words(track.ends.backward, -1)}) to ${track.endTime.toFixed(1)}s (${words(track.ends.forward, 1)}).`,
    note: lost
      ? `${why ? `Why: ${why}. ` : ''}Fix the corners where it was lost and track again, mark a part with more detail, or track whatever moves across it in Objects first.`
      : null
  };
}

// --- On the canvas -------------------------------------------------------------

/** The surface's corners on the canvas (0-1) at TIMELINE `time`, or null where it is not seen. */
export function surfaceOnCanvas(track, time) {
  if (isPictureBlankAt(time)) return null;
  const source = pictureSourceAt(time);
  if (source == null) return null;
  const corners = surfaceAt(track, source);
  if (!corners) return null;
  const placement = currentPlacement(time);
  return corners.map(([x, y]) => {
    const p = videoToComposition({ x, y }, placement);
    return [p.x, p.y];
  });
}

// --- Pinning -------------------------------------------------------------------

const KINDS = {
  text: { list: getTextElements, update: updateTextElement },
  image: { list: getImageLayers, update: updateImageLayer },
  shape: { list: getShapeLayers, update: updateShapeLayer },
  graphic: { list: getGraphicLayers, update: updateGraphicLayer }
};

/**
 * Pins layer `id` of `kind` into surface `key`: the surface's corners read
 * across the layer's time and kept in the layer. One Undo.
 * @returns {{ok:true, from:number, to:number}|{ok:false, problem:string}}
 */
export function pinLayer(kind, id, key) {
  const k = KINDS[kind];
  const layer = k?.list().find((l) => l.id === id);
  if (!layer) return { ok: false, problem: 'Select the layer to pin first.' };
  const track = getSurface(key);
  if (!track) return { ok: false, problem: 'That surface is no longer tracked for this video. Mark and track it again in Objects.' };
  const samples = [];
  for (let t = layer.start; t < layer.end - 1e-6; t += STICK_STEP) {
    const quad = surfaceOnCanvas(track, t);
    if (quad) samples.push({ t: +t.toFixed(4), quad: quad.map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]) });
  }
  const last = surfaceOnCanvas(track, layer.end - 1e-3);
  if (last) samples.push({ t: +(layer.end - 1e-3).toFixed(4), quad: last.map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]) });
  if (!samples.length) {
    return { ok: false, problem: `${track.label} is not seen while this layer is on screen (it is tracked from ${track.startTime.toFixed(1)}s to ${track.endTime.toFixed(1)}s of the video). Move the layer there, or track the surface for longer.` };
  }
  k.update(id, { pin: { surfaceKey: track.key, label: track.label, samples } });
  return { ok: true, from: samples[0].t, to: samples[samples.length - 1].t };
}

/** Takes the layer out of its surface: drawn flat again, where it was. One Undo. */
export function unpinLayer(kind, id) {
  const k = KINDS[kind];
  if (!k?.list().some((l) => l.id === id)) return false;
  k.update(id, { pin: null });
  return true;
}

/** The layer's pin, or null. */
export function layerPin(kind, id) {
  return KINDS[kind]?.list().find((l) => l.id === id)?.pin || null;
}

