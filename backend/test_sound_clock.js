/**
 * THE FILE'S OWN CLOCK FOR ITS SOUND (V2.9.79) — backend/utils/soundClock.js.
 * A made-up phone recording whose sound starts 70 ms after its picture and
 * skips 0.3 s at 1.3 s (as a user's capture did): beeps at known moments must
 * sit at those moments in every reading of its sound — the transcription
 * audio (word times), the loudness pause detection reads, and the sound the
 * editor analyses for beats — as they do for the player and the export.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { extractAudio } from './utils/ffmpeg.js';
import { measureEnergy, cachedAnalysisSound, ENERGY_WINDOW_SECONDS, ANALYSIS_SOUND_RATE } from './utils/audioEnergy.js';
import { ON_FILE_CLOCK, SOUND_CLOCK_TOLERANCE, soundClockStray } from './utils/soundClock.js';
import { audioJoinStages } from './utils/editedSource.js';
import { buildAudioMixGraph } from './utils/audioMixFilter.js';
import { makeSoundOnClockCopy, startProxyJob, probeVideo } from './utils/proxyVideo.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; console.log(`✓ ${m}`); };
console.log('--- The sound on the file\'s own clock ---');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-clock-'));
const file = path.join(work, 'phone.mp4');
const LATE = 0.07, SKIP_AT = 1.3, SKIP = 0.3;
// Beeps (1 kHz, 0.1 s) at these moments of the recording's own sound...
const BEEPS = [0.5, 2.0, 3.0];
// ...which the timestamps put at these moments of the file.
const fileTime = (t) => LATE + t + (t >= SKIP_AT ? SKIP : 0);
const beepExpr = BEEPS.map((b) => `between(t,${b},${b + 0.1})`).join('+');
const make = spawnSync(ffmpegPath, ['-y', '-v', 'error',
  '-f', 'lavfi', '-i', 'color=c=black:s=160x90:r=30:d=4',
  '-f', 'lavfi', '-i', `aevalsrc='0.5*sin(2*PI*1000*t)*(${beepExpr})':s=48000:d=3.7`,
  '-filter_complex', `[1:a]asetpts='PTS+(${LATE}+if(gte(T,${SKIP_AT}),${SKIP},0))/TB'[a]`,
  '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', file]);
assert.strictEqual(make.status, 0, String(make.stderr));

// The file really is like the phone's: its sound's samples cover less time than its timestamps.
{
  const plain = spawnSync(ffmpegPath, ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { maxBuffer: 1 << 26 }).stdout.length / 16000;
  const clock = spawnSync(ffmpegPath, ['-v', 'error', '-i', file, '-vn', '-af', ON_FILE_CLOCK, '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { maxBuffer: 1 << 26 }).stdout.length / 16000;
  ok(clock - plain > SKIP + LATE - 0.06, `the made-up recording starts late and skips: ${plain.toFixed(2)} s of samples, ${clock.toFixed(2)} s on its clock`);
}

/** Where the beeps start in mono 16-bit PCM at `rate` (first loud sample of each). */
const beepStarts = (pcm, rate) => {
  const out = [];
  let quietSince = 0;
  for (let i = 0; i < pcm.length; i++) {
    if (Math.abs(pcm[i]) > 3000) {
      if (i - quietSince > rate * 0.2 || !out.length) out.push(i / rate);
      quietSince = i;
    }
  }
  return out;
};
const wavPcm = (wav) => {
  const r = spawnSync(ffmpegPath, ['-v', 'error', '-i', wav, '-f', 's16le', '-ac', '1', '-'], { maxBuffer: 1 << 26 }).stdout;
  return { pcm: new Int16Array(r.buffer, r.byteOffset, r.length >> 1) };
};
const want = BEEPS.map(fileTime);
const near = (got, label, tol = 0.03) => {
  ok(got.length === want.length && got.every((g, i) => Math.abs(g - want[i]) <= tol),
    `${label}: beeps at ${got.map((g) => g.toFixed(3)).join(', ')} s, where the file plays them (${want.map((w) => w.toFixed(3)).join(', ')})`);
};

// 1. The transcription audio: word times are taken from it.
{
  const wav = path.join(work, 'words.wav');
  await extractAudio(file, wav);
  near(beepStarts(wavPcm(wav).pcm, 16000), 'the transcription audio');
}

// 2. The loudness pause detection reads.
{
  const { db, windowSeconds } = await measureEnergy(file);
  ok(windowSeconds === ENERGY_WINDOW_SECONDS, 'loudness in its usual windows');
  const starts = [];
  db.forEach((d, i) => { if (d > -20 && !(db[i - 1] > -20)) starts.push(i * windowSeconds); });
  near(starts, 'the loudness for pauses', windowSeconds + 0.02);
}

// 3. The sound the editor analyses for beats and sound motion.
{
  const wav = await cachedAnalysisSound(file, path.join(work, 'sound.wav'));
  near(beepStarts(wavPcm(wav).pcm, ANALYSIS_SOUND_RATE), 'the analysed sound');
  const made = fs.statSync(wav).mtimeMs;
  await cachedAnalysisSound(file, wav);
  ok(fs.statSync(wav).mtimeMs === made, 'made once, then reused');
}

// 4. The export's sound uses the same clock, cut or uncut.
ok(audioJoinStages([{ sourceIn: 0, sourceOut: 1, speed: 1 }], 1, '[a]')[0].includes(ON_FILE_CLOCK), 'the export cuts the sound on the same clock');
{
  const mix = buildAudioMixGraph({ soundEvents: [{ id: 's1', soundId: 'cash', startTime: 1 }] }, { duration: 3, hasSourceAudio: true, firstInputIndex: 1 });
  ok(mix && mix.filterStages.some((s) => s.startsWith(`[0:a]${ON_FILE_CLOCK}`)), 'an uncut video\'s sound goes into the mix on the same clock');
}

// 5. How far the sound strays — and the editing copy that plays it on the file's clock.
{
  const stray = await soundClockStray(file);
  ok(Math.abs(stray - SKIP) < 0.03, `the made-up recording strays ${stray}s (its hiccup), the start offset not counted`);
  const clean = path.join(work, 'clean.mp4');
  spawnSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=160x90:r=30:d=2', '-f', 'lavfi', '-i', 'sine=f=440:d=2', '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', clean]);
  ok((await soundClockStray(clean)) <= SOUND_CLOCK_TOLERANCE, 'an ordinary recording does not stray');

  const copy = path.join(work, 'copy.mp4');
  const made = await makeSoundOnClockCopy(file, copy);
  ok(made.engine === 'copy', `the copy is made by copying the picture (${made.seconds}s)`);
  // Played as a browser plays it: samples one after another from the first timestamp.
  const first = (() => {
    const r = spawnSync(ffmpegPath, ['-v', 'error', '-i', copy, '-map', '0:a:0', '-c', 'copy', '-f', 'framemd5', '-'], { maxBuffer: 1 << 24 }).stdout.toString();
    const line = r.split('\n').find((l) => l && !l.startsWith('#'));
    return +line.split(',')[2] / 48000;
  })();
  const raw = spawnSync(ffmpegPath, ['-v', 'error', '-i', copy, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { maxBuffer: 1 << 26 }).stdout;
  const heard = beepStarts(new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1), 16000).map((t) => t + first);
  near(heard, 'the editing copy, played sample after sample as a browser does');
  ok((await soundClockStray(copy)) <= SOUND_CLOCK_TOLERANCE, 'the copy no longer strays');
  const info = await probeVideo(copy);
  ok(info.codec === 'h264' && info.width === 160 && info.height === 90, 'the copy\'s picture is the original\'s, untouched');

  // The background job: a copy for the straying video, nothing for the ordinary one.
  const wait = async (job) => { for (let i = 0; i < 200 && job.status === 'pending'; i++) await new Promise((r) => setTimeout(r, 50)); return job; };
  const a = await wait(startProxyJob('clock-test-a', file, path.join(work, 'a.mp4')));
  ok(a.status === 'ready' && a.engine === 'copy', 'a video whose sound strays gets its editing copy');
  const b = await wait(startProxyJob('clock-test-b', clean, path.join(work, 'b.mp4')));
  ok(b.status === 'not-needed', 'an ordinary small H.264 video is played as it is');
}

fs.rmSync(work, { recursive: true, force: true });
console.log(`\nOK — ${checks} checks`);
