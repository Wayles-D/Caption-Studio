/**
 * SELECT ONCE, AND IT FOLLOWS — the video segmenter (EdgeTAM, tamWorker.js)
 * run over a span of the timeline, stored as an ordinary segmentation.
 *
 * The point of this module is what it does NOT introduce. A finished job is a
 * normal track in appState.objectTracks and a normal segmentation record in
 * appState.objectSegmentations — the same two objects the still-image pipeline
 * produces. Occlusion, subject isolation, object effects, the preview overlay
 * and the exporter all read those and only those, so none of them know or care
 * which engine made the masks. Measured on segment.mp4 against the true
 * pixels, this engine's masks: mean IoU 0.929 vs the old pipeline's 0.884,
 * worst spill on the wrong person 4.4% vs 11.3% — from ONE box, with no
 * tracker, no keyframe grid and no morph between distant snapshots.
 *
 * Three wires carry the compatibility, each load-bearing:
 *
 *  - The TRACK is synthesised from the masks themselves: each frame's sample
 *    box is the mask's own bounds. It is stamped by buildTrack and keyed by
 *    trackCacheKey over a synthetic detection id, because consumers VERIFY
 *    that (occlusion's getOcclusionTrack calls isTrackValidFor, which
 *    recomputes the key). An invented key would be rejected there.
 *
 *  - The RECORD is built under the SAME config the lookups recompute their
 *    keys with (getSegmentationConfig) — stored under any other config it
 *    simply would not be found. The config's `step` therefore describes the
 *    old engine's grid, not this one's sampling; `engine`/`engineFps` carry
 *    the truth, and ride outside the key on purpose.
 *
 *  - The span is SPARSE on purpose: frames cost ~2.6s each on weak integrated
 *    graphics (Gate 0), so this runs where a layer actually sits behind the
 *    subject — a few seconds — never a whole clip.
 *
 * WHERE, NOT EVERYWHERE (the occlusion workflow, as in Resolve): an effect
 * lives exactly as long as the layer it hides. The person is picked right
 * from the layer's own panel (startPickingBehind — no trip to the Objects
 * panel, no whole-video track/segment), followed over the layer's time only,
 * and when the layer is later stretched or moved the effect follows it
 * (initFollowAlongLayers): only the NEW seconds are processed, grown outward
 * from the last good mask. A moment where the model loses its nerve (under
 * HOLD_GAP_SECONDS) keeps the last good mask instead of dropping it, so a
 * still talking head never has the layer pop to the front for a frame.
 */
import { appState, updateState, subscribe } from '../state.js';
import { buildTrack, trackCacheKey, DEFAULT_TRACK_CONFIG } from '../../../shared/objects/tracking.js';
import { MANUAL_CLASS } from '../../../shared/objects/templateMatch.js';
import { buildSegmentation, gridFor, maskLevel } from '../../../shared/objects/segmentation.js';
import { getSegmentationConfig, storeSegmentationResult, getMaskAt, loadMaskRows } from './objectSegmentation.js';
import { getCacheKey, getDetectionSource, getSelectedObject, setObjectsMode, detectCurrentFrame, detectFrame } from './objectDetection.js';
import { visibleDetections } from '../../../shared/objects/detections.js';
import {
  footageRanges, followedRanges, missingRanges, followTimes, followGaps, nearestIn, joinRanges, speakerIn
} from '../../../shared/objects/follow.js';
import { setLayerBehind, addOcclusion, occlusionForLayer, getOcclusions, updateOcclusion, lastBehindPerson } from './occlusion.js';
import { getLayerStack } from './layerStack.js';
import { useFollowStore } from '../../store/followStore.js';
import { getTimelineTime, sourceTimeAt, pictureSourceAt, isPictureBlankAt, getPictureSegments, timelineSpanAt } from '../timelineClock.js';
import { isModelGpuOff, rememberModelGpuOff } from '../objects/gpuPreference.js';
import { matteFrame, releaseMattePool } from '../objects/mattePool.js';

/** The encoder's input square (tamWorker.js resizes every frame to this). */
const INPUT = 1024;
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];
/** Below this, the model is saying "I no longer see the object": the keyframe is stored hidden. */
const MIN_OBJECT_SCORE = 0;
/** Frames per second followed. Six is ample for occlusion (the reader morphs between frames) and keeps a 5s effect around a minute on weak graphics. */
export const FOLLOW_FPS = 6;

/**
 * THE FINE EDGE (V2.9.3) — every followed frame is also MATTED
 * (mattePool.js): the frame itself, at up to MATTE_SCALE times EdgeTAM's
 * grid (never past the video's own pixels), worked out in a band round the
 * outline — hair, ears and fingers kept, no halo. The record stores that fine
 * alpha (its grid is the fine one) and says so (config.matte), so the reader
 * cross-fades between frames instead of morphing a hard outline.
 */
const MATTE_SCALE = 3;

/** The fine grid for a span: EdgeTAM's grid scaled up to the video's own detail around the object. */
function matteGridFor(grid, box, margin, video) {
  const nativeLong = Math.max(box.width * (1 + 2 * margin) * (video.videoWidth || 0), box.height * (1 + 2 * margin) * (video.videoHeight || 0));
  const k = Math.max(1, Math.min(MATTE_SCALE, nativeLong / Math.max(grid.width, grid.height)));
  return { width: Math.round(grid.width * k), height: Math.round(grid.height * k) };
}

/** The frame inside a mask's frame rect (its box widened by `margin`), drawn at the fine grid's size. */
function cropPixels(video, box, margin, size, canvas) {
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const W = video.videoWidth; const H = video.videoHeight;
  const fx = (box.x - margin * box.width) * W; const fy = (box.y - margin * box.height) * H;
  const fw = box.width * (1 + 2 * margin) * W; const fh = box.height * (1 + 2 * margin) * H;
  ctx.clearRect(0, 0, size.width, size.height);
  ctx.drawImage(video, fx, fy, fw, fh, 0, 0, size.width, size.height);
  return ctx.getImageData(0, 0, size.width, size.height).data;
}
/** A run of "not seen" frames this short, next to seen ones, is the model losing its nerve — not the person leaving. It keeps the nearest good mask. */
export const HOLD_GAP_SECONDS = 0.8;
/** Coverage slack: a layer edge this close to the processed span needs no more frames. */
const COVER_SLACK = 0.12;

let worker = null;
let seq = 0;
let running = null;
let cancelled = false;

/**
 * The model holds hundreds of MB of GPU memory. It stays loaded for a short
 * while after a job — stretching a layer right after putting it behind
 * someone is the normal next step, and loading the model a second time
 * moments after the first was dropped is what brought the browser down —
 * then goes, so an idle editor gets the memory back.
 */
const WORKER_IDLE_MS = 45000;
let idleTimer = null;

function getWorker() {
  clearTimeout(idleTimer);
  idleTimer = null;
  if (!worker) worker = new Worker(new URL('../objects/tamWorker.js', import.meta.url), { type: 'module' });
  return worker;
}

function releaseWorkerNow() {
  clearTimeout(idleTimer);
  idleTimer = null;
  if (worker) { worker.terminate(); worker = null; }
  releaseFrameVideo();
  releaseMattePool();
}

// --- The frames come from a PRIVATE video ----------------------------------------
//
// A follow seeks frame by frame. Doing that on the preview made the picture
// jump about (and stop playing) for as long as a job ran — including the
// automatic ones a stretched clip starts. So jobs read a private, detached
// copy of the same source instead (the object detector does the same — see
// objectDetection.js's lanes): the preview never moves. If the copy cannot
// load, the job falls back to the preview, as before.

let frameVideo = null;

function once(target, event, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { target.removeEventListener(event, on); reject(new Error(`timed out waiting for the video (${event})`)); }, timeoutMs);
    const on = () => { clearTimeout(timer); target.removeEventListener(event, on); resolve(); };
    target.addEventListener(event, on);
  });
}

async function privateVideo() {
  const url = getDetectionSource()?.url;
  if (!url) return null;
  if (!frameVideo) {
    frameVideo = document.createElement('video');
    frameVideo.muted = true;
    frameVideo.playsInline = true;
    frameVideo.preload = 'auto';
    frameVideo.crossOrigin = 'anonymous';
  }
  if (frameVideo.dataset.src !== url) {
    frameVideo.dataset.src = url;
    frameVideo.src = url;
  }
  if (!(frameVideo.readyState >= 2)) await once(frameVideo, 'loadeddata', 15000);
  return frameVideo;
}

function releaseFrameVideo() {
  if (!frameVideo) return;
  frameVideo.removeAttribute('src');
  frameVideo.load();
  frameVideo = null;
}

function releaseWorker() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(releaseWorkerNow, WORKER_IDLE_MS);
}

function ask(message, transfer = []) {
  const id = ++seq;
  const w = getWorker();
  return new Promise((resolve, reject) => {
    const cleanup = () => { w.removeEventListener('message', onMessage); w.removeEventListener('error', onError); };
    const onMessage = (e) => {
      if (e.data?.id !== id) return;
      cleanup();
      if (e.data.error) reject(new Error(e.data.error));
      else {
        if (e.data.gpuFailed) rememberModelGpuOff();
        resolve(e.data);
      }
    };
    // A worker that dies (out of memory, a lost GPU) never answers: fail the
    // job in plain sight instead of waiting forever, and start fresh next time.
    const onError = (e) => {
      cleanup();
      if (worker === w) { worker = null; w.terminate(); }
      reject(new Error(e?.message || 'the segmenter stopped'));
    };
    w.addEventListener('message', onMessage);
    w.addEventListener('error', onError);
    w.postMessage({ id, noGpu: isModelGpuOff(), ...message }, transfer);
  });
}

const modelUrls = () => ({
  encoder: '/models/edgetam/vision_encoder.onnx',
  decoder: '/models/edgetam/mask_decoder.onnx',
  memoryEncoder: '/models/edgetam/memory_encoder.onnx',
  memoryAttention: '/models/edgetam/memory_attention.onnx',
  bankParams: '/models/edgetam/bank_params.json'
});

function seek(video, time) {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - time) < 1e-3 && video.readyState >= 2) return resolve();
    const done = () => { video.removeEventListener('seeked', done); resolve(); };
    video.addEventListener('seeked', done);
    video.currentTime = time;
  });
}

/** The current video frame as the encoder wants it: 1024x1024, CHW, ImageNet-normalized. */
function framePixels(video, scratch) {
  const ctx = scratch.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, INPUT, INPUT);
  const { data } = ctx.getImageData(0, 0, INPUT, INPUT);
  const plane = INPUT * INPUT;
  const out = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) out[c * plane + i] = (data[i * 4 + c] / 255 - MEAN[c]) / STD[c];
  }
  return out;
}

export function isTamSegmenting() {
  return !!running;
}

export function cancelTamSegmentation() {
  cancelled = true;
}

const round4 = (t) => +t.toFixed(4);

/** One job at a time on the one worker; the video goes back where it was. */
function exclusive(job) {
  if (running) return running;
  cancelled = false;
  running = (async () => {
    let video = await privateVideo().catch((err) => {
      console.warn('[Occlusion] Private video unavailable, using the preview:', err?.message || err);
      return null;
    });
    // The fallback: the preview itself, paused for the job and put back after.
    const preview = video ? null : document.getElementById('preview-video');
    const wasAt = preview?.currentTime ?? 0;
    const wasPaused = preview?.paused ?? true;
    if (preview) { preview.pause(); video = preview; }
    try {
      return await job(video);
    } finally {
      releaseWorker();
      releaseMattePool();
      if (preview) {
        await seek(preview, wasAt);
        if (!wasPaused) preview.play().catch(() => {});
      }
    }
  })();
  running.finally(() => { running = null; });
  return running;
}

/**
 * Runs the model outward from the frame `box` describes: forward to the end
 * of `ranges` (shared/objects/follow.js), then — prompted afresh at the same
 * frame — backward to their start, stepping over what is between them. Returns the
 * rows it produced (time → {keyframe, mask, sample}), or null when cancelled.
 * The model's memory has no sense of direction, so a reversed feed propagates
 * just as well — the box can be drawn at any moment, not only the first.
 */
async function runSpan(video, { box, point = null, person = false, ranges, boxTime, fps, grid, margin, matteGrid = null, onFrame }) {
  const scratch = document.createElement('canvas');
  const matteCanvas = matteGrid ? document.createElement('canvas') : null;
  scratch.width = INPUT;
  scratch.height = INPUT;
  const { forward: forwardTimes, backward: backwardTimes } = followTimes(ranges, boxTime, fps);
  const total = forwardTimes.length + Math.max(0, backwardTimes.length - 1);

  const rows = new Map();
  let done = 0;
  // The fine edges still being worked out (mattePool.js): the follow model
  // does not wait for them, the job does, before it returns.
  const pending = [];
  // Where the time goes, step by step (the speed readout, V2.9.81).
  const spent = { seek: 0, pixels: 0, follow: 0, crop: 0, matte: 0, frames: 0, matted: 0, backend: null };
  liveSpeed = spent;
  const jobStart = performance.now();
  const lap = (key, since) => { spent[key] += performance.now() - since; return performance.now(); };
  const progress = () => {
    done += 1;
    const elapsed = (performance.now() - jobStart) / 1000;
    onFrame?.({ done, total, secondsLeft: Math.max(0, Math.round((elapsed / done) * (total - done))) });
  };
  const runLeg = async (times) => {
    let lastBox = box;
    for (let i = 0; i < times.length; i++) {
      if (cancelled) return false;
      const time = times[i];
      // The prompt frame must still RUN on the second leg (it seeds the
      // memory), but its result is already stored.
      const duplicate = rows.has(time);
      if (duplicate && i > 0) continue;
      let at = performance.now();
      await seek(video, time);
      at = lap('seek', at);
      const pixels = framePixels(video, scratch);
      at = lap('pixels', at);
      const reply = await ask(
        i === 0
          ? { op: 'prompt', models: modelUrls(), pixels, box, point, person, margin, gridWidth: grid.width, gridHeight: grid.height }
          : { op: 'track', pixels, margin, gridWidth: grid.width, gridHeight: grid.height },
        [pixels.buffer]
      );
      at = lap('follow', at);
      spent.frames += 1;
      spent.backend = reply.backend || spent.backend;
      if (duplicate) continue;
      // The model's own belief it still sees the object. Below zero it is
      // telling us the object is gone — stored as hidden (see holdShortGaps
      // for when that is believed).
      const seen = reply.box && reply.score > MIN_OBJECT_SCORE;
      const confidence = seen ? Math.max(0, Math.min(1, reply.iou)) : 0;
      if (seen) lastBox = reply.box;
      const stored = matteGrid || grid;
      const row = {
        keyframe: {
          time,
          confidence: +confidence.toFixed(3),
          level: maskLevel(confidence),
          state: seen ? 'tracked' : 'uncertain',
          ...(seen ? {} : { hidden: true })
        },
        // A matted frame gets its fine edge when the pool answers (below).
        mask: seen ? reply.alpha : new Uint8Array(stored.width * stored.height),
        // The track's box IS the mask's own bounds — the silhouette's
        // account of where it is; the whole reason there is no tracker.
        sample: { time, box: { ...lastBox }, confidence: seen ? confidence : 0.1, state: seen ? 'tracked' : 'uncertain' }
      };
      rows.set(time, row);
      if (seen && matteGrid) {
        // The fine edge, on the frame's own pixels round where it was found:
        // cropped NOW (the private video moves on next), worked out in the pool.
        const rgba = cropPixels(video, reply.box, margin, matteGrid, matteCanvas);
        at = lap('crop', at);
        const coarse = reply.alpha;
        const message = { rgba, width: matteGrid.width, height: matteGrid.height, coarse, coarseWidth: grid.width, coarseHeight: grid.height, steady: true };
        const edge = matteFrame(message, [rgba.buffer]).then((matted) => {
          row.mask = matted.alpha;
          spent.matte += matted.ms;
          spent.matted += 1;
          progress();
        });
        edge.catch(() => {}); // seen by Promise.all below, not reported twice
        pending.push(edge);
      } else {
        progress();
      }
    }
    return true;
  };
  // A job that stops early still lets its in-flight edges settle quietly.
  const settle = () => Promise.allSettled(pending);

  await ask({ op: 'reset' });
  if (!(await runLeg(forwardTimes))) { await settle(); return null; }
  if (backwardTimes.length > 1) {
    await ask({ op: 'reset' });
    if (!(await runLeg(backwardTimes))) { await settle(); return null; }
  }
  const followDone = performance.now();
  // Any edge that failed fails the job, as a failed follow step does.
  await Promise.all(pending);
  spent.edgeWait = performance.now() - followDone;
  if (cancelled) return null;
  lastSpeed = { ...spent, total: performance.now() - jobStart, video: { width: video.videoWidth, height: video.videoHeight }, matteGrid, grid };
  // The readout under the control that ran this job (FollowSpeedNote.jsx).
  const store = useFollowStore.getState();
  store.setSpeed({ ownerId: store.job?.layerId ?? null, frames: rows.size, seconds: lastSpeed.total / 1000, chip: spent.backend === 'gpu' ? 'gpu' : 'cpu' });
  return rows;
}

/** The step-by-step timings of the last cut-out job (ms), or null. */
let lastSpeed = null;
let liveSpeed = null;
export function getLiveSpeed() {
  return liveSpeed;
}
export function getLastFollowSpeed() {
  return lastSpeed;
}

const isSeen = (row) => !row.keyframe.hidden;

/**
 * A short run of "not seen" frames beside seen ones is the model wavering on
 * a person who never left — keep the nearest good mask there rather than let
 * the layer jump in front for a moment. A longer run (they really walked out,
 * or someone crossed in front) stays hidden.
 * @param {Array} ordered rows sorted by time — modified in place
 */
export function holdShortGaps(ordered, maxGap = HOLD_GAP_SECONDS) {
  let i = 0;
  while (i < ordered.length) {
    if (isSeen(ordered[i])) { i++; continue; }
    let j = i;
    while (j + 1 < ordered.length && !isSeen(ordered[j + 1])) j++;
    const left = i > 0 ? ordered[i - 1] : null;
    const right = j + 1 < ordered.length ? ordered[j + 1] : null;
    const span = (right?.keyframe.time ?? ordered[j].keyframe.time) - (left?.keyframe.time ?? ordered[i].keyframe.time);
    if ((left || right) && span <= maxGap + 1e-6) {
      for (let k = i; k <= j; k++) {
        const t = ordered[k].keyframe.time;
        const src = !right || (left && t - left.keyframe.time <= right.keyframe.time - t) ? left : right;
        ordered[k] = {
          keyframe: { ...src.keyframe, time: t, confidence: +(src.keyframe.confidence * 0.9).toFixed(3), held: true },
          mask: src.mask,
          sample: { ...src.sample, time: t, box: { ...src.sample.box } }
        };
      }
    }
    i = j + 1;
  }
  return ordered;
}

/** Stores rows as a track + segmentation every consumer reads. */
async function storeRows(rows, { detection, cacheKey, grid, segConfig, fps, t0, matte = null }) {
  const ordered = holdShortGaps([...rows.keys()].sort((a, b) => a - b).map((t) => rows.get(t)));
  const samples = ordered.map((r) => r.sample);
  if (samples.filter((s) => s.state === 'tracked').length < 2) return null;
  const track = buildTrack({
    detection,
    config: DEFAULT_TRACK_CONFIG,
    samples,
    // Footage stepped over (cut out of the video, or between two layers) is
    // a gap: no mask there, rather than a blend of the two sides of it.
    gaps: followGaps(samples.map((s) => s.time), fps),
    ends: {},
    source: { detectionCacheKey: cacheKey, engine: 'edgetam' }
  });
  const trackKey = trackCacheKey(cacheKey, detection.id, DEFAULT_TRACK_CONFIG);
  const record = buildSegmentation({
    track,
    trackKey,
    // The lookup's own config, so the record is findable; the truth about
    // this engine rides alongside, outside the key (see the header).
    config: { ...segConfig, engine: 'edgetam', engineFps: fps, ...(matte ? { matte } : {}) },
    grid,
    keyframes: ordered.map((r) => r.keyframe)
  });
  // The track first: dropStaleSegmentations (inside the store) keeps only
  // records whose track already exists.
  updateState({ objectTracks: { ...(appState.objectTracks || {}), [trackKey]: track } }, { recordHistory: false });
  const stored = await storeSegmentationResult({
    record,
    masks: ordered.map((r) => r.mask),
    seconds: +((performance.now() - t0) / 1000).toFixed(1),
    backend: 'edgetam'
  });
  return { trackKey, track, record: stored };
}

/**
 * Follows whatever is inside `box` from `start` to `end`, and stores the
 * result as a track + segmentation every existing consumer can read.
 *
 * @param {object} opts.box     Normalized {x,y,width,height} around the object, at `boxTime`.
 * @param {number} opts.start   Seconds. Where following begins.
 * @param {number} opts.end     Seconds. Where following stops.
 * @param {number} [opts.boxTime=start] Seconds — the frame the box actually describes.
 * @param {number} [opts.fps=FOLLOW_FPS] Sampling rate across the span.
 * @param {Array} [opts.ranges]  The stretches to follow, where they are not all of start–end.
 * @param {string} [opts.label='Subject']
 * @param {function} [opts.onProgress] ({done, total, secondsLeft})
 * @returns {Promise<{trackKey, track, record}|null>} null when cancelled or nothing was found.
 */
export function tamSegmentSpan({ box, point = null, alternatives = [], start, end, ranges = [{ start, end }], boxTime = ranges[0]?.start, fps = FOLLOW_FPS, label = 'Subject', onProgress = null }) {
  if (running) return running;
  const source = getDetectionSource();
  const cacheKey = getCacheKey();
  if (!document.getElementById('preview-video') || !source || !cacheKey || !box || !ranges.length) return Promise.resolve(null);
  return exclusive(async (video) => {
    const t0 = performance.now();
    // One grid for the whole record, shaped by the object at its start —
    // exactly how the still-image engine chooses it.
    const segConfig = getSegmentationConfig();
    const within = insideVideo(ranges, video);
    if (!within.length) return null;
    const at = nearestIn(within, boxTime);
    // WHICH object the click meant: of the boxes under it (the picked one
    // first), the first whose mask on this very frame covers the clicked
    // pixel. A curtain rail's thin box can contain a click on a head; its
    // mask does not.
    const chosen = point ? await pickUnderPoint(video, { box, label }, alternatives, point, at, segConfig.margin) : { box, label };
    const grid = gridFor(chosen.box, source.width, source.height, segConfig.gridLongSide);
    const matteGrid = matteGridFor(grid, chosen.box, segConfig.margin, video);
    const rows = await runSpan(video, { box: chosen.box, point, person: /^person$/i.test(chosen.label || ''), ranges: within, boxTime: at, fps, grid, margin: segConfig.margin, matteGrid, onFrame: onProgress });
    if (!rows) return null;
    const detection = { id: `tam_${Date.now().toString(36)}`, class: MANUAL_CLASS, label: chosen.label, time: at };
    return storeRows(rows, { detection, cacheKey, grid: matteGrid, segConfig, fps, t0, matte: { model: 'edge-finder', tamGrid: grid } });
  });
}

/** Intersection over union of two 0-1 boxes. */
function boxIoU(a, b) {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.width, b.x + b.width), y1 = Math.min(a.y + a.height, b.y + b.height);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * WHICH object a click meant, when several detected boxes lie under it (the
 * picked one — the smallest — first). Each is tried on the clicked frame,
 * prompted with its box AND the click. The one meant is the one whose mask
 * covers the clicked pixel AND fills its own box: a person's box gives the
 * person; a curtain rail's thin box, steered by a click on the head beside
 * it, gives a scrap of head that fills almost none of the rail's box. The
 * picked one when nothing qualifies (the click still steers it).
 */
async function pickUnderPoint(video, picked, alternatives, point, at, margin) {
  const candidates = [picked, ...(alternatives || [])].slice(0, 4);
  if (candidates.length === 1) return picked;
  const scratch = document.createElement('canvas');
  scratch.width = INPUT;
  scratch.height = INPUT;
  await seek(video, at);
  let best = null;
  for (const candidate of candidates) {
    if (cancelled) break;
    const pixels = framePixels(video, scratch);
    await ask({ op: 'reset' });
    const reply = await ask({ op: 'prompt', models: modelUrls(), pixels, box: candidate.box, point, margin, gridWidth: 16, gridHeight: 16 }, [pixels.buffer]);
    if (!reply.pointInside || !reply.box) continue;
    const fit = boxIoU(reply.box, candidate.box);
    if (!best || fit > best.fit) best = { candidate, fit };
  }
  await ask({ op: 'reset' });
  if (best && best.candidate !== picked) console.info('[Occlusion] The click meant', best.candidate.label, 'not', picked.label, `(fit ${best.fit.toFixed(2)})`);
  return best && best.fit > 0.3 ? best.candidate : picked;
}

/** Ranges cut to the video's own length. */
const insideVideo = (ranges, video) => joinRanges(ranges.map((r) => ({ start: Math.max(0, r.start), end: Math.min(r.end, video.duration) })));

/** The footage a layer shows over a TIMELINE span — what a follow behind it covers. */
const footageOf = (span) => footageRanges(getPictureSegments(), span.start, span.end);

/**
 * Grows an existing follow to cover a layer on screen from `start` to `end`
 * (TIMELINE seconds) — processing ONLY the footage it does not have yet, each
 * new stretch prompted with the mask at the nearest frame it does have; what
 * lies between is stepped over. The track keeps its identity (same detection
 * id → same trackKey), so every relationship pointing at it just keeps
 * working; its record is replaced by the merged one.
 * @returns {Promise<{trackKey, track, record}|'covered'|null>}
 */
export function extendFollow(trackKey, start, end, { onProgress = null } = {}) {
  if (running) return running.then(() => extendFollow(trackKey, start, end, { onProgress }));
  return exclusive(async (video) => {
    const loaded = await loadMaskRows(trackKey);
    if (!loaded || loaded.record.config?.engine !== 'edgetam') {
      console.warn('[Occlusion] Cannot extend:', !loaded ? 'its masks are not loaded' : 'made by another engine');
      return null;
    }
    const { record, track, rows: existing } = loaded;
    if (!existing.some(isSeen)) { console.warn('[Occlusion] Cannot extend: no frames stored'); return null; }
    const missing = missingRanges(insideVideo(footageOf({ start, end }), video), followedRanges(track), COVER_SLACK);
    if (!missing.length) return 'covered';

    const t0 = performance.now();
    const fps = record.config.engineFps || FOLLOW_FPS;
    const segConfig = getSegmentationConfig();
    const frames = missing.reduce((n, r) => n + Math.ceil((r.end - r.start) * fps) + 1, 0);
    let doneBefore = 0;

    const merged = new Map(existing.map((r) => [round4(r.keyframe.time), r]));
    for (const range of missing) {
      const away = (t) => Math.max(range.start - t, t - range.end);
      const from = [...merged.values()].filter(isSeen).reduce((a, b) => (away(b.keyframe.time) < away(a.keyframe.time) ? b : a));
      const rows = await runSpan(video, {
        box: from.sample.box,
        boxTime: from.keyframe.time,
        person: /^person$/i.test(track.label || ''),
        ranges: [range],
        fps,
        // A matted follow (V2.9.3) grows matted: EdgeTAM on its own grid, the
        // fine edge on the stored one. An older follow grows as it was made.
        grid: record.config.matte?.tamGrid || record.grid,
        matteGrid: record.config.matte ? record.grid : null,
        margin: segConfig.margin,
        onFrame: ({ done, secondsLeft }) => onProgress?.({ done: Math.min(frames, doneBefore + done), total: frames, secondsLeft })
      });
      if (!rows) return null;
      let added = 0;
      rows.forEach((row, t) => { if (!merged.has(t)) { merged.set(t, row); added += 1; } });
      console.info('[Occlusion] Extended', range.start.toFixed(2), '→', range.end.toFixed(2), ':', added, 'new frames');
      doneBefore += added;
    }
    const detection = { id: track.sourceObjectId, class: track.class, label: track.label, time: track.startTime };
    return storeRows(merged, { detection, cacheKey: track.source?.detectionCacheKey || getCacheKey(), grid: record.grid, segConfig, fps, t0, matte: record.config.matte || null });
  });
}

/** Test/debug aid: the stored mask the rest of the app would read at `time` — through the very same reader path every consumer uses, not a shortcut. */
export function tamMaskAt(trackKey, time) {
  const track = appState.objectTracks?.[trackKey];
  return track ? getMaskAt(trackKey, track, time) : null;
}

/**
 * The object the user currently has selected in the Objects panel — a clicked
 * detection or a drawn box — as a candidate for following. Null when there is
 * nothing usable.
 */
export function followableSelection() {
  const sel = getSelectedObject();
  if (!sel?.box || !Number.isFinite(sel.timestamp)) return null;
  return { box: sel.box, time: sel.timestamp, label: sel.label || 'Subject', point: sel.point || null, alternatives: sel.alternatives || [] };
}

/**
 * One caption word (V2.9.147, wordMove.js) can go behind someone as a layer
 * can: it says when it is on screen, and keeps who it is behind itself.
 */
let wordLayers = null;
export function setWordLayers(api) { wordLayers = api; }

/** A layer's time on screen, or null. A list of cards (V2.9.4) is on screen from its announcement to its end. */
function layerSpan(layerId) {
  if (wordLayers?.owns(layerId)) return wordLayers.span(layerId);
  // The captions are one layer: from the first to the last of them.
  if (layerId === 'captions') {
    const list = appState.phrases || [];
    return list.length ? timelineSpanAt(Math.min(...list.map((p) => p.start)), Math.max(...list.map((p) => p.end))) : null;
  }
  const item = getLayerStack().find((e) => e.id === layerId)?.item;
  const start = item?.t ? item.t.announce : item?.start;
  const end = item?.t ? item.t.end : item?.end;
  return Number.isFinite(start) && Number.isFinite(end) && end > start ? { start, end } : null;
}

/** The span a relationship should cover: every one of its layers' time on screen. */
function relationLayerSpan(relation) {
  const spans = relation.layerIds.map(layerSpan).filter(Boolean);
  if (!spans.length) return null;
  return { start: Math.min(...spans.map((s) => s.start)), end: Math.max(...spans.map((s) => s.end)) };
}

const PROBLEMS = {
  'no-selection': 'Click the person on the video first — or drag a box around them.',
  'not-found': 'They couldn’t be followed from that. Try a tighter box, on a frame where they’re clearly visible.',
  'no-layer': 'This layer has no time on screen yet — give it a start and an end first.',
  busy: 'Another person is still being followed — give it a moment, then try again.'
};
export function describeFollowProblem(reason) {
  return PROBLEMS[reason] || 'Something went wrong following them. Try again from a clearer frame.';
}

/**
 * THE ONE-CLICK FLOW: follow the selected object for exactly the time this
 * layer is on screen, then put the layer behind it.
 * Resolves to { ok: true, trackKey, relation } — or { ok: false, reason }.
 */
export async function followSelectionBehindLayer(layerId, options = {}) {
  if (running) return { ok: false, reason: 'busy' };
  const selection = followableSelection();
  if (!selection) return { ok: false, reason: 'no-selection' };
  return followBehindLayer(layerId, selection, options);
}

async function followBehindLayer(layerId, selection, { fps = FOLLOW_FPS, onProgress = null, recordHistory = true } = {}) {
  const span = layerSpan(layerId);
  if (!span) return { ok: false, reason: 'no-layer' };
  const store = useFollowStore.getState();
  store.setProblem(null);
  store.setJob({ layerId, kind: 'follow', label: selection.label, done: 0, total: 0, secondsLeft: null });
  try {
    const result = await tamSegmentSpan({
      box: selection.box,
      point: selection.point,
      alternatives: selection.alternatives,
      boxTime: selection.time,
      ranges: footageOf(span),
      fps,
      label: selection.label,
      onProgress: (p) => {
        store.setJob({ layerId, kind: 'follow', label: selection.label, ...p });
        onProgress?.(p);
      }
    });
    if (!result) {
      const reason = cancelled ? 'cancelled' : 'not-found';
      if (reason !== 'cancelled') store.setProblem({ layerId, message: describeFollowProblem(reason) });
      return { ok: false, reason };
    }
    return { ok: true, trackKey: result.trackKey, relation: linkBehind(layerId, result.trackKey, span, recordHistory) };
  } finally {
    store.setJob(null);
  }
}

/**
 * The layer behind the person, for exactly the layer's span (a job's frames
 * land on its own grid) — in a relationship of its OWN: joined to another
 * layer behind the same person, the two would share one span.
 */
function linkBehind(layerId, trackKey, span, recordHistory) {
  if (wordLayers?.owns(layerId)) { wordLayers.link(layerId, trackKey, recordHistory); return null; }
  const before = !!occlusionForLayer(layerId);
  if (before) setLayerBehind(layerId, null, 'behind', { recordHistory });
  const relation = addOcclusion({ trackKey, layerIds: [layerId], start: span.start, end: span.end }, { recordHistory: recordHistory && !before });
  return relation ? updateOcclusion(relation.id, { start: span.start, end: span.end, followsLayer: true }, { recordHistory: false }) : null;
}

// --- Behind the speaker, nobody marked (V2.9.54) --------------------------------------

/** Where in the layer's time to look for the speaker: its middle, then nearer its ends. */
const LOOK_AT = [0.5, 0.15, 0.85];

/** Who is talking while the layer is up: { selection } to follow from — or { reason } it has to be asked. */
async function findSpeaker(span) {
  for (const share of LOOK_AT) {
    const t = span.start + (span.end - span.start) * share;
    if (isPictureBlankAt(t)) continue;
    const frame = await detectFrame(pictureSourceAt(t));
    if (cancelled) return { reason: 'cancelled' };
    const { person, reason } = speakerIn(visibleDetections(frame));
    if (person) return { selection: { box: person.box, time: frame.time, label: person.label, point: null, alternatives: [] } };
    // Two people on screen is a question for the user, not for another frame.
    if (reason === 'several') return { reason };
  }
  return { reason: 'none' };
}

/** How much of the footage under `span` the followed person was really seen in. */
function shareSeen(trackKey, span) {
  const ranges = footageOf(span);
  const samples = (appState.objectTracks?.[trackKey]?.samples || []).filter((s) => ranges.some((r) => s.time >= r.start - 1e-3 && s.time <= r.end + 1e-3));
  return samples.length ? samples.filter((s) => s.state === 'tracked').length / samples.length : 0;
}

/**
 * Puts a layer behind whoever is talking, with nobody marked: the person
 * already followed for an earlier layer when they are in this one's footage
 * too, else the one person who plainly fills the picture. Only when neither
 * is clear does the video become a picker.
 * Resolves to { ok, picking } — or { ok: false, reason }.
 */
export async function putBehindSpeaker(layerId, { recordHistory = true } = {}) {
  if (running || useFollowStore.getState().job) {
    useFollowStore.getState().setProblem({ layerId, message: describeFollowProblem('busy') });
    return { ok: false, reason: 'busy' };
  }
  const span = layerSpan(layerId);
  if (!span) return { ok: false, reason: 'no-layer' };
  cancelPicking();
  const store = useFollowStore.getState();
  store.setProblem(null);
  cancelled = false;

  const known = lastBehindPerson();
  if (known) {
    const label = appState.objectTracks[known]?.label || 'Person';
    store.setJob({ layerId, kind: 'follow', label, done: 0, total: 0, secondsLeft: null });
    try {
      const grown = await extendFollow(known, span.start, span.end, { onProgress: (p) => store.setJob({ layerId, kind: 'follow', label, ...p }) });
      if (grown && shareSeen(known, span) >= 0.5) {
        linkBehind(layerId, known, span, recordHistory);
        return { ok: true, picking: false };
      }
    } catch (err) {
      console.warn('[Occlusion] Following the same person on failed:', err);
    } finally {
      store.setJob(null);
    }
    if (cancelled) return { ok: false, reason: 'cancelled' };
  }

  store.setJob({ layerId, kind: 'find', label: '', done: 0, total: 0, secondsLeft: null });
  let found;
  try {
    found = await findSpeaker(span);
  } catch (err) {
    console.warn('[Occlusion] Looking for the speaker failed:', err);
    found = { reason: 'none' };
  } finally {
    store.setJob(null);
  }
  if (found.reason === 'cancelled') return { ok: false, reason: 'cancelled' };
  if (!found.selection) {
    startPickingBehind(layerId, { why: found.reason });
    return { ok: true, picking: true };
  }
  const result = await followBehindLayer(layerId, found.selection, { recordHistory });
  return { ...result, picking: false };
}

/**
 * FINE EDGE for a background effect (cut-out looks): the person followed
 * again with this engine — matted, so hair and fingers keep their edge —
 * over exactly the effect's own time, and the effect pointed at the result.
 * A silhouette shows its edge plainly; the still-image engine's coarser grid
 * reads as a staircase there. Who is followed: the object picked on the
 * video, else the effect's own tracked box at its start.
 * Resolves to { ok: true, trackKey } — or { ok: false, reason }.
 */
export async function refineEffectEdge(effectId, { fps = FOLLOW_FPS } = {}) {
  if (running) return { ok: false, reason: 'busy' };
  const effect = (appState.objectEffects || []).find((e) => e.id === effectId);
  if (!effect || !(effect.end > effect.start)) return { ok: false, reason: 'no-layer' };
  const track = appState.objectTracks?.[effect.trackKey];
  const selection = followableSelection() || trackSelection(track, pictureSourceAt(effect.start));
  if (!selection) return { ok: false, reason: 'no-selection' };
  const store = useFollowStore.getState();
  store.setProblem(null);
  store.setJob({ layerId: effectId, kind: 'refine', label: selection.label, done: 0, total: 0, secondsLeft: null });
  try {
    const result = await tamSegmentSpan({
      box: selection.box,
      point: selection.point,
      alternatives: selection.alternatives,
      boxTime: selection.time,
      ranges: footageOf(effect),
      fps,
      label: selection.label,
      onProgress: (p) => store.setJob({ layerId: effectId, kind: 'refine', label: selection.label, ...p })
    });
    if (!result) {
      const reason = cancelled ? 'cancelled' : 'not-found';
      if (reason !== 'cancelled') store.setProblem({ layerId: effectId, message: describeFollowProblem(reason) });
      return { ok: false, reason };
    }
    const list = (appState.objectEffects || []).map((e) => (e.id === effectId ? { ...e, trackKey: result.trackKey } : e));
    updateState({ objectEffects: list });
    return { ok: true, trackKey: result.trackKey };
  } finally {
    store.setJob(null);
  }
}

/** A tracked object's box at source time `time` (its nearest sample), as a selection to follow from. */
function trackSelection(track, time) {
  const samples = (track?.samples || []).filter((s) => s.box && s.state !== 'lost');
  if (!samples.length) return null;
  const s = samples.reduce((best, x) => (Math.abs(x.time - time) < Math.abs(best.time - time) ? x : best), samples[0]);
  return { box: s.box, time: s.time, label: track.detection?.label || 'Subject', point: null, alternatives: [] };
}

// --- Picking the person, from the layer's own panel ---------------------------------

let pickStop = null;

/**
 * "Put behind someone": turns the video into a picker — click the person (a
 * detected box), or drag a box around anything — and the moment something is
 * picked, follows it over this layer's time and puts the layer behind it. No
 * Objects panel, no whole-video track or segment step.
 */
export function startPickingBehind(layerId, { why = null } = {}) {
  cancelPicking();
  const store = useFollowStore.getState();
  store.setProblem(null);
  const before = getSelectedObject()?.detectionId ?? null;
  const video = document.getElementById('preview-video');
  video?.pause();
  // The person is picked on a frame where this layer is ON SCREEN — what is
  // clicked is what is followed, from that very frame (the way Resolve's
  // Magic Mask tracks out from the frame it was drawn on). Picked anywhere
  // else, the box from that moment was laid on the layer's first frame,
  // where it could sit on something else entirely.
  const span = layerSpan(layerId);
  // The layer's span is in TIMELINE time; the player seeks to its SOURCE moment (timelineClock.js).
  const now = getTimelineTime();
  const seekIn = video && span && (now < span.start || now > span.end)
    ? seek(video, sourceTimeAt(Math.min(span.end, span.start + Math.min(0.5, (span.end - span.start) / 2))))
    : Promise.resolve();
  setObjectsMode(true);
  seekIn.then(() => detectCurrentFrame()).catch(() => {});
  store.setPicking({ layerId, why });
  const off = subscribe('selectedObject', () => {
    const now = getSelectedObject();
    if (!now || now.detectionId === before) return;
    cancelPicking();
    followSelectionBehindLayer(layerId);
  });
  // Escape is "never mind".
  const onKey = (e) => { if (e.key === 'Escape') cancelPicking(); };
  document.addEventListener('keydown', onKey, true);
  pickStop = () => { off(); document.removeEventListener('keydown', onKey, true); setObjectsMode(false); };
}

export function cancelPicking() {
  if (pickStop) { const stop = pickStop; pickStop = null; stop(); }
  if (useFollowStore.getState().picking) useFollowStore.getState().setPicking(null);
}

// --- Effects that follow their layers ---------------------------------------------------

let reconcileTimer = null;
// Extensions already tried, by track and span — one attempt each, so a span
// that cannot be covered can never turn into a loop of model runs.
const attempted = new Set();

/**
 * Keeps every "behind" relationship that follows its layer in step with it:
 * the effect's start and end become the layer's, and if the layer now runs
 * past what was processed, the missing seconds are processed — only those.
 * Debounced, so a trim drag settles before anything runs.
 */
function scheduleReconcile() {
  clearTimeout(reconcileTimer);
  reconcileTimer = setTimeout(reconcile, 700);
}

async function reconcile() {
  if (running) { running.finally(scheduleReconcile); return; }
  for (const relation of getOcclusions()) {
    if (relation.followsLayer === false || relation.mode !== 'behind') continue;
    const span = relationLayerSpan(relation);
    if (!span) continue;
    if (Math.abs(span.start - relation.start) > 1e-3 || Math.abs(span.end - relation.end) > 1e-3) {
      // Folds into the layer edit's own Undo step (no history entry of its own).
      updateOcclusion(relation.id, { start: span.start, end: span.end }, { recordHistory: false });
    }
    const track = appState.objectTracks?.[relation.trackKey];
    if (track?.source?.engine !== 'edgetam') continue;
    if (!missingRanges(footageOf(span), followedRanges(track), COVER_SLACK).length) continue;
    const attempt = relation.trackKey + '|' + span.start.toFixed(2) + '|' + span.end.toFixed(2);
    if (attempted.has(attempt)) continue;
    attempted.add(attempt);
    const layerId = relation.layerIds[0];
    const store = useFollowStore.getState();
    store.setJob({ layerId, kind: 'extend', label: track.label || 'subject', done: 0, total: 0, secondsLeft: null });
    try {
      const out = await extendFollow(relation.trackKey, span.start, span.end, {
        onProgress: (p) => store.setJob({ layerId, kind: 'extend', label: track.label || 'subject', ...p })
      });
      if (out === null && !cancelled) store.setProblem({ layerId, message: 'The new part couldn’t be followed. Try putting it behind them again.' });
    } catch (err) {
      console.warn('[Occlusion] Extending the follow failed:', err);
      store.setProblem({ layerId, message: 'The new part couldn’t be followed. Try putting it behind them again.' });
    } finally {
      store.setJob(null);
    }
    // One at a time; anything else that changed meanwhile is picked up next.
    scheduleReconcile();
    return;
  }
}

let following = false;
/** Starts keeping occlusion effects in step with their layers (once). */
export function initFollowAlongLayers() {
  if (following) return;
  following = true;
  // An edit to the video changes which footage a layer is over, as moving the layer does.
  ['textElements', 'imageLayers', 'shapeLayers', 'lists', 'phrases', 'occlusions', 'videoEdits', 'pictureEdits'].forEach((key) => subscribe(key, scheduleReconcile));
}
