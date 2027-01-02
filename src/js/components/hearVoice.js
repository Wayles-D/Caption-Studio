/**
 * WHAT A VOICEOVER SAYS (V2.9.148): a recording on the Audio lane, recorded
 * here or brought in, is listened to as a video is, so its words can be picked
 * in Motion Studio and captions made from it. The words stay with the
 * recording (`voiceWords`), in its own seconds; where they are on the timeline
 * follows the clip (voiceFollow.js).
 */
import { appState, updateState } from '../state.js';
import { getMediaItems, roleOf } from './mediaLibrary.js';
import { ensureServerHasProjectFiles } from '../projectPersistence.js';
import { getAudioTrackDuration } from '../../../shared/audioTimeline.js';
import { sourceTimeAt, isBlankAt } from '../timelineClock.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const itemOf = (track) => getMediaItems().find((i) => i.assetId === track.assetId);

/** Started empty: the picture under it is ours, and nobody talks in it. */
export const startedEmpty = () => !!appState.uploadedFile?.blank || appState.uploadedFile?.name === 'Empty canvas.mp4';

/** The recordings someone could be talking in, likeliest first: made with the mic, known to speak, then the longest. */
export function voicesOnTimeline() {
  const rank = (t) => (t.recorded ? 2 : itemOf(t)?.voiceWords?.length ? 1 : 0);
  return (appState.audioTracks || [])
    .filter((t) => t.enabled !== false && t.assetId && (t.recorded || !itemOf(t) || roleOf(itemOf(t)) === 'music'))
    .sort((a, b) => rank(b) - rank(a) || (getAudioTrackDuration(b) || 0) - (getAudioTrackDuration(a) || 0));
}

/** Listens to one and keeps its words. `listen` is the captions' own (captionGenerationStore.js). Returns what it heard. */
export async function hearVoice(track, listen) {
  await ensureServerHasProjectFiles(API_BASE_URL);
  const data = await listen({ audio: track.assetId });
  const words = (data.words || []).map((w) => ({ word: w.word || w.text, start: w.start, end: w.end })).filter((w) => w.word);
  if (words.length) {
    const own = appState.mediaLibrary || []; const item = own.find((i) => i.assetId === track.assetId) || itemOf(track);
    if (item) updateState({ mediaLibrary: own.some((i) => i.assetId === track.assetId) ? own.map((i) => (i.assetId === track.assetId ? { ...i, voiceWords: words } : i)) : [{ ...item, voiceWords: words }, ...own] }, { recordHistory: false });
  }
  return data;
}

/**
 * What was heard in a recording as the captions keep it: in the video's own
 * time, only the part of the recording that is played, and nothing that falls
 * where the video has been cut away.
 */
export function onTheVideo({ words, phrases }, track) {
  const speed = track.playbackRate || 1; const from = track.trimStart || 0;
  const until = track.startTime + (getAudioTrackDuration(track) ?? Infinity);
  const at = (s) => track.startTime + (s - from) / speed;
  const index = new Map(); const kept = [];
  words.forEach((w, i) => {
    const start = at(w.start); const end = at(w.end);
    if (start < track.startTime - 0.05 || start >= until || isBlankAt(Math.max(0, start))) return;
    const a = sourceTimeAt(Math.max(0, start)); const b = sourceTimeAt(Math.min(end, until));
    index.set(w.wordIndex ?? i, kept.length);
    kept.push({ ...w, start: a, end: b > a ? b : a + (end - start), wordIndex: kept.length });
  });
  const groups = (phrases || []).map((p) => {
    const list = (p.words || []).filter((w) => index.has(w.wordIndex)).map((w) => ({ ...w, ...kept[index.get(w.wordIndex)] }));
    return list.length ? { ...p, words: list, start: list[0].start, end: list[list.length - 1].end } : null;
  }).filter(Boolean);
  return { words: kept, phrases: groups };
}
