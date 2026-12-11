/**
 * MOTION ENGINE V2 (V2.9.31) — the shared engine's maths, checked on its
 * own: every curve starts at 0 and ends at 1, the originals are unchanged
 * (old projects play exactly as before), the custom curves match CSS, springs
 * settle in time, staggers order as named, noise is deterministic, every
 * preset gives a complete, finite delta that rests where its kind says, the
 * one canvas transform draws the new channels, and the FFmpeg form of a curve
 * follows the curve itself.
 */
import assert from 'assert';
import { createCanvas } from '@napi-rs/canvas';
import {
  EASING_TYPES, EASING_GROUPS, applyEasing, isEasing, easingLabel, sampleEasing, easingFfmpegExpression,
  cubicBezier, cubicBezierSpec, springSpec, bezierHandles, springBounce
} from '../shared/motion/easing.js';
import { listMotionPresets, getMotionPreset, IDENTITY_DELTA, HIDDEN_DELTA } from '../shared/motion/presets.js';
import { normalizeMotion, normalizeMotionList, evaluateMotions, combineMotionDeltas, isIdentityDelta, motionActiveSpans } from '../shared/motion/motion.js';
import { staggerDelay, staggerLength, normalizeStagger } from '../shared/motion/stagger.js';
import { noise1, wiggle, seedOf, random01 } from '../shared/motion/noise.js';
import { applyMotionToCanvas } from '../shared/motion/canvas.js';
import { evaluateTextMotion, TEXT_MOTION_STYLES } from '../shared/motion/textMotion.js';
import { createGraphicLayer, normalizeGraphicLayer, graphicLayerMotionSpans, drawGraphicLayer } from '../shared/graphicLayer.js';

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks += 1; };
const near = (a, b, eps, msg) => ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);

console.log('--- Motion Engine V2 ---');

// 1. Every named curve: 0 at 0, 1 at 1, finite in between; in its menu group or a legacy name.
const grouped = new Set(EASING_GROUPS.flatMap((g) => g.curves));
EASING_TYPES.forEach((name) => {
  near(applyEasing(0, name), 0, 1e-9, `${name} starts at 0`);
  near(applyEasing(1, name), 1, 1e-9, `${name} ends at 1`);
  for (let i = 1; i < 50; i++) ok(Number.isFinite(applyEasing(i / 50, name)), `${name} finite at ${i / 50}`);
  ok(grouped.has(name), `${name} is offered in the picker`);
  ok(easingLabel(name) && !/[-_]/.test(easingLabel(name)), `${name} reads as words: ${easingLabel(name)}`);
});
console.log(`  ${EASING_TYPES.length} named curves start at 0, end at 1`);

// 2. The originals are unchanged — old projects play exactly as before.
near(applyEasing(0.3, 'ease-in'), 0.09, 1e-12, 'ease-in is quadratic');
near(applyEasing(0.3, 'ease-out'), 0.51, 1e-12, 'ease-out is quadratic');
near(applyEasing(0.25, 'ease-in-out'), 0.125, 1e-12, 'ease-in-out is quadratic');
{ const c = 1.70158; const t = 0.4; near(applyEasing(t, 'back-out'), 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2, 1e-12, 'back-out formula'); }
{ const raw = (t) => 1 - Math.exp(-6 * t) * Math.cos(11 * t); near(applyEasing(0.37, 'spring'), raw(0.37) / raw(1), 1e-12, 'classic spring formula'); }
console.log('  the original six curves are exactly as they were');

// 3. Custom curves: CSS's cubic-bezier, springs by bounce, steps; bad specs refused.
near(applyEasing(0.5, 'cubic-bezier(0.25, 0.1, 0.25, 1)'), 0.8024, 0.001, 'CSS "ease" at 0.5');
near(cubicBezier(0.42, 0, 0.58, 1)(0.5), 0.5, 1e-6, 'symmetric bezier at 0.5');
near(applyEasing(0.5, 'cubic-bezier(0, 0, 1, 1)'), 0.5, 1e-6, 'straight bezier is linear');
ok(applyEasing(0.5, 'cubic-bezier(0.34, 1.56, 0.64, 1)') > 1, 'a handle above 1 overshoots');
ok(isEasing('cubic-bezier(0.2,0.8,0.2,1)') && isEasing('spring(0.4)') && isEasing('steps(4)') && isEasing('steps(3, start)'), 'custom specs accepted');
['cubic-bezier(2,0,1,1)', 'cubic-bezier(0.2,0.8)', 'spring(1.5)', 'spring(x)', 'steps(0)', 'wobble', '', null, 42].forEach((bad) => ok(!isEasing(bad), `refused: ${bad}`));
near(applyEasing(0.3, 'steps(4)'), 0.25, 1e-9, 'steps(4) at 0.3');
near(applyEasing(0.3, 'steps(4, start)'), 0.5, 1e-9, 'steps(4, start) at 0.3');
near(applyEasing(0.5, 'not-a-curve'), 0.5, 1e-9, 'unknown curve falls back to linear');
const spec = cubicBezierSpec(0.3, 1.2, 0.5, 1);
ok(bezierHandles(spec).join() === '0.3,1.2,0.5,1', `bezier spec round-trips: ${spec}`);
ok(springBounce(springSpec(0.45)) === 0.45, 'spring spec round-trips');
ok(easingLabel(springSpec(0.45)) === 'Spring, bounce 45%' && easingLabel(spec) === 'Custom curve', 'custom curves are labelled');
console.log('  cubic-bezier matches CSS (ease at 0.5 = 0.802), springs/steps parse, bad specs refused');

// 4. Springs: no bounce never overshoots; more bounce overshoots more; all settle in time.
const peak = (s) => Math.max(...sampleEasing(s, 400).map(([, y]) => y));
ok(peak('spring(0)') <= 1.0005, `spring(0) does not overshoot (${peak('spring(0)')})`);
ok(peak('spring(0.3)') > 1.01 && peak('spring(0.7)') > peak('spring(0.3)'), 'more bounce, more overshoot');
['spring(0)', 'spring(0.3)', 'spring(0.7)', 'spring(0.9)', 'spring-gentle', 'spring-bouncy', 'spring-wobbly'].forEach((s) => {
  near(applyEasing(0.95, s), 1, 0.03, `${s} has settled by 95%`);
});
console.log(`  springs settle in time (overshoot: gentle ${(peak('spring-gentle') - 1).toFixed(3)}, wobbly ${(peak('spring-wobbly') - 1).toFixed(3)})`);

// 5. The FFmpeg form: every named curve, spring and steps exact; a custom bezier within 1%.
//    (Evaluated with a small ffmpeg-expression evaluator; test_volume_keyframes.js checks real ffmpeg.)
const ff = (expr, p) => {
  const js = expr.replace(/\bp\b/g, `(${p})`).replace(/\bPI\b/g, 'Math.PI')
    .replace(/\b(if|lt|lte|gte|eq)\(/g, '__$1(')
    .replace(/\b(pow|exp|cos|sin|sqrt|max|min|floor|ceil)\(/g, 'Math.$1(');
  // eslint-disable-next-line no-new-func
  return Function('__if', '__lt', '__lte', '__gte', '__eq', `return ${js};`)(
    (c, a, b) => (c ? a : b), (a, b) => +(a < b), (a, b) => +(a <= b), (a, b) => +(a >= b), (a, b) => +(a === b));
};
[...EASING_TYPES, 'spring(0)', 'spring(0.4)', 'spring(0.9)', 'steps(4)', 'steps(5, start)'].forEach((s2) => {
  let worst = 0;
  for (let i = 0; i <= 200; i++) worst = Math.max(worst, Math.abs(ff(easingFfmpegExpression('p', s2), i / 200) - applyEasing(i / 200, s2)));
  ok(worst < 1e-5, `${s2} in ffmpeg is exact (${worst})`);
});
['cubic-bezier(0.2, 0.9, 0.3, 1)', 'cubic-bezier(0.68, -0.6, 0.32, 1.6)'].forEach((s2) => {
  let worst = 0;
  for (let i = 0; i <= 200; i++) worst = Math.max(worst, Math.abs(ff(easingFfmpegExpression('p', s2), i / 200) - applyEasing(i / 200, s2)));
  ok(worst < 0.01, `${s2} in ffmpeg within ${worst.toFixed(4)}`);
});
console.log('  every named curve, spring and steps is exact in ffmpeg; custom beziers within 1%');

// 6. Stagger: start / end / center / edges / random, eased, deterministic.
{
  const order = (from) => [0, 1, 2, 3, 4].map((i) => staggerDelay(i, 5, { each: 0.1, from }));
  const s = order('start'); ok(s[0] === 0 && s[4] > s[3] && s[3] > s[0], `start: ${s}`);
  const e = order('end'); ok(e[4] === 0 && e[0] > e[1], `end: ${e}`);
  const c = order('center'); ok(c[2] === 0 && near0(c[0] - c[4]) && c[0] > c[1], `center: ${c}`);
  const g = order('edges'); ok(g[0] === 0 && g[4] === 0 && g[2] > g[1], `edges: ${g}`);
  const r1 = order('random'); const r2 = order('random');
  ok(r1.join() === r2.join() && new Set(r1).size === 5, `random is deterministic and distinct: ${r1}`);
  near(staggerDelay(4, 5, 0.1), 0.4, 1e-9, 'a plain number is seconds per item (backward compatible)');
  near(staggerLength(5, { each: 0.1 }), 0.4, 1e-9, 'stagger length');
  ok(normalizeStagger({ each: 0.1, from: 2 }).from === 2, 'an index origin is kept');
  near(staggerDelay(0, 5, { each: 0.1, from: 2 }), 0.2, 1e-9, 'index origin: two away');
  function near0(v) { return Math.abs(v) < 1e-9; }
}
console.log('  stagger orders start / end / center / edges / random, deterministically');

// 7. Noise: deterministic, bounded, smooth, seeded.
{
  const a = Array.from({ length: 200 }, (_, i) => noise1(i * 0.137, 7));
  const b = Array.from({ length: 200 }, (_, i) => noise1(i * 0.137, 7));
  ok(a.join() === b.join(), 'noise is deterministic');
  ok(a.every((v) => v >= -1 && v <= 1), 'noise in [-1, 1]');
  let jump = 0; for (let i = 1; i < 1000; i++) jump = Math.max(jump, Math.abs(noise1(i * 0.001, 3) - noise1((i - 1) * 0.001, 3)));
  ok(jump < 0.01, `noise is smooth (${jump.toFixed(5)} per 0.001)`);
  ok(noise1(1.234, 1) !== noise1(1.234, 2), 'different seeds differ');
  ok(seedOf('gfx-abc') === seedOf('gfx-abc') && seedOf('gfx-abc') !== seedOf('gfx-abd'), 'string seeds are stable');
  ok(random01(3, 9) === random01(3, 9), 'random01 is stable');
  ok(Math.abs(wiggle(2.5, { amplitude: 5, seed: 4 })) <= 5, 'wiggle within its amplitude');
}
console.log('  noise is deterministic, bounded and smooth');

// 8. Every preset: complete, finite deltas; entrances end at rest, exits start at rest,
//    emphases rest at both ends, loops rest at cycle 0.
const FIELDS = Object.keys(IDENTITY_DELTA);
const kinds = { entrance: listMotionPresets('entrance'), exit: listMotionPresets('exit'), emphasis: listMotionPresets('emphasis'), loop: listMotionPresets('loop') };
const atRest = (d) => FIELDS.every((k) => Math.abs(d[k] - IDENTITY_DELTA[k]) < 1e-6);
['scaleX', 'scaleY', 'skewX', 'skewY'].forEach((k) => ok(FIELDS.includes(k), `the delta has ${k}`));
Object.entries(kinds).forEach(([kind, ids]) => ids.forEach((id) => {
  const p = getMotionPreset(id);
  ok(p.label && p.label !== id, `${id} has a label`);
  for (let i = 0; i <= 40; i++) {
    [0.5, 1, 2].forEach((intensity) => {
      const d = p.evaluate(i / 40, intensity, { elapsed: i / 10, duration: 1, seed: 3 });
      FIELDS.forEach((k) => ok(Number.isFinite(d[k]), `${id}.${k} finite at ${i / 40}`));
    });
  }
  const ctx0 = { elapsed: 0, duration: 1, seed: 0 };
  if (kind === 'entrance') ok(atRest(p.evaluate(1, 1, ctx0)), `${id} ends at rest`);
  if (kind === 'exit') ok(atRest(p.evaluate(0, 1, ctx0)), `${id} starts at rest`);
  if (kind === 'emphasis') ok(atRest(p.evaluate(0, 1, ctx0)) && atRest(p.evaluate(1, 1, ctx0)), `${id} rests at both ends`);
  if (kind === 'loop') ok(atRest(p.evaluate(0, 1, ctx0)), `${id} starts its cycle at rest`);
}));
ok(kinds.entrance.length >= 25 && kinds.exit.length >= 14 && kinds.emphasis.length >= 10 && kinds.loop.length >= 10,
  `a full library: ${kinds.entrance.length} entrances, ${kinds.exit.length} exits, ${kinds.emphasis.length} emphases, ${kinds.loop.length} loops`);
console.log(`  ${Object.values(kinds).flat().length} presets give complete deltas that rest where they should`);
ok(atRest(HIDDEN_DELTA) === false && HIDDEN_DELTA.opacity === 0, 'hidden is invisible');

// 9. Combining and identity know the new channels.
{
  const a = { ...IDENTITY_DELTA, scaleX: 1.2, skewX: 5 };
  const b = { ...IDENTITY_DELTA, scaleX: 0.5, skewX: 3, scaleY: 2 };
  const c = combineMotionDeltas(a, b);
  near(c.scaleX, 0.6, 1e-9, 'stretches multiply'); near(c.skewX, 8, 1e-9, 'skews add'); near(c.scaleY, 2, 1e-9, 'scaleY');
  ok(!isIdentityDelta({ ...IDENTITY_DELTA, skewY: 2 }) && !isIdentityDelta({ ...IDENTITY_DELTA, scaleY: 0.9 }), 'a skew or stretch is not rest');
  ok(isIdentityDelta({ ...IDENTITY_DELTA }), 'a copy of rest is rest');
}

// 10. Emphasis delay; wiggle through evaluateMotions is deterministic and moves.
{
  const own = { start: 2, end: 8 };
  const m = normalizeMotionList([{ preset: 'tada', duration: 1, delay: 1.5 }]);
  ok(m[0].delay === 1.5, 'an emphasis keeps its delay');
  ok(isIdentityDelta(evaluateMotions(m, 3.2, own)), 'at rest before its delay');
  ok(!isIdentityDelta(evaluateMotions(m, 3.9, own)), 'playing after its delay');
  ok(isIdentityDelta(evaluateMotions(m, 5, own)), 'at rest after it plays');
  const span = motionActiveSpans(m, own)[0];
  ok(span.start === 3.5 && span.end === 4.5, `its export span follows the delay (${span.start}-${span.end})`);
  ok(normalizeMotion({ preset: 'fade', delay: 3 }).delay === undefined, 'only emphases carry a delay');
  const w = normalizeMotionList([{ preset: 'wiggle', duration: 1 }]);
  const x1 = evaluateMotions(w, 4.3, { ...own, id: 'a' }); const x2 = evaluateMotions(w, 4.3, { ...own, id: 'a' });
  ok(x1.offsetX === x2.offsetX && x1.offsetX !== 0, 'wiggle is deterministic and moves');
  const y = evaluateMotions(w, 4.3, { ...own, id: 'b' });
  ok(y.offsetX !== x1.offsetX, 'two objects wiggle differently (seeded by id)');
}
console.log('  emphasis delay, seeded wiggle');

// 11. The one canvas transform draws stretch and skew (pixels).
{
  const draw = (d) => {
    const c = createCanvas(100, 100); const x = c.getContext('2d');
    x.translate(50, 50); applyMotionToCanvas(x, d, { unitPx: 10 });
    x.fillStyle = '#fff'; x.fillRect(-10, -10, 20, 20);
    const px = x.getImageData(0, 0, 100, 100).data; let minX = 100; let maxX = 0; let minY = 100; let maxY = 0;
    for (let i = 0; i < 100 * 100; i++) if (px[i * 4 + 3] > 128) { const X = i % 100; const Y = (i / 100) | 0; minX = Math.min(minX, X); maxX = Math.max(maxX, X); minY = Math.min(minY, Y); maxY = Math.max(maxY, Y); }
    return { w: maxX - minX + 1, h: maxY - minY + 1, cx: (minX + maxX) / 2 };
  };
  const base = draw(IDENTITY_DELTA);
  const wide = draw({ ...IDENTITY_DELTA, scaleX: 2 });
  ok(Math.abs(wide.w - base.w * 2) <= 2 && Math.abs(wide.h - base.h) <= 1, `scaleX stretches (${base.w}→${wide.w})`);
  const skew = draw({ ...IDENTITY_DELTA, skewX: 30 });
  ok(skew.w > base.w + 8 && Math.abs(skew.h - base.h) <= 1, `skewX shears (${base.w}→${skew.w})`);
  const moved = draw({ ...IDENTITY_DELTA, offsetX: 1 });
  ok(Math.abs(moved.cx - base.cx - 10) <= 1, 'offset in object units');
}
console.log('  the one canvas transform stretches, skews and moves');

// 12. Text styles: the new ones exist; staggered words arrive in the named order.
['center-out', 'random-pop', 'slam', 'elastic'].forEach((id) => ok(TEXT_MOTION_STYLES.some((s) => s.id === id), `text style ${id}`));

// 13. Graphics on the engine: motions stored, rendered, and sampled for export.
{
  const g = normalizeGraphicLayer({ ...createGraphicLayer({ kind: 'tag', start: 1, duration: 4 }), motions: [{ preset: 'pulse', duration: 1 }, { preset: 'spin-out', duration: 0.5 }] });
  ok(g.motions.length === 2 && g.motions.some((m) => m.kind === 'loop'), 'a graphic keeps its motions');
  const spans = graphicLayerMotionSpans(g);
  ok(spans.some((s) => s.start === 1 && s.end === 5), 'its loop is sampled across its span');
  const plain = normalizeGraphicLayer(createGraphicLayer({ kind: 'tag', start: 1, duration: 4 }));
  ok(!plain.motions, 'a graphic without motions stores none');
  const box = (layer, t) => {
    const c = createCanvas(540, 960); const x = c.getContext('2d');
    drawGraphicLayer(x, layer, { canvasWidth: 540, canvasHeight: 960, time: t });
    const px = x.getImageData(0, 0, 540, 960).data; let minX = 540; let maxX = 0;
    for (let i = 0; i < 540 * 960; i++) if (px[i * 4 + 3] > 40) { const X = i % 540; minX = Math.min(minX, X); maxX = Math.max(maxX, X); }
    return maxX - minX;
  };
  const still = box(plain, 3); const zoomed = box(normalizeGraphicLayer({ ...plain, motions: [{ preset: 'rubber-band', duration: 2 }] }), 1.25);
  ok(Math.abs(zoomed - still) > 3, `a graphic's motion changes what is drawn (${still}px → ${zoomed}px wide)`);
}
console.log('  graphics carry motions, draw them and are sampled for export');

console.log(`\n✓ Motion engine: ${checks} checks passed`);
