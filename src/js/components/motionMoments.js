/**
 * MOMENTS IN THE EDITOR (V2.9.135): going to one, adding, timing and removing
 * them. What they mean and the keys they become: shared/motionStudio/moments.js;
 * edits made while on one pass through editMotionScene (./motionLayers.js).
 * Each act here is one Undo; the motion grows to hold a new moment, and where
 * the video ends the moments move closer together.
 */
import * as motionLayers from './motionLayers.js';
import { getTimelineTime, seekTimeline, getTimelineDuration } from '../timelineClock.js';
import { spokenWords } from './voiceFollow.js';
import { momentAt, onTheWay, startMoments, stopMoments, addMoment, removeMoment, setMoment, fitMoments, setPresent, setEdge, stays, MOMENT_DEFAULTS } from '../../../shared/motionStudio/moments.js';
import { removeNode } from '../../../shared/motionStudio/edit.js';

const LAST = 0.3; // the last moment is seen this long, however little room there is
const layerOf = (id) => { const layer = motionLayers.getMotionLayer(id); return layer?.scene ? layer : null; };
const timeIn = (layer) => Math.max(0, getTimelineTime() - layer.start);

/** The moment the playhead is on. */
export const currentMoment = (layer) => (layer?.scene?.moments ? momentAt(layer.scene.moments, timeIn(layer)) : 0);

export function goToMoment(id, i) {
  const layer = layerOf(id); const m = layer?.scene.moments?.[i]; if (!m) return;
  document.getElementById('preview-video')?.pause();
  seekTimeline(Math.min(layer.start + m.at, Math.max(layer.start, layer.end - 0.02)));
}

/** Stopped between two moments, the playhead goes on to the one it was going to: an edit is always made on a page. */
export function settleOnMoment(id) {
  const layer = layerOf(id); if (!layer?.scene.moments || layer.scene.moments.length < 2) return;
  const t = getTimelineTime() - layer.start; if (t < 0 || t > layer.end - layer.start) return;
  if (onTheWay(layer.scene.moments, t)) goToMoment(id, momentAt(layer.scene.moments, t));
}

/** Runs fn(scene) → scene on the moments, and makes the motion as long as they need. */
function change(id, fn, { rest = null, history = true } = {}) {
  const layer = layerOf(id); if (!layer) return null;
  const list = layer.scene.moments || []; const length = layer.end - layer.start;
  let scene = fn(layer.scene); if (!scene || scene === layer.scene) return layer;
  if (!scene.moments) return motionLayers.updateMotionLayer(id, { scene });
  const wait = rest ?? (list.length ? stays(list, list.length - 1, length) : MOMENT_DEFAULTS.stay); const room = Math.max(0, (getTimelineDuration() || Infinity) - layer.start);
  scene = fitMoments(scene, room - LAST);
  const need = scene.moments.length > 1 || rest !== null ? Math.min(room, scene.moments.at(-1).at + Math.max(LAST, wait)) : length;
  return motionLayers.updateMotionLayer(id, { scene, end: layer.start + need }, { recordHistory: history });
}

export function beginMoments(id) { change(id, startMoments); goToMoment(id, 0); }
export const endMoments = (id) => change(id, stopMoments);

/** The next moment: it looks as `after` does, ready to be changed. */
export function nextMoment(id, after) {
  let at = null; const last = layerOf(id)?.scene.moments?.length - 1;
  change(id, (s) => { const r = addMoment(s, after); at = r.scene === s ? null : r.index; return r.scene; }, after === last ? { rest: MOMENT_DEFAULTS.stay } : {});
  if (at !== null) goToMoment(id, at);
}
export function dropMoment(id, i) { change(id, (s) => removeMoment(s, i)); goToMoment(id, Math.max(0, i - 1)); }

export function timeMoment(id, i, patch, history = true) {
  const list = layerOf(id)?.scene.moments; if (!list) return;
  // How long one stays is the wait before the next; the last one's is the motion's own end.
  if (patch.stay !== undefined && i === list.length - 1) change(id, (s) => ({ ...s }), { rest: Math.max(LAST, patch.stay), history });
  else change(id, (s) => (patch.stay !== undefined ? setMoment(s, i + 1, { stay: patch.stay }) : setMoment(s, i, patch)), { history });
  goToMoment(id, i);
}

/** What is said from the moment before on: what a moment can land on. */
export function wordsFor(layer, i) {
  const from = layer.start + (layer.scene.moments[i - 1]?.at || 0) + 0.15; const until = getTimelineDuration() || Infinity;
  return spokenWords().filter((w) => w.t >= from && w.t < until).slice(0, 80);
}
/** Lands on a word: the move is half way as it starts, so that it is seen to happen with it. */
export function landOn(id, i, word) {
  const layer = layerOf(id); const m = layer?.scene.moments?.[i]; if (!m || !i) return;
  timeMoment(id, i, { at: word.t - layer.start + (m.ease === 'steps(1)' ? 0 : Math.min(0.35, m.move / 2)), said: word.w });
}

export const putIn = (id, nodeId, i, on) => { change(id, (s) => setPresent(s, nodeId, i, on)); goToMoment(id, i); };
export const comeFrom = (id, nodeId, i, which, edge) => { change(id, (s) => setEdge(s, nodeId, i, which, edge)); goToMoment(id, i); };
export function deleteEverywhere(id, nodeId) { change(id, (s) => removeNode(s, nodeId)); motionLayers.selectMotionNode(null); }
