/**
 * MAKING THE VOICE'S SOUND (V2.9.128, shared/voicePolish.js) — the one file
 * the preview plays and the export mixes.
 *
 *   in → [the mic recording laid on the video's clock]
 *      → [only the voice: all else taken out (voiceAlone.js)]
 *      → cleaned (voiceClean.js)
 *      → tone (matched to a well recorded voice, by how far THIS one is off)
 *      → evened and brought close (two compressors, a touch of warmth)
 *      → brought to its level → a mono FLAC, sample for sample as long.
 *
 * It runs in a process of its own (voiceJobs.js), so the server keeps answering.
 */
import fs from 'fs';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { ON_FILE_CLOCK } from './soundClock.js';
import { RATE, BANDS, studyVoice, cleanVoice } from './voiceClean.js';
import { voiceAlone, keptMoments, whileSpeaking } from './voiceAlone.js';
import { LOOK_RECIPES } from '../../shared/voicePolish.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const n = (v) => Number(v).toFixed(4);
const linear = (dB) => 10 ** (dB / 20);

/** How a well recorded voice is balanced: each of voiceClean's BANDS against the whole (dB). */
const GOOD_BALANCE = { deep: [-7, -5.5, -5.5, -10.5, -12.5, -15, -16.5], light: [-13, -4, -6, -10.5, -13.5, -14.5, -14.5] };
/** A voice with little below 180 Hz is a light one: nothing is forced in down there. */
const isLight = (study) => study.balance[0] < -10.5;
/** How far each band may be moved, of what the look allows: least at the edges, where there may be only noise. */
const BAND_TRUST = [0.7, 1, 0.8, 0.8, 1, 1, 0.7];

function start(args) {
  const proc = spawn(ffmpegPath, ['-hide_banner', '-nostats', ...args]);
  let tail = '';
  proc.stderr.on('data', (d) => { tail = (tail + d.toString()).slice(-6000); });
  proc.stdin.on('error', () => { /* it stopped early: its exit says why */ });
  const done = new Promise((resolve, reject) => {
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve(tail) : reject(new Error(`ffmpeg exited ${code}: ${tail.slice(-500)}`))));
  });
  done.catch(() => { /* reported by whoever waits */ });
  return { proc, done };
}
const run = (args) => start(args).done;

/** A sound file's samples as they are decoded (interleaved when `channels` is 2). */
export async function* readSound(args, channels = 1, rate = RATE) {
  const { proc, done } = start([...args, '-ac', String(channels), '-ar', String(rate), '-f', 'f32le', '-']);
  try {
    let carry = null;
    const whole = 4 * channels;
    for await (const chunk of proc.stdout) {
      const buf = carry ? Buffer.concat([carry, chunk]) : chunk;
      const usable = buf.length - (buf.length % whole);
      carry = usable < buf.length ? Buffer.from(buf.subarray(usable)) : null;
      if (usable) yield new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + usable));
    }
    await done;
  } finally {
    if (proc.exitCode === null) proc.kill('SIGKILL');
  }
}

/**
 * How to make one channel of it. A mic often records on one side only: that
 * side is taken, not the average (which would halve it and add the empty
 * side's hiss).
 */
async function foldStage(file) {
  let left = 0;
  let right = 0;
  let differ = false;
  for await (const block of readSound(['-loglevel', 'error', '-t', '180', '-i', file, '-vn', '-map', '0:a:0'], 2, 16000)) {
    for (let i = 0; i < block.length; i += 2) { left += block[i] * block[i]; right += block[i + 1] * block[i + 1]; if (Math.abs(block[i] - block[i + 1]) > 1e-5) differ = true; }
  }
  // One channel already, or the same on both sides.
  if (!differ) return 'aformat=channel_layouts=mono';
  const apart = 10 * Math.log10((left + 1e-9) / (right + 1e-9));
  const pan = apart > 12 ? 'c0=c0' : apart < -12 ? 'c0=c1' : 'c0=0.5*c0+0.5*c1';
  return `aformat=channel_layouts=stereo,pan=mono|${pan}`;
}

/** Seconds of sound in a file. */
export async function soundSeconds(file) {
  let samples = 0;
  for await (const block of readSound(['-loglevel', 'error', '-i', file, '-vn', '-map', '0:a:0', '-af', ON_FILE_CLOCK], 1, 8000)) samples += block.length;
  return samples / 8000;
}

/**
 * The sound to work on, one channel, `seconds` long when it belongs to a
 * video. With a mic recording: that, on the video's clock, and the camera's
 * own sound only where the recording has nothing.
 */
async function writeSource({ file, mic, seconds, hasCameraSound = true }, target) {
  const length = seconds ? `apad=whole_dur=${n(seconds)},atrim=end=${n(seconds)}` : 'anull';
  if (!mic) {
    return run(['-loglevel', 'error', '-y', '-i', file, '-vn', '-map', '0:a:0', '-af', `${ON_FILE_CLOCK},aresample=${RATE},${await foldStage(file)},${length}`, '-c:a', 'pcm_f32le', '-f', 'wav', '-rf64', 'auto', target]);
  }
  const pace = 1 + mic.drift;
  const at = -(mic.offset + mic.nudge) / pace; // where the recording starts, on the video's clock
  const micSeconds = await soundSeconds(mic.file) / pace;
  const place = at < 0 ? `atrim=start=${n(-at)},asetpts=PTS-STARTPTS` : at > 0 ? `adelay=${(at * RATE).toFixed(0)}S:all=1` : 'anull';
  // The other device's clock, a hair fast or slow, brought to the camera's:
  // the samples are said to be at a slightly different rate, then resampled
  //.
  const pacing = Math.abs(mic.drift) * (seconds || micSeconds) > 0.002 ? `asetrate=${Math.round(RATE * pace)},aresample=${RATE},` : '';
  const stages = [`[1:a:0]${ON_FILE_CLOCK},aresample=${RATE},${await foldStage(mic.file)},${pacing}${place},${length}[mic]`];
  const from = Math.max(0, at);
  const to = at + micSeconds;
  const gaps = hasCameraSound && (from > 0.05 || (seconds && to < seconds - 0.05));
  if (gaps) {
    stages.push(`[0:a:0]${ON_FILE_CLOCK},aresample=${RATE},${await foldStage(file)},volume='if(between(t,${n(from)},${n(to)}),0,1)':eval=frame,${length}[cam]`);
    stages.push('[mic][cam]amix=inputs=2:normalize=0:duration=longest[out]');
  }
  return run(['-loglevel', 'error', '-y', '-i', file, '-i', mic.file, '-filter_complex', stages.join(';'), '-map', gaps ? '[out]' : '[mic]', '-c:a', 'pcm_f32le', '-f', 'wav', '-rf64', 'auto', target]);
}

/** The tone for this voice: how far each band is from a well recorded one, part of the way back, plus the look's own colour. */
export function toneFor(study, look) {
  const light = isLight(study);
  const good = light ? GOOD_BALANCE.light : GOOD_BALANCE.deep;
  // Balance is against the whole: take the shared part out, so a boom does not read as "everything else is quiet".
  const off = study.balance.map((b, i) => good[i] - b);
  const middle = (off[1] + off[2] + off[3] + off[4]) / 4;
  return BANDS.map(([lo, hi], i) => {
    let gain = clamp((off[i] - middle) * look.correct * BAND_TRUST[i], -look.maxCut, look.maxBoost);
    if (i === 0 && light) gain = Math.min(0, gain); // nothing there to lift but rumble
    return { hz: Math.round(Math.sqrt(lo * hi)), gain: +gain.toFixed(2) };
  });
}

/** From a cleaned voice to a finished one, as an FFmpeg chain (its level comes after). */
export function finishStages(study, look) {
  const light = isLight(study);
  const work = -20; // the voice is brought here first, so every setting below means the same for every recording
  const lift = clamp(work - study.voice, -20, 45);
  const roomThen = Math.max(study.floor - look.noise, -90) + lift;
  const stages = [
    // Rumble, handling and air conditioning, under the voice.
    `highpass=f=${light ? 95 : 70}:p=2`, `highpass=f=${light ? 95 : 70}:p=2`,
    `volume=${n(lift)}dB`,
    ...toneFor(study, look).filter((b) => Math.abs(b.gain) >= 0.3).map((b) => `equalizer=f=${b.hz}:t=o:w=1.1:g=${n(b.gain)}`)
  ];
  // Between words the room steps back (never to dead silence, which sounds switched off).
  const gateAt = clamp(roomThen + 8, -58, work - 16);
  stages.push(`agate=mode=downward:threshold=${n(linear(gateAt))}:ratio=1.8:range=${n(look.gate)}:attack=8:release=220:knee=6:detection=rms`);
  // Body, and the part of the voice that makes words clear.
  stages.push(`equalizer=f=${light ? 210 : 130}:t=o:w=1.2:g=${n(look.warmth)}`);
  stages.push(`equalizer=f=350:t=o:w=0.9:g=${n(-look.warmth * 0.35)}`);
  stages.push(`equalizer=f=3400:t=o:w=1.4:g=${n(look.presence)}`);
  stages.push(`treble=f=10000:t=q:w=0.6:g=${n(look.presence * 0.9)}`);
  // Loud words down to meet the quiet ones: a slow hand, then a quick one for what jumps out.
  const threshold = work + 5 - look.over;
  stages.push(`acompressor=threshold=${n(linear(threshold))}:ratio=${look.ratio}:attack=14:release=180:knee=6:detection=rms`);
  stages.push(`acompressor=threshold=${n(linear(work + 6 - look.over * 0.4))}:ratio=3:attack=2:release=60:knee=4:detection=peak`);
  return { stages, density: look.density };
}

/** The look for this recording: a noisier room is taken down further (bringing a voice close brings its room up too). */
export function lookFor(recipe, study) {
  const apart = study.voice - study.floor;
  return { ...recipe, noise: Math.min(22, recipe.noise + Math.max(0, 48 - apart) * 0.55) };
}

/** Parallel warmth: a softly driven copy under the clean one, as a good preamp does. */
function finishGraph({ stages, density }) {
  if (!density) return `[0:a]${stages.join(',')}`;
  return `[0:a]${stages.join(',')},asplit[dry][drive];`
    + `[drive]lowpass=f=5000,volume=9dB,asoftclip=type=tanh:oversample=4,volume=-7dB,volume=${n(density)}[wet];`
    + `[dry]volume=${n(1 - density * 0.5)}[clean];[clean][wet]amix=inputs=2:normalize=0`;
}

/** Something to give a running FFmpeg its samples with, no faster than it takes them. */
const feed = ({ proc, done }) => (block) => {
  const bytes = Buffer.from(block.buffer, block.byteOffset, block.byteLength);
  return proc.stdin.write(bytes) || proc.exitCode !== null
    ? undefined
    : Promise.race([new Promise((r) => { proc.stdin.once('drain', r); }), done.catch(() => {})]);
};
const SAMPLES_IN = ['-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', 'pipe:0'];

/** The loudness FFmpeg read (LUFS), from its summary. */
function loudnessIn(text) {
  const all = [...text.matchAll(/\bI:\s*(-?[\d.]+) LUFS/g)];
  return all.length ? Number(all[all.length - 1][1]) : null;
}

/**
 * Makes the file.
 * @param {{file: string, look: string|null, alone?: boolean, mic?: object|null, seconds?: number|null, hasCameraSound?: boolean, output: string}} job
 * @returns {Promise<{voice: boolean, before: number|null, after: number|null, study: object|null}>}
 */
export async function makeVoice({ file, look: lookId, alone = false, mic = null, seconds = null, hasCameraSound = true, output }) {
  const temp = (name) => `${output}.${name}.part`;
  const made = [temp('in'), temp('mid'), temp('out'), temp('alone')];
  try {
    await writeSource({ file, mic, seconds, hasCameraSound }, made[0]);
    let sound = () => readSound(['-loglevel', 'error', '-i', made[0]]);
    let onlyVoice = false;
    if (alone) {
      const taken = start(['-y', ...SAMPLES_IN, '-c:a', 'pcm_f32le', '-f', 'wav', '-rf64', 'auto', made[3]]);
      const kept = keptMoments(await voiceAlone(sound(), feed(taken)));
      taken.proc.stdin.end();
      await taken.done;
      // Nobody speaks in it: there is no voice to keep, so it is left alone.
      onlyVoice = kept.includes(1);
      if (onlyVoice) sound = () => whileSpeaking(readSound(['-loglevel', 'error', '-i', made[3]]), kept);
    }
    const recipe = LOOK_RECIPES[lookId];
    const study = recipe ? await studyVoice(sound()) : null;
    if (!study?.hasVoice) {
      // No look asked for, or nobody speaks in it: as recorded.
      const plain = start(['-loglevel', 'error', '-y', ...SAMPLES_IN, '-af', 'alimiter=limit=0.98:level=disabled:latency=1', '-sample_fmt', 's16', '-c:a', 'flac', '-f', 'flac', made[2]]);
      const give = feed(plain);
      for await (const block of sound()) await give(block);
      plain.proc.stdin.end();
      await plain.done;
      fs.renameSync(made[2], output);
      return { voice: onlyVoice, before: null, after: null, study: null };
    }
    const look = lookFor(recipe, study);
    // S sounds are judged against how this voice usually is.
    const usual = 10 * Math.log10(10 ** (study.balance[5] / 10) * 0.35 + 10 ** (study.balance[6] / 10))
      - 10 * Math.log10(study.balance.slice(1, 5).reduce((s, b) => s + 10 ** (b / 10), 0));
    const finish = start(['-y', ...SAMPLES_IN, '-filter_complex', `${finishGraph(finishStages(study, look))},ebur128=framelog=quiet[out]`, '-map', '[out]', '-c:a', 'pcm_f32le', '-f', 'wav', '-rf64', 'auto', made[1]]);
    finish.proc.stdout.resume();
    await cleanVoice(sound(), feed(finish), study, { noise: look.noise, even: 3 + look.correct * 4, sharp: clamp(usual, -14, 0) + 9 });
    finish.proc.stdin.end();
    const heard = loudnessIn(await finish.done);
    const gain = heard == null || heard < -60 ? 0 : clamp(look.loudness - heard, -20, 20);
    await run(['-loglevel', 'error', '-y', '-i', made[1], '-af', `volume=${n(gain)}dB,aresample=${RATE * 4},alimiter=limit=0.82:attack=3:release=60:level=disabled:latency=1,aresample=${RATE}`, '-ar', String(RATE), '-sample_fmt', 's16', '-c:a', 'flac', '-f', 'flac', made[2]]);
    fs.renameSync(made[2], output);
    const { levels, roomSpectrum, ...told } = study;
    return { voice: true, before: study.voice, after: look.loudness, study: told };
  } finally {
    made.forEach((f) => { try { fs.unlinkSync(f); } catch { /* moved, or never made */ } });
  }
}
