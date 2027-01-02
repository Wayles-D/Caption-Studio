/**
 * Milestone 2: server-side frame generation for the shared graphics renderer
 * (shared/captionGraphics.js). Renders one transparent PNG per timing slice
 * of a phrase — the SAME word-boundary slicing algorithm assWriter.js's
 * generateStaticHighlightDialogueEvents already uses for the ASS/karaoke
 * export (a slice per phrase.start/end + every word's own start/end, so a
 * redraw only happens exactly when the active word actually changes) — using
 * @napi-rs/canvas, a Canvas2D-compatible implementation with prebuilt
 * binaries (no native compile step, so it deploys on Render the same way
 * ffmpeg-static already does). Only re-rendering at word boundaries, rather
 * than every video frame, is what keeps this within the app's existing
 * memory budget (see backend/utils/ffmpeg.js's doc comments on the same
 * concern for the Unified Shadow layer).
 *
 * This module intentionally has no video-composition logic of its own — see
 * backend/utils/graphicsCompositor.js for turning these PNGs + timings into
 * the final video via FFmpeg. Caption Analysis → Layout/Timing (this file's
 * slicing) → Styling (getCSSPreviewFromConfig) → Graphics (drawCaptionFrame)
 * → Compositing (graphicsCompositor.js) stay separate, per the migration's
 * architecture.
 */
import fs from 'fs';
import path from 'path';
import { createCanvas } from '@napi-rs/canvas';
import { createFrameWriter } from './frameCanvas.js';
import { createDrawHelpers } from './drawHelpers.js';
import { getCSSPreviewFromConfig } from '../../shared/captionConfig.js';
import { drawCaptionWith3d, measureRollingStackFrameForExport, canDrawCaptionFrame, isGraphicsRendererDefault, drawCaptionFrameForExport, drawRollingStackFrameForExport, measureSentenceFrameForExport } from '../../shared/captionGraphics.js';
import { drawWithTransform3d, drawWithHomography, textOptsAtScale } from '../../shared/transform3d.js';
import { buildRollingStackWindowSlices } from '../../shared/rollingStack.js';
import { resolvePhraseParams, resolveWordOverride, getPhraseTransformKey, phraseFadeSpans } from '../../shared/captionTransform.js';
import { motionsFromParams, motionsFromWordOverride, motionActiveSpans } from '../../shared/motion/motion.js';
import { textMotionActiveSpans, textMotionExtrasSpans } from '../../shared/motion/textMotion.js';
import { wordMotionParams, wordMarkSpans, wordMotionOwn } from '../../shared/motion/wordMotion.js';
import { textCurveMotionSpans } from '../../shared/textCurve.js';
import { paintScene, sceneMotionSpans, withScenePushes } from '../../shared/scene.js';
import { prepareSceneFrames, sceneFrameReader } from './sceneFrames.js';
import { layoutsOf, clipToLayout } from '../../shared/layout.js';
import { cutsWithEffects, cutEffectScenes, withCutZooms, withoutCutPushes } from '../../shared/cutEffects.js';
import { captionBlendLayers, captionLayerParams } from '../../shared/wordBlend.js';
import { wordPathOf, wordPathAt, wordPathTimes, wordsGoBehind, lineSpan } from '../../shared/wordPath.js';
import { keywordIconSpans } from '../../shared/motion/keywordIcons.js';
import { normalizeListList, listBoundaryTimes, listMotionSpans, drawListLayer } from '../../shared/listCards.js';
import { emphasisSpans, hierarchySpans } from '../../shared/emphasisLayout.js';
import { getInterpolatedKeyframeTimeRange, getSteppedKeyframeTimes } from '../../shared/keyframes.js';
import {
  normalizeTextElementList,
  getActiveTextElements,
  getTextElementBoundaryTimes,
  textElementToPhrase,
  resolveTextElementParams,
  isTextElementRenderable,
  orderForCompositing,
  resolveTextElementTransform3d, textElement3dPlacement, textElementFadeSpans, textElementPinPlacement, textElementPinSpans } from '../../shared/textElement.js';
import { registerBackendCanvasFonts } from './graphicsFontLoader.js';
import { normalizeImageLayerList, getImageLayerBoundaryTimes, imageLayerMotionSpans, imageLayerFrameTimes, imageLayerSourceId, drawImageLayer } from '../../shared/imageLayer.js';
import { normalizeShapeLayerList, getShapeLayerBoundaryTimes, shapeLayerMotionSpans, drawShapeLayer } from '../../shared/shapeLayer.js';
import { normalizeGraphicLayerList, graphicLayerMotionSpans, drawGraphicLayer } from '../../shared/graphicLayer.js';
import { normalizeMotionLayerList, motionLayerMotionSpans, drawMotionLayer, motionLayerShowsVideo, motionLayerUsesCode, motionPictureId } from '../../shared/motionLayer.js';
import { loadMotionCode } from '../../shared/motionStudio/code.js';
import { exportGlyphs, loadMotionGlyphs } from './motionGlyphs.js';
import { solidReader } from './solidFrames.js';
import { glassLayers, glassSigmas, glassMotionSpans, drawGlassMasks, isGlassOnAt, glassItemSigma } from '../../shared/glassLayers.js';
import { withCaptionsBehind, resolveLayerStack, layerRuns } from '../../shared/visualLayers.js';
import { normalizeOcclusionList, occludedLayersAt, stackWithSubjects, isOcclusionActive, CAPTIONS_BEHIND_ID } from '../../shared/objects/occlusion.js';
import {
  normalizeObjectEffectList, resolveObjectEffects, drawObjectEffects, drawObjectEffectMasks, blurSigmas, objectEffectBoundaryTimes, effectUnit, MASK_EFFECT_TYPES, effectMaskTrackKeys
} from '../../shared/objects/effects.js';
import { resolveSubjects, drawSubjectBackground, drawSubjectSilhouette, drawMaskAlpha, hasBackgroundEffect, maskWithEdges } from '../../shared/objects/subject.js';
import { createMaskReader, getMaskAtTime, normalizeSegmentation, segmentationCovers } from '../../shared/objects/segmentation.js';
import { getTrackAtTime } from '../../shared/objects/tracking.js';
import { normalizeVideoStyle } from '../../shared/composition.js';
import { normalizeTrack } from '../../shared/objects/tracking.js';
import { videoToComposition } from '../../shared/objects/coordinates.js';
import { resolveVideoTransformAtTime } from '../../shared/videoTransform.js';
import { remapSourceTrack, timelineToSource } from '../../shared/timelineMap.js';
import { reportProgress, ExportCancelled } from './exportProgress.js';

/**
 * An edited video (V2.5.0): what a layer placed on the TIMELINE needs from
 * an object tracked in the ORIGINAL. The source moment a timeline moment
 * shows (null inside a deleted piece left as a gap: no object on screen),
 * and the cuts, where that moment jumps — a slice must never straddle one.
 */
function editTimes(edit) {
  if (!edit) return { sourceAt: (t) => t, cuts: [] };
  return {
    sourceAt: (t) => { const at = timelineToSource(edit.segments, t); return at.segment?.blank ? null : at.source; },
    cuts: edit.segments.slice(1).map((seg) => seg.timelineStart)
  };
}

/**
 * Whether a job with this style should render via the graphics pipeline
 * instead of ASS — delegates entirely to the shared
 * isGraphicsRendererDefault, the SAME check the frontend preview uses to
 * decide when to switch off the CSS/DOM renderer, so export can never go
 * live for a mode/preset the preview hasn't (see
 * shared/captionGraphics.js's canDrawCaptionFrame).
 */
export function canGenerateGraphicsFrames(params) {
  const cssConfig = getCSSPreviewFromConfig(params);
  return isGraphicsRendererDefault(cssConfig);
}

/**
 * Computes the same word-boundary time slices as assWriter.js's
 * generateStaticHighlightDialogueEvents (karaoke/instant/pop): the phrase's
 * own start/end plus every word's start/end, deduped, sorted, and paired
 * into adjacent [start, end) windows, dropping degenerate (<1ms) slices.
 */
function computeBoundarySlices(phrase) {
  const clamp = (t) => Math.max(phrase.start, Math.min(phrase.end, t));
  const boundarySet = new Set([phrase.start, phrase.end]);
  phrase.words.forEach((w) => {
    boundarySet.add(clamp(w.start));
    boundarySet.add(clamp(w.end));
  });
  const boundaries = Array.from(boundarySet).sort((a, b) => a - b);

  const slices = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i];
    const end = boundaries[i + 1];
    if (end - start < 0.001) continue;
    slices.push({ start, end });
  }
  return slices;
}

// Sampling used ONLY inside an active animation window (an entrance, or a
// keyframed stretch).
//
// With the output's frame rate known (buildFullTimelineSegments' frameRate —
// the rate the compositor lays these PNGs onto), samples sit ON that frame
// grid: one per output frame (V2.9.0: at every rate — it used to be capped at
// ~40 per second, so a 60fps export drew a keyframed move only on every other
// frame, steppier than the preview; only the moving stretches pay for it).
// Each sample is drawn at exactly the instant its
// frame shows, which is the instant the preview draws that frame at, so an
// exported entrance passes through the same positions the preview did.
//
// Without one it falls back to a fixed 60ms step. (That used to be the only
// mode: a 0.25s slide got four or five positions, each held for two frames
// and drawn up to 60ms before the frame that showed it — visibly steppier,
// and slightly behind, the preview.)
const ANIMATION_SAMPLE_STEP_SECONDS = 0.06;
const MAX_SAMPLES_PER_SECOND = 240;
// Set for the duration of one (synchronous) buildFullTimelineSegments call.
let sampleFps = null;
// The current build's frame writer (frameCanvas.js's createFrameWriter): hands
// out a clean canvas per frame and saves frames in the background. Like
// sampleFps it belongs to ONE build — builds are queued (see
// buildFullTimelineSegments), so two can never share it.
let frames = null;
// ...and its drawing helpers (drawHelpers.js), for the runs worth sharing out.
let helpers = null;
// A run is shared once it has taken this long here and has this much left, so
// a light project never starts a process.
const SHARE_AFTER_MS = 500;
const SHARE_WHEN_LEFT_MS = 1500;

function parseFrameRate(rate) {
  if (!rate) return null;
  const [n, d = '1'] = String(rate).split('/');
  const v = Number(n) / Number(d);
  return Number.isFinite(v) && v >= 5 && v <= 240 ? v : null;
}

/** Sample instants strictly inside (from, to) — see the note above. */
function animationSampleTimes(from, to) {
  const times = [];
  if (!(to > from)) return times;
  if (sampleFps) {
    const step = Math.max(1, Math.round(sampleFps / MAX_SAMPLES_PER_SECOND));
    // The first frame at or after `from`; a frame index, so it never drifts.
    let frame = Math.ceil(from * sampleFps - 1e-6);
    for (; frame / sampleFps < to - 1e-9; frame += step) {
      const t = frame / sampleFps;
      if (t > from + 1e-9) times.push(t);
    }
    return times;
  }
  for (let t = from + ANIMATION_SAMPLE_STEP_SECONDS; t < to - 1e-9; t += ANIMATION_SAMPLE_STEP_SECONDS) times.push(t);
  return times;
}

/**
 * Subdivides whichever boundary/window slices overlap an entrance
 * animation's own [animStart, animEnd) window into several fixed-step
 * sub-slices, leaving every slice OUTSIDE that window untouched. This is
 * what actually makes a caption's entrance animation visible in the
 * exported video: computeBoundarySlices/buildRollingStackWindowSlices are
 * intentionally coarse (one static PNG per word/chunk boundary, per this
 * module's memory-budget rationale) — animation frames need much finer
 * granularity, but ONLY for the brief window where the caption is actually
 * moving/fading, not for its entire (often multi-second) remaining lifetime.
 *
 * @param {{start:number,end:number}[]} slices - Time-ordered, non-overlapping, contiguous.
 * @param {number} animStart
 * @param {number} animEnd
 * @returns {{start:number,end:number}[]}
 */
/**
 * Cuts the slice containing `time` in two, so a frame boundary falls exactly
 * there. That is all a STEPPED property needs: the value holds right up to the
 * instant it changes, so one boundary expresses it and every frame either side
 * is identical to its neighbours.
 */
function splitSlicesAt(slices, time) {
  if (!Number.isFinite(time)) return slices;
  const result = [];
  for (const slice of slices) {
    if (time - slice.start >= 0.001 && slice.end - time >= 0.001) {
      result.push({ start: slice.start, end: time }, { start: time, end: slice.end });
    } else {
      result.push(slice);
    }
  }
  return result;
}

/** Dense sampling for what moves, one cut for what merely changes. */
function subdivideForKeyframes(slices, override) {
  let result = slices;
  const range = getInterpolatedKeyframeTimeRange(override);
  if (range) result = subdivideSlicesForAnimation(result, range.min, range.max);
  getSteppedKeyframeTimes(override).forEach((t) => { result = splitSlicesAt(result, t); });
  return result;
}

function subdivideSlicesForAnimation(slices, animStart, animEnd) {
  if (!(animEnd > animStart)) return slices;

  const result = [];
  for (const slice of slices) {
    const overlapStart = Math.max(slice.start, animStart);
    const overlapEnd = Math.min(slice.end, animEnd);

    if (!(overlapEnd > overlapStart)) {
      result.push(slice);
      continue;
    }

    if (slice.start < overlapStart) result.push({ start: slice.start, end: overlapStart });

    let t = overlapStart;
    for (const next of [...animationSampleTimes(overlapStart, overlapEnd), overlapEnd]) {
      if (next - t >= 0.001) result.push({ start: t, end: next });
      t = next;
    }

    if (slice.end > overlapEnd) result.push({ start: overlapEnd, end: slice.end });
  }
  return result;
}

/**
 * The stretches a word's own motions are actually moving over — the motion
 * system's own answer (shared/motion/motion.js: the windows the painter
 * evaluates them in, cut to their durations), so what is sampled densely
 * here is exactly what moves on screen.
 */
function wordAnimationSpans(word, container, override) {
  return motionActiveSpans(motionsFromWordOverride(override), word, container).filter((s) => s.end > s.start);
}

/**
 * Keyword editing scope's per-word animation (see shared/captionTransform.js's
 * resolveWordOverride and shared/captionGraphics.js's per-word paint blocks)
 * needs the exact same export-side subdivision treatment as the caption/
 * Rolling-Stack-window-level animation above — otherwise a word's own
 * animation would render as a single static frame in the exported video even
 * though it animates correctly in the live preview (the same bug class
 * already found and fixed once for caption-level animation). Every word that
 * carries its own animation override gets its OWN [start, start+duration)
 * window subdivided independently, on top of whatever the caller already
 * produced — subdivideSlicesForAnimation leaves everything outside a given
 * window untouched, so calling it once per animated word composes safely
 * regardless of how many (if any) words in a phrase have one.
 */
function subdivideForWordAnimations(slices, words, params, container, pathContainer = container) {
  let result = slices;
  (words || []).forEach((w) => {
    const override = resolveWordOverride(params, w.wordIndex);
    if (!override) return;
    wordAnimationSpans(w, container, override).forEach((win) => { result = subdivideSlicesForAnimation(result, win.start, win.end); });
    // Real timeline keyframes (see shared/keyframes.js) need the exact same
    // dense-sampling treatment as an entrance animation — otherwise a
    // word's keyframed position/scale/rotation/opacity would render as a
    // single static frame in the exported video despite animating correctly
    // in live preview.
    result = subdivideForKeyframes(result, override);
    // Moved by hand (V2.9.147, shared/wordPath.js): every frame of its
    // journey, and a cut exactly where it goes behind someone or comes out.
    const path = wordPathOf(params.captionTransforms, w.wordIndex);
    if (path) {
      const { span, cuts } = wordPathTimes(path, w, pathContainer);
      result = subdivideSlicesForAnimation(result, span.start, span.end);
      cuts.forEach((t) => { result = splitSlicesAt(result, t); });
    }
  });
  return result;
}

/**
 * Where each word's text motion (its caption's, or its own — V2.9.18,
 * shared/motion/wordMotion.js) is moving it: sampled densely, word by word.
 */
function wordTextMotionSpans(params, phrase) {
  return (phrase.words || []).flatMap((w, i) => {
    const p = wordMotionParams(params, w);
    return [...textMotionActiveSpans(p.textMotion, phrase, i), ...textMotionExtrasSpans(p.textMotionExit, p.textMotionLoop, phrase, i)];
  });
}

/**
 * Draws a caption track's frames (V2.9.136): `paint(canvas, shot)` puts the
 * caption on screen at shot.start on a clean canvas. All it needs is plain
 * data, so a drawing helper (drawHelper.js) opens the same painter.
 */
export function createCaptionPainter({ params, canvasWidth, canvasHeight }) {
  registerBackendCanvasFonts();
  const baseConfig = getCSSPreviewFromConfig(params);
  const paint = async (canvas, { start, phrase, key, chunks }) => {
    const ctx = canvas.getContext('2d');
    // Per-slice phrase-params resolution — the one place a phrase-level
    // keyframe actually gets its correct, time-varying value baked into the
    // frame (see resolvePhraseParams's optional currentTime argument).
    // Recomputing cssConfig too matters because position keyframes are
    // expressed as customPosX/customPosY, which getCSSPreviewFromConfig
    // bakes into fixed overlay anchors — the same pattern the live preview
    // already uses every render tick (see src/js/components/preview.js).
    const sliceParams = resolvePhraseParams(params, key, start);
    const frame = {
      canvasWidth,
      canvasHeight,
      currentTime: start,
      cssConfig: sliceParams === params ? baseConfig : getCSSPreviewFromConfig(sliceParams),
      params: sliceParams,
      createOffscreenCanvas: (w, h) => createCanvas(w, h)
    };
    // In 3D (V2.9.18): drawn flat, then projected — the preview's exact steps.
    if (chunks) drawCaptionWith3d(ctx, { ...frame, windowChunks: chunks, alignment: sliceParams.rollingStackAlignment }, drawRollingStackFrameForExport, measureRollingStackFrameForExport);
    else drawCaptionWith3d(ctx, { ...frame, activePhrase: phrase }, drawCaptionFrameForExport, measureSentenceFrameForExport);
  };
  return { paint, canvasWidth, canvasHeight };
}

// The frames of the track being built, gathered caption by caption and then
// drawn together (drawCaptionTrack), so the whole track can be shared out.
let gathering = null;

async function captionShots(shots, task) {
  if (gathering) gathering.push(...shots);
  else await drawShots(shots, task, createCaptionPainter(task));
  return shots.map(({ start, end, file }) => ({ start, end, file }));
}

/**
 * Draws a run of frames here, and hands the rest to the helpers once it is
 * clear there is enough left to be worth it. `onShot(shot)` as each is drawn.
 */
async function drawShots(shots, task, painter, helperTask = () => task, onShot = null) {
  const drawHere = async (shot) => {
    const canvas = await frames.canvas(task.canvasWidth, task.canvasHeight);
    await painter.paint(canvas, shot);
    frames.write(canvas, shot.file);
    onShot?.(shot);
  };
  const began = Date.now();
  for (let i = 0; i < shots.length; i += 1) {
    const spent = Date.now() - began;
    if (i && helpers && spent > SHARE_AFTER_MS && (spent / i) * (shots.length - i) > SHARE_WHEN_LEFT_MS) {
      for (const shot of await helpers.draw(helperTask(), shots.slice(i), onShot)) await drawHere(shot);
      break;
    }
    await drawHere(shots[i]);
  }
}

/**
 * Renders one transparent PNG per timing slice of `phrase` and writes them
 * into `outDir`. Each slice's frame is drawn at that slice's start time
 * (equivalent to any instant within [start, end) since, by construction, no
 * word's active/inactive state changes within a slice).
 *
 * @param {object} phrase - { start, end, words: [{word|text, start, end, isKeyword?}], breakAfterIndices? }
 * @param {object} params - RAW style params object (pre phrase-merge) — same object passed to getCSSPreviewFromConfig/getASSStyleFromConfig; this function resolves the phrase-specific merge itself, once statically for detection and once per slice for keyframe-correct rendering (see shared/captionTransform.js's resolvePhraseParams).
 * @param {number} canvasWidth - Output video's pixel width (frames are drawn 1:1, no scaling).
 * @param {number} canvasHeight - Output video's pixel height.
 * @param {string} outDir - Directory to write per-slice PNGs into (created if missing).
 * @param {object} [transformKeyPhrase=phrase] - The phrase whose getPhraseTransformKey identifies this target's captionTransforms entry — defaults to `phrase` itself (the normal sentence/rolling-stack case). Word Mode (see generateWordModePhraseFrames) passes the REAL multi-word phrase here while `phrase` is a synthetic single-word stand-in used only for boundary-slicing, so a phrase-level keyframe/override still resolves under the SAME key the live preview uses (which always keys off the real phrase — see src/js/components/preview.js).
 * @returns {{start:number, end:number, file:string}[]} Slices with absolute PNG file paths, in time order.
 */
export async function generatePhraseCaptionFrames(phrase, params, canvasWidth, canvasHeight, outDir, transformKeyPhrase = phrase) {
  registerBackendCanvasFonts();

  // Static (non-time-varying) phrase merge — used only for mode/preset
  // detection and boundary/animation-window computation below, none of
  // which needs to vary per-instant. Real timeline keyframes are resolved
  // fresh per SLICE further down (see the map() callback) — this is the fix
  // for a real gap: this function used to receive an already phrase-merged,
  // one-time-resolved params object, which made a phrase-level keyframe
  // impossible to animate across a phrase's own slices in export (it would
  // hold whatever value was true at the FIRST slice for the whole phrase).
  const staticPhraseParams = resolvePhraseParams(params, transformKeyPhrase);
  const cssConfig = getCSSPreviewFromConfig(staticPhraseParams);
  if (!canDrawCaptionFrame(cssConfig)) {
    throw new Error('generatePhraseCaptionFrames: unsupported preset/mode for the graphics renderer (see shared/captionGraphics.js canDrawCaptionFrame).');
  }

  fs.mkdirSync(outDir, { recursive: true });

  let slices = computeBoundarySlices(phrase);

  // Entrance animation (shared/motion) needs several sampled
  // frames across its own short window, not the single static frame each
  // boundary slice normally gets — see subdivideSlicesForAnimation's doc
  // comment. The SAME clamp-to-lifetime rule the motion evaluator applies at
  // draw time is applied here too, so the number of subdivided slices always
  // matches how long the animation will actually run.
  motionActiveSpans(motionsFromParams(staticPhraseParams), phrase).forEach((span) => {
    slices = subdivideSlicesForAnimation(slices, span.start, span.end);
  });
  // The Motion tool's style moving the words (V2.6.0): sampled densely while
  // any word is moving, exactly where the painter moves it.
  [...wordTextMotionSpans(staticPhraseParams, phrase), ...textCurveMotionSpans(staticPhraseParams, phrase), ...wordMarkSpans(staticPhraseParams, phrase), ...keywordIconSpans(staticPhraseParams, phrase), ...emphasisSpans(staticPhraseParams, phrase), ...hierarchySpans(staticPhraseParams, phrase), ...phraseFadeSpans(params, phrase, transformKeyPhrase)].forEach((span) => {
    slices = subdivideSlicesForAnimation(slices, span.start, span.end);
  });
  // Real timeline keyframes on the PHRASE itself (position/scale/rotation/
  // opacity) — same dense-sampling treatment as the entrance animation
  // above, over the union range of every keyframed property (see
  // shared/keyframes.js's getKeyframeTimeRange).
  const phraseOverride = params.captionTransforms?.[getPhraseTransformKey(transformKeyPhrase)];
  slices = subdivideForKeyframes(slices, phraseOverride);
  slices = subdivideForWordAnimations(slices, phrase.words, staticPhraseParams, phrase);

  // Named by its own start time (milliseconds), not a per-call index — this
  // function is called once per phrase into a SHARED outDir when building a
  // whole video's caption track (see buildFullTimelineSegments), and every
  // phrase's start time is unique across that video, so this can't collide
  // the way a phrase-local index would.
  return captionShots(slices.map((slice) => ({
    start: slice.start, end: slice.end, phrase, key: transformKeyPhrase, file: path.join(outDir, `slice-${Math.round(slice.start * 1000)}.png`)
  })), { params, canvasWidth, canvasHeight });
}

/**
 * Rolling Stack's frame generator — export counterpart to
 * generatePhraseCaptionFrames. Slices are window-boundary-based (see
 * shared/rollingStack.js's buildRollingStackWindowSlices — Active-Word
 * Selection), not per-word: a new PNG is only rendered when the on-screen
 * chunk window actually changes, which for typical 2-3-word chunks is far
 * fewer redraws than one-per-word, keeping this within the app's existing
 * memory budget the same way generatePhraseCaptionFrames does.
 *
 * @param {object} phrase - { start, end, words: [{word|text, start, end, isKeyword?}] }
 * @param {object} params - RAW style params (pre phrase-merge), including rollingStackLayerCount/rollingStackAlignment — see generatePhraseCaptionFrames's doc comment for why this function resolves the phrase merge itself rather than receiving it pre-resolved.
 * @param {number} canvasWidth - Output video's pixel width.
 * @param {number} canvasHeight - Output video's pixel height.
 * @param {string} outDir - Directory to write per-slice PNGs into (created if missing).
 * @returns {{start:number, end:number, file:string}[]}
 */
export async function generateRollingStackPhraseFrames(phrase, params, canvasWidth, canvasHeight, outDir) {
  registerBackendCanvasFonts();

  const staticPhraseParams = resolvePhraseParams(params, phrase);
  const cssConfig = getCSSPreviewFromConfig(staticPhraseParams);
  if (!canDrawCaptionFrame(cssConfig)) {
    throw new Error('generateRollingStackPhraseFrames: unsupported preset/mode for the graphics renderer (see shared/captionGraphics.js canDrawCaptionFrame).');
  }

  fs.mkdirSync(outDir, { recursive: true });

  const layerCount = staticPhraseParams.rollingStackLayerCount || 2;
  const windowSlices = buildRollingStackWindowSlices(phrase, layerCount);

  const motions = motionsFromParams(staticPhraseParams);
  const phraseOverride = params.captionTransforms?.[getPhraseTransformKey(phrase)];
  const phraseKfRange = getInterpolatedKeyframeTimeRange(phraseOverride);
  // What else moves in a Rolling Stack caption (V2.9.20, B1.4 — the painter's
  // paintRollingStackLines): marks and icons as they draw on, words with a
  // text motion of their own, the curve's motion.
  const rollingExtraSpans = [
    ...wordMarkSpans(staticPhraseParams, phrase),
    ...keywordIconSpans(staticPhraseParams, phrase),
    ...textCurveMotionSpans(staticPhraseParams, phrase),
    ...(phrase.words || []).flatMap((w, i) => {
      const own = wordMotionOwn(staticPhraseParams, w);
      if (!own.textMotion && !own.textMotionExit && !own.textMotionLoop) return [];
      return [...textMotionActiveSpans(own.textMotion, phrase, i), ...textMotionExtrasSpans(own.textMotionExit, own.textMotionLoop, phrase, i)];
    })
  ];
  const rollingSayingCuts = (phrase.words || [])
    .filter((w) => resolveWordOverride(staticPhraseParams, w.wordIndex)?.style?.sayingColor)
    .flatMap((w) => [w.start, w.end])
    .filter((t) => Number.isFinite(t));

  // Each window slice's own active (last) chunk is what entered the frame at
  // that slice's start — see shared/captionGraphics.js's
  // renderRollingStackResolvedFrame doc comment. Unlike sentence mode (one
  // phrase-wide animation window), Rolling Stack re-triggers the entrance
  // once per window change, so each slice gets its OWN animation window,
  // subdivided independently, then flattened back into one time-ordered list.
  const slices = windowSlices.flatMap((slice) => {
    let subSlices = [{ start: slice.start, end: slice.end }];
    const activeChunk = slice.chunks[slice.chunks.length - 1];
    motionActiveSpans(motions, activeChunk).forEach((span) => {
      subSlices = subdivideSlicesForAnimation(subSlices, span.start, span.end);
    });
    // Real timeline keyframes on the phrase itself — same treatment as
    // sentence mode's generatePhraseCaptionFrames.
    if (phraseKfRange) {
      subSlices = subdivideSlicesForAnimation(subSlices, phraseKfRange.min, phraseKfRange.max);
    }
    // Per-word animation (keyword scope) — only the words actually in THIS
    // window (not the whole phrase) can matter for this slice's own range.
    // Each line (chunk) is its words' container, until the window moves on —
    // the same container the painter gives them (paintRollingStackLines).
    const windowEnd = slice.chunks[slice.chunks.length - 1]?.end;
    slice.chunks.forEach((c) => {
      const starts = (c.words || []).map((w) => w.start).filter((t) => t != null);
      const container = { start: starts.length ? Math.min(...starts) : undefined, end: windowEnd };
      subSlices = subdivideForWordAnimations(subSlices, c.words || [], staticPhraseParams, container, lineSpan(c.words || []));
    });
    // Marks, icons, a word's own text motion and the curve's motion (V2.9.20,
    // B1.4) are sampled densely too; a word's while-said colour switches at
    // its own start and end.
    rollingExtraSpans.forEach((span) => { subSlices = subdivideSlicesForAnimation(subSlices, span.start, span.end); });
    rollingSayingCuts.forEach((t) => { subSlices = splitSlicesAt(subSlices, t); });
    return subSlices.map((sub) => ({ ...sub, chunks: slice.chunks }));
  });

  return captionShots(slices.map((slice) => ({
    start: slice.start, end: slice.end, key: phrase, chunks: slice.chunks, file: path.join(outDir, `slice-${Math.round(slice.start * 1000)}.png`)
  })), { params, canvasWidth, canvasHeight });
}

/**
 * Word Mode's frame generator — export counterpart to Word Mode's preview
 * path (see src/js/components/preview.js's syncVideoSubtitles), which draws
 * the SAME sentence-mode renderer fed a synthetic one-word "phrase" rather
 * than a separate renderer, so export can't visually disagree with preview.
 * Slices `phrase` into one single-word mini-phrase per transcript word
 * (each spanning just that word's own [start, end)) and renders each via
 * generatePhraseCaptionFrames — since only one word is ever on screen at a
 * time in this mode, unlike sentence mode's one-PNG-per-boundary-slice.
 *
 * @param {object} phrase - { start, end, words: [{word|text, start, end, isKeyword?, wordIndex}] }
 * @param {object} params
 * @param {number} canvasWidth
 * @param {number} canvasHeight
 * @param {string} outDir
 * @returns {{start:number, end:number, file:string}[]}
 */
export async function generateWordModePhraseFrames(phrase, params, canvasWidth, canvasHeight, outDir) {
  const out = [];
  for (const w of phrase.words) {
    const singleWordPhrase = { words: [w], breakAfterIndices: [], start: w.start, end: w.end };
    // Pass the REAL (multi-word) phrase as the transform-key phrase — a
    // phrase-level override/keyframe must resolve under the same
    // getPhraseTransformKey the live preview uses, which always keys off
    // the real phrase in Word Mode too (see preview.js's syncVideoSubtitles,
    // which resolves phrase params from the real `activePhrase` BEFORE
    // branching into Word Mode's synthetic single-word rendering).
    out.push(...await generatePhraseCaptionFrames(singleWordPhrase, params, canvasWidth, canvasHeight, outDir, phrase));
  }
  return out;
}

/**
 * Writes one fully-transparent PNG at the given resolution — the "nothing is
 * captioned right now" filler segment used to bridge gaps between phrases
 * (and before the first / after the last) when building a full-video caption
 * track (see buildFullTimelineSegments). A freshly created canvas is already
 * fully transparent, so this is just an unmodified toBuffer() — no drawing.
 */
async function generateBlankFrame(canvasWidth, canvasHeight, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const canvas = await frames.canvas(canvasWidth, canvasHeight);
  const file = path.join(outDir, 'blank.png');
  frames.write(canvas, file);
  return file;
}

/**
 * Builds ONE contiguous, gap-filled sequence of timed PNG segments spanning
 * the entire video — every phrase's own slices (generatePhraseCaptionFrames)
 * plus a shared blank filler segment for every stretch where nothing is
 * captioned (before the first phrase, between phrases, after the last).
 * "Contiguous" matters here: see graphicsCompositor.js's concat-based
 * compositor, which plays segments back-to-back purely by their declared
 * durations — unlike the per-slice `overlay:enable=between(...)` approach,
 * it has no notion of absolute time, so any coverage gap would desync every
 * segment after it.
 *
 * @param {object[]} phrases - Time-ordered phrases (as sanitizePhraseTimings produces).
 * @param {object} params - Same raw style params passed to getCSSPreviewFromConfig/getASSStyleFromConfig.
 * @param {number} canvasWidth - Output video's pixel width.
 * @param {number} canvasHeight - Output video's pixel height.
 * @param {number} videoDuration - Total video duration in seconds.
 * @param {string} outDir - Directory to write PNGs into.
 * @returns {{captions:{start:number,end:number,file:string}[], text:{start:number,end:number,file:string}[]}} Two independently composited layers, each contiguous over [0, videoDuration); `text` is empty when the project has no text elements.
 *//**
 * Renders manually placed captions / text overlays as their OWN contiguous,
 * gap-filled segment stream, covering [0, videoDuration) exactly like the
 * caption stream does — a second layer, not extra ink on the caption's.
 *
 * WHY A SEPARATE LAYER, not a flatten into the caption rasters (which is what
 * this used to do): the compositor applies the caption's Text Blend Mode to
 * the whole caption track (see graphicsCompositor.js's
 * buildCaptionCompositeStages). Flattened in, a text overlay was blended with
 * the video too — so on a project using e.g. 'difference' for its transparent
 * caption look, an overlay the user had deliberately coloured white came out
 * showing the caption's blended colours instead. It looked correct in the
 * preview the entire time, because the preview has always had two canvases
 * and only ever applied mix-blend-mode to the captions one. Two streams make
 * the export structurally match the preview: captions blend, text does not.
 *
 * Deliberately built from scratch over the timeline rather than by
 * subdividing the caption segments — the two layers have nothing to do with
 * each other now, and a text element's edges rarely line up with a caption's
 * word boundaries anyway.
 *
 * @returns {{start:number,end:number,file:string}[]} Contiguous segments covering [0, videoDuration), or [] when there is no text at all (in which case the caller adds no second layer and the export is byte-identical to one without this feature).
 */
/**
 * One compositing RUN of the layer stack (shared/visualLayers.js's
 * layerRuns) as a stream of PNG segments: its text elements, image layers
 * and shape layers, each drawn by its own shared drawing function, in the
 * run's stack order — the order the preview draws the same run in.
 *
 * @param {object[]} entries - The run's stack entries, bottom to top ({ type, id, item }).
 * @param {object} options - `imageSources` (assetId → decoded picture, see
 *   backend/utils/imageAssets.js; an image whose picture is missing is
 *   skipped) and the run's own PNG `filePrefix` (unique per run, so two runs
 *   never write the same file).
 */
/**
 * ONE SUBJECT PASS (V2.2 dynamic occlusion) as a stream of PNG mattes: the
 * subject's own pixels, white-on-nothing, at every sampled instant of the
 * relationship's span — what the compositor cuts the video with so the layers
 * beneath this pass end up behind the subject.
 *
 * Blank wherever the relationship is off or the segmentation has no mask
 * there, which leaves those layers fully visible: the V2.1 rule, kept.
 */
async function buildSubjectMatteSegments(entry, params, readers, tracks, canvasWidth, canvasHeight, videoDuration, outDir, blankFile, videoBox, edit = null) {
  const { sourceAt, cuts: editCuts } = editTimes(edit);
  const relation = normalizeOcclusionList(params.occlusions).find((r) => r.id === entry.relationId);
  const reader = readers.get(entry.trackKey);
  const track = tracks.get(entry.trackKey);
  if (!relation || !reader || !track) return [];
  // Pushed by a scene or punched in at a cut, as the video itself is
  // (shared/scene.js, shared/cutEffects.js).
  const drawnTransform = withCutZooms(
    withScenePushes(params.videoTransform, normalizeTextElementList(params.textElements)),
    edit ? cutsWithEffects(edit.segments, params.cutEffects) : []
  );
  const placementAt = (t) => ({
    canvasWidth,
    canvasHeight,
    boxWidth: videoBox?.boxWidth || canvasWidth,
    boxHeight: videoBox?.boxHeight || canvasHeight,
    transform: resolveVideoTransformAtTime(drawnTransform, t)
  });
  const from = Math.max(0, relation.start);
  const to = Math.min(videoDuration, relation.end);
  if (!(to > from)) return [];
  const cuts = new Set([0, videoDuration, from, to]);
  animationSampleTimes(from, to).forEach((t) => { if (t > 0 && t < videoDuration) cuts.add(t); });
  editCuts.forEach((t) => { if (t > from && t < to) cuts.add(t); });
  // Only some of the captions behind (V2.9.132): on and off exactly with them.
  (relation.spans || []).flat().forEach((t) => { if (t > from && t < to) cuts.add(t); });
  const boundaries = Array.from(cuts).filter((t) => t >= 0 && t <= videoDuration).sort((a, b) => a - b);
  const offscreen = (w, h) => createCanvas(w, h);
  const unit = effectUnit(canvasWidth, canvasHeight);
  const segments = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i];
    const end = boundaries[i + 1];
    if (end - start < 0.001) continue;
    const sourceStart = sourceAt(start);
    const mask = isOcclusionActive(relation, start) && sourceStart != null
      ? getMaskAtTime(reader, (t) => getTrackAtTime(track, t), sourceStart)
      : null;
    if (!mask) { segments.push({ start, end, file: blankFile }); continue; }
    const place = placementAt(start);
    const a = videoToComposition({ x: mask.frame.x, y: mask.frame.y }, place);
    const b = videoToComposition({ x: mask.frame.x + mask.frame.width, y: mask.frame.y }, place);
    const frameCanvasWidth = Math.hypot((b.x - a.x) * canvasWidth, (b.y - a.y) * canvasHeight);
    const alpha = maskWithEdges(mask, { expand: relation.grow ?? 0, feather: relation.feather || 0 }, unit, frameCanvasWidth);
    const canvas = await frames.canvas(canvasWidth, canvasHeight);
    const ctx = canvas.getContext('2d');
    drawMaskAlpha(ctx, mask, alpha, place, canvasWidth, canvasHeight, offscreen);
    clipToLayout(ctx, drawnTransform?.layouts, start, canvasWidth, canvasHeight);
    const file = path.join(outDir, `occ-${entry.relationId}-${Math.round(start * 1000)}.png`);
    frames.write(canvas, file);
    segments.push({ start, end, file });
  }
  return segments.some((x) => x.file !== blankFile) ? segments : [];
}

async function buildRunSegments(entries, params, canvasWidth, canvasHeight, videoDuration, outDir, blankFile, { imageSources = null, filePrefix = 'run', sceneFrames = null, outgoingPlacementAt = null } = {}) {
  // What this run can actually draw: text elements by the preview's own "does
  // it draw anything" rule (an interlude with no words still draws its
  // background — isTextElementRenderable), images whose picture decoded,
  // enabled shapes.
  const drawable = (entries || []).filter(({ type, item }) => (
    type === 'text' ? isTextElementRenderable(item)
      : type === 'image' ? item.enabled !== false && !!imageSources?.has(item.assetId)
        : type === 'shape' || type === 'graphic' || type === 'motion' ? item.enabled !== false
          : type === 'list' ? item.enabled !== false && !!item.t
            : false
  ));
  if (!drawable.length) return [];
  const active = drawable.filter((e) => e.type === 'text').map((e) => e.item);
  const activeImages = drawable.filter((e) => e.type === 'image').map((e) => e.item);
  const activeShapes = drawable.filter((e) => e.type === 'shape').map((e) => e.item);
  const activeGraphics = drawable.filter((e) => e.type === 'graphic').map((e) => e.item);
  const activeLists = drawable.filter((e) => e.type === 'list').map((e) => e.item);
  // Motion scenes (V2.10): their letters loaded before anything is measured or drawn.
  const activeMotion = drawable.filter((e) => e.type === 'motion').map((e) => e.item);
  loadMotionGlyphs(activeMotion);
  // Code on a part (Stage 4): the sandbox in before the first frame, so no frame is drawn without it.
  if (activeMotion.some(motionLayerUsesCode) && !(await loadMotionCode())) {
    throw new Error('The motion code engine could not start, so a motion that uses code cannot be exported.');
  }

  registerBackendCanvasFonts();

  // Every instant at which the visible set changes — an element's own edges.
  const cuts = new Set([0, videoDuration]);
  const addCut = (t) => { if (t > 0 && t < videoDuration) cuts.add(t); };
  getTextElementBoundaryTimes(active).forEach(addCut);
  getImageLayerBoundaryTimes(activeImages).forEach(addCut);
  getShapeLayerBoundaryTimes(activeShapes).forEach(addCut);
  // Graphics (V2.9.29): their own edges.
  activeGraphics.forEach((g) => { addCut(g.start); addCut(g.end); });
  activeMotion.forEach((m) => { addCut(m.start); addCut(m.end); });
  activeLists.forEach((list) => listBoundaryTimes(list).forEach(addCut));

  // ...plus dense sample points wherever an element is actually MOVING. Each
  // segment is one static PNG drawn at its own start time, so a stretch cut
  // only at the element's edges renders a keyframed or entrance-animated
  // overlay as a single frozen frame in the exported file while animating
  // correctly in the preview — the same bug class already found twice here,
  // for caption-level and then per-word animation (see
  // subdivideSlicesForAnimation's own doc comment).
  const addSamples = (from, to) => {
    addCut(from);
    animationSampleTimes(from, to).forEach(addCut);
  };
  active.forEach((element) => {
    // An element made from a caption keeps each word's spoken timing (see
    // shared/textElement.js's textElementFromCaption), so its karaoke
    // highlight / pop / typewriter reveal changes AT each word — the same
    // boundaries the caption stream itself is cut at. A typed element's words
    // all span the element, so this adds nothing for it.
    textElementToPhrase(element).words.forEach((w) => {
      if (w.start > element.start && w.start < element.end) addCut(w.start);
      if (w.end > element.start && w.end < element.end) addCut(w.end);
    });

    const kfRange = getInterpolatedKeyframeTimeRange({ keyframes: element.keyframes });
    if (kfRange) addSamples(Math.max(kfRange.min, element.start), Math.min(kfRange.max, element.end));
    // Pinned into a tracked surface (V2.9.70): it moves with the surface.
    textElementPinSpans(element).forEach((span) => addSamples(span.start, span.end));
    // A STEPPED property (a font, a weight, a casing) holds and then changes
    // outright, so it needs the one boundary where it changes and nothing in
    // between — sampling that span densely would render dozens of identical
    // PNGs. Without the cut, though, the change would never appear at all.
    getSteppedKeyframeTimes({ keyframes: element.keyframes })
      .forEach((t) => { if (t > element.start && t < element.end) addCut(t); });

    // The element's params as its draw resolves them (resolveTextElementParams
    // — the style bag over the caption's params, its own words' map), so the
    // windows sampled here are exactly the ones that move on screen.
    const elementParams = resolveTextElementParams(params, element);
    motionActiveSpans(motionsFromParams(elementParams), element).forEach((span) => {
      if (span.end > span.start) addSamples(span.start, span.end);
    });
    // ...its curve's motion (V2.9.19, shared/textCurve.js).
    // Both can finish mid-element (a bend-in, a scene's way in), so each also
    // cuts where it ends — or its last in-between frame would be held to the
    // element's next change.
    textCurveMotionSpans(elementParams, element).forEach((span) => {
      if (span.end > span.start) { addSamples(span.start, span.end); addCut(span.end); }
    });
    // ...a scene's way in and out, and its picture's slow move (V2.9.20, shared/scene.js).
    sceneMotionSpans(element).forEach((span) => {
      if (span.end > span.start) { addSamples(span.start, span.end); addCut(span.end); }
    });
    // ...and its fades (V2.9.27).
    textElementFadeSpans(element).forEach((span) => {
      if (span.end > span.start) { addSamples(span.start, span.end); addCut(span.end); }
    });
    // ...and each of its words' own entrances and keyframes.
    const phrase = textElementToPhrase(element);
    // Its words moving in as they are said, its marks and icons drawing on
    // (V2.9.48): sampled as a caption's are. Without this each word froze part
    // way in, in the file only, until the next word began.
    [...wordTextMotionSpans(elementParams, phrase), ...wordMarkSpans(elementParams, phrase), ...keywordIconSpans(elementParams, phrase), ...emphasisSpans(elementParams, phrase), ...hierarchySpans(elementParams, phrase)].forEach((span) => {
      const from = Math.max(span.start, element.start);
      const to = Math.min(span.end, element.end);
      if (to > from) { addSamples(from, to); addCut(to); }
    });
    phrase.words.forEach((w) => {
      const override = resolveWordOverride(elementParams, w.wordIndex);
      if (!override) return;
      wordAnimationSpans(w, phrase, override).forEach((win) => addSamples(Math.max(win.start, element.start), Math.min(win.end, element.end)));
      const wordKf = getInterpolatedKeyframeTimeRange(override);
      if (wordKf) addSamples(Math.max(wordKf.min, element.start), Math.min(wordKf.max, element.end));
      getSteppedKeyframeTimes(override)
        .forEach((t) => { if (t > element.start && t < element.end) addCut(t); });
    });
  });

  // Image and shape motions, sampled on the same grid as an element's.
  activeImages.forEach((img) => {
    imageLayerMotionSpans(img).forEach((span) => {
      const to = Math.min(span.end, img.end);
      addSamples(Math.max(span.start, img.start), to);
      // ...and where it lands, or its last in-between frame would be held.
      addCut(to);
    });
    // A moving picture (GIF, WebP, APNG): a cut at every frame change while
    // it is on screen — its own frame rate, no denser — so the file plays
    // its frames exactly when the preview does.
    imageLayerFrameTimes(img).forEach(addCut);
  });
  activeShapes.forEach((shape) => {
    shapeLayerMotionSpans(shape).forEach((span) => addSamples(Math.max(span.start, shape.start), Math.min(span.end, shape.end)));
  });
  // ...and while a graphic animates: its way in (and typing), out, keyframes, fades.
  activeGraphics.forEach((g) => {
    graphicLayerMotionSpans(g).forEach((span) => addSamples(Math.max(span.start, g.start), Math.min(span.end, g.end)));
  });
  // ...and while a motion scene moves: every keyframed property, and the whole
  // time it shows the video (which plays on every frame). Each span also cuts
  // where it ends, so its last in-between frame is not held.
  activeMotion.forEach((m) => {
    motionLayerMotionSpans(m, { canvasWidth, canvasHeight, glyphs: exportGlyphs }).forEach((span) => { addSamples(span.start, span.end); addCut(span.end); });
  });
  // A list's pops, reveals, pulses and leavings (V2.8.6).
  activeLists.forEach((list) => listMotionSpans(list).forEach((span) => addSamples(span.start, span.end)));

  const boundaries = Array.from(cuts).sort((a, b) => a - b);
  const segments = [];
  const shots = [];

  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i];
    const end = boundaries[i + 1];
    if (end - start < 0.001) continue;

    // Which elements cover the HALF-OPEN span [start, end), not "which are
    // visible at the instant `start`".
    //
    // The instant test is what getActiveTextElements does, and it is
    // inclusive at the end (`time <= el.end`) — correct for the preview,
    // which asks about one moment, and wrong here: a segment is a stretch of
    // time, and an element whose end lands exactly on this cut would be
    // counted as still visible and then rendered for the segment's ENTIRE
    // span. Every element bled one segment past its own end, and for the
    // last elements on the timeline that segment runs to the end of the
    // video — so they never disappeared at all (reported: "office and hacks
    // stayed till end of the video").
    //
    // A plain overlap test is exact here with no epsilon, because the cuts
    // are taken AT every element boundary: no element can partially cover a
    // segment, so "overlaps" and "covers" are the same thing.
    // Drawn in the run's stack order. (A cinematic card's background is
    // opaque and full-frame, so when two overlap, the upper one covers the
    // lower exactly as V1.3's "only the latest-starting card" did — the
    // default stack puts the latest-starting one on top.)
    // (A list keeps its span on its timeline times, t.announce → t.end.)
    const visible = drawable.filter(({ type, item }) => (type === 'list'
      ? item.t.announce < end && item.t.end > start
      : item.start < end && item.end > start));
    if (!visible.length) {
      // Nothing on screen — the shared fully-transparent frame, exactly as
      // the caption stream fills its own gaps.
      segments.push({ start, end, file: blankFile });
      continue;
    }

    const file = path.join(outDir, `${filePrefix}-${Math.round(start * 1000)}.png`);
    segments.push({ start, end, file });
    shots.push({ start, file, visible: visible.map((entry) => drawable.indexOf(entry)) });
  }

  const task = { drawable, params, canvasWidth, canvasHeight, sceneState: sceneFrames?.state || null, outgoing: outgoingPlacementAt?.state || null };
  const painter = await createRunPainter({ ...task, imageSources, sceneFrames });
  await drawShots(shots, task, painter, () => ({ ...task, pictureIds: [...(imageSources?.keys() || [])] }));

  return segments;
}

/**
 * Draws one run's frames: `paint(canvas, shot)` puts the layers a shot shows
 * (indices into `drawable`) on a clean canvas, as they are at shot.start. All
 * it needs is plain data, so a drawing helper (drawHelper.js) opens the same
 * painter in its own process.
 */
export async function createRunPainter({ drawable, params, canvasWidth, canvasHeight, imageSources = null, sceneState = null, sceneFrames = sceneState && sceneFrameReader(sceneState), outgoing = null }) {
  const activeMotion = drawable.filter((e) => e.type === 'motion').map((e) => e.item);
  // Motion scenes (V2.10): their letters loaded before anything is drawn.
  loadMotionGlyphs(activeMotion);
  // Code on a part (Stage 4): the sandbox in before the first frame, so no frame is drawn without it.
  if (activeMotion.some(motionLayerUsesCode) && !(await loadMotionCode())) {
    throw new Error('The motion code engine could not start, so a motion that uses code cannot be exported.');
  }
  registerBackendCanvasFonts();
  const layouts = layoutsOf(normalizeTextElementList(params.textElements));
  // 3D things: drawn by the person's device, read back here (solidFrames.js).
  const solidsOf = solidReader(params.solidFrames);
  const outgoingPlacementAt = outgoing ? outgoingPlacement(outgoing) : null;

  const paint = async (canvas, shot) => {
    const { start } = shot;
    const visible = shot.visible.map((i) => drawable[i]);
    // A scene's moving background (a clip, the speaker): its frame decoded first.
    if (sceneFrames) await sceneFrames.prepare(start);
    const ctx = canvas.getContext('2d');
    // Each object draws itself — the same shared functions the preview calls.
    visible.forEach(({ type, item: element }) => {
      if (type === 'image') {
        // A playing moving picture draws from its sprite sheet (the first-frame picture if that is missing).
        drawImageLayer(ctx, element, imageSources.get(imageLayerSourceId(element)) || imageSources.get(element.assetId), {
          canvasWidth, canvasHeight, time: start, createOffscreenCanvas: (w, h) => createCanvas(w, h)
        });
        return;
      }
      if (type === 'shape') {
        drawShapeLayer(ctx, element, { canvasWidth, canvasHeight, time: start, createOffscreenCanvas: (w, h) => createCanvas(w, h), getPicture: (id) => imageSources?.get(id) });
        return;
      }
      if (type === 'graphic') {
        drawGraphicLayer(ctx, element, { canvasWidth, canvasHeight, time: start, createOffscreenCanvas: (w, h) => createCanvas(w, h), getPicture: (id) => imageSources?.get(id) || null });
        return;
      }
      if (type === 'motion') {
        // Its 'video' is the source video's frame at this moment (sceneFrames.js).
        drawMotionLayer(ctx, element, {
          canvasWidth, canvasHeight, time: start, glyphs: exportGlyphs,
          createCanvas: (w, h) => createCanvas(w, h),
          solid: solidsOf(element),
          media: (source) => {
            // A picture from Media (V2.9.34), decoded once for the whole export.
            const pictureId = motionPictureId(source);
            if (pictureId) {
              const img = imageSources?.get(pictureId);
              return img ? { image: img, width: img.width, height: img.height } : null;
            }
            if (source !== 'video') return null;
            const frame = sceneFrames?.getVideoFrame(null, 0, element, start);
            return frame ? { image: frame, width: frame.width, height: frame.height } : null;
          }
        });
        return;
      }
      if (type === 'list') {
        drawListLayer(ctx, element, { canvasWidth, canvasHeight, time: start, createOffscreenCanvas: (w, h) => createCanvas(w, h), getPicture: (id) => imageSources?.get(id) });
        return;
      }
      // Shared with the live preview (src/js/components/preview.js's
      // syncTextElementsCanvas) so an overlay resolves identically on both
      // sides — see resolveTextElementParams.
      const drawText = (c) => {
        const elementParams = resolveTextElementParams(params, element, start);
        const frame = {
          canvasWidth,
          canvasHeight,
          activePhrase: textElementToPhrase(element),
          currentTime: start,
          cssConfig: getCSSPreviewFromConfig(elementParams),
          params: elementParams,
          createOffscreenCanvas: (w, h) => createCanvas(w, h),
          // Several elements can overlap, so the layer is cleared once above
          // and each element drawn onto it — the same compositing order the
          // preview's own text canvas uses.
          clearCanvas: false
        };
        // In 3D (V2.4.0): drawn flat, then projected about its pivot — the
        // preview's exact steps (src/js/components/preview.js's paintTextElement).
        // Pinned into a tracked surface (V2.9.70): mapped onto its corners, in
        // place of any 3D — the preview's exact steps.
        const pinned = element.pin
          ? textElementPinPlacement(element, start, measureSentenceFrameForExport(c, frame), canvasWidth, canvasHeight)
          : null;
        if (pinned) {
          drawWithHomography(c, pinned.h, { bounds: pinned.bounds, canvasWidth, canvasHeight, createOffscreenCanvas: frame.createOffscreenCanvas, scalable: true },
            (cc, k) => drawCaptionFrameForExport(cc, textOptsAtScale(frame, k)));
          return;
        }
        const t3d = resolveTextElementTransform3d(element, elementParams, start);
        const flatBox = t3d ? measureSentenceFrameForExport(c, frame) : null;
        if (t3d && flatBox) {
          const { pivot, bounds } = textElement3dPlacement(t3d, flatBox, canvasWidth);
          drawWithTransform3d(c, t3d, { pivot, bounds, canvasWidth, canvasHeight, createOffscreenCanvas: frame.createOffscreenCanvas, scalable: true },
            (cc, k) => drawCaptionFrameForExport(cc, textOptsAtScale(frame, k)));
        } else if (!t3d) {
          drawCaptionFrameForExport(c, frame);
        }
      };
      // A cinematic interlude (a scene): its full-frame background makes an
      // OPAQUE PNG for this segment, so the plain alpha-over composite of this
      // layer hides the video and the caption layers beneath it — or, while it
      // slides, wipes or zooms in or out, the part it has reached. The audio,
      // which never passes through this pipeline, plays on unchanged. The
      // same paint call the preview makes (shared/scene.js's paintScene).
      if (element.kind === 'interlude') {
        paintScene(ctx, element, start, {
          canvasWidth, canvasHeight,
          getPicture: (id) => imageSources?.get(id) || null,
          getVideoFrame: sceneFrames ? sceneFrames.getVideoFrame : null,
          createOffscreenCanvas: (w, h) => createCanvas(w, h),
          // The outgoing shot of a transition at a cut, where the video sits (V2.9.35).
          layouts,
          videoPlacementAt: outgoingPlacementAt,
          videoCornerRadius: outgoingPlacementAt ? outgoingPlacementAt.cornerRadius : 0
        }, drawText);
      } else {
        drawText(ctx);
      }
    });
  };
  return { canvasWidth, canvasHeight, paint };
}

/** Where a transition's outgoing shot sits at a moment, from plain data (kept as `state`). */
function outgoingPlacement(state) {
  const { transform, canvasWidth, canvasHeight, boxWidth, boxHeight, cornerRadius } = state;
  return Object.assign((t) => ({
    canvasWidth, canvasHeight, boxWidth, boxHeight, transform: resolveVideoTransformAtTime(transform, t)
  }), { cornerRadius, state });
}

/**
 * OBJECT-AWARE EFFECTS (shared/objects/effects.js) as PNG streams: one
 * OVERLAY stream (spotlights, glows, outlines — composited directly on the
 * video, beneath every other layer, where the preview's effects canvas
 * sits), and one blur MASK stream per blur strength (the compositor lays a
 * Gaussian-blurred copy of the video over the video through it).
 *
 * A tracked object moves continuously, so wherever an effect is on, every
 * sampled frame gets its own PNG (the same frame grid, and the same cap, as
 * any moving layer — animationSampleTimes), each drawn at the instant it
 * shows by the SAME resolve + draw calls the preview makes.
 *
 * The tracks come with the effects (params.objectEffectTracks: only those
 * the effects reference). Nothing is tracked or detected here.
 *
 * @param {{boxWidth:number, boxHeight:number}} videoBox the video's resting box on the canvas (videoDecoration.js)
 * @returns {{overlay: object[], masks: {sigma:number, segments:object[]}[]}} empty lists for a project without effects
 */
/**
 * The SEGMENTATION masks that came with the effects (params.
 * objectSegmentations: only the tracks whose effects need pixels), as mask
 * readers — the very bytes the editor's preview reads, so the export cannot
 * draw a different mask from the one the user saw.
 * @returns {Map<string, {reader:object}>} trackKey → reader
 */
function buildTracks(raw) {
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { value = null; }
  }
  const out = new Map();
  Object.entries(value && typeof value === 'object' ? value : {}).forEach(([key, item]) => {
    const track = normalizeTrack(item);
    if (track) out.set(key, track);
  });
  return out;
}

function buildMaskReaders(params, field = 'objectSegmentations') {
  let raw = params[field];
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { raw = null; }
  }
  const out = new Map();
  Object.entries(raw && typeof raw === 'object' ? raw : {}).forEach(([trackKey, entry]) => {
    const record = normalizeSegmentation(entry?.record);
    if (!record || !entry?.masks) return;
    const parts = String(entry.masks).split(' ').filter(Boolean).map((b64) => new Uint8Array(Buffer.from(b64, 'base64')));
    if (parts.length !== record.keyframes.length) return;
    out.set(trackKey, createMaskReader(record, parts));
  });
  return out;
}

async function buildObjectEffectSegments(params, canvasWidth, canvasHeight, videoDuration, outDir, blankFile, videoBox, imageSources, edit = null) {
  const { sourceAt, cuts: editCuts } = editTimes(edit);
  const none = { overlay: [], masks: [], background: [], subjectMask: [] };
  const effects = normalizeObjectEffectList(params.objectEffects).filter((e) => e.enabled !== false && e.start < videoDuration);
  if (!effects.length) return none;
  let rawTracks = params.objectEffectTracks;
  if (typeof rawTracks === 'string') {
    try { rawTracks = JSON.parse(rawTracks); } catch { rawTracks = null; }
  }
  const tracks = new Map();
  Object.entries(rawTracks && typeof rawTracks === 'object' ? rawTracks : {}).forEach(([key, raw]) => {
    const track = normalizeTrack(raw);
    if (track) tracks.set(key, track);
  });
  const usable = effects.filter((e) => tracks.has(e.trackKey));
  if (!usable.length) return none;

  // Pushed by a scene or punched in at a cut, as the video itself is
  // (shared/scene.js, shared/cutEffects.js).
  const drawnTransform = withCutZooms(
    withScenePushes(params.videoTransform, normalizeTextElementList(params.textElements)),
    edit ? cutsWithEffects(edit.segments, params.cutEffects) : []
  );
  const placementAt = (t) => ({
    canvasWidth,
    canvasHeight,
    boxWidth: videoBox?.boxWidth || canvasWidth,
    boxHeight: videoBox?.boxHeight || canvasHeight,
    transform: resolveVideoTransformAtTime(drawnTransform, t)
  });

  const cuts = new Set([0, videoDuration]);
  const addCut = (t) => { if (t > 0 && t < videoDuration) cuts.add(t); };
  objectEffectBoundaryTimes(usable).forEach(addCut);
  editCuts.forEach(addCut);
  usable.forEach((e) => {
    addCut(e.start);
    animationSampleTimes(e.start, Math.min(e.end, videoDuration)).forEach(addCut);
  });
  const boundaries = Array.from(cuts).sort((a, b) => a - b);

  const sigmas = blurSigmas(usable, canvasWidth, canvasHeight);
  const overlay = [];
  const masks = sigmas.map((sigma) => ({ sigma, segments: [] }));
  const offscreen = (w, h) => createCanvas(w, h);
  // SUBJECT ISOLATION (shared/objects/subject.js): two more streams — what
  // goes behind the object, and the object's own alpha matte. Both empty
  // unless a 'background' effect is on, so nothing else changes.
  const readers = effectMaskTrackKeys(usable).length ? buildMaskReaders(params) : new Map();
  const maskAt = (effect, time) => {
    const reader = readers.get(effect.trackKey);
    const track = tracks.get(effect.trackKey);
    return reader && track ? getMaskAtTime(reader, (t) => getTrackAtTime(track, t), time) : null;
  };
  // Its shape known around this moment (V2.9.39): where hidden, a flash draws nothing rather than a box.
  const shapeCoveredAt = (effect, time) => segmentationCovers(readers.get(effect.trackKey)?.record, time);
  const canvasBackground = params.composition?.background?.color || null;
  // The video's own rounded corners (it may arrive as JSON, as every param may).
  let rawStyle = params.videoStyle;
  if (typeof rawStyle === 'string') { try { rawStyle = JSON.parse(rawStyle); } catch { rawStyle = null; } }
  const videoCornerRadius = normalizeVideoStyle(rawStyle).cornerRadius;
  const unit = effectUnit(canvasWidth, canvasHeight);
  const background = [];
  const subjectMask = [];

  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i];
    const end = boundaries[i + 1];
    if (end - start < 0.001) continue;
    // On the timeline, following an object tracked in the original (V2.5.0).
    const sourceStart = sourceAt(start);
    const resolved = sourceStart == null ? [] : resolveObjectEffects(usable, tracks, start, placementAt, canvasWidth, canvasHeight, undefined, maskAt, sourceStart, shapeCoveredAt);
    const drawn = resolved.filter((r) => r.effect.type !== 'blur');
    if (drawn.length) {
      const canvas = await frames.canvas(canvasWidth, canvasHeight);
      const ctx = canvas.getContext('2d');
      drawObjectEffects(ctx, drawn, { canvasWidth, canvasHeight, createOffscreenCanvas: offscreen });
      const file = path.join(outDir, `ofx-${Math.round(start * 1000)}.png`);
      frames.write(canvas, file);
      overlay.push({ start, end, file });
    } else {
      overlay.push({ start, end, file: blankFile });
    }
    // The background, then its matte — one pair of frames per slice.
    const subjects = readers.size
      ? resolveSubjects(resolved, maskAt, start, placementAt(start), canvasWidth, canvasHeight, unit)
      : [];
    if (subjects.length) {
      const place = placementAt(start);
      const bgCanvas = await frames.canvas(canvasWidth, canvasHeight);
      const bgCtx = bgCanvas.getContext('2d');
      let drewBackground = false;
      subjects.forEach(({ effect, state, mask, alpha }) => {
        const image = effect.appearance.mode === 'image' && effect.appearance.imageAssetId
          ? imageSources?.get(effect.appearance.imageAssetId) || null
          : null;
        if (effect.appearance.mode === 'image' && !image) return;
        drewBackground = drawSubjectBackground(bgCtx, {
          appearance: effect.appearance, presence: state.presence, placement: place, canvasWidth, canvasHeight, image, canvasBackground,
          cornerRadiusPct: videoCornerRadius, time: start
        }) || drewBackground;
        // A SILHOUETTE (cut-out looks): the person as a flat shape, on this
        // same layer — and left out of the matte below, so the video's own
        // pixels are not put back over it.
        if (effect.appearance.subject === 'silhouette') {
          drawSubjectSilhouette(bgCtx, {
            mask, alpha, color: effect.appearance.subjectColor, presence: state.presence, placement: place, canvasWidth, canvasHeight, createCanvas: offscreen
          });
          drewBackground = true;
        }
      });
      const bgFile = path.join(outDir, `ofxbg-${Math.round(start * 1000)}.png`);
      if (drewBackground) {
        frames.write(bgCanvas, bgFile);
        background.push({ start, end, file: bgFile });
      } else {
        background.push({ start, end, file: blankFile });
      }
      const mCanvas = await frames.canvas(canvasWidth, canvasHeight);
      const mCtx = mCanvas.getContext('2d');
      subjects.filter(({ effect }) => effect.appearance.subject !== 'silhouette')
        .forEach(({ mask, alpha }) => drawMaskAlpha(mCtx, mask, alpha, place, canvasWidth, canvasHeight, offscreen));
      const mFile = path.join(outDir, `ofxsubj-${Math.round(start * 1000)}.png`);
      frames.write(mCanvas, mFile);
      subjectMask.push({ start, end, file: mFile });
    } else if (readers.size) {
      // No mask here: the video is left exactly as it is (an opaque
      // background with no subject to put back would cut the subject out of
      // its own film).
      background.push({ start, end, file: blankFile });
      subjectMask.push({ start, end, file: blankFile });
    }
    for (let mi = 0; mi < masks.length; mi++) {
      const m = masks[mi];
      if (!resolved.some((r) => r.effect.type === 'blur')) { m.segments.push({ start, end, file: blankFile }); continue; }
      const canvas = await frames.canvas(canvasWidth, canvasHeight);
      const ctx = canvas.getContext('2d');
      drawObjectEffectMasks(ctx, resolved, { canvasWidth, canvasHeight, sigma: m.sigma, createOffscreenCanvas: offscreen });
      const file = path.join(outDir, `ofxmask${mi}-${Math.round(start * 1000)}.png`);
      frames.write(canvas, file);
      m.segments.push({ start, end, file });
    }
  }
  // A stream that never draws anything is no stream at all.
  const used = (list) => (list.some((x) => x.file !== blankFile) ? list : []);
  return {
    overlay: used(overlay),
    masks: masks.filter((m) => m.segments.some((x) => x.file !== blankFile)),
    background: used(background),
    subjectMask: used(subjectMask)
  };
}

/**
 * GLASS (V2.9.30, shared/glass.js) as blur MASK streams: one per frost
 * strength, each glass graphic, shape and picture card in white where its
 * surface is — drawn by the layer's own painting code, at the same sampled
 * instants as its motion. The compositor lays a Gaussian-blurred copy of the
 * video through each (the object blur's own stages), beneath every layer.
 * @returns {{sigma:number, segments:object[]}[]} empty for a project without glass
 */
async function buildGlassMaskSegments(params, canvasWidth, canvasHeight, videoDuration, outDir, blankFile) {
  const items = glassLayers(params).filter((item) => item.layer.start < videoDuration);
  if (!items.length) return [];
  const cuts = new Set([0, videoDuration]);
  const addCut = (t) => { if (t > 0 && t < videoDuration) cuts.add(t); };
  items.forEach((item) => {
    const { start, end } = item.layer;
    addCut(start);
    addCut(end);
    glassMotionSpans(item).forEach((span) => animationSampleTimes(Math.max(span.start, start), Math.min(span.end, end, videoDuration)).forEach(addCut));
  });
  const boundaries = Array.from(cuts).sort((a, b) => a - b);
  const offscreen = (w, h) => createCanvas(w, h);
  const masks = glassSigmas(items, canvasWidth).map((sigma) => ({ sigma, segments: [] }));
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i];
    const end = boundaries[i + 1];
    if (end - start < 0.001) continue;
    for (let mi = 0; mi < masks.length; mi++) {
      const m = masks[mi];
      if (!items.some((item) => isGlassOnAt(item, start) && glassItemSigma(item, canvasWidth) === m.sigma)) {
        m.segments.push({ start, end, file: blankFile });
        continue;
      }
      const canvas = await frames.canvas(canvasWidth, canvasHeight);
      drawGlassMasks(canvas.getContext('2d'), items, { canvasWidth, canvasHeight, time: start, sigma: m.sigma, createOffscreenCanvas: offscreen });
      const file = path.join(outDir, `glass${mi}-${Math.round(start * 1000)}.png`);
      frames.write(canvas, file);
      m.segments.push({ start, end, file });
    }
  }
  return masks.filter((m) => m.segments.some((x) => x.file !== blankFile));
}

/**
 * @param {object} [options]
 * @param {string|number} [options.frameRate] - The output's frame rate (the sampling grid).
 * @param {Map} [options.imageSources] - Decoded pictures for params.imageLayers
 *   (backend/utils/imageAssets.js's loadImageSources). Image layers are drawn
 *   only when it is given.
 */
// options.videoBox: the video's resting box on the canvas ({boxWidth,
// boxHeight}, videoDecoration.js's prepareVideoComposition) — where
// object-aware effects place their tracked regions. Omitted: the video fills
// the canvas.
// Builds run ONE AT A TIME: a build sets the module's sampling grid (sampleFps)
// and frame writer for its whole duration, and since a build now awaits its
// frame saves, a second one starting meanwhile would otherwise share them.
let buildQueue = Promise.resolve();

export function buildFullTimelineSegments(...args) {
  const run = buildQueue.then(() => buildOnce(...args));
  buildQueue = run.catch(() => {});
  return run;
}

async function buildOnce(phrases, params, canvasWidth, canvasHeight, videoDuration, outDir, { frameRate = null, imageSources = null, videoBox = null, edit = null, pictureEdit = null, sourcePath = null, sourceIsTimeline = false, isBackground = undefined } = {}) {
  sampleFps = parseFrameRate(frameRate);
  frames = createFrameWriter();
  helpers = createDrawHelpers({ width: canvasWidth, height: canvasHeight, isBackground });
  gathering = null;
  let result;
  let failed = null;
  try {
    result = await buildFullTimelineSegmentsOnGrid(phrases, params, canvasWidth, canvasHeight, videoDuration, outDir, imageSources, videoBox, edit, sourcePath, sourceIsTimeline, pictureEdit);
  } catch (err) {
    failed = err;
  }
  // Every frame on disk before anyone reads (or deletes) the folder — also
  // after a failure, so no save is still writing into a removed directory.
  try {
    await frames.flush();
  } catch (err) {
    failed = failed || err;
  } finally {
    helpers.close();
    helpers = null;
    frames = null;
    sampleFps = null;
  }
  if (failed) throw failed;
  return result;
}

async function buildFullTimelineSegmentsOnGrid(phrases, params, canvasWidth, canvasHeight, videoDuration, outDir, imageSources, videoBox, edit = null, sourcePath = null, sourceIsTimeline = false, pictureEdit = null) {
  // What is IN the frame follows the picture's own list (V2.9.24); the
  // captions follow `edit`, the sound's.
  const picture = pictureEdit || edit;
  const blankFile = await generateBlankFrame(canvasWidth, canvasHeight, outDir);
  const pushGap = (segments, start, end) => {
    if (end - start >= 0.001) segments.push({ start, end, file: blankFile });
  };

  // Caption mode is a global style setting, not per-phrase, so this is
  // resolved once and used for every phrase in the video.
  const cssConfig = getCSSPreviewFromConfig(params);
  const generatePhraseFrames = cssConfig.captionMode === 'rolling-stack'
    ? generateRollingStackPhraseFrames
    : cssConfig.captionMode === 'word'
    ? generateWordModePhraseFrames
    : generatePhraseCaptionFrames;

  // One caption track: every phrase's frames, gaps filled blank. Keyword-only
  // blend builds it twice over the SAME layout — normal words (plain) and
  // keywords (blended, a layer of its own) — each into its own folder so the
  // slice file names cannot collide.
  // PROGRESS (V2.9.16, exportProgress.js): the parts of the video to draw —
  // each caption (twice when keywords blend on their own layer), each run of
  // layers, the effects — counted before any is drawn, then one by one.
  const layerStackForCount = resolveLayerStack({
    layerOrder: Array.isArray(params.layerOrder) ? params.layerOrder : safeJsonList(params.layerOrder),
    textElements: normalizeTextElementList(params.textElements),
    imageLayers: normalizeImageLayerList(params.imageLayers),
    shapeLayers: normalizeShapeLayerList(params.shapeLayers),
    graphicLayers: normalizeGraphicLayerList(params.graphicLayers),
    motionLayers: normalizeMotionLayerList(params.motionLayers),
    lists: normalizeListList(Array.isArray(params.lists) ? params.lists : safeJsonList(params.lists))
  });
  // BLEND LAYERS (V2.9.20, shared/wordBlend.js): every blend mode the words
  // use is a caption track of its own — the first carries the first mode,
  // each other its own (the compositor blends each with its mode).
  const blendLayers = captionBlendLayers(params, phrases.flatMap((p) => p.words || []), cssConfig.profile);
  const partsTotal = phrases.length * blendLayers.length
    + layerRuns(layerStackForCount).filter((r) => r.kind !== 'captions').length + 1;
  let partsDone = 0;
  const partDone = () => { partsDone += 1; reportProgress({ stage: 'frames', done: Math.min(partsDone, partsTotal), total: partsTotal, unit: 'parts' }); };
  reportProgress({ stage: 'frames', done: 0, total: partsTotal, unit: 'parts' });

  // MOVED WORDS BEHIND SOMEONE (V2.9.147, shared/wordPath.js) are a track of
  // their own, right over the video, with the person put back in front of it;
  // the captions' own tracks leave them out for as long as they are there.
  const goBehind = wordsGoBehind(params.captionTransforms);
  const inFront = goBehind ? { ...params, captionDepth: 'front' } : params;
  const isBehind = ({ start, phrase, chunks }) => (chunks
    ? chunks.some((c) => (c.words || []).some((w) => wordPathAt(params, w, lineSpan(c.words), start)?.behind))
    : (phrase.words || []).some((w) => wordPathAt(params, w, phrase, start)?.behind));

  const buildCaptionTrack = async (trackParams, dir, blank) => {
    const track = [];
    const shots = [];
    gathering = shots;
    const lastOf = new Map(); // a caption's last frame: how many captions it finishes
    const gap = (start, end) => { if (end - start >= 0.001) track.push({ start, end, file: blank }); };
    let at = 0;
    for (const phrase of [...phrases].sort((a, b) => a.start - b.start)) {
      gap(at, phrase.start);
      // RAW params passed through unmerged — each generator resolves its own
      // phrase merge (once statically, once per slice) so phrase-level
      // keyframes can vary correctly across the phrase's own slices; see
      // generatePhraseCaptionFrames's doc comment for the full rationale.
      track.push(...await generatePhraseFrames(phrase, trackParams, canvasWidth, canvasHeight, dir));
      at = phrase.end;
      const last = shots.length - 1;
      if (last < 0) partDone(); else lastOf.set(shots[last].file, (lastOf.get(shots[last].file) || 0) + 1);
    }
    gathering = null;
    if (trackParams.captionDepth === 'behind') {
      // Only the moments a word is back there are drawn; the rest is empty.
      const drawn = new Set(shots.filter(isBehind).map((s) => s.file));
      shots.splice(0, shots.length, ...shots.filter((s) => drawn.has(s.file)));
      track.forEach((piece) => { if (!drawn.has(piece.file)) piece.file = blank; });
      lastOf.clear();
    }
    const task = { captions: true, params: trackParams, canvasWidth, canvasHeight, pictureIds: [] };
    if (shots.length) await drawShots(shots, task, createCaptionPainter(task), () => task, ({ file }) => { for (let n = lastOf.get(file) || 0; n > 0; n -= 1) partDone(); });
    // An edited video (V2.5.0): the captions are drawn in SOURCE time, over
    // the original's whole length — their words, timings and keyframes all
    // live there — and the finished slices are then laid onto the timeline
    // (shared/timelineMap.js's remapSourceTrack). The frames are untouched;
    // only their times move, so a caption cut in two shows each half exactly
    // as it looked before the cut.
    gap(at, edit ? edit.sourceDuration : videoDuration);
    // A deleted piece left as a gap shows no caption (its speech was deleted).
    return edit ? remapSourceTrack(track, edit.segments, blank) : track;
  };
  const blendCaptions = [];
  let segments;
  if (blendLayers.length > 1) {
    segments = await buildCaptionTrack(captionLayerParams(inFront, blendLayers, blendLayers[0], cssConfig.profile), outDir, blankFile);
    for (const mode of blendLayers.slice(1)) {
      const dir = path.join(outDir, `blend-${mode}`);
      fs.mkdirSync(dir, { recursive: true });
      blendCaptions.push({
        mode,
        segments: await buildCaptionTrack(captionLayerParams(inFront, blendLayers, mode, cssConfig.profile), dir, await generateBlankFrame(canvasWidth, canvasHeight, dir))
      });
    }
  } else {
    segments = await buildCaptionTrack(inFront, outDir, blankFile);
  }

  // Manually placed captions + text overlays are a SECOND layer, composited
  // separately so the caption's Text Blend Mode can't bleed onto them — see
  // buildTextElementSegments. `text` is empty for a project with none, in
  // which case the compositor adds no second layer at all and the export is
  // byte-identical to one from before this feature existed.
  // The two KINDS become two separate layers, because blending happens per
  // layer and they want opposite behaviour (see graphicsCompositor.js's
  // extraLayers): a manual caption is meant to be indistinguishable from the
  // transcript's own captions, so it takes the caption's Text Blend Mode; an
  // overlay is independent artwork and must never be dragged through it.
  //
  // Both are built by the SAME function — one model, one renderer; only
  // which stream they land in differs.
  // THE LAYER STACK (shared/visualLayers.js): every text element, image and
  // shape, and the transcript's captions, in one order — cut into runs that
  // composite the same way. Each run below and above the captions becomes
  // one stream of its own (graphicsCompositor's layerRuns), composited in
  // order. A project nobody has restacked uses the derived default order,
  // which reproduces V1.3 — the same four streams, the same frames.
  const allElements = normalizeTextElementList(params.textElements);
  const stack = resolveLayerStack({
    layerOrder: Array.isArray(params.layerOrder) ? params.layerOrder : safeJsonList(params.layerOrder),
    textElements: allElements,
    imageLayers: normalizeImageLayerList(params.imageLayers),
    shapeLayers: normalizeShapeLayerList(params.shapeLayers),
    graphicLayers: normalizeGraphicLayerList(params.graphicLayers),
    motionLayers: normalizeMotionLayerList(params.motionLayers),
    lists: normalizeListList(Array.isArray(params.lists) ? params.lists : safeJsonList(params.lists))
  });
  // V2.2 DYNAMIC OCCLUSION: each relationship's SUBJECT takes its place in
  // the stack, above the layers it hides. Every relationship is inserted (not
  // only those on at one instant) because the runs below are cut once for the
  // whole timeline; each pass simply draws nothing outside its own span, so
  // the picture matches the preview's. Nothing is inserted for a project
  // without occlusion.
  const occlusionReaders = buildMaskReaders(params, 'occlusionSegmentations');
  const occlusionTracks = buildTracks(params.occlusionTracks);
  // Effects at the video's own cuts (shared/cutEffects.js): short scenes
  // straight over the video, under every other layer.
  // The file's length: a transition's outgoing shot holds its last frame there.
  // An already-cut file (sourceIsTimeline) has no footage past a cut: every
  // outgoing shot holds the frame before it (sceneFrames, ownSourceTimes).
  const cuts = picture ? cutsWithEffects(picture.segments, params.cutEffects, picture.sourceDuration ?? Infinity) : [];
  const cutScenes = normalizeTextElementList(cutEffectScenes(cuts));
  if (cutScenes.length) stack.unshift(...cutScenes.map((item) => ({ type: 'text', id: item.id, item })));
  const stackWithOcclusion = stackWithSubjects(goBehind && phrases.length ? withCaptionsBehind(stack) : stack, occludedLayersAt(
    normalizeOcclusionList(params.occlusions), null, (key) => occlusionReaders.has(key) && occlusionTracks.has(key)
  ));
  // Scenes with a moving background (a b-roll clip, the speaker blurred):
  // their frames pulled once, before any run draws (backend/utils/sceneFrames.js).
  const sceneFrames = await prepareSceneFrames({
    elements: [...allElements, ...cutScenes],
    // ...and the motion scenes that show the video (V2.10).
    motionLayers: normalizeMotionLayerList(params.motionLayers).filter(motionLayerShowsVideo),
    sourcePath,
    sourceAt: sourceIsTimeline ? (t) => t : editTimes(picture).sourceAt,
    ownSourceTimes: !sourceIsTimeline,
    fps: sampleFps,
    canvasWidth,
    canvasHeight,
    outDir,
    // A speaker scene wears the video's colour (V2.9.27), at that moment and on that part (V2.9.60).
    videoTransform: params.videoTransform,
    pictureSegments: picture ? picture.segments : null
  });
  // Where the video sits at a moment, for a transition's outgoing shot: its
  // resting box, moved, scaled and turned as the video is (without the
  // transitions' own pushes), with its rounded corners.
  const outgoingTransform = withoutCutPushes(withCutZooms(withScenePushes(params.videoTransform, normalizeTextElementList(params.textElements)), cuts));
  let outgoingStyle = params.videoStyle;
  if (typeof outgoingStyle === 'string') { try { outgoingStyle = JSON.parse(outgoingStyle); } catch { outgoingStyle = null; } }
  const outgoingPlacementAt = cuts.some((c) => c.outgoing)
    ? outgoingPlacement({
      transform: outgoingTransform,
      canvasWidth, canvasHeight,
      boxWidth: videoBox?.boxWidth || canvasWidth,
      boxHeight: videoBox?.boxHeight || canvasHeight,
      cornerRadius: normalizeVideoStyle(outgoingStyle).cornerRadius
    })
    : null;
  const runs = [];
  const behindTrack = async () => {
    const dir = path.join(outDir, 'words-behind');
    fs.mkdirSync(dir, { recursive: true });
    return buildCaptionTrack({ ...params, captionDepth: 'behind' }, dir, await generateBlankFrame(canvasWidth, canvasHeight, dir));
  };
  for (const run of layerRuns(stackWithOcclusion).filter((r) => r.kind !== 'captions')) {
    const segments = run.kind === CAPTIONS_BEHIND_ID
      ? await behindTrack()
      : run.kind === 'subject'
      ? await buildSubjectMatteSegments(run.entries[0], params, occlusionReaders, occlusionTracks, canvasWidth, canvasHeight, videoDuration, outDir, blankFile, videoBox, picture)
      : await buildRunSegments(run.entries, params, canvasWidth, canvasHeight, videoDuration, outDir, blankFile, { imageSources, filePrefix: `run${run.index}`, sceneFrames, outgoingPlacementAt });
    if (segments.length) runs.push({ kind: run.kind, beneathCaptions: run.beneathCaptions, segments });
    partDone();
  }
  // The V1.3 names, for the default stack's shape (one stream beneath the
  // captions, one blended manual-caption stream, one plain stream above):
  // kept so callers and tests that speak in them still work.
  const firstRun = (pred) => runs.find(pred)?.segments || [];

  // Object-aware effects: their own streams, under everything (see
  // buildObjectEffectSegments). Empty for a project without them.
  let objectEffects = { overlay: [], masks: [], background: [], subjectMask: [] };
  try {
    objectEffects = await buildObjectEffectSegments(params, canvasWidth, canvasHeight, videoDuration, outDir, blankFile, videoBox, imageSources, picture);
  } catch (err) {
    // An effect that cannot be drawn costs the effects, never the export.
    if (err instanceof ExportCancelled) throw err;
    console.error(`[GraphicsExport] Object effects skipped: ${err.message}`, err.stack);
  }
  // Glass: more blur masks, laid in by the same compositor stages.
  try {
    const glass = await buildGlassMaskSegments(params, canvasWidth, canvasHeight, videoDuration, outDir, blankFile);
    if (glass.length) objectEffects = { ...objectEffects, masks: [...(objectEffects.masks || []), ...glass] };
  } catch (err) {
    if (err instanceof ExportCancelled) throw err;
    console.error(`[GraphicsExport] Glass blur skipped: ${err.message}`, err.stack);
  }
  partDone();

  return {
    captions: segments,
    // The caption track's own blend mode, and the other blend layers' tracks.
    captionLayerBlend: blendLayers[0],
    blendCaptions,
    runs,
    objectEffects,
    imagesUnder: firstRun((r) => r.beneathCaptions),
    manualCaptions: firstRun((r) => !r.beneathCaptions && r.kind === 'caption-blend'),
    text: firstRun((r) => !r.beneathCaptions && r.kind === 'plain')
  };
}

function safeJsonList(raw) {
  if (typeof raw !== 'string') return null;
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : null; } catch { return null; }
}
