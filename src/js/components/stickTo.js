/**
 * STICK TO AN OBJECT (V2.9.69), in the editor: the tracked objects a layer
 * can stick to, and the stick itself — the track read across the layer's
 * time, turned into its position (and scale) keyframes by
 * shared/objects/stick.js, written as one Undo.
 *
 * Four kinds of layer, one difference that matters: a text's keyframe times
 * are timeline times, a picture's, shape's or graphic's count from its own
 * start (shared/layerKeyframes.js). KINDS says which, and where each keeps
 * its position and size.
 */
import { appState } from '../state.js';
import { getTrackAtTime } from '../../../shared/objects/tracking.js';
import { videoBoxToComposition } from '../../../shared/objects/coordinates.js';
import { boxOnCanvas, stickKeyframes, stuckProperties, replaceStuckKeys, STICK_STEP } from '../../../shared/objects/stick.js';
import { evaluatePropertyAtTime } from '../../../shared/keyframes.js';
import { layerAtTime } from '../../../shared/layerKeyframes.js';
import { getEffectTrack } from './objectEffects.js';
import { currentPlacement } from './objectOverlay.js';
import { getTimelineTime, pictureSourceAt, isPictureBlankAt } from '../timelineClock.js';
import { getTextElements, updateTextElement } from './textElements.js';
import { getImageLayers, updateImageLayer } from './imageLayers.js';
import { getShapeLayers, updateShapeLayer } from './shapeLayers.js';
import { getGraphicLayers, updateGraphicLayer } from './graphicLayers.js';

const layerKind = (list, update) => ({
  list,
  update,
  relative: true,
  at(layer, time) {
    const shown = layerAtTime(layer, time);
    return { x: shown.transform?.x ?? 50, y: shown.transform?.y ?? 50, scale: shown.transform?.scale ?? 1 };
  }
});

const KINDS = {
  text: {
    list: getTextElements,
    update: updateTextElement,
    relative: false,
    at(el, time) {
      const s = el.style || {};
      const v = (p, d) => evaluatePropertyAtTime(el.keyframes, p, time) ?? d;
      return { x: v('positionX', s.customPosX ?? 50), y: v('positionY', s.customPosY ?? 50), scale: v('scale', s.captionScaleMultiplier ?? 1) };
    },
    problem: (el) => (el.style?.position && el.style.position !== 'manual' ? 'Drag the text once to place it on the video, then stick it.' : null)
  },
  image: layerKind(getImageLayers, updateImageLayer),
  shape: layerKind(getShapeLayers, updateShapeLayer),
  graphic: layerKind(getGraphicLayers, updateGraphicLayer)
};

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Everything tracked in Objects for this video, to stick to: { key, label, start, end }. Same names twice get numbers. */
export function stickTargets() {
  const keys = Object.keys(appState.objectTracks || {}).filter((key) => getEffectTrack({ trackKey: key }));
  const tracks = keys.map((key) => ({ key, track: appState.objectTracks[key] })).sort((a, b) => a.track.startTime - b.track.startTime);
  const count = {};
  tracks.forEach(({ track }) => { const n = track.label || 'Object'; count[n] = (count[n] || 0) + 1; });
  const seen = {};
  return tracks.map(({ key, track }) => {
    const name = track.label || 'Object';
    seen[name] = (seen[name] || 0) + 1;
    const label = count[name] > 1 ? `${name} ${seen[name]}` : name;
    return { key, label: `${label} (${clock(track.startTime)} to ${clock(track.endTime)})`, name: label, start: track.startTime, end: track.endTime };
  });
}

/** The object on the canvas at timeline `time`, or null where it is not seen (not tracked there, cut out, a gap). */
function boxAt(track, time) {
  if (isPictureBlankAt(time)) return null;
  const source = pictureSourceAt(time);
  if (source == null) return null;
  const seen = getTrackAtTime(track, source);
  return seen ? boxOnCanvas(videoBoxToComposition(seen.box, currentPlacement(time))) : null;
}

/**
 * Sticks layer `id` of `kind` to the tracked object `trackKey`: from where it
 * is at the playhead (or, if the object is not seen there, the first moment
 * in the layer it is), over the whole layer. One Undo.
 * @returns {{ok:true, keys:number, from:number, to:number}|{ok:false, problem:string}}
 */
export function stickLayer(kind, id, trackKey, { follow = 'position', at = getTimelineTime() } = {}) {
  const k = KINDS[kind];
  const layer = k?.list().find((l) => l.id === id);
  if (!layer) return { ok: false, problem: 'Select the layer to stick first.' };
  const blocked = k.problem?.(layer);
  if (blocked) return { ok: false, problem: blocked };
  const track = getEffectTrack({ trackKey });
  if (!track) return { ok: false, problem: 'That object is no longer tracked for this video. Track it again in Objects.' };

  const times = [];
  for (let t = layer.start; t < layer.end - 1e-6; t += STICK_STEP) times.push(t);
  times.push(layer.end - 1e-3);
  const boxes = times.map((t) => ({ time: t, box: boxAt(track, t) }));
  if (!boxes.some((b) => b.box)) return { ok: false, problem: 'The object is not seen while this layer is on screen. Move the layer to when the object is in the video, or track it for longer.' };

  const inside = at >= layer.start && at <= layer.end;
  const anchorAt = inside && boxAt(track, at) ? at : boxes.find((b) => b.box).time;
  const anchor = { ...k.at(layer, anchorAt), box: boxAt(track, anchorAt) };
  const keyTime = (t) => (k.relative ? t - layer.start : t);
  const keys = stickKeyframes(boxes.map((b) => ({ t: keyTime(b.time), box: b.box })), anchor, follow);
  const seen = boxes.filter((b) => b.box);
  const from = keyTime(seen[0].time);
  const to = keyTime(seen[seen.length - 1].time);
  const keyframes = replaceStuckKeys(layer.keyframes, keys, stuckProperties(follow), from, to);
  k.update(id, { keyframes });
  return { ok: true, keys: keys.length, from: seen[0].time, to: seen[seen.length - 1].time };
}
