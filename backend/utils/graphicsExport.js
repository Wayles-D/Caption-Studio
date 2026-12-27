/**
 * Production entry point for the shared graphics renderer's export path.
 * Wires together graphicsFrameGenerator.js (Layout/Timing + Graphics) and
 * graphicsCompositor.js (Compositing) into one call the upload/regenerate
 * controllers can try BEFORE falling back to the existing ASS/libass burn —
 * never instead of it. This is the one place that decides, per job, whether
 * the caption graphics pipeline is even attempted.
 *
 * Safety model: `canGenerateGraphicsFrames` gates on preset/mode scope (see
 * shared/captionGraphics.js's canDrawCaptionFrame) BEFORE anything is
 * rendered, and any failure during rendering/compositing is caught here and
 * reported as "not handled" rather than thrown — callers always have a
 * working fallback (the ASS pipeline) and a job can never fail outright
 * because the newer, less-exercised renderer hit a bug.
 */
import fs from 'fs';
import path from 'path';
import { canGenerateGraphicsFrames, buildFullTimelineSegments } from './graphicsFrameGenerator.js';
import { compositeGraphicsCaptionTrack, getVideoInfo, frameRateValue } from './graphicsCompositor.js';
import { probeVideo, makeExportSource, PROXY_LONG_SIDE } from './proxyVideo.js';
import { normalizeImageLayerList } from '../../shared/imageLayer.js';
import { normalizeShapeLayerList } from '../../shared/shapeLayer.js';
import { normalizeGraphicLayerList, graphicLayerPictureAssets } from '../../shared/graphicLayer.js';
import { normalizeMotionLayerList, motionLayerPictureAssets } from '../../shared/motionLayer.js';
import { loadImageSources } from './imageAssets.js';
import { prepareVideoComposition, compositionNeedsRender } from './videoDecoration.js';

/**
 * Every picture this render needs: the image LAYERS, and any image used as a
 * replaced BACKGROUND (shared/objects/subject.js). Both are the user's own
 * files, and an export missing the background image would quietly lose it.
 */
function imageAssetsNeeded(params) {
  const layers = normalizeImageLayerList(params.imageLayers);
  const backgrounds = normalizeObjectEffectList(params.objectEffects)
    .filter((e) => e.type === 'background' && e.enabled !== false && e.appearance?.mode === 'image' && e.appearance.imageAssetId)
    .map((e) => ({ assetId: e.appearance.imageAssetId }));
  // Shapes filled with a picture (V2.8.6) need theirs decoded too.
  const shapeFills = normalizeShapeLayerList(params.shapeLayers)
    .filter((s) => s.enabled !== false && s.appearance.fill.kind === 'image')
    .map((s) => ({ assetId: s.appearance.fill.assetId }));
  // ...and the pictures in list cards (V2.8.6).
  const listPictures = normalizeListList(params.lists).flatMap(listImageAssets);
  // ...and scene backgrounds that are pictures (V2.9.20).
  const scenePictures = scenePictureAssets(normalizeTextElementList(params.textElements));
  // ...and pictures shown by Motion Studio parts (V2.9.34).
  const motionPictures = motionLayerPictureAssets(normalizeMotionLayerList(params.motionLayers));
  // ...and the photo cards' and logo outros' pictures (V2.9.44).
  const graphicPictures = graphicLayerPictureAssets(normalizeGraphicLayerList(params.graphicLayers));
  return [...layers, ...backgrounds, ...shapeFills, ...listPictures, ...scenePictures, ...motionPictures, ...graphicPictures];
}
import { normalizeObjectEffectList } from '../../shared/objects/effects.js';
import { migrateProjectDocument } from '../../shared/projectMigration.js';
import { normalizeVideoEdits, snapEditsToFrames, isIdentityEdits, resolveSegments, sourceSpanToTimeline } from '../../shared/timelineMap.js';
import { cameraZooms, withCameraMoves } from '../../shared/cameraMoves.js';
import { focusFlashSpans } from '../../shared/motion/focusFlash.js';
import { normalizeListList, listImageAssets } from '../../shared/listCards.js';
import { scenePictureAssets, withScenePushes } from '../../shared/scene.js';
import { normalizeCutEffects, cutsWithEffects, withCutZooms, cutSoundCrossfades } from '../../shared/cutEffects.js';

/** Whether a project has anything only this pipeline can draw: text elements, image layers, shapes or object effects. */
function hasVisualObjects(params) {
  return normalizeTextElementList(params.textElements).some(isTextElementRenderable)
    || normalizeImageLayerList(params.imageLayers).some((img) => img.enabled !== false)
    || normalizeShapeLayerList(params.shapeLayers).some((s) => s.enabled !== false)
    // ...a graphic (V2.9.29).
    || normalizeGraphicLayerList(params.graphicLayers).some((g) => g.enabled !== false)
    // ...a motion scene (V2.10).
    || normalizeMotionLayerList(params.motionLayers).some((m) => m.enabled !== false)
    || normalizeListList(params.lists).some((l) => l.enabled !== false && l.t)
    || normalizeObjectEffectList(params.objectEffects).some((e) => e.enabled !== false)
    // An effect at the video's own cuts (shared/cutEffects.js) is drawn here too.
    || (!!normalizeCutEffects(params.cutEffects) && !!(params.pictureEdits || params.videoEdits))
    // ...and the VIDEO's own look (V2.9.60): its colour grade (over time or by
    // part too), its Adjust, its placement, keyframes and fades. The ASS
    // fallback draws none of them, so a graded video with no captions used
    // to export as shot.
    || videoNeedsRender(params.videoTransform);
}

function videoNeedsRender(videoTransform) {
  if (!videoTransform || typeof videoTransform !== 'object') return false;
  return isGradedAnywhere(videoTransform)
    || Object.keys(videoTransform.gradeParts || {}).length > 0
    || videoHasAdjust(videoTransform)
    || !isIdentityVideoTransform(videoTransform);
}
import { groupWordsToPhrases, sanitizePhraseTimings } from './phraseGrouper.js';
import { normalizeCaptionEventList, resolveCaptionPhrases } from '../../shared/captionEvent.js';
import { getASSStyleFromConfig } from '../../shared/captionConfig.js';
import { normalizeTextElementList, isTextElementRenderable } from '../../shared/textElement.js';
import { isGradedAnywhere } from '../../shared/gradeTimeline.js';
import { videoHasAdjust, isIdentityVideoTransform } from '../../shared/videoTransform.js';

/**
 * WHY this exists: every failure in this module degrades the job to the ASS
 * renderer, which silently drops video transforms AND caption transform
 * keyframes. The user only ever saw "the advanced renderer couldn't run this
 * time" while the actual cause — an ffmpeg filter-graph error, carrying the
 * real reason in its stderr tail — stayed buried in the server console. That
 * made a reproducible user-side failure effectively undiagnosable remotely.
 *
 * The reason is now recorded here and surfaced in the API response
 * (see uploadController.js's `graphicsFailureReason`) so a failing export
 * reports what actually broke instead of only that something did.
 */
let lastGraphicsFailure = null;

function recordFailure(stage, message, stack) {
  lastGraphicsFailure = { stage, message, stack: stack || null, at: new Date().toISOString() };
  return false;
}

/**
 * The reason the last `tryRenderCaptionsWithGraphics` call fell back, or null
 * if it succeeded. Read once per job by the controllers, right after the call.
 */
export function getLastGraphicsFailure() {
  return lastGraphicsFailure;
}

/**
 * The FALLBACK's second pass: composites the project's text elements —
 * overlays, manual captions, cinematic interludes — onto a video whose
 * captions were already burned by the ASS pipeline.
 *
 * Those elements exist only in this renderer; the ASS burn cannot draw them.
 * So without this, any render that fell back (a caption preset outside the
 * graphics renderer's scope, or a failure there) silently lost every overlay
 * and interlude, however well the rest of it went. The captions layer here is
 * empty; the audio is copied from the input untouched, because the fallback
 * burn has already mixed the sound effects into it.
 *
 * @returns {Promise<boolean>} true when there were text elements and they are now in outputPath; false (and outputPath untouched) when there were none.
 */
/**
 * The project's edit list as an export renders it (V2.5.0): snapped to the
 * file's own frame grid, with each piece's place on the timeline — or null
 * for an uncut video. The one definition the graphics export and the ASS
 * fallback (editedFallback.js) both use, so they cannot disagree.
 */
export function exportVideoSegments(params, sourceDuration, frameRate) {
  const edits = snapEditsToFrames(normalizeVideoEdits(params?.videoEdits, sourceDuration), frameRateValue(frameRate), sourceDuration);
  return edits && !isIdentityEdits(edits, sourceDuration) ? resolveSegments(edits, sourceDuration) : null;
}

/**
 * THE PICTURE'S pieces (V2.9.24): its own list when it was cut on its own
 * (params.pictureEdits), else the same as the sound's. What the frames are
 * cut from; the sound is cut from exportVideoSegments.
 */
export function exportPictureSegments(params, sourceDuration, frameRate) {
  return params?.pictureEdits
    ? exportVideoSegments({ videoEdits: params.pictureEdits }, sourceDuration, frameRate)
    : exportVideoSegments(params, sourceDuration, frameRate);
}

// The edit option (V2.5.0): the fallback burned onto the EDITED video (editedFallback.js),
// so the effects that follow a tracked object read its masks through the edit list.
export async function compositeTextElementsOnto(videoPath, styles, outputPath, framesDir, { edit = null } = {}) {
  const params = styles || {};
  if (!hasVisualObjects(params)) return false;
  try {
    const { width, height, duration, frameRate } = await getVideoInfo(videoPath);
    const imageSources = await loadImageSources(imageAssetsNeeded(params));
    const { captions, runs, objectEffects } = await buildFullTimelineSegments([], params, width, height, duration, framesDir, {
      frameRate, imageSources, edit,
      // This video is already the edited one: a blurred-speaker scene reads it on its own clock.
      sourcePath: videoPath, sourceIsTimeline: true
    });
    await compositeGraphicsCaptionTrack(videoPath, captions, outputPath, {
      frameRate,
      duration,
      canvasWidth: width,
      canvasHeight: height,
      textBlendMode: getASSStyleFromConfig(params).textBlendMode,
      // The fallback's captions are already burned in, so anything stacked
      // beneath the captions can only go on top of them here.
      layerRuns: runs.map((run) => ({ ...run, beneathCaptions: false })),
      objectEffects
    });
    console.log(`[GraphicsExport] Composited ${runs.reduce((n, r) => n + r.segments.length, 0)} layer segments onto the fallback render.`);
    return true;
  } finally {
    try { fs.rmSync(framesDir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

/**
 * Attempts to render captions for `videoPath` via the graphics pipeline.
 *
 * @param {string} videoPath - Absolute path to the source video.
 * @param {object[]} words - Flat, speaking-order word list (same shape groupWordsToPhrases expects).
 * @param {object} styles - Raw style params (same object passed to generateSubtitleFromTranscript's options.styles).
 * @param {string} outputVideoPath - Absolute path to write the rendered video to.
 * @param {string} framesDir - Absolute path for this job's scratch PNG directory (removed before returning, success or failure).
 * @returns {Promise<boolean>} true if the graphics pipeline produced outputVideoPath — caller should skip the ASS burn. false if the caller must fall back to the ASS pipeline (unsupported preset/mode, or a rendering failure).
 */
/** Every PNG under a scratch dir, however deeply nested - the real frame count. */
function countPngs(dir) {
  let n = 0;
  const walk = (d) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory()) walk(path.join(d, e.name));
      else if (e.name.endsWith(".png")) n += 1;
    }
  };
  walk(dir);
  return n;
}

/**
 * @param {object} [options]
 * @param {'original'|'hd'} [options.exportSize='original'] - 'hd' renders at
 *   1080p (long side 1920): the original is shrunk once, at high quality,
 *   on the GPU, and everything after runs at a quarter of the pixels. A video
 *   already that small is exported as it is either way.
 */
export async function tryRenderCaptionsWithGraphics(videoPath, words, styles, outputVideoPath, framesDir, { exportSize = 'original' } = {}) {
  lastGraphicsFailure = null;
  try {
    const job = await prepareGraphicsRender(videoPath, words, styles, framesDir, { exportSize });
    if (!job) return false;
    const compositeStart = Date.now();
    await compositeGraphicsCaptionTrack(job.source, job.segments, outputVideoPath, job.compositeOpts);
    console.log(`[GraphicsExport] ffmpeg compositing: ${Date.now() - compositeStart}ms`);
    console.log(job.summary);
    return true;
  } catch (err) {
    // The full stack (not just err.message) is the whole point of this log
    // line — this catch is the ONLY place a graphics-render bug ever
    // surfaces (see this function's own doc comment: failures here are
    // swallowed and silently degrade to the ASS pipeline, which can't
    // reproduce caption transform keyframes or text blend mode at all), so
    // without it a real bug here is unfindable from logs alone.
    console.error(`[GraphicsExport] Graphics render failed, falling back to ASS: ${err.message}`);
    console.error(err.stack);
    // Also reported back to the client — see recordFailure's doc comment on why
    // console-only was not enough to diagnose this remotely.
    return recordFailure('render', err.message, err.stack);
  } finally {
    try {
      fs.rmSync(framesDir, { recursive: true, force: true });
    } catch (cleanupErr) {
      console.error(`[GraphicsExport] Failed to remove scratch frames dir ${framesDir}: ${cleanupErr.message}`);
    }
  }
}

/**
 * Everything an export needs BEFORE ffmpeg composites it: the phrases, the
 * source to read (the 1080p copy for an 'hd' export), and every layer's frames
 * drawn into framesDir. Returns { source, segments, compositeOpts, summary } —
 * compositeGraphicsCaptionTrack(source, segments, out, compositeOpts) is the
 * export — or false (after recordFailure) when the graphics renderer cannot
 * take this project. Shared by the one-pass export above and the background
 * renderer (renderCache.js), which composites the same frames a window at a
 * time. Throws on a real failure; the caller owns framesDir's cleanup.
 *
 * hdSourcePath: where the 1080p copy is kept, when it should outlive this
 * render (the background renderer makes it once per video); inside framesDir
 * otherwise.
 */
export async function prepareGraphicsRender(videoPath, words, styles, framesDir, { exportSize = 'original', hdSourcePath = null, isBackground = undefined } = {}) {
  // The same migration a project gets when it opens (shared/projectMigration.js):
  // caption edits keyed to their captions' ids, keyframes checked — so an old
  // payload, or damaged data, renders exactly as the editor shows it.
  let params = migrateProjectDocument(styles || {}).doc;
  if (!canGenerateGraphicsFrames(params)) {
    return recordFailure('unsupported-scope', `Preset/mode outside the graphics renderer's scope (captionMode='${params.captionMode}', preset='${params.preset || params.currentPreset}').`);
  }
  // A video with no speech has nothing to caption — but it can still carry
  // text overlays and cinematic interludes, and those exist ONLY in this
  // pipeline (the ASS fallback cannot draw them). So an empty transcript
  // falls back only when there is no text to draw either; otherwise the
  // caption layer is simply empty.
  // ...and the same for image layers: they too exist only in this pipeline.
  // ...and a reshaped canvas or a decorated video (shared/composition.js).
  const hasTextElements = hasVisualObjects(params) || compositionNeedsRender(params);
  const hasWords = Array.isArray(words) && words.length > 0;
  if (!hasWords && !hasTextElements) {
    return recordFailure('no-words', 'No words supplied to render.');
  }

  let phrases = [];
  if (hasWords) try {
    // CAPTION EVENTS WIN when the project has them (see
    // shared/captionEvent.js). Regrouping the word list here would discard
    // every retime, split and merge the user made — the grouper is a pure
    // function of word timings and pauses, so a caption dragged next to its
    // neighbour would come back MERGED with it, and a split caption would
    // come back whole. The grouper still produces the first version of the
    // list; after that this renders what the user actually has on screen.
    const captionEvents = normalizeCaptionEventList(params.captionEvents);
    phrases = captionEvents.length
      ? sanitizePhraseTimings(resolveCaptionPhrases(words, captionEvents))
      : sanitizePhraseTimings(groupWordsToPhrases({ words }));
  } catch (err) {
    console.error(`[GraphicsExport] Failed to group words into phrases, falling back to ASS: ${err.message}`, err.stack);
    return recordFailure('phrase-grouping', err.message, err.stack);
  }
  if (!phrases.length && !hasTextElements) return recordFailure('no-phrases', 'Word list produced no renderable phrases.');

  {
    // A 1080p export works from a high-quality 1080p copy of the original —
    // made here, inside the job's scratch folder (removed with it), unless
    // the caller keeps one (hdSourcePath) — made once, reused after.
    let source = videoPath;
    if (exportSize === 'hd') {
      const info = await probeVideo(videoPath);
      if (Math.max(info.width, info.height) > PROXY_LONG_SIDE) {
        fs.mkdirSync(framesDir, { recursive: true });
        source = hdSourcePath || path.join(framesDir, 'export-source-1080p.mp4');
        if (!hdSourcePath || !fs.existsSync(hdSourcePath)) {
          const pending = `${source}.part.mp4`;
          const made = await makeExportSource(videoPath, pending, info);
          fs.renameSync(pending, source);
          console.log(`[GraphicsExport] 1080p source made on the ${made.engine.toUpperCase()} in ${made.seconds}s`);
        }
      }
    }
    const { width: sourceWidth, height: sourceHeight, duration: sourceDuration, hasAudio, frameRate } = await getVideoInfo(source);
    // THE EDIT LIST (V2.5.0, shared/timelineMap.js). Snapped to the file's own
    // frame grid, so every kept piece is whole frames. From here on `duration`
    // is the EDITED video's length — the timeline every layer is drawn on —
    // and the compositor plays the original's pieces end to end
    // (backend/utils/editedSource.js). No edits: exactly as before.
    const videoSegments = exportVideoSegments(params, sourceDuration, frameRate);
    // The PICTURE's pieces (V2.9.24) — the same length on the timeline.
    const pictureSegments = exportPictureSegments(params, sourceDuration, frameRate);
    const duration = videoSegments ? videoSegments[videoSegments.length - 1].timelineEnd : sourceDuration;
    // CAMERA MOVES (V2.9.46), once, on the transform everything below reads:
    // the video, and the masks and tracked objects that move with it.
    params = { ...params, videoTransform: withCameraMoves(params.videoTransform, cameraZooms(phrases, params, videoSegments, duration)) };
    // THE COMPOSITION (shared/composition.js): everything below renders at the
    // CANVAS's size, which is the source's own unless the project reshaped it.
    // The video is placed into it, with its decoration, by the compositor's
    // video chain (backend/utils/videoTransformFilter.js).
    const composition = prepareVideoComposition({
      composition: params.composition,
      videoStyle: params.videoStyle,
      sourceWidth,
      sourceHeight,
      outDir: path.join(framesDir, 'composition')
    });
    const { width, height } = composition;
    // Two independently composited layers: the transcript's captions, and
    // manually placed captions / text overlays. They are kept apart so the
    // caption's Text Blend Mode cannot bleed onto text the user coloured
    // deliberately — see buildTextElementSegments. `text` is empty (and no
    // second layer is added) for a project with no text elements.
    // Every picture the image layers use, decoded once for the whole render.
    const imageSources = await loadImageSources(imageAssetsNeeded(params));
    // Timed separately on purpose: "rendering" is two very different costs -
    // drawing and PNG-encoding thousands of transparent frames here, then
    // ffmpeg overlaying them in the composite below. One combined number
    // cannot tell you which to fix, and they have opposite remedies.
    const frameStart = Date.now();
    const { captions: segments, captionLayerBlend, blendCaptions, runs: layerRuns, manualCaptions: manualCaptionSegments, text: textSegments, objectEffects } =
      await buildFullTimelineSegments(phrases, params, width, height, duration, framesDir, {
        isBackground,
        frameRate,
        imageSources,
        // Where the video rests on the canvas: object effects place their
        // tracked regions through it, as the preview does.
        videoBox: { boxWidth: composition.boxWidth, boxHeight: composition.boxHeight },
        // The transcript's captions live in SOURCE time: drawn over the
        // original's length, then laid onto the edited timeline.
        edit: videoSegments ? { segments: videoSegments, sourceDuration } : null,
        // ...and what is IN the frame (masks, tracked objects, cut effects,
        // blurred-speaker scenes) follows the picture's own list.
        pictureEdit: pictureSegments ? { segments: pictureSegments, sourceDuration } : null,
        // What a blurred-speaker scene draws (shared/scene.js).
        sourcePath: source
      });
    // The VIDEO's own keyframed transform (see shared/videoTransform.js) —
    // passed through so the exported file reproduces the same zoom/pan/
    // rotate/fade the live preview shows, independent of captions. The
    // resolved text blend mode (shared/captionConfig.js's own single source
    // of truth, same resolver the preview's getCSSPreviewFromConfig call
    // uses) is passed through the same way, so the exported file's caption
    // compositing matches the live preview exactly.
    const frameMs = Date.now() - frameStart;
    const pngCount = countPngs(framesDir);
    console.log(`[GraphicsExport] Frame generation: ${pngCount} PNGs in ${frameMs}ms (${pngCount ? (frameMs / pngCount).toFixed(0) : 0}ms each)`);

    const compositeOpts = {
      // A scene that pushes moves the video too (shared/scene.js).
      // ...and a zoom punch at a cut of the video (shared/cutEffects.js).
      videoTransform: {
        ...(withCutZooms(
          withScenePushes(params.videoTransform, normalizeTextElementList(params.textElements)),
          pictureSegments ? cutsWithEffects(pictureSegments, params.cutEffects) : []
        ) || {}),
        // The video's length, for its fade out (V2.9.27, shared/videoTransform.js).
        timelineEnd: duration
      },
      // The picture's own height: what the focus flash's blur is a share of.
      sourceHeight,
      // The text layers are laid onto the video's own frame grid (see
      // compositeGraphicsCaptionTrack), so an edge lands on the same frame
      // the preview switches on.
      frameRate,
      duration,
      canvasWidth: width,
      canvasHeight: height,
      composition,
      textBlendMode: getASSStyleFromConfig(params).textBlendMode,
      // BLEND LAYERS (V2.9.20, shared/wordBlend.js): the caption track's own
      // mode, and one stream per other mode its words use (none usually).
      captionLayerBlend,
      blendSegments: blendCaptions,
      // Manually placed CAPTIONS composite with the caption's own blend mode
      // (they are meant to look like the transcript's captions); text
      // OVERLAYS composite with a plain alpha-over, never that blend. Both
      // are empty for a project without them, in which case no extra layer
      // is added at all.
      // The layer stack's runs (shared/visualLayers.js), in order — text
      // elements, images and shapes, beneath and above the captions.
      layerRuns,
      // Object-aware effects (shared/objects/effects.js): an overlay under
      // every layer, and masked blurs of the video itself.
      objectEffects,
      // The audio timeline (sound effects + imported audio tracks — see
      // shared/audioTimeline.js). Passed through the same way videoTransform
      // above is, so the exported file's audio is resolved from the exact
      // data the live preview schedules its playback from.
      audio: params.audio,
      hasSourceAudio: hasAudio,
      // The kept pieces, on the timeline (null: the video is uncut) — the
      // sound's, and the picture's (V2.9.24; the frames are cut from these).
      videoSegments,
      pictureSegments,
      // Transitions whose sound crossfades (V2.9.40): where, and for how long.
      soundCrossfades: pictureSegments ? cutSoundCrossfades(cutsWithEffects(pictureSegments, params.cutEffects, sourceDuration), videoSegments) : [],
      // The keyword focus flash (shared/motion/focusFlash.js): worked out in
      // source time, like the words, then laid onto the edited timeline.
      focusFlash: focusFlashSpans(phrases, params).flatMap((s) => (videoSegments
        ? sourceSpanToTimeline(videoSegments, s.start, s.end).map((t) => ({ start: t.start, end: t.end, mode: s.mode }))
        : [s]))
    };
    const summary = (`[GraphicsExport] Rendered ${segments.length} caption segments${manualCaptionSegments.length ? ` + ${manualCaptionSegments.length} manual-caption segments` : ''}${textSegments.length ? ` + ${textSegments.length} text-overlay segments` : ''} via the graphics pipeline (preset: ${params.preset || 'default'}).`);
    return { source, segments, compositeOpts, summary };
  }
}

/**
 * Where a job's scratch caption-frame PNGs live — outside the output/
 * uploads/transcripts/subtitles dirs cleanup.js already sweeps, so it's
 * exposed here for the controllers to pass in and for cleanup.js's orphan
 * sweep to also cover (see runPeriodicCleanup).
 */
export function graphicsFramesDirFor(baseOutputDir, baseName) {
  return path.join(baseOutputDir, `${baseName}_graphics_frames`);
}
