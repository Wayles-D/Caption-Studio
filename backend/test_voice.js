/**
 * THE VOICE (V2.9.128): what is kept on a project, the clean-up and the three
 * looks measured on a made-up voice (its noise, balance, loudness, and that it
 * never moves in time), a one-sided mic, a silent file, and a separate mic
 * recording lined up with the video however it was started, drift included,
 * and refused when it is of something else. Then the mic's sound laid on the
 * video's clock, with the camera's where the mic has nothing.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync, spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { normalizeVideoVoice, voiceKey, voiceField, trackVoice, LOOK_RECIPES, VOICE_LOOKS } from '../shared/voicePolish.js';
import { normalizeAudioTrack, normalizeAudioTimeline } from '../shared/audioTimeline.js';
import { makeFft } from './utils/fft.js';
import { studyVoice } from './utils/voiceClean.js';
import { makeVoice, readSound } from './utils/voicePolish.js';
import { lineUpMic } from './utils/voiceSync.js';
import { voiceAlone, keptMoments } from './utils/voiceAlone.js';
import { voiceSoundFile, voiceVideoFile, voiceTrackFile, withVoiceTracks, askFor } from './utils/voiceJobs.js';
import { AUDIO_UPLOADS_DIR } from './utils/audioMixFilter.js';
import { madeUpVoice, acrossTheRoom, wavOf, VOICE_RATE } from '../tests/helpers/madeUpVoice.js';

let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`  ok  ${name}`); };
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (±${tol})`);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-voice-'));
const at = (name) => path.join(dir, name);
const save = (name, samples) => { fs.writeFileSync(at(name), wavOf(samples)); return at(name); };
const ff = (...args) => execFileSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
const read = async (file) => {
  const blocks = [];
  for await (const b of readSound(['-loglevel', 'error', '-i', file, '-map', '0:a:0'])) blocks.push(b);
  const out = new Float32Array(blocks.reduce((s, b) => s + b.length, 0));
  let i = 0;
  for (const b of blocks) { out.set(b, i); i += b.length; }
  return out;
};
const study = (samples) => studyVoice((async function* one() { yield samples; }()));
const loudness = (file) => {
  const { stderr } = spawnSync(ffmpegPath, ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-']);
  return { lufs: +/I:\s*(-?[\d.]+) LUFS/.exec(stderr)[1], peak: +/Peak:\s*(-?[\d.]+)/.exec(stderr)[1] };
};
/** How far `b` runs behind `a`, in milliseconds (either way up). */
const lag = (a, b) => {
  let size = 1;
  while (size < a.length + b.length) size *= 2;
  const fft = makeFft(size);
  const ar = new Float64Array(size); const ai = new Float64Array(size); const br = new Float64Array(size); const bi = new Float64Array(size);
  ar.set(b); br.set(a);
  fft.forward(ar, ai); fft.forward(br, bi);
  for (let i = 0; i < size; i++) { const r = ar[i] * br[i] + ai[i] * bi[i]; ai[i] = ai[i] * br[i] - ar[i] * bi[i]; ar[i] = r; }
  fft.inverse(ar, ai);
  let best = 0;
  for (let i = 0; i < size; i++) if (Math.abs(ar[i]) > Math.abs(ar[best])) best = i;
  return ((best < size / 2 ? best : best - size) / VOICE_RATE) * 1000;
};

console.log('\nThe voice');
const clean = madeUpVoice(24);
const r = (() => { let s = 5; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 1073741824 - 1; }; })();
const noisy = clean.map((v, i) => v * 0.25 + r() * 0.0035 + 0.01 * Math.sin((2 * Math.PI * 50 * i) / VOICE_RATE));

try {
  await check('a project keeps only what makes sense', () => {
    assert.strictEqual(normalizeVideoVoice(null), null);
    assert.strictEqual(normalizeVideoVoice({ look: 'loudest', mic: { assetId: '../../server.js' } }), null);
    const v = normalizeVideoVoice({ look: 'rich', mic: { assetId: 'a-1.m4a', offset: 7.6, drift: 9, nudge: -4 } });
    assert.deepStrictEqual(v, { look: 'rich', mic: { assetId: 'a-1.m4a', name: 'Mic recording', offset: 7.6, drift: 0.002, nudge: -0.5 } });
    assert.notStrictEqual(voiceKey(v), voiceKey({ ...v, look: 'radio' }));
    assert.notStrictEqual(voiceKey(v), voiceKey({ ...v, mic: { ...v.mic, nudge: 0.1 } }));
    assert.deepStrictEqual(voiceField({ voice: 'radio' }), { voice: 'radio' });
    // Only my voice: kept when it is on, and another sound than without it.
    assert.deepStrictEqual(voiceField({ voice: 'loud', voiceAlone: true }), { voiceAlone: true });
    assert.deepStrictEqual(trackVoice({ voiceAlone: true }), { look: null, alone: true });
    assert.strictEqual(trackVoice({ voiceAlone: 'yes' }), null);
    assert.strictEqual(normalizeAudioTrack({ id: 'a', assetId: 'a.wav', sourceDuration: 5, voiceAlone: true }).voiceAlone, true);
    assert.deepStrictEqual(normalizeVideoVoice({ alone: true }), { look: null, mic: null, alone: true });
    assert.deepStrictEqual(normalizeVideoVoice({ look: 'rich', alone: false }), { look: 'rich', mic: null });
    assert.notStrictEqual(voiceKey({ look: 'rich', alone: true }), voiceKey({ look: 'rich' }));
    assert.strictEqual(normalizeAudioTrack({ name: 'me', voice: 'rich' }).voice, 'rich');
    assert.ok(!('voice' in normalizeAudioTrack({ name: 'me', voice: 'x' })));
    assert.strictEqual(normalizeAudioTimeline({ video: { voice: { look: 'natural' } } }).video.voice.look, 'natural');
    assert.ok(!('voice' in normalizeAudioTimeline({}).video), 'a project without one is as it was');
  });

  await check('the transform goes there and back', () => {
    const fft = makeFft(64);
    const re = Float64Array.from({ length: 64 }, (_, i) => Math.sin(i * 0.7) + (i % 5));
    const im = new Float64Array(64);
    const was = re.slice();
    fft.forward(re, im); fft.inverse(re, im);
    re.forEach((v, i) => near(v, was[i], 1e-9, `sample ${i}`));
  });

  save('noisy.wav', noisy);
  // Where nobody speaks: 80 ms after a word to 30 ms before the next (rumble apart: it is cut by more).
  const quiet = [];
  for (let i = 0, from = 0; i <= clean.length; i++) if (i === clean.length || clean[i] !== 0) { if (i - from > 0.2 * VOICE_RATE) quiet.push([from + 0.08 * VOICE_RATE, i - 0.03 * VOICE_RATE]); from = i + 1; }
  const apart = (x) => {
    let voice = 0; let count = 0; let room = 0; let rest = 0;
    for (let i = 1; i < x.length; i++) if (clean[i] !== 0) { voice += (x[i] - x[i - 1]) ** 2; count += 1; }
    quiet.forEach(([a, b]) => { for (let i = Math.round(a) + 1; i < b; i++) { room += (x[i] - x[i - 1]) ** 2; rest += 1; } });
    return 10 * Math.log10((voice / count) / (room / rest));
  };
  for (const { id } of VOICE_LOOKS) {
    await check(`${id}: at its level, the room further down, not a sample longer, in step`, async () => {
      await makeVoice({ file: at('noisy.wav'), look: id, output: at(`${id}.flac`) });
      const out = await read(at(`${id}.flac`));
      assert.strictEqual(out.length, noisy.length);
      const level = loudness(at(`${id}.flac`));
      near(level.lufs, LOOK_RECIPES[id].loudness, 0.8, 'loudness');
      assert.ok(level.peak <= -1, `peak ${level.peak}`);
      near(lag(noisy, out), 0, 2, 'in step (ms)');
      const gained = apart(out) - apart(noisy);
      assert.ok(gained > 6, `${id}: the voice stands ${gained.toFixed(1)} dB further out of the room`);
    });
  }

  await check('the three looks are three sounds: Radio has the most body, Natural the least', async () => {
    const body = [];
    for (const { id } of VOICE_LOOKS) body.push((await study(await read(at(`${id}.flac`)))).balance[0]);
    assert.ok(body[0] < body[1] && body[1] < body[2], body.join(' < '));
  });

  await check('a mic on one side only is taken whole, not halved', async () => {
    ff('-i', save('one.wav', clean), '-af', 'pan=stereo|c1=c0|c0=0*c0', at('right.wav'));
    await makeVoice({ file: at('right.wav'), look: null, output: at('right.flac') });
    const out = await read(at('right.flac'));
    let a = 0; let b = 0;
    for (let i = 0; i < out.length; i++) { a += out[i] ** 2; b += clean[i] ** 2; }
    near(10 * Math.log10(a / b), 0, 0.3, 'as loud as recorded (dB)');
  });

  await check('nobody speaking: left as it was, not blown up', async () => {
    save('hush.wav', new Float32Array(VOICE_RATE * 3).map(() => r() * 0.00004));
    const made = await makeVoice({ file: at('hush.wav'), look: 'radio', output: at('hush.flac') });
    assert.strictEqual(made.voice, false);
    assert.ok((await read(at('hush.flac'))).every((v) => Math.abs(v) < 0.001));
  });

  // One voice, 80 s; the camera hears 20–70 s of it from across the room.
  const long = madeUpVoice(80, 21, 190);
  const part = (from, to) => long.subarray(Math.round(from * VOICE_RATE), Math.round(to * VOICE_RATE));
  save('cam.wav', acrossTheRoom(part(20, 70)));
  await check('only my voice: a cock crowing goes, the voice stays, in step', async () => {
    const said = madeUpVoice(12, 31).fill(0, 8 * VOICE_RATE);
    const crowing = said.map((v, i) => {
      const t = (i / VOICE_RATE) % 2; // one crow every 2 s, under the words and after them
      if (t > 0.9) return v;
      const hz = 700 + 500 * Math.sin((Math.PI * t) / 0.9);
      let c = 0;
      for (let h = 1; h <= 6; h++) c += Math.sin(2 * Math.PI * hz * h * t) / h;
      return v + 0.04 * c * Math.sin((Math.PI * t) / 0.9);
    });
    const file = save('crowing.wav', crowing);
    const level = (x, a, b) => 10 * Math.log10(x.subarray(a * VOICE_RATE, b * VOICE_RATE).reduce((t, v) => t + v * v, 0) / ((b - a) * VOICE_RATE) + 1e-12);
    for (const look of [null, 'rich']) {
      const r = await makeVoice({ file, look, alone: true, output: at(`alone-${look}.flac`) });
      assert.ok(r.voice);
      const out = await read(at(`alone-${look}.flac`));
      assert.strictEqual(out.length, crowing.length);
      const [before, after] = [crowing, out].map((x) => level(x, 0, 8) - level(x, 9, 12));
      assert.ok(after > before + 30, `${look}: the crowing ${before.toFixed(1)} dB under the voice before, ${after.toFixed(1)} after`);
      near(lag(said, out), 0, look ? 2 : 0.1, `${look}: in step (ms)`); // a look's tone leans a little
      if (!look) near(level(out, 0, 8), level(said, 0, 8), 2, 'the voice at its own level');
    }
  });
  await check('only my voice: the same however the sound arrives, and across the stretches', async () => {
    const said = madeUpVoice(11, 5);
    const run = async (size) => {
      const out = [];
      const speaking = await voiceAlone((async function* parts() { for (let i = 0; i < said.length; i += size) yield said.subarray(i, i + size); }()), (b) => { out.push(Float32Array.from(b)); });
      return { sound: Buffer.concat(out.map((b) => Buffer.from(b.buffer))), speaking };
    };
    const [a, b] = [await run(said.length), await run(7001)];
    assert.strictEqual(a.sound.length, said.length * 4);
    assert.ok(a.sound.equals(b.sound));
    assert.deepStrictEqual(a.speaking, b.speaking);
    // No jump where one stretch meets the next (every 4 s).
    const x = new Float32Array(a.sound.buffer, a.sound.byteOffset, said.length);
    const jump = (at0) => Math.max(...Array.from({ length: 960 }, (_, i) => Math.abs(x[at0 + i] - x[at0 + i - 1])));
    const usual = Math.max(...Array.from({ length: 60 }, (_, i) => jump(24000 + i * 7777)));
    [4, 8].forEach((s) => assert.ok(jump(s * VOICE_RATE - 480) <= usual * 1.2));
  });
  await check('only my voice: nobody speaking is left as it was, and soft edges of words are kept', async () => {
    const hum = Float32Array.from({ length: 4 * VOICE_RATE }, (_, i) => 0.05 * Math.sin((2 * Math.PI * 200 * i) / VOICE_RATE));
    const r = await makeVoice({ file: save('hum.wav', hum), look: null, alone: true, output: at('hum.flac') });
    assert.strictEqual(r.voice, false);
    const out = await read(at('hum.flac'));
    assert.ok(out.every((v, i) => Math.abs(v - hum[i]) < 1e-3));
    const kept = keptMoments([...Array(20).fill(0), 0.2, 0.9, 0.3, 0.2, ...Array(20).fill(0), 0.4, ...Array(9).fill(0)]);
    assert.strictEqual(kept.indexOf(1), 14);
    assert.strictEqual(kept.lastIndexOf(1), 29, 'a moment that is only maybe does not count on its own');
  });

  await check('a mic started before the camera is lined up', async () => {
    const found = await lineUpMic(at('cam.wav'), save('early.wav', part(12.34, 78)));
    assert.ok(found.sure);
    near(found.offset, 7.66, 0.004, 'offset');
  });
  await check('and one started after it, and stopped before it', async () => {
    const found = await lineUpMic(at('cam.wav'), save('late.wav', part(33.21, 60)));
    assert.ok(found.sure);
    near(found.offset, -13.21, 0.004, 'offset');
  });
  await check('two clocks running apart are measured', async () => {
    ff('-i', save('d.wav', part(15, 80)), '-af', `asetrate=${VOICE_RATE + 8},aresample=${VOICE_RATE}`, at('drift.wav'));
    const found = await lineUpMic(at('cam.wav'), at('drift.wav'));
    assert.ok(found.sure);
    near(found.drift * 1e6, -167, 25, 'drift (millionths)');
    near(found.offset + 40 * (1 + found.drift), 45 / (1 + 8 / VOICE_RATE), 0.004, 'in step 40 s in');
  });
  await check('a recording of something else is refused', async () => {
    assert.strictEqual((await lineUpMic(at('cam.wav'), save('other.wav', madeUpVoice(60, 99, 130)))).sure, false);
  });

  await check('the mic is heard on the video\'s clock, the camera only where the mic has nothing', async () => {
    const mic = { file: at('late.wav'), offset: -13.21, drift: 0, nudge: 0 };
    await makeVoice({ file: at('cam.wav'), mic, look: null, seconds: 50, output: at('laid.flac') });
    const out = await read(at('laid.flac'));
    assert.strictEqual(out.length, 50 * VOICE_RATE);
    const cam = await read(at('cam.wav'));
    const cut = (x, a, b) => x.subarray(a * VOICE_RATE, b * VOICE_RATE);
    near(lag(cut(part(20, 70), 15, 38), cut(out, 15, 38)), 0, 0.2, 'the mic in place (ms)');
    const same = (a, b) => { const x = cut(out, a, b); const y = cut(cam, a, b); let d = 0; let p = 0; for (let i = 0; i < x.length; i++) { d += (x[i] - y[i]) ** 2; p += y[i] ** 2; } return d / p; };
    assert.ok(same(1, 12) < 0.01, 'the camera before the mic starts');
    assert.ok(same(42, 49) < 0.01, 'and after it stops');
    assert.ok(same(15, 38) > 0.5, 'not under it');
  });

  await check('files: made once, the picture untouched, tracks pointed at their finished sound', async () => {
    ff('-f', 'lavfi', '-i', 'testsrc=s=160x90:r=25:d=24', '-i', at('noisy.wav'), '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', at('v.mp4'));
    const job = { baseName: 'job', videoPath: at('v.mp4'), outputDir: dir };
    assert.strictEqual(await voiceSoundFile(job, null), null);
    const [a, b] = await Promise.all([voiceSoundFile(job, { look: 'rich' }), voiceSoundFile(job, { look: 'rich' })]);
    assert.strictEqual(a, b);
    const made = fs.statSync(a).ino;
    const video = await voiceVideoFile(job, { look: 'rich' });
    assert.strictEqual(fs.statSync(a).ino, made, 'not made again');
    const picture = (f) => ff('-i', f, '-map', '0:v', '-c', 'copy', '-f', 'md5', '-').toString();
    assert.strictEqual(picture(video), picture(at('v.mp4')));
    near(lag(await read(a), await read(video)), 0, 0.3, 'the video\'s sound in step (ms)');

    const id = `test-voice-${process.pid}.wav`;
    fs.copyFileSync(at('noisy.wav'), path.join(AUDIO_UPLOADS_DIR, id));
    let finished;
    try {
      const audio = { audioTracks: [{ assetId: id, name: 'me', voice: 'radio' }, { assetId: 'gone.wav', name: 'x', voice: 'rich' }, { assetId: id, name: 'plain' }] };
      const out = await withVoiceTracks(audio);
      finished = await voiceTrackFile(id, { voice: 'radio' });
      assert.deepStrictEqual(out.audioTracks.map((t) => t.assetId), [path.basename(finished), 'gone.wav', id]);
      assert.strictEqual(audio.audioTracks[0].assetId, id, 'the project itself is not changed');
    } finally {
      fs.unlinkSync(path.join(AUDIO_UPLOADS_DIR, id));
      if (finished) fs.unlinkSync(finished);
    }
    await assert.rejects(voiceSoundFile(job, { mic: { assetId: 'gone.m4a' } }), /Add it again/);
  });

  await check('a long job says it is working, then hands over the result', async () => {
    let runs = 0;
    const slow = () => { runs += 1; return new Promise((res) => { setTimeout(() => res({ url: '/x' }), 120); }); };
    assert.strictEqual((await askFor('k', slow, 10)).status, 'working');
    assert.deepStrictEqual(await askFor('k', slow, 1000), { status: 'ready', url: '/x' });
    assert.strictEqual(runs, 1);
    assert.strictEqual((await askFor('bad', () => Promise.reject(new Error('inner detail')), 1000)).message, 'The voice could not be worked on just now. Try again.');
  });
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${passed} passed`);
