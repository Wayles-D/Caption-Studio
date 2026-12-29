/**
 * HOW LOUD IT IS, FOR MOTION CODE (V2.9.114, rules in
 * shared/motionStudio/soundMotion.js). A motion whose code asks loud() keeps
 * the levels of the sound it sits on (`sound`), so the preview and the export
 * read the same numbers. When the voice, its clip or the motion moves, they
 * are worked out again; never its own Undo step, like the words it follows
 * (./voiceFollow.js).
 *
 * It listens to the voices on the timeline, all of them when a voice is in
 * pieces; without one, to the sound the rhythm is read from (./rhythm.js).
 */
import { appState, updateState, subscribe } from '../state.js';
import { motionLayerListens } from '../../../shared/motionLayer.js';
import { heardLevels } from '../../../shared/motionStudio/soundMotion.js';
import { getAudioTrackDuration } from '../../../shared/audioTimeline.js';
import { sourceTimeAt, isBlankAt } from '../timelineClock.js';
import { resolveRhythmSource } from './rhythm.js';
import { envelopeOf } from './soundMotion.js';

function sources() {
  if ((appState.rhythmSource || 'auto') === 'auto') {
    const voices = new Set((appState.mediaLibrary || []).filter((i) => i.voiceWords?.length).map((i) => i.assetId));
    const said = (appState.audioTracks || []).filter((t) => t.enabled !== false && t.url && voices.has(t.assetId));
    if (said.length) return said.map((track) => ({ url: track.url, track }));
  }
  const source = resolveRhythmSource();
  return source ? [source] : [];
}

/** What loud() listens to, in words, or null when there is no sound. */
export const loudSourceLabel = () => { const all = sources(); return all.length ? all[0].track?.name || all[0].label || 'Audio' : null; };

/** How loud `source` is at a moment of the timeline, 0..1. */
function levelIn(source, points, duration, t) {
  let at;
  if (source.track) {
    const { startTime, trimStart = 0, trimEnd, loop, playbackRate } = source.track;
    let into = (t - startTime) * (playbackRate || 1);
    if (into < 0) return 0;
    const length = (trimEnd ?? duration) - trimStart;
    if (loop && length > 0) into %= length;
    else if (into >= (getAudioTrackDuration(source.track) ?? length)) return 0;
    at = trimStart + into;
  } else {
    if (t < 0 || isBlankAt(t)) return 0;
    at = sourceTimeAt(t);
  }
  const i = Math.floor(at * 30);
  if (i < 0 || i >= points.length) return 0;
  const a = points[i].strength; const b = points[Math.min(points.length - 1, i + 1)].strength;
  return a + (b - a) * (at * 30 - i);
}

let turn = 0;
export async function refreshLoudFollow() {
  const mine = ++turn;
  if (!(appState.motionLayers || []).some(motionLayerListens)) return;
  const read = (await Promise.all(sources().map(async (s) => {
    try { return { s, ...(await envelopeOf(s)) }; } catch { return null; } // a sound that cannot be read is a silent one
  }))).filter(Boolean);
  if (mine !== turn) return; // something moved meanwhile: that turn has the newer answer
  let changed = false;
  const next = (appState.motionLayers || []).map((l) => {
    if (!motionLayerListens(l)) return l;
    const levels = heardLevels((t) => Math.max(0, ...read.map((r) => levelIn(r.s, r.points, r.duration, l.start + t))), l.end - l.start);
    const sound = levels.some(Boolean) ? levels : undefined;
    if (JSON.stringify(sound) === JSON.stringify(l.sound)) return l;
    changed = true;
    return { ...l, sound };
  });
  if (changed) updateState({ motionLayers: next }, { recordHistory: false });
}

let waiting = null;
/** Resolves once every motion has the levels of the timeline as it is now (the export waits for it). */
export const loudFollowReady = () => waiting || refreshLoudFollow();
const soon = () => { if (!waiting) waiting = Promise.resolve().then(() => { waiting = null; return refreshLoudFollow(); }); };
['motionLayers', 'audioTracks', 'mediaLibrary', 'rhythmSource', 'videoEdits', 'videoDuration'].forEach((key) => subscribe(key, soon));
