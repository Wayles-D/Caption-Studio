/**
 * "SHOW ALL OF IT" (V2.9.142): a project just made of several videos opens with
 * the whole timeline in view, so every video and the joins between them are
 * seen, not only the first half minute of the first one. Asked for here, done
 * by timelinePanel.js when a video of that length is on the timeline.
 */
let wanted = null;
export const showWholeTimeline = (seconds) => { wanted = seconds; };
/** True once, for the length asked about. */
export function takeWholeTimeline(seconds) {
  if (wanted === null || Math.abs(wanted - seconds) > 0.25) return false;
  wanted = null;
  return true;
}
