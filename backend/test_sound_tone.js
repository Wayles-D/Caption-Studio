/**
 * A SOUND'S TONE (V2.9.61, shared/soundTone.js): the four controls, how a
 * change is kept (own tone or a keyframe), and the EXPORT matching the
 * preview: a real FFmpeg run on two pure tones (100 Hz and 8 kHz) read back
 * sample by sample and compared with the Web Audio filter maths (the RBJ
 * biquads the Web Audio spec defines), steady and keyframed, for a sound
 * effect's own chain and for the video's own sound through the whole mix.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import {
  normalizeTone, isNeutralTone, toneAt, toneFilterParams, routeToneEdit, presetOf, withoutTone,
  clipHasTone, hasToneKeyframes, toneStages, clipToneSamples, TONE_PRESETS, TONE_FILTER
} from '../shared/soundTone.js';
import { keyframeVolumeNow, routeVolumeEdit, volumeAt } from '../shared/audioKeyframes.js';
import { normalizeSoundEvent, normalizeAudioTrack, isDefaultVideoAudio } from '../shared/audioTimeline.js';
import { normalizeVideoSound, isDefaultVideoSound } from '../shared/videoSound.js';
import { buildAudioMixGraph } from './utils/audioMixFilter.js';

let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`  ok  ${name}`); };
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (±${tol})`);

console.log('\nA sound\'s tone');

await check('the four controls map to the filters, and back to as recorded', () => {
  const open = toneFilterParams({});
  near(open.lowpass, 20000, 1e-6, 'open low-pass');
  near(open.highpass, 20, 1e-6, 'open high-pass');
  const shut = toneFilterParams({ muffle: 100, thin: 100, bass: -100, treble: 100 });
  near(shut.lowpass, 300, 1e-6, 'muffled');
  near(shut.highpass, 1800, 1e-6, 'thin');
  near(shut.bassDb, -12, 1e-9, 'bass');
  near(shut.trebleDb, 12, 1e-9, 'treble');
  // Phone call is about the telephone band, 300–3400 Hz.
  const phone = toneFilterParams(TONE_PRESETS.find((p) => p.id === 'phone').tone);
  assert.ok(phone.highpass > 250 && phone.highpass < 450, `phone low edge ${phone.highpass}`);
  assert.ok(phone.lowpass > 2800 && phone.lowpass < 4000, `phone top edge ${phone.lowpass}`);
  assert.deepStrictEqual(normalizeTone({ muffle: 500, bass: -900, x: 1 }), { muffle: 100, thin: 0, bass: -100, treble: 0 });
  assert.ok(isNeutralTone(null) && isNeutralTone({ muffle: 0.2 }) && !isNeutralTone({ treble: -3 }));
  assert.strictEqual(presetOf(TONE_PRESETS[1].tone).label, 'Next room');
  assert.strictEqual(presetOf({ muffle: 10 }), null);
});

await check('a saved sound keeps its tone; as recorded stores nothing', () => {
  const sfx = normalizeSoundEvent({ soundId: 'sharp-tick', startTime: 1, tone: { muffle: 60, thin: 'x' } });
  assert.deepStrictEqual(sfx.tone, { muffle: 60, thin: 0, bass: 0, treble: 0 });
  assert.ok(!('tone' in normalizeSoundEvent({ soundId: 'sharp-tick', tone: { muffle: 0 } })));
  assert.strictEqual(normalizeAudioTrack({ name: 'm', tone: { bass: 40 } }).tone.bass, 40);
  const parts = normalizeVideoSound([{ id: 'a', start: 0, end: 2, tone: { thin: 50 } }], 4);
  assert.strictEqual(parts[0].tone.thin, 50);
  assert.ok(!isDefaultVideoSound(parts), 'a toned part is a change to the video\'s sound');
  assert.ok(!isDefaultVideoAudio({ clips: parts }), 'so the export mixes it');
});

await check('a tone change: the clip\'s own tone, or a keyframe at the playhead once the tone is keyframed', () => {
  const plain = { id: 's', volume: 1 };
  const own = routeVolumeEdit(plain, { ...plain, tone: { muffle: 70 } }, 2);
  assert.strictEqual(own.tone.muffle, 70);
  assert.ok(!own.keyframes, 'no keyframes made');
  // Volume keyframed only: a tone change is still the clip's own.
  const levelKeyed = { ...plain, keyframes: [{ t: 0, easing: 'linear', values: { volume: 1 } }, { t: 4, easing: 'linear', values: { volume: 0.2 } }] };
  assert.strictEqual(routeVolumeEdit(levelKeyed, { ...levelKeyed, tone: { bass: 30 } }, 2).tone.bass, 30);
  // ◆ on a muffled clip keeps it muffled there…
  const muffled = { ...plain, tone: normalizeTone({ muffle: 80 }) };
  const k1 = { ...muffled, keyframes: keyframeVolumeNow(muffled, 0) };
  assert.strictEqual(k1.keyframes[0].values.muffle, 80);
  assert.strictEqual(k1.keyframes[0].values.volume, 1);
  assert.ok(hasToneKeyframes(k1));
  // …and a change at 3 s becomes a keyframe there; 0 s keeps 80.
  const k2 = routeToneEdit(k1, { ...k1, tone: { ...toneAt(k1, 3), muffle: 0 } }, 3);
  assert.deepStrictEqual(k2.tone, k1.tone, 'the own tone is left alone');
  assert.strictEqual(k2.keyframes.length, 2);
  assert.strictEqual(toneAt(k2, 0).muffle, 80);
  assert.strictEqual(toneAt(k2, 3).muffle, 0);
  near(toneAt(k2, 1.5).muffle, 20, 1e-6, 'eases between (ease-out, the default curve)');
  // A field keyframed for the first time keeps its old value at the other keyframes.
  const k3 = routeToneEdit(k2, { ...k2, tone: { ...toneAt(k2, 3), treble: 50 } }, 3);
  assert.strictEqual(toneAt(k3, 0).treble, 0);
  assert.strictEqual(toneAt(k3, 3).treble, 50);
  assert.strictEqual(k3.keyframes.length, 2, 'no extra keyframe at an existing one');
  // A volume edit on the same keyframed clip still works (volume keyed).
  const k4 = routeVolumeEdit(k3, { ...k3, volume: 0.5 }, 3);
  near(volumeAt(k4, 3), 0.5, 1e-9, 'volume at the keyframe');
  // As recorded: every tone value gone, the volume keyframes kept.
  const back = withoutTone(k4);
  assert.ok(!clipHasTone(back) && !hasToneKeyframes(back) && !back.tone);
  assert.ok(back.keyframes.every((k) => 'volume' in k.values));
});

await check('export stages: plain filters for a steady tone, asendcmd for a moving one, nothing as recorded', () => {
  assert.deepStrictEqual(toneStages(clipToneSamples({ id: 'x' }, 3), 'a'), []);
  const steady = toneStages(clipToneSamples({ tone: normalizeTone({ muffle: 50, treble: -20 }) }, 3), 'a');
  assert.strictEqual(steady.length, 2);
  assert.ok(steady[0].startsWith('lowpass=f=2449') && steady[1].startsWith('highshelf=g=-2.4'), steady.join(' | '));
  const moving = toneStages(clipToneSamples({ keyframes: [{ t: 0, easing: 'linear', values: { muffle: 0 } }, { t: 1, easing: 'easeInOut', values: { muffle: 90 } }] }, 3), 'a');
  assert.ok(moving[1].startsWith("asendcmd=c='0.030 lowpass@al f "), moving[1].slice(0, 60));
  assert.ok(!moving[1].includes(','), 'no commas inside the commands');
  assert.ok(moving.slice(2).every((s) => /@a[hlbt]=/.test(s)));
});

// ── Real FFmpeg vs the preview's filter maths ────────────────────────────

const RATE = 48000;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-tone-'));

/** Two pure tones, 100 Hz and 8 kHz, each at 0.25, as a wav. */
function sourceWav(seconds) {
  const file = path.join(dir, `src-${seconds}.wav`);
  execFileSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i',
    `aevalsrc=0.25*sin(2*PI*100*t)+0.25*sin(2*PI*8000*t):s=${RATE}:d=${seconds}`, '-ac', '1', '-c:a', 'pcm_f32le', file]);
  return file;
}
const readF32 = (file) => {
  const b = fs.readFileSync(file);
  return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
};
/** One channel of FFmpeg's output as floats. */
function runFfmpeg(args) {
  const out = path.join(dir, `out-${Math.random().toString(36).slice(2)}.raw`);
  execFileSync(ffmpegPath, ['-y', '-v', 'error', ...args, '-ac', '1', '-f', 'f32le', '-ar', String(RATE), out]);
  return readF32(out);
}
const pcm = (seconds) => {
  const n = Math.round(seconds * RATE);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = 0.25 * Math.sin(2 * Math.PI * 100 * i / RATE) + 0.25 * Math.sin(2 * Math.PI * 8000 * i / RATE);
  return x;
};

/** The Web Audio spec's biquad coefficients (the RBJ cookbook) for one filter. */
function coefficients(type, f, { q = TONE_FILTER.butterworthQ, gainDb = 0 } = {}) {
  const w0 = 2 * Math.PI * Math.min(f, RATE / 2 - 1) / RATE;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const A = Math.pow(10, gainDb / 40);
  if (type === 'lowpass' || type === 'highpass') {
    const alpha = sin / (2 * q);
    const b = type === 'lowpass' ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2] : [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
    return { b, a: [1 + alpha, -2 * cos, 1 - alpha] };
  }
  const alpha = (sin / 2) * Math.SQRT2; // slope 1
  const s = 2 * Math.sqrt(A) * alpha;
  if (type === 'lowshelf') {
    return { b: [A * ((A + 1) - (A - 1) * cos + s), 2 * A * ((A - 1) - (A + 1) * cos), A * ((A + 1) - (A - 1) * cos - s)],
      a: [(A + 1) + (A - 1) * cos + s, -2 * ((A - 1) + (A + 1) * cos), (A + 1) + (A - 1) * cos - s] };
  }
  return { b: [A * ((A + 1) + (A - 1) * cos + s), -2 * A * ((A - 1) + (A + 1) * cos), A * ((A + 1) + (A - 1) * cos - s)],
    a: [(A + 1) - (A - 1) * cos + s, 2 * ((A - 1) - (A + 1) * cos), (A + 1) - (A - 1) * cos - s] };
}

/** The preview's four filters run over x, their settings from `paramsAt(seconds)` (re-read every 512 samples). */
function previewFilter(x, paramsAt) {
  const stages = ['highpass', 'lowpass', 'lowshelf', 'highshelf'].map(() => ({ x1: 0, x2: 0, y1: 0, y2: 0 }));
  const y = new Float32Array(x.length);
  let co = null;
  for (let i = 0; i < x.length; i++) {
    if (i % 512 === 0) {
      const p = paramsAt(i / RATE);
      co = [coefficients('highpass', p.highpass), coefficients('lowpass', p.lowpass),
        coefficients('lowshelf', TONE_FILTER.bassHz, { gainDb: p.bassDb }), coefficients('highshelf', TONE_FILTER.trebleHz, { gainDb: p.trebleDb })];
    }
    let v = x[i];
    stages.forEach((st, k) => {
      const { b, a } = co[k];
      const out = (b[0] * v + b[1] * st.x1 + b[2] * st.x2 - a[1] * st.y1 - a[2] * st.y2) / a[0];
      st.x2 = st.x1; st.x1 = v; st.y2 = st.y1; st.y1 = out;
      v = out;
    });
    y[i] = v;
  }
  return y;
}

/** Each tone's level (its amplitude) in [from, to) seconds, by correlation. */
function levels(y, from, to) {
  const a = Math.round(from * RATE);
  const b = Math.round(to * RATE);
  const amp = (f) => {
    let s = 0; let c = 0;
    for (let i = a; i < b; i++) { s += y[i] * Math.sin(2 * Math.PI * f * i / RATE); c += y[i] * Math.cos(2 * Math.PI * f * i / RATE); }
    return 2 * Math.hypot(s, c) / (b - a);
  };
  return { low: amp(100), high: amp(8000) };
}
const dB = (v) => 20 * Math.log10(Math.max(1e-6, v / 0.25));

await check('a steady tone: FFmpeg\'s file matches the preview\'s filters within 0.5 dB (each preset)', () => {
  const src = sourceWav(1);
  for (const preset of TONE_PRESETS) {
    const stages = toneStages(clipToneSamples({ tone: normalizeTone(preset.tone) }, 1), 'a');
    const got = levels(runFfmpeg(['-i', src, '-af', stages.join(',')]), 0.3, 0.9);
    const want = levels(previewFilter(pcm(1), () => toneFilterParams(preset.tone)), 0.3, 0.9);
    near(dB(got.low), dB(want.low), 0.5, `${preset.label} 100 Hz`);
    near(dB(got.high), dB(want.high), 0.5, `${preset.label} 8 kHz`);
  }
  // And it really changes the sound: Underwater takes the 8 kHz tone away.
  const under = toneStages(clipToneSamples({ tone: normalizeTone(TONE_PRESETS[3].tone) }, 1), 'a');
  assert.ok(dB(levels(runFfmpeg(['-i', src, '-af', under.join(',')]), 0.3, 0.9).high) < -40);
});

await check('a keyframed tone: muffle 0 → 90 over 1–2 s, export follows the preview along the way', () => {
  const clip = { keyframes: [{ t: 1, easing: 'linear', values: { muffle: 0 } }, { t: 2, easing: 'easeInOut', values: { muffle: 90 } }] };
  const stages = toneStages(clipToneSamples(clip, 3), 'a');
  const got = runFfmpeg(['-i', sourceWav(3), '-af', stages.join(',')]);
  const want = previewFilter(pcm(3), (t) => toneFilterParams(toneAt(clip, t)));
  [[0.3, 0.9], [1.4, 1.5], [1.6, 1.7], [2.3, 2.9]].forEach(([a, b]) => {
    const g = levels(got, a, b);
    const w = levels(want, a, b);
    near(dB(g.high), dB(w.high), 1.5, `8 kHz in ${a}–${b} s`);
    near(dB(g.low), dB(w.low), 0.5, `100 Hz in ${a}–${b} s`);
  });
  assert.ok(dB(levels(got, 0.3, 0.9).high) > -1, 'open before');
  assert.ok(dB(levels(got, 2.3, 2.9).high) < -30, 'muffled after');
});

await check('the video\'s own sound through the whole export mix: a toned part, the rest as recorded', () => {
  const graph = buildAudioMixGraph({ soundEvents: [], audioTracks: [], video: { clips: [
    { id: 'a', start: 0, end: 1 },
    { id: 'b', start: 1, end: 2, tone: { thin: 100 } },
    { id: 'c', start: 2, end: 3, keyframes: [{ t: 0, easing: 'linear', values: { muffle: 0 } }, { t: 0.5, easing: 'linear', values: { muffle: 100 } }] }
  ] } }, { duration: 3, hasSourceAudio: true, firstInputIndex: 1 });
  assert.ok(graph, 'the mix is built');
  const y = runFfmpeg(['-i', sourceWav(3), '-filter_complex', graph.filterStages.join(';'), '-map', graph.outputLabel]);
  const first = levels(y, 0.2, 0.8);
  const thin = levels(y, 1.2, 1.8);
  const shut = levels(y, 2.6, 2.95);
  near(dB(first.low), 0, 0.5, 'as recorded: 100 Hz');
  near(dB(first.high), 0, 0.5, 'as recorded: 8 kHz');
  assert.ok(dB(thin.low) < -30, `thin part loses the 100 Hz tone (${dB(thin.low).toFixed(1)} dB)`);
  near(dB(thin.high), 0, 0.5, 'thin part keeps 8 kHz');
  assert.ok(dB(shut.high) < -50, `muffled at the end (${dB(shut.high).toFixed(1)} dB)`);
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${passed} checks passed`);
