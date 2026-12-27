/**
 * MOTIONS THAT FOLLOW THE VOICE (V2.9.91, rules in shared/motionStudio/voice.js).
 * What is said during a motion is kept on it (`heard`), so the preview and the
 * export time its words from the same numbers. When the voice, its clip or the
 * motion moves, `heard` is worked out again; never its own Undo step, as it is
 * only ever what the timeline already says.
 */
import { appState, updateState, subscribe } from '../state.js';
import { heardDuring } from '../../../shared/motionStudio/voice.js';
import { timelineSpanAt } from '../timelineClock.js';
import { getAudioTrackDuration } from '../../../shared/audioTimeline.js';

const round = (v) => Math.round(v * 1000) / 1000;

/** Every spoken word on the timeline, in order: from the voices on it, else from the captions' words. */
export function spokenWords() {
  const media = new Map((appState.mediaLibrary || []).filter((i) => i.voiceWords?.length).map((i) => [i.assetId, i.voiceWords]));
  const words = (appState.audioTracks || []).filter((t) => t.enabled !== false && media.has(t.assetId)).flatMap((track) => {
    const speed = track.playbackRate || 1; const from = track.trimStart || 0; const until = track.startTime + (getAudioTrackDuration(track) ?? Infinity);
    return media.get(track.assetId).map((w) => ({ w: w.word, t: round(track.startTime + (w.start - from) / speed), e: round(track.startTime + (w.end - from) / speed) }))
      .filter((w) => w.t >= track.startTime - 0.05 && w.t < until);
  });
  if (words.length) return words.sort((a, b) => a.t - b.t);
  return (appState.words || []).flatMap((w) => { const at = timelineSpanAt(w.start, w.end); return at ? [{ w: w.word, t: round(at.start), e: round(at.end) }] : []; });
}

/** Whether anything is said on the timeline that a motion could follow. */
export const hasSpokenWords = () => (appState.words || []).length > 0 || (appState.audioTracks || []).some((t) => (appState.mediaLibrary || []).some((i) => i.assetId === t.assetId && i.voiceWords?.length));

let waiting = false;
export function refreshVoiceFollow() {
  waiting = false;
  const layers = appState.motionLayers || [];
  if (!layers.some((l) => l.follow)) return;
  const said = spokenWords(); let changed = false;
  const next = layers.map((l) => {
    if (!l.follow) return l;
    const heard = heardDuring(said, l.start, l.end);
    if (JSON.stringify(heard) === JSON.stringify(l.heard || [])) return l;
    changed = true;
    return { ...l, heard };
  });
  if (changed) updateState({ motionLayers: next }, { recordHistory: false });
}
/** Several things change at once in one edit: worked out once, after it. */
const soon = () => { if (!waiting) { waiting = true; queueMicrotask(refreshVoiceFollow); } };
['motionLayers', 'audioTracks', 'mediaLibrary', 'words', 'videoEdits'].forEach((key) => subscribe(key, soon));
