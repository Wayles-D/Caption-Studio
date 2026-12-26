/**
 * THE RECORDING'S LOUDNESS (V2.5.0) — what silence detection reads
 * (shared/silence.js). RMS in dBFS, one value per 20 ms, from the ORIGINAL
 * upload: mono, 16 kHz, decoded once and cached beside the job's other output.
 *
 * Decoded on the file's own clock (soundClock.js) so sample n is the file's
 * moment n/16000 — a file's sound often starts a little after its picture,
 * and reading samples from the first one would shift every pause early by
 * that much (see editedSource.js on the same trap in the export).
 */
import fs from 'fs';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { ON_FILE_CLOCK } from './soundClock.js';

export const ENERGY_WINDOW_SECONDS = 0.02;
const RATE = 16000;
const WINDOW = Math.round(RATE * ENERGY_WINDOW_SECONDS);

/** Loudness per window of `inputPath`'s sound: { windowSeconds, db: number[] } ([] when it has none). */
export function measureEnergy(inputPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-i', inputPath, '-vn', '-map', '0:a:0?', '-af', ON_FILE_CLOCK, '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-']);
    const db = [];
    let sum = 0;
    let count = 0;
    let carry = null;
    const flush = () => {
      const rms = Math.sqrt(sum / count) / 32768;
      db.push(rms > 0 ? Math.max(-90, +(20 * Math.log10(rms)).toFixed(1)) : -90);
      sum = 0;
      count = 0;
    };
    proc.stdout.on('data', (chunk) => {
      let buf = carry ? Buffer.concat([carry, chunk]) : chunk;
      const usable = buf.length - (buf.length % 2);
      carry = usable < buf.length ? buf.subarray(usable) : null;
      for (let i = 0; i < usable; i += 2) {
        const v = buf.readInt16LE(i);
        sum += v * v;
        count += 1;
        if (count === WINDOW) flush();
      }
    });
    let tail = '';
    proc.stderr.on('data', (d) => { tail = (tail + d.toString()).slice(-2000); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg exited ${code}: ${tail.slice(-300)}`));
      if (count > 0) flush();
      resolve({ windowSeconds: ENERGY_WINDOW_SECONDS, db });
    });
  });
}

/** measureEnergy, cached in `cachePath` against the input's size and modification time. */
export async function cachedEnergy(inputPath, cachePath) {
  const stat = fs.statSync(inputPath);
  const stamp = `${stat.size}:${stat.mtimeMs}`;
  try {
    const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    if (cached.stamp === stamp) return cached.energy;
  } catch { /* not cached yet */ }
  const energy = await measureEnergy(inputPath);
  try { fs.writeFileSync(cachePath, JSON.stringify({ stamp, energy })); } catch { /* measured again next time */ }
  return energy;
}

/** The rate the editor's beat and sound-motion analysis reads at (src/js/components/rhythm.js). */
export const ANALYSIS_SOUND_RATE = 22050;

/**
 * THE SOUND THE EDITOR ANALYSES (V2.9.79): the original's sound as a mono
 * WAV on the file's own clock (soundClock.js), written once to `cachePath`
 * and remade when the original changes. A browser decoding the video file
 * itself reads its samples one after another, early by however late the
 * sound starts and by every stretch its timestamps skip; this file is not.
 */
export async function cachedAnalysisSound(inputPath, cachePath) {
  const source = fs.statSync(inputPath);
  try {
    if (fs.statSync(cachePath).mtimeMs >= source.mtimeMs) return cachePath;
  } catch { /* not made yet */ }
  const partial = `${cachePath}.part`;
  await new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-i', inputPath, '-vn', '-map', '0:a:0', '-af', ON_FILE_CLOCK, '-ac', '1', '-ar', String(ANALYSIS_SOUND_RATE), '-acodec', 'pcm_s16le', '-f', 'wav', partial]);
    let tail = '';
    proc.stderr.on('data', (d) => { tail = (tail + d.toString()).slice(-2000); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${tail.slice(-300)}`))));
  });
  fs.renameSync(partial, cachePath);
  return cachePath;
}
