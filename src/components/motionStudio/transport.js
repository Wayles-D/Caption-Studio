/**
 * PLAYING ON THE MOTION STUDIO PAGE (V2.9.33): the video's own player, the
 * editor's playhead. Playing from outside the motion starts at its start;
 * with Loop on, reaching its end goes back to its start (however playing was
 * started: the button, or Space).
 */
import { useEffect, useSyncExternalStore } from 'react';
import { getTimelineTime, seekTimeline, getTimelineDuration } from '../../js/timelineClock.js';

export const FRAME = 1 / 30;

const video = () => document.getElementById('preview-video');

function subscribePlaying(cb) {
  ['play', 'pause', 'ended'].forEach((t) => document.addEventListener(t, cb, true));
  return () => ['play', 'pause', 'ended'].forEach((t) => document.removeEventListener(t, cb, true));
}
const playingNow = () => { const v = video(); return !!v && !v.paused && !v.ended; };

/** Whether the video is playing. */
export function useVideoPlaying() {
  return useSyncExternalStore(subscribePlaying, playingNow, () => false);
}

/** Play from the motion (its start, if the playhead is outside it), or pause. */
export function togglePlayback(layer, loop) {
  const v = video();
  if (!v) return;
  if (!v.paused) { v.pause(); return; }
  const now = getTimelineTime();
  if (layer && (now < layer.start - 1e-3 || (loop && now >= layer.end - FRAME))) seekTimeline(layer.start);
  v.play().catch(() => {});
}

/** A frame back or forward (the video pauses). */
export function stepFrames(n) {
  const v = video();
  if (!v) return;
  v.pause();
  seekTimeline(Math.max(0, Math.min(getTimelineDuration(), getTimelineTime() + n * FRAME)));
}

/**
 * While the page is open and Loop is on, playing past the motion's end
 * jumps back to its start: a frame watcher, started and stopped with the
 * video, because nothing else knows when the end is reached.
 */
export function useLoopMotion(layer, loop) {
  const start = layer?.start;
  const end = layer?.end;
  useEffect(() => {
    if (!loop || start == null) return undefined;
    let raf = 0;
    const tick = () => {
      if (playingNow()) {
        const t = getTimelineTime();
        if (t >= end - 1e-3 || t < start - 0.25) seekTimeline(start);
        raf = requestAnimationFrame(tick);
      } else raf = 0;
    };
    const onPlay = () => { if (!raf) raf = requestAnimationFrame(tick); };
    document.addEventListener('play', onPlay, true);
    if (playingNow()) onPlay();
    return () => { document.removeEventListener('play', onPlay, true); cancelAnimationFrame(raf); };
  }, [loop, start, end]);
}
