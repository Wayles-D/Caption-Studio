/**
 * EXPORT LOUDNESS (V2.9.73) — levels a finished export's sound to the loudness
 * the social apps play at, so it is neither quieter than the next video in the
 * feed nor turned down by the app for being too loud.
 *
 *   'social'  -14 LUFS integrated, true peak -1 dBTP (TikTok, Instagram,
 *             YouTube and Spotify all normalise to about -14).
 *   'off'     the mix exactly as it was made (the default).
 *
 * Two passes of FFmpeg's EBU R128 loudnorm: the first measures, the second
 * applies one gain for the whole file (linear mode), so the mix keeps its
 * dynamics instead of being squashed by a moving gain. The picture is copied
 * untouched; only the sound is re-encoded, in the same AAC 192k / 48 kHz the
 * export already uses. A file without sound, or silent, is left as it is.
 */
import { EXPORT_AUDIO } from './exportAudio.js';
import fs from 'fs';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';

export const LOUDNESS_TARGETS = {
  social: { I: -14, TP: -1, LRA: 11 }
};

/** Holds what little loudnorm lets over its own peak limit (V2.9.83); ordinary sound passes it untouched. */
const PEAK_GUARD = 'alimiter=limit=0.87:attack=1:release=60:level=false:latency=true';

/** A loudness choice from a request: a known target, else 'off'. */
export function cleanLoudness(raw) {
  return Object.prototype.hasOwnProperty.call(LOUDNESS_TARGETS, raw) ? raw : 'off';
}

function run(args, onSpawn) {
  return new Promise((resolve) => {
    const proc = spawn(ffmpegPath, args);
    onSpawn?.(proc);
    let err = '';
    proc.stderr.on('data', (d) => { err += d.toString(); if (err.length > 200000) err = err.slice(-100000); });
    proc.on('error', (e) => resolve({ code: -1, err: String(e) }));
    proc.on('close', (code) => resolve({ code, err }));
  });
}

/** The measurement loudnorm prints at the end of a pass, or null. */
export function parseLoudnormJson(stderr) {
  const at = stderr.lastIndexOf('{');
  const end = stderr.lastIndexOf('}');
  if (at < 0 || end < at) return null;
  try {
    const j = JSON.parse(stderr.slice(at, end + 1));
    return j && j.input_i !== undefined ? j : null;
  } catch { return null; }
}

/** Measures a file's loudness against a target: { input_i, input_tp, ... } or null (no sound). */
export async function measureLoudness(filePath, target = 'social', { onSpawn } = {}) {
  const t = LOUDNESS_TARGETS[target];
  if (!t) return null;
  const { code, err } = await run(['-hide_banner', '-nostats', '-i', filePath, '-map', '0:a:0?', '-vn',
    '-af', `loudnorm=I=${t.I}:TP=${t.TP}:LRA=${t.LRA}:print_format=json`, '-f', 'null', '-'], onSpawn);
  const j = code === 0 ? parseLoudnormJson(err) : null;
  if (!j) return null;
  // The file's own length, so the levelled copy keeps it (a re-encode pads the end of the sound).
  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(err);
  return { ...j, duration: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : null };
}

/**
 * Levels the file's sound in place to `target`. Resolves { applied, before, after? }:
 * applied false (and the file unchanged) when it is 'off', has no sound, is silent,
 * or FFmpeg fails — a failure never breaks the export, it keeps its own mix.
 */
export async function levelLoudness(filePath, target = 'social', { onSpawn } = {}) {
  const t = LOUDNESS_TARGETS[target];
  if (!t || !fs.existsSync(filePath)) return { applied: false };
  const m = await measureLoudness(filePath, target, { onSpawn });
  const measuredI = Number(m?.input_i);
  if (!m || !Number.isFinite(measuredI) || measuredI < -70) return { applied: false, before: m ? m.input_i : null };
  const tmp = filePath.replace(/(\.[a-z0-9]+)?$/i, '.loud$1');
  const filter = `loudnorm=I=${t.I}:TP=${t.TP}:LRA=${t.LRA}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true:print_format=json,${PEAK_GUARD}`;
  const { code, err } = await run(['-hide_banner', '-nostats', '-y', '-i', filePath, '-map', '0:v:0?', '-map', '0:a:0',
    ...(m.duration > 0 ? ['-t', m.duration.toFixed(3)] : []),
    '-c:v', 'copy', '-af', filter, ...EXPORT_AUDIO, '-ar', '48000', '-ac', '2', '-movflags', '+faststart', tmp], onSpawn);
  if (code !== 0 || !fs.existsSync(tmp)) {
    fs.rm(tmp, { force: true }, () => {});
    return { applied: false, before: m.input_i };
  }
  await fs.promises.rename(tmp, filePath);
  const out = parseLoudnormJson(err);
  return { applied: true, before: m.input_i, after: out ? out.output_i : null };
}
