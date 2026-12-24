/**
 * THE VIDEO'S SOUND AS CLIPS (V2.9.25) — the voice on its own lane under the
 * video strip, cut into parts that each have their own level, volume
 * keyframes, fades and mute, like an imported audio clip.
 *
 * WHAT IS WHERE. The voice's TIMING is the sound's edit list (videoEdits,
 * shared/timelineMap.js): words, captions and word sounds follow it, and only
 * edits about the speech (pauses, ripple deletes, speed) change it. These
 * clips are a LEVEL over it, in TIMELINE time: they tile the timeline from 0
 * to its end, so splitting one or silencing one never moves the voice.
 * Nothing stored (null or []) is one clip over the whole timeline at full
 * level — every project made before, unchanged.
 *
 * A clip: { id, start, end, volume (0–2, 1 = as recorded), keyframes?
 * ([{t, volume, e?}], t = seconds from the clip's start, shared/audioKeyframes.js),
 * fadeIn, fadeOut (seconds), muted }.
 *
 * The preview sets the video's level from videoSoundGainAt every frame
 * (src/js/components/audioEngine.js); the export applies videoSoundExpression
 * to the video's sound (backend/utils/audioMixFilter.js) — the same curve.
 */
import { volumeAt, volumeExpression, hasVolumeKeyframes, shiftAudioKeyframesForNewStart } from './audioKeyframes.js';
import { normalizeKeyframeList } from './keyframes.js';
import { toneField, clipHasTone } from './soundTone.js';

export const VIDEO_SOUND_MAX_VOLUME = 2;
export const VIDEO_SOUND_MAX_FADE = 5;
const MIN_CLIP = 0.05;

const finite = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

let seq = 0;
function newId() {
  seq = (seq + 1) % 1e6;
  return `vs_${Date.now().toString(36)}${seq.toString(36)}`;
}

/** One clip made safe (its span is checked by normalizeVideoSound). */
export function normalizeVideoSoundClip(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const keyframes = Array.isArray(c.keyframes) ? normalizeKeyframeList(c.keyframes).list : null;
  return {
    id: typeof c.id === 'string' && c.id ? c.id : newId(),
    start: Math.max(0, finite(c.start, 0)),
    end: Math.max(0, finite(c.end, 0)),
    volume: clamp(finite(c.volume, 1), 0, VIDEO_SOUND_MAX_VOLUME),
    ...(keyframes && keyframes.length ? { keyframes } : {}),
    ...toneField(c.tone),
    fadeIn: clamp(finite(c.fadeIn, 0), 0, VIDEO_SOUND_MAX_FADE),
    fadeOut: clamp(finite(c.fadeOut, 0), 0, VIDEO_SOUND_MAX_FADE),
    muted: c.muted === true
  };
}

const defaultClip = (start, end, id) => normalizeVideoSoundClip({ id, start, end });

/**
 * The clips over a timeline \`duration\` seconds long: in order, no overlaps,
 * no gaps (a gap is a plain clip at full level), the last one reaching the
 * end. Nothing stored: one clip, the whole timeline.
 */
export function normalizeVideoSound(raw, duration) {
  const length = Math.max(0, finite(duration, 0));
  const list = (Array.isArray(raw) ? raw : []).map(normalizeVideoSoundClip).sort((a, b) => a.start - b.start);
  const out = [];
  let at = 0;
  for (const clip of list) {
    if (at >= length - 1e-6) break;
    const start = Math.max(at, clip.start);
    const end = Math.min(length, clip.end);
    if (end - start < MIN_CLIP) continue;
    if (start - at >= MIN_CLIP) out.push(defaultClip(at, start, `vs_gap_${Math.round(at * 1000)}`));
    out.push({ ...clip, start: out.length || start > at ? start : 0, end });
    at = end;
  }
  if (length - at >= MIN_CLIP || !out.length) out.push(defaultClip(at, length, out.length ? `vs_gap_${Math.round(at * 1000)}` : 'vs_whole'));
  else if (out.length) out[out.length - 1] = { ...out[out.length - 1], end: length };
  return out;
}

const isDefaultClip = (c) => !c.muted && Math.abs(c.volume - 1) < 1e-6 && !hasVolumeKeyframes(c) && !(c.fadeIn > 0) && !(c.fadeOut > 0) && !clipHasTone(c);

/** Whether the clips change nothing (every part at full level, no fades, none silenced). */
export function isDefaultVideoSound(clips) {
  return !Array.isArray(clips) || clips.every((c) => isDefaultClip(normalizeVideoSoundClip(c)));
}

/** The clip at timeline time \`t\`. */
export function videoSoundClipAt(clips, t) {
  return (clips || []).find((c) => t >= c.start && t < c.end) || (clips?.length && t >= clips[clips.length - 1].end ? clips[clips.length - 1] : null);
}

/** The level the video's sound plays at, at timeline time \`t\` (0 = silent, 1 = as recorded, up to 2). */
export function videoSoundGainAt(clips, t) {
  const clip = videoSoundClipAt(clips, t);
  if (!clip) return 1;
  if (clip.muted) return 0;
  const local = t - clip.start;
  const length = clip.end - clip.start;
  let gain = volumeAt(clip, local);
  if (clip.fadeIn > 0) gain *= clamp(local / clip.fadeIn, 0, 1);
  if (clip.fadeOut > 0) gain *= clamp((length - local) / clip.fadeOut, 0, 1);
  return gain;
}

const n = (v) => Number(v).toFixed(5);

/**
 * The same level for ffmpeg's \`volume\` filter (eval=frame, \`t\` = timeline
 * seconds): one gated term per clip, so it never nests however many there are.
 */
export function videoSoundExpression(clips) {
  return (clips || []).map((c) => {
    const s = n(c.start);
    const e = n(c.end);
    const gate = `gte(t,${s})*lt(t,${e})`;
    if (c.muted) return null;
    // Its curve in its own seconds, moved onto the timeline.
    const curve = volumeExpression(c);
    const level = curve ? `(${curve.replace(/\bt\b/g, `(t-${s})`)})` : n(c.volume);
    const fadeIn = c.fadeIn > 0 ? `*min(1,max(0,(t-${s})/${n(c.fadeIn)}))` : '';
    const fadeOut = c.fadeOut > 0 ? `*min(1,max(0,(${e}-t)/${n(c.fadeOut)}))` : '';
    return `${gate}*${level}${fadeIn}${fadeOut}`;
  }).filter(Boolean).join('+') || '0';
}

/** SPLIT the clip under timeline time \`t\` in two: the halves keep their outer fades, the right its keyframes in place. */
export function splitVideoSoundAt(clips, t) {
  const index = (clips || []).findIndex((c) => t > c.start + MIN_CLIP && t < c.end - MIN_CLIP);
  if (index === -1) return null;
  const clip = clips[index];
  const left = { ...clip, end: t, fadeOut: 0 };
  const right = { ...clip, id: newId(), start: t, fadeIn: 0, ...shiftAudioKeyframesForNewStart(clip, t - clip.start) };
  const next = clips.slice();
  next.splice(index, 1, left, right);
  return { clips: next, leftId: clip.id, rightId: right.id };
}
