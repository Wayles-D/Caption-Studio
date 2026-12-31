/**
 * BACKGROUND RENDERING (V2.3.2): the export is rendered while the user edits,
 * so pressing Export only has to join what is already there.
 *
 * The video is cut into CHUNKS of about ten seconds, on the frame grid. Each
 * chunk carries a fingerprint of everything that decides its pixels: the
 * source, the export size, the encoder, the canvas and composition, and — per
 * layer — the frames that fall inside the chunk, by their CONTENT (a hash of
 * each PNG) and their times relative to the chunk. An edit at 1:40 changes
 * only the chunks around 1:40; restyling every caption changes them all. A
 * chunk whose fingerprint is unchanged is kept as it is.
 *
 * When the edits settle, the editor posts the project (POST
 * /api/upload/prerender). A PASS then draws the frames once (the same
 * prepareGraphicsRender the one-pass export uses), fingerprints every chunk,
 * and composites the changed ones one at a time, below normal priority. A new
 * edit cancels the pass — the chunk being rendered is abandoned — and a new
 * pass starts from the newer project. Passes run one at a time, and wait while
 * an export runs (WHOSE TURN IT IS, below).
 *
 * Export (renderFromChunks) brings the cache up to date with the exported
 * project at normal priority — nothing to do when the background got there
 * first — then joins the chunks without re-encoding and mixes the sound once,
 * over the whole (sound effects and music cross chunk edges freely).
 *
 * Chunks are video only, no audio, at the video's fixed frame rate.
 */
import { TO_SDR } from './joinVideos.js';
import { EXPORT_AUDIO } from './exportAudio.js';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { prepareGraphicsRender } from './graphicsExport.js';
import { compositeGraphicsCaptionTrack, exportEncoderInUse, frameRateValue } from './graphicsCompositor.js';
import { buildAudioMixGraph } from './audioMixFilter.js';
import { sourcePiecesForRange } from '../../shared/timelineMap.js';
import { audioJoinStages } from './editedSource.js';
import { withVoiceTracks } from './voiceJobs.js';
import { normalizeFade } from '../../shared/adjust.js';
import { trackFfmpeg, currentProgressJob, reportProgress, ExportCancelled, withoutProgress, localProgress, runInProgress } from './exportProgress.js';

const CHUNK_SECONDS = 10;

/** baseName → { dir, want, doneKey, draining, passKey, chunks: Map<index, {hash, file}>, plan, proc, failed, drawing } */
const jobs = new Map();

/**
 * WHOSE TURN IT IS (V2.9.83). Every project's background pass used to run at
 * once, on the same thread an export draws on: an export someone was waiting
 * for shared the server with the unfinished background work of every project
 * edited lately, and took several times as long. Now exports go first: while
 * one runs, background passes wait (one already drawing stops, and starts
 * again afterwards), and background passes run one at a time.
 */
const exporting = new Set(); // one entry per export waiting for its chunks
const passes = new Set();    // { job, want, stop } — the passes running now
let waiters = [];
const turnsChanged = () => { const list = waiters; waiters = []; list.forEach((go) => go()); };

/** Waits for this project's turn and takes it: its pass, or null when the project was let go of. */
async function takeTurn(job) {
  while (job.want && !job.want.urgent && (exporting.size || passes.size)) {
    await new Promise((go) => { waiters.push(go); });
  }
  const want = job.want;
  if (!want) return null;
  const pass = { job, want, stopped: false, stop() {
    pass.stopped = true;
    // Stopping reaches the drawing too: its next progress report throws.
    if (job.drawing?.key === want.key) job.drawing.progress.cancelled = true;
    try { job.proc?.kill('SIGKILL'); } catch { /* already gone */ }
  } };
  // In the same step as the check above: everyone waiting wakes at once, and
  // only the first may find the turn free.
  passes.add(pass);
  job.passKey = want.key;
  return pass;
}

/** Stops the background passes of other projects: an export needs the machine. */
function giveWayTo(job) {
  for (const pass of passes) if (pass.job !== job && !pass.want.urgent) pass.stop();
}

const sha1 = (data) => crypto.createHash('sha1').update(data).digest('hex');

/** The key of one exported project: same words, same styles, same size → same file. */
export function projectKey(words, styles, exportSize) {
  return sha1(JSON.stringify({ words, styles, exportSize }));
}

export function renderCacheDirFor(baseOutputDir, baseName) {
  return path.join(baseOutputDir, `${baseName}_render_cache`);
}

function jobFor(baseName, dir) {
  let job = jobs.get(baseName);
  if (!job) {
    job = { dir, want: null, doneKey: null, draining: null, passKey: null, chunks: new Map(), plan: null, proc: null, failed: null };
    jobs.set(baseName, job);
  }
  return job;
}

/** How many of the plan's chunks are rendered and still ON DISK. */
function chunksReady(job) {
  if (!job?.plan) return 0;
  return job.plan.chunks.filter((c) => job.chunks.get(c.index)?.hash === c.hash && fs.existsSync(job.chunks.get(c.index).file)).length;
}

/**
 * A finished pass whose chunk files have since gone (the cleanup daemon
 * removes output folders idle for 30 minutes, knowing nothing of this
 * memory) is not finished: forget it, so the next request renders again.
 * Without this an idle project said 'Ready' forever, nothing re-rendered it
 * (the project had not changed), and Export fell back to the slow one-pass.
 */
function forgetIfSwept(job) {
  if (job?.plan && job.doneKey && chunksReady(job) < job.plan.chunks.length) {
    job.doneKey = null;
    return true;
  }
  return false;
}

/** Where a background render stands, for the export dialog. */
export function prerenderStatus(baseName) {
  const job = jobs.get(baseName);
  if (!job?.plan) return null;
  const ready = chunksReady(job);
  return {
    exportSize: job.plan.exportSize,
    ready,
    total: job.plan.chunks.length,
    // Up to date with the last project the editor sent — and nothing newer waiting.
    upToDate: !!job.want && job.doneKey === job.want.key && ready === job.plan.chunks.length,
    rendering: !!job.draining
  };
}

/**
 * The project as it is now — start (or restart) the background render. Returns
 * at once; the work happens in the background, below normal priority.
 */
export function requestPrerender(baseName, { videoPath, words, styles, exportSize, dir }) {
  const job = jobFor(baseName, dir);
  const key = projectKey(words, styles, exportSize);
  if (job.want?.key === key) {
    // Unchanged — unless its chunks were swept away meanwhile: render them again.
    if (forgetIfSwept(job)) drain(job);
    return;
  }
  job.want = { key, videoPath, words, styles, exportSize, urgent: false };
  job.failed = null;
  // The pass in hand is for an older project: stop its chunk now.
  if (job.passKey && job.passKey !== key) {
    for (const pass of passes) if (pass.job === job) pass.stop();
  }
  turnsChanged();
  drain(job);
}

/** Runs passes until the cache matches the newest project wanted. */
function drain(job) {
  if (job.draining) return job.draining;
  // Outside any export's progress context: an export may be what starts this
  // loop, but the loop renders for every later edit too (exportProgress.js).
  job.draining = withoutProgress(() => (async () => {
    // Not one synchronous step: with nothing to do, the finally below would
    // otherwise clear job.draining BEFORE this promise is stored in it.
    await null;
    try {
      while (job.want && job.doneKey !== job.want.key && job.failed?.key !== job.want.key) {
        const pass = await takeTurn(job);
        if (!pass) break;
        const { want } = pass;
        try {
          await runPass(job, want, pass);
          if (job.want?.key === want.key) job.doneKey = want.key;
        } catch (err) {
          // Cancelled by a newer project: the loop picks that one up. Anything
          // else is a real failure — recorded, and the export renders in one pass.
          // Stopped to give way to an export: it starts again on its turn.
          if (job.want?.key === want.key && !pass.stopped) {
            job.failed = { key: want.key, message: err.message };
            console.error(`[RenderCache] Background render failed: ${err.message}`);
          }
        } finally {
          passes.delete(pass);
          turnsChanged();
        }
      }
    } finally {
      job.passKey = null;
      job.draining = null;
    }
  })());
  return job.draining;
}

/** Each PNG's content hash, read once per pass. */
function fileHasher() {
  const memo = new Map();
  return (file) => {
    if (!file) return '';
    let h = memo.get(file);
    if (h === undefined) {
      try { h = sha1(fs.readFileSync(file)); } catch { h = 'missing'; }
      memo.set(file, h);
    }
    return h;
  };
}

/**
 * Every stream the compositor will read, by name: the caption track, the
 * keyword track, each layer run, and the object effects' streams. What a chunk
 * shows is decided by these, plus the settings outside them (see globalPart).
 */
function streamsOf(segments, opts) {
  const streams = [['captions', segments]];
  (opts.blendSegments || []).forEach((layer) => streams.push([`blend:${layer.mode}`, layer.segments || []]));
  (opts.layerRuns || []).forEach((run, i) => {
    const { segments: runSegments, ...rest } = run;
    streams.push([`run${i}:${JSON.stringify(rest)}`, runSegments || []]);
  });
  const fx = opts.objectEffects || {};
  ['overlay', 'background', 'subjectMask'].forEach((name) => {
    if (fx[name]?.length) streams.push([`fx:${name}`, fx[name]]);
  });
  (fx.masks || []).forEach((mask, i) => streams.push([`fx:mask${i}:${mask.sigma}`, mask.segments || []]));
  return streams;
}

/** Settings every chunk shares — a change here re-renders them all. */
function globalPart(source, opts, exportSize, hashFile) {
  let stat = null;
  try { stat = fs.statSync(source); } catch { /* fingerprinted as missing */ }
  const composition = opts.composition ? { ...opts.composition, files: undefined } : null;
  const compositionFiles = Object.fromEntries(Object.entries(opts.composition?.files || {}).map(([k, f]) => [k, hashFile(f)]));
  return JSON.stringify({
    // Not its modified time: a video put back after the server purged it (or
    // kept alive by a touch) is the same video.
    source: [source, stat?.size],
    exportSize,
    encoder: exportEncoderInUse(),
    frameRate: opts.frameRate,
    canvas: [opts.canvasWidth, opts.canvasHeight],
    composition,
    compositionFiles,
    // The video's own transform, keyframes and all: a window renders through
    // the WHOLE export's chain (videoTransformFilter.js's absoluteFrom), whose
    // canvas is sized from every keyframe — so any change re-renders all chunks.
    // Its length (timelineEnd, V2.9.27) only when it fades out: otherwise a
    // cut that shortens the video changed this and re-rendered every chunk.
    videoTransform: transformForHash(opts.videoTransform),
    textBlendMode: opts.textBlendMode,
    // The STRUCTURE of the layer stack (how many streams, which kinds) —
    // their contents are per chunk.
    captionLayerBlend: opts.captionLayerBlend || null,
    blendLayers: (opts.blendSegments || []).map((layer) => layer.mode)
  });
}

/** The video's transform as far as the picture depends on it: its length counts only for a fade out. */
function transformForHash(videoTransform) {
  if (!videoTransform) return null;
  if (normalizeFade(videoTransform.fadeOut) > 0) return videoTransform;
  const { timelineEnd, ...rest } = videoTransform;
  return rest;
}

/** The chunks of a video, on its frame grid. */
function planChunks(duration, fps) {
  const perChunk = Math.max(1, Math.round(CHUNK_SECONDS * fps));
  const totalFrames = Math.max(1, Math.ceil(duration * fps - 1e-6));
  const chunks = [];
  for (let first = 0, index = 0; first < totalFrames; first += perChunk, index += 1) {
    const frames = Math.min(perChunk, totalFrames - first);
    chunks.push({ index, start: first / fps, end: (first + frames) / fps, frames });
  }
  return chunks;
}

function chunkHash(chunk, globalHash, streams, hashFile, videoSegments = null) {
  const parts = streams.map(([name, segs]) => {
    const inside = [];
    for (const seg of segs) {
      if (seg.end <= chunk.start || seg.start >= chunk.end) continue;
      inside.push([
        Math.round((Math.max(seg.start, chunk.start) - chunk.start) * 1e4),
        Math.round((Math.min(seg.end, chunk.end) - chunk.start) * 1e4),
        hashFile(seg.file)
      ]);
    }
    return [name, inside];
  });
  // An edited video (V2.5.0): which pieces of the original this chunk shows.
  // Only the chunks a cut actually changes are rendered again — those before
  // it keep their pieces, and their fingerprint.
  const pieces = videoSegments
    ? sourcePiecesForRange(videoSegments, chunk.start, chunk.end).map((p) => [p.sourceIn.toFixed(6), p.sourceOut.toFixed(6), p.speed, p.keepPitch === false ? 0 : 1, p.blank ? 1 : 0])
    : null;
  return sha1(JSON.stringify(pieces ? [globalHash, chunk.frames, chunk.start.toFixed(6), parts, pieces] : [globalHash, chunk.frames, chunk.start.toFixed(6), parts]));
}

/**
 * The cache folder after a restart. The chunk list lives in memory, so a
 * server restart (nodemon, a crash) forgot every chunk on disk: they were
 * rendered again, and the old files and half-drawn frame folders piled up.
 * A chunk's file name carries its fingerprint (chunk-<index>-<hash>.mp4), so
 * a file that still matches the plan is simply taken back; every other chunk
 * file, and every frame folder but this pass's own, is deleted.
 */
function adoptAndSweep(job, chunks, keepFramesDir) {
  let entries = [];
  try { entries = fs.readdirSync(job.dir); } catch { return; }
  const wanted = new Map(chunks.map((c) => [`chunk-${String(c.index).padStart(4, '0')}-${c.hash.slice(0, 10)}.mp4`, c]));
  const kept = new Set([...job.chunks.values()].map((c) => path.basename(c.file)));
  for (const name of entries) {
    const full = path.join(job.dir, name);
    if (/^chunk-\d{4}-[0-9a-f]{10}\.mp4$/.test(name)) {
      const c = wanted.get(name);
      if (c && !job.chunks.get(c.index)) {
        job.chunks.set(c.index, { hash: c.hash, file: full });
        kept.add(name);
      }
      if (!kept.has(name) && !wanted.has(name)) fs.rm(full, { force: true }, () => {});
    } else if (/^frames-\d+$/.test(name) && full !== keepFramesDir) {
      fs.rm(full, { recursive: true, force: true }, () => {});
    }
  }
}

/** One pass: draw the frames, fingerprint every chunk, render the changed ones. */
async function runPass(job, want, pass) {
  const cancelled = () => pass.stopped || job.want?.key !== want.key;
  const passStart = Date.now();
  fs.mkdirSync(job.dir, { recursive: true });
  const framesDir = path.join(job.dir, `frames-${Date.now()}`);
  try {
    if (cancelled()) throw new Error('cancelled');
    // The drawing's own count, for an export waiting on this pass (renderFromChunks).
    job.drawing = { key: want.key, progress: localProgress() };
    const prepared = await runInProgress(job.drawing.progress, () => prepareGraphicsRender(want.videoPath, want.words, want.styles, framesDir, {
      exportSize: want.exportSize,
      hdSourcePath: path.join(job.dir, 'source-1080p.mp4'),
      // Nobody waiting yet: fewer helpers draw, and below normal priority (drawHelpers.js).
      isBackground: () => !want.urgent
    })).finally(() => { job.drawing = null; });
    if (!prepared) throw new Error('The graphics renderer cannot take this project; the export renders it in one pass.');
    if (cancelled()) throw new Error('cancelled');
    const { source, segments, compositeOpts } = prepared;
    const fps = frameRateValue(compositeOpts.frameRate) || 50;
    const hashFile = fileHasher();
    const streams = streamsOf(segments, compositeOpts);
    const globalHash = sha1(globalPart(source, compositeOpts, want.exportSize, hashFile));
    // A chunk is frames only: what it shows is the PICTURE's pieces (V2.9.24).
    const chunks = planChunks(compositeOpts.duration, fps).map((c) => ({ ...c, hash: chunkHash(c, globalHash, streams, hashFile, compositeOpts.pictureSegments || compositeOpts.videoSegments) }));
    job.plan = { exportSize: want.exportSize, chunks, audio: compositeOpts.audio, hasSourceAudio: compositeOpts.hasSourceAudio, duration: compositeOpts.duration, videoSegments: compositeOpts.videoSegments || null, soundCrossfades: compositeOpts.soundCrossfades || [] };
    adoptAndSweep(job, chunks, framesDir);
    const stale = chunks.filter((c) => {
      const have = job.chunks.get(c.index);
      return !(have && have.hash === c.hash && fs.existsSync(have.file));
    });
    console.log(`[RenderCache] Frames drawn in ${Date.now() - passStart}ms; ${stale.length} of ${chunks.length} chunks to render${want.urgent ? ' (export waiting)' : ''}.`);
    for (const chunk of stale) {
      if (cancelled()) throw new Error('cancelled');
      const file = path.join(job.dir, `chunk-${String(chunk.index).padStart(4, '0')}-${chunk.hash.slice(0, 10)}.mp4`);
      const chunkStart = Date.now();
      await compositeGraphicsCaptionTrack(source, segments, file, {
        ...compositeOpts,
        audio: null,
        window: { start: chunk.start, frames: chunk.frames },
        // Below normal priority until an export is waiting on it.
        lowPriority: !want.urgent,
        onSpawn: (proc) => { job.proc = proc; }
      });
      job.proc = null;
      const old = job.chunks.get(chunk.index);
      job.chunks.set(chunk.index, { hash: chunk.hash, file });
      if (old && old.file !== file) fs.rm(old.file, { force: true }, () => {});
      console.log(`[RenderCache] Chunk ${chunk.index + 1}/${chunks.length} (${chunk.start.toFixed(1)}s) in ${Date.now() - chunkStart}ms`);
    }
    // Chunks past the end of a shorter project are no longer part of it.
    for (const [index, have] of job.chunks) {
      if (index >= chunks.length) { job.chunks.delete(index); fs.rm(have.file, { force: true }, () => {}); }
    }
  } finally {
    job.proc = null;
    fs.rm(framesDir, { recursive: true, force: true }, () => {});
  }
}

/**
 * EXPORT from the cache: brings it up to date with this exact project (at
 * normal priority — the editor is waiting), then joins the chunks and adds
 * the sound. Resolves true with the file written, false when the cache cannot
 * produce it (the caller then renders in one pass, as before).
 *
 * `stillAt` (V2.9.139): one frame of that same video, at this second, written to
 * `outputPath` as a picture instead: a cover that is exactly what is exported.
 */
export async function renderFromChunks(baseName, { videoPath, soundPath = null, words, styles, exportSize, dir, outputPath, stillAt = null }) {
  const job = jobFor(baseName, dir);
  const key = projectKey(words, styles, exportSize);
  if (job.want?.key !== key) {
    requestPrerender(baseName, { videoPath, words, styles, exportSize, dir });
  }
  job.want.urgent = true;
  const turn = { job };
  exporting.add(turn);
  giveWayTo(job);
  turnsChanged(); // this project's own pass, if it was waiting
  // Swept while idle: the export brings the chunks back rather than giving up on them.
  forgetIfSwept(job);
  // A chunk already rendering for this project: up to normal priority now.
  if (job.proc) {
    try { os.setPriority(job.proc.pid, os.constants.priority.PRIORITY_NORMAL); } catch { /* stays low */ }
  }
  // Progress (V2.9.16): the pieces finished, out of all of them, while the
  // background renderer completes them.
  const progressJob = currentProgressJob();
  const watch = progressJob ? setInterval(() => {
    if (progressJob.cancelled) return;
    // Still drawing this project's frames: the parts drawn, as they are.
    if (job.drawing?.key === key) {
      const d = job.drawing.progress.state;
      if (d.stage === 'frames' && d.total) {
        try { reportProgress({ stage: 'frames', done: d.done, total: d.total, unit: 'parts', frames: d.frames }, progressJob); } catch { /* cancelled */ }
      }
      return;
    }
    const total = job.plan?.chunks?.length || 0;
    if (!total) return;
    const done = job.plan.chunks.filter((c) => job.chunks.get(c.index)?.hash === c.hash).length;
    try { reportProgress({ stage: 'chunks', done, total, unit: 'pieces' }, progressJob); } catch { /* cancelled */ }
  }, 250) : null;
  try {
    // A cancel stops the wait at once; the background pass carries on for the cache.
    await (progressJob ? Promise.race([drain(job), progressJob.whenCancelled]) : drain(job));
  } finally {
    if (watch) clearInterval(watch);
    exporting.delete(turn);
    if (job.want?.key === key && progressJob?.cancelled) job.want.urgent = false;
    turnsChanged();
  }
  if (progressJob?.cancelled) throw new ExportCancelled();
  if (job.doneKey !== key) return false; // failed, or a newer project arrived meanwhile
  const plan = job.plan;
  const files = plan.chunks.map((c) => job.chunks.get(c.index));
  if (!files.every((f, i) => f && f.hash === plan.chunks[i].hash && fs.existsSync(f.file))) return false;
  if (stillAt != null) { await stillFrom(plan.chunks, files.map((f) => f.file), stillAt, outputPath); return true; }
  const joinStart = Date.now();
  // The voice's own finished sound (V2.9.128, voiceJobs.js) in place of the file's; and the tracks' finished files.
  const sounded = { ...plan, ...(soundPath ? { hasSourceAudio: true, sourceSound: true } : {}), ...(plan.audio ? { audio: await withVoiceTracks(plan.audio) } : {}) };
  await joinChunks(files.map((f) => f.file), soundPath || videoPath, sounded, outputPath, progressJob);
  console.log(`[RenderCache] Joined ${files.length} chunks and mixed the sound in ${Date.now() - joinStart}ms`);
  return true;
}

/** The frame showing at `at` seconds, as a JPG in the colours a player shows it in. */
async function stillFrom(chunks, files, at, outputPath) {
  const i = Math.max(0, chunks.findLastIndex((c) => c.start <= at + 1e-6)); const c = chunks[i];
  const frame = Math.min(c.frames - 1, Math.max(0, Math.floor(((at - c.start) * c.frames) / (c.end - c.start) + 1e-4)));
  const ask = (args) => new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, ['-hide_banner', ...args]); let said = '';
    proc.stderr.on('data', (d) => { said = (said + d).slice(0, 20000); });
    proc.on('error', reject); proc.on('close', (code) => resolve({ code, said }));
  });
  const { said } = await ask(['-i', files[i]]); const line = said.match(/Video:[^\n]*/)?.[0] || '';
  // Unmarked video is read as a player reads it: HD one way, smaller the other.
  const [w, h] = (line.match(/(\d{2,5})x(\d{2,5})/) || []).slice(1).map(Number);
  const hdr = /arib-std-b67|smpte2084/.test(line); const hd = /bt709/.test(line) || (!/smpte170m|bt470bg/.test(line) && Math.max(w, h) >= 1280);
  const { code, said: why } = await ask(['-v', 'error', '-y', '-i', files[i], '-vf', `select=eq(n\\,${frame}),${hdr ? `${TO_SDR},` : ''}scale=in_color_matrix=${hdr || hd ? 'bt709' : 'bt601'}:out_color_matrix=bt601:out_range=full,format=yuvj444p`, '-frames:v', '1', '-q:v', '2', '-update', '1', outputPath]);
  if (code !== 0) throw new Error(`The picture could not be written: ${why.slice(-300)}`);
}

/** The chunks end to end (no re-encode), with the sound of the whole mixed once. */
function joinChunks(files, videoPath, plan, outputPath, progressJob = null) {
  return new Promise((resolve, reject) => {
    const listPath = path.join(os.tmpdir(), `bhynd-chunks-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
    fs.writeFileSync(listPath, files.map((f) => `file '${f.replace(/\\/g, '/').replace(/'/g, `'\\''`)}'`).join('\n'), 'utf8');
    // Input 0 is the ORIGINAL — the sound mix reads its audio as [0:a] — and
    // input 1 the joined chunks.
    // An edited video's sound is its pieces cut out of input 0 (the
    // original, not seeked) and joined, faded at each cut — the same graph
    // the one-pass export builds (backend/utils/editedSource.js).
    const pieces = plan.videoSegments ? sourcePiecesForRange(plan.videoSegments, 0, plan.duration) : null;
    const inputArgs = ['-y', '-i', videoPath, '-f', 'concat', '-safe', '0', '-i', listPath];
    const audioMix = plan.audio && plan.duration
      ? buildAudioMixGraph(plan.audio, { duration: plan.duration, hasSourceAudio: plan.hasSourceAudio !== false, firstInputIndex: 2, sourceLabel: pieces ? '[aedit]' : '[0:a]' })
      : null;
    if (audioMix) inputArgs.push(...audioMix.inputArgs);
    const editAudio = pieces && plan.hasSourceAudio !== false && (audioMix ? audioMix.usesSourceAudio : true);
    const stages = [...(editAudio ? audioJoinStages(pieces, 0, '[aedit]', plan.soundCrossfades) : []), ...(audioMix ? audioMix.filterStages : [])];
    const args = [
      ...inputArgs,
      ...(stages.length ? ['-filter_complex', stages.join(';')] : []),
      '-map', '1:v',
      ...(audioMix
        ? ['-map', audioMix.outputLabel, ...EXPORT_AUDIO, '-ar', '48000', '-ac', '2']
        : pieces
          ? (editAudio ? ['-map', '[aedit]', ...EXPORT_AUDIO, '-ar', '48000', '-ac', '2'] : [])
          : ['-map', '0:a?', ...(plan.sourceSound ? [...EXPORT_AUDIO, '-ar', '48000', '-ac', '2'] : ['-c:a', 'copy'])]),
      '-c:v', 'copy',
      '-t', plan.duration.toFixed(6),
      outputPath
    ];
    const proc = spawn(ffmpegPath, args);
    trackFfmpeg(proc, plan.duration, 'join', progressJob);
    const tail = [];
    proc.stderr.on('data', (d) => { tail.push(d.toString()); if (tail.length > 30) tail.shift(); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      try { fs.unlinkSync(listPath); } catch { /* best effort */ }
      if (code === 0) resolve(outputPath);
      else reject(new Error(`Joining the chunks failed (${code}): ${tail.join('').slice(-400)}`));
    });
  });
}

/** Forget a job's cache (a new upload under the same name, or cleanup). */
export function dropRenderCache(baseName) {
  const job = jobs.get(baseName);
  if (!job) return;
  job.want = null;
  for (const pass of passes) if (pass.job === job) pass.stop();
  turnsChanged();
  jobs.delete(baseName);
  fs.rm(job.dir, { recursive: true, force: true }, () => {});
}
