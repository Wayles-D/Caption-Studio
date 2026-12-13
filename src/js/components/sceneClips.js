/**
 * SCENE VIDEOS in the editor (shared/scene.js): what a scene with a moving
 * background draws — a b-roll clip, or the talking head itself (blurred by
 * the shared paint code).
 *
 * A clip plays in a muted <video> of its own, kept in step with the
 * timeline: while the project plays it plays, nudged back only when it drifts;
 * while paused it is seeked to the exact frame, and the frame is redrawn
 * once it lands. A clip no scene is showing is paused. The exporter draws the
 * same frames (backend/utils/sceneFrames.js).
 *
 * A clip is uploaded once (the server re-encodes it — backend/utils/clipAssets.js)
 * and the server's file is kept on this device, so a reopened project plays
 * it without a download and can re-send it.
 */
import { clipUploadProblem } from '../../../shared/uploadLimits.js';
import { rememberClipFile, getSavedClipFile } from '../projectPersistence.js';
import { getPicturePlayer } from '../timelineClock.js';
import { videoAdjustedCopy } from './videoAdjustDraw.js';
import { getOutgoingFrame } from './cutOutgoing.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
// How far a playing clip may drift from the timeline before it is put back.
const MAX_DRIFT = 0.25;
// A clip not drawn for this long (ms) is paused.
const IDLE_MS = 400;

const players = new Map(); // assetId → { video, usedAt, ready }
let onFrameReady = null;

/** Called when a clip's frame changes while the project is paused (a seek landed) — the preview redraws. */
export function setSceneClipListener(fn) {
  onFrameReady = fn;
}

function playerFor(assetId) {
  let p = players.get(assetId);
  if (p) return p;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  p = { video, usedAt: 0, ready: false };
  players.set(assetId, p);
  const ready = () => { p.ready = true; if (onFrameReady) onFrameReady(); };
  video.addEventListener('loadeddata', ready);
  video.addEventListener('seeked', () => { if (onFrameReady) onFrameReady(); });
  // This device's saved copy first (a reopened project), else the server's.
  getSavedClipFile(assetId).then((blob) => {
    video.src = blob ? URL.createObjectURL(blob) : `${API_BASE_URL}/api/upload/clip/${encodeURIComponent(assetId)}`;
  });
  return p;
}

function previewVideo() {
  return document.getElementById('preview-video');
}

/**
 * paintScene's getVideoFrame for the editor: the talking head's own <video>
 * for 'speaker'; for a clip, its player brought to `clipTime` — or null
 * until it has a frame.
 */
export function getSceneVideoFrame(bg, clipTime) {
  // The outgoing shot of a transition at a cut (V2.9.35): its own player, at its own time.
  if (bg?.type === 'speaker' && bg.source) return getOutgoingFrame(clipTime, bg.source.speed);
  if (bg?.type === 'speaker') {
    // The player whose picture is on screen (the stand-in while a cut is
    // crossed) — in the video's colour (V2.9.27): the speaker IS the video.
    const v = getPicturePlayer();
    return v && v.readyState >= 2 ? videoAdjustedCopy(v) : null;
  }
  if (bg?.type !== 'clip' || !bg.assetId) return null;
  const p = playerFor(bg.assetId);
  p.usedAt = performance.now();
  const { video } = p;
  if (!p.ready) return null;
  const playing = !!previewVideo() && !previewVideo().paused;
  const drift = Math.abs(video.currentTime - clipTime);
  if (playing) {
    if (video.paused) video.play().catch(() => {});
    if (drift > MAX_DRIFT && !video.seeking) video.currentTime = clipTime;
  } else {
    if (!video.paused) video.pause();
    if (drift > 0.02 && !video.seeking) video.currentTime = clipTime;
  }
  return video;
}

/** Pauses every clip no scene has drawn lately (or every clip, when playback stops) — called on the preview's frame tick. */
export function pauseIdleSceneClips({ all = false } = {}) {
  const now = performance.now();
  players.forEach((p) => {
    if (!p.video.paused && (all || now - p.usedAt > IDLE_MS)) p.video.pause();
  });
}

/**
 * A clip brought into the project for a scene: checked here (never a
 * non-video or an oversized file to the server), uploaded, re-encoded by the
 * server, and the server's file kept on this device.
 * @returns {Promise<{assetId:string, width:number, height:number, duration:number, trimmed:boolean, name:string}>}
 */
export async function importClipAsset(file) {
  const problem = clipUploadProblem(file);
  if (problem) throw new Error(problem);
  const form = new FormData();
  form.append('clip', file);
  const res = await fetch(`${API_BASE_URL}/api/upload/clip`, { method: 'POST', body: form }).catch(() => null);
  if (!res) throw new Error('The clip could not be uploaded. Check your connection and try again.');
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload?.assetId) {
    // The server's message is written for people; anything else gets a plain one.
    throw new Error(typeof payload?.message === 'string' && payload.message ? payload.message : 'The clip could not be added just now. Please try again.');
  }
  // Keep the server's version: the one the export draws.
  const stored = await fetch(`${API_BASE_URL}/api/upload/clip/${encodeURIComponent(payload.assetId)}`).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
  if (stored) await rememberClipFile(payload.assetId, stored);
  return { assetId: payload.assetId, width: payload.width, height: payload.height, duration: payload.duration, trimmed: !!payload.trimmed, name: file.name };
}
