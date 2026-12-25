/**
 * STICK TO AN OBJECT (V2.9.69) — shared/objects/stick.js: a track's boxes
 * turned into a layer's position (and scale) keyframes, checked through the
 * keyframe engine the preview and the export draw layers with.
 */
import assert from 'assert';
import { boxOnCanvas, stuckValues, stickKeyframes, simplifyKeys, replaceStuckKeys, stuckProperties, STICK_STEP } from '../shared/objects/stick.js';
import { videoBoxToComposition } from '../shared/objects/coordinates.js';
import { layerAtTime } from '../shared/layerKeyframes.js';
import { evaluatePropertyAtTime } from '../shared/keyframes.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m} (${a} vs ${b})`);
console.log('--- Stick to an object ---');

// 1. The box on the canvas.
{
  const placement = { canvasWidth: 1080, canvasHeight: 1920, boxWidth: 1080, boxHeight: 1920, transform: { offsetXPct: 0, offsetYPct: 0, scale: 1, rotation: 0 } };
  const b = boxOnCanvas(videoBoxToComposition({ x: 0.2, y: 0.4, width: 0.2, height: 0.1 }, placement));
  near(b.cx, 0.3, 1e-9, 'centre x'); near(b.cy, 0.45, 1e-9, 'centre y');
  near(b.size, Math.sqrt(0.2 * 0.1), 1e-9, 'size: the square root of its area');
  const moved = boxOnCanvas(videoBoxToComposition({ x: 0.2, y: 0.4, width: 0.2, height: 0.1 }, { ...placement, transform: { offsetXPct: 10, offsetYPct: 0, scale: 2, rotation: 0 } }));
  near(moved.cx, 0.5 + (0.3 - 0.5) * 2 + 0.1, 1e-9, 'the video moved and zoomed: the box where it now shows');
  near(moved.size, b.size * 2, 1e-9, 'and twice as big');
  const turned = boxOnCanvas(videoBoxToComposition({ x: 0.2, y: 0.4, width: 0.2, height: 0.1 }, { ...placement, transform: { rotation: 90 } }));
  near(turned.size, b.size, 1e-9, 'a turned video keeps its size');
  ok(boxOnCanvas(null) === null, 'no box, nothing');
}

// 2. Where the layer goes: its place next to the object kept.
{
  const anchor = { x: 40, y: 20, scale: 1.5, box: { cx: 0.5, cy: 0.3, size: 0.1 } };
  const same = stuckValues(anchor.box, anchor);
  ok(same.positionX === 40 && same.positionY === 20 && same.scale === undefined, 'at the moment it was stuck: exactly where it was; position only writes no scale');
  const moved = stuckValues({ cx: 0.7, cy: 0.4, size: 0.1 }, anchor);
  near(moved.positionX, 60, 1e-9, 'the object moves right 20%: so does the layer');
  near(moved.positionY, 30, 1e-9, 'and down 10%');
  const bigger = stuckValues({ cx: 0.5, cy: 0.3, size: 0.2 }, anchor, 'size');
  near(bigger.scale, 3, 1e-9, 'size: twice as big, twice the scale');
  near(bigger.positionX, 30, 1e-9, 'and twice as far from its centre');
  near(stuckValues({ cx: 0.5, cy: 0.3, size: 0.2 }, anchor, 'position').positionX, 40, 1e-9, 'position only: the distance stays');
}

// 3. Keys: one per moment, thinned, none where the object is not seen.
{
  const anchor = { x: 50, y: 50, scale: 1, box: { cx: 0.5, cy: 0.5, size: 0.1 } };
  const straight = Array.from({ length: 31 }, (_, i) => ({ t: i * STICK_STEP, box: { cx: 0.5 + i * 0.01, cy: 0.5, size: 0.1 } }));
  const keys = stickKeyframes(straight, anchor);
  ok(keys.length === 2, `a straight steady move: two keys are enough (${keys.length})`);
  near(evaluatePropertyAtTime(keys, 'positionX', 15 * STICK_STEP), 65, 1e-6, 'and the middle is still right');
  const curve = Array.from({ length: 61 }, (_, i) => ({ t: i * STICK_STEP, box: { cx: 0.5 + 0.2 * Math.sin(i / 8), cy: 0.5 + 0.1 * Math.cos(i / 5), size: 0.1 } }));
  const ck = stickKeyframes(curve, anchor);
  ok(ck.length > 4 && ck.length < 61, `a curving path: more keys, fewer than moments (${ck.length})`);
  const worst = Math.max(...curve.map((s) => Math.hypot(
    evaluatePropertyAtTime(ck, 'positionX', s.t) - s.box.cx * 100,
    evaluatePropertyAtTime(ck, 'positionY', s.t) - s.box.cy * 100)));
  ok(worst < 0.25, `never more than a hair off the object (${worst.toFixed(3)}% of the frame)`);
  ok(ck.every((k) => k.easing === 'linear'), 'linear between keys: the track is already smooth');
  const gap = [...straight.slice(0, 10), { t: 10 * STICK_STEP, box: null }, { t: 11 * STICK_STEP, box: null }, ...straight.slice(12)];
  const gk = stickKeyframes(gap, anchor);
  ok(!gk.some((k) => Math.abs(k.t - 10 * STICK_STEP) < 1e-9 || Math.abs(k.t - 11 * STICK_STEP) < 1e-9), 'no key where the object is not seen');
  ok(gk.some((k) => Math.abs(k.t - 9 * STICK_STEP) < 1e-9) && gk.some((k) => Math.abs(k.t - 12 * STICK_STEP) < 1e-9), 'the stretches on each side keep their ends');
  ok(stickKeyframes([], anchor).length === 0 && simplifyKeys([]).length === 0, 'nothing in, nothing out');
}

// 4. Sticking again replaces only what it wrote.
{
  const old = [
    { t: 0, easing: 'ease-out', values: { positionX: 10, opacity: 50 } },
    { t: 1, easing: 'linear', values: { positionX: 20, positionY: 30 } },
    { t: 5, easing: 'linear', values: { positionX: 99 } }
  ];
  const added = [{ t: 0, easing: 'linear', values: { positionX: 40, positionY: 40 } }, { t: 2, easing: 'linear', values: { positionX: 60, positionY: 40 } }];
  const merged = replaceStuckKeys(old, added, stuckProperties('position'), 0, 2);
  ok(merged.length === 3, 'the old position-only key inside goes; the others stay');
  ok(merged[0].values.opacity === 50 && merged[0].values.positionX === 40, 'a key with other values keeps them, takes the new position');
  ok(merged.find((k) => k.t === 5).values.positionX === 99, 'keys after the stuck stretch untouched');
  ok(stuckProperties('size').includes('scale') && !stuckProperties('position').includes('scale'), 'size also writes the scale');
}

// 5. Through the layer engine: a picture stuck to a moving box sits on it every moment.
{
  const layer = { start: 2, end: 4, transform: { x: 30, y: 60, width: 20, scale: 1, rotation: 0, opacity: 100 } };
  const boxAt = (T) => ({ cx: 0.2 + 0.1 * (T - 2), cy: 0.5, size: 0.1 + 0.02 * (T - 2) });
  const samples = [];
  for (let T = layer.start; T < layer.end; T += STICK_STEP) samples.push({ t: T - layer.start, box: boxAt(T) });
  const anchor = { x: 30, y: 60, scale: 1, box: boxAt(2) };
  const keyed = { ...layer, keyframes: stickKeyframes(samples, anchor, 'size') };
  [2, 2.5, 3.3, 3.9].forEach((T) => {
    const shown = layerAtTime(keyed, T);
    const want = stuckValues(boxAt(T), anchor, 'size');
    near(shown.transform.x, want.positionX, 0.2, `at ${T}s the picture is beside the object (x)`);
    near(shown.transform.scale, want.scale, 0.01, `at ${T}s it has grown with it`);
  });
}

console.log(`All ${checks} stick-to checks passed.`);
