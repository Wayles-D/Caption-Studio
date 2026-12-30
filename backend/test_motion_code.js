/**
 * MOTION CODE (Motion Studio, Stage 4: shared/motionStudio/code.js) — the
 * sandbox and what runs in it, checked like a person trying to break it:
 *   - expressions: the answer is drawn, `value` is the property's own value,
 *     helpers work, typos and wrong answers fall back with a plain message;
 *   - safety: no clock, no network, no host, endless loops and memory bombs
 *     stopped, deep recursion stopped, and the engine still works afterwards;
 *   - determinism: the same frame gives the same picture, every time, even
 *     after the engine is restarted (preview and export agree);
 *   - parts reading each other (prop), and a loop of them stopped;
 *   - scene scripts: every built-in example builds; limits hold;
 *   - the model (setCode, normalising, spans) and a real ffmpeg export of a
 *     part whose position is code.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { createCanvas } from '@napi-rs/canvas';
import { loadMotionCode, runExpression, checkExpression, runSceneScript, resetMotionCode, codeProblem, MAX_SCRIPT_PARTS } from '../shared/motionStudio/code.js';
import { MOTION_CODE_API, SCRIPT_EXAMPLES, EXPRESSION_EXAMPLES } from '../shared/motionStudio/codeApi.js';
import { normalizeScene, evaluateScene, sceneMotionSpans } from '../shared/motionStudio/scene.js';
import { drawMotionScene } from '../shared/motionStudio/render.js';
import { setCode, codeOf, codedProps, setValue, toggleKey, valueAt, duplicateNode } from '../shared/motionStudio/edit.js';
import { normalizeMotionLayer, motionLayerMotionSpans, motionLayerUsesCode } from '../shared/motionLayer.js';
import { buildFullTimelineSegments } from './utils/graphicsFrameGenerator.js';
import { compositeGraphicsCaptionTrack } from './utils/graphicsCompositor.js';

console.log('--- Motion code: the sandbox, expressions, scripts, export ---');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };

// 0. Before the engine is in: values are left alone, and it starts loading.
{
  const r = runExpression('value + 1', { value: 5 });
  ok(r.pending && r.value === 5, 'before the engine loads, a value is left as it is');
}
ok(await loadMotionCode(), 'the engine loads');
const run = (code, extra = {}) => runExpression(code, { value: 100, time: 1, nodeId: 'p', path: 'transform.x', ...extra });

// 1. Expressions.
{
  ok(run('value + 5').value === 105, 'value is the property\'s own value');
  ok(run('time * 10', { time: 2.5 }).value === 25, 'time is the motion\'s own clock');
  ok(run('width + height + duration', { width: 1080, height: 1920, duration: 4 }).value === 3004, 'width, height, duration');
  ok(run('index * 2', { index: 3 }).value === 6, 'index');
  ok(run('let a = 2;\nreturn a * value').value === 200, 'several lines with return');
  ok(run('const twice = (v) => { return v * 2; };\ntwice(value)').value === 200, 'a return inside a helper of its own, the answer on the last line');
  ok(run('const twice = (v) => { return v * 2; };\nreturn twice(value) + 1').value === 201, 'and with a return of its own too');
  ok(run('if (value > 1) { return 7; }\nvalue').value === 7, 'a return inside an if is the answer');
  ok(run('const a = 3;\na * value').value === 300, 'several lines, last line is the answer');
  ok(run('clamp(value, 0, 50) + lerp(0, 10, 0.5) + linear(0.5, 0, 1, 0, 100)').value === 105, 'clamp, lerp, linear');
  ok(Math.abs(run('ease(1, 0, 2, 0, 100, "linear")').value - 50) < 1e-9, 'ease with a curve');
  ok(run('ease(2, 0, 2, 0, 100, "back-out")').value === 100, 'ease ends on its end value');
  ok(run('hsl(0, 100, 50)', { value: '#000000', path: 'fill.color' }).value === '#FF0000', 'hsl colours');
  ok(run('mix("#000000", "#FFFFFF", 0.5)', { value: '#000000', path: 'fill.color' }).value === '#808080', 'mix colours');
  ok(run('ease(time, 0, 2, value, "#FFFFFF")', { value: '#000000', path: 'fill.color', time: 2 }).value === '#FFFFFF', 'ease between colours (short form)');
  ok(run('String(round(ease(time, 0, 2, 0, 100, "linear")))', { value: '0', path: 'text.content', time: 1 }).value === '50', 'counting text');
  ok(run('loop(2)', { time: 5 }).value === 1 && run('pingpong(2)', { time: 3 }).value === 1, 'loop and pingpong');
  const w1 = run('wiggle(2, 30)', { time: 1 }).value; const w2 = run('wiggle(2, 30)', { time: 1.01 }).value;
  ok(Math.abs(w1 - 100) <= 31 && Math.abs(w1 - w2) < 3, 'wiggle wanders within its amount, smoothly');
  ok(run('typeof value === "number"').value === 1, 'a yes/no answer on a number setting counts as 1 or 0');
}

// 2. Wrong code: the value is kept and the reason is plain.
{
  const typo = run('valeu + 1');
  ok(typo.value === 100 && /"valeu" is not something the code knows/.test(typo.error), `a misspelt name: "${typo.error}"`);
  const line3 = run('value +\n\n  bar');
  ok(/^Line 3:/.test(line3.error), `the line is the person's own line: "${line3.error}"`);
  const syntax = run('value + (');
  ok(syntax.value === 100 && /typo/.test(syntax.error), `a syntax slip: "${syntax.error}"`);
  const text = run('"hello"');
  ok(text.value === 100 && /not a number/.test(text.error), 'text on a number setting is refused');
  const colour = run('"red"', { value: '#000000', path: 'fill.color' });
  ok(colour.value === '#000000' && /colour/.test(colour.error), 'a colour must be a "#RRGGBB" colour');
  const nan = run('0 / 0');
  ok(nan.value === 100 && /not a number/.test(nan.error), 'NaN is refused');
  const nothing = run('undefined', { value: { type: 'ellipse', w: 10 }, path: 'shape' });
  ok(nothing.error, 'nothing back on a shape is refused');
  const curve = run('ease(time, 0, 1, 0, 1, "wobbly")');
  ok(/not a curve/.test(curve.error), 'an unknown curve is named');
  ok(codeProblem('p', 'transform.x'), 'the latest problem is kept for the panel');
  run('value');
  ok(!codeProblem('p', 'transform.x'), 'and cleared once the code runs');
}

// 3. Safety.
{
  ok(run('typeof Date === "undefined" ? 1 : 0').value === 1, 'no clock (Date is gone)');
  ok(run('typeof fetch + typeof require + typeof process + typeof window + typeof document === "undefinedundefinedundefinedundefinedundefined" ? 1 : 0').value === 1, 'no network, files, process or page');
  ok(run('typeof globalThis.__proto__.constructor.constructor("return this")().fetch === "undefined" ? 1 : 0').value === 1, 'escaping through constructors finds only the sandbox');
  let t0 = Date.now();
  const loop = run('while (true) {}');
  const took = Date.now() - t0;
  ok(loop.value === 100 && /took too long/.test(loop.error) && took < 400, `an endless loop is stopped (${took} ms)`);
  t0 = Date.now();
  ok(/took too long/.test(run('while (true) {}').error) && Date.now() - t0 < 5, 'and stays off without running again (no frozen preview)');
  ok(/too much memory/.test(run('const a = []; for (;;) a.push(new Array(100000).fill(1))').error), 'a memory bomb is stopped');
  ok(/calls itself too many times/.test(run('(function f() { return f(); })()').error), 'endless recursion is stopped');
  ok(run('value + 7').value === 107, 'and the engine still works after all of that');
}

// 4. Determinism: the same frame, the same answer — across restarts.
{
  const code = 'value + wiggle(3, 50) + random(-20, 20) + Math.random() * 10';
  const a = [0, 0.5, 1.25, 3].map((t) => run(code, { time: t }).value);
  resetMotionCode();
  const b = [0, 0.5, 1.25, 3].map((t) => run(code, { time: t }).value);
  ok(a.every((v, i) => v === b[i]), 'every frame is identical after a restart');
  ok(run('random(0, 1)', { time: 0 }).value === run('random(0, 1)', { time: 9 }).value, 'random() stays put over time');
  ok(run('random(0, 1)', { nodeId: 'a' }).value !== run('random(0, 1)', { nodeId: 'b' }).value, '…and differs from part to part');
  ok(run('random(0, 1) - random(0, 1)').value !== 0, 'two random() calls give two numbers');
  ok(run('Math.random()', { time: 0 }).value !== run('Math.random()', { time: 1 }).value, 'Math.random changes from frame to frame');
  ok(run('Math.random()', { time: 1 }).value === run('Math.random()', { time: 1 }).value, '…but the same frame always gets the same one');
}

// 5. Parts reading each other, through a real scene.
{
  const scene = normalizeScene({
    width: 1080, height: 1920,
    nodes: [
      { id: 'lead', name: 'Lead', kind: 'shape', shape: { type: 'ellipse', w: 80 }, transform: { x: { k: [{ t: 0, v: 100 }, { t: 2, v: 900, e: 'linear' }] }, y: 500 } },
      { id: 'tail', name: 'Tail', kind: 'shape', shape: { type: 'ellipse', w: 60 }, code: { 'transform.x': 'prop("Lead", "transform.x", time - 0.5)', 'transform.y': 'prop("lead", "transform.y") + 100' } },
      { id: 'a', name: 'A', kind: 'shape', shape: { type: 'rect', w: 10 }, code: { 'transform.x': 'prop("B", "transform.x") + 1' } },
      { id: 'b', name: 'B', kind: 'shape', shape: { type: 'rect', w: 10 }, code: { 'transform.x': 'prop("A", "transform.x") + 1' } },
      { id: 'c', name: 'C', kind: 'shape', shape: { type: 'rect', w: 10 }, fill: { color: '#000000' }, code: { 'fill.color': 'hsl(120, 100, 50)', 'transform.bogus': '1', 'nope': '2', 'transform.y': '' } }
    ]
  }, { duration: 3 });
  ok(Object.keys(scene.nodes[4].code).join() === 'fill.color', 'normalising keeps only code on real properties');
  const { resolved } = evaluateScene(scene, 1, { duration: 3 });
  const lead = resolved.get('lead').world; const tail = resolved.get('tail').world;
  ok(Math.abs(lead[4] - 500) < 1e-6 && Math.abs(tail[4] - 300) < 1e-6, `prop() reads another part late (lead x ${lead[4]}, tail x ${tail[4]})`);
  ok(Math.abs(tail[5] - 600) < 1e-6, 'prop() by id or by name');
  ok(Number.isFinite(resolved.get('a').world[4]) && /loop/.test(codeProblem('a', 'transform.x') || codeProblem('b', 'transform.x') || ''), 'parts reading each other in a loop are stopped, with a reason');
  ok(resolved.get('c').fill.color === '#00FF00', 'code on a colour');
  ok(sceneMotionSpans(scene).some((s) => s.start === 0 && s.end === Infinity), 'a part with code moves the whole time (sampled densely)');
}

// 6. Editing code on a part.
{
  let scene = normalizeScene({ width: 1080, height: 1920, nodes: [{ id: 'dot', name: 'Dot', kind: 'shape', shape: { type: 'ellipse', w: 80 }, transform: { x: 200 } }] });
  scene = setCode(scene, 'dot', 'transform.x', 'value + 50');
  ok(codeOf(scene.nodes[0], 'transform.x') === 'value + 50' && codedProps(scene.nodes[0]).join() === 'transform.x', 'code goes on a property');
  ok(setCode(scene, 'dot', 'transform.x', 'value + 50') === scene, 'the same code again changes nothing (no empty Undo step)');
  scene = toggleKey(scene, 'dot', 'transform.x', 0);
  scene = setValue(scene, 'dot', 'transform.x', 400, 2);
  ok(valueAt(scene.nodes[0], 'transform.x', 2) === 400 && codeOf(scene.nodes[0], 'transform.x'), 'keys still work under the code (they are its value)');
  ok(evaluateScene(scene, 2).resolved.get('dot').world[4] === 450, '…and the code builds on them');
  const copy = duplicateNode(scene, 'dot');
  ok(codeOf(copy.scene.nodes.find((n) => n.id === copy.id), 'transform.x') === 'value + 50', 'a copy keeps its code');
  scene = setCode(scene, 'dot', 'transform.x', '');
  ok(!scene.nodes[0].code, 'removing the last code leaves no trace');
  ok(evaluateScene(scene, 2).resolved.get('dot').world[4] === 400, 'and the keys are back on their own');
}

// 7. Checking code before it is saved.
{
  ok((await checkExpression('value * 2', { value: 3, path: 'transform.x' })).value === 6, 'a check runs the code on a sample');
  const bad = await checkExpression('value *', { value: 3, path: 'transform.x' });
  ok(!bad.ok && /typo/.test(bad.error), 'and reports a typo before saving');
  ok(!(await checkExpression('   ')).ok, 'empty code is not saved');
  ok(!(await checkExpression('x'.repeat(5000))).ok, 'nor code that is too long');
}

// 8. Scene scripts.
{
  for (const ex of SCRIPT_EXAMPLES) {
    const r = await runSceneScript(ex.code, { width: 1080, height: 1920, duration: 5 });
    ok(r.ok && r.count > 0, `example "${ex.label}" builds (${r.count} parts) ${r.error || ''}`);
    const scene = normalizeScene(r.scene);
    ok(scene.nodes.length === r.count, `…and every part it makes is a valid part`);
    const canvas = createCanvas(270, 480);
    drawMotionScene(canvas.getContext('2d'), scene, { width: 270, height: 480, time: 1.5, sources: { duration: 5 } });
  }
  for (const ex of EXPRESSION_EXAMPLES) {
    const value = ex.fits === 'colour' ? '#7C5CFF' : ex.fits === 'text' ? '0' : 100;
    const path = ex.fits === 'colour' ? 'fill.color' : ex.fits === 'text' ? 'text.content' : 'transform.x';
    const r = run(ex.code, { value, path, time: 1.3, duration: 4, lookup: () => 321 });
    ok(!r.error, `property example "${ex.label}" runs ${r.error || ''}`);
  }
  const orbit = await runSceneScript(SCRIPT_EXAMPLES[0].code, { width: 1080, height: 1920 });
  const again = await runSceneScript(SCRIPT_EXAMPLES[0].code, { width: 1080, height: 1920 });
  ok(JSON.stringify(orbit.scene) === JSON.stringify(again.scene), 'a script makes the same scene every time');
  const grad = await runSceneScript('backgroundGradient("#FF0000", "#0000FF", 90); shape({})', { width: 100, height: 100 });
  ok(grad.ok && grad.scene.background?.color2 === '#0000FF' && grad.scene.background.angle === 90 && grad.scene.background.opacity === 1, 'backgroundGradient() gives the scene a gradient backdrop (V2.9.34)');
  const logged = await runSceneScript('print("parts:", 1 + 1); shape({})');
  ok(logged.logs[0] === 'parts: 2', 'print() lines come back to show under the code');
  const r1 = await runSceneScript('shape({})\n\nnope()');
  ok(!r1.ok && /^Line 3:/.test(r1.error), `a script error names its line: "${r1.error}"`);
  const t0 = Date.now();
  const r2 = await runSceneScript('while (true) {}');
  ok(!r2.ok && /took too long/.test(r2.error) && Date.now() - t0 < 3500, 'an endless script is stopped');
  const r3 = await runSceneScript(`for (let i = 0; i < ${MAX_SCRIPT_PARTS + 5}; i++) shape({})`);
  ok(!r3.ok && /at most/.test(r3.error), 'a script cannot make too many parts');
  const r4 = await runSceneScript('const x = 1;');
  ok(!r4.ok && /made no parts/.test(r4.error), 'a script that makes nothing says so');
  const r5 = await runSceneScript('globalThis.leak = 1; shape({})');
  const r6 = await runSceneScript('shape({ x: typeof leak === "undefined" ? 1 : 2 })');
  ok(r5.ok && r6.scene.nodes[0].transform.x === 1, 'one run cannot leave anything behind for the next');
  ok(run('value').value === 100, 'scripts do not disturb the expressions\' engine');
  ok(MOTION_CODE_API.includes('prop(') && MOTION_CODE_API.includes('keys(') && MOTION_CODE_API.length > 2000, 'the reference covers both kinds of code');
}

// 9. The layer.
{
  const r = await runSceneScript(SCRIPT_EXAMPLES[0].code, { width: 1080, height: 1920 });
  const layer = normalizeMotionLayer({ id: 'm1', recipe: null, scene: r.scene, script: SCRIPT_EXAMPLES[0].code, start: 1, end: 5 });
  ok(layer.script === SCRIPT_EXAMPLES[0].code && layer.scene.nodes.length === r.count, 'a layer keeps its script beside the scene it made');
  ok(motionLayerUsesCode(layer), 'a layer with code on its parts is known to use code');
  ok(!normalizeMotionLayer({ recipe: 'ball', script: 'shape({})' }).script, 'a ready-made motion has no script');
  ok(motionLayerMotionSpans(layer).some((s) => s.start === 1 && s.end === 5), 'its coded parts move for the whole layer');
}

// 10. A real export: a dot whose x is code (sliding right), from 1 s to 5 s.
{
  const W = 540, H = 960, DURATION = 6;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-mcode-'));
  const ff = (args) => new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args); let err = '';
    proc.stderr.on('data', (d) => { err += d; });
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.slice(-2000)))));
  });
  const src = path.join(work, 'src.mp4');
  await ff(['-y', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:d=${DURATION}:r=25`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', src]);
  const scene = { width: 1080, height: 1920, nodes: [{ id: 'dot', name: 'Dot', kind: 'shape', shape: { type: 'ellipse', w: 160 }, fill: { color: '#22C55E' }, transform: { x: 200, y: 960 }, code: { 'transform.x': 'value + time * 150 + sin(time * 3) * 20' } }] };
  const layer = normalizeMotionLayer({ id: 'm2', recipe: null, scene, start: 1, end: 5 });
  resetMotionCode(); // the export loads what it needs on its own
  const frames = path.join(work, 'fr'); fs.mkdirSync(frames);
  const out = path.join(work, 'out.mp4');
  const params = { preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', animationMode: 'karaoke', motionLayers: [layer] };
  const { captions, text } = await buildFullTimelineSegments([], params, W, H, DURATION, frames, { frameRate: 25, sourcePath: src });
  await compositeGraphicsCaptionTrack(src, captions, out, { duration: DURATION, canvasWidth: W, canvasHeight: H, textElementSegments: text });
  const grab = async (t) => {
    const raw = path.join(work, `f${t}.rgb`);
    await ff(['-y', '-ss', String(t), '-i', out, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
    const buf = fs.readFileSync(raw); let n = 0; let sx = 0;
    for (let i = 0, p = 0; i < buf.length; i += 3, p++) if (Math.abs(buf[i] - 0x22) < 60 && Math.abs(buf[i + 1] - 0xC5) < 60 && Math.abs(buf[i + 2] - 0x5E) < 60) { n++; sx += p % W; }
    return { n, cx: n ? sx / n : null };
  };
  // Where the preview puts it: the same code, the same numbers (scene px → export px = ×0.5).
  const expect = (t) => (200 + t * 150 + Math.sin(t * 3) * 20) * (W / 1080);
  const a = await grab(1 + 1); const b = await grab(1 + 3);
  console.log(`  coded dot at x≈${a.cx?.toFixed(1)} (expect ${expect(1).toFixed(1)}) then x≈${b.cx?.toFixed(1)} (expect ${expect(3).toFixed(1)})`);
  ok(a.n > 300 && b.n > 300, 'export: the coded dot is drawn');
  ok(Math.abs(a.cx - expect(1)) < 4 && Math.abs(b.cx - expect(3)) < 4, 'export: it is exactly where its code puts it, frame by frame');
  ok((await grab(0.5)).n < 20 && (await grab(5.5)).n < 20, 'export: only while its layer is on');
  fs.rmSync(work, { recursive: true, force: true });
}

{
  // loud(): the sound a motion sits on, read by its code (V2.9.114).
  const { heardLevels, LOUD_BEFORE, LOUD_RATE } = await import('../shared/motionStudio/soundMotion.js');
  const { normalizeMotionLayer: norm, createMotionLayer: make, motionLayerListens, prepareMotionLayer, drawMotionLayer } = await import('../shared/motionLayer.js');
  const { exportGlyphs } = await import('./utils/motionGlyphs.js');
  const sound = heardLevels((t) => (t >= 1 && t < 2 ? 1 : 0), 4);
  ok(run('loud()').value === 0 && run('loud()', { sound }).value === 1, 'loud() is how loud it is now, and 0 with no sound');
  ok(run('loud(0.5)', { sound }).value === 0 && run('loud(2.1)', { sound }).value > 0.4 && run('loud(3.5)', { sound }).value < 0.02, 'up at once, down gently, at the moment asked for');
  ok(run('loud(-50) + loud(9999)', { sound }).value === 0 && run('loud()').value === 0, 'any moment is safe, and one motion never hears another\'s sound');
  ok(sound.length >= (4 + LOUD_BEFORE) * LOUD_RATE && sound.every((v) => Number.isInteger(v) && v >= 0 && v <= 100), 'kept small');
  const part = { id: 'a', kind: 'shape', shape: { type: 'rect', w: 9, h: 9 }, fill: { color: '#FFFFFF' } };
  const hears = norm({ start: 0, end: 4, scene: { width: 100, height: 100, nodes: [{ ...part, code: { 'transform.scale': '1 + loud()' } }] }, sound });
  ok(motionLayerListens(hears) && norm(JSON.parse(JSON.stringify(hears))).sound.length === sound.length, 'a motion that asks keeps the sound when saved');
  ok(norm({ ...hears, scene: { width: 100, height: 100, nodes: [part] } }).sound === undefined, 'one that does not, carries nothing');
  const { setVoiceMotion } = await import('../shared/motionStudio/edit.js');
  const { SOUND_TARGETS, isVoiceCode } = await import('../shared/motionStudio/soundMotion.js');
  for (const { path: p } of SOUND_TARGETS) {
    const s = normalizeScene(setVoiceMotion(normalizeScene({ width: 100, height: 100, nodes: [part] }), 'a', p, 0.5));
    const now = (t) => { const r = evaluateScene(s, t, { sound }).resolved.get('a'); return p === 'effects.glow' ? r.effects?.glow : p === 'transform.opacity' ? r.opacity : p === 'transform.y' ? r.world[5] : p === 'transform.rotation' ? r.world[1] : r.world[0]; };
    ok(isVoiceCode(s.nodes[0].code[p]) && Number.isFinite(now(1.6)) && Math.abs(now(1.6) - now(0.5)) > 0.05, `${p} moves with the voice (${now(0.5)} → ${now(1.6)})`);
  }
  const wave = make({ recipe: 'voiceWave', start: 0 });
  const tall = async (l, t) => { const c = createCanvas(320, 180); const x = c.getContext('2d'); drawMotionLayer(x, l, { canvasWidth: 320, canvasHeight: 180, time: t, glyphs: exportGlyphs, createCanvas: (w, h) => createCanvas(w, h) }); const d = x.getImageData(0, 0, 320, 180).data; let a = 180; let b = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) { const y = Math.floor(i / 1280); a = Math.min(a, y); b = Math.max(b, y); } return b - a; };
  await prepareMotionLayer(wave, exportGlyphs);
  const loudWave = norm({ ...wave, sound }); const at = [await tall(loudWave, 0.8), await tall(loudWave, 1.6), await tall(loudWave, 3.6)];
  ok(at[1] > at[0] * 3 && at[1] > at[2] * 3, `the voice wave swells with the voice and lies still without it (${at})`);
  // Every style of it (V2.9.132): drawn, bigger or brighter with the voice, still without it, and moved as one.
  const { WAVE_STYLES } = await import('../shared/motionStudio/voiceWaves.js');
  const ink = (l, t) => { const c = createCanvas(180, 320); const x = c.getContext('2d'); drawMotionLayer(x, l, { canvasWidth: 180, canvasHeight: 320, time: t, glyphs: exportGlyphs, createCanvas: (w, h) => createCanvas(w, h) }); const d = x.getImageData(0, 0, 180, 320).data; let sum = 0; let sx = 0; let sy = 0; for (let i = 3; i < d.length; i += 4) { const n = (i - 3) / 4; sum += d[i]; sx += d[i] * (n % 180); sy += d[i] * Math.floor(n / 180); } return { sum, x: sx / sum, y: sy / sum }; };
  for (const [style] of WAVE_STYLES) {
    const l = norm({ ...wave, params: { ...wave.params, style }, sound });
    const quiet = ink(l, 0.8); const loud = ink(l, 1.6);
    ok(quiet.sum > 0 && loud.sum > quiet.sum * 1.03, `${style}: more of it with the voice (${quiet.sum} → ${loud.sum})`);
    const moved = ink(norm({ ...l, place: { x: 0, y: -0.2, scale: 0.6, rotation: 0 } }), 1.6);
    ok(Math.abs(loud.y - moved.y - 64) < 12 && moved.sum < loud.sum, `${style}: dragged up and made smaller (${loud.y} → ${moved.y})`);
  }
}
console.log(`\n✓ Motion code: ${checks} checks passed`);
