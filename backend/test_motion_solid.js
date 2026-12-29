/** REAL 3D (V2.9.121): shared/motionStudio/solid.js, the ready-made ones, the code feature, and the pictures a device sends (utils/solidFrames.js). */
import assert from 'assert';
import fs from 'fs'; import os from 'os'; import path from 'path';
import { createCanvas, Path2D } from '@napi-rs/canvas';
process.env.SOLID_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'solids-'));
const { storeSolid, hasSolid, solidReader, clearOldSolids } = await import('./utils/solidFrames.js');
import { solidSafe, solidLayout, solidPose, solidBox, solidSpans, SOLID_ENTERS, SOLID_SHAPES, SOLID_STAYS } from '../shared/motionStudio/solid.js';
import { addNode, makeSolid, canBeSolid, findNode, setValue, toggleKey, animatedProps } from '../shared/motionStudio/edit.js';
import { normalizeScene, sceneMotionSpans } from '../shared/motionStudio/scene.js';
import { drawMotionScene } from '../shared/motionStudio/render.js';
import { MOTION_RECIPES, MOTION_RECIPE_IDS, createMotionLayer, normalizeMotionLayer, motionLayerScene, motionLayerHasSolids, motionLayerPictureAssets, prepareMotionLayer, solidFonts, drawMotionLayer } from '../shared/motionLayer.js';
import { SOLID_SCENES } from '../shared/motionStudio/solidScenes.js';
import { traceMask, solidness } from '../src/js/three/outline.js';
import { runSceneScript } from '../shared/motionStudio/code.js';
import { exportGlyphs } from './utils/motionGlyphs.js';

globalThis.Path2D ??= Path2D;
const createScene = (width, height) => normalizeScene({ width, height, nodes: [] });
let checks = 0; const ok = (c, m) => { assert.ok(c, m); checks += 1; };
await exportGlyphs.ready('Poppins', 800); await exportGlyphs.ready('Poppins', 400);
const src = { glyph: exportGlyphs.glyph, advance: exportGlyphs.advance };

{ // Nonsense becomes something usable.
  const s = solidSafe({ size: 'x', depth: -5, look: 'cheese', color: 'red', enter: 7, shape: null, turn: NaN, content: null });
  ok(s.size === 200 && s.depth === 1 && s.look === 'glossy' && s.color === '#FFFFFF' && s.enter === 'none' && s.turn === -24 && s.content === '', 'nonsense settings');
}
{ // Words are in the middle, on as many lines as written.
  const one = solidLayout(solidSafe({ content: 'BIG' }), src); const two = solidLayout(solidSafe({ content: 'BIG\nNEWS' }), src);
  ok(one.pieces.length === 3 && two.pieces.length === 7 && two.h > one.h * 1.8, 'letters and lines');
  const mid = (l) => (Math.min(...l.pieces.map((p) => p.x - p.w / 2)) + Math.max(...l.pieces.map((p) => p.x + p.w / 2))) / 2;
  ok(Math.abs(mid(two)) < 0.5, 'in the middle'); ok(solidLayout(solidSafe({ content: 'BIG' }), {}) === null, 'waits for its font'); ok(solidLayout(solidSafe({ content: ' ' }), src).pieces.length === 0, 'no words, nothing');
}
{ // Every way in starts unseen and ends exactly at rest; leaving is the same backwards.
  const rest = JSON.stringify(solidPose(solidSafe({}), 0, 9, 4)); const seen = (p) => p.scale * Math.max(...p.letters.map((l) => l.s));
  for (const e of SOLID_ENTERS.slice(1)) {
    const s = solidSafe({ enter: e.id, enterTime: 1 }); ok(seen(solidPose(s, 0, 9, 4)) < 0.02, `${e.id} starts unseen`); ok(JSON.stringify(solidPose(s, 1, 9, 4)) === rest, `${e.id} ends at rest`);
    const l = solidSafe({ leave: e.id, leaveTime: 1 }); ok(JSON.stringify(solidPose(l, 5, 9, 4)) === rest && seen(solidPose(l, 9, 9, 4)) < 0.02, `${e.id} leaves`); ok(JSON.stringify(solidPose(l, 5, Infinity, 4)) === rest, `${e.id}: no end, no leaving`);
  }
  for (const st of SOLID_STAYS) { const s = solidSafe({ stay: st.id, pace: 4 }); const a = solidPose(s, 0, 99); const b = solidPose(s, 4, 99); ok(Math.abs(a.turn - b.turn) < 1e-6 && Math.abs(a.tilt - b.tilt) < 1e-6 && Math.abs(a.y - b.y) < 1e-6, `${st.id} goes round without a jump`); }
}
{ // The box holds every shape however it is turned.
  for (const sh of SOLID_SHAPES) for (const turn of [0, 45, 90, 200]) { const s = solidSafe({ type: 'shape', shape: sh.id, turn }); const l = solidLayout(s, src); const b = solidBox(s, l, solidPose(s, 0, 9)); ok(b.w > 6 && b.h > 20 && b.w < 900 && b.h < 900, `${sh.id} at ${turn}`); }
  ok(solidSpans({ stay: 'spin' })[0].end === Infinity && solidSpans({ enter: 'spin', enterTime: 1 })[0].end < 1.1 && !solidSpans({}).length, 'when it moves');
}
{ // Added, made from flat parts, keyframed.
  let s = createScene(1080, 1920); for (const what of ['text', 'picture', 'shape', 'phone', 'laptop', 'donut']) s = addNode(s, { kind: 'solid', shapeType: what }).scene;
  ok(s.nodes.map((n) => n.solid.type).join() === 'text,picture,shape,phone,laptop,shape' && s.nodes[5].solid.shape === 'donut', 'every kind can be added');
  const t = addNode(createScene(1080, 1920), { kind: 'text' }); let made = makeSolid(setValue(t.scene, t.id, 'text.content', 'Sale', 0), t.id); let n = findNode(made, t.id);
  ok(n.kind === 'solid' && n.solid.content === 'Sale' && !n.text, 'words made 3D');
  const star = addNode(createScene(1080, 1920), { kind: 'shape', shapeType: 'star' }); made = makeSolid(star.scene, star.id); n = findNode(made, star.id);
  ok(n.solid.shape === 'path' && n.solid.d.startsWith('M') && n.transform.x === findNode(star.scene, star.id).transform.x, 'a shape made 3D');
  const line = addNode(createScene(1080, 1920), { kind: 'shape', shapeType: 'line' }); ok(!canBeSolid(findNode(line.scene, line.id)), 'a line has no inside');
  const keyed = toggleKey(made, star.id, 'solid.turn', 0); ok(animatedProps(findNode(keyed, star.id)).some((p) => p.root === 'solid.turn'), 'it can have keyframes');
  ok(JSON.stringify(normalizeScene(normalizeScene(keyed))) === JSON.stringify(normalizeScene(keyed)), 'saved and opened the same');
}
{ // Every ready-made one builds, on every shape of frame, and asks for its 3D.
  ok(MOTION_RECIPE_IDS.filter((id) => MOTION_RECIPES[id].solid).join() === Object.keys(SOLID_SCENES).join(), 'they are in the list');
  for (const id of Object.keys(SOLID_SCENES)) for (const [w, h] of [[1080, 1920], [1920, 1080], [1080, 1080]]) for (const params of [{}, { word: 'A much longer line of words here', back: 'colour' }]) {
    const layer = createMotionLayer({ recipe: id, params }); ok(motionLayerHasSolids(layer) && await prepareMotionLayer(layer, exportGlyphs), `${id} ready`);
    const sc = motionLayerScene(layer, { canvasWidth: w, canvasHeight: h, glyphs: exportGlyphs }); const asked = [];
    const c = createCanvas(w / 4, h / 4).getContext('2d'); drawMotionLayer(c, layer, { canvasWidth: w / 4, canvasHeight: h / 4, time: 3, glyphs: exportGlyphs, createCanvas, solid: (a) => { asked.push(a); return null; } });
    ok(new Set(asked.map((a) => a.id)).size === sc.nodes.filter((x) => x.kind === 'solid').length && asked.length > 0, `${id} asks for its 3D`);
    ok(JSON.stringify(normalizeScene(sc)) === JSON.stringify(normalizeScene(normalizeScene(sc))), `${id} opens as parts`);
    for (const x of sc.nodes.filter((q) => q.solid?.type === 'text')) { const s = solidSafe({ ...x.solid, turn: 0, tilt: 0 }); const l = solidLayout(s, src); ok(l.w * s.size / 100 <= w * 0.8 && l.h * s.size / 100 <= h * 0.5, `${id} ${w}x${h}: its words fit`); }
  }
  const p = normalizeMotionLayer({ start: 0, end: 5, scene: { width: 1080, height: 1920, nodes: [{ id: 'l', kind: 'solid', solid: { type: 'picture', source: 'image:abc' } }, { id: 'w', kind: 'solid', solid: { font: 'Anton', weight: 400 } }] } });
  ok(motionLayerPictureAssets([p]).some((a) => a.assetId === 'abc'), 'its picture goes with it'); ok(solidFonts(p.scene).some((f) => f.font === 'Anton'), 'and its font');
}
{ // A logo's outline.
  const w = 200; const h = 120; const c = createCanvas(w, h).getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = '#123'; c.beginPath(); c.arc(50, 60, 40, 0, 7); c.fill(); c.fillRect(110, 20, 30, 80); c.fillRect(140, 70, 40, 30);
  const { mask, cutOut } = solidness(c.getImageData(0, 0, w, h).data, w, h); const d = traceMask(mask, w, h, { short: 4 }); const paths = d.split('Z').filter(Boolean);
  ok(cutOut && paths.length === 2, 'two things on a plain background'); const L = paths.find((x) => x.split('L').length < 12); ok(L && [6, 7].includes(L.split('L').length), `a square corner is one point (${paths.map((x) => x.split('L').length)})`);
  const photo = c.getImageData(0, 0, w, h); for (let i = 0; i < photo.data.length; i += 4) photo.data[i] = (i * 7919) % 255; ok(!solidness(photo.data, w, h).cutOut, 'a photo is left whole');
}
{ // Written in code.
  const r = await runSceneScript('solid({ text: "GO", turn: keys([[0, -180], [1, 0]]), look: "metal", enter: "spin", roll: 5 }); solid({ shape: "donut", color: "#FF0000", x: 100 }); solid({ type: "phone" });', { width: 1080, height: 1920 });
  ok(!r.error, r.error); const [a, b, p] = r.scene.nodes; ok(a.solid.content === 'GO' && a.solid.look === 'metal' && a.solid.turn.k && a.transform.x === 540, 'words in code'); ok(b.solid.type === 'shape' && b.solid.side === '#FF0000' && b.transform.x === 100 && p.solid.type === 'phone', 'shapes and phone in code');
}
{ // What a device sends is kept, read back exactly, and refused when it is not what it says.
  const W = 12; const H = 8; const pngs = ['#FF0000', '#0000FF80'].map((f) => { const c = createCanvas(W, H); const x = c.getContext('2d'); x.fillStyle = f; x.fillRect(0, 0, 6, H); return c.toBuffer('image/png'); });
  const pack = (head, ...rest) => { const j = Buffer.from(JSON.stringify(head)); const n = Buffer.alloc(4); n.writeUInt32BE(j.length); return Buffer.concat([n, j, ...rest]); };
  const good = pack({ kind: 'png', w: W, h: H, count: 2, sizes: pngs.map((p) => p.length) }, ...pngs); const id = await storeSolid(good); ok(hasSolid(id) && await storeSolid(good) === id, 'kept once');
  const read = solidReader({ 'm/s': { id, w: 24, h: 16, fps: 10, first: 5, pictures: [0, 0, 1] } })({ id: 'm', start: 0.5 });
  const at = (t) => { const g = read({ id: 's', at: { scene: t } }); const d = g.image.getContext('2d').getImageData(0, 0, W, H).data; return [...d.slice(0, 4), d[11 * 4 + 3], g.w]; };
  ok(at(0).join() === '255,0,0,255,0,24' && at(0.1)[0] === 255 && at(0.2)[2] === 255 && Math.abs(at(0.2)[3] - 128) <= 1, 'the right picture at the right moment');
  assert.throws(() => read({ id: 'other', at: { scene: 0 } }), /not sent/); checks += 1;
  for (const junk of [Buffer.alloc(0), Buffer.from('hello there'), pack({ kind: 'png', w: 9999, h: 8, count: 1, sizes: [1] }, Buffer.alloc(1)), pack({ kind: 'png', w: W + 1, h: H, count: 1, sizes: [pngs[0].length] }, pngs[0]), pack({ kind: 'video', w: 12, h: 8, count: 3 }, Buffer.from('not a video')), pack({ kind: 'video', w: 2048, h: 2048, count: 3600 }, Buffer.alloc(9))]) { await assert.rejects(storeSolid(junk), (e) => e.status === 400); checks += 1; }
  ok(!hasSolid('../../etc') && !hasSolid('a'.repeat(64)), 'only its own'); ok(fs.readdirSync(process.env.SOLID_DIR).join() === id, 'nothing half done is left');
  clearOldSolids(Date.now() + 25 * 3600e3); ok(!hasSolid(id), 'let go after a day');
}
fs.rmSync(process.env.SOLID_DIR, { recursive: true, force: true });
console.log(`Real 3D: ${checks} checks passed`);
process.exit(0);
