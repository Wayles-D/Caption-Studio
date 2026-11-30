/**
 * THE PLAYHEAD, for React (V2.9.0): the timeline time, re-read as the video
 * plays, seeks or is scrubbed — for panels that show a keyframed value as it
 * is at the playhead. Off (`enabled` false) it never re-renders, so a panel
 * pays for it only while what it shows is animated.
 */
import { useSyncExternalStore } from 'react';
import { getTimelineTime, onTimelineSeek } from '../js/timelineClock.js';

const EVENTS = ['timeupdate', 'seeked', 'seeking', 'play', 'pause'];

function subscribe(cb) {
  // The editor's players (the cut stand-in included) are <video> elements:
  // their events are caught on the way down, wherever they are.
  EVENTS.forEach((type) => document.addEventListener(type, cb, true));
  const stop = onTimelineSeek(cb);
  // timeupdate fires only a few times a second; while playing, follow every frame.
  let raf = 0;
  const tick = () => { cb(); raf = requestAnimationFrame(tick); };
  const onPlay = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); };
  const onStop = () => cancelAnimationFrame(raf);
  document.addEventListener('play', onPlay, true);
  document.addEventListener('pause', onStop, true);
  document.addEventListener('ended', onStop, true);
  return () => {
    EVENTS.forEach((type) => document.removeEventListener(type, cb, true));
    if (typeof stop === 'function') stop();
    cancelAnimationFrame(raf);
    document.removeEventListener('play', onPlay, true);
    document.removeEventListener('pause', onStop, true);
    document.removeEventListener('ended', onStop, true);
  };
}
const noSubscribe = () => () => {};
// Rounded, so a still playhead is one value (useSyncExternalStore compares snapshots).
const snapshot = () => Math.round(getTimelineTime() * 100) / 100;

export function usePlayheadTime(enabled = true) {
  return useSyncExternalStore(enabled ? subscribe : noSubscribe, enabled ? snapshot : () => 0);
}
