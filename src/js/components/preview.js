/**
 * Center Preview Workspace Component for BHYND
 */
import { appState, subscribe, updateState, MOCK_SUBTITLES, getStyleParams } from '../state.js';
import { getCSSPreviewFromConfig, applyCaseTransform, resolveWordStyleMetadata, resolveWordTextCase, applyOpacityToColor } from '../../../shared/captionConfig.js';
import { captionBlendLayers, captionLayerParams } from '../../../shared/wordBlend.js';
import { resolveFontFace } from '../../../shared/fontRegistry.js';
import { resolveRollingStackFrame, chunkRawText, buildRollingStackChunks, resolveRollingStackWindow } from '../../../shared/rollingStack.js';
import { drawCaptionWith3d, canDrawCaptionFrame, isGraphicsRendererDefault, drawCaptionFrame, drawRollingStackFrame, measureSentenceFrame, measureRollingStackFrame } from '../../../shared/captionGraphics.js';
import { initCanvasTransform, updateCanvasTransformOverlay, hideCanvasTransformOverlay, setTextElementBoxes, setGraphicBoxes } from './canvasTransform.js';
import { phase } from '../debug/hangWatch.js';
import { isImageLayerActive, drawImageLayer, imageLayerSourceId } from '../../../shared/imageLayer.js';
import { isShapeLayerActive, drawShapeLayer } from '../../../shared/shapeLayer.js';
import { drawGraphicLayer, isGraphicLayerActive } from '../../../shared/graphicLayer.js';
import { resolveLayerStack, layerRuns, withCaptionsBehind } from '../../../shared/visualLayers.js';
import { getImagePicture, setImagePictureListener } from './imageLayers.js';
import { getSceneVideoFrame, setSceneClipListener, pauseIdleSceneClips } from './sceneClips.js';
import { setCutOutgoingListener, tickCutOutgoing } from './cutOutgoing.js';
import { withoutCutPushes } from '../../../shared/cutEffects.js';
import { resolveVideoTransformAtTime } from '../../../shared/videoTransform.js';
import { normalizeVideoStyle } from '../../../shared/composition.js';
import { getCutEffectScenes } from './cutEffects.js';
import { isCutEffectScene } from '../../../shared/cutEffects.js';
import { resolvePhraseParams } from '../../../shared/captionTransform.js';
import { getActiveTextElements, textElementToPhrase, resolveTextElementParams, orderForCompositing, resolveTextElementTransform3d, textElement3dPlacement, textElementPinPlacement } from '../../../shared/textElement.js';
import { paintScene } from '../../../shared/scene.js';
import { drawWithTransform3d, drawWithHomography, textOptsAtScale } from '../../../shared/transform3d.js';
import { initVideoCanvasControls } from './videoCanvasControls.js';
import { initCompositionView, drawnVideoTransform } from './compositionView.js';
// The video's colour (V2.9.27): the one SVG filter every drawing of the video shares.
import { videoAdjustFilter, videoAdjustedCopy } from './videoAdjustDraw.js';
import { getPicturePlayer } from '../timelineClock.js';
import { initGradeRenderer } from './gradeRenderer.js';
import { initRhythm } from './rhythm.js';
import { initObjectDetection } from './objectDetection.js';
import { initObjectOverlay, currentPlacement } from './objectOverlay.js';
import { initSurfaceOverlay } from './surfaceOverlay.js';
import { syncObjectEffectsCanvas } from './objectEffects.js';
import { initAudioEngine } from './audioEngine.js';
import { initCutPlayback } from '../cutPlayback.js';
import { initVideoEditing } from './videoEditing.js';
import { initPictureLayer } from '../pictureLayer.js';
import { initVideoSound } from './videoSound.js';
import { initKeyboardShortcuts } from './keyboardShortcuts.js';
import { getCanvasContentRect } from '../utils/canvasGeometry.js';
import { occludedLayersAt, stackWithSubjects, CAPTIONS_BEHIND_ID } from '../../../shared/objects/occlusion.js';
import { wordsGoBehind, wordPathAt, lineSpan } from '../../../shared/wordPath.js';
import { paintSubjectRun, canOcclude, occlusionsNow } from './occlusion.js';
import { getTimelineTime, getTimelineDuration, seekTimeline, sourceTimeAt, isBlankAt } from '../timelineClock.js';
import { focusFlashSpans, focusFlashAt, focusFlashCss } from '../../../shared/motion/focusFlash.js';
import { isListActive, drawListLayer } from '../../../shared/listCards.js';
import { isMotionLayerActive, drawMotionLayer, prepareMotionLayer, recipeFonts, MOTION_RECIPES, motionLayerUsesCode, motionPictureId, solidFonts } from '../../../shared/motionLayer.js';
import { motionTextFont } from '../../../shared/motionStudio/textFont.js';
import { styledFaces } from '../../../shared/motionStudio/typeset.js';
import { motionCodeReady, loadMotionCode } from '../../../shared/motionStudio/code.js';
import { motionGlyphs } from './motionLayers.js';
import { liveSolids } from './solidSource.js';
import { syncMotionOverlay } from './motionOverlay.js';

// KEYWORD FOCUS FLASH (V2.8.3, shared/motion/focusFlash.js): the video — and
// its stand-in across cuts — filtered for a beat on each keyword. The spans
// are worked out again only when what they depend on changes.
let focusCache = { phrases: null, transforms: null, mode: null, spans: [] };
// The video's ONE filter: its colour (Adjust) first, then a keyword's focus
// flash — written together, so neither wipes the other on the next tick.
function applyFocusFlash(previewVideo, sourceTime, timelineTime) {
  const phrases = appState.phrases;
  const transforms = appState.captionTransforms;
  const mode = appState.focusFlash;
  if (focusCache.phrases !== phrases || focusCache.transforms !== transforms || focusCache.mode !== mode) {
    focusCache = { phrases, transforms, mode, spans: focusFlashSpans(phrases, getStyleParams()) };
  }
  const showing = sourceTime >= 0 ? focusFlashAt(focusCache.spans, sourceTime) : null;
  const flash = showing ? focusFlashCss(showing, previewVideo.clientHeight || 0) : '';
  const filter = [videoAdjustFilter(timelineTime), flash].filter(Boolean).join(' ');
  [previewVideo, document.getElementById('preview-video-standby')].forEach((v) => {
    if (v && v.style.filter !== filter) v.style.filter = filter;
  });
}

// Self-hosted local font loader: fonts are bundled with the project (see
// backend/fonts/ + shared/fontRegistry.js) and served statically by the
// backend, instead of fetched from Google Fonts. This guarantees the preview
// renders with the EXACT same font file FFmpeg/libass burns into the
// exported video (see backend/utils/ffmpeg.js's `fontsdir` option) — no
// dependency on the OS or an external CDN either way.
const loadedFontFaces = new Set();
let localFontStyleEl = null;

function ensureLocalFontStyleEl() {
  if (!localFontStyleEl) {
    localFontStyleEl = document.createElement('style');
    localFontStyleEl.id = 'caption-studio-local-fonts';
    document.head.appendChild(localFontStyleEl);
  }
  return localFontStyleEl;
}

/**
 * Registers an @font-face rule for one resolved font face (regular/italic/
 * bold/...), resolved through the exact same Font Registry the ASS exporter
 * uses, so a requested display name always maps to the identical bundled
 * file on both sides.
 *
 * @param {string} displayName - Font family as selected in the UI.
 * @param {string} [face='regular'] - Registry face key.
 */
export function loadLocalFontFace(displayName, face = 'regular') {
  if (!displayName) return;
  const resolved = resolveFontFace(displayName, face);
  const cacheKey = `${resolved.familyName}::${resolved.file}`;
  if (loadedFontFaces.has(cacheKey)) return;
  loadedFontFaces.add(cacheKey);

  const apiBaseUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';
  const fontUrl = `${apiBaseUrl}/fonts/${encodeURIComponent(resolved.file)}`;
  const weightDescriptor = resolved.bold ? '700' : '400';
  const styleDescriptor = resolved.italic ? 'italic' : 'normal';

  const rule = `@font-face { font-family: '${resolved.familyName}'; src: url('${fontUrl}'); font-weight: ${weightDescriptor}; font-style: ${styleDescriptor}; font-display: swap; }`;
  ensureLocalFontStyleEl().appendChild(document.createTextNode(rule));
}

/**
 * Loads whichever font face the current preset's keyword tier needs (the
 * base font is loaded separately in applyCSSPreviewStyles). Reads the same
 * user-override-or-preset-default precedence resolveKeywordStyleConfig uses,
 * so the exact face actually rendered is always the one loaded.
 */
function loadKeywordDrivenFontFaces(cssConfig) {
  const keywordStyle = cssConfig.profile?.keywordStyle;
  if (!cssConfig.keywordDriven || !keywordStyle) return;

  const font = appState.keywordFont || keywordStyle.fontFamily;
  if (font) loadLocalFontFace(font, keywordStyle.face || 'regular');
}

/**
 * Registers AND awaits the face every PER-WORD style override needs (see
 * shared/captionTransform.js's resolveWordStyleOverride), redrawing once a
 * face actually finishes loading.
 *
 * Both halves matter. Registering the @font-face alone is not enough: the
 * canvas paints synchronously with `ctx.font`, and a family the browser
 * hasn't finished loading silently falls back to a default face instead of
 * erroring — so a word given its own font renders correctly in the export
 * (the server registers every bundled face up front) while looking
 * completely unchanged in the preview. And because the browser only
 * repaints the caption canvas when something asks it to, a PAUSED video
 * would keep showing that fallback indefinitely; hence the syncVideoSubtitles()
 * on first load, mirroring exactly what prepareGraphicsCanvas already does
 * for the caption's base font.
 */
function ensureWordStyleFontsReady(fontSizePx) {
  // A caption word's own style lives in appState.captionTransforms; a text
  // element's word's lives on that element (shared/textElement.js's
  // wordTransforms) — the same trap applies to both.
  const maps = [appState.captionTransforms, ...(appState.textElements || []).map((el) => el?.wordTransforms)];
  maps.filter(Boolean).forEach((overrides) => Object.keys(overrides).forEach((key) => {
    if (!key.startsWith('w')) return;
    const entry = overrides[key];
    if (!entry) return;
    // EVERY font this word will ever wear, not just the one it wears now: a
    // KEYFRAMED font lives in entry.keyframes and never touches entry.style,
    // so loading only the static style would leave the keyframed face
    // unloaded. The canvas paints synchronously with ctx.font and silently
    // falls back on a face the browser hasn't got, so the word would simply
    // render in the wrong font with nothing reported — the same trap the
    // static per-word font fell into once already.
    const variants = [];
    if (entry.style) variants.push(entry.style);
    (Array.isArray(entry.keyframes) ? entry.keyframes : []).forEach((k) => {
      const values = k?.values;
      if (values && (values.fontFamily || values.fontWeight != null)) {
        variants.push({ ...(entry.style || {}), ...values });
      }
    });
    variants.forEach((style) => loadWordStyleFont(style, fontSizePx));
  }));
}

/** Loads the one face a word style asks for, redrawing once it lands. */
function loadWordStyleFont(style, fontSizePx) {
  const family = style.fontFamily || appState.fontFamily;
  if (!family) return;
  // A word asking for italic needs the italic FILE when its family ships
  // one; for a family that doesn't, resolveFontFace returns the regular
  // face and paintText draws the synthetic slant instead, so requesting
  // 'italic' here is correct either way.
  const faceKey = style.italic ? 'italic' : 'regular';
  const resolved = resolveFontFace(family, faceKey);
  loadLocalFontFace(family, faceKey);
  ensureCanvasFontReady(resolved.familyName, style.fontWeight || '400', fontSizePx, resolved.italic)
    .then((justLoaded) => { if (justLoaded) syncVideoSubtitles(); });
}

/**
 * Shared-graphics-renderer preview path (shared/captionGraphics.js). Live for
 * every mode/preset canDrawCaptionFrame() accepts (== isGraphicsRendererDefault,
 * see that function's doc comment) — the SAME renderer backend/utils/
 * graphicsFrameGenerator.js uses for actual video export, so preview and
 * export can never visually disagree. Selection/transform editing (see
 * src/js/components/canvasTransform.js) rides along automatically whenever
 * this path is live, since caption mode/preset only ever decides layout, not
 * editability. Only the remaining Unified-Shadow-in-sentence-mode gap still
 * falls through to the legacy CSS/DOM path below.
 */
const canvasFontsReadyCache = new Set();

// `italic` is part of the key, not just family+weight: a per-word style
// override can ask for the italic face of a family whose regular face is
// already cached, and without the style component that would report "ready"
// for a face the browser has never actually loaded.
function ensureCanvasFontReady(fontFamily, fontWeight, fontSizePx, italic = false) {
  const key = `${fontFamily}::${fontWeight}::${italic ? 'italic' : 'normal'}`;
  if (canvasFontsReadyCache.has(key)) return Promise.resolve(false);
  const fontStr = `${italic ? 'italic ' : ''}${fontWeight || '400'} ${fontSizePx}px '${fontFamily}'`;
  return document.fonts.load(fontStr).then(() => {
    canvasFontsReadyCache.add(key);
    return true;
  }).catch(() => false);
}

/**
 * Sizes the graphics canvas to the ACTUAL rendering surface's current
 * on-screen box (device pixels) and kicks off font-readiness loading for the
 * base font — shared prep step for both the sentence-mode and Rolling Stack
 * canvas draw paths below. Returns null when that surface isn't laid out yet.
 *
 * Uses getCanvasContentRect() (see src/js/utils/canvasGeometry.js), NOT
 * `.phone-frame`'s own getBoundingClientRect() — .phone-frame has its own 4px
 * CSS border, included in its rect, while the canvas itself renders INSET
 * inside that border. Sizing the canvas's backing store off the
 * border-inclusive rect made it a few percent too large for its own actually
 * displayed CSS size, which the browser then silently downscaled to fit —
 * confirmed via direct pixel-buffer scanning against the reported caption
 * geometry (see private-notes debugging journal). getCanvasContentRect()
 * reads #preview-video, which shares this exact same box.
 */
function prepareGraphicsCanvas(canvas, fontFamily, fontWeight, fontSizePx) {
  const rect = getCanvasContentRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;

  const dpr = window.devicePixelRatio || 1;
  const targetW = Math.round(rect.width * dpr);
  const targetH = Math.round(rect.height * dpr);
  if (targetW <= 0 || targetH <= 0) return null;
  if (canvas.width !== targetW) canvas.width = targetW;
  if (canvas.height !== targetH) canvas.height = targetH;

  ensureCanvasFontReady(fontFamily, fontWeight, fontSizePx).then((justLoaded) => {
    if (justLoaded) syncVideoSubtitles();
  });
  // Any font a single word asked for itself needs the same load-then-redraw
  // treatment as the caption's own base font above.
  ensureWordStyleFontsReady(fontSizePx);

  return { ctx: canvas.getContext('2d'), targetW, targetH, cssPixelWidth: rect.width };
}

/**
 * Paints every manually placed caption / text overlay that should be on
 * screen right now (see shared/textElement.js) onto their own canvas layer.
 *
 * Uses the SAME drawCaptionFrame the transcript captions go through, with the
 * same {params, cssConfig} contract — an element's own sparse `style` is
 * merged over the global caption params, so "inherits the caption look until
 * you change something" falls out for free and any styling feature captions
 * gain later reaches these too, without being implemented twice.
 *
 * Several elements can be visible at once (they're allowed to overlap, and to
 * overlap captions), so the layer is cleared ONCE here and each element is
 * drawn with `clearCanvas: false` — the same compositing order the exporter
 * uses.
 */
const makeOffscreenCanvas = (w, h) => {
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  return off;
};

/**
 * Draws one image layer (shared/imageLayer.js's drawImageLayer — the call
 * the exporter makes) and returns its resting box for the transform layer,
 * in the same shape a text element's box has. Nothing is drawn until the
 * picture has decoded; the box is still published so it can be selected.
 */
function paintImageLayer(ctx, layer, currentTime, prepped) {
  // A playing moving picture draws from its sprite sheet — its first frame
  // (the picture itself) until that has decoded. The frame follows the time,
  // so playback (every display frame) and scrubbing both move it.
  const source = getImagePicture(imageLayerSourceId(layer)) || getImagePicture(layer.assetId);
  const g = drawImageLayer(ctx, layer, source, {
    canvasWidth: prepped.targetW,
    canvasHeight: prepped.targetH,
    time: currentTime,
    createOffscreenCanvas: makeOffscreenCanvas
  });
  return {
    id: layer.id,
    box: {
      x: g.centerX - g.width / 2, y: g.centerY - g.height / 2, width: g.width, height: g.height,
      centerX: g.centerX, centerY: g.centerY, rotationDeg: g.rotationDeg,
      cssPxScale: prepped.targetW / prepped.cssPixelWidth,
      homography: g.homography || null
    }
  };
}

/** Where the video sits at `time`, as an outgoing shot sees it (without the transitions' own pushes). */
function outgoingPlacementAt(time) {
  return { ...currentPlacement(time), transform: resolveVideoTransformAtTime(withoutCutPushes(drawnVideoTransform()), time) };
}

/** One text element onto a run's canvas — the shared renderer, as the exporter calls it. Returns its measured box. */
function paintTextElement(ctx, element, currentTime, baseStyleParams, prepped) {
  // A cinematic interlude (a scene) replaces the PICTURE: its background
  // fills this whole layer (the composition frame — the same box the video is
  // laid out in), hiding everything stacked beneath it — or, while it slides,
  // wipes or zooms in or out, the part it has reached (shared/scene.js). The
  // video keeps playing under it, so its audio is untouched.
  if (element.kind === 'interlude') {
    return paintScene(ctx, element, currentTime, {
      canvasWidth: prepped.targetW, canvasHeight: prepped.targetH, getPicture: getImagePicture,
      // A scene's b-roll clip, or the talking head blurred (sceneClips.js).
      getVideoFrame: getSceneVideoFrame,
      createOffscreenCanvas: makeOffscreenCanvas,
      // The outgoing shot of a transition at a cut is drawn where the video sits.
      videoPlacementAt: outgoingPlacementAt,
      layouts: drawnVideoTransform().layouts,
      videoCornerRadius: normalizeVideoStyle(appState.videoStyle).cornerRadius
    // (A layout without a headline has no words to hold: no handles on the video.)
    }, (c) => (element.layout && !element.text.trim() ? null : paintTextElementText(c, element, currentTime, baseStyleParams, prepped)));
  }
  return paintTextElementText(ctx, element, currentTime, baseStyleParams, prepped);
}

/** A text element's words (no scene background) — paintTextElement's text. */
function paintTextElementText(ctx, element, currentTime, baseStyleParams, prepped) {
  const baseFontSizePx = parseFloat(baseStyleParams.fontSize) || 14;
  // The SAME resolver the exporter uses — style bag over caption params,
  // then this element's own keyframes at this instant on top.
  const params = resolveTextElementParams(baseStyleParams, element, currentTime);
  const cssConfig = getCSSPreviewFromConfig(params);
  // A face the browser hasn't finished fetching falls back silently —
  // permanently so on a paused video (see ensureWordStyleFontsReady).
  if (element.style.fontFamily || element.style.fontWeight || element.style.italic) {
    const family = element.style.fontFamily || params.fontFamily;
    const faceKind = element.style.italic ? 'italic' : 'regular';
    const face = resolveFontFace(family, faceKind);
    loadLocalFontFace(family, faceKind);
    ensureCanvasFontReady(face.familyName, params.fontWeight || '400', parseFloat(params.fontSize) || baseFontSizePx, !!element.style.italic)
      .then((justLoaded) => { if (justLoaded) syncVideoSubtitles(); });
  }
  const frame = {
    canvasWidth: prepped.targetW,
    canvasHeight: prepped.targetH,
    cssPixelWidth: prepped.cssPixelWidth,
    activePhrase: textElementToPhrase(element),
    currentTime,
    cssConfig,
    params
  };
  // In 3D (V2.4.0): drawn flat as always, then projected about its pivot —
  // the exporter's exact steps (graphicsFrameGenerator.js). The box stays the
  // flat one (what the handles edit), with the projection for it to follow.
  // Pinned into a tracked surface (V2.9.70): the flat box mapped onto its
  // corners, in place of any 3D — the exporter's exact steps too.
  if (element.pin) {
    const flatBox = measureSentenceFrame(ctx, frame);
    const pinned = textElementPinPlacement(element, currentTime, flatBox, prepped.targetW, prepped.targetH);
    if (pinned) {
      const h = drawWithHomography(ctx, pinned.h, {
        bounds: pinned.bounds, canvasWidth: prepped.targetW, canvasHeight: prepped.targetH, createOffscreenCanvas: makeOffscreenCanvas, scalable: true
      }, (c, k) => drawCaptionFrame(c, textOptsAtScale({ ...frame, createOffscreenCanvas: makeOffscreenCanvas, clearCanvas: false }, k)));
      return { id: element.id, box: { ...flatBox, homography: h } };
    }
  }
  const t3d = resolveTextElementTransform3d(element, params, currentTime);
  if (t3d) {
    const flatBox = measureSentenceFrame(ctx, frame);
    if (!flatBox) return null;
    const { pivot, bounds } = textElement3dPlacement(t3d, flatBox, prepped.targetW);
    const h = drawWithTransform3d(ctx, t3d, {
      pivot, bounds, canvasWidth: prepped.targetW, canvasHeight: prepped.targetH, createOffscreenCanvas: makeOffscreenCanvas, scalable: true
    }, (c, k) => drawCaptionFrame(c, textOptsAtScale({ ...frame, createOffscreenCanvas: makeOffscreenCanvas, clearCanvas: false }, k)));
    return { id: element.id, box: { ...flatBox, homography: h } };
  }
  drawCaptionFrame(ctx, { ...frame, createOffscreenCanvas: makeOffscreenCanvas, clearCanvas: false });
  // Measured with the SAME ctx it was just painted into, so the box matches the pixels.
  const box = measureSentenceFrame(ctx, frame);
  return box ? { id: element.id, box } : null;
}

/** One shape layer (shared/shapeLayer.js's drawShapeLayer — the exporter's call). Returns its resting box. */
function paintShapeLayer(ctx, shape, currentTime, prepped) {
  const g = drawShapeLayer(ctx, shape, {
    canvasWidth: prepped.targetW,
    canvasHeight: prepped.targetH,
    time: currentTime,
    createOffscreenCanvas: makeOffscreenCanvas,
    // A picture-filled shape (V2.8.6) reads its picture as image layers do.
    getPicture: getImagePicture
  });
  return {
    id: shape.id,
    type: 'shape',
    box: {
      x: g.centerX - g.width / 2, y: g.centerY - g.height / 2, width: g.width, height: g.height,
      centerX: g.centerX, centerY: g.centerY, rotationDeg: g.rotationDeg,
      cssPxScale: prepped.targetW / prepped.cssPixelWidth,
      homography: g.homography || null
    }
  };
}

/** One graphic (V2.9.29, shared/graphicLayer.js's drawGraphicLayer — the exporter's call). Returns its resting box. */
function paintGraphicLayer(ctx, graphic, currentTime, prepped) {
  const g = drawGraphicLayer(ctx, graphic, {
    canvasWidth: prepped.targetW,
    canvasHeight: prepped.targetH,
    time: currentTime,
    createOffscreenCanvas: makeOffscreenCanvas,
    getPicture: getImagePicture
  });
  return {
    id: graphic.id,
    type: 'graphic',
    box: {
      x: g.centerX - g.width / 2, y: g.centerY - g.height / 2, width: g.width, height: g.height,
      centerX: g.centerX, centerY: g.centerY, rotationDeg: g.rotationDeg,
      cssPxScale: prepped.targetW / prepped.cssPixelWidth,
      homography: g.homography || null
    }
  };
}

/**
 * One motion scene (V2.10, shared/motionLayer.js's drawMotionLayer — the
 * exporter's call). Its 'video' is the playing <video> itself. Until the
 * letters a recipe is built from are in, it draws nothing and asks for a
 * redraw when they land. Returns its box (the whole frame: a scene has no
 * one place).
 */
const motionCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// Fonts asked for by a motion layer's text parts: loaded once, then the frame is drawn again
// (canvas text draws in a fallback font until its face is in; the export always has them all).
const motionFontsAsked = new Set();
function loadMotionTextFonts(scene) {
  (scene?.nodes || []).forEach((nd) => {
    if (nd.kind !== 'text' || !nd.text) return;
    [nd.text, ...styledFaces(nd)].forEach(loadMotionTextFont);
  });
}
function loadMotionTextFont(text) {
  const f = motionTextFont(text);
  const key = `${f.family}::${f.italic}::${f.displayName}::${f.face}`;
  if (!f.displayName || motionFontsAsked.has(key)) return;
  motionFontsAsked.add(key);
  loadLocalFontFace(f.displayName, f.face);
  document.fonts?.load(`${f.italic ? 'italic ' : ''}${text.weight || 700} 64px "${f.family}"`)
    .then((faces) => { if (faces?.length) syncVideoSubtitles(); })
    .catch(() => {});
}

function paintMotionLayer(ctx, layer, currentTime, prepped) {
  const faces = recipeFonts(MOTION_RECIPES[layer.recipe]);
  loadMotionTextFonts(layer.scene || { nodes: faces.map((f) => ({ kind: 'text', text: { font: f.font, weight: f.weight, italic: f.face === 'italic' } })) });
  const drawn = drawMotionLayer(ctx, layer, {
    canvasWidth: prepped.targetW,
    canvasHeight: prepped.targetH,
    time: currentTime,
    glyphs: motionGlyphs,
    solid: liveSolids(syncVideoSubtitles),
    media: (source) => {
      // A picture from Media (V2.9.34): drawn once it has loaded (the picture listener redraws).
      const pictureId = motionPictureId(source);
      if (pictureId) {
        const img = getImagePicture(pictureId);
        return img ? { image: img, width: img.naturalWidth, height: img.naturalHeight } : null;
      }
      if (source !== 'video') return null;
      // The picture on screen, in the video's colour (V2.9.64): its grade and
      // Adjust, as a speaker scene wears them and as the export draws it.
      const video = getPicturePlayer() || document.getElementById('preview-video');
      if (!video || video.readyState < 2 || !video.videoWidth) return null;
      const image = videoAdjustedCopy(video, { maxSide: 1920, slot: 'motion' }) || video;
      return { image, width: video.videoWidth, height: video.videoHeight };
    },
    // Motion blur draws a part on its own canvas first; while playing, with
    // fewer drawings (paused, it is exactly what the export draws).
    createCanvas: motionCanvas,
    blurCap: (getPicturePlayer() || document.getElementById('preview-video'))?.paused === false ? 8 : null
  });
  if (!drawn || solidFonts(layer).some((f) => motionGlyphs.advance('.', f.font, 100, f.weight) == null)) prepareMotionLayer(layer, motionGlyphs).then((ok) => { if (ok) syncVideoSubtitles(); });
  // Code on its parts (Stage 4): drawn without it until the sandbox is in, then redrawn.
  if (motionLayerUsesCode(layer) && !motionCodeReady()) loadMotionCode().then((ok) => { if (ok) syncVideoSubtitles(); });
  return {
    id: layer.id,
    type: 'motion',
    box: {
      x: 0, y: 0, width: prepped.targetW, height: prepped.targetH,
      centerX: prepped.targetW / 2, centerY: prepped.targetH / 2, rotationDeg: 0,
      cssPxScale: prepped.targetW / prepped.cssPixelWidth,
      homography: null
    }
  };
}

const isOnScreen = (entry, t) => (
  entry.type === 'text' ? getActiveTextElements([entry.item], t).length > 0
    : entry.type === 'image' ? isImageLayerActive(entry.item, t)
      : entry.type === 'shape' ? isShapeLayerActive(entry.item, t)
        : entry.type === 'graphic' ? isGraphicLayerActive(entry.item, t)
        : entry.type === 'motion' ? isMotionLayerActive(entry.item, t)
        : entry.type === 'list' ? isListActive(entry.item, t)
          : false
);

/**
 * The layer stack's runs for the preview: the stack cut by how it
 * composites (shared/visualLayers.js's layerRuns — the exporter's cut). With
 * the captions' blend mode at 'normal', a manual-caption run composites
 * exactly like a plain one, so the two are drawn together; with any other
 * blend mode it gets a canvas of its own, blended — as the exporter blends it.
 */
function previewRuns(stack, captionBlend) {
  const runs = layerRuns(stack).filter((run) => run.kind !== 'captions');
  if (captionBlend && captionBlend !== 'normal') return runs;
  const merged = [];
  layerRuns(stack).forEach((run) => {
    if (run.kind === 'captions') { merged.push(run); return; }
    const last = merged[merged.length - 1];
    // A SUBJECT run is never merged into its neighbours: the whole point of it
    // is that it stands between them (shared/objects/occlusion.js).
    // Nor are the caption words behind someone (shared/wordPath.js).
    const alone = (kind) => kind === 'captions' || kind === 'subject' || kind === CAPTIONS_BEHIND_ID;
    if (last && !alone(last.kind) && !alone(run.kind)) last.entries.push(...run.entries);
    else merged.push({ ...run, kind: alone(run.kind) ? run.kind : 'plain', entries: run.entries.slice() });
  });
  return merged.filter((run) => run.kind !== 'captions');
}

/**
 * A canvas per run. The first run beneath the captions draws on
 * #images-under-canvas and the first above them on #text-elements-canvas;
 * any further runs get canvases of their own, placed in the DOM directly
 * above the previous one (same z-index, so DOM order is stacking order).
 */
function runCanvas(slot, beneath) {
  const fixedId = beneath ? 'images-under-canvas' : 'text-elements-canvas';
  if (slot === 0) return document.getElementById(fixedId);
  const id = `layer-run-${beneath ? 'b' : 'a'}${slot}`;
  let canvas = document.getElementById(id);
  if (!canvas) {
    const previous = runCanvas(slot - 1, beneath);
    if (!previous) return null;
    canvas = document.createElement('canvas');
    canvas.id = id;
    canvas.className = beneath ? 'images-under-canvas' : 'text-elements-canvas';
    previous.after(canvas);
  }
  return canvas;
}

/**
 * Paints every text element, image layer and shape layer that should be on
 * screen right now, in the ONE layer stack's order (shared/visualLayers.js),
 * run by run, onto canvases beneath and above the captions canvas — the same
 * runs, in the same order, the exporter composites. Publishes each object's
 * box to the transform layer.
 */
function syncTextElementsCanvas(currentTime, baseStyleParams) {
  const stack = resolveLayerStack({
    layerOrder: appState.layerOrder,
    textElements: appState.textElements || [],
    imageLayers: appState.imageLayers || [],
    shapeLayers: appState.shapeLayers || [],
    graphicLayers: appState.graphicLayers || [],
    motionLayers: appState.motionLayers || [],
    lists: appState.lists || []
  });
  // Effects at the video's own cuts (shared/cutEffects.js): short scenes
  // straight over the video, under every other layer — as the exporter stacks them.
  const cutScenes = getCutEffectScenes();
  if (cutScenes.length) stack.unshift(...cutScenes.map((item) => ({ type: 'text', id: item.id, item })));
  // The SUBJECTS take their places in the stack (V2.2 dynamic occlusion):
  // everything beneath one is behind it. Nothing is inserted when no
  // relationship is on, so every other project's stack is what it was.
  // ...and the caption words behind someone take theirs, right over the video (V2.9.147).
  const behindNow = wordsGoBehind(appState.captionTransforms);
  const withSubjects = stackWithSubjects(behindNow ? withCaptionsBehind(stack) : stack, occludedLayersAt(
    occlusionsNow(), currentTime, canOcclude
  ));
  const captionBlend = getCSSPreviewFromConfig(baseStyleParams).textBlendMode;
  const runs = previewRuns(withSubjects, captionBlend);

  const textBoxes = [];
  const graphicBoxes = [];
  const used = new Set();
  const slots = { beneath: 0, above: 0 };
  runs.forEach((run) => {
    const beneath = run.beneathCaptions;
    if (run.kind === 'subject') {
      // The video's own pixels, through this subject's mask, on a canvas of
      // its own — so the layers below it are behind it and those above are in
      // front. Nothing drawn where there is no mask: the layer beneath simply
      // shows, as it would without the relationship (see occlusion.js).
      const canvas = runCanvas(beneath ? slots.beneath++ : slots.above++, beneath);
      if (!canvas) return;
      used.add(canvas);
      canvas.style.mixBlendMode = '';
      if (!paintSubjectRun(canvas, run.entries[0], currentTime)) canvas.classList.remove('active');
      else canvas.classList.add('active');
      return;
    }
    if (run.kind === CAPTIONS_BEHIND_ID) {
      const canvas = runCanvas(beneath ? slots.beneath++ : slots.above++, beneath);
      if (!canvas) return;
      used.add(canvas);
      canvas.classList.toggle('active', drawWordsBehind(canvas, currentTime, baseStyleParams));
      canvas.style.mixBlendMode = captionBlend && captionBlend !== 'normal' ? captionBlend : '';
      return;
    }
    const visible = run.entries.filter((entry) => isOnScreen(entry, currentTime));
    const canvas = runCanvas(beneath ? slots.beneath++ : slots.above++, beneath);
    if (!canvas) return;
    used.add(canvas);
    if (!visible.length) { canvas.classList.remove('active'); return; }
    const prepped = prepareGraphicsCanvas(canvas, (baseStyleParams.fontFamily || 'Montserrat'), baseStyleParams.fontWeight, parseFloat(baseStyleParams.fontSize) || 14);
    if (!prepped) return;
    prepped.ctx.clearRect(0, 0, prepped.targetW, prepped.targetH);
    canvas.style.mixBlendMode = run.kind === 'caption-blend' && captionBlend && captionBlend !== 'normal' ? captionBlend : '';
    visible.forEach(({ type, item }) => {
      if (type === 'text') {
        const b = paintTextElement(prepped.ctx, item, currentTime, baseStyleParams, prepped);
        // A cut's effect is part of the picture, not something to select.
        if (b && !isCutEffectScene(item)) textBoxes.push(b);
      } else if (type === 'image') {
        graphicBoxes.push({ ...paintImageLayer(prepped.ctx, item, currentTime, prepped), type: 'image' });
      } else if (type === 'shape') {
        graphicBoxes.push(paintShapeLayer(prepped.ctx, item, currentTime, prepped));
      } else if (type === 'graphic') {
        graphicBoxes.push(paintGraphicLayer(prepped.ctx, item, currentTime, prepped));
      } else if (type === 'motion') {
        paintMotionLayer(prepped.ctx, item, currentTime, prepped);
      } else if (type === 'list') {
        // A list of cards (V2.8.6) draws itself, as the exporter draws it.
        const cards = drawListLayer(prepped.ctx, item, {
          canvasWidth: prepped.targetW, canvasHeight: prepped.targetH, time: currentTime,
          createOffscreenCanvas: makeOffscreenCanvas, getPicture: getImagePicture
        });
        // Its cards, so one can be tapped on the video (V2.9.5).
        if (cards) {
          const s = prepped.targetW / prepped.cssPixelWidth;
          graphicBoxes.push({
            id: item.id,
            type: 'list',
            cards: cards.filter((c) => c.onScreen).map((c) => ({
              itemId: c.itemId,
              box: { x: c.cx - (c.w * c.scale) / 2, y: c.cy - (c.h * c.scale) / 2, width: c.w * c.scale, height: c.h * c.scale, centerX: c.cx, centerY: c.cy, rotationDeg: c.rotation || 0, cssPxScale: s }
            }))
          });
        }
      }
    });
    canvas.classList.add('active');
  });
  // Canvases no run used this frame (the stack got shorter) are hidden.
  ['images-under-canvas', 'text-elements-canvas'].forEach((id) => {
    const c = document.getElementById(id);
    if (c && !used.has(c)) c.classList.remove('active');
  });
  document.querySelectorAll('canvas[id^="layer-run-"]').forEach((c) => { if (!used.has(c)) c.classList.remove('active'); });

  // Must publish every frame — even empty — or the transform layer keeps
  // hit-testing against boxes that are no longer on screen.
  setTextElementBoxes(textBoxes);
  setGraphicBoxes(graphicBoxes);
  // The picked motion part's handles (Motion Studio, Stage 3) follow this frame.
  syncMotionOverlay(currentTime);
}

/**
 * The caption words that are behind someone at this moment (V2.9.147,
 * shared/wordPath.js), drawn by the captions' own painter onto a canvas the
 * person is then drawn over. Returns whether there is anything there.
 */
function drawWordsBehind(canvas, timelineTime, baseStyleParams) {
  const time = isBlankAt(timelineTime) ? -1 : sourceTimeAt(timelineTime);
  const phrase = (appState.phrases || []).find((p) => time >= p.start && time <= p.end);
  if (!phrase) return false;
  const params = { ...resolvePhraseParams(baseStyleParams, phrase, time), captionDepth: 'behind' };
  const cssConfig = getCSSPreviewFromConfig(params);
  const behind = (words, container) => words.some((w) => wordPathAt(params, w, container, time)?.behind);
  if (appState.captionMode === 'rolling-stack') {
    const chunks = resolveRollingStackWindow(buildRollingStackChunks(phrase.words), time, appState.rollingStackLayerCount);
    if (!chunks.some((c) => behind(c.words, lineSpan(c.words)))) return false;
    drawGraphicsRollingStackCanvasFrame(canvas, chunks, time, cssConfig, params);
    return true;
  }
  const shown = appState.captionMode === 'word' ? oneWordPhrase(phrase, time) : phrase;
  if (!shown || !behind(shown.words, shown)) return false;
  drawGraphicsCanvasFrame(canvas, shown, time, cssConfig, params);
  return true;
}

/** Word by word: the word being said, as a caption of its own with its own times, as the export slices it. */
function oneWordPhrase(phrase, time) {
  const word = phrase.words.find((w) => time >= w.start && time <= w.end);
  return word ? { words: [word], breakAfterIndices: [], start: word.start, end: word.end } : null;
}

/**
 * BLEND LAYERS (V2.9.20, shared/wordBlend.js): the captions on one canvas per
 * blend mode their words use, each canvas carrying its mode as CSS
 * mix-blend-mode against the video — the first on #captions-canvas, the rest
 * on canvases made as needed right after it. Every layer is laid out from the
 * whole caption, so the words line up; each draws only its own. One mode in
 * use (the usual case): one canvas, exactly as before. The exporter
 * composites the same layers.
 */
function captionLayersFor(params, cssConfig) {
  return captionBlendLayers(params, appState.words || [], cssConfig.profile);
}

/** Layer `index` (1 = the second) — its canvas in #captions-blend-layers, in stacking order. */
function blendLayerCanvas(mode, index) {
  const host = document.getElementById('captions-blend-layers');
  if (!host) return null;
  const id = `captions-blend-${mode}`;
  let canvas = document.getElementById(id);
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = id;
    canvas.className = 'captions-canvas captions-blend-layer';
    canvas.dataset.blend = mode;
  }
  const slot = host.children[index - 1] || null;
  if (slot !== canvas) host.insertBefore(canvas, slot);
  return canvas;
}

/** Draws the captions as their layers (`draw`: the mode's draw call, 3D included); returns the first's projection. */
function drawCaptionLayers(canvas, prepped, cssConfig, params, drawOpts, draw, fontFamily, fontSizePx) {
  const layers = canvas.id === 'captions-canvas' ? captionLayersFor(params, cssConfig) : null;
  if (!layers) return draw(prepped.ctx, drawOpts);
  canvas.style.mixBlendMode = layers[0] !== 'normal' ? layers[0] : '';
  if (layers.length < 2) return draw(prepped.ctx, drawOpts);
  const homography = draw(prepped.ctx, { ...drawOpts, params: captionLayerParams(params, layers, layers[0], cssConfig.profile) });
  layers.slice(1).forEach((mode, i) => {
    const layer = blendLayerCanvas(mode, i + 1);
    if (!layer) return;
    const own = prepareGraphicsCanvas(layer, fontFamily, cssConfig.profile.fontWeight, fontSizePx);
    if (!own) return;
    layer.style.mixBlendMode = mode !== 'normal' ? mode : '';
    draw(own.ctx, { ...drawOpts, params: captionLayerParams(params, layers, mode, cssConfig.profile) });
    layer.classList.add('active');
  });
  return homography;
}

function drawGraphicsCanvasFrame(canvas, activePhrase, currentTime, cssConfig, params) {
  const fontFamily = cssConfig.text.fontFamily.replace(/'/g, '');
  const fontSizePx = parseFloat(cssConfig.text.fontSize) || 14;
  const prepped = prepareGraphicsCanvas(canvas, fontFamily, cssConfig.profile.fontWeight, fontSizePx);
  if (!prepped) return null;

  const drawOpts = {
    canvasWidth: prepped.targetW,
    canvasHeight: prepped.targetH,
    cssPixelWidth: prepped.cssPixelWidth,
    activePhrase,
    currentTime,
    cssConfig,
    params,
    // Unified shadow mode needs to composite the whole caption block
    // offscreen before applying one drop-shadow to it — see
    // renderResolvedFrame/paintSentenceComposite's doc comment. A plain
    // in-DOM <canvas> (never attached) works fine as a scratch surface here.
    createOffscreenCanvas: (w, h) => {
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      return off;
    }
  };
  // In 3D (V2.9.18): drawn flat, then projected — every blend layer alike (V2.9.20).
  const draw = (ctx, opts) => drawCaptionWith3d(ctx, opts, drawCaptionFrame, measureSentenceFrame);
  const homography = drawCaptionLayers(canvas, prepped, cssConfig, params, drawOpts, draw, fontFamily, fontSizePx);
  // Same ctx (fonts already loaded into it above) so measureText resolves
  // identically — see measureSentenceFrame's doc comment for the on-canvas
  // transform overlay this feeds (src/js/components/canvasTransform.js).
  // A tilted caption's box carries its projection, for the handles to follow.
  const box = measureSentenceFrame(prepped.ctx, drawOpts);
  return box && homography ? { ...box, homography } : box;
}

/**
 * Rolling Stack's canvas draw path. `windowChunks` is already resolved (see
 * resolveRollingStackWindow in shared/rollingStack.js) — this only sizes the
 * canvas, makes sure the base font is loading, and hands off to the shared
 * graphics renderer's drawRollingStackFrame.
 */
function drawGraphicsRollingStackCanvasFrame(canvas, windowChunks, currentTime, cssConfig, params) {
  const fontFamily = cssConfig.text.fontFamily.replace(/'/g, '');
  const fontSizePx = parseFloat(cssConfig.text.fontSize) || 14;
  const prepped = prepareGraphicsCanvas(canvas, fontFamily, cssConfig.profile.fontWeight, fontSizePx);
  if (!prepped) return null;

  const drawOpts = {
    canvasWidth: prepped.targetW,
    canvasHeight: prepped.targetH,
    cssPixelWidth: prepped.cssPixelWidth,
    windowChunks,
    currentTime,
    cssConfig,
    params,
    alignment: params.rollingStackAlignment,
    // Unified shadow mode needs to composite the whole line stack offscreen
    // before applying one drop-shadow to it — see drawRollingStackFrame's
    // doc comment. A plain in-DOM <canvas> (never attached) works fine as a
    // scratch surface here.
    createOffscreenCanvas: (w, h) => {
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      return off;
    }
  };
  const draw = (ctx, opts) => drawCaptionWith3d(ctx, opts, drawRollingStackFrame, measureRollingStackFrame);
  const homography = drawCaptionLayers(canvas, prepped, cssConfig, params, drawOpts, draw, fontFamily, fontSizePx);
  const box = measureRollingStackFrame(prepped.ctx, drawOpts);
  return box && homography ? { ...box, homography } : box;
}

// Guards against double-initialization — same reasoning as
// sidebarInspector.js's own `initialized` guard: this is meant to run once
// per page lifetime, called from PreviewStage.jsx's
// `useEffect(() => { initPreviewWorkspace(); }, [])`, but React/Vite Fast
// Refresh can remount PreviewStage.jsx (re-running that effect with no
// cleanup) whenever this file's own source changes during a dev session,
// silently attaching duplicate listeners (video timeupdate, play/pause,
// seek bar, and — via initCanvasTransform() — the on-canvas transform
// overlay's pointer handlers) on top of the still-live originals.
let initialized = false;

export function initPreviewWorkspace() {
  // A picture finishing decoding (an import, or a reopened project's saved
  // copy) redraws the frame — a paused video would otherwise keep showing
  // the image as missing.
  setImagePictureListener(() => syncVideoSubtitles());
  // ...and a scene clip's frame landing after a seek, likewise.
  setSceneClipListener(() => syncVideoSubtitles());
  // ...and the outgoing shot of a transition at a cut, likewise (V2.9.35).
  setCutOutgoingListener(() => syncVideoSubtitles());
  if (initialized) return;
  initialized = true;
  // The colour grade, drawn over the video on the graphics card (V2.9.33).
  initGradeRenderer();

  const previewVideo = document.getElementById('preview-video');
  const subtitlesOverlay = document.getElementById('subtitles-overlay');
  const captionsText = document.getElementById('captions-text');
  const btnVideoPlay = document.getElementById('btn-video-play');
  const iconPlayState = document.getElementById('icon-play-state');
  const playPoly = iconPlayState?.querySelector('.play-poly');
  const videoSeekBar = document.getElementById('video-seek-bar');
  const timeDisplayCurrent = document.getElementById('time-display-current');
  const timeDisplayDuration = document.getElementById('time-display-duration');

  // Video Time Updates & Subtitle Synchronization
  //
  // `timeupdate` alone is too coarse to drive smooth caption animations: per
  // spec browsers fire it roughly every 150-250ms (far below the ~16.7ms
  // frame budget a 60fps display needs), so a short entrance animation (the
  // default duration is 0.25s — see shared/captionAnimation.js) could get as
  // few as 1-3 redraws across its ENTIRE eased ramp, even though
  // getAnimationTransform's own progress/easing math is perfectly
  // continuous — the redraw SCHEDULING was the bottleneck, not the curve.
  // While the video is actually playing, a requestAnimationFrame loop
  // re-samples previewVideo.currentTime and re-renders every displayed
  // frame instead, so the same continuous animation math gets sampled
  // densely enough to read as real motion. `timeupdate` is kept as-is for
  // the paused-seek case (scrubbing the seek bar/dragging while paused only
  // ever fires `timeupdate`, never a rAF loop) and as a harmless redundant
  // safety net during playback.
  function updatePreviewFrame() {
    syncVideoSubtitles();
    // The timeline's own time and length (src/js/timelineClock.js) — the
    // edited video's, which is the original's until something is cut.
    const timelineLength = getTimelineDuration();
    if (videoSeekBar && timelineLength) {
      const percent = (getTimelineTime() / timelineLength) * 100;
      videoSeekBar.value = percent;
    }
    if (timeDisplayCurrent) {
      timeDisplayCurrent.textContent = formatTime(getTimelineTime());
    }
  }

  // Dev-only test hook: counts how many times the preview actually redraws,
  // so an automated test can confirm the rAF loop below is sampling at
  // display-frame density during playback instead of timeupdate's coarse
  // ~150-250ms cadence. Never included in a production build (see
  // canvasTransform.js's identical guard).
  if (import.meta.env.DEV) window.__debugPreviewFrameCount = 0;

  let previewLoopRafId = null;
  function stepPreviewLoop() {
    phase('preview', updatePreviewFrame);
    // A scene clip no scene showed this frame stops playing.
    pauseIdleSceneClips();
    // ...and the outgoing shot of a transition at a cut: paused when unused, ready before the next.
    tickCutOutgoing(getTimelineTime());
    if (import.meta.env.DEV) window.__debugPreviewFrameCount++;
    previewLoopRafId = requestAnimationFrame(stepPreviewLoop);
  }
  function startPreviewLoop() {
    if (previewLoopRafId != null) return;
    previewLoopRafId = requestAnimationFrame(stepPreviewLoop);
  }
  function stopPreviewLoop() {
    if (previewLoopRafId == null) return;
    cancelAnimationFrame(previewLoopRafId);
    previewLoopRafId = null;
    pauseIdleSceneClips({ all: true });
    tickCutOutgoing(null, { stop: true });
  }

  if (previewVideo) {
    previewVideo.addEventListener('timeupdate', updatePreviewFrame);
    // `timeupdate` alone is not enough for a SEEK on a paused video: browsers
    // throttle it to roughly 4/s and fire it only once the seek settles, so
    // scrubbing could leave the caption/overlay layers showing the previous
    // position for a noticeable beat — and a seek that lands on the same
    // throttled tick fires no timeupdate at all, leaving them stale
    // indefinitely. `seeked` fires exactly once per completed seek.
    previewVideo.addEventListener('seeked', updatePreviewFrame);

    previewVideo.addEventListener('play', startPreviewLoop);
    previewVideo.addEventListener('pause', stopPreviewLoop);

    previewVideo.addEventListener('loadedmetadata', () => {
      // videoDuration is the TIMELINE's length (the edited video's); the
      // original's own length is the clock's getSourceDuration.
      if (timeDisplayDuration) {
        timeDisplayDuration.textContent = formatTime(getTimelineDuration());
      }
      appState.videoDuration = getTimelineDuration();
    });

    previewVideo.addEventListener('ended', () => {
      stopPreviewLoop();
      if (playPoly) playPoly.setAttribute('points', '5,3 19,12 5,21');
    });
  }

  // Play / Pause Toggle
  if (btnVideoPlay && previewVideo) {
    btnVideoPlay.addEventListener('click', () => {
      if (previewVideo.paused) {
        // play() returns a promise that rejects (AbortError) if the video's
        // src changes or load() is called before it resolves — expected
        // whenever a new upload/demo video replaces the current source
        // while this one was mid-play, not a real failure. Left unhandled,
        // that shows up as an "Uncaught (in promise) DOMException".
        previewVideo.play().catch(() => {});
        if (playPoly) playPoly.setAttribute('points', '5,3 9,3 9,21 5,21 15,3 19,3 19,21 15,21'); // Pause icon representation
      } else {
        previewVideo.pause();
        if (playPoly) playPoly.setAttribute('points', '5,3 19,12 5,21');
      }
    });
  }

  // Seek Bar Dragging
  if (videoSeekBar && previewVideo) {
    videoSeekBar.addEventListener('input', (e) => {
      const timelineLength = getTimelineDuration();
      if (timelineLength) {
        seekTimeline((e.target.value / 100) * timelineLength);
      }
    });
  }

  // Subscribe to global state changes for live CSS preview update
  subscribe('*', () => {
    applyCSSPreviewStyles();
    syncVideoSubtitles();
  });

  initManualDragPositioning();
  initCanvasTransform();
  initVideoCanvasControls();
  initCompositionView();
  initRhythm();
  initObjectDetection();
  initObjectOverlay();
  initSurfaceOverlay();
  initKeyboardShortcuts();
  // Sound effects + audio tracks (see src/js/components/audioEngine.js). Like
  // the three above it binds itself to the same #preview-video element this
  // function already treats as the single source of playback time, so the
  // audio timeline stays in lockstep with the captions and keyframes rather
  // than running on a clock of its own.
  initAudioEngine();
  initCutPlayback();
  initVideoEditing();
  initPictureLayer();
  initVideoSound();

  applyCSSPreviewStyles();
  syncVideoSubtitles();
}

/**
 * Enables dragging the caption overlay around the phone preview when
 * appState.position === 'manual'. Uses Pointer Events so a single set of
 * handlers covers both mouse and touch input. Stores the dragged position as
 * customPosX/customPosY percentages of the phone-frame canvas — the exact
 * same coordinate space getCSSPreviewFromConfig/getASSStyleFromConfig resolve
 * from, so preview and export always agree on where the caption sits.
 */
function initManualDragPositioning() {
  const subtitlesOverlay = document.getElementById('subtitles-overlay');
  if (!subtitlesOverlay) return;

  let isDragging = false;

  function updatePositionFromPointer(e) {
    // getCanvasContentRect() (see src/js/utils/canvasGeometry.js), NOT
    // .phone-frame's own rect — its 4px CSS border is included in that rect,
    // but customPosX/Y are percentages of the actual content surface.
    const rect = getCanvasContentRect();
    if (!rect) return;
    const xPct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    updateState({ customPosX: xPct, customPosY: yPct }, { recordHistory: false });
  }

  subtitlesOverlay.addEventListener('pointerdown', (e) => {
    if (appState.position !== 'manual') return;
    isDragging = true;
    subtitlesOverlay.setPointerCapture(e.pointerId);
    updatePositionFromPointer(e);
  });

  subtitlesOverlay.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    updatePositionFromPointer(e);
  });

  function endDrag(e) {
    if (!isDragging) return;
    isDragging = false;
    updatePositionFromPointer(e);
    // Commit the whole drag as a single undo step
    updateState({ customPosX: appState.customPosX, customPosY: appState.customPosY }, { recordHistory: true });
  }

  subtitlesOverlay.addEventListener('pointerup', endDrag);
  subtitlesOverlay.addEventListener('pointercancel', endDrag);
}

/**
 * Applies active appState parameters to the DOM CSS overlay
 */
export function applyCSSPreviewStyles() {
  const subtitlesOverlay = document.getElementById('subtitles-overlay');
  const captionsText = document.getElementById('captions-text');

  if (!subtitlesOverlay || !captionsText) return;

  const cssConfig = getCSSPreviewFromConfig(getStyleParams());

  loadLocalFontFace(appState.fontFamily, 'regular');
  // The ASS export selects a font's real Bold face via fontconfig whenever
  // the resolved profile.fontWeight is heavy (see getASSStyleFromConfig's
  // `fontWeightNum >= 600 ? -1 : 0`) — mirror that here so the preview
  // registers that SAME real bold @font-face (e.g. Poppins-Bold.ttf) instead
  // of leaving the browser to synthesize/thicken the Regular face, which can
  // visibly differ from the genuine bold glyphs the export burns in. Safe
  // no-op for fonts without a distinct bold file: resolveFontFace's own
  // fallback just returns that font's 'regular' face again (already cached).
  if ((parseInt(cssConfig.profile?.fontWeight, 10) || 0) >= 600) {
    loadLocalFontFace(appState.fontFamily, 'bold');
  }
  loadKeywordDrivenFontFaces(cssConfig);

  // Apply Overlay Styles
  Object.assign(subtitlesOverlay.style, cssConfig.overlay);
  subtitlesOverlay.classList.toggle('manual-drag-mode', appState.position === 'manual');

  // Apply Text Styles
  Object.assign(captionsText.style, cssConfig.text);
  captionsText.style.setProperty('--pop-scale', ((appState.popScale || 118) / 100).toString());

  // Text Blend Mode: the live renderer for every mode in active use today is
  // the <canvas id="captions-canvas"> element (captionsText is hidden
  // whenever it's active — see syncVideoSubtitles), which sits as a plain
  // sibling of <video id="preview-video"> with no isolating ancestor between
  // them (see PreviewStage.jsx), so a CSS mix-blend-mode set directly on the
  // canvas element correctly composites its rasterized output against the
  // video beneath it. cssConfig.text.mixBlendMode above already covers the
  // legacy DOM text-layer fallback path via Object.assign.
  const captionsCanvasEl = document.getElementById('captions-canvas');
  // Which mode each caption canvas carries is set as it is drawn (drawCaptionLayers, V2.9.20).
  if (captionsCanvasEl && !captionsCanvasEl.classList.contains('active')) captionsCanvasEl.style.mixBlendMode = '';
}

/**
 * Word-by-word subtitle rendering for live HTML5 video timeline
 */
export function syncVideoSubtitles() {
  const previewVideo = document.getElementById('preview-video');
  const captionsText = document.getElementById('captions-text');

  if (!previewVideo || !captionsText) return;

  // Default the graphics-renderer canvas to inert; only the sentence-mode
  // and Rolling Stack branches below (the two modes canDrawCaptionFrame
  // currently supports) re-activate it. Every other return path in this
  // function (demo fallback, Word Mode) leaves it hidden instead of showing
  // stale content from a previous mode.
  const captionsCanvas = document.getElementById('captions-canvas');
  if (captionsCanvas) captionsCanvas.classList.remove('active');
  document.querySelectorAll('.captions-blend-layer').forEach((layer) => layer.classList.remove('active'));
  captionsText.style.visibility = '';
  // Re-shown only by the two graphics-renderer branches below — every other
  // path (demo fallback, Word Mode, non-graphics-renderer CSS fallback)
  // leaves it hidden instead of showing a stale box over unrelated content.
  hideCanvasTransformOverlay();

  // TWO clocks from here (V2.5.0, src/js/timelineClock.js): the timeline's,
  // for everything placed on it (text, images, shapes, effects), and the
  // original's — SOURCE time — for the captions, which belong to the speech
  // and follow it through every cut. Identical until something is cut.
  const timelineTime = getTimelineTime();
  // In a deleted piece left as a gap, no caption: its speech was deleted.
  const currentTime = isBlankAt(timelineTime) ? -1 : sourceTimeAt(timelineTime);
  applyFocusFlash(previewVideo, currentTime, timelineTime);

  // The video's OWN transform (see shared/videoTransform.js /
  // src/js/components/videoTransform.js) has its OWN continuous refresh loop
  // (see videoCanvasControls.js's initVideoCanvasControls) independent of
  // this function's playback-driven cadence — it must keep updating even
  // while paused (e.g. right after selecting the Video target), which this
  // function's own timeupdate/"while playing" gating can't guarantee.

  const baseStyleParams = getStyleParams();
  const baseCssConfig = getCSSPreviewFromConfig(baseStyleParams);

  // Manually placed captions + text overlays, painted on their own layer.
  // Runs BEFORE the caption branches below because every one of them can
  // early-return (demo fallback, Word Mode, Rolling Stack, no active phrase)
  // — text elements are independent of whether a transcript caption happens
  // to be on screen, so their own pass must not be downstream of any of that.
  syncTextElementsCanvas(timelineTime, baseStyleParams);
  // Object-aware effects (objectEffects.js): their own canvas, on the video,
  // beneath every layer — independent of captions like the pass above.
  syncObjectEffectsCanvas(timelineTime);

  const activeHighlight = baseCssConfig.highlightColor || '#FEF08A';
  const inactiveColor = baseCssConfig.inactiveColor || '#FFFFFF';
  const mode = appState.animationMode || 'karaoke';

  // Search active phrase in backend generated phrase timing model
  let activePhrase = null;
  if (appState.phrases && appState.phrases.length > 0) {
    activePhrase = appState.phrases.find(p => currentTime >= p.start && currentTime <= p.end);
  }

  // Demo Subtitles Fallback — only before any video is loaded. A video
  // imported without captions (V2.9.36) shows none until they are made, and
  // once a project has words, a moment with no caption (a gap, or a caption
  // the creator deleted or hid) shows nothing, as the export does.
  if (!activePhrase) {
    const hasTranscript = Array.isArray(appState.words) && appState.words.length > 0;
    const demoItem = hasTranscript || appState.baseName ? null : MOCK_SUBTITLES.find(s => currentTime >= s.start && currentTime <= s.end);
    if (demoItem) {
      const text = applyCaseTransform(demoItem.text, appState.textCase);
      const wordElement = document.createElement('span');
      wordElement.className = 'word-unit';
      wordElement.style.color = inactiveColor;
      wordElement.textContent = text;
      captionsText.replaceChildren(wordElement);
    } else {
      captionsText.replaceChildren();
    }
    return;
  }

  // Per-caption transform overrides (see shared/captionTransform.js and
  // src/js/components/canvasTransform.js's "This Caption" scope) only ever
  // affect the phrase currently on screen — resolve them here, ONCE the real
  // active phrase is known, so every branch below (Word Mode, Rolling Stack,
  // Sentence graphics) renders from the SAME merged params the export
  // pipeline (backend/utils/graphicsFrameGenerator.js) already resolves
  // through resolvePhraseParams. Without this, a "This Caption" override
  // updates state correctly but the preview keeps drawing from the
  // unmerged global params, making the override invisible on screen even
  // though it's genuinely stored (and would show up correctly in export).
  const resolved = resolvePhraseParams(baseStyleParams, activePhrase, currentTime);
  // The words behind someone just now are on a canvas of their own (drawWordsBehind).
  const params = wordsGoBehind(appState.captionTransforms) ? { ...resolved, captionDepth: 'front' } : resolved;
  const cssConfig = params === baseStyleParams ? baseCssConfig : getCSSPreviewFromConfig(params);
  const wordSpacingPx = cssConfig.wordSpacingPx !== undefined ? cssConfig.wordSpacingPx : 4;

  // Word Mode: exactly one transcript word visible at a time, timed to its
  // own Whisper start/end within the already-found active phrase — only
  // reached once real phrase/word data exists (the demo fallback above is
  // shared with Sentence mode and unchanged). Everything else (colors,
  // opacity, shadow, blur, outline, font, position) still comes from the
  // same cssConfig/container styling applyCSSPreviewStyles already applied,
  // exactly like Sentence mode's word spans below — only the "how many
  // words are shown at once, and which text unit drives timing" differs.
  if (appState.captionMode === 'word') {
    // Reuses the SAME sentence-mode graphics renderer as a synthetic
    // "phrase" containing just the one word currently on screen — see
    // shared/captionGraphics.js's canDrawCaptionFrame SCOPE note. This is
    // what gives Word Mode the exact same selection/transform/word-edit/
    // keyword-scope UI as every other mode instead of a separate,
    // unimplemented code path; `activePhrase` (the real, full phrase) is
    // still what's passed to updateCanvasTransformOverlay so "This Caption"/
    // "All Captions" scope keys off the real caption, not the one-word
    // stand-in. The legacy CSS renderer below is now unreachable in practice
    // (canDrawCaptionFrame covers every mode/shadow combo) but stays as a
    // fallback if canDrawCaptionFrame's scope ever narrows again.
    const singleWordPhrase = oneWordPhrase(activePhrase, currentTime);
    if (singleWordPhrase && canDrawCaptionFrame(cssConfig) && captionsCanvas) {
      const box = drawGraphicsCanvasFrame(captionsCanvas, singleWordPhrase, currentTime, cssConfig, params);
      captionsCanvas.classList.add('active');
      captionsText.style.visibility = 'hidden';
      updateCanvasTransformOverlay(box, activePhrase, 'sentence');
    } else {
      renderWordModeCaption(activePhrase, currentTime, cssConfig, captionsText);
    }
    return;
  }

  // Rolling Stack: a compact, bounded composition of up to
  // appState.rollingStackLayerCount stacked chunks (see
  // shared/rollingStack.js's resolveRollingStackWindow — Active-Word
  // Selection). Graphics-renderer path first (see canDrawCaptionFrame's
  // rolling-stack scope note); the legacy CSS renderer branch stays as a
  // fallback only.
  if (appState.captionMode === 'rolling-stack') {
    if (canDrawCaptionFrame(cssConfig) && captionsCanvas) {
      const chunks = buildRollingStackChunks(activePhrase.words);
      const windowChunks = resolveRollingStackWindow(chunks, currentTime, appState.rollingStackLayerCount);
      if (windowChunks.length) {
        const box = drawGraphicsRollingStackCanvasFrame(captionsCanvas, windowChunks, currentTime, cssConfig, params);
        captionsCanvas.classList.add('active');
        updateCanvasTransformOverlay(box, activePhrase, 'rolling-stack');
      }
      captionsText.style.visibility = 'hidden';
    } else {
      renderRollingStackCaption(activePhrase, currentTime, cssConfig, captionsText);
    }
    return;
  }

  // Graphics-renderer path — live for every preset now, including Unified
  // Shadow (see isGraphicsRendererDefault's doc comment); the CSS/DOM
  // rendering below stays as a fallback only.
  const useGraphicsRenderer = isGraphicsRendererDefault(cssConfig);
  if (useGraphicsRenderer && captionsCanvas) {
    const box = drawGraphicsCanvasFrame(captionsCanvas, activePhrase, currentTime, cssConfig, params);
    captionsCanvas.classList.add('active');
    captionsText.style.visibility = 'hidden';
    updateCanvasTransformOverlay(box, activePhrase, 'sentence');
  }

  // Render active phrase words
  const breakIndices = new Set(activePhrase.breakAfterIndices || []);

  const keywordsEnabled = appState.enableKeywordHighlighting;
  const keywordColor = appState.keywordColor || '#EF4444';

  // Keyword-driven presets (e.g. WAYLES) derive a word's entire appearance
  // from resolveWordStyleMetadata instead of the active/inactive model below
  // — the exact same function the ASS exporter calls, so the two always
  // agree. Existing presets are untouched: they never set keywordDriven.
  const keywordDriven = !!cssConfig.keywordDriven;
  const keywordStyleConfig = cssConfig.keywordStyleConfig;
  const activeHighlightEnabled = cssConfig.activeHighlightEnabled;

  const wordElements = activePhrase.words.map((w, idx) => {
    const isWordActive = currentTime >= w.start && currentTime <= w.end;
    const isPastWord = currentTime > w.end;
    const caseForWord = resolveWordTextCase(!!w.isKeyword, keywordsEnabled, appState.textCase, cssConfig.keywordTextCase);
    const wordText = applyCaseTransform(w.word || w.text || '', caseForWord, w.sentenceStart ?? idx === 0);

    const wordElement = document.createElement('span');

    if (keywordDriven) {
      const metadata = resolveWordStyleMetadata(w, {
        keywordStyleConfig,
        keywordsEnabled,
        activeHighlightEnabled,
        isWordActive,
        mode,
        activeHighlightColorHex: activeHighlight,
        inactiveColorHex: inactiveColor,
        baseFontFamily: cssConfig.baseFontFamily ?? cssConfig.profile?.fontFamily,
        baseFontWeight: cssConfig.profile?.fontWeight
      });

      const extraClasses = ['word-unit'];
      if (metadata.animation === 'pop') extraClasses.push('anim-pop-active');
      // Typewriter (build-up): not shown until it is said, as for the other looks.
      if (mode === 'typewriter' && !isWordActive && !isPastWord) extraClasses.push('anim-typewriter-hidden');
      wordElement.className = extraClasses.join(' ');

      // Global Text Opacity is already baked into activeHighlight/inactiveColor
      // above, so it's a no-op (opacity=100 short-circuits) for non-keyword
      // words here. A keyword word's tier color is raw/unadjusted, so it needs
      // both the global opacity and the dedicated Keyword Opacity applied
      // fresh — composed exactly like the ASS exporter composes them.
      const wordOpacity = metadata.isKeyword
        ? (appState.textOpacity ?? 100) * (keywordStyleConfig.opacity ?? 100) / 100
        : 100;
      wordElement.style.color = applyOpacityToColor(metadata.colorHex, wordOpacity);
      if (metadata.fontFamily) wordElement.style.fontFamily = metadata.fontFamily;
      if (metadata.fontWeight) wordElement.style.fontWeight = metadata.fontWeight;
      wordElement.style.fontStyle = metadata.italic ? 'italic' : 'normal';
      if (metadata.fontScale && metadata.fontScale !== 1) {
        wordElement.style.transform = `scale(${metadata.fontScale})`;
      }
      if (metadata.shadow) wordElement.style.textShadow = metadata.shadow.css;
      if (metadata.outline) wordElement.style.webkitTextStroke = metadata.outline.css;
      // wordText was already case-transformed above via caseForWord — prevent
      // the container's own CSS text-transform (set from the global textCase)
      // from re-transforming it and silently overriding a per-word casing
      // override (e.g. a keyword forced lowercase while the caption is
      // otherwise uppercase) purely at paint time.
      wordElement.style.textTransform = 'none';
      wordElement.textContent = wordText;

      if (!breakIndices.has(idx) && idx !== activePhrase.words.length - 1) {
        wordElement.style.marginRight = `${wordSpacingPx}px`;
      }

      return { wordElement, isLineBreak: breakIndices.has(idx - 1) };
    }

    const isActiveKeyword = keywordsEnabled && w.isKeyword && isWordActive;

    let color = inactiveColor;
    let extraClasses = ['word-unit'];

    if (mode === 'typewriter') {
      // Typewriter's ASS export has no active/inactive color swap, so the
      // dedicated keyword color is intentionally not applied here either —
      // only the mode-agnostic bold/italic styling below stays in sync.
      if (!isWordActive && !isPastWord) {
        extraClasses.push('anim-typewriter-hidden');
      } else {
        color = isWordActive ? activeHighlight : inactiveColor;
      }
    } else if (mode === 'pop') {
      if (isWordActive) {
        color = isActiveKeyword ? keywordColor : activeHighlight;
        extraClasses.push('anim-pop-active');
      } else {
        color = inactiveColor;
      }
    } else {
      color = isWordActive ? (isActiveKeyword ? keywordColor : activeHighlight) : inactiveColor;
    }

    wordElement.className = extraClasses.join(' ');
    wordElement.style.color = color;
    if (keywordsEnabled && w.isKeyword) {
      wordElement.style.fontWeight = '900';
    }
    wordElement.style.textTransform = 'none';
    wordElement.textContent = wordText;

    if (!breakIndices.has(idx) && idx !== activePhrase.words.length - 1) {
      wordElement.style.marginRight = `${wordSpacingPx}px`;
    }

    return { wordElement, isLineBreak: breakIndices.has(idx - 1) };
  });

  const fragment = document.createDocumentFragment();
  wordElements.forEach(({ wordElement, isLineBreak }) => {
    if (isLineBreak) {
      fragment.append(document.createElement('br'));
    }
    fragment.append(wordElement);
  });
  captionsText.replaceChildren(fragment);
}

/**
 * Word Mode's render step: finds the single word within the active phrase
 * whose own [start, end] contains currentTime (Whisper's own timestamps,
 * untouched) and renders ONLY that word — every other word (past or
 * upcoming) is simply absent from the DOM, so it disappears instead of
 * lingering. In a gap between two words (end of one before the next
 * starts), no word qualifies and the caption is empty, matching the ASS
 * exporter's per-word Dialogue events (see assWriter.js's
 * generateWordModeDialogueEvents) exactly.
 *
 * The visible word always reads in the "active"/highlight color (mirroring
 * what Sentence mode already calls the active word's color) since it's the
 * one currently being spoken — there is no "inactive" word to contrast
 * against with only one word on screen. Keyword-driven presets (e.g.
 * WAYLES) and legacy keyword-color-swap presets both reuse the exact same
 * resolveWordStyleMetadata/keyword logic Sentence mode already uses below,
 * just with isWordActive always true.
 */
function renderWordModeCaption(activePhrase, currentTime, cssConfig, captionsText) {
  const activeWord = activePhrase.words.find(w => currentTime >= w.start && currentTime <= w.end);
  if (!activeWord) {
    captionsText.replaceChildren();
    return;
  }

  const activeHighlight = cssConfig.highlightColor || '#FEF08A';
  const keywordsEnabled = appState.enableKeywordHighlighting;
  const caseForWord = resolveWordTextCase(!!activeWord.isKeyword, keywordsEnabled, appState.textCase, cssConfig.keywordTextCase);
  const wordText = applyCaseTransform(activeWord.word || activeWord.text || '', caseForWord, activeWord.sentenceStart ?? true);

  const wordElement = document.createElement('span');
  wordElement.className = 'word-unit';

  if (cssConfig.keywordDriven) {
    const metadata = resolveWordStyleMetadata(activeWord, {
      keywordStyleConfig: cssConfig.keywordStyleConfig,
      keywordsEnabled,
      activeHighlightEnabled: cssConfig.activeHighlightEnabled,
      isWordActive: true,
      mode: appState.animationMode,
      activeHighlightColorHex: activeHighlight,
      inactiveColorHex: activeHighlight,
      baseFontFamily: cssConfig.baseFontFamily ?? cssConfig.profile?.fontFamily,
      baseFontWeight: cssConfig.profile?.fontWeight
    });

    const wordOpacity = metadata.isKeyword
      ? (appState.textOpacity ?? 100) * (cssConfig.keywordStyleConfig.opacity ?? 100) / 100
      : 100;
    wordElement.style.color = applyOpacityToColor(metadata.colorHex, wordOpacity);
    if (metadata.fontFamily) wordElement.style.fontFamily = metadata.fontFamily;
    if (metadata.fontWeight) wordElement.style.fontWeight = metadata.fontWeight;
    wordElement.style.fontStyle = metadata.italic ? 'italic' : 'normal';
    if (metadata.shadow) wordElement.style.textShadow = metadata.shadow.css;
    if (metadata.outline) wordElement.style.webkitTextStroke = metadata.outline.css;
  } else {
    const isActiveKeyword = keywordsEnabled && activeWord.isKeyword;
    const keywordColor = cssConfig.keywordColor || '#EF4444';
    wordElement.style.color = isActiveKeyword ? keywordColor : activeHighlight;
    if (isActiveKeyword) {
      wordElement.style.fontWeight = '900';
    }
  }

  wordElement.style.textTransform = 'none';
  wordElement.textContent = wordText;
  captionsText.replaceChildren(wordElement);
}

/**
 * Builds one Rolling Stack line (top/previous or bottom/active) from
 * resolveWordStyleMetadata's generic metadata — a chunk of one-or-more
 * consecutive words that share the same isKeyword value (see
 * shared/rollingStack.js), styled exactly like a keyword-driven word span
 * elsewhere in this file, just applied to the chunk's joined text instead of
 * a single word. `isActive` gates the pop-scale/active-highlight-color the
 * same way it does for individual words: true for the bottom chunk, false
 * for the top chunk, so only the currently-active line ever scales up.
 */
function buildRollingStackLineElement(chunk, cssConfig, isActive) {
  const keywordsEnabled = appState.enableKeywordHighlighting;
  const activeHighlight = cssConfig.highlightColor || '#FEF08A';
  const inactiveColor = cssConfig.inactiveColor || '#FFFFFF';

  const caseForChunk = resolveWordTextCase(chunk.type === 'keyword', keywordsEnabled, appState.textCase, cssConfig.keywordTextCase);
  const lineText = applyCaseTransform(chunkRawText(chunk), caseForChunk, chunk.words?.[0]?.sentenceStart ?? true);

  const metadata = resolveWordStyleMetadata({ isKeyword: chunk.type === 'keyword' }, {
    keywordStyleConfig: cssConfig.keywordStyleConfig,
    keywordsEnabled,
    activeHighlightEnabled: cssConfig.activeHighlightEnabled,
    isWordActive: isActive,
    mode: appState.animationMode,
    activeHighlightColorHex: activeHighlight,
    inactiveColorHex: inactiveColor,
    baseFontFamily: cssConfig.baseFontFamily ?? cssConfig.profile?.fontFamily,
    baseFontWeight: cssConfig.profile?.fontWeight
  });

  const lineOpacity = metadata.isKeyword
    ? (appState.textOpacity ?? 100) * (cssConfig.keywordStyleConfig.opacity ?? 100) / 100
    : 100;

  const line = document.createElement('div');
  line.className = 'rolling-stack-line';
  line.style.color = applyOpacityToColor(metadata.colorHex, lineOpacity);
  if (metadata.fontFamily) line.style.fontFamily = metadata.fontFamily;
  if (metadata.fontWeight) line.style.fontWeight = metadata.fontWeight;
  line.style.fontStyle = metadata.italic ? 'italic' : 'normal';
  if (metadata.fontScale && metadata.fontScale !== 1) {
    line.style.transform = `scale(${metadata.fontScale})`;
  }
  if (metadata.shadow) line.style.textShadow = metadata.shadow.css;
  if (metadata.outline) line.style.webkitTextStroke = metadata.outline.css;
  // lineText was already case-transformed above via caseForChunk — same
  // reasoning as the sentence/word-mode word spans: prevent the container's
  // inherited CSS text-transform from silently re-uppercasing a keyword
  // chunk forced lowercase.
  line.style.textTransform = 'none';
  line.textContent = lineText;
  return line;
}

/**
 * Rolling Stack's render step: resolves the current two-layer frame (see
 * shared/rollingStack.js's resolveRollingStackFrame — the exact same
 * chunking/timing logic assWriter.js's generateRollingStackDialogueEvents
 * uses for export) and renders it as a small vertical stack — a real single
 * line when only one chunk is genuinely active right now, two lines only
 * when two chunks' own timestamps genuinely overlap, and nothing at all
 * during a genuine gap between words. Nothing is ever carried forward from a
 * previous tick: every render derives strictly from the current playback
 * time against each chunk's own start/end. The container is switched to a
 * column flex layout only while this mode is active; every other mode's
 * inline-block layout (set by applyCSSPreviewStyles) is left untouched.
 */
function renderRollingStackCaption(activePhrase, currentTime, cssConfig, captionsText) {
  const { top, bottom } = resolveRollingStackFrame(activePhrase.words, currentTime);

  if (!bottom) {
    captionsText.replaceChildren();
    return;
  }

  captionsText.style.display = 'flex';
  captionsText.style.flexDirection = 'column';
  captionsText.style.alignItems = 'center';
  captionsText.style.gap = '0.15em';

  const fragment = document.createDocumentFragment();
  if (top) fragment.append(buildRollingStackLineElement(top, cssConfig, false));
  fragment.append(buildRollingStackLineElement(bottom, cssConfig, true));
  captionsText.replaceChildren(fragment);
}

function formatTime(seconds) {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * "ANIMATE THIS" (V2.9.66): paints one layer, exactly as the preview draws it
 * at `time`, alone on a fresh canvas of width × height (the motion scene's
 * size, the same shape as the video frame). type: 'text' | 'shape' |
 * 'graphic' | 'image'. Returns the canvas, or null when it cannot be drawn.
 */
export function paintLayerAlone(type, item, time, width, height) {
  const rect = getCanvasContentRect();
  if (!item || !rect || rect.width <= 0) return null;
  const canvas = makeOffscreenCanvas(width, height);
  const prepped = { ctx: canvas.getContext('2d'), targetW: width, targetH: height, cssPixelWidth: rect.width };
  if (type === 'text') paintTextElement(prepped.ctx, item, time, getStyleParams(), prepped);
  else if (type === 'shape') paintShapeLayer(prepped.ctx, item, time, prepped);
  else if (type === 'graphic') paintGraphicLayer(prepped.ctx, item, time, prepped);
  else if (type === 'image') paintImageLayer(prepped.ctx, item, time, prepped);
  else return null;
  return canvas;
}
