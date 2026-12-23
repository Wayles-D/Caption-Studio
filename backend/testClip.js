/**
 * The short clip the real-export tests work on (test_cut_export.js,
 * test_edited_fallback.js, test_render_cache.js): cut from the video given, or
 * made here when none is, so they run anywhere.
 *
 * Constant 30 fps, picture and sound re-encoded and both starting at exactly
 * 0. Those tests compare frames by index, and a clip whose picture starts a
 * moment late (what `-ss` with a copy, or without resetting the timestamps,
 * leaves) puts one export a frame off the other before anything is tested.
 */
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';

/** Ten bands down the frame, light or dark: the frame's number in binary. No two alike, neighbours least of all. */
export function countingFrames(count, rate = '30') {
  const W = 90, H = 160;
  const frames = Buffer.alloc(W * H * count, 40);
  for (let f = 0; f < count; f++) {
    for (let bit = 0; bit < 10; bit++) if ((f >> bit) & 1) frames.fill(200, (f * H + bit * 16) * W, (f * H + (bit + 1) * 16) * W);
  }
  return { frames, args: ['-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${W}x${H}`, '-r', String(rate), '-i', 'pipe:0'] };
}

/** The numbers a made clip's frames carry, read back from any export of it. */
export function readFrameNumbers(file) {
  const W = 90, H = 160;
  const out = spawnSync(ffmpegPath, ['-v', 'error', '-i', file, '-vf', `scale=${W}:${H}`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 28 }).stdout;
  return Array.from({ length: Math.floor(out.length / (W * H)) }, (_, f) => {
    let n = 0;
    // At the left edge, clear of the captions.
    for (let bit = 0; bit < 10; bit++) if (out[f * W * H + (bit * 16 + 8) * W + 3] > 120) n |= 1 << bit;
    return n;
  });
}

export function makeTestClip(dir, { src = null, startAt = 0, seconds }) {
  if (src && !fs.existsSync(src)) throw new Error(`No such video: ${src}`);
  const clip = path.join(dir, 'clip.mp4');
  // Its own: a picture that counts, and noise, so any moment of either can be
  // told from any other.
  const made = src ? null : countingFrames(seconds * 30);
  const input = src
    ? ['-ss', String(startAt), '-i', src, '-map', '0:v:0', '-map', '0:a:0']
    : [...made.args,
      '-f', 'lavfi', '-i', `anoisesrc=r=48000:c=pink:seed=7:a=0.7:d=${seconds}`, '-map', '0:v', '-map', '1:a'];
  const r = spawnSync(ffmpegPath, ['-y', '-v', 'error', ...input, '-t', String(seconds),
    // The rate last: setpts forgets it (see utils/editedSource.js).
    '-vf', `${src ? '' : 'scale=540:960:flags=neighbor,'}setpts=PTS-STARTPTS,fps=30`, '-af', 'asetpts=PTS-STARTPTS', '-fps_mode', 'cfr',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', clip],
  { input: made?.frames, maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`Could not make the test clip: ${r.stderr}`);
  return clip;
}
