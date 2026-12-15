/**
 * THE OUTGOING SHOT OF A TRANSITION AT A CUT, in the editor (V2.9.35,
 * shared/cutEffects.js, docs/cut-transitions-plan.md).
 *
 * A transition shows two shots at once: the incoming one plays as always
 * (#preview-video, and the stand-in at the jump, cutPlayback.js) while the
 * outgoing one is drawn over it as a made-up scene. Its picture comes from
 * this module: one more <video> of the same file, the OUTGOING PLAYER —
 * muted, except through a transition whose sound CROSSFADES (V2.9.40): then
 * it is heard fading out as the incoming shot fades in (equal power, as the
 * export's acrossfade, backend/utils/editedSource.js).
 *
 *   - Ahead of a transition (while playing) it waits, paused and decoded, on
 *     the outgoing shot's first frame, so it is ready the moment the cut comes.
 *   - During the transition it plays on at the shot's own speed, nudged back
 *     only when it drifts; paused (scrubbing), it is seeked to the exact frame
 *     and the preview redraws when the frame lands.
 *   - It pauses once no transition has drawn it for a moment.
 *   - A project without transitions never gives it a file: nothing extra is decoded.
 *
 * The frame is handed over in the video's colour (Adjust and grade,
 * videoAdjustedCopy), as the speaker background always has been.
 */
import { getCutTransitions, getCutSoundCrossfades } from './cutEffects.js';
import { videoAdjustedCopy } from './videoAdjustDraw.js';
import { setCutSoundGain, videoSoundLevel, videoOutputLevel } from './audioEngine.js';
import { getTimelineTime } from '../timelineClock.js';

// How far a playing outgoing shot may drift before it is put back.
const MAX_DRIFT = 0.2;
// Paused: closer than this counts as on the frame.
const ON_FRAME = 0.02;
// Not drawn for this long (ms): paused.
const IDLE_MS = 300;
// How long before a transition the player gets ready on its first frame.
const PRIME_AHEAD = 1.5;

let video = null;
let usedAt = 0;
let primedFor = null; // the cut (timeline time) it waits on
let onFrameReady = null;

const main = () => document.getElementById('preview-video');

/** Called when the outgoing frame changes while paused (a seek landed): the preview redraws. */
export function setCutOutgoingListener(fn) {
  onFrameReady = fn;
}

function player() {
  if (!video) {
    video = document.createElement('video');
    video.id = 'preview-video-outgoing';
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.addEventListener('seeked', () => { if (onFrameReady) onFrameReady(); });
    video.addEventListener('loadeddata', () => { if (onFrameReady) onFrameReady(); });
    // Tests can find it (it is never shown).
    if (import.meta.env.DEV) window.__cutOutgoingPlayer = video;
  }
  // The same file as the video, and only while there is a transition to draw.
  const want = getCutTransitions().length ? (main()?.currentSrc || main()?.src || '') : '';
  if ((video.getAttribute('src') || '') !== want) {
    primedFor = null;
    if (want) video.src = want;
    else { video.removeAttribute('src'); video.load(); }
  }
  return want ? video : null;
}

/**
 * paintScene's frame for an outgoing shot at `sourceTime` (seconds in the
 * file), with how fast it plays (`speed`, 0 = held): the player brought
 * there — or null until it has a frame.
 */
export function getOutgoingFrame(sourceTime, speed) {
  const v = player();
  if (!v || !Number.isFinite(sourceTime)) return null;
  usedAt = performance.now();
  const playing = !!main() && !main().paused;
  const drift = Math.abs(v.currentTime - sourceTime);
  if (playing && speed > 0) {
    if (Math.abs(v.playbackRate - speed) > 1e-3) v.playbackRate = speed;
    if (v.paused) v.play().catch(() => {});
    if (drift > MAX_DRIFT && !v.seeking) v.currentTime = sourceTime;
  } else {
    if (!v.paused) v.pause();
    if (drift > ON_FRAME && !v.seeking) v.currentTime = sourceTime;
  }
  if (v.readyState < 2 || !(v.videoWidth > 0)) return null;
  return videoAdjustedCopy(v);
}

/**
 * Called on every preview frame: pauses the player once no transition drew
 * it lately, and — while playing — parks it on the next transition's first
 * outgoing frame shortly before that cut, so it starts without a stall.
 */
export function tickCutOutgoing(timelineTime, { stop = false } = {}) {
  crossfadeSound(stop ? null : timelineTime);
  if (!video) {
    if (stop || !getCutTransitions().length) return;
  }
  const v = player();
  if (!v) return;
  if (!v.paused && (stop || performance.now() - usedAt > IDLE_MS)) v.pause();
  if (stop || !Number.isFinite(timelineTime) || !main() || main().paused) return;
  const next = getCutTransitions().find((c) => c.at > timelineTime && c.at - timelineTime <= PRIME_AHEAD);
  if (!next || primedFor === next.at || !v.paused) return;
  primedFor = next.at;
  v.currentTime = next.outgoing.from;
}

let crossfading = false;

/**
 * A transition's sound crossfade, while playing through one: the incoming
 * shot's share (sin) on the video's own level, the outgoing player's (cos)
 * on its volume — both at the video's level, mute and part on the Video
 * sound lane. Anywhere else the incoming shot is heard alone.
 */
function crossfadeSound(timelineTime) {
  const playing = !!main() && !main().paused;
  const cf = playing && Number.isFinite(timelineTime)
    ? getCutSoundCrossfades().find((c) => timelineTime >= c.at && timelineTime < c.at + c.duration)
    : null;
  if (!cf || !video || !video.getAttribute('src')) {
    if (!crossfading) return;
    crossfading = false;
    setCutSoundGain(1);
    if (video) video.muted = true;
    return;
  }
  crossfading = true;
  const p = (timelineTime - cf.at) / cf.duration;
  setCutSoundGain(Math.sin(p * Math.PI / 2));
  const level = videoSoundLevel();
  video.muted = level.muted;
  video.volume = Math.min(1, level.volume) * Math.cos(p * Math.PI / 2);
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  // Tests read how the sound is shared out right now.
  window.__cutSoundCrossfade = () => ({
    t: getTimelineTime(),
    crossfading,
    outgoingMuted: video ? video.muted : true,
    outgoingVolume: video ? video.volume : 0,
    incomingVolume: videoOutputLevel()
  });
}
