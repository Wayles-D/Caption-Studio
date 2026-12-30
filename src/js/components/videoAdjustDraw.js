/**
 * THE VIDEO'S COLOUR WHEREVER THE PREVIEW DRAWS IT (V2.9.27, shared/adjust.js).
 * The <video> wears its colour as a CSS filter, but some effects paint the
 * raw video onto a canvas of their own — an object's blur, a cut-out subject
 * in front of a layer, a scene's speaker background — and those must wear it
 * too, as the export's do. Everything draws the video through here.
 *
 * One hidden SVG filter holds the colour matrix (the very matrix the export's
 * FFmpeg stage uses, in sRGB); the <video>'s CSS and a canvas's ctx.filter
 * both point at it. Where a canvas has no ctx.filter (older Safari), the
 * matrix is applied to the pixels instead.
 */
import { resolveVideoTransformAtTime } from '../../../shared/videoTransform.js';
import { isNeutralAdjust, adjustSvgValues, applyAdjustToPixels } from '../../../shared/adjust.js';
import { drawnVideoTransform } from './compositionView.js';
import { getTimelineTime } from '../timelineClock.js';
// The grade (V2.9.33) comes first, as in the export: painters draw the graded frame.
import { gradedFrame, gradeIsOn } from './gradeRenderer.js';

export const VIDEO_ADJUST_FILTER = 'url(#bhynd-video-adjust)';

let matrixEl = null;
let lastValues = '';

/** The video's colour now (its values at the playhead), or null when as shot. */
export function videoAdjustNow(timelineTime = getTimelineTime()) {
  const t = resolveVideoTransformAtTime(drawnVideoTransform(), timelineTime);
  return isNeutralAdjust(t) ? null : t;
}

/**
 * Keeps the hidden SVG filter on the video's colour at this moment, and
 * returns the filter to use (VIDEO_ADJUST_FILTER), or '' when as shot.
 */
export function videoAdjustFilter(timelineTime = getTimelineTime()) {
  const adjust = videoAdjustNow(timelineTime);
  if (!adjust) return '';
  if (!matrixEl) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.position = 'absolute';
    const filter = document.createElementNS(ns, 'filter');
    filter.id = 'bhynd-video-adjust';
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    matrixEl = document.createElementNS(ns, 'feColorMatrix');
    matrixEl.setAttribute('type', 'matrix');
    filter.appendChild(matrixEl);
    svg.appendChild(filter);
    document.body.appendChild(svg);
  }
  const values = adjustSvgValues(adjust);
  if (values !== lastValues) { matrixEl.setAttribute('values', values); lastValues = values; }
  return VIDEO_ADJUST_FILTER;
}

const canvasFilters = typeof CanvasRenderingContext2D !== 'undefined' && 'filter' in CanvasRenderingContext2D.prototype;

/**
 * Draws the video (or its stand-in) onto `ctx` wearing its colour: like
 * ctx.drawImage(video, ...args). `extraFilter` (e.g. a blur) runs after the
 * colour, as the export orders them.
 */
export function drawVideoAdjusted(ctx, video, args, extraFilter = '') {
  video = gradedFrame(video);
  const colour = videoAdjustFilter();
  if (!colour && !extraFilter) { ctx.drawImage(video, ...args); return; }
  if (canvasFilters) {
    const before = ctx.filter;
    ctx.filter = [colour, extraFilter].filter(Boolean).join(' ') || 'none';
    ctx.drawImage(video, ...args);
    ctx.filter = before;
    return;
  }
  // No ctx.filter: the colour on the pixels of a copy (the blur, then, is left out — as before).
  const copy = videoAdjustedCopy(video);
  ctx.drawImage(copy || video, ...args);
}

const copies = new Map();
/**
 * A canvas holding the current video frame in its colour (for a painter that
 * takes an image, like a scene's speaker background), or the video itself
 * when its colour is as shot. At most `maxSide` px on its long side (960
 * for a scene's background; a motion that can fill the frame asks for more).
 * Each `slot` keeps its own canvas, so two painters in one frame never share.
 */
export function videoAdjustedCopy(video, { maxSide = 960, slot = 'scene' } = {}) {
  if (!video || !(video.videoWidth > 0)) return video;
  const colour = videoAdjustFilter();
  if (!colour && !gradeIsOn()) return video;
  const source = gradedFrame(video, maxSide);
  const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
  const w = Math.max(1, Math.round(video.videoWidth * scale));
  const h = Math.max(1, Math.round(video.videoHeight * scale));
  if (!copies.has(slot)) copies.set(slot, document.createElement('canvas'));
  const copyCanvas = copies.get(slot);
  if (copyCanvas.width !== w) copyCanvas.width = w;
  if (copyCanvas.height !== h) copyCanvas.height = h;
  const c = copyCanvas.getContext('2d', { willReadFrequently: !canvasFilters });
  c.clearRect(0, 0, w, h);
  if (canvasFilters) {
    c.filter = colour || 'none';
    c.drawImage(source, 0, 0, w, h);
    c.filter = 'none';
  } else {
    c.drawImage(source, 0, 0, w, h);
    const pixels = c.getImageData(0, 0, w, h);
    if (colour) applyAdjustToPixels(pixels.data, videoAdjustNow());
    c.putImageData(pixels, 0, 0);
  }
  // The copy reports the video's own size, so painters that measure their
  // source (videoWidth / videoHeight) frame it exactly as they would the video.
  copyCanvas.videoWidth = video.videoWidth;
  copyCanvas.videoHeight = video.videoHeight;
  return copyCanvas;
}
