/**
 * THE VIDEO'S SOUND on its own lane, in the editor (V2.9.25,
 * shared/videoSound.js): its parts, selecting one, splitting, silencing,
 * each part's level, fades and volume keyframes. The audio engine plays the
 * level these set (audioEngine.js applyVideoAudio); the exporter applies the
 * same curve (backend/utils/audioMixFilter.js).
 *
 * Silencing a part never moves anything — the voice keeps its timing, and
 * its words and captions with it. Removing a part outright (Shift+Delete)
 * cuts that stretch of the timeline, picture and voice together, like the
 * video strip's.
 */
import { appState, updateState, subscribe } from '../state.js';
import { getTimelineDuration, getTimelineTime } from '../timelineClock.js';
import { normalizeVideoSound, isDefaultVideoSound, splitVideoSoundAt, normalizeVideoSoundClip, videoSoundClipAt } from '../../../shared/videoSound.js';
import { routeVolumeEdit, keyframeVolumeNow } from '../../../shared/audioKeyframes.js';

let memo = { raw: undefined, length: -1, clips: null, plain: true };

/** The parts, over the timeline as it is now: { clips, plain } (plain = nothing changes the sound). */
export function getVideoSound() {
  const raw = appState.videoSoundClips;
  const length = getTimelineDuration();
  if (memo.raw !== raw || Math.abs(memo.length - length) > 1e-6) {
    const clips = normalizeVideoSound(raw, length);
    memo = { raw, length, clips, plain: isDefaultVideoSound(clips) };
  }
  return memo;
}

export const getVideoSoundClips = () => getVideoSound().clips;
export const getVideoSoundClip = (id) => getVideoSoundClips().find((c) => c.id === id) || null;
/** The part under timeline time `t`. */
export const getVideoSoundClipAt = (t) => videoSoundClipAt(getVideoSoundClips(), t);

/** Stores the parts — or nothing again, when they are one plain part over the whole timeline. */
function write(clips, options) {
  const plain = clips.length === 1 && isDefaultVideoSound(clips);
  updateState({ videoSoundClips: plain ? null : clips.map(normalizeVideoSoundClip) }, options);
}

const OTHER_SELECTIONS = ['selectedAudioClipId', 'selectedVideoSegmentId', 'selectedTextElementId', 'selectedImageLayerId', 'selectedShapeLayerId', 'selectedGraphicLayerId', 'selectedObjectEffectId', 'selectedCaptionEventId'];

/** Selects a part on the lane (null clears it); one selection at a time. */
export function selectVideoSound(id) {
  const patch = { selectedVideoSoundId: id || null };
  if (id) OTHER_SELECTIONS.forEach((key) => { if (appState[key]) patch[key] = null; });
  updateState(patch, { recordHistory: false });
}

let started = false;
/** Selecting anything else lets go of a selected part; a part that no longer exists is let go. */
export function initVideoSound() {
  if (started) return;
  started = true;
  OTHER_SELECTIONS.forEach((key) => subscribe(key, () => {
    if (appState[key] && appState.selectedVideoSoundId) updateState({ selectedVideoSoundId: null }, { recordHistory: false });
  }));
  subscribe('videoSoundClips', () => {
    const id = appState.selectedVideoSoundId;
    if (id && !getVideoSoundClip(id)) updateState({ selectedVideoSoundId: null }, { recordHistory: false });
  });
}

export function getSelectedVideoSound() {
  const id = appState.selectedVideoSoundId;
  return id ? getVideoSoundClip(id) : null;
}

/** Splits the part under timeline time \`t\` (the playhead by default). Nothing moves. */
export function splitVideoSoundAtTime(t = getTimelineTime()) {
  const result = splitVideoSoundAt(getVideoSoundClips(), t);
  if (!result) return null;
  write(result.clips);
  return result;
}

/** Whether the part under the playhead can be split there. */
export function canSplitVideoSound(t = getTimelineTime()) {
  return !!splitVideoSoundAt(getVideoSoundClips(), t);
}

/**
 * Changes a part. A volume change on a part with volume keyframes becomes a
 * keyframe at the playhead (as for an audio clip). \`options\` as updateState's.
 */
export function updateVideoSoundClip(id, patch, options) {
  const clips = getVideoSoundClips();
  const index = clips.findIndex((c) => c.id === id);
  if (index === -1) return null;
  const before = clips[index];
  const next = routeVolumeEdit(before, { ...before, ...patch }, getTimelineTime() - before.start);
  const list = clips.slice();
  list[index] = next;
  write(list, options);
  return next;
}

/** Silences a part (or brings it back). Nothing moves: the voice keeps its timing. */
export function toggleVideoSoundMuted(id) {
  const clip = getVideoSoundClip(id);
  if (!clip) return null;
  return updateVideoSoundClip(id, { muted: !clip.muted });
}

/** ◆ — a volume keyframe at the playhead, holding the level heard there now. */
export function keyframeVideoSoundAtPlayhead(id) {
  const clip = getVideoSoundClip(id);
  if (!clip) return null;
  return updateVideoSoundClip(id, { keyframes: keyframeVolumeNow(clip, getTimelineTime() - clip.start) });
}
