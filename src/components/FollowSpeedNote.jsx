/**
 * How long the last cut-out took, in plain words (V2.9.81), shown under the
 * control that ran it. It is how a person can tell, on their own phone or
 * computer, what a second of following costs there, and whether the
 * graphics chip was used, without opening any developer tools.
 *
 * The timings come from tamSegmentation.js (runSpan) through useFollowStore.
 */
import { useFollowStore } from '../store/followStore.js';
import { HINT } from './LayerInspectorControls.jsx';

/** 45s, 1 min 33s, 12 min. */
export function plainDuration(sec) {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${Math.max(1, s)}s`;
  const m = Math.floor(s / 60);
  if (m >= 10) return `${Math.round(s / 60)} min`;
  return s % 60 ? `${m} min ${s % 60}s` : `${m} min`;
}

/** The running job's line: "3 of 12 — about 1 min 20s left". */
export function progressText(job) {
  const counts = job.total ? `${job.done} of ${job.total}` : 'starting';
  const left = job.secondsLeft != null && job.done > 0 ? ` — about ${plainDuration(job.secondsLeft)} left` : '';
  return `${counts}${left}`;
}

/** "Done in 1 min 33s: 7 frames, about 13s each, using this device's graphics chip." */
export function speedText(speed) {
  const each = speed.frames ? speed.seconds / speed.frames : 0;
  const chip = speed.chip === 'gpu'
    ? 'using this device’s graphics chip'
    : 'on this device’s processor (its graphics chip could not be used, so it is slower)';
  return `Done in ${plainDuration(speed.seconds)}: ${speed.frames} frame${speed.frames === 1 ? '' : 's'}, about ${plainDuration(each)} each, ${chip}.`;
}

export function FollowSpeedNote({ ownerId, id }) {
  const speed = useFollowStore((s) => (s.speed?.ownerId === ownerId ? s.speed : null));
  if (!speed || !speed.frames) return null;
  return <p className={HINT} id={id}>{speedText(speed)}</p>;
}
