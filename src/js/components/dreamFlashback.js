/**
 * DREAM / FLASHBACK (V2.9.61): picture and sound changed together over one
 * stretch of the video, in ONE Undo. The picture eases into a memory look
 * (black and white, or soft and faded) and back out; the video's own sound
 * eases into muffled and back out over the same time.
 *
 * Nothing new underneath, so everything it sets stays editable by hand:
 *   - the picture: four colour keyframes on the video (V2.9.60,
 *     shared/gradeTimeline.js): as it was at the start, the look a moment
 *     later, the look until a moment before the end, as it was at the end;
 *   - the sound: the video's sound is split at the stretch's edges
 *     (shared/videoSound.js) and the parts inside get tone keyframes
 *     (shared/soundTone.js), muffle and treble easing in and out.
 */
import { appState, updateState, asOneUndo } from '../state.js';
import { normalizeGrade } from '../../../shared/grade.js';
import { upsertKeyframeEntry } from '../../../shared/keyframes.js';
import { GRADE_PROPERTY, gradeParamsAt, gradeKeysOf } from '../../../shared/gradeTimeline.js';
import { getPictureSegments, getTimelineDuration } from '../timelineClock.js';
import { toneAt } from '../../../shared/soundTone.js';
import * as videoSound from './videoSound.js';

/** The two memory looks. */
export const DREAM_LOOKS = [
  { id: 'mono', label: 'Black and white', grade: { basic: { saturation: -100, contrast: 15, exposure: 4 } } },
  { id: 'faded', label: 'Soft and faded', grade: { basic: { saturation: -45, contrast: -35, exposure: 8, temperature: 22, blacks: 25 } } }
];
/** How the voice sounds inside: muffled, the top end softer. */
export const DREAM_TONE = { muffle: 70, treble: -40 };
const EASE = 'ease-in-out';
const MIN_SPAN = 0.4;

/** How long it takes to ease in (and out): half a second, less on a short stretch. */
export const dreamRampSeconds = (span) => Math.min(0.5, span / 4);

/**
 * The stretch: the selected piece of the picture when there is one, else
 * `seconds` from the playhead (kept inside the video). null when too short.
 */
export function dreamSpan(playhead, seconds) {
  const id = appState.selectedVideoSegmentId;
  const piece = id ? (getPictureSegments() || []).find((s) => s.id === id && !s.blank) : null;
  if (piece && (getPictureSegments() || []).length > 1) return { start: piece.timelineStart, end: piece.timelineEnd, piece: true };
  const length = getTimelineDuration();
  const start = Math.max(0, Math.min(playhead, length - MIN_SPAN));
  const end = Math.min(length, start + seconds);
  return end - start >= MIN_SPAN ? { start, end, piece: false } : null;
}

/** The picture's keyframes with the dream look over [start, end]. */
function pictureKeyframes(vt, start, end, look) {
  const ramp = dreamRampSeconds(end - start);
  const before = gradeParamsAt(vt, start);
  const after = gradeParamsAt(vt, end);
  const dream = normalizeGrade(look.grade);
  // Colour keyframes already inside the stretch give way (their other values stay).
  let keyframes = (vt.keyframes || [])
    .map((k) => {
      if (!k?.values?.[GRADE_PROPERTY] || k.t < start - 1e-3 || k.t > end + 1e-3) return k;
      const values = { ...k.values };
      delete values[GRADE_PROPERTY];
      return Object.keys(values).length ? { ...k, values } : null;
    })
    .filter(Boolean);
  [[start, before], [start + ramp, dream], [end - ramp, dream], [end, after]].forEach(([t, grade]) => {
    keyframes = upsertKeyframeEntry(keyframes, t, { [GRADE_PROPERTY]: grade }, EASE);
  });
  return keyframes;
}

/** The muffle and treble wanted at timeline time t (0 outside, eased in and out). */
function dreamToneAt(t, start, end) {
  const ramp = dreamRampSeconds(end - start);
  const k = t <= start || t >= end ? 0 : t < start + ramp ? (t - start) / ramp : t > end - ramp ? (end - t) / ramp : 1;
  return k;
}

/** The video's sound split at the stretch's edges, and the parts inside muffled with tone keyframes. */
function muffleVoice(start, end) {
  videoSound.splitVideoSoundAtTime(start);
  videoSound.splitVideoSoundAtTime(end);
  const ramp = dreamRampSeconds(end - start);
  const marks = [start, start + ramp, end - ramp, end];
  videoSound.getVideoSoundClips()
    .filter((c) => c.start >= start - 1e-3 && c.end <= end + 1e-3)
    .forEach((part) => {
      const times = [...new Set([part.start, part.end, ...marks.filter((t) => t > part.start && t < part.end)])].sort((a, b) => a - b);
      let keyframes = part.keyframes || [];
      times.forEach((t) => {
        const local = t - part.start;
        const k = dreamToneAt(t, start, end);
        const was = toneAt(part, local);
        keyframes = upsertKeyframeEntry(keyframes, local, {
          muffle: Math.round(was.muffle + (DREAM_TONE.muffle - was.muffle) * k),
          treble: Math.round(was.treble + (DREAM_TONE.treble - was.treble) * k)
        }, EASE);
      });
      videoSound.updateVideoSoundClip(part.id, { keyframes });
    });
}

/**
 * Puts a dream / flashback on [start, end]: the picture's look and the voice
 * together, one Undo. Returns what to tell the person, or null when nothing
 * was done.
 */
export function addDreamFlashback({ start, end, lookId = 'mono' }) {
  const look = DREAM_LOOKS.find((l) => l.id === lookId) || DREAM_LOOKS[0];
  if (!(end - start >= MIN_SPAN)) return null;
  asOneUndo(() => {
    const vt = appState.videoTransform || {};
    updateState({ videoTransform: { ...vt, keyframes: pictureKeyframes(vt, start, end, look) } });
    muffleVoice(start, end);
  });
  // A part coloured on its own keeps its colour over the dream look.
  const own = Object.keys((appState.videoTransform || {}).gradeParts || {});
  const covered = (getPictureSegments() || []).filter((s) => own.includes(s.id) && s.timelineStart < end && s.timelineEnd > start);
  return { start, end, look: look.label, keptOwnColour: covered.length, keys: gradeKeysOf(appState.videoTransform).length };
}
