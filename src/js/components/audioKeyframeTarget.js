/**
 * A SOUND EFFECT OR A MUSIC/VOICE TRACK AS A KEYFRAME TARGET (V2.9.0) — its
 * volume. What the timeline's ◆ and its diamonds need for the selected audio
 * clip (keyframeEngine.js dispatches here), on shared/audioKeyframes.js. The
 * level itself is changed in the Audio panel; once the clip is keyframed, a
 * change there becomes a keyframe at the playhead (audioTimeline.js).
 *
 * Keyframe times count from the clip's start; the timeline speaks timeline
 * time — every time crosses that boundary here.
 */
import { appState } from '../state.js';
import { getTimelineTime } from '../timelineClock.js';
import { removeKeyframeEntry, moveKeyframeEntry, findKeyframeEntryNear, setKeyframeEntryEasing } from '../../../shared/keyframes.js';
import { keyframeVolumeNow, volumeAt } from '../../../shared/audioKeyframes.js';
import { soundEventDuration, getAudioTrackDuration } from '../../../shared/audioTimeline.js';
import * as audioTimeline from './audioTimeline.js';
import * as videoSound from './videoSound.js';

/**
 * The selected audio clip: { type: 'sound'|'audio'|'videosound', clip, update,
 * length, start } — a part of the video's own sound (V2.9.25) included.
 */
export function selectedAudioTarget() {
  const part = appState.selectedVideoSoundId ? videoSound.getSelectedVideoSound() : null;
  if (part) return { type: 'videosound', clip: part, update: videoSound.updateVideoSoundClip, length: part.end - part.start, start: part.start };
  const id = appState.selectedAudioClipId;
  if (!id) return null;
  const sound = audioTimeline.getSoundEvent(id);
  if (sound) return { type: 'sound', clip: sound, update: audioTimeline.updateSoundEvent, length: soundEventDuration(sound), start: sound.startTime };
  const track = audioTimeline.getAudioTrack(id);
  if (track) return { type: 'audio', clip: track, update: audioTimeline.updateAudioTrack, length: getAudioTrackDuration(track), start: track.startTime };
  return null;
}

/** Timeline time → seconds into the target's clip (its keyframes' own time). */
const local = (target, time) => time - target.start;

export function addOrUpdateAudioKeyframeAtPlayhead() {
  const target = selectedAudioTarget();
  if (!target) return;
  target.update(target.clip.id, { keyframes: keyframeVolumeNow(target.clip, local(target, getTimelineTime())) }, { recordHistory: true });
}

export function hasAudioKeyframeAtPlayhead() {
  const target = selectedAudioTarget();
  return !!target && !!findKeyframeEntryNear(target.clip.keyframes, local(target, getTimelineTime()));
}

export function currentAudioHasKeyframes() {
  return !!selectedAudioTarget()?.clip.keyframes?.length;
}

/** Only its level is keyframed; the timeline's position/scale fields have nothing to show for a sound. */
export function getCurrentAudioValue(property) {
  const target = selectedAudioTarget();
  return target && property === 'volume' ? volumeAt(target.clip, local(target, getTimelineTime())) : undefined;
}

export function setAudioValue(property, value) {
  const target = selectedAudioTarget();
  if (target && property === 'volume') target.update(target.clip.id, { volume: value }, { recordHistory: true });
}

export function getAudioKeyframeEntries() {
  const target = selectedAudioTarget();
  return (target?.clip.keyframes || []).map((k) => ({ ...k, t: k.t + target.start }));
}

export function getAudioKeyframeTimestamps() {
  return getAudioKeyframeEntries().map((k) => k.t).sort((a, b) => a - b);
}

export function deleteAudioKeyframeAt(time) {
  const target = selectedAudioTarget();
  if (!target) return;
  const next = removeKeyframeEntry(target.clip.keyframes, local(target, time));
  if (next !== target.clip.keyframes) target.update(target.clip.id, { keyframes: next }, { recordHistory: true });
}

/** The curve into the selected sound's volume keyframe at `time` (V2.9.41). */
export function setAudioKeyframeEasingAt(time, easing) {
  const target = selectedAudioTarget();
  if (!target) return;
  const next = setKeyframeEntryEasing(target.clip.keyframes, local(target, time), easing);
  if (next !== target.clip.keyframes) target.update(target.clip.id, { keyframes: next }, { recordHistory: true });
}

export function moveAudioKeyframeAt(oldTime, newTime) {
  const target = selectedAudioTarget();
  if (!target) return;
  const next = moveKeyframeEntry(target.clip.keyframes, local(target, oldTime), local(target, newTime));
  if (next !== target.clip.keyframes) target.update(target.clip.id, { keyframes: next }, { recordHistory: true });
}

/** Where its diamonds go on the timeline: its clip's span. */
export function audioClipSpan(id) {
  const part = videoSound.getVideoSoundClip(id);
  if (part) return { start: part.start, end: part.end };
  const sound = audioTimeline.getSoundEvent(id);
  if (sound) return { start: sound.startTime, end: sound.startTime + (soundEventDuration(sound) ?? 0) };
  const track = audioTimeline.getAudioTrack(id);
  if (track) return { start: track.startTime, end: track.startTime + (getAudioTrackDuration(track) ?? 0) };
  return null;
}
