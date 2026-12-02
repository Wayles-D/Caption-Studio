/**
 * ADJUST PICTURE (V2.9.18) — the picture inside a shape moved, zoomed and
 * turned on the video, while the shape itself stays put. One shape at a time
 * is in this mode (the Shape panel's "Adjust on the video", or a double-click
 * on the shape); a drag on it then moves the picture, the wheel or a pinch
 * zooms it. Each gesture is one Undo, and a keyframed shape takes the change
 * as a keyframe at the playhead (shapeLayers.js routes it).
 */
import { create } from 'zustand';
import * as shapeLayers from './shapeLayers.js';
import { getPlayheadTime } from './textElements.js';
import { layerAtTime } from '../../../shared/layerKeyframes.js';
import { PICTURE_ZOOM_MIN, PICTURE_ZOOM_MAX, PICTURE_PAN_MAX } from '../../../shared/shapeLayer.js';

export const usePictureAdjustStore = create(() => ({ shapeId: null }));

/** The shape whose picture is being adjusted (React). */
export const useAdjustingPicture = () => usePictureAdjustStore((s) => s.shapeId);
/** The shape whose picture is being adjusted, or null. */
export const adjustingPicture = () => usePictureAdjustStore.getState().shapeId;

/** Whether shape `id` holds a picture (only those can be adjusted). */
export function hasPictureFill(id) {
  return shapeLayers.getShapeLayer(id)?.appearance?.fill?.kind === 'image';
}

export function startPictureAdjust(id) {
  if (id && hasPictureFill(id)) usePictureAdjustStore.setState({ shapeId: id });
}

export function stopPictureAdjust() {
  usePictureAdjustStore.setState({ shapeId: null });
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** The picture's settings as drawn at the playhead (keyframes resolved). */
function shownFill(id) {
  const shape = shapeLayers.getShapeLayer(id);
  return shape ? layerAtTime(shape, getPlayheadTime()).appearance.fill : null;
}

/**
 * Starts one gesture on shape `id`'s picture. Returns { move, zoom, end }:
 * `move(dx, dy)` — screen px since the start, the shape's box `boxW` × `boxH`
 * screen px turned `rotationDeg` (a drag follows the finger in the shape's own
 * direction); `zoom(k)` — × the zoom at the start; `end()` — one Undo.
 */
export function beginPictureGesture(id, { boxW, boxH, rotationDeg = 0 }) {
  const start = shownFill(id);
  const before = shapeLayers.getShapeLayer(id);
  if (!start || !before) return null;
  const snapshot = JSON.parse(JSON.stringify(before));
  const rad = (-rotationDeg * Math.PI) / 180;
  let changed = false;
  return {
    move(dx, dy) {
      const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
      changed = true;
      shapeLayers.patchShapeLayer(id, 'fill', {
        panX: clamp((start.panX || 0) + (lx / Math.max(1, boxW)) * 100, -PICTURE_PAN_MAX, PICTURE_PAN_MAX),
        panY: clamp((start.panY || 0) + (ly / Math.max(1, boxH)) * 100, -PICTURE_PAN_MAX, PICTURE_PAN_MAX)
      }, { recordHistory: false });
    },
    zoom(k) {
      changed = true;
      shapeLayers.patchShapeLayer(id, 'fill', { zoom: clamp((start.zoom || 1) * k, PICTURE_ZOOM_MIN, PICTURE_ZOOM_MAX) }, { recordHistory: false });
    },
    end() {
      if (!changed) return;
      // One Undo: back to the start without history, then the result with it.
      const final = shapeLayers.getShapeLayer(id);
      shapeLayers.updateShapeLayer(id, snapshot, { recordHistory: false });
      shapeLayers.updateShapeLayer(id, final, { recordHistory: true });
    }
  };
}

// The wheel zooms in steps; a burst of steps is one Undo.
let wheelGesture = null;
let wheelTimer = null;
let wheelK = 1;

/** One wheel step on shape `id`'s picture: `deltaY` < 0 zooms in. */
export function wheelPictureZoom(id, deltaY, box) {
  if (!wheelGesture) { wheelGesture = beginPictureGesture(id, box); wheelK = 1; }
  if (!wheelGesture) return;
  wheelK *= Math.exp(-deltaY * 0.0015);
  wheelGesture.zoom(wheelK);
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(() => { wheelGesture?.end(); wheelGesture = null; }, 400);
}
