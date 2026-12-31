/**
 * WHEN SOMEONE TALKS (V2.9.139), for lowering the music under them
 * (shared/ducking.js). Talking is the words of the video that are still heard,
 * wherever the cuts have put them, and the voices on the Audio lane. Every other
 * sound on that lane is music. Worked out from the project each time it is
 * needed, never stored: it cannot fall out of step with an edit.
 */
import { appState, updateState, setDuckReader } from '../state.js';
import { getSegments, isUncut } from '../timelineClock.js';
import { getVideoSoundClips } from './videoSound.js';
import { sourceSpanToTimeline } from '../../../shared/timelineMap.js';
import { videoSoundGainAt } from '../../../shared/videoSound.js';
import { getAudioTrackDuration } from '../../../shared/audioTimeline.js';
import { DUCK_LEVELS, cleanDuckAmount, normalizeDuck } from '../../../shared/ducking.js';

const heardWords = () => {
  const words = appState.words || [];
  if (!words.length || appState.videoMuted || !(appState.videoVolume > 0)) return [];
  const segments = isUncut() ? null : getSegments();
  const clips = getVideoSoundClips();
  return words.flatMap((w) => (segments ? sourceSpanToTimeline(segments, w.start, w.end).map((p) => [p.start, p.end]) : [[w.start, w.end]]))
    .filter(([a, b]) => videoSoundGainAt(clips, (a + b) / 2) > 0.05);
};

/** Whether a sound on the Audio lane is someone talking: recorded here, made from words, or treated as a voice. */
export function isVoiceTrack(track) {
  return !!(track?.recorded || track?.voice || track?.voiceAlone || (appState.mediaLibrary || []).some((i) => i.assetId === track?.assetId && i.voiceWords?.length));
}

function voiceSpans(track) {
  const length = getAudioTrackDuration(track); const from = track.startTime;
  if (!(length > 0) || !(track.volume > 0)) return [];
  const words = (appState.mediaLibrary || []).find((i) => i.assetId === track.assetId)?.voiceWords;
  if (!words?.length) return [[from, from + length]];
  return words.map((w) => [from + w.start - track.trimStart, from + w.end - track.trimStart]).map(([a, b]) => [Math.max(from, a), Math.min(from + length, b)]).filter(([a, b]) => b > a);
}

const KEYS = ['autoDuck', 'words', 'audioTracks', 'mediaLibrary', 'videoEdits', 'videoSoundClips', 'videoMuted', 'videoVolume'];
let memo = { was: null, duck: null };
/** The lowering as the preview and the export read it, or null when there is none. */
export function currentDuck() {
  const now = [...KEYS.map((k) => appState[k]), getSegments()];
  if (memo.was?.every((v, i) => v === now[i])) return memo.duck;
  const level = DUCK_LEVELS[appState.autoDuck];
  const tracks = level == null ? [] : (appState.audioTracks || []).filter((t) => t.enabled !== false);
  const music = tracks.filter((t) => !isVoiceTrack(t));
  const duck = music.length ? normalizeDuck({ level, tracks: music.map((t) => t.id), spans: [...heardWords(), ...tracks.filter(isVoiceTrack).flatMap(voiceSpans)] }) : null;
  memo = { was: now, duck };
  return duck;
}

export const setAutoDuck = (amount) => updateState({ autoDuck: cleanDuckAmount(amount) });
export const DUCK_KEYS = KEYS;
setDuckReader(currentDuck);
