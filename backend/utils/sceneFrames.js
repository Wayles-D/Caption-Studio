/**
 * SCENE VIDEO FRAMES for the export (shared/scene.js): the frames a scene's
 * moving background draws — a b-roll clip (looping) or the talking head
 * itself, blurred — pulled with ffmpeg for exactly the instants the exporter
 * draws, then handed to the SAME paint call the editor uses (paintScene's
 * getVideoFrame). The editor hands it a playing <video>; this hands it the
 * decoded frame for that instant, so the two draw the same picture.
 *
 * Only a scene's own span is pulled, at the export's frame rate, as JPEGs in
 * the build's folder; at most a few are decoded at once (prepare(time) loads
 * what the next segment needs before it is drawn), so a long scene does not
 * hold its whole clip in memory.
 */
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { loadImage, createCanvas } from '@napi-rs/canvas';
import { resolveVideoTransformAtTime, videoHasAdjust } from '../../shared/videoTransform.js';
import { applyAdjustToPixels, isNeutralAdjust } from '../../shared/adjust.js';
import { isGradedAnywhere, gradeStateAt, gradeStateIsNeutral, applyGradeStateToPixels } from '../../shared/gradeTimeline.js';
import { normalizeSceneBackground, clipTimeAt, speakerSourceTime } from '../../shared/scene.js';
import { resolveClipAssetPath } from './clipAssets.js';

const KEEP_DECODED = 6;

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr = (stderr + d.toString()).slice(-3000); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${stderr}`))));
  });
}

/** Consecutive frames whose source times follow on one frame apart — one ffmpeg pull each. */
function contiguousRuns(wanted, fps) {
  const runs = [];
  let run = null;
  wanted.forEach((w) => {
    // A held picture (a smooth cut's last one): the same frame again, pulled once.
    if (run?.held && w.source != null && Math.abs(w.source - run.from) < 1e-6) { run.frames.push(w); return; }
    if (run && run.frames.length === 1 && w.source != null && Math.abs(w.source - run.from) < 1e-6) { run.held = true; run.frames.push(w); return; }
    const follows = run && !run.held && w.source != null && Math.abs(w.source - (run.from + run.frames.length / fps)) < 0.5 / fps;
    if (follows) { run.frames.push(w); return; }
    if (w.source == null) { run = null; return; }
    run = { from: w.source, frames: [w] };
    runs.push(run);
  });
  return runs;
}

/**
 * Pulls every scene's moving-background frames. Returns { prepare(time),
 * getVideoFrame(bg, clipTime, element, time) } — or null when no scene needs any.
 * @param {object} o
 * @param {object[]} o.elements - normalized text elements.
 * @param {string|null} o.sourcePath - the talking head's video (for 'speaker').
 * @param {(t:number) => number|null} o.sourceAt - timeline → source time (edits).
 * @param {number} o.fps - the export's frame rate.
 * @param {object|null} [o.videoTransform] - the video's own settings: a speaker scene wears its colour (V2.9.27).
 */
export async function prepareSceneFrames({ elements, motionLayers = [], sourcePath, sourceAt = (t) => t, ownSourceTimes = true, fps, canvasWidth, canvasHeight, outDir, videoTransform = null, pictureSegments = null }) {
  const scenes = (elements || [])
    .filter((el) => el?.kind === 'interlude' && el.enabled !== false)
    .map((el) => ({ el, bg: normalizeSceneBackground(el.background) }))
    .filter(({ bg }) => bg.type === 'clip' || bg.type === 'speaker');
  // A motion scene showing the video (V2.10, shared/motionLayer.js) needs the
  // video's own frames over its span, exactly as a speaker scene does.
  (motionLayers || []).forEach((m) => scenes.push({ el: m, bg: { type: 'speaker', blur: 0 } }));
  if (!scenes.length) return null;
  const rate = Number(fps) > 0 ? Number(fps) : 30;
  const dir = path.join(outDir, 'scene-frames');
  fs.mkdirSync(dir, { recursive: true });
  // element id → (frame index on the export grid → JPEG file)
  const files = new Map();

  for (const [n, { el, bg }] of scenes.entries()) {
    const file = bg.type === 'clip' ? resolveClipAssetPath(bg.assetId) : sourcePath;
    if (!file) {
      console.warn(`[SceneFrames] The ${bg.type === 'clip' ? `clip ${bg.assetId}` : 'source video'} for a scene is not on the server; its own colour shows instead.`);
      continue;
    }
    const wanted = [];
    for (let k = Math.ceil(el.start * rate - 1e-6); k / rate < el.end - 1e-9; k++) {
      const t = k / rate;
      // The outgoing shot of a transition at a cut plays at its own time in the
      // file (V2.9.35) — or, from an already-cut file, holds the frame before the cut.
      const own = bg.type === 'speaker' && bg.source
        ? (ownSourceTimes ? speakerSourceTime(bg, t - el.start) : Math.max(0, el.start - 1 / rate))
        : null;
      wanted.push({ k, source: bg.type === 'clip' ? clipTimeAt(bg, t - el.start) : own ?? sourceAt(t) });
    }
    // A blurred speaker is drawn small first anyway: pulled smaller, as fast.
    const shrink = bg.type === 'speaker' ? Math.max(1, Math.min(4, 1 + Math.round((bg.blur / 100) * 31))) : 1;
    const w = Math.max(2, Math.round(canvasWidth / shrink / 2) * 2);
    const h = Math.max(2, Math.round(canvasHeight / shrink / 2) * 2);
    const byFrame = new Map();
    const runs = contiguousRuns(wanted, rate);
    for (const [r, run] of runs.entries()) {
      const pattern = path.join(dir, `s${n}-r${r}-%05d.jpg`);
      try {
        await runFfmpeg([
          '-y', '-hide_banner', '-loglevel', 'error',
          '-ss', run.from.toFixed(4), '-i', file,
          '-frames:v', String(run.held ? 1 : run.frames.length),
          '-vf', `fps=${rate},scale=${w}:${h}:force_original_aspect_ratio=increase`,
          '-q:v', '3',
          pattern
        ]);
      } catch (err) {
        console.warn(`[SceneFrames] Could not pull a scene's frames: ${err.message}`);
        continue;
      }
      run.frames.forEach((f, i) => {
        // ffmpeg may stop short at a clip's end: the last frame it gave is held.
        let j = run.held ? 0 : i;
        let jpg = path.join(dir, `s${n}-r${r}-${String(j + 1).padStart(5, '0')}.jpg`);
        while (j > 0 && !fs.existsSync(jpg)) { j--; jpg = path.join(dir, `s${n}-r${r}-${String(j + 1).padStart(5, '0')}.jpg`); }
        if (fs.existsSync(jpg)) byFrame.set(f.k, jpg);
      });
    }
    files.set(el.id, byFrame);
  }

  return sceneFrameReader({ scenes, files, rate, videoTransform, pictureSegments });
}

/**
 * Reads the pulled frames back. Everything it needs is in `state` (kept on the
 * reader), so a drawing helper opens its own on the same files (drawHelper.js).
 */
export function sceneFrameReader(state) {
  const { scenes, files, rate, videoTransform, pictureSegments } = state;
  // A SPEAKER scene is the video itself: it wears the video's colour at that
  // moment (V2.9.27, shared/adjust.js), as the preview's does — a b-roll clip
  // keeps its own.
  // The grade first (V2.9.33, shared/grade.js), then Adjust — the export's order.
  const graded = isGradedAnywhere(videoTransform, pictureSegments);
  const colourful = graded || videoHasAdjust(videoTransform);
  // A motion showing the video is listed as a speaker scene (above) but has no
  // background of its own: its listed `bg` says what it is (V2.9.64).
  const speakerInColour = (el, bg, image, time) => {
    if (!colourful || bg.type !== 'speaker') return image;
    const adjust = resolveVideoTransformAtTime(videoTransform, time);
    const colour = graded ? gradeStateAt(videoTransform, time, pictureSegments) : null;
    if (gradeStateIsNeutral(colour) && isNeutralAdjust(adjust)) return image;
    const canvas = createCanvas(image.width, image.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, image.width, image.height);
    if (!gradeStateIsNeutral(colour)) applyGradeStateToPixels(pixels.data, colour);
    if (!isNeutralAdjust(adjust)) applyAdjustToPixels(pixels.data, adjust);
    ctx.putImageData(pixels, 0, 0);
    return canvas;
  };
  const decoded = new Map(); // jpg → image, in load order
  const fileAt = (element, time) => files.get(element?.id)?.get(Math.round(time * rate)) || null;

  return {
    state,
    /** Decodes the frames the segment at `time` draws (and drops older ones). */
    async prepare(time) {
      for (const { el, bg } of scenes) {
        if (time < el.start || time >= el.end) continue;
        const jpg = fileAt(el, time);
        if (!jpg || decoded.has(jpg)) continue;
        try { decoded.set(jpg, speakerInColour(el, bg, await loadImage(jpg), time)); } catch { /* the scene's colour shows */ }
        while (decoded.size > KEEP_DECODED) decoded.delete(decoded.keys().next().value);
      }
    },
    /** paintScene's getVideoFrame: the decoded frame for this scene at `time`, or null. */
    getVideoFrame(bg, clipTime, element, time) {
      const jpg = fileAt(element, time);
      return jpg ? decoded.get(jpg) || null : null;
    }
  };
}
