/**
 * DYNAMIC OCCLUSION in the editor — putting a text, image or shape layer
 * BEHIND a tracked subject (shared/objects/occlusion.js), and drawing the
 * subject where it belongs in the stack.
 *
 *   select a subject → track it → segment it → "Put behind <subject>"
 *   → the layer passes behind them: no keyframes, no mask painting.
 *
 * The model is in shared/objects/occlusion.js and explains the idea (the
 * subject takes its own place in the one layer stack). This file is the
 * editor's half: the state, the checks, and the PAINT of a subject run onto
 * its own canvas in the preview — the same pixels the export composites.
 *
 * Every write goes through updateState: `occlusions` is a document key
 * (src/store/objectStore.js), so relationships are undoable and saved.
 */
import { getLayerStack } from './layerStack.js';
import { orderBeneathCaptions } from '../../../shared/visualLayers.js';
import { appState, updateState, registerStyleParamsExtra } from '../state.js';
import {
  createOcclusion, normalizeOcclusion, normalizeOcclusionList, withCaptionSpans, isOcclusionActive, occlusionTrackKeys,
  MIN_OCCLUSION_DURATION, OCCLUSION_MODES
} from '../../../shared/objects/occlusion.js';
import { isTrackValidFor } from '../../../shared/objects/tracking.js';
import { getTrackAtTime } from '../../../shared/objects/tracking.js';
import { videoTransformFor, drawMaskAlpha, maskWithEdges } from '../../../shared/objects/subject.js';
import { effectUnit } from '../../../shared/objects/effects.js';
import { getCacheKey } from './objectDetection.js';
import { getMaskAt, getSegmentationFor, awaitSegmentations, segmentationPayloadFor } from './objectSegmentation.js';
import { currentPlacement } from './objectOverlay.js';
import { drawnVideoTransform } from './compositionView.js';
import { clipToLayout } from '../../../shared/layout.js';
import { getPlayheadTime } from './textElements.js';
import { getTimelineDuration, getPicturePlayer, pictureSourceAt, isUncut, getSegments } from '../timelineClock.js';
import { sourceSpanToTimeline } from '../../../shared/timelineMap.js';
import { wordsGoBehind, movedWords, wordContainer, wordPathRelations, wordPathOf } from '../../../shared/wordPath.js';
import { buildRollingStackChunks } from '../../../shared/rollingStack.js';
import { drawVideoAdjusted } from './videoAdjustDraw.js';

function videoDuration() {
  // The TIMELINE's length (the edited video's — src/js/timelineClock.js).
  const d = getTimelineDuration();
  return d > 0 ? d : (appState.videoDuration || 0);
}

export function getOcclusions() {
  return normalizeOcclusionList(appState.occlusions);
}

/** The relationships as they stand now, each knowing when its captions are on screen — what is drawn and exported. */
export function occlusionsNow() {
  const own = getOcclusions();
  // Captions keep the original's time; what is drawn is on the timeline.
  const toTimeline = (a, b) => (isUncut() ? [[a, b]] : sourceSpanToTimeline(getSegments(), a, b).map((s) => [s.start, s.end]));
  const relations = withCaptionSpans(own, appState.phrases, toTimeline);
  // ...and the words moved behind someone by hand (V2.9.147, shared/wordPath.js).
  if (!wordsGoBehind(appState.captionTransforms)) return relations;
  const edges = (trackKey) => { const like = own.find((r) => r.trackKey === trackKey); return like ? { grow: like.grow, feather: like.feather, edgeDefaults: like.edgeDefaults } : {}; };
  return [...relations, ...wordPathRelations(appState.captionTransforms, wordsMoved(), toTimeline, edges).map(normalizeOcclusion).filter(Boolean)];
}

/** Every caption word moved by hand, with the stretch it is timed against in the way captions are shown now. */
export function wordsMoved() {
  return movedWords(appState.captionTransforms, appState.phrases, (phrase, word) => wordContainer(
    appState.captionMode, phrase, word,
    (p, w) => buildRollingStackChunks(p.words).find((c) => c.words.some((x) => x.wordIndex === w.wordIndex))?.words
  ));
}

/** Puts one caption behind the person or takes it back out, whatever the rest do (V2.9.132). */
export function setCaptionBehind(captionId, behind) {
  const relation = occlusionForLayer('captions');
  if (!relation || !captionId) return null;
  const now = new Set(relation.which === 'picked' ? relation.captionIds
    : (appState.phrases || []).filter((p, i) => relation.which === 'all' || i % 2 === 0).map((p) => p.captionEventId));
  if (behind) now.add(captionId); else now.delete(captionId);
  return updateOcclusion(relation.id, { which: 'picked', captionIds: [...now].filter(Boolean) });
}

/** Whether this caption is one of those behind the person. */
export function isCaptionBehind(captionId) {
  const relation = occlusionForLayer('captions');
  if (!relation || relation.mode !== 'behind') return false;
  if (relation.which === 'picked') return relation.captionIds.includes(captionId);
  return relation.which === 'all' || (appState.phrases || []).findIndex((p) => p.captionEventId === captionId) % 2 === 0;
}

/** The track a relationship points at — or null when it is gone or no longer applies to this video. */
export function getOcclusionTrack(relation) {
  const track = relation ? appState.objectTracks?.[relation.trackKey] : null;
  if (!track || !isTrackValidFor(track, relation.trackKey)) return null;
  return track.source?.detectionCacheKey === getCacheKey() ? track : null;
}

/**
 * Whether a subject can actually occlude anything: its track applies to this
 * video AND it has a segmentation. Without pixels there is nothing to hide
 * behind — and nothing is drawn rather than something wrong being drawn.
 */
export function canOcclude(trackKey) {
  const track = getOcclusionTrack({ trackKey });
  if (!track) return false;
  const record = getSegmentationFor(trackKey, track);
  return !!record && record.status !== 'failed';
}

export function isOcclusionLinked(relation) {
  return canOcclude(relation?.trackKey);
}

// --- Editing -------------------------------------------------------------------------

/** A new relationship: this layer goes behind this subject, for the subject's own stretch. */
export function addOcclusion({ trackKey, layerIds, mode = 'behind', label = '', start, end }, { recordHistory = true } = {}) {
  const track = getOcclusionTrack({ trackKey });
  if (!track || !layerIds?.length) return null;
  const from = Number.isFinite(start) ? start : track.startTime;
  const to = Number.isFinite(end) ? end : Math.max(from + MIN_OCCLUSION_DURATION, track.endTime);
  const relation = createOcclusion({ trackKey, layerIds, mode, label: label || track.label || 'Object', start: from, end: to });
  if (!relation) return null;
  // The captions stay in front of the person (one Undo with the rest).
  const layerOrder = relation.mode === 'behind' ? orderBeneathCaptions(getLayerStack(), relation.layerIds) : null;
  updateState({ occlusions: [...getOcclusions(), relation], ...(layerOrder ? { layerOrder } : {}) }, { recordHistory });
  return relation;
}

export function updateOcclusion(id, patch, { recordHistory = true } = {}) {
  const list = getOcclusions();
  const idx = list.findIndex((r) => r.id === id);
  if (idx === -1) return null;
  const next = list.slice();
  next[idx] = normalizeOcclusion({ ...list[idx], ...patch }) || list[idx];
  updateState({ occlusions: next }, { recordHistory });
  return next[idx];
}

export function removeOcclusion(id, { recordHistory = true } = {}) {
  const list = getOcclusions();
  if (!list.some((r) => r.id === id)) return;
  updateState({ occlusions: list.filter((r) => r.id !== id) }, { recordHistory });
}

/** The relationship covering `layerId`, if any (a layer belongs behind at most one subject at a time). */
export function occlusionForLayer(layerId) {
  return getOcclusions().find((r) => r.layerIds.includes(layerId)) || null;
}

/**
 * Puts a layer behind a subject, or takes it out again — what the inspector's
 * one control does. Reuses an existing relationship for that subject rather
 * than making a second one.
 */
export function setLayerBehind(layerId, trackKey, mode = 'behind', { recordHistory = true } = {}) {
  const existing = occlusionForLayer(layerId);
  if (existing) {
    const rest = existing.layerIds.filter((id) => id !== layerId);
    if (!trackKey) {
      if (rest.length) updateOcclusion(existing.id, { layerIds: rest }, { recordHistory });
      else removeOcclusion(existing.id, { recordHistory });
      return null;
    }
    if (existing.trackKey === trackKey) return updateOcclusion(existing.id, { mode }, { recordHistory });
    if (rest.length) updateOcclusion(existing.id, { layerIds: rest }, { recordHistory });
    else removeOcclusion(existing.id, { recordHistory });
  }
  if (!trackKey) return null;
  const sameSubject = getOcclusions().find((r) => r.trackKey === trackKey && r.mode === mode);
  if (sameSubject) return updateOcclusion(sameSubject.id, { layerIds: [...sameSubject.layerIds, layerId] }, { recordHistory });
  return addOcclusion({ trackKey, layerIds: [layerId], mode }, { recordHistory });
}

/** The person a layer was last put behind, if they are still in the project. */
export function lastBehindPerson() {
  const relations = getOcclusions().filter((r) => r.mode === 'behind' && r.trackKey && appState.objectTracks?.[r.trackKey]);
  if (relations.length) return relations[relations.length - 1].trackKey;
  // ...or a caption word was (shared/wordPath.js).
  const keys = Object.keys(appState.captionTransforms || {}).map((k) => wordPathOf(appState.captionTransforms, k.slice(1))?.trackKey);
  return keys.findLast((k) => k && appState.objectTracks?.[k]) || null;
}

export function describeOcclusion(relation) {
  const where = relation.mode === 'front' ? 'In front of' : 'Behind';
  return `${where} ${relation.label || 'object'}`;
}

// --- The preview's subject pass ---------------------------------------------------------

let scratch = null;

/**
 * Draws ONE subject run: the video's own pixels, placed exactly as the
 * composition places them, cut out with this subject's mask — onto that run's
 * canvas, which sits above the layers behind it and below those in front.
 *
 * Returns false (and draws nothing) where there is no mask: the layers
 * beneath simply show, as they would without the relationship at all.
 */
export function paintSubjectRun(canvas, entry, time) {
  // The picture on screen: the stand-in's while it covers a cut (src/js/cutPlayback.js).
  const video = getPicturePlayer();
  if (!video || !(video.videoWidth > 0) || video.readyState < 2) return false;
  const track = getOcclusionTrack({ trackKey: entry.trackKey });
  if (!track) return false;
  // The span is on the timeline; the subject's mask is in the ORIGINAL's time (V2.5.0).
  const mask = getMaskAt(entry.trackKey, track, pictureSourceAt(time));
  if (!mask) return false;

  // Sized from the VIDEO, never from this canvas: the canvas is display:none
  // until the first time it paints, and a hidden element measures 0×0 — so
  // the first frame of every occlusion used to be painted into a 1×1 canvas,
  // which was then shown stretched over the whole picture for a frame (the
  // "flash" as text went behind someone). The video shares this canvas's box
  // (every other layer sizes the same way — see preview.js's
  // prepareGraphicsCanvas) and is always laid out.
  const rect = video.getBoundingClientRect();
  if (!(rect.width > 0) || !(rect.height > 0)) return false;
  const dpr = window.devicePixelRatio || 1;
  const W = Math.max(1, Math.round(rect.width * dpr));
  const H = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, W, H);

  const placement = currentPlacement(time);
  // The edge softening this subject's relationships ask for (the strongest
  // of them, so one setting never quietly undoes another's).
  const mine = occlusionsNow().filter((r) => r.trackKey === entry.trackKey && r.enabled !== false);
  const feather = Math.max(0, ...mine.map((r) => r.feather || 0), 0);
  const grow = Math.max(0, ...mine.map((r) => r.grow ?? 0), 0);
  const a = { x: mask.frame.x, y: mask.frame.y };
  const b = { x: mask.frame.x + mask.frame.width, y: mask.frame.y };
  const toCanvas = (p) => { const q = videoTransformFor(placement, W, H); return { x: q[0] * p.x + q[2] * p.y + q[4], y: q[1] * p.x + q[3] * p.y + q[5] }; };
  const ca = toCanvas(a);
  const cb = toCanvas(b);
  const frameCanvasWidth = Math.hypot(cb.x - ca.x, cb.y - ca.y);
  const alpha = maskWithEdges(mask, { expand: grow, feather }, effectUnit(W, H), frameCanvasWidth);

  if (!scratch) scratch = document.createElement('canvas');
  if (scratch.width !== W) scratch.width = W;
  if (scratch.height !== H) scratch.height = H;
  const sc = scratch.getContext('2d');
  sc.setTransform(1, 0, 0, 1, 0, 0);
  sc.globalCompositeOperation = 'source-over';
  sc.clearRect(0, 0, W, H);
  sc.setTransform(...videoTransformFor(placement, W, H));
  // The subject in the video's colour (V2.9.27), as the export cuts it from the coloured video.
  drawVideoAdjusted(sc, video, [0, 0, 1, 1]);
  sc.setTransform(1, 0, 0, 1, 0, 0);
  sc.globalCompositeOperation = 'destination-in';
  drawMaskAlpha(sc, mask, alpha, placement, W, H, (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; });
  sc.globalCompositeOperation = 'source-over';
  ctx.drawImage(scratch, 0, 0);
  // Inside a layout's window, as the video is (shared/layout.js).
  clipToLayout(ctx, drawnVideoTransform().layouts, time, W, H);
  return true;
}

// --- The export ---------------------------------------------------------------------

/**
 * The relationships for the export, and the masks they need. Nothing at all
 * for a project without occlusion, so its payload is what it was.
 */
export function occlusionsPayload() {
  const relations = occlusionsNow().filter((r) => r.enabled !== false && isOcclusionLinked(r));
  if (!relations.length) return {};
  const keys = occlusionTrackKeys(relations);
  const occlusionTracks = {};
  keys.forEach((k) => { if (appState.objectTracks?.[k]) occlusionTracks[k] = appState.objectTracks[k]; });
  // ...and the masks themselves: the same bytes the preview reads.
  return { occlusions: relations, occlusionTracks, occlusionSegmentations: segmentationPayloadFor(keys) };
}
registerStyleParamsExtra(occlusionsPayload);

/** Loads the masks an export will need (they live in IndexedDB and may not be in memory). */
export function prepareOcclusionsForExport() {
  return awaitSegmentations(occlusionTrackKeys(occlusionsNow().filter((r) => r.enabled !== false && isOcclusionLinked(r))));
}

/** Debug/test aid: which layers are behind which subject at `time`, as the preview sees it. */
export function debugOcclusionAt(time) {
  return occlusionsNow()
    .filter((r) => isOcclusionActive(r, time) && canOcclude(r.trackKey))
    .map((r) => ({ id: r.id, trackKey: r.trackKey, mode: r.mode, layerIds: r.layerIds, hasMask: !!getMaskAt(r.trackKey, getOcclusionTrack(r), pictureSourceAt(time)) }));
}

export { OCCLUSION_MODES, getTrackAtTime };

/**
 * The subjects a layer can actually be put behind: tracked for THIS video and
 * segmented. A track without a segmentation is left out — there would be no
 * pixels to hide behind, and offering it would promise something that does
 * nothing.
 */
export function availableSubjects() {
  const tracks = appState.objectTracks || {};
  return Object.keys(tracks)
    .filter((trackKey) => canOcclude(trackKey))
    .map((trackKey) => ({ trackKey, label: tracks[trackKey].label || 'Object', track: tracks[trackKey] }));
}
