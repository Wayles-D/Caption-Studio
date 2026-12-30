/**
 * EXPORT LOUDNESS (V2.9.73) — backend/utils/loudness.js on real files made by
 * FFmpeg: a quiet mix and a loud one both come out at social media loudness
 * (about -14 LUFS, peaks under -1 dBTP), the picture is copied untouched, and a
 * silent file or one with no sound is left exactly as it was.
 */
import assert from 'assert';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { EXPORT_AUDIO } from './utils/exportAudio.js';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { levelLoudness, measureLoudness, cleanLoudness, parseLoudnormJson } from './utils/loudness.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; console.log(`  ok  ${m}`); };
console.log('--- Export loudness ---');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-loud-'));
const make = (name, audio) => {
  const file = path.join(dir, name);
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=6'];
  if (audio) args.push('-f', 'lavfi', '-i', audio);
  args.push('-map', '0:v');
  if (audio) args.push('-map', '1:a', '-c:a', 'aac', '-b:a', '192k', '-shortest');
  args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', file);
  const r = spawnSync(ffmpegPath, args);
  assert.strictEqual(r.status, 0, String(r.stderr));
  return file;
};
const videoHash = (file) => {
  const r = spawnSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-i', file, '-map', '0:v:0', '-c', 'copy', '-f', 'md5', '-']);
  return String(r.stdout).trim();
};

try {
  ok(cleanLoudness('social') === 'social' && cleanLoudness('loud') === 'off' && cleanLoudness(undefined) === 'off', 'only a known choice is used; anything else keeps the mix');
  ok(parseLoudnormJson('noise {"input_i" : "-20.1"} end')?.input_i === '-20.1' && parseLoudnormJson('no json') === null, 'reads the measurement FFmpeg prints');

  // A quiet voice-like mix (a tone that comes and goes, far below -14).
  const quiet = make('quiet.mp4', "aevalsrc='0.02*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*0.5*t))':s=48000:d=6");
  const before = Number((await measureLoudness(quiet)).input_i);
  const pictureBefore = videoHash(quiet);
  const lengthBefore = (await measureLoudness(quiet)).duration;
  const r = await levelLoudness(quiet, 'social');
  const after = await measureLoudness(quiet);
  ok(before < -25, `the quiet mix starts quiet (${before} LUFS)`);
  ok(r.applied && Math.abs(Number(after.input_i) + 14) <= 1, `levelled to social media loudness (${after.input_i} LUFS)`);
  ok(Number(after.input_tp) <= -0.5, `peaks stay under the ceiling (${after.input_tp} dBTP)`);
  ok(videoHash(quiet) === pictureBefore, 'the picture is copied untouched');
  ok(Math.abs(after.duration - lengthBefore) < 0.03, `the file keeps its length (${lengthBefore} → ${after.duration} s)`);
  ok(!fs.existsSync(quiet.replace('.mp4', '.loud.mp4')), 'no working file left behind');

  // A loud mix is brought down.
  const loud = make('loud.mp4', "aevalsrc='0.9*sin(2*PI*330*t)':s=48000:d=6");
  await levelLoudness(loud, 'social');
  const loudAfter = Number((await measureLoudness(loud)).input_i);
  ok(Math.abs(loudAfter + 14) <= 1, `a loud mix comes down to it (${loudAfter} LUFS)`);

  // A pluck out of silence (0.35 s of music made for this project): FFmpeg's default
  // AAC coder wrote its -1.9 dB peak at +0.4 (V2.9.83). Exports use one that does not.
  const peakOf = (file) => Number(/Peak level dB: (-?[\d.]+)/.exec(spawnSync(ffmpegPath, ['-i', file, '-af', 'astats=measure_perchannel=none', '-f', 'null', '-'], { encoding: 'utf8' }).stderr)?.[1]);
  const pluck = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pluck.flac');
  const written = path.join(dir, 'pluck.m4a');
  spawnSync(ffmpegPath, ['-y', '-i', pluck, ...EXPORT_AUDIO, written]);
  ok(peakOf(written) <= peakOf(pluck) + 0.3, `a pluck out of silence is written at its own peak (${peakOf(pluck)} -> ${peakOf(written)} dB)`);

  // Silence and no sound: left as they were.
  const silent = make('silent.mp4', 'anullsrc=r=48000:cl=stereo');
  const silentBytes = fs.readFileSync(silent);
  ok(!(await levelLoudness(silent, 'social')).applied && fs.readFileSync(silent).equals(silentBytes), 'a silent file is left exactly as it was');
  const mute = make('mute.mp4', null);
  const muteBytes = fs.readFileSync(mute);
  ok(!(await levelLoudness(mute, 'social')).applied && fs.readFileSync(mute).equals(muteBytes), 'a file with no sound is left exactly as it was');
  ok(!(await levelLoudness(quiet, 'off')).applied, "'off' does nothing");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`All ${checks} export loudness checks passed.`);
