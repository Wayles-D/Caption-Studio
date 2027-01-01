/**
 * EDITING PROXIES — a browser-safe copy of the uploaded video for the editor
 * to play, while the original stays untouched as the export master.
 *
 * WHY. Phones record HEVC (H.265), often 4K, often stored sideways with a
 * rotation tag. Browsers disagree on HEVC: on this Windows machine Chrome
 * decodes it on the GPU, Firefox cannot decode it at all without a paid
 * Windows codec — so a user on Firefox imported a video and got no picture
 * and no sound, only the separately-played sound effects. And even where 4K
 * HEVC does play, scrubbing it on integrated graphics is slow. Every serious
 * editor (Premiere, Resolve) solves this the same way: edit on a light proxy,
 * render the export from the original. That is what this does.
 *
 * THE PROXY: H.264 (every browser), long side at most 1920, rotation BAKED IN
 * (no tag left for a player to apply twice), AAC audio, faststart.
 *
 * THE SOUND ON THE FILE'S CLOCK (V2.9.79): a browser plays a file's sound
 * samples one after another and ignores where its timestamps skip or drift
 * (measured in Chrome: a beep stamped 2.37 s heard at 2.07 s after a phone's
 * 0.3 s recording hiccup), while the export, the word times and the pause
 * finder go by the timestamps (soundClock.js). Every proxy's sound is put on
 * the file's clock, and a video the browser could play as it is still gets a
 * quick copy (picture copied untouched, sound re-timed) when its sound strays
 * by more than a frame — so what is heard while editing is what is exported.
 *
 * TWO ENCODERS, tried in order:
 *   1. Intel Quick Sync, entirely on the GPU — decode, rotate, scale, encode.
 *      Measured on a real 3.5-minute 4K iPhone clip: 61 seconds.
 *   2. Software (libx264), when the GPU path is unavailable — a cloud server
 *      will usually have no Intel GPU. Same clip: 3m54s. Slower, always works.
 * The GPU result was checked pixel-for-pixel against the software one (mean
 * difference 0.4/255). Two traps cost a try each and are why the rotation is
 * handled by hand below: with hardware frames ffmpeg's automatic rotation
 * silently stops, AND it still copies the source's rotation tag — so the
 * first attempt played sideways, rotated twice. vpp_qsv also SCALES BEFORE
 * it transposes, so its w/h are the pre-rotation size, or the result is
 * squashed.
 */
import fs from 'fs';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { ON_FILE_CLOCK, SOUND_CLOCK_TOLERANCE, soundClockStray } from './soundClock.js';

/** The proxy's long side. Plenty for an editing preview; 4K stays in the original. */
export const PROXY_LONG_SIDE = 1920;

/**
 * What the video is: codec, stored size, display rotation, duration.
 * Read from ffmpeg's own banner (the same way graphicsCompositor's
 * getVideoInfo does) so no extra probe binary is needed.
 */
export function probeVideo(inputPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, ['-hide_banner', '-i', inputPath]);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', () => {
      const video = stderr.match(/Stream #\d+:\d+[^\n]*?Video: (\w+)[^\n]*?(\d{2,5})x(\d{2,5})/);
      if (!video) return reject(new Error(`Not a readable video: ${inputPath}`));
      const after = stderr.slice(stderr.indexOf(video[0]) + video[0].length);
      const nextStream = after.search(/Stream #\d+:\d+/);
      const block = nextStream === -1 ? after : after.slice(0, nextStream);
      const rot = block.match(/rotation of (-?\d+(?:\.\d+)?) degrees/i) || block.match(/rotate\s*:\s*(-?\d+)/i);
      // ffmpeg reports the rotation needed to DISPLAY it, counter-clockwise
      // positive: an iPhone held upright reads "-90". Normalised to 0/90/180/270.
      const rotation = rot ? ((Math.round(parseFloat(rot[1]) / 90) * 90 % 360) + 360) % 360 : 0;
      const dur = stderr.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/);
      resolve({
        codec: video[1].toLowerCase(),
        width: parseInt(video[2], 10),
        height: parseInt(video[3], 10),
        rotation,
        duration: dur ? (+dur[1]) * 3600 + (+dur[2]) * 60 + parseFloat(dur[3]) : null,
        fps: Number(block.match(/([\d.]+) fps\b/)?.[1]) || Number(block.match(/([\d.]+) tbr\b/)?.[1]) || null,
        hasAudio: /Stream #\d+:\d+[^\n]*Audio:/.test(stderr)
      });
    });
  });
}

/**
 * Whether the browser can be trusted with the original as it is. H.264 at
 * proxy size or under plays everywhere (and every browser honours an H.264
 * rotation tag); anything else — HEVC, ProRes, 4K — gets a proxy.
 */
export function needsProxy(info) {
  const longSide = Math.max(info.width, info.height);
  return !(info.codec === 'h264' && longSide <= PROXY_LONG_SIDE);
}

/** The size to scale to, in STORED orientation (before any rotation), even, never upscaled. */
function storedTargetSize(info) {
  const longSide = Math.max(info.width, info.height);
  const k = Math.min(1, PROXY_LONG_SIDE / longSide);
  const even = (n) => Math.max(2, Math.round((n * k) / 2) * 2);
  return { w: even(info.width), h: even(info.height) };
}

/** vpp_qsv's transpose for a display rotation; null when none is needed. */
function qsvTranspose(rotation) {
  // "rotation of -90" (normalised 270) is an iPhone held upright: turn clockwise.
  return { 0: null, 90: 'cclock', 180: 'reversal', 270: 'clock' }[rotation] ?? null;
}

function run(args, onSpawn) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    onSpawn?.(proc);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); if (stderr.length > 20000) stderr = stderr.slice(-10000); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-600)}`))));
  });
}

const AUDIO = ['-af', ON_FILE_CLOCK, '-c:a', 'aac', '-b:a', '128k'];
/**
 * A keyframe every 30 frames (V2.5.0). The encoders' own default spaces them
 * seconds apart, and a seek has to decode from the keyframe before it — so
 * jumping the preview across a cut (src/js/cutPlayback.js) or scrubbing could
 * decode several seconds of video to show one frame. A second at most now.
 */
const SHORT_GOP = ['-g', '30'];
const CONTAINER = ['-movflags', '+faststart'];

/** All on the Intel GPU. Throws when Quick Sync is unavailable — the caller falls back. */
function proxyOnGpu(input, output, info, onSpawn) {
  const { w, h } = storedTargetSize(info);
  const transpose = qsvTranspose(info.rotation);
  const vpp = `vpp_qsv=${transpose ? `transpose=${transpose}:` : ''}w=${w}:h=${h}`;
  return run([
    '-hide_banner', '-loglevel', 'error', '-stats', '-y',
    // Rotation is applied by hand (the transpose above), so the automatic one
    // is switched off AND the source's tag is zeroed — otherwise players
    // rotate a second time.
    '-noautorotate', '-display_rotation:v:0', '0',
    '-hwaccel', 'qsv', '-hwaccel_output_format', 'qsv',
    '-i', input,
    '-vf', vpp,
    '-c:v', 'h264_qsv', '-global_quality', '25', ...SHORT_GOP,
    ...(info.hasAudio ? AUDIO : ['-an']),
    ...CONTAINER, output
  ], onSpawn);
}

/** Software: slower, works anywhere. ffmpeg's own autorotate bakes the rotation in. */
function proxyOnCpu(input, output, info, onSpawn) {
  const long = PROXY_LONG_SIDE;
  return run([
    '-hide_banner', '-loglevel', 'error', '-stats', '-y',
    '-i', input,
    '-vf', `scale='if(gt(iw,ih),min(${long},iw),-2)':'if(gt(iw,ih),-2,min(${long},ih))'`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', ...SHORT_GOP,
    ...(info.hasAudio ? AUDIO : ['-an']),
    ...CONTAINER, output
  ], onSpawn);
}

/**
 * THE 1080p EXPORT'S SOURCE — the original shrunk to 1080p once, at a HIGH
 * quality (the proxy's own is tuned for editing, not for publishing): the
 * export then runs on it at a quarter of the pixels. Same GPU route as the
 * proxy (decode, rotate and scale never leave the GPU — measured at ~0.4x
 * real time for 4K portrait HEVC), software if Quick Sync is unavailable.
 */
export async function makeExportSource(input, output, info) {
  const t0 = Date.now();
  const audio = info.hasAudio ? ['-af', ON_FILE_CLOCK, '-c:a', 'aac', '-b:a', '192k'] : ['-an'];
  const { w, h } = storedTargetSize(info);
  if (gpuWorthTrying()) {
    try {
      const transpose = qsvTranspose(info.rotation);
      await run([
        '-hide_banner', '-loglevel', 'error', '-stats', '-y',
        '-noautorotate', '-display_rotation:v:0', '0',
        '-hwaccel', 'qsv', '-hwaccel_output_format', 'qsv',
        '-i', input,
        '-vf', `vpp_qsv=${transpose ? `transpose=${transpose}:` : ''}w=${w}:h=${h}`,
        '-c:v', 'h264_qsv', '-global_quality', '16',
        ...audio, ...CONTAINER, output
      ]);
      return { engine: 'gpu', seconds: +((Date.now() - t0) / 1000).toFixed(1) };
    } catch (err) {
      gpuFailedAt = Date.now();
      console.warn(`[Export] GPU failed for the 1080p source, using software for the next ${GPU_RETRY_MINUTES} minutes: ${String(err.message).split('\n')[0]}`);
      try { fs.unlinkSync(output); } catch { /* nothing written */ }
    }
  }
  const long = PROXY_LONG_SIDE;
  await run([
    '-hide_banner', '-loglevel', 'error', '-stats', '-y',
    '-i', input,
    '-vf', `scale='if(gt(iw,ih),min(${long},iw),-2)':'if(gt(iw,ih),-2,min(${long},ih))'`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p',
    ...audio, ...CONTAINER, output
  ]);
  return { engine: 'cpu', seconds: +((Date.now() - t0) / 1000).toFixed(1) };
}

/**
 * When the GPU path last failed. Remembered so a machine without Quick Sync
 * does not pay a failed attempt on every upload, but only for a while: one
 * failure under load (other encodes holding the GPU) used to switch this
 * server to software for good — a 3.5-minute 4K clip then took 13 minutes
 * instead of about 2, and every export after it was slower too.
 * BHYND_PROXY_GPU=0 switches the GPU off for good.
 */
const GPU_RETRY_MINUTES = 10;
const gpuDisabled = process.env.BHYND_PROXY_GPU === '0';
let gpuFailedAt = 0;
const gpuWorthTrying = () => !gpuDisabled && Date.now() - gpuFailedAt > GPU_RETRY_MINUTES * 60 * 1000;

/**
 * A browser-safe video whose sound strays from its clock (V2.9.79): the
 * picture copied as it is (seconds, not minutes), the sound re-timed.
 */
export async function makeSoundOnClockCopy(input, output, { onSpawn } = {}) {
  const t0 = Date.now();
  await run(['-hide_banner', '-loglevel', 'error', '-stats', '-y', '-i', input, '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy', ...AUDIO, ...CONTAINER, output], onSpawn);
  return { engine: 'copy', seconds: +((Date.now() - t0) / 1000).toFixed(1) };
}

/**
 * Makes the proxy. Resolves to { engine: 'gpu'|'cpu', seconds }.
 * Partial output from a failed attempt is removed before the next one.
 */
export async function makeProxy(input, output, info, { onSpawn } = {}) {
  const t0 = Date.now();
  if (gpuWorthTrying()) {
    try {
      await proxyOnGpu(input, output, info, onSpawn);
      return { engine: 'gpu', seconds: +((Date.now() - t0) / 1000).toFixed(1) };
    } catch (err) {
      gpuFailedAt = Date.now();
      console.warn(`[Proxy] GPU encoder failed, using software for the next ${GPU_RETRY_MINUTES} minutes: ${String(err.message).split('\n')[0]}`);
      try { fs.unlinkSync(output); } catch { /* nothing written */ }
    }
  }
  await proxyOnCpu(input, output, info, onSpawn);
  return { engine: 'cpu', seconds: +((Date.now() - t0) / 1000).toFixed(1) };
}

// --- Jobs ---------------------------------------------------------------------
// One proxy job per upload, run in the BACKGROUND: the upload's response does
// not wait for it (transcription and the proxy run side by side), and the
// editor asks for its status until it is ready.

const jobs = new Map(); // baseName -> { status, file, engine, seconds, error, share }

/** How far ffmpeg is through a video `duration` seconds long, 0 to 0.99; null when what it printed does not say. */
export function shareDone(printed, duration) {
  const at = [...String(printed).matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)].pop();
  if (!at || !(duration > 0)) return null;
  return Math.round(Math.max(0, Math.min(0.99, ((+at[1]) * 3600 + (+at[2]) * 60 + parseFloat(at[3])) / duration)) * 100) / 100;
}

export function startProxyJob(baseName, input, output) {
  const job = { status: 'pending', file: output, engine: null, seconds: null, error: null, share: null };
  jobs.set(baseName, job);
  (async () => {
    try {
      const info = await probeVideo(input);
      const stray = info.hasAudio ? await soundClockStray(input).catch(() => 0) : 0;
      const soundOff = stray > SOUND_CLOCK_TOLERANCE;
      if (!needsProxy(info) && !soundOff) {
        job.status = 'not-needed';
        return;
      }
      if (soundOff) console.log(`[Proxy] [${baseName}] The sound strays ${stray}s from the file's clock: played on it.`);
      const onSpawn = (proc) => proc.stderr.on('data', (d) => { const share = shareDone(d, info.duration); if (share != null) job.share = share; });
      const result = needsProxy(info) ? await makeProxy(input, output, info, { onSpawn }) : await makeSoundOnClockCopy(input, output, { onSpawn });
      Object.assign(job, { status: 'ready', ...result });
      console.log(`[Proxy] [${baseName}] Ready in ${result.seconds}s on the ${result.engine.toUpperCase()}.`);
    } catch (err) {
      job.status = 'failed';
      job.error = String(err.message || err).split('\n')[0];
      console.error(`[Proxy] [${baseName}] Failed:`, job.error);
    }
  })();
  return job;
}

export function getProxyJob(baseName) {
  return jobs.get(baseName) || null;
}

export function forgetProxyJob(baseName) {
  jobs.delete(baseName);
}
