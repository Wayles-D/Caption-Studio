/**
 * The VIDEO's own transform — position/scale/rotation/opacity applied to the
 * source video itself, independent of any caption. This is the video-target
 * counterpart to shared/captionTransform.js's resolvePhraseParams/
 * resolveWordOverrideAtTime: a pure "resolve this target's properties at
 * time T" function, built on the SAME generic keyframe engine
 * (shared/keyframes.js) every other target already uses.
 *
 * Called by BOTH:
 *  - src/js/components/videoTransform.js (live preview — applies the result
 *    as a CSS transform on the <video> element every render tick)
 *  - backend/utils/videoTransformFilter.js (export — samples this same
 *    function across the export timeline to build ffmpeg filter
 *    expressions)
 * so preview and export can never independently drift apart — exactly the
 * same guarantee the motion engine (shared/motion) already
 * gives entrance animations.
 *
 * Storage shape (appState.videoTransform, src/store/transformStore.js):
 *   { offsetXPct, offsetYPct, scale, rotation, opacity, keyframes: [...] }
 * `keyframes` follows the exact same unified-entry format as every other
 * target's override (see shared/keyframes.js's own doc comment).
 */
import { resolveAnimatableField } from './keyframes.js';
import { resolveTransform3d, homographyFor, pivotFor } from './transform3d.js';
import { scenePushOffsetAt } from './scene.js';
import { cutZoomScaleAt } from './cutEffects.js';
import { cameraScaleAt } from './cameraMoves.js';
import { layoutTransformAt } from './layout.js';
import { ADJUST_FIELDS, fadeFactor, normalizeFade } from './adjust.js';

export const VIDEO_TRANSFORM_DEFAULTS = {
  offsetXPct: 0, // % of frame width, translate from center (+right/-left)
  offsetYPct: 0, // % of frame height, translate from center (+down/-up)
  scale: 1,
  rotation: 0, // degrees
  opacity: 100, // 0-100
  // ADJUST (V2.9.27, shared/adjust.js): -100 to +100, 0 = as shot.
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0
};

/**
 * Resolves the video's full transform at `currentTime` — keyframed
 * properties interpolate, un-keyframed ones fall back to the static
 * base value (or the default), exactly like every other target.
 * @param {object|undefined} videoTransform - appState.videoTransform.
 * @param {number} currentTime
 * @param {number|null} [timelineEnd] - the video's length on the timeline, for its fade out (V2.9.27).
 * @returns {{offsetXPct:number, offsetYPct:number, scale:number, rotation:number, opacity:number, brightness:number, contrast:number, saturation:number, warmth:number}}
 */
export function resolveVideoTransformAtTime(videoTransform, currentTime, timelineEnd = null) {
  const override = videoTransform || {};
  // Its fade in from the start and out to the end (V2.9.27): the opacity, so
  // the preview's CSS and the export's opacity ramp follow without a new path.
  // The drawn transform carries the timeline's length (`timelineEnd`) — the
  // preview's drawnVideoTransform and the export's options add it.
  const end = timelineEnd ?? override.timelineEnd ?? null;
  const fade = fadeFactor(currentTime, 0, end ?? Infinity, normalizeFade(override.fadeIn), end != null ? normalizeFade(override.fadeOut) : 0);
  const adjust = {};
  ADJUST_FIELDS.forEach((f) => { adjust[f] = resolveAnimatableField(override, f, currentTime, override[f] ?? 0); });
  // A scene's push moves the video on top of its own position (shared/scene.js).
  const push = scenePushOffsetAt(override.scenePushes, currentTime);
  const placed = {
    offsetXPct: resolveAnimatableField(override, 'positionX', currentTime, override.offsetXPct ?? VIDEO_TRANSFORM_DEFAULTS.offsetXPct) + push.xPct,
    offsetYPct: resolveAnimatableField(override, 'positionY', currentTime, override.offsetYPct ?? VIDEO_TRANSFORM_DEFAULTS.offsetYPct) + push.yPct,
    // ...and a zoom punch at a cut (shared/cutEffects.js) and a camera move
    // on what is said (shared/cameraMoves.js) scale it.
    scale: resolveAnimatableField(override, 'scale', currentTime, override.scale ?? VIDEO_TRANSFORM_DEFAULTS.scale) * cutZoomScaleAt(override.cutZooms, currentTime) * cameraScaleAt(override.cameraZooms, currentTime),
    rotation: resolveAnimatableField(override, 'rotation', currentTime, override.rotation ?? VIDEO_TRANSFORM_DEFAULTS.rotation),
    opacity: resolveAnimatableField(override, 'opacity', currentTime, override.opacity ?? VIDEO_TRANSFORM_DEFAULTS.opacity) * fade,
    ...adjust
  };
  // A layout (shared/layout.js) puts the whole picture, as just worked out,
  // into its own smaller place.
  const l = layoutTransformAt(override.layouts, currentTime);
  if (!l) return placed;
  return { ...placed, scale: placed.scale * l.scale, offsetXPct: placed.offsetXPct * l.scale + l.dx, offsetYPct: placed.offsetYPct * l.scale + l.dy };
}

/** Whether the video's colour is changed anywhere (a static value or a keyframed one). */
export function videoHasAdjust(videoTransform) {
  const vt = videoTransform || {};
  if (ADJUST_FIELDS.some((f) => vt[f])) return true;
  return (vt.keyframes || []).some((k) => ADJUST_FIELDS.some((f) => k?.values?.[f] != null && k.values[f] !== 0));
}

/** Whether the video fades in or out (V2.9.27). */
export const videoHasFade = (videoTransform) => normalizeFade(videoTransform?.fadeIn) > 0 || normalizeFade(videoTransform?.fadeOut) > 0;

/** Whether the video has ANY keyframes at all — export uses this to decide whether the new filter stage is needed at all (byte-identical passthrough when false). */
export function hasAnyVideoKeyframes(videoTransform) {
  // A keyframe holding only a colour grade (V2.9.60) moves nothing: the grade stage handles it.
  return Array.isArray(videoTransform?.keyframes) && videoTransform.keyframes.some((k) => Object.keys(k?.values || {}).some((p) => p !== 'grade'));
}

/** Whether the video's transform is the plain identity (no static override, no keyframes) — used to skip the CSS transform entirely in preview for the common case. */
export function isIdentityVideoTransform(videoTransform) {
  if (hasAnyVideoKeyframes(videoTransform)) return false;
  if (videoTransform?.scenePushes?.length || videoTransform?.cutZooms?.length || videoTransform?.cameraZooms?.length || videoTransform?.layouts?.length) return false;
  if (resolveTransform3d(videoTransform?.transform3d)) return false;
  const t = videoTransform || {};
  if (videoHasFade(t)) return false; // its colour has its own stage (videoHasAdjust)
  return (t.offsetXPct ?? 0) === 0 && (t.offsetYPct ?? 0) === 0 && (t.scale ?? 1) === 1 && (t.rotation ?? 0) === 0 && (t.opacity ?? 100) === 100;
}

/**
 * The video's 3D state at `time` (V2.4.0, shared/transform3d.js) — its stored
 * `transform3d` with any keyframed tilt — or null when it is flat.
 */
export function resolveVideoTransform3dAtTime(videoTransform, time) {
  const vt = videoTransform || {};
  return resolveTransform3d(vt.transform3d, {
    keyframed: {
      rotateX: resolveAnimatableField(vt, 'rotateX', time, undefined),
      rotateY: resolveAnimatableField(vt, 'rotateY', time, undefined)
    }
  });
}

/**
 * THE VIDEO'S HOMOGRAPHY at `time`, in canvas px — null when it is flat. The
 * preview turns it into CSS (src/js/components/compositionView.js), the
 * exporter into ffmpeg perspective corners (backend/utils/videoTransformFilter.js).
 *
 * The plane is the video as placed in 2D: its box (the composition's video
 * box, `boxWidth` × `boxHeight` — the whole canvas when it fills it), at its
 * offset, scale and spin; the pivot sits on that box.
 */
export function videoHomographyAt(videoTransform, time, { canvasWidth, canvasHeight, boxWidth, boxHeight }) {
  const t3d = resolveVideoTransform3dAtTime(videoTransform, time);
  if (!t3d) return null;
  const t = resolveVideoTransformAtTime(videoTransform, time);
  const placed = {
    centerX: canvasWidth / 2 + (t.offsetXPct / 100) * canvasWidth,
    centerY: canvasHeight / 2 + (t.offsetYPct / 100) * canvasHeight,
    width: (boxWidth || canvasWidth) * t.scale,
    height: (boxHeight || canvasHeight) * t.scale,
    rotationDeg: t.rotation
  };
  return homographyFor(t3d, pivotFor(t3d, placed), canvasWidth);
}
