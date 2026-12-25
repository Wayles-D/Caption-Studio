/**
 * OBJECT-AWARE EFFECTS in the editor — putting an outline, glow, spotlight or
 * blur on a TRACKED object, editing it, and drawing it in the preview. The
 * model, the policy, the geometry and the drawing are shared/objects/
 * effects.js — the same ones the exporter runs.
 *
 *   select an object → track it (objectTracking.js) → addObjectEffect('glow')
 *   → the glow follows the track: no keyframes.
 *
 * An effect FOLLOWS its track by key (appState.objectTracks[effect.trackKey]),
 * never a copy of it, so re-tracking an object moves every effect on it, and
 * every effect on one object reads the one cached track. A track that no
 * longer applies (another video, another tracker version) leaves its effects
 * UNLINKED: kept, listed, but drawn nowhere — never at stale positions.
 *
 * Every write goes through updateState: objectEffects is a document key
 * (src/store/objectStore.js), so edits are undoable and saved with the
 * project. Gestures write with recordHistory:false while live and commit once.
 */
import { appState, updateState, registerStyleParamsExtra } from '../state.js';
import {
  createObjectEffect, normalizeObjectEffect, flickerBurstKeyframes, OBJECT_EFFECT_TYPES, OBJECT_EFFECT_LABELS, MIN_EFFECT_DURATION,
  resolveObjectEffects, drawObjectEffects, trackedRegionAt, effectUnit, MASK_EFFECT_TYPES, effectMaskTrackKeys, EFFECT_DEFAULTS
} from '../../../shared/objects/effects.js';
import { isTrackValidFor } from '../../../shared/objects/tracking.js';
import { getCacheKey } from './objectDetection.js';
import { getSelectedTrack, getSelectedTrackKey } from './objectTracking.js';
import { currentPlacement } from './objectOverlay.js';
import { getPlayheadTime } from './textElements.js';
import { routeEffectEdit } from '../../../shared/objects/effectKeyframes.js';
import { shiftForNewStart } from '../../../shared/layerKeyframes.js';
import { getCanvasContentRect } from '../utils/canvasGeometry.js';
import * as subject from '../../../shared/objects/subject.js';
import { getMaskAt, getSegmentationFor, segmentationPayloadFor, awaitSegmentations } from './objectSegmentation.js';
import { segmentationCovers } from '../../../shared/objects/segmentation.js';
import { getImagePicture } from './imageLayers.js';
import { getTimelineDuration, getPicturePlayer, pictureSourceAt, isPictureBlankAt } from '../timelineClock.js';
import { getCutsWithEffects } from './cutEffects.js';
import { cutFlashObjectEffects } from '../../../shared/cutEffects.js';
import { REVEAL_PRESETS, revealTotal } from '../../../shared/objects/reveal.js';
import { drawVideoAdjusted } from './videoAdjustDraw.js';
import { glassLayers, glassSigmas, drawGlassMasks, isGlassOnAt } from '../../../shared/glassLayers.js';

/**
 * The segmentation mask an effect's object has at `time` — what subject
 * isolation needs and the box-shaped effects don't. Null (nothing drawn)
 * where the object has no mask: see shared/objects/subject.js.
 */
function maskForEffect(effect, time) {
  const track = getEffectTrack(effect);
  return track ? getMaskAt(effect.trackKey, track, time) : null;
}

/** Whether the effect's object has a segmentation spanning `time` (V2.9.39: a flash draws nothing where it is hidden, not a box). */
function shapeCoveredFor(effect, time) {
  const track = getEffectTrack(effect);
  return !!track && segmentationCovers(getSegmentationFor(effect.trackKey, track), time);
}

function videoDuration() {
  // The TIMELINE's length (the edited video's — src/js/timelineClock.js).
  const d = getTimelineDuration();
  return d > 0 ? d : (appState.videoDuration || 0);
}

function clampToTimeline(time) {
  const d = videoDuration();
  return Math.max(0, d > 0 ? Math.min(d, time) : time);
}

export function getObjectEffects() {
  return appState.objectEffects || [];
}

/**
 * The objects tracked in this video, as a Subject flash picks them:
 * [{ trackKey, label }] — only tracks that still belong to this video.
 */
export function getTrackedObjects() {
  return Object.entries(appState.objectTracks || {})
    .filter(([trackKey]) => getEffectTrack({ trackKey }))
    .map(([trackKey, track]) => ({ trackKey, label: track.label || 'Object', startTime: track.startTime, endTime: track.endTime }));
}

let flashMemo = { cuts: null, tracks: null, effects: [] };
/** The Subject flashes at the cuts now, as object effects (shared/cutEffects.js cutFlashObjectEffects). */
export function getCutFlashEffects() {
  const cuts = getCutsWithEffects();
  if (!cuts.some((c) => c.type === 'subject-flash')) return [];
  if (flashMemo.cuts !== cuts || flashMemo.tracks !== appState.objectTracks) {
    flashMemo = { cuts, tracks: appState.objectTracks, effects: cutFlashObjectEffects(cuts, getTrackedObjects()).map(normalizeObjectEffect).filter(Boolean) };
  }
  return flashMemo.effects;
}

export function getObjectEffect(id) {
  return getObjectEffects().find((e) => e.id === id) || null;
}

export function getSelectedObjectEffect() {
  return getObjectEffect(appState.selectedObjectEffectId);
}

/** The track an effect follows — or null when it is missing or no longer applies to this video. */
export function getEffectTrack(effect) {
  const track = effect ? appState.objectTracks?.[effect.trackKey] : null;
  if (!track || !isTrackValidFor(track, effect.trackKey)) return null;
  return track.source?.detectionCacheKey === getCacheKey() ? track : null;
}

export function isEffectLinked(effect) {
  return !!getEffectTrack(effect);
}

/** The effects on the selected object's track. */
export function getSelectedObjectEffects() {
  const key = getSelectedTrackKey();
  return key ? getObjectEffects().filter((e) => e.trackKey === key) : [];
}

// --- Editing -------------------------------------------------------------------------

/**
 * A new effect on the SELECTED object's track: from the playhead (or the
 * track's start, if the playhead is outside it) to the track's end — its own
 * span, trimmed like any clip, never forced to cover the whole track.
 */
export function addObjectEffect(type, { start = getPlayheadTime() } = {}) {
  if (!OBJECT_EFFECT_TYPES.includes(type)) return null;
  const track = getSelectedTrack();
  const trackKey = getSelectedTrackKey();
  if (!track || !trackKey) return null;
  const inside = start >= track.startTime && start < track.endTime - MIN_EFFECT_DURATION;
  const from = inside ? start : track.startTime;
  let effect = createObjectEffect({ type, trackKey, label: track.label || 'Object', start: from, end: Math.max(from + 0.5, track.endTime) });
  // A flicker comes with its keyframes (V2.9.37): one burst of on/off at its
  // start, to move, delete, add to or repeat ("Add a flicker here"). No fade:
  // the keyframes do the timing, and a fade would dim its first flash.
  if (type === 'flicker') {
    effect = normalizeObjectEffect({
      ...effect, fade: 0, fadeIn: 0, fadeOut: 0,
      keyframes: flickerBurstKeyframes([], 0, effect.appearance.opacity, effect.end - effect.start)
    }) || effect;
  }
  // A flicker reveal is as long as its timings, and never fades: it starts dark.
  if (type === 'reveal') effect = normalizeObjectEffect({ ...effect, ...revealFit(effect, effect.appearance) }) || effect;
  updateState({ objectEffects: [...getObjectEffects(), effect] }, { recordHistory: true });
  selectObjectEffect(effect.id);
  return effect;
}

/** A flicker reveal's length from its timings (inside the video), with no fade. */
function revealFit(effect, appearance) {
  const d = videoDuration();
  const end = effect.start + Math.max(MIN_EFFECT_DURATION, revealTotal(appearance));
  return { end: d > 0 ? Math.min(d, end) : end, fade: 0, fadeIn: 0, fadeOut: 0 };
}

/**
 * Flicker reveal (V2.9.68): one of its styles, or a change to its timings,
 * keeps the effect exactly as long as the reveal takes. One Undo. A changed
 * setting makes the style 'custom' unless a style is being picked.
 */
export function setRevealLook(id, fields, options) {
  const effect = getObjectEffect(id);
  if (!effect || effect.type !== 'reveal') return null;
  const appearance = { ...effect.appearance, preset: 'custom', ...fields };
  return updateObjectEffect(id, { appearance, ...revealFit(effect, appearance) }, options);
}

export function applyRevealPreset(id, presetId) {
  const preset = REVEAL_PRESETS.find((p) => p.id === presetId);
  return preset ? setRevealLook(id, { ...preset.values, preset: preset.id }) : null;
}

/**
 * One more flicker burst on a Flicker effect, starting at `time` (the
 * playhead by default): its on/off keyframes go in, ON as bright as its
 * brightest keyframe so far (the Opacity the creator settled on), or its
 * Opacity. One Undo. Null when `time` is outside the effect.
 */
export function addFlickerBurst(id, time = getPlayheadTime()) {
  const effect = getObjectEffect(id);
  if (!effect || effect.type !== 'flicker' || time < effect.start - 1e-6 || time > effect.end + 1e-6) return null;
  const length = effect.end - effect.start;
  const ons = (effect.keyframes || []).map((k) => k.values?.opacity).filter((v) => Number.isFinite(v) && v > 0);
  const on = ons.length ? Math.max(...ons) : effect.appearance.opacity;
  const keyframes = flickerBurstKeyframes(effect.keyframes, Math.max(0, time - effect.start), on, length);
  return updateObjectEffect(id, { keyframes });
}

/** Replaces top-level fields (start, end, enabled, fade, type...). */
export function updateObjectEffect(id, patch, { recordHistory = true } = {}) {
  const list = getObjectEffects();
  const idx = list.findIndex((e) => e.id === id);
  if (idx === -1) return null;
  const merged = { ...list[idx], ...patch };
  // A change of type starts from that type's look.
  if (patch.type && patch.type !== list[idx].type && !patch.appearance) {
    delete merged.appearance;
    if (patch.type === 'reveal') Object.assign(merged, revealFit(merged, EFFECT_DEFAULTS.reveal));
  }
  const next = list.slice();
  // Keyframed (V2.9.1): a changed look becomes a keyframe at the playhead.
  next[idx] = normalizeObjectEffect('keyframes' in patch ? merged : routeEffectEdit(list[idx], merged, getPlayheadTime())) || list[idx];
  updateState({ objectEffects: next }, { recordHistory });
  return next[idx];
}

/** Merges into the effect's appearance. */
export function patchObjectEffectAppearance(id, fields, options) {
  const effect = getObjectEffect(id);
  if (!effect) return null;
  return updateObjectEffect(id, { appearance: { ...effect.appearance, ...fields } }, options);
}

export function moveObjectEffect(id, start, options) {
  const effect = getObjectEffect(id);
  if (!effect) return null;
  const length = effect.end - effect.start;
  const d = videoDuration();
  const maxStart = d > 0 ? Math.max(0, d - length) : Number.MAX_SAFE_INTEGER;
  const nextStart = Math.max(0, Math.min(maxStart, start));
  return updateObjectEffect(id, { start: nextStart, end: nextStart + length }, options);
}

export function trimObjectEffect(id, edge, time, options) {
  const effect = getObjectEffect(id);
  if (!effect) return null;
  const t = clampToTimeline(time);
  if (edge === 'start') {
    // Its keyframes stay where they are on the timeline (they count from its start).
    const start = Math.min(t, effect.end - MIN_EFFECT_DURATION);
    return updateObjectEffect(id, { start, ...shiftForNewStart(effect, start) }, options);
  }
  return updateObjectEffect(id, { end: Math.max(t, effect.start + MIN_EFFECT_DURATION) }, options);
}

export function removeObjectEffect(id) {
  const list = getObjectEffects();
  if (!list.some((e) => e.id === id)) return;
  updateState({
    objectEffects: list.filter((e) => e.id !== id),
    ...(appState.selectedObjectEffectId === id ? { selectedObjectEffectId: null } : {})
  }, { recordHistory: true });
}

export function removeSelectedObjectEffect() {
  const id = appState.selectedObjectEffectId;
  if (!id || !getObjectEffect(id)) return false;
  removeObjectEffect(id);
  return true;
}

/** Makes an effect THE selection — every other selection is released in the same write. */
export function selectObjectEffect(id) {
  if (!id) {
    if (appState.selectedObjectEffectId) updateState({ selectedObjectEffectId: null }, { recordHistory: false });
    return;
  }
  updateState({
    selectedObjectEffectId: id,
    selectedShapeLayerId: null,
    selectedImageLayerId: null,
    selectedTextElementId: null,
    selectedCaptionEventId: null,
    selectedAudioClipId: null
  }, { recordHistory: false });
}

export function describeObjectEffect(effect) {
  return `${OBJECT_EFFECT_LABELS[effect.type] || effect.type} · ${effect.label || 'Object'}`;
}

// --- Export ----------------------------------------------------------------------------

/**
 * The effects for the export, and ONLY the tracks they follow — none of the
 * detections, none of the other tracks. Nothing at all for a project without
 * effects, so its payload is what it was before effects existed.
 */
export function objectEffectsPayload() {
  // Subject flashes at cuts (V2.9.37) go out as ordinary effects: the export
  // draws them as it draws every other one.
  const effects = [...getObjectEffects(), ...getCutFlashEffects()].filter((e) => e.enabled !== false && isEffectLinked(e));
  if (!effects.length) return {};
  const objectEffectTracks = {};
  effects.forEach((e) => { objectEffectTracks[e.trackKey] = appState.objectTracks[e.trackKey]; });
  // SUBJECT ISOLATION also needs the object's pixels: the segmentations of
  // the tracks whose effects replace a background, and only those. Every
  // other project's payload is exactly what it was.
  const maskTracks = effectMaskTrackKeys(effects);
  const objectSegmentations = maskTracks.length ? segmentationPayloadFor(maskTracks) : {};
  return {
    objectEffects: effects,
    objectEffectTracks,
    ...(Object.keys(objectSegmentations).length ? { objectSegmentations } : {})
  };
}

/**
 * The tracks whose effects need masks — what an export must have loaded
 * before it reads the payload (objectSegmentation.js's awaitSegmentations).
 */
export function maskTrackKeys() {
  return effectMaskTrackKeys([...getObjectEffects(), ...getCutFlashEffects()].filter((e) => e.enabled !== false && isEffectLinked(e)));
}

/** Loads whatever the next export will need, so it never goes out without its masks. */
export function prepareObjectEffectsForExport() {
  return awaitSegmentations(maskTrackKeys());
}
registerStyleParamsExtra(objectEffectsPayload);

// --- The preview ------------------------------------------------------------------------

/** The linked, enabled effects and their tracks, as resolveObjectEffects takes them. */
function linkedEffects() {
  const tracks = new Map();
  const effects = [];
  [...getObjectEffects(), ...getCutFlashEffects()].forEach((e) => {
    if (e.enabled === false) return;
    const track = getEffectTrack(e);
    if (!track) return;
    tracks.set(e.trackKey, track);
    effects.push(e);
  });
  return { effects, tracks };
}

let blurScratch = null;

/**
 * The preview's blur: the VIDEO, placed as the composition places it, through
 * a Gaussian filter — the same sigma the export's gblur gets — then cut to
 * the region. Filtered on a scratch copy at most 720px on its long side (a
 * blur loses nothing at lower resolution, and a full-size filter every
 * frame of playback is what makes a preview stutter).
 */
function makePreviewBlur(video, placement, canvasWidth, canvasHeight) {
  return (ctx, traceClip, sigma, alpha, shapedLayer = null) => {
    if (!(video?.videoWidth > 0) || video.readyState < 2) return;
    const k = canvasWidth / placement.canvasWidth;
    const t = placement.transform;
    const bw = placement.boxWidth * k;
    const bh = placement.boxHeight * k;
    const cx = canvasWidth / 2 + (t.offsetXPct / 100) * canvasWidth;
    const cy = canvasHeight / 2 + (t.offsetYPct / 100) * canvasHeight;
    if (!blurScratch) blurScratch = document.createElement('canvas');
    const scale = Math.min(1, 720 / Math.max(canvasWidth, canvasHeight));
    const sw = Math.max(1, Math.round(canvasWidth * scale));
    const sh = Math.max(1, Math.round(canvasHeight * scale));
    if (blurScratch.width !== sw) blurScratch.width = sw;
    if (blurScratch.height !== sh) blurScratch.height = sh;
    const sc = blurScratch.getContext('2d');
    sc.setTransform(1, 0, 0, 1, 0, 0);
    sc.clearRect(0, 0, sw, sh);
    sc.setTransform(scale, 0, 0, scale, 0, 0);
    sc.translate(cx, cy);
    sc.rotate((t.rotation * Math.PI) / 180);
    sc.scale(t.scale, t.scale);
    sc.globalAlpha = Math.max(0, Math.min(1, (t.opacity ?? 100) / 100));
    // In the video's colour, then blurred (V2.9.27) — the export's order.
    drawVideoAdjusted(sc, video, [-bw / 2, -bh / 2, bw, bh], `blur(${(sigma * scale).toFixed(2)}px)`);
    sc.filter = 'none';
    ctx.save();
    if (shapedLayer) {
      // The object's own shape: the blurred copy kept only where the mask is.
      const cut = document.createElement('canvas');
      cut.width = canvasWidth;
      cut.height = canvasHeight;
      const cc = cut.getContext('2d');
      cc.drawImage(blurScratch, 0, 0, sw, sh, 0, 0, canvasWidth, canvasHeight);
      cc.globalCompositeOperation = 'destination-in';
      cc.drawImage(shapedLayer, 0, 0);
      cc.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = alpha;
      ctx.drawImage(cut, 0, 0);
    } else {
      traceClip();
      ctx.clip();
      ctx.globalAlpha = alpha;
      ctx.drawImage(blurScratch, 0, 0, sw, sh, 0, 0, canvasWidth, canvasHeight);
    }
    ctx.restore();
  };
}

let subjectScratch = null;

/**
 * SUBJECT ISOLATION in the preview (shared/objects/subject.js): the
 * background over the video's rectangle, then the video's own pixels back on
 * top through the mask. The same two draws the export makes, in the same
 * order — here straight onto the effects canvas, which sits directly on the
 * video.
 *
 * The subject is the VIDEO, placed exactly as the composition places it, cut
 * out with the mask: drawn on a scratch canvas and cut with
 * 'destination-in', because a canvas has no "draw this image through that
 * alpha" in one call.
 */
function drawSubjects(ctx, subjects, { video, placement, canvasWidth, canvasHeight, canvasBackground, cornerRadiusPct, time }) {
  if (!subjects.length || !(video?.videoWidth > 0) || video.readyState < 2) return;
  const make = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  subjects.forEach(({ effect, state, mask, alpha }) => {
    const image = effect.appearance.mode === 'image' && effect.appearance.imageAssetId
      ? getImagePicture(effect.appearance.imageAssetId)
      : null;
    // An image that hasn't loaded yet: nothing is drawn rather than a wrong
    // background flashing up — the next frame has it.
    if (effect.appearance.mode === 'image' && !image) return;
    const background = {
      appearance: effect.appearance, presence: state.presence, placement, canvasWidth, canvasHeight, image, canvasBackground, cornerRadiusPct, time
    };
    // A SILHOUETTE: the person as a flat shape over the background — the
    // video's own pixels are not put back (the export draws it the same way).
    if (effect.appearance.subject === 'silhouette') {
      subject.drawSubjectBackground(ctx, background);
      subject.drawSubjectSilhouette(ctx, {
        mask, alpha, color: effect.appearance.subjectColor, presence: state.presence, placement, canvasWidth, canvasHeight, createCanvas: make
      });
      return;
    }
    if (!subjectScratch) subjectScratch = document.createElement('canvas');
    if (subjectScratch.width !== canvasWidth) subjectScratch.width = canvasWidth;
    if (subjectScratch.height !== canvasHeight) subjectScratch.height = canvasHeight;
    const sc = subjectScratch.getContext('2d');
    sc.setTransform(1, 0, 0, 1, 0, 0);
    sc.globalCompositeOperation = 'source-over';
    sc.clearRect(0, 0, canvasWidth, canvasHeight);
    // The video where the composition puts it...
    const t = subject.videoTransformFor(placement, canvasWidth, canvasHeight);
    sc.setTransform(...t);
    // ...in the video's colour (V2.9.27).
    drawVideoAdjusted(sc, video, [0, 0, 1, 1]);
    sc.setTransform(1, 0, 0, 1, 0, 0);
    // ...kept only where the mask is.
    sc.globalCompositeOperation = 'destination-in';
    subject.drawMaskAlpha(sc, mask, alpha, placement, canvasWidth, canvasHeight, make);
    sc.globalCompositeOperation = 'source-over';

    subject.drawSubjectBackground(ctx, background);
    ctx.globalAlpha = Math.max(0, Math.min(1, state.presence));
    ctx.drawImage(subjectScratch, 0, 0);
    ctx.globalAlpha = 1;
  });
}

let lastDrawn = false;

/**
 * Draws every effect on screen at `time` on the preview's effects canvas —
 * directly above the video, beneath every other layer, where the export
 * composites them. Called with every preview redraw (preview.js).
 */
export function syncObjectEffectsCanvas(time) {
  const canvas = document.getElementById('object-effects-canvas');
  if (!canvas) return;
  try {
    const { effects, tracks } = linkedEffects();
    // GLASS (V2.9.30, shared/glass.js): the video blurred behind glass
    // graphics, shapes and picture cards — here, on the video, beneath every
    // layer, where the export's masked blur goes too.
    const glass = isPictureBlankAt(time) ? [] : glassLayers(appState).filter((item) => isGlassOnAt(item, time));
    const rect = getCanvasContentRect();
    if ((!effects.length && !glass.length) || !rect || rect.width <= 0) {
      if (lastDrawn) {
        canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
        lastDrawn = false;
      }
      canvas.classList.remove('active');
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(rect.width * dpr);
    const H = Math.round(rect.height * dpr);
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    canvas.classList.add('active');
    lastDrawn = glass.length > 0;
    if (glass.length) drawGlassBlur(ctx, glass, time, W, H);
    if (!effects.length) return;
    // Placed on the timeline, following an object tracked in the ORIGINAL
    // (V2.5.0): read at both times. Inside a deleted piece left as a gap the
    // object is not on screen, so nothing is drawn.
    const resolved = isPictureBlankAt(time) ? [] : resolveObjectEffects(effects, tracks, time, currentPlacement, W, H, undefined, maskForEffect, pictureSourceAt(time), shapeCoveredFor);
    lastDrawn = lastDrawn || resolved.length > 0;
    if (!resolved.length) return;
    const placement = currentPlacement(time);
    // Subject isolation FIRST: it replaces the video's own pixels, and every
    // other effect belongs on top of the result (the same order the export
    // composites in).
    const subjects = subject.resolveSubjects(resolved, maskForEffect, time, placement, W, H, effectUnit(W, H));
    drawSubjects(ctx, subjects, {
      video: getPicturePlayer(),
      placement,
      canvasWidth: W,
      canvasHeight: H,
      canvasBackground: appState.composition?.background?.color || '#000000',
      // The video's own rounded corners: the new background stops where they do.
      cornerRadiusPct: appState.videoStyle?.cornerRadius || 0,
      // A wave moves with the timeline.
      time
    });
    drawObjectEffects(ctx, resolved, {
      canvasWidth: W,
      canvasHeight: H,
      createOffscreenCanvas: (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; },
      drawBlurred: makePreviewBlur(getPicturePlayer(), placement, W, H)
    });
  } catch (err) {
    // An effect that cannot be drawn costs the effects, never the editor.
    console.warn('[Objects] Effects could not be drawn:', err);
    try { canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height); } catch { /* nothing more to do */ }
  }
}

let glassMaskScratch = null;

/**
 * The video blurred through each glass layer's surface: one mask per frost
 * strength, drawn by the layers' own painting code (shared/glassLayers.js),
 * then the preview's blur — the object blur's own — laid through it.
 */
function drawGlassBlur(ctx, items, time, W, H) {
  const placement = currentPlacement(time);
  const blur = makePreviewBlur(getPicturePlayer(), placement, W, H);
  if (!glassMaskScratch) glassMaskScratch = document.createElement('canvas');
  const m = glassMaskScratch;
  if (m.width !== W) m.width = W;
  if (m.height !== H) m.height = H;
  const mc = m.getContext('2d');
  const createOffscreenCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  glassSigmas(items, W).forEach((sigma) => {
    mc.setTransform(1, 0, 0, 1, 0, 0);
    mc.clearRect(0, 0, W, H);
    drawGlassMasks(mc, items, { canvasWidth: W, canvasHeight: H, time, sigma, createOffscreenCanvas });
    blur(ctx, null, sigma, 1, m);
  });
}

/** Debug/test aid: what the preview draws at `time` — each effect's region in canvas px. */
export function debugEffectRegions(time) {
  const canvas = document.getElementById('object-effects-canvas');
  const { effects, tracks } = linkedEffects();
  if (!canvas) return [];
  return resolveObjectEffects(effects, tracks, time, currentPlacement, canvas.width, canvas.height, undefined, maskForEffect, pictureSourceAt(time), shapeCoveredFor)
    .map(({ effect, state, geometry }) => ({ id: effect.id, type: effect.type, presence: state.presence, state: state.state, geometry }));
}

/** Debug/test aid: the tracked box (video space) every effect on `trackKey` reads at `time`. */
export function debugTrackedBox(trackKey, time) {
  const track = getEffectTrack({ trackKey });
  return track ? trackedRegionAt(track, time)?.box || null : null; // (the box is the same for every type)
}
