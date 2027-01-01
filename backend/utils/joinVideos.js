/**
 * SEVERAL VIDEOS PUT TOGETHER (V2.9.139) into one file the editor and the
 * exporter use like any upload. Everything else in the app (the edit list,
 * captions, proxies, exports) works on ONE original, so the videos become one,
 * and the editor marks a cut where each begins: every video is then a piece of
 * its own on the strip, to move, trim or delete.
 *
 * THE FIRST VIDEO DECIDES the frame rate and, unless a shape is asked for
 * (V2.9.142), the shape (at most 1080p). A video of another shape is shown
 * whole, over a blurred copy of itself, or with `fill` covers the frame. A video with no sound is
 * silent for its length. Each is made exactly its own number of frames long and
 * its sound exactly as long as those frames, so the sound cannot drift from the
 * picture however many there are.
 *
 * ADDING ONE LATER puts it after the project's own original, never before it:
 * every moment the project's captions, cuts and effects are written in stays
 * where it was.
 */
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { probeVideo, PROXY_LONG_SIDE } from './proxyVideo.js';
import { ON_FILE_CLOCK } from './soundClock.js';
import { MAX_JOINED_VIDEOS } from '../../shared/uploadLimits.js';

const RATE = 48000;
/** The frame rates video is made in, as ffmpeg takes them. */
const RATES = [[23.976, '24000/1001'], [24, '24'], [25, '25'], [29.97, '30000/1001'], [30, '30'], [50, '50'], [59.94, '60000/1001'], [60, '60']];

/** A phone's "29.98" or "120" as a steady rate the export can keep: { value, text }. */
export function steadyRate(fps) {
  const f = Number(fps) > 0 ? Math.min(60, Math.max(10, Number(fps))) : 30;
  const [near, text] = RATES.reduce((a, b) => (Math.abs(b[0] - f) < Math.abs(a[0] - f) ? b : a));
  if (Math.abs(near - f) > 0.6) return { value: Math.round(f), text: String(Math.round(f)) };
  const [n, d = 1] = text.split('/').map(Number);
  return { value: n / d, text };
}

/** How a video is shown, once turned the right way up. */
const shown = (info) => (info.rotation % 180 ? { w: info.height, h: info.width } : { w: info.width, h: info.height });

/** The shapes that can be asked for, width to height. */
export const JOIN_SHAPES = { '9:16': 9 / 16, '4:5': 4 / 5, '1:1': 1, '16:9': 16 / 9 };

/** What the joined file is, from its first video and the shape asked for: { width, height, rate }. */
export function joinShape(first, asked = null) {
  let { w, h } = shown(first);
  const ratio = JOIN_SHAPES[asked];
  if (ratio) { const long = Math.max(w, h); w = ratio < 1 ? long * ratio : long; h = ratio < 1 ? long : long / ratio; }
  const k = Math.min(1, PROXY_LONG_SIDE / Math.max(w, h));
  const even = (n) => Math.max(2, Math.round((n * k) / 2) * 2);
  return { width: even(w), height: even(h), rate: steadyRate(first.fps) };
}

/** A phone's HDR brought to the colours every screen shows. */
export const TO_SDR = 'zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv';

/** The colours a video says it is in, read from the same banner as the rest: { hdr, tagged }. */
function coloursOf(file) {
  return new Promise((resolve) => {
    const proc = spawn(ffmpegPath, ['-hide_banner', '-i', file]); let s = '';
    proc.stderr.on('data', (d) => { s += d; });
    proc.on('error', () => resolve({ hdr: false, tagged: false }));
    proc.on('close', () => {
      const line = s.match(/Video:[^\n]*/)?.[0] || '';
      resolve({ hdr: /(arib-std-b67|smpte2084)/.test(line), tagged: /bt709|bt601|smpte170m|bt470|bt2020|smpte240m|fcc/.test(line) });
    });
  });
}

/**
 * ONE SET OF COLOURS FOR THE WHOLE FILE (V2.9.142). Two cameras of one phone can
 * disagree (the front one full range, the back one not). Left as they were, the
 * file changed its colours part way: the picture shifted there, and an export
 * with a cut after that point never finished (ffmpeg waits for ever when an
 * input changes its colours inside a join). A video that says nothing is
 * read as players read it: by its size.
 */
function oneColour({ hdr, tagged, width, height }, toSdr) {
  if (hdr && !toSdr) return 'scale=out_range=tv,format=yuv420p,setparams=range=tv';
  const is = tagged ? '' : `setparams=colorspace=${Math.min(width, height) < 720 ? 'smpte170m' : 'bt709'},`;
  return `${is}scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709`;
}

/** The picture's filters: one steady rate, the right colours, fitted to the shape. */
function pictureFilter(info, shape, frames, { toSdr, fill }) {
  const { w, h } = shown(info); const { width: W, height: H, rate } = shape;
  const start = `[0:v:0]fps=${rate.text}:start_time=0,${toSdr ? `${TO_SDR},` : ''}${oneColour(info, toSdr)}`;
  const end = `setsar=1,tpad=stop=${frames}:stop_mode=clone,trim=end_frame=${frames}[v]`;
  if (Math.abs(w / h - W / H) / (W / H) < 0.02) return `${start},scale=${W}:${H},${end}`;
  if (fill) return `${start},scale=${W}:${H}:force_original_aspect_ratio=increase:force_divisible_by=2,crop=${W}:${H},${end}`;
  const sw = Math.max(2, Math.round(W / 16) * 2); const sh = Math.max(2, Math.round(H / 16) * 2);
  return `${start},split[a][b];[a]scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=${sw}:${sh},gblur=sigma=6,eq=brightness=-0.08,scale=${W}:${H}[bg];`
    + `[b]scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,${end}`;
}

function run(args, { onSpawn, onSeconds } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', '-y', ...args]);
    onSpawn?.(proc);
    let err = '';
    proc.stdout.on('data', (d) => { const m = [...d.toString().matchAll(/out_time_us=(\d+)/g)].at(-1); if (m) onSeconds?.(+m[1] / 1e6); });
    proc.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${err.slice(-500)}`))));
  });
}

/**
 * Joins `files` in order into `output`. Resolves { duration, starts, width,
 * height }: where each video begins, in seconds. `dir` holds the parts while
 * it works (removed afterwards). An error about ONE video carries `index`.
 */
export async function joinVideos(files, output, { dir, shape: asked = null, fill = false, onProgress, onSpawn, signal } = {}) {
  if (files.length < 2 || files.length > MAX_JOINED_VIDEOS) throw new Error('Between 2 and 20 videos can be joined.');
  const stop = () => { if (signal?.aborted) throw Object.assign(new Error('Stopped.'), { cancelled: true }); };
  const infos = [];
  for (const [index, file] of files.entries()) {
    const info = await probeVideo(file).catch(() => null);
    if (!info || !(info.duration > 0)) throw Object.assign(new Error('One of the videos could not be read.'), { index });
    infos.push({ ...info, ...(await coloursOf(file)) });
  }
  stop();
  const shape = joinShape(infos[0], asked); const { rate } = shape;
  const mixed = infos.some((i) => i.hdr) && !infos.every((i) => i.hdr);
  const frames = infos.map((i) => Math.max(1, Math.round(i.duration * rate.value)));
  const total = frames.reduce((a, b) => a + b, 0);
  fs.mkdirSync(dir, { recursive: true });
  try {
    let before = 0;
    for (const [i, file] of files.entries()) {
      const seconds = frames[i] / rate.value; const samples = Math.round(seconds * RATE);
      try {
        await run([
          '-i', file, ...(infos[i].hasAudio ? [] : ['-f', 'lavfi', '-i', `anullsrc=r=${RATE}:cl=stereo`]),
          '-filter_complex', `${pictureFilter(infos[i], shape, frames[i], { toSdr: mixed && infos[i].hdr, fill })};[${infos[i].hasAudio ? 0 : 1}:a:0]${infos[i].hasAudio ? `${ON_FILE_CLOCK},` : ''}aresample=${RATE},aformat=sample_fmts=s16:channel_layouts=stereo,apad=whole_len=${samples},atrim=end_sample=${samples}[a]`,
          '-map', '[v]', '-frames:v', String(frames[i]), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p', '-g', '30', '-video_track_timescale', '90000', '-an', path.join(dir, `${i}.mp4`),
          '-map', '[a]', '-c:a', 'pcm_s16le', path.join(dir, `${i}.wav`)
        ], { onSpawn, onSeconds: (s) => onProgress?.(Math.min(0.96, ((before + Math.min(frames[i], s * rate.value)) / total) * 0.96)) });
      } catch (err) { stop(); throw Object.assign(err, { index: i }); }
      stop(); before += frames[i];
    }
    const list = (ext) => { const f = path.join(dir, `${ext}.txt`); fs.writeFileSync(f, files.map((_, i) => `file '${i}.${ext}'`).join('\n')); return ['-f', 'concat', '-safe', '0', '-i', f]; };
    const partial = path.join(dir, 'joined.mp4');
    await run([...list('mp4'), ...list('wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', partial], { onSpawn });
    stop();
    fs.renameSync(partial, output);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  onProgress?.(1);
  let at = 0;
  return { width: shape.width, height: shape.height, fps: rate.value, duration: total / rate.value, starts: frames.map((f) => { const s = at / rate.value; at += f; return s; }) };
}
