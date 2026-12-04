/**
 * THE PICTURE ON ITS OWN, in the editor (V2.9.24). The main player
 * (#preview-video) follows the SOUND's list — it is the clock and the voice,
 * and everything about the speech reads it. Once the picture has been cut on
 * its own (appState.pictureEdits — a piece moved, or deleted and left as a
 * gap), what it shows can differ from what the voice is saying:
 *
 *  - where the picture is ANOTHER moment of the footage (a moved piece), a
 *    second, muted player (#preview-video-picture) shows it over the main
 *    one, kept on that moment as the timeline plays;
 *  - where the picture is a GAP, the frame is black (#state-video.is-picture-blank)
 *    — a scene laid there covers it, as in the export.
 *
 * Where the two lists agree the main player shows the picture as it always
 * has, so a project whose picture follows its sound never touches this.
 * The exporter cuts the frames from the same list (graphicsExport.js).
 */
import { appState, subscribe } from './state.js';
import {
  getTimelineTime, getTimelineRate, getPictureSegments, isPictureLinked, isPictureBlankAt, pictureDiffersAt, getVisiblePlayer
} from './timelineClock.js';
import { timelineToSource } from '../../shared/timelineMap.js';

// How far the picture player may drift from its moment while playing before it is put back.
const MAX_DRIFT = 0.12;

const main = () => document.getElementById('preview-video');
const picture = () => document.getElementById('preview-video-picture');
const stage = () => document.getElementById('state-video');

let raf = 0;
let shown = false;
let blank = false;

function setShown(next) {
  if (next === shown) return;
  shown = next;
  picture()?.classList.toggle('is-showing', next);
}

function setBlank(next) {
  if (next === blank) return;
  blank = next;
  stage()?.classList.toggle('is-picture-blank', next);
}

/** One step: what the picture is at the playhead, and the picture player brought to it. */
function step() {
  raf = 0;
  const p = picture();
  const v = main();
  if (!p || !v) return;
  if (isPictureLinked()) {
    setShown(false);
    setBlank(false);
    if (!p.paused) p.pause();
    return;
  }
  const t = getTimelineTime();
  setBlank(isPictureBlankAt(t));
  if (!pictureDiffersAt(t)) {
    setShown(false);
    if (!p.paused) p.pause();
    schedule();
    return;
  }
  // The same file as the main player; its look (placement, corners) mirrored.
  const src = v.currentSrc || v.src;
  if (src && p.getAttribute('src') !== src) p.src = src;
  const look = getVisiblePlayer()?.style.cssText || v.style.cssText;
  if (p.style.cssText !== look) p.style.cssText = look;
  const { segment, source } = timelineToSource(getPictureSegments(), t);
  const playing = !v.paused;
  const rate = Math.max(0.0625, Math.min(16, getTimelineRate() * (segment?.speed || 1)));
  if (Math.abs(p.playbackRate - rate) > 1e-3) p.playbackRate = rate;
  const drift = Math.abs(p.currentTime - source);
  if (playing) {
    if (!p.seeking && drift > MAX_DRIFT) p.currentTime = source + 0.05 * rate;
    if (p.paused) p.play().catch(() => {});
  } else {
    if (!p.paused) p.pause();
    if (!p.seeking && drift > 0.01) p.currentTime = source;
  }
  // Shown once it has a frame of its own to show (until then the main player's frame stays up).
  setShown(p.readyState >= 2);
  schedule();
}

function schedule() {
  if (!raf) raf = requestAnimationFrame(step);
}

let started = false;
export function initPictureLayer() {
  if (started) return;
  started = true;
  const p = picture();
  if (p) {
    p.muted = true;
    // A landed seek on a paused picture is what the frame shows: draw it.
    p.addEventListener('seeked', schedule);
  }
  ['pictureEdits', 'videoEdits'].forEach((key) => subscribe(key, schedule));
  const v = main();
  if (v) ['play', 'pause', 'seeked', 'timeupdate', 'ratechange'].forEach((type) => v.addEventListener(type, schedule));
  schedule();
}

/** For tests: what the picture layer is doing. */
export function pictureLayerState() {
  return { linked: appState.pictureEdits == null, shown, blank, time: picture()?.currentTime ?? null };
}
