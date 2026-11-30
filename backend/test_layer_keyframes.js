/**
 * UNIVERSAL KEYFRAMES, part 1 (V2.9.0) — images and shapes keyframed with the
 * shared engine: values ease (numbers), turn (rotation) and BLEND (colours);
 * times count from the layer's own start, so a move takes the animation along
 * and a trim or split keeps it where it was; an edit to a keyframed layer
 * becomes a keyframe; and a REAL ffmpeg export draws the shape where its
 * keyframes put it, frame by frame.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { tryRenderCaptionsWithGraphics } from './utils/graphicsExport.js';
import { evaluatePropertyAtTime, mixColours, interpolationOf, normalizeKeyframeList } from '../shared/keyframes.js';
import { layerAtTime, routeLayerEdit, keyframeLayerNow, shiftForNewStart, layerKeyframeSpans, readLayerValue } from '../shared/layerKeyframes.js';
import { normalizeShapeLayer, shapeLayerMotionSpans } from '../shared/shapeLayer.js';
import { normalizeImageLayer } from '../shared/imageLayer.js';

console.log('--- Layer keyframes (engine, editing, real ffmpeg render) ---');

console.log('\n[1] How each kind of value moves');
{
  assert.strictEqual(interpolationOf('positionX'), 'number');
  assert.strictEqual(interpolationOf('rotation'), 'angle');
  assert.strictEqual(interpolationOf('fillColor'), 'colour');
  assert.strictEqual(interpolationOf('textColor'), 'colour', 'text colour now blends too');
  assert.strictEqual(interpolationOf('fontFamily'), 'step', 'a font still switches outright');
  assert.strictEqual(mixColours('#FF0000', '#0000FF', 0.5), '#800080');
  const kf = [{ t: 0, easing: 'linear', values: { fillColor: '#FF0000', width: 10 } }, { t: 2, easing: 'linear', values: { fillColor: '#0000FF', width: 30 } }];
  assert.strictEqual(evaluatePropertyAtTime(kf, 'fillColor', 1), '#800080', 'a colour half way is the colours mixed');
  assert.strictEqual(evaluatePropertyAtTime(kf, 'width', 1), 20);
  const odd = [{ t: 0, values: { textColor: 'rgb(1,2,3)' } }, { t: 2, values: { textColor: '#FFFFFF' } }];
  assert.strictEqual(normalizeKeyframeList(odd).repaired, 0, 'an older colour format is kept, not dropped');
  assert.strictEqual(evaluatePropertyAtTime(odd, 'textColor', 1), 'rgb(1,2,3)', '…and holds, as it always did');
  console.log('✓ numbers ease, rotation turns, colours blend, fonts switch; old colour formats are kept');
}

console.log('\n[2] A shape at any moment of its keyframes; edits; moves, trims and splits');
{
  const base = normalizeShapeLayer({
    id: 'shp_k', kind: 'rectangle', start: 2, end: 6,
    transform: { x: 20, y: 50, width: 20, height: 20 },
    appearance: { fill: { color: '#FF0000' } },
    keyframes: [{ t: 0, easing: 'linear', values: { positionX: 20, fillColor: '#FF0000' } }, { t: 2, easing: 'linear', values: { positionX: 80, fillColor: '#0000FF' } }]
  });
  assert.strictEqual(base.keyframes.length, 2, 'keyframes are kept on load');
  assert.strictEqual(normalizeImageLayer({ id: 'img', assetId: 'a', naturalWidth: 10, naturalHeight: 10, start: 0, end: 2, keyframes: base.keyframes }).keyframes.length, 2, 'images keep theirs too');
  assert.strictEqual(normalizeShapeLayer({ ...base, keyframes: [] }).keyframes, undefined, 'none is none');
  const mid = layerAtTime(base, 3); // 1s into the clip
  assert.strictEqual(mid.transform.x, 50);
  assert.strictEqual(mid.appearance.fill.color, '#800080');
  assert.strictEqual(base.transform.x, 20, 'the stored layer is untouched');
  const plain = normalizeShapeLayer({ id: 'p', kind: 'ellipse', start: 0, end: 2 });
  assert.strictEqual(layerAtTime(plain, 1), plain, 'a layer without keyframes is drawn exactly as before');

  // Moving the clip takes the animation with it — nothing to update.
  const moved = { ...base, start: 5, end: 9 };
  assert.strictEqual(layerAtTime(moved, 6).transform.x, 50, 'moved 3s later, the same animation 3s later');

  // An edit at the playhead (timeline 3s = 1s in) becomes a keyframe; the resting value stays.
  const edited = routeLayerEdit(base, { ...base, transform: { ...base.transform, y: 70 } }, 3);
  assert.strictEqual(edited.transform.y, 50, 'the resting value is unchanged');
  assert.ok(edited.keyframes.some((k) => Math.abs(k.t - 1) < 1e-9 && k.values.positionY === 70), 'a keyframe at the playhead holds the new value');
  assert.strictEqual(routeLayerEdit(plain, { ...plain, transform: { ...plain.transform, y: 70 } }, 1).transform.y, 70, 'without keyframes an edit just changes it');
  const snap = keyframeLayerNow(base, 'shape', 3).find((k) => Math.abs(k.t - 1) < 1e-9);
  assert.strictEqual(snap.values.positionX, 50, '◆ captures how it looks right now');
  assert.strictEqual(snap.values.fillColor, '#800080');

  // Trimming the start, or the later half of a split: the keyframes stay where they were on the timeline.
  const trimmed = { ...base, start: 3, ...shiftForNewStart(base, 3) };
  assert.strictEqual(layerAtTime(trimmed, 3.5).transform.x, layerAtTime(base, 3.5).transform.x, 'trim the start: same position at the same moment');
  assert.deepStrictEqual(layerKeyframeSpans(base), [{ start: 2, end: 4 }], 'the exporter samples where it moves');
  assert.ok(shapeLayerMotionSpans(base).some((s) => s.start === 2 && s.end === 4), '…through the shape\'s own motion spans');
  assert.strictEqual(readLayerValue(base, 'fillColor'), '#FF0000');
  console.log('✓ the look at any moment; edits key at the playhead; moves, trims and splits keep the animation in place');
}

console.log('\n[3] In the exported file');
const WIDTH = 360;
const HEIGHT = 640;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-layerkf-'));
function run(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.slice(-2000)))));
  });
}
const src = path.join(work, 'src.mp4');
await run(['-y', '-f', 'lavfi', '-i', `color=c=0x101010:s=${WIDTH}x${HEIGHT}:d=3:r=30`, '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=3',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', src]);
// A square that slides from x 20% to 80% between 0.5s and 2.5s, red turning blue.
const shape = normalizeShapeLayer({
  id: 'shp_x', kind: 'rectangle', start: 0, end: 3,
  transform: { x: 20, y: 50, width: 16, height: 9 },
  appearance: { fill: { color: '#FF0000' } },
  keyframes: [{ t: 0.5, easing: 'linear', values: { positionX: 20, fillColor: '#FF0000' } }, { t: 2.5, easing: 'linear', values: { positionX: 80, fillColor: '#0000FF' } }]
});
const out = path.join(work, 'out.mp4');
const ok = await tryRenderCaptionsWithGraphics(src, [], { preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', shapeLayers: [shape] }, out, path.join(work, 'frames'));
assert.strictEqual(ok, true, 'rendered by the graphics pipeline');

/** Where the square is (the centre of its coloured pixels, as % of the width) and its colour. */
async function squareAt(time) {
  const raw = path.join(work, `f-${Math.round(time * 1000)}.raw`);
  await run(['-y', '-ss', String(time), '-i', out, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
  const buf = fs.readFileSync(raw);
  let sx = 0; let n = 0; let r = 0; let b = 0;
  for (let y = Math.round(HEIGHT * 0.45); y < HEIGHT * 0.55; y++) for (let x = 0; x < WIDTH; x++) {
    const i = (y * WIDTH + x) * 3;
    if (buf[i] + buf[i + 2] > 150) { sx += x; n++; r += buf[i]; b += buf[i + 2]; }
  }
  return { x: n ? +((sx / n / WIDTH) * 100).toFixed(1) : null, red: n ? Math.round(r / n) : 0, blue: n ? Math.round(b / n) : 0 };
}
const at0 = await squareAt(0.2);
const at1 = await squareAt(1.5);
const at2 = await squareAt(2.8);
console.log(`  0.2s ${JSON.stringify(at0)}  1.5s ${JSON.stringify(at1)}  2.8s ${JSON.stringify(at2)}`);
assert.ok(Math.abs(at0.x - 20) < 2.5 && at0.red > 180 && at0.blue < 60, 'before its first keyframe: at 20%, red');
assert.ok(Math.abs(at1.x - 50) < 3, 'half way: half way across');
assert.ok(at1.red > 80 && at1.blue > 80, '…and half way between red and blue');
assert.ok(Math.abs(at2.x - 80) < 2.5 && at2.blue > 180 && at2.red < 60, 'after its last keyframe: at 80%, blue');
console.log('✓ the export draws the shape where its keyframes put it, its colour blending');

// FRAME-ACCURATE at 60fps: the move is drawn on EVERY frame (it used to be
// sampled at most ~40 times a second, so every other 60fps frame repeated).
const src60 = path.join(work, 'src60.mp4');
await run(['-y', '-f', 'lavfi', '-i', `color=c=0x101010:s=${WIDTH}x${HEIGHT}:d=3:r=60`, '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=3',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', src60]);
const out60 = path.join(work, 'out60.mp4');
assert.strictEqual(await tryRenderCaptionsWithGraphics(src60, [], { preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', shapeLayers: [shape] }, out60, path.join(work, 'frames60')), true);
const raw60 = path.join(work, 'run60.raw');
await run(['-y', '-ss', '1.2', '-i', out60, '-frames:v', '8', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw60]);
const all60 = fs.readFileSync(raw60);
const frameBytes = WIDTH * HEIGHT * 3;
const xs = [];
for (let f = 0; f < 8; f++) {
  let sx = 0; let n = 0;
  for (let y = Math.round(HEIGHT * 0.45); y < HEIGHT * 0.55; y++) for (let x = 0; x < WIDTH; x++) {
    const i = f * frameBytes + (y * WIDTH + x) * 3;
    if (all60[i] + all60[i + 2] > 150) { sx += x; n++; }
  }
  xs.push(+(sx / n).toFixed(2));
}
const repeats = xs.slice(1).filter((x, i) => Math.abs(x - xs[i]) < 0.05).length;
console.log(`  60fps, 8 consecutive frames: x = ${xs.join(', ')} (${repeats} repeated)`);
assert.strictEqual(repeats, 0, 'every 60fps frame of the move is its own position');
console.log('✓ 60fps: a keyframed move is drawn on every frame');

fs.rmSync(work, { recursive: true, force: true });
console.log('\nAll layer keyframe checks passed.');
