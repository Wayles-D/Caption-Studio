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
const zero = () => 0;
// Rounded, so a still playhead is one value (useSyncExternalStore compares snapshots).
// A coarser `step` re-renders less often WHILE PLAYING (a heavy panel: 0.2 = five times a
// second); paused, every seek is exact.
const snapshots = new Map();
const playing = () => { const v = document.getElementById('preview-video'); return !!v && !v.paused && !v.ended; };
const snapshotFor = (step) => {
  if (!snapshots.has(step)) {
    snapshots.set(step, () => {
      const t = getTimelineTime();
      return step > 0.01 && playing() ? Math.round(t / step) * step : Math.round(t * 100) / 100;
    });
  }
  return snapshots.get(step);
};

export function usePlayheadTime(enabled = true, step = 0.01) {
  return useSyncExternalStore(enabled ? subscribe : noSubscribe, enabled ? snapshotFor(step) : zero);
}
