/**
 * PARTICLES, SPECIAL EFFECTS AND BREAKING APART (V2.9.85), drawn on the
 * export's canvas and measured: any frame drawn on its own is the same
 * picture; each effect does what it says; the pieces come back together to
 * the very same picture; bad settings are made safe; and the ready-made ones
 * draw in every frame shape and open as parts.
 */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { normalizeScene, drawMotionScene, sceneMotionSpans, normalizeParticles, particlesFromLook, liveParticles, particleSpan, PARTICLE_LOOKS, PARTICLE_LIMITS, LOOKS } from '../shared/motionStudio/index.js';
import { addNode, setLook, looksOn, setShatter, setValue, setParticles, setParticleLook, applyAnimationPreset, findNode, animatedProps, valueAt, toggleKey } from '../shared/motionStudio/edit.js';
import { createMotionLayer, drawMotionLayer, normalizeMotionLayer, motionLayerScene, motionLayerMotionSpans, prepareMotionLayer, MOTION_RECIPES, MOTION_RECIPE_IDS } from '../shared/motionLayer.js';
import { loadMotionCode, runSceneScript } from '../shared/motionStudio/code.js';
import { registerBackendCanvasFonts } from './utils/graphicsFontLoader.js';
import { exportGlyphs } from './utils/motionGlyphs.js';

if (typeof globalThis.Path2D !== 'function') globalThis.Path2D = Path2D;
registerBackendCanvasFonts();
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const same = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks += 1; };
console.log('--- Particles, special effects and breaking apart ---');

const W = 400; const H = 400;
const newCanvas = () => { const f = (w, h) => createCanvas(w, h); return f; };
function render(scene, time, { canvas = newCanvas(), blurCap, w = W, h = H } = {}) {
  const c = createCanvas(w, h); const ctx = c.getContext('2d');
  drawMotionScene(ctx, normalizeScene(scene), { width: w, height: h, time, sources: { canvas, blurCap } });
  return ctx.getImageData(0, 0, w, h).data;
}
const at = (px, x, y, w = W) => Array.from(px.slice((y * w + x) * 4, (y * w + x) * 4 + 4));
const lit = (px, floor = 8) => { let n = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > floor) n++; return n; };
const off = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
const box = (extra = {}) => ({ width: W, height: H, nodes: [{ id: 'b', kind: 'shape', transform: { x: 200, y: 200 }, shape: { type: 'rect', w: 160, h: 160 }, fill: { color: '#3366CC' }, ...extra }] });
const plain = render(box(), 0);

// ── Particles ──
for (const l of PARTICLE_LOOKS) {
  for (const [w, h] of [[1920, 1080], [1080, 1920], [1080, 1080]]) {
    const { scene, id } = addNode({ width: w, height: h, nodes: [] }, { kind: 'particles', look: l.id });
    const t = 0.6; const small = { w: Math.round(w / 6), h: Math.round(h / 6) };
    const a = render(scene, t, small);
    ok(lit(a) > 10, `${l.id} draws in ${w}×${h}`);
    ok(off(a, render(scene, t, small)) === 0, `${l.id}: the same frame twice is the same picture`);
    ok(findNode(scene, id).particles.shape === l.settings.shape, `${l.id} keeps its shape`);
  }
  const p = particlesFromLook(l.id).particles;
  for (let t = 0; t < 12; t += 0.37) ok(liveParticles(p, t).length <= PARTICLE_LIMITS.alive, `${l.id} never floods`);
}
{
  const p = normalizeParticles({ mode: 'burst', count: 50, start: 1, life: 2 });
  ok(liveParticles(p, 0.99).length === 0 && liveParticles(p, 1.2).length === 50 && liveParticles(p, 3.2).length === 0, 'a burst starts at its start and is over after its life');
  same(particleSpan(p), { start: 1, end: 3.1 }, 'the export knows how long a burst moves');
  const again = normalizeParticles({ ...p, every: 1.5 });
  ok(liveParticles(again, 5.7).length > 0 && particleSpan(again).end === Infinity, 'a burst that repeats keeps coming');
  const s = normalizeParticles({ mode: 'stream', count: 20, start: 0, until: 2, life: 1 });
  ok(liveParticles(s, 0).length <= 1 && liveParticles(s, 1.5).length >= 8 && liveParticles(s, 3.2).length === 0, 'a stream begins, flows and stops');
  ok(liveParticles(normalizeParticles({ ...s, already: true }), 0).length >= 8, 'already going: full from the first frame');
  const bad = normalizeParticles({ shape: 'dragon', colors: ['red', 7, '#00ff00'], count: 1e9, life: -5, size: 'big', speed: NaN, angle: Infinity, mode: 'x' });
  ok(bad.shape === 'paper' && bad.colors.join() === '#00FF00' && bad.count === PARTICLE_LIMITS.burst && bad.life === 0.1 && bad.size === 42 && Number.isFinite(bad.angle), 'bad settings are made safe');
  ok(normalizeParticles({ look: 'snow' }).already === true, 'a look by name fills in its settings');
}
{
  // Left behind: the pieces of a part that moved right stay where they were made.
  const moving = (leave) => ({ width: W, height: H, nodes: [{ id: 'p', kind: 'particles', transform: { x: { k: [{ t: 0, v: 40 }, { t: 1, v: 360, e: 'linear' }] }, y: 200 }, particles: { shape: 'dot', colors: ['#FFFFFF'], mode: 'stream', count: 60, start: 0, life: 2, size: 12, speed: 0, gravity: 0, wander: 0, vary: 0, spin: 0, leave } }] });
  const left = (px) => { let n = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W / 2; x++) if (px[(y * W + x) * 4 + 3] > 8) n++; return n; };
  ok(left(render(moving(true), 1)) > 300, 'left behind: a trail back to where it began');
  ok(left(render(moving(false), 1)) === 0, 'not left behind: they all go with it');
}
{
  let { scene, id } = addNode({ width: 1080, height: 1920, nodes: [] }, { kind: 'particles', at: 1.234 });
  ok(findNode(scene, id).particles.start === 1.23, 'a new burst goes off at the playhead');
  scene = setParticleLook(scene, id, 'snow');
  ok(findNode(scene, id).transform.y < 0 && findNode(scene, id).particles.areaW > 1080, 'snow comes from above the frame, all the way across');
  scene = setParticles(scene, id, { count: 9999 });
  ok(findNode(scene, id).particles.count === PARTICLE_LIMITS.rate, 'a change is kept safe');
  ok(sceneMotionSpans(normalizeScene(scene)).some((s) => s.end === Infinity), 'snow is sampled for as long as it is on');
}

// ── Special effects ──
for (const l of LOOKS) {
  const scene = setLook(box(), 'b', l.id, true);
  const a = render(scene, 0.5);
  ok(off(a, plain) > 0.4, `${l.id} changes the picture`);
  ok(off(a, render(scene, 0.5)) === 0, `${l.id}: the same frame twice is the same picture`);
  same(looksOn(scene.nodes[0]).map((x) => x.id), [l.id], `${l.id} is on`);
  ok(setLook(scene, 'b', l.id, false).nodes[0].looks === undefined, `${l.id} comes off cleanly`);
  ok(off(render(setValue(scene, 'b', `looks.${l.id}`, 0, 0), 0.5), plain) === 0, `${l.id} at 0 is no effect at all`);
  ok(sceneMotionSpans(normalizeScene(scene)).length === (l.live ? 1 : 0), `${l.id}: sampled every frame only if it moves on its own`);
  // A playing preview works it out smaller: near enough the same.
  if (!['grain', 'glitch', 'dissolve'].includes(l.id)) ok(off(render(scene, 0.5, { blurCap: 8, w: 1200, h: 1200 }), render(scene, 0.5, { w: 1200, h: 1200 })) < 7, `${l.id}: playing looks like paused`);
}
{
  const look = (looks, extra = {}) => render(box({ looks, ...extra }), 0.5);
  const edge = look({ outline: 20, outlineColor: '#FF0000' });
  same(at(edge, 200, 108), [255, 0, 0, 255], 'the sticker edge is its colour, just outside');
  same(at(edge, 200, 200), [51, 102, 204, 255], 'and the part is untouched inside');
  ok(at(edge, 200, 96)[3] === 0, 'and it stops at its width');
  const faded = look({ outline: 20, outlineColor: '#FF0000' }, { transform: { x: 200, y: 200, opacity: 0.4 } });
  ok(Math.abs(at(faded, 200, 108)[3] - 102) <= 2, 'a faded part has a faded edge');
  const neon = look({ neon: 1, neonColor: '#00FF00' });
  ok(at(neon, 200, 200)[3] < 40 && at(neon, 200, 114)[1] > 200 && at(neon, 200, 95)[3] > 20, 'neon: hollow, a bright tube, light around it');
  const sp = look({ split: 10 });
  ok(at(sp, 125, 200)[0] === 0 && at(sp, 275, 200)[2] === 0 && at(sp, 200, 200)[0] === 51, 'colour split: red gone from one side, blue from the other, whole in the middle');
  const pix = look({ pixels: 40 }, { shape: { type: 'ellipse', w: 160, h: 160 } });
  let half = 0; for (let i = 3; i < pix.length; i += 4) if (pix[i] !== 0 && pix[i] !== 255) half++;
  ok(half === 0, 'pixels: every block is there or not');
  ok(lit(look({ dissolve: 0.5 })) < lit(plain) * 0.8 && lit(look({ dissolve: 0.5 })) > lit(plain) * 0.2 && lit(look({ dissolve: 1 })) === 0, 'burn away: about half gone at 50%, all gone at 100%');
  const g1 = render(box({ looks: { grain: 0.5 } }), 0); const g2 = render(box({ looks: { grain: 0.5 } }), 0.1);
  ok(off(g1, g2) > 1, 'film grain changes with time');
  ok(off(look({ grain: 0.3, outline: 12, split: 8 }), look({ outline: 12 })) > 1, 'effects are worn together');
  ok(off(render(box({ looks: { glitch: 'x', neon: null, outlineColor: 5, pixels: NaN } }), 0), plain) === 0, 'nonsense settings do nothing');
  ok(lit(render(box({ transform: { x: -900, y: 200 }, looks: { neon: 1 } }), 0)) === 0, 'off the frame: nothing, and no fault');
}
{
  // Groups, keys, blur, copies, a 3D turn and effects inside effects all still draw.
  const kids = (g, k = {}) => ({ width: W, height: H, nodes: [{ id: 'g', kind: 'group', transform: { x: 200, y: 200 }, ...g }, { id: 'a', kind: 'shape', parent: 'g', transform: { x: -60 }, shape: { type: 'ellipse', w: 80, h: 80 }, fill: { color: '#FF0000' }, ...k }, { id: 'c', kind: 'shape', parent: 'g', transform: { x: 60 }, shape: { type: 'ellipse', w: 80, h: 80 }, fill: { color: '#00FF00' } }] });
  const joined = render(kids({ looks: { outline: 30, outlineColor: '#0000FF' } }), 0);
  ok(at(joined, 200, 200).join() === '0,0,255,255' && at(joined, 140, 200).join() === '255,0,0,255', 'a group gets one edge round all of it');
  for (const [name, scene] of Object.entries({
    'motion blur': kids({ looks: { split: 8 } }, { motionBlur: true, transform: { x: { k: [{ t: 0, v: -150 }, { t: 1, v: 150 }] } } }),
    copies: box({ looks: { outline: 6 }, repeat: { count: 3, x: 60, y: 0 } }),
    '3D': box({ looks: { split: 8 }, transform: { x: 200, y: 200, rotateY: 40 } }),
    nested: kids({ looks: { neon: 0.5 } }, { looks: { pixels: 12 }, shatter: { amount: 0.3 } }),
    'in a window': { ...box({ looks: { grain: 0.5 }, matte: 'm' }), nodes: [{ id: 'm', kind: 'shape', visible: false, transform: { x: 200, y: 200 }, shape: { type: 'ellipse', w: 100, h: 100 } }, box({ looks: { grain: 0.5 }, matte: 'm' }).nodes[0]] }
  })) ok(lit(render(scene, 0.5)) > 500, `effects with ${name} draw`);
}

// ── Breaking apart ──
for (const style of ['shards', 'squares', 'dust']) {
  const broken = (a) => render(setValue(setShatter(box(), 'b', style), 'b', 'shatter.amount', a, 0), 0);
  ok(off(broken(0), plain) === 0, `${style}: at 0% it is exactly the part`);
  ok(off(broken(0.0005), plain) < 1.5, `${style}: the first moment has no jump`);
  ok(lit(broken(1)) === 0, `${style}: at 100% it is gone`);
  const b = broken(0.4);
  ok(off(b, plain) > 5 && lit(b) > 200, `${style}: part-way it is in pieces`);
  ok(off(b, broken(0.4)) === 0, `${style}: the same pieces every time`);
}
{
  const text = normalizeScene({ width: 1080, height: 1080, nodes: [{ id: 'w', kind: 'text', transform: { x: 540, y: 540 }, text: { content: 'BOOM', size: 200 } }] });
  const out = applyAnimationPreset(text, 'w', 'shards-out', { t: 2, length: 5 });
  const nd = findNode(out, 'w');
  ok(valueAt(nd, 'shatter.amount', 1.9) === 0 && valueAt(nd, 'shatter.amount', 3.3) === 1, 'Burst apart: whole until the playhead, then gone');
  const both = findNode(applyAnimationPreset(out, 'w', 'shards-in', { t: 0, length: 5 }), 'w');
  ok(valueAt(both, 'shatter.amount', 0) === 1 && valueAt(both, 'shatter.amount', 1.5) === 0 && valueAt(both, 'shatter.amount', 3.3) === 1, 'coming together and bursting apart live side by side');
  ok(animatedProps(both).some((p) => p.root === 'shatter.amount'), 'its keys are on the timeline');
  for (const id of ['dust-in', 'dust-out', 'burn-in', 'burn-out', 'glitch-in', 'glitch-out']) ok(applyAnimationPreset(text, 'w', id, { t: 1, length: 5 }) !== text, `${id} works`);
  const keyed = toggleKey(setLook(text, 'w', 'neon', true), 'w', 'looks.neon', 1);
  ok(animatedProps(findNode(keyed, 'w')).some((p) => p.root === 'looks.neon'), "an effect's diamond starts a key");
  ok(normalizeScene({ ...text, nodes: [{ ...text.nodes[0], code: { 'looks.glitch': '0.5' } }] }).nodes[0].code['looks.glitch'], 'code can drive an effect');
}

// ── In code ──
ok(await loadMotionCode(), 'the code engine starts');
{
  const r = await runSceneScript('particles({ look: "sparks", start: 1, colors: ["#FF0000"], x: 100 }); shape({ shape: circle(200), color: "#FFFFFF", x: 540, y: 540, looks: { neon: 1 }, shatter: { amount: 0.4, style: "dust" } });', { width: 1080, height: 1080, duration: 5 });
  const made = normalizeScene(r.scene);
  ok(!r.error && made.nodes[0].particles.shape === 'streak' && made.nodes[0].particles.start === 1 && made.nodes[0].particles.colors.join() === '#FF0000', `particles() in code (${r.error || 'fine'})`);
  ok(made.nodes[1].looks.neon === 1 && made.nodes[1].shatter.style === 'dust', 'looks and shatter in code');
}

// ── The ready-made ones ──
const READY = MOTION_RECIPE_IDS.filter((id) => MOTION_RECIPES[id].effect);
ok(READY.length === 13, 'thirteen of them');
const video = createCanvas(320, 180); { const c = video.getContext('2d'); c.fillStyle = '#4488AA'; c.fillRect(0, 0, 320, 180); }
const canvas = newCanvas();
for (const id of READY) {
  for (const words of [null, 'I', 'A much longer line of words than anyone should use here']) {
    const l = createMotionLayer({ recipe: id, start: 0, ...(words ? { params: { word: words } } : {}) });
    await prepareMotionLayer(l, exportGlyphs);
    for (const [w, h] of [[320, 180], [180, 320], [200, 200]]) {
      let most = 0;
      for (const f of [0.12, 0.45, 0.7]) {
        const c = createCanvas(w, h); const ctx = c.getContext('2d');
        ok(drawMotionLayer(ctx, l, { canvasWidth: w, canvasHeight: h, time: f * l.end, glyphs: exportGlyphs, createCanvas: canvas, media: () => ({ image: video, width: 320, height: 180 }) }), `${id} draws`);
        most = Math.max(most, lit(ctx.getImageData(0, 0, w, h).data));
      }
      ok(most > 40, `${id} shows something in ${w}×${h}`);
      const scene = motionLayerScene(l, { canvasWidth: w, canvasHeight: h, glyphs: exportGlyphs });
      const parts = normalizeMotionLayer({ ...l, recipe: undefined, scene: JSON.parse(JSON.stringify(scene)) });
      same(parts.scene, scene, `${id} opens as its parts and saves whole`);
      ok(motionLayerMotionSpans(l, { canvasWidth: w, canvasHeight: h, glyphs: exportGlyphs }).length > 0, `${id} is sampled`);
    }
  }
}
console.log(`✅ Particles, special effects and breaking apart: ${checks} checks passed`);
