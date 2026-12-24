/**
 * "ANIMATE THIS" (V2.9.66): turns something already on the video (a text, a
 * caption word, a shape, a graphic or a picture) into a Motion Studio motion
 * with one part that looks exactly the same, at the same place and for the
 * same time, so it can be animated with everything Motion Studio has (3D,
 * camera, motion blur, copies, paths). The original goes; one Undo brings it
 * back.
 *
 * How it keeps the look: the layer is painted alone by the preview's own
 * drawing code (the code the export uses too) at the playhead, its painted
 * pixels are cut out (shadow and glow included) and saved as a picture, and
 * that picture becomes the part. So every style it had (gradients, outlines,
 * glass, a graphic's whole design) comes across, frozen as it was; the text
 * itself can no longer be retyped.
 */
import { appState, updateState, captureDocument, commitAsOneUndo } from '../state.js';
import { normalizeMotionLayer, motionSceneSize, motionPictureSource } from '../../../shared/motionLayer.js';
import { paintLayerAlone } from './preview.js';
import { getTextElement, removeTextElement, wordToOverlay, getPlayheadTime } from './textElements.js';
import { getShapeLayer, removeShapeLayer } from './shapeLayers.js';
import { getGraphicLayer, removeGraphicLayer } from './graphicLayers.js';
import { getImageLayer, removeImageLayer, importImageAsset } from './imageLayers.js';
import { getMotionLayers, selectMotionLayer, selectMotionNode } from './motionLayers.js';

const KINDS = {
  text: { get: getTextElement, remove: removeTextElement, name: (it) => (it.text || 'Text').trim().slice(0, 40) || 'Text' },
  shape: { get: getShapeLayer, remove: removeShapeLayer, name: () => 'Shape' },
  graphic: { get: getGraphicLayer, remove: removeGraphicLayer, name: () => 'Graphic' },
  image: { get: getImageLayer, remove: removeImageLayer, name: (it) => (it.name || 'Picture').replace(/\.[a-z0-9]+$/i, '').slice(0, 40) || 'Picture' }
};

/** The painted pixels' box on a canvas, padded a little; null when nothing was painted. */
export function paintedBox(canvas, pad = 2) {
  const { width: w, height: h } = canvas;
  const data = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  let x0 = w; let y0 = h; let x1 = -1; let y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] > 2) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

const toBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

function canvasShape() {
  const c = document.getElementById('text-elements-canvas');
  return c && c.width ? { w: c.width, h: c.height } : { w: 1080, h: 1920 };
}

/** Puts the document back as it was when `captured` was taken, with no Undo step. */
function rollBack(captured) {
  const rewind = {};
  Object.entries(captured.values).forEach(([k, v]) => { if (appState[k] !== v) rewind[k] = v; });
  if (Object.keys(rewind).length) updateState(rewind, { recordHistory: false });
}

/**
 * Turns the layer into a motion. target: { type: 'text' | 'shape' | 'graphic'
 * | 'image', id } or { type: 'word', wordIndex }. Resolves { ok: true,
 * layerId } or { ok: false, problem } with a sentence for the person.
 */
export async function animateThis(target) {
  const captured = captureDocument();
  let type = target?.type;
  let id = target?.id;
  // A caption word is lifted out as its own text first (it keeps its look).
  if (type === 'word') {
    const element = wordToOverlay(target.wordIndex);
    if (!element) return { ok: false, problem: 'That word could not be lifted out. Select a word in a caption and try again.' };
    type = 'text'; id = element.id;
  }
  const kind = KINDS[type];
  const item = kind?.get(id);
  if (!item) { rollBack(captured); return { ok: false, problem: 'Select it on the video first, then try again.' }; }
  // As it looks at the playhead, or half-way through when the playhead is elsewhere.
  const now = getPlayheadTime();
  const time = now >= item.start && now < item.end ? now : (item.start + item.end) / 2;
  const shape = canvasShape();
  const size = motionSceneSize(shape.w, shape.h);
  const painted = paintLayerAlone(type, item, time, size.width, size.height);
  const box = painted && paintedBox(painted);
  if (!box) { rollBack(captured); return { ok: false, problem: 'Nothing of it shows at the playhead. Move the playhead to where it is on screen and try again.' }; }
  const cut = document.createElement('canvas');
  cut.width = box.w; cut.height = box.h;
  cut.getContext('2d').drawImage(painted, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  let asset;
  try {
    const blob = await toBlob(cut);
    if (!blob) throw new Error('no picture');
    asset = await importImageAsset(new File([blob], `${kind.name(item)}.png`, { type: 'image/png' }));
  } catch {
    rollBack(captured);
    return { ok: false, problem: 'It could not be saved as a part just now. Check your connection and try again.' };
  }
  const name = kind.name(item);
  const layer = normalizeMotionLayer({
    name: `${name} (animated)`,
    start: item.start,
    end: item.end,
    scene: {
      ...size,
      nodes: [{
        id: 'part', name, kind: 'media', parent: null,
        transform: { x: box.x + box.w / 2, y: box.y + box.h / 2 },
        media: { source: motionPictureSource(asset.assetId), w: box.w, h: box.h, fit: 'cover' }
      }]
    }
  });
  kind.remove(id);
  updateState({ motionLayers: [...getMotionLayers(), layer] }, { recordHistory: true });
  commitAsOneUndo(captured);
  selectMotionLayer(layer.id);
  selectMotionNode('part');
  return { ok: true, layerId: layer.id };
}
