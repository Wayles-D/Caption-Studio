/**
 * UNIVERSAL KEYFRAMES, part 2 (V2.9.0) — a sound's or a music track's VOLUME
 * keyframed. The export's ffmpeg expression must follow exactly the curve the
 * preview follows (every easing), a real mixed file must get quieter where the
 * keyframes say, and edits, trims and splits keep the curve in place.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { volumeAt, volumeExpression, volumeEnvelope, routeVolumeEdit, keyframeVolumeNow, shiftAudioKeyframesForNewStart } from '../shared/audioKeyframes.js';
import { normalizeAudioTrack, normalizeSoundEvent } from '../shared/audioTimeline.js';
import { EASING_TYPES } from '../shared/motion/easing.js';
import { buildAudioMixGraph, AUDIO_UPLOADS_DIR } from './utils/audioMixFilter.js';

console.log('--- Volume keyframes (curve, editing, real ffmpeg mix) ---');

/** ffmpeg's expression, run in JS — its functions, its `t`. */
function runExpression(expr, t) {
  const js = expr.replace(/\bif\(/g, '_if(');
  // eslint-disable-next-line no-new-func
  return new Function('t', `const lt=(a,b)=>+(a<b),lte=(a,b)=>+(a<=b),gte=(a,b)=>+(a>=b),pow=Math.pow,exp=Math.exp,cos=Math.cos,sin=Math.sin,sqrt=Math.sqrt,max=Math.max,min=Math.min,floor=Math.floor,ceil=Math.ceil,PI=Math.PI,_if=(c,a,b)=>(c?a:b);return ${js};`)(t);
}

console.log('\n[1] The export\'s curve is the preview\'s, for every easing');
for (const easing of EASING_TYPES) {
  const clip = { volume: 1, keyframes: [{ t: 0.5, easing: 'linear', values: { volume: 1 } }, { t: 2.5, easing, values: { volume: 0.2 } }, { t: 3, easing: 'linear', values: { volume: 0.6 } }] };
  const expr = volumeExpression(clip);
  for (let t = 0; t <= 4; t += 0.05) {
    const want = volumeAt(clip, t);
    const got = runExpression(expr, t);
    assert.ok(Math.abs(want - got) < 1e-3, `${easing} at ${t.toFixed(2)}s: preview ${want.toFixed(4)}, export ${got.toFixed(4)}`);
  }
}
assert.strictEqual(volumeExpression({ volume: 0.5 }), null, 'no keyframes: no curve, the fixed level as before');
const env = volumeEnvelope({ keyframes: [{ t: 1, values: { volume: 1 } }, { t: 2, easing: 'ease-out', values: { volume: 0 } }] }, 3);
assert.ok(env.length > 10 && env[0].t === 0 && env.at(-1).t === 2, 'the preview\'s ramps follow a curved segment closely');
console.log(`✓ ${EASING_TYPES.join(', ')}: export equals preview within 0.001 at every 50ms`);

console.log('\n[2] Editing a keyframed level; trims and splits');
{
  const track = normalizeAudioTrack({ id: 'aud_x', assetId: 'x', startTime: 2, volume: 0.8, keyframes: [{ t: 0, values: { volume: 0.8 } }] });
  assert.strictEqual(track.keyframes.length, 1, 'kept on load');
  assert.strictEqual(normalizeSoundEvent({ soundId: 'tick', keyframes: [] }).keyframes, undefined, 'none is none');
  const edited = routeVolumeEdit(track, { ...track, volume: 0.2 }, 1.5);
  assert.strictEqual(edited.volume, 0.8, 'the level itself is unchanged…');
  assert.ok(edited.keyframes.some((k) => k.t === 1.5 && k.values.volume === 0.2), '…the new level is a keyframe at the playhead');
  const plain = normalizeAudioTrack({ id: 'p', assetId: 'x', volume: 0.8 });
  assert.strictEqual(routeVolumeEdit(plain, { ...plain, volume: 0.2 }, 1).volume, 0.2, 'not keyframed: the level just changes');
  assert.strictEqual(keyframeVolumeNow(edited, 0.75).find((k) => k.t === 0.75).values.volume, volumeAt(edited, 0.75), '◆ holds the level heard there');
  const trimmed = { ...edited, startTime: 3, ...shiftAudioKeyframesForNewStart(edited, 1) };
  assert.strictEqual(volumeAt(trimmed, 0.5), volumeAt(edited, 1.5), 'head trimmed by 1s: the same level at the same moment');
}
console.log('✓ a new level keys at the playhead; trims keep the curve where it was');

console.log('\n[3] In a real mixed file');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-volkf-'));
function run(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.slice(-2000)))));
  });
}
fs.mkdirSync(AUDIO_UPLOADS_DIR, { recursive: true });
const assetId = `kftest_${Date.now()}.wav`;
const asset = path.join(AUDIO_UPLOADS_DIR, assetId);
await run(['-y', '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=4', '-af', 'volume=0.5', asset]);
try {
  // Full level until 0.5s, down to 20% by 2.5s, held.
  const bed = normalizeAudioTrack({
    id: 'aud_bed', assetId, name: 'Bed', startTime: 0, sourceDuration: 4, volume: 1,
    keyframes: [{ t: 0.5, easing: 'linear', values: { volume: 1 } }, { t: 2.5, easing: 'linear', values: { volume: 0.2 } }]
  });
  const graph = buildAudioMixGraph({ soundEvents: [], audioTracks: [bed] }, { duration: 4, hasSourceAudio: false, firstInputIndex: 0 });
  assert.ok(graph.filterStages.join(';').includes(':eval=frame'), 'the mix uses the curve');
  const out = path.join(work, 'mix.wav');
  await run(['-y', ...graph.inputArgs, '-filter_complex', graph.filterStages.join(';'), '-map', graph.outputLabel, '-t', '4', out]);
  const raw = path.join(work, 'mix.f32');
  await run(['-y', '-i', out, '-f', 'f32le', '-ac', '1', '-ar', '48000', raw]);
  const buf = fs.readFileSync(raw);
  const samples = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  const rms = (from, to) => {
    let sum = 0; let n = 0;
    for (let i = Math.round(from * 48000); i < Math.round(to * 48000); i++) { sum += samples[i] * samples[i]; n++; }
    return Math.sqrt(sum / n);
  };
  const full = rms(0.1, 0.4);
  const mid = rms(1.45, 1.55) / full;
  const low = rms(3.0, 3.8) / full;
  console.log(`  level: before 1.00, at 1.5s ${mid.toFixed(3)} (curve 0.600), after ${low.toFixed(3)} (curve 0.200)`);
  assert.ok(Math.abs(mid - 0.6) < 0.03, 'half way down the ramp');
  assert.ok(Math.abs(low - 0.2) < 0.02, 'held at 20% after the last keyframe');
  console.log('✓ the mixed file follows the volume keyframes');

  // Motion engine V2 (V2.9.31): the new curves' exact forms run in real ffmpeg too.
  for (const easing of ['elastic-out', 'bounce-in-out', 'spring(0.4)', 'circ-in-out', 'expo-in', 'steps(4)', 'cubic-bezier(0.2, 0.9, 0.3, 1)']) {
    const curved = normalizeAudioTrack({
      id: 'aud_bed', assetId, name: 'Bed', startTime: 0, sourceDuration: 4, volume: 1,
      keyframes: [{ t: 0.5, easing: 'linear', values: { volume: 1 } }, { t: 2.5, easing, values: { volume: 0.2 } }]
    });
    const g2 = buildAudioMixGraph({ soundEvents: [], audioTracks: [curved] }, { duration: 4, hasSourceAudio: false, firstInputIndex: 0 });
    const out2 = path.join(work, 'mix2.wav');
    await run(['-y', ...g2.inputArgs, '-filter_complex', g2.filterStages.join(';'), '-map', g2.outputLabel, '-t', '4', out2]);
    const raw2 = path.join(work, 'mix2.f32');
    await run(['-y', '-i', out2, '-f', 'f32le', '-ac', '1', '-ar', '48000', raw2]);
    const b2 = fs.readFileSync(raw2);
    const s2 = new Float32Array(b2.buffer, b2.byteOffset, b2.byteLength / 4);
    const rms2 = (from, to) => { let sum = 0; let n = 0; for (let i = Math.round(from * 48000); i < Math.round(to * 48000); i++) { sum += s2[i] * s2[i]; n++; } return Math.sqrt(sum / n); };
    const ref = rms2(0.1, 0.4);
    const at = rms2(0.98, 1.02) / ref;
    // ffmpeg sets the level once per audio frame (~21ms), so the measured level
    // lies within the curve's own range over the window, one frame either side.
    const along = Array.from({ length: 41 }, (_, i) => volumeAt(curved, 0.955 + i * 0.002));
    const lo = Math.min(...along); const hi = Math.max(...along);
    console.log(`  ${easing}: at 1.0s ${at.toFixed(3)} (curve ${lo.toFixed(3)}-${hi.toFixed(3)})`);
    assert.ok(at > lo - 0.02 && at < hi + 0.02, `${easing} in a real mix follows its curve`);
  }
  console.log('✓ the new curves play in real ffmpeg mixes');
} finally {
  fs.rmSync(asset, { force: true });
  fs.rmSync(work, { recursive: true, force: true });
}

console.log('\nAll volume keyframe checks passed.');
