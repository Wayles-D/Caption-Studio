/**
 * COPIES AND MOTION THAT FOLLOWS THE SOUND (V2.9.63) — Motion Studio's
 * repeater (a part drawn as copies in a line, a circle or a grid, each able
 * to wait behind the last) rendered on the export's canvas and measured in
 * pixels; and the sound → keyframes maths (loudness, beat pulses, the curve
 * thinned, the keyframes written, made again from the same base, taken off).
 */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { normalizeScene, drawMotionScene, sceneMotionSpans, keys } from '../shared/motionStudio/index.js';
import { normalizeRepeat, copyTransform } from '../shared/motionStudio/repeat.js';
import { loudnessEnvelope, beatPulse, loudnessCurve, soundKeyframes } from '../shared/motionStudio/soundMotion.js';
import { applySoundMotion, removeSoundMotion, setRepeat, valueAt } from '../shared/motionStudio/edit.js';
import { evaluateProp } from '../shared/motionStudio/props.js';

if (typeof globalThis.Path2D !== 'function') globalThis.Path2D = Path2D;
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m} (${a} vs ${b})`);
console.log('--- Copies and motion with the sound ---');

const W = 600; const H = 600;
function render(scene, time) {
  const c = createCanvas(W, H); const ctx = c.getContext('2d');
  drawMotionScene(ctx, scene, { width: W, height: H, time });
  return ctx.getImageData(0, 0, W, H).data;
}
/** Red coverage (alpha-weighted) in a box around (x, y). */
const redAt = (px, x, y, r = 12) => {
  let n = 0;
  for (let yy = Math.max(0, y - r); yy < Math.min(H, y + r); yy += 1) for (let xx = Math.max(0, x - r); xx < Math.min(W, x + r); xx += 1) {
    const i = (yy * W + xx) * 4; if (px[i] > 150 && px[i + 1] < 90) n += px[i + 3] / 255;
  }
  return n;
};
const square = (extra = {}) => ({ id: 'sq', kind: 'shape', shape: { type: 'rect', w: 40, h: 40 }, fill: { color: '#FF0000' }, transform: { x: 100, y: 300 }, ...extra });
const sceneOf = (...nodes) => normalizeScene({ width: W, height: H, nodes });

// 1. The setting.
{
  ok(normalizeRepeat({ count: 1 }) === null, 'one copy is no copies');
  const r = normalizeRepeat({ count: 99, layout: 'spiral', scale: 0, fade: 2 });
  ok(r.count === 40 && r.layout === 'line' && r.scale === 0.05 && r.fade === 1, 'held to sensible limits');
  const g = copyTransform(normalizeRepeat({ count: 6, layout: 'grid', columns: 3, x: 50, y: 70 }), 4);
  ok(g.dx === 50 && g.dy === 70, 'grid: copy 4 is row 2, column 2');
  const c = copyTransform(normalizeRepeat({ count: 4, layout: 'circle', radius: 100 }), 1);
  near(c.dx, 100, 1e-9, 'circle: a quarter turn round'); near(c.dy, 0, 1e-9, 'circle: level with the middle');
  ok(c.rotation === 90, 'circle: faces out');
  const f = copyTransform(normalizeRepeat({ count: 5, fade: 0, scale: 0.5, delay: 0.1 }), 4);
  ok(f.opacity === 0 && f.scale === 0.0625 && Math.abs(f.wait - 0.4) < 1e-9, 'last copy: faded, smallest, waits longest');
  const s = setRepeat(sceneOf(square()), 'sq', { count: 3 });
  ok(s.nodes[0].repeat.count === 3 && s.nodes[0].repeat.layout === 'line', 'setRepeat starts from the defaults');
  ok(!setRepeat(s, 'sq', null).nodes[0].repeat, 'and null takes the copies away');
  ok(normalizeScene(s).nodes[0].repeat.count === 3, 'kept by the scene');
}

// 2. In a line, fading out.
{
  const px = render(sceneOf(square({ repeat: { count: 4, layout: 'line', x: 100, y: 0, fade: 0 } })), 0);
  const a = [100, 200, 300, 400].map((x) => redAt(px, x, 300));
  ok(a[0] > 500 && a[1] > 200 && a[3] < 1, `four copies along the line, the last faded away (${a.map(Math.round)})`);
  ok(a[0] > a[1] && a[1] > a[2] && a[2] > a[3], 'each copy fainter than the one before');
  ok(redAt(px, 500, 300) === 0, 'nothing past the last copy');
}

// 3. In a circle round the part, and copies of a group carry its parts inside.
{
  const group = { id: 'g', kind: 'group', transform: { x: 300, y: 300 }, repeat: { count: 4, layout: 'circle', radius: 150 } };
  const child = { id: 'c', kind: 'shape', parent: 'g', shape: { type: 'rect', w: 30, h: 30 }, fill: { color: '#FF0000' } };
  const px = render(sceneOf(group, child), 0);
  const spots = [[300, 150], [450, 300], [300, 450], [150, 300]].map(([x, y]) => redAt(px, x, y));
  ok(spots.every((n) => n > 300), `a copy at top, right, bottom and left (${spots.map(Math.round)})`);
  ok(redAt(px, 300, 300) === 0, 'none left in the middle');
}

// 4. Each copy waits: a moving part leaves a trail.
{
  const mover = square({ transform: { x: keys([[0, 100], [1, 500, 'linear']]), y: 300 }, repeat: { count: 3, layout: 'line', x: 0, y: 0, delay: 0.25 } });
  const scene = sceneOf(mover);
  const px = render(scene, 0.5);
  ok(redAt(px, 300, 300) > 500 && redAt(px, 200, 300) > 500 && redAt(px, 100, 300) > 500, 'at 0.5 s: the part at 300, copies behind at 200 and 100');
  ok(redAt(px, 400, 300) === 0, 'nothing ahead of the part');
  const late = render(scene, 1.5);
  ok(redAt(late, 500, 300) > 500 && redAt(late, 400, 300) === 0, 'the last copy catches up after the part stops');
  ok(sceneMotionSpans(scene).some((s) => s.end >= 1.5 - 1e-9), 'the export keeps sampling until the last copy has stopped');
  const before = sceneOf(square({ in: 0.2, transform: { x: 100, y: 300 }, repeat: { count: 2, x: 200, y: 0, delay: 0.3 } }));
  const at = render(before, 0.3);
  ok(redAt(at, 100, 300) > 500 && redAt(at, 300, 300) === 0, 'a copy waiting from before the part comes on is not drawn yet');
}

// 5. Turned and sized about its own middle.
{
  const px = render(sceneOf(square({ repeat: { count: 2, x: 200, y: 0, scale: 2 } })), 0);
  const big = redAt(px, 300, 300, 45); const small = redAt(px, 100, 300, 45);
  near(big / small, 4, 0.3, 'the second copy is twice the size, about its own middle');
}

// 6. The sound: loudness.
{
  const rate = 8000;
  const s = new Float32Array(rate * 2);
  for (let i = rate; i < s.length; i += 1) s[i] = 0.5 * Math.sin((2 * Math.PI * 220 * i) / rate);
  const env = loudnessEnvelope(s, rate, 20);
  ok(env.length === 40 && env[5].strength === 0 && env[30].strength > 0.95, 'silent then loud, as 0 then 1');
  ok(Math.abs(env[10].time - 0.5) < 1e-9, 'one point every 1/20 s');
  const curve = loudnessCurve(env, { length: 2, smooth: 0 });
  ok(curve[0].s === 0 && curve[curve.length - 1].s > 0.95, 'the curve rises with the sound');
  ok(curve.length < 15, `a steady sound needs few keys (${curve.length})`);
  const slow = loudnessCurve(env.map((p) => ({ ...p, strength: p.time < 1 ? 1 : 0 })), { length: 2, smooth: 1 });
  const fast = loudnessCurve(env.map((p) => ({ ...p, strength: p.time < 1 ? 1 : 0 })), { length: 2, smooth: 0 });
  const after = (c) => { const k = c.filter((x) => x.t <= 1.2); return k[k.length - 1].s; };
  ok(after(slow) > after(fast) + 0.2, 'smoother falls more slowly');
}

// 7. The sound: beats.
{
  const pulse = beatPulse([{ time: 0.5, strength: 1 }, { time: 0.6, strength: 0 }, { time: 3, strength: 1 }], { length: 2, settle: 0.25 });
  ok(pulse.every((k, i) => i === 0 || k.t > pulse[i - 1].t), 'key times only go forward');
  const peak = pulse.find((k) => k.t === 0.5);
  ok(peak && peak.s === 1, 'up on the beat, as strong as it is');
  ok(pulse.find((k) => k.t === 0.56)?.s === 0, 'back down before the next beat when it comes sooner');
  ok(pulse.find((k) => k.t === 0.6)?.s === 0.4, 'a weak beat still moves a little');
  ok(!pulse.some((k) => k.t > 2), 'nothing after the motion ends');
  ok(beatPulse([{ time: 1, strength: 0 }], { length: 2, even: true }).some((k) => k.s === 1), 'every beat the same with "even"');
  const kf = soundKeyframes('transform.scale', 1, 0.5, pulse);
  ok(evaluateProp(kf, 0.5) === 1.3 && evaluateProp(kf, 0.3) === 1, 'size: up 30% on the beat at half strength, back to its own size between');
}

// 8. Written onto a part: one base, made again, taken off; rendered.
{
  let scene = sceneOf(square({ transform: { x: 300, y: 300, scale: 1.5 } }));
  const pulse = beatPulse([{ time: 0.5, strength: 1 }], { length: 2 });
  scene = applySoundMotion(scene, 'sq', 'transform.scale', pulse, 1, 0);
  const nd = scene.nodes[0];
  ok(nd.soundBase['transform.scale'] === 1.5 && Array.isArray(nd.transform.scale.k), 'keyframes written, the size it had kept');
  ok(normalizeScene(scene).nodes[0].soundBase['transform.scale'] === 1.5, 'kept by the scene');
  const again = applySoundMotion(scene, 'sq', 'transform.scale', pulse, 0.5, 0.5);
  near(evaluateProp(again.nodes[0].transform.scale, 0.5), 1.95, 1e-9, 'made again from the size it had, not from the middle of a pulse');
  const on = render(scene, 0.5); const off = render(scene, 0.2);
  ok(redAt(on, 300, 300, 60) > redAt(off, 300, 300, 60) * 1.5, 'bigger on the beat than before it');
  const back = removeSoundMotion(scene, 'sq', 'transform.scale');
  ok(valueAt(back.nodes[0], 'transform.scale', 0.5) === 1.5 && !back.nodes[0].soundBase, 'taken off: its own size again, no keys');
  const glow = applySoundMotion(sceneOf(square()), 'sq', 'effects.glow', pulse, 1, 0);
  ok(evaluateProp(glow.nodes[0].effects.glow, 0.5) === 80 && glow.nodes[0].effects.shadowOpacity === 0, 'glow keys on a part with no effects yet');
}

console.log(`All ${checks} copies and sound checks passed.`);
