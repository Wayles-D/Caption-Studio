/**
 * HOW MUCH OF AN OBJECT TO SEGMENT (V2.9.37), per tracked object: a part
 * (the default on a track longer than WHOLE_BY_DEFAULT_SECONDS — a talking
 * head needs its few seconds, not the whole video) or the whole track. A part's ends are pinned from the playhead with "Use
 * playhead"; until then it starts at the playhead and runs DEFAULT_PART
 * seconds. Kept for the session only: it is a choice about the next job,
 * not part of the project.
 */
import { create } from 'zustand';

/** How long a part runs when only its start is set, in seconds. */
export const DEFAULT_PART_SECONDS = 5;

/** A track this short is segmented whole unless a part is chosen: a part would be most of it anyway. */
export const WHOLE_BY_DEFAULT_SECONDS = 10;

export const useSegmentSpanStore = create((set) => ({
  byTrack: {}, // trackKey → { whole: boolean|null, start: number|null, end: number|null } (null: not chosen yet)
  patch: (trackKey, fields) => set((s) => ({
    byTrack: { ...s.byTrack, [trackKey]: { whole: null, start: null, end: null, ...s.byTrack[trackKey], ...fields } }
  }))
}));

/**
 * The part to segment for a track, worked out: { whole, start, end, error }.
 * An unset start is the playhead (inside the track); an unset end is
 * DEFAULT_PART_SECONDS later (inside the track). `error` is a plain-words
 * reason the part cannot be segmented, or null.
 */
export function resolveSegmentSpan(choice, track, playhead) {
  const c = choice || {};
  if (!track) return { whole: true, start: 0, end: 0, error: null };
  const whole = c.whole ?? (track.endTime - track.startTime <= WHOLE_BY_DEFAULT_SECONDS);
  const inside = (t) => Math.min(track.endTime, Math.max(track.startTime, t));
  const start = inside(c.start ?? playhead);
  const end = inside(c.end ?? start + DEFAULT_PART_SECONDS);
  let error = null;
  if (!whole) {
    if (end - start < 0.2) error = 'To has to be later than From. Set To further on, or press Use playhead after moving the playhead.';
  }
  return { whole, start, end, error };
}
