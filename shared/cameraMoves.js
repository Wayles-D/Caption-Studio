/**
 * CAMERA MOVES (V2.9.46): the talking head reframed by what is said, the way
 * edited reels do it by hand:
 *
 *   punch   the shot jumps closer as a caption with a keyword starts, holds
 *           while it is said, then jumps back
 *   settle  a new thought opens close and slowly eases out to the full shot
 *   drift   the shot creeps closer while a sentence is said, then resets
 *
 * Nothing is stored but the choice (`cameraMove`, `cameraStrength`): the zooms
 * are worked out from the captions, so moving, cutting or retiming one moves
 * its zoom. They ride on the video transform as `cameraZooms`, in TIMELINE
 * time, as zoom punches at cuts do (shared/cutEffects.js), multiplying the
 * video's own scale; the preview and the exporter read them through the one
 * resolver (shared/videoTransform.js).
 */
import { applyEasing } from './motion/easing.js';
import { sourceToTimeline } from './timelineMap.js';

export const CAMERA_MOVES = [
  { id: 'none', label: 'None', description: 'The video stays as it is framed.' },
  { id: 'punch', label: 'Punch in', description: 'Jumps closer on captions with a keyword, then back.' },
  { id: 'settle', label: 'Settle', description: 'Each new thought opens close and eases out.' },
  { id: 'drift', label: 'Slow push', description: 'Creeps closer through each sentence.' }
];
export const CAMERA_STRENGTHS = [
  { id: 'subtle', label: 'Subtle' },
  { id: 'medium', label: 'Medium' },
  { id: 'strong', label: 'Strong' }
];
/** How much closer, by move and strength. */
const AMOUNT = {
  punch: { subtle: 0.1, medium: 0.18, strong: 0.28 },
  settle: { subtle: 0.08, medium: 0.14, strong: 0.22 },
  drift: { subtle: 0.04, medium: 0.08, strong: 0.13 }
};
const PUNCH = { min: 0.9, max: 3, rest: 1.2 };
const SETTLE = { length: 1.8, every: 4 };
const DRIFT = { min: 1, max: 7 };
/** A pause this long starts a new thought even without a full stop. */
const THOUGHT_PAUSE = 0.6;
/** Shorter than this, a move is only a twitch. */
const SHORTEST = 0.3;

export const isCameraMove = (id) => Object.hasOwn(AMOUNT, id);

const textOf = (w) => String(w?.word ?? w?.text ?? '').trim();
const endsSentence = (w) => /[.!?…]["'”’)]*$/.test(textOf(w));

/** Captions gathered into sentences: [{ start, end }] in source time. */
function sentencesOf(phrases) {
  const out = [];
  let previous = null;
  phrases.forEach((phrase) => {
    const first = phrase.words[0];
    const last = phrase.words[phrase.words.length - 1];
    if (!previous || endsSentence(previous) || first.start - previous.end > THOUGHT_PAUSE) out.push({ start: phrase.start, end: phrase.end });
    else out[out.length - 1].end = phrase.end;
    previous = last;
  });
  return out;
}

/**
 * The zooms a project's captions make: [{ type, start, end, amount }] on the
 * timeline, in order, never overlapping. `segments` is the edit list
 * (shared/timelineMap.js), or null for an uncut video; `duration` the
 * timeline's length, when known.
 */
export function cameraZooms(phrases, params, segments = null, duration = Infinity) {
  const type = params?.cameraMove;
  if (!isCameraMove(type)) return [];
  const amount = AMOUNT[type][params.cameraStrength] ?? AMOUNT[type].medium;
  const at = (s) => (segments ? sourceToTimeline(segments, s) : s);
  const spoken = (phrases || [])
    .filter((p) => Number.isFinite(p?.start) && p.end > p.start && p.words?.length)
    .sort((a, b) => a.start - b.start);
  const spans = (type === 'punch' ? spoken.filter((p) => p.words.some((w) => w.isKeyword)) : sentencesOf(spoken))
    .map((s) => {
      const start = at(s.start);
      if (start == null) return null; // cut away
      // An end that was cut away (or moved elsewhere) keeps its length instead.
      // (Asked a hair early, so an end exactly on a cut belongs to its own piece.)
      const mapped = at(s.end - 1e-3);
      return { start, end: mapped != null && mapped > start ? mapped + 1e-3 : start + (s.end - s.start) };
    })
    .filter(Boolean)
    .sort((a, b) => a.start - b.start);

  const out = [];
  spans.forEach((span) => {
    const last = out[out.length - 1];
    let { start, end } = span;
    if (type === 'punch') {
      if (last && start < last.end + PUNCH.rest) return;
      end = Math.min(Math.max(end, start + PUNCH.min), start + PUNCH.max);
    } else if (type === 'settle') {
      if (last && start < last.start + SETTLE.every) return;
      end = start + SETTLE.length;
    } else {
      if (last && start < last.end) start = last.end;
      if (end - start < DRIFT.min) return;
      end = Math.min(end, start + DRIFT.max);
    }
    end = Math.min(end, duration);
    if (end - start >= SHORTEST) out.push({ type, start, end, amount });
  });
  return out;
}

/** The video transform carrying `zooms`; the same object when there are none. */
export function withCameraMoves(videoTransform, zooms) {
  return zooms?.length ? { ...(videoTransform || {}), cameraZooms: zooms } : videoTransform;
}

/** How much the camera moves scale the video at `time` (1 = not at all). */
export function cameraScaleAt(zooms, time) {
  const z = (zooms || []).find((s) => time >= s.start && time < s.end);
  if (!z) return 1;
  const p = (time - z.start) / (z.end - z.start);
  if (z.type === 'settle') return 1 + z.amount * (1 - applyEasing(p, 'ease-out'));
  if (z.type === 'drift') return 1 + z.amount * p;
  return 1 + z.amount;
}

const SETTLE_STEPS = 12;
/**
 * The instants an exporter that joins samples with straight lines needs: a
 * hair before and at each jump, and points along the eased curve. Few on
 * purpose, a long video has many zooms.
 */
export function cameraSampleTimes(zooms) {
  return (zooms || []).flatMap((z) => {
    const inside = z.type === 'settle'
      ? Array.from({ length: SETTLE_STEPS - 1 }, (_, i) => z.start + ((z.end - z.start) * (i + 1)) / SETTLE_STEPS)
      : [];
    return [Math.max(0, z.start - 0.001), z.start, ...inside, z.end - 0.001, z.end];
  });
}
