/**
 * THE PICKED PARTS OF A MOTION, as things to act on (V2.9.118): copy, paste,
 * duplicate, group. The sums are shared/motionStudio/arrange.js and pieces.js; each
 * act here is one Undo and leaves the result picked.
 */
import * as motionLayers from './motionLayers.js';
import { getPlayheadTime } from './textElements.js';
import { findNode } from '../../../shared/motionStudio/edit.js';
import { duplicateParts, groupParts, ungroupPart } from '../../../shared/motionStudio/arrange.js';
import { takePiece, addPiece } from '../../../shared/motionStudio/pieces.js';
import { useMotionStudioStore } from '../../store/motionStudioStore.js';

/** The scene time to edit at: the playhead, held to the motion's ends. */
const timeIn = (layer) => Math.max(0, Math.min(layer.end - layer.start, getPlayheadTime() - layer.start));

/** Runs fn(scene, ids, t) → { scene, ids } on the picked parts and picks what it gives. */
function act(layerId, fn) {
  const layer = motionLayers.getMotionLayer(layerId);
  const ids = motionLayers.pickedMotionNodes(layer);
  if (!layer?.scene || !ids.length) return false;
  let made = null;
  motionLayers.editMotionScene(layerId, (scene) => { made = fn(scene, ids, timeIn(layer)); return made.scene; });
  if (made?.ids?.length) motionLayers.selectMotionNodes(made.ids);
  return !!made?.ids?.length;
}

export const duplicatePicked = (layerId) => act(layerId, (s, ids) => duplicateParts(s, ids));
export const groupPicked = (layerId) => act(layerId, (s, ids, t) => { const r = groupParts(s, ids, t); return { scene: r.scene, ids: r.id ? [r.id] : [] }; });
export const ungroupPicked = (layerId) => act(layerId, (s, ids, t) => {
  let next = s; const out = [];
  ids.forEach((id) => { if (findNode(next, id)?.kind !== 'group') return; const r = ungroupPart(next, id, t); next = r.scene; out.push(...r.ids); });
  return { scene: next, ids: out };
});

/** The picked parts as a piece (with its animation), or null. */
export function pickedPiece(layerId) {
  const layer = motionLayers.getMotionLayer(layerId);
  const ids = motionLayers.pickedMotionNodes(layer);
  return layer?.scene && ids.length ? takePiece(layer.scene, ids, timeIn(layer)) : null;
}

/** Puts a piece in the motion, its animation starting at the playhead, and picks it. */
export function putPiece(layerId, piece, options = {}) {
  const layer = motionLayers.getMotionLayer(layerId);
  if (!layer?.scene) return null;
  let made = null;
  motionLayers.editMotionScene(layerId, (scene) => { const r = addPiece(scene, piece, { t: timeIn(layer), ...options }); made = r.id; return r.scene; });
  if (made) motionLayers.selectMotionNode(made);
  return made;
}

/** Ctrl / Cmd + D, G, Shift+G, C, V on the Motion Studio page. True when it did something. */
export function partShortcut(layerId, e) {
  const key = e.key.toLowerCase();
  if (key === 'd' && !e.shiftKey) return duplicatePicked(layerId);
  if (key === 'g') return e.shiftKey ? ungroupPicked(layerId) : groupPicked(layerId);
  // On the timeline, copy and paste are its keyframes'.
  if (e.shiftKey || e.target.closest?.('#motion-timeline')) return false;
  if (key === 'c') {
    if (String(window.getSelection?.() || '')) return false;
    const piece = pickedPiece(layerId);
    if (piece) useMotionStudioStore.setState({ partClip: piece });
    return !!piece;
  }
  if (key === 'v') {
    const clip = useMotionStudioStore.getState().partClip;
    const scene = motionLayers.getMotionLayer(layerId)?.scene;
    if (!clip || !scene) return false;
    // Beside the one it was copied from, or in the middle of a frame of another shape.
    const here = clip.w === scene.width && clip.h === scene.height;
    return !!putPiece(layerId, clip, here ? { x: clip.x + 40, y: clip.y + 40 } : {});
  }
  return false;
}
