/**
 * GRADIENTS IN SHAPES AND THE FULL SCENES (V2.9.84): the panel's gradient
 * edits, gradients that animate, the soft light that fades to nothing, and
 * every ready-made full scene, laid out for a wide, a tall and a square frame
 * with short and awkward words, drawn on the export's canvas and measured.
 */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { registerBackendCanvasFonts } from './utils/graphicsFontLoader.js';
import { normalizeScene, drawMotionScene, evaluateProp } from '../shared/motionStudio/index.js';
import { fillKind, setFillKind, findNode, setValue, toggleKey, valueAt, turnNodeInto, addNode } from '../shared/motionStudio/edit.js';
import { gradientFromColour, gradientOfType, addGradientColour, removeGradientColour, gradientStops, GRADIENT_LOOKS, MAX_GRADIENT_COLOURS } from '../shared/motionStudio/gradient.js';
import { runSceneScript, loadMotionCode } from '../shared/motionStudio/code.js';
import { MOTION_RECIPES, MOTION_RECIPE_IDS, createMotionLayer, normalizeMotionLayer, motionLayerScene, drawMotionLayer, motionLayerShowsVideo, motionLayerPictureAssets } from '../shared/motionLayer.js';
import { exportGlyphs, loadMotionGlyphs } from './utils/motionGlyphs.js';

if (typeof globalThis.Path2D !== 'function') globalThis.Path2D = Path2D;
registerBackendCanvasFonts();
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
console.log('--- Gradients in shapes and the full scenes ---');

const canvasOf = (w, h) => createCanvas(w, h);
function render(scene, t = 0, w = 200, h = 200) {
  const c = canvasOf(w, h); const ctx = c.getContext('2d');
  drawMotionScene(ctx, normalizeScene(scene), { width: w, height: h, time: t, sources: { canvas: canvasOf } });
  return (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
}
const box = (fill, spec = { type: 'rect', w: 200, h: 200 }) => ({ width: 200, height: 200, nodes: [{ id: 'a', kind: 'shape', transform: { x: 100, y: 100 }, shape: spec, fill }] });

// 1. The panel's edits.
{
  let { scene, id } = addNode({ width: 200, height: 200, nodes: [] }, { kind: 'shape', shapeType: 'ellipse', colour: '#1E3CFF' });
  ok(fillKind(findNode(scene, id)) === 'colour', 'a new shape is one colour');
  scene = setFillKind(scene, id, 'gradient');
  let g = valueAt(findNode(scene, id), 'fill.gradient', 0);
  ok(fillKind(findNode(scene, id)) === 'gradient' && g.colors.length === 2 && g.colors[0] === '#1E3CFF', 'a gradient starts from the colour it was');
  ok(setFillKind(scene, id, 'gradient') === scene, 'choosing what it already is changes nothing');
  scene = setFillKind(scene, id, 'video');
  ok(fillKind(findNode(scene, id)) === 'video', 'the video takes over');
  scene = setFillKind(scene, id, 'gradient');
  ok(valueAt(findNode(scene, id), 'fill.gradient', 0).colors[0] === '#1E3CFF' && !findNode(scene, id).fill.media, 'and the gradient is still there after it');
  ok(turnNodeInto(scene, id, 'text').nodes[0].text.color === '#1E3CFF', 'turned into words, it keeps its first colour');
  scene = setFillKind(scene, id, 'colour');
  ok(findNode(scene, id).fill.color === '#1E3CFF' && !findNode(scene, id).fill.gradient, 'back to one colour: its first');
  g = gradientFromColour('#FFFFFF');
  ok(g.colors[1] !== '#FFFFFF', 'white shades down, not to white again');
  for (let i = 0; i < 9; i++) g = addGradientColour(g);
  ok(g.colors.length === MAX_GRADIENT_COLOURS && g.colors[0] === '#FFFFFF', 'colours are added up to the most');
  for (let i = 0; i < 9; i++) g = removeGradientColour(g, 0);
  ok(g.colors.length === 2, 'and never taken below two');
  ok(gradientOfType({ ...g, fade: true }, 'radial').fade && gradientOfType(g, 'radial').colors === g.colors, 'the other kind keeps colours and fade');
  ok(GRADIENT_LOOKS.every((l) => l.colors.length >= 2 && l.colors.length <= MAX_GRADIENT_COLOURS && l.colors.every((c) => /^#[0-9A-F]{6}$/.test(c))), 'every look is made of colours the panel can edit');
}

// 2. Drawn, animated, faded, and safe with colours nobody can read.
{
  const across = render(box({ gradient: { type: 'linear', angle: 0, colors: ['#FF0000', '#0000FF'] } }));
  ok(across(3, 100)[0] > 240 && across(196, 100)[2] > 240 && Math.abs(across(100, 20)[0] - across(100, 180)[0]) < 3, 'straight across at 0°');
  const g = { k: [{ t: 0, v: { type: 'linear', angle: 0, colors: ['#FF0000', '#FF0000'] } }, { t: 1, v: { type: 'linear', angle: 90, colors: ['#0000FF', '#0000FF'] }, e: 'linear' }] };
  const half = evaluateProp(g, 0.5);
  ok(half.angle === 45 && half.colors[0] === '#800080', 'halfway, the colours and the direction are halfway');
  const mid = render(box({ gradient: g }), 0.5)(100, 100);
  ok(Math.abs(mid[0] - 128) < 4 && Math.abs(mid[2] - 128) < 4, 'and drawn so');
  const kinds = evaluateProp({ k: [{ t: 0, v: { type: 'linear', colors: ['#FF0000', '#00FF00'] } }, { t: 1, v: { type: 'radial', colors: ['#0000FF', '#00FF00'] } }] }, 0.5);
  ok(Array.isArray(kinds.colors), 'two kinds of gradient never try to morph like outlines');
  const light = render(box({ gradient: { type: 'radial', radius: 0.5, colors: ['#FF5A1F', '#FF5A1F'], fade: true } }, { type: 'ellipse', w: 200, h: 200 }));
  const a = [100, 130, 160, 190, 198].map((x) => light(x, 100)[3]);
  ok(a[0] > 250 && a.every((v, i) => !i || v < a[i - 1]) && a[4] < 6, `a soft light melts to nothing at its edge (${a})`);
  ok(gradientStops({ colors: ['#FF0000', '#00FF00', '#0000FF'] }).map(([at]) => at).join() === '0,0.5,1', 'without a fade, just its colours, evenly');
  render(box({ gradient: { type: 'linear', colors: ['#FF0000', 'not a colour'] } }));
  ok(true, 'a colour nobody can read does not stop the frame');
  let s = normalizeScene(box({ gradient: { type: 'linear', angle: 90, colors: ['#111111', '#222222'] } }));
  s = toggleKey(s, 'a', 'fill.gradient', 0);
  s = setValue(s, 'a', 'fill.gradient', { type: 'linear', angle: 90, colors: ['#333333', '#444444'] }, 1);
  ok(s.nodes[0].fill.gradient.k.length === 2, 'its diamond keyframes it');
  await loadMotionCode();
  const coded = await runSceneScript('shape({ shape: { type: "ellipse", w: 100, h: 100 }, fill: { gradient: { type: "radial", colors: ["#FF0000", "#0000FF"], fade: true } } });', { width: 200, height: 200 });
  ok(coded.scene?.nodes[0].fill.gradient.fade === true, `code can make one (${coded.error || 'ok'})`);
}

// 3. Every full scene, in every shape of frame, with ordinary and awkward words.
const FULL = MOTION_RECIPE_IDS.filter((id) => MOTION_RECIPES[id].full);
ok(FULL.length === 12, `twelve full scenes (${FULL.length})`);
loadMotionGlyphs([createMotionLayer({ recipe: FULL[0] })]);
const awkward = {
  long: Object.fromEntries(['line', 'line1', 'line2', 'line3', 'word', 'word1', 'word2', 'word3', 'question', 'name'].map((k) => [k, 'Supercalifragilistic words that somebody really might type in here'])),
  tiny: Object.fromEntries(['line', 'line1', 'line2', 'line3', 'word', 'word1', 'word2', 'word3', 'question', 'name'].map((k) => [k, '!'])),
  two: { word: 'no way', count: '4' }
};
const finite = (v) => (typeof v === 'number' ? Number.isFinite(v) : Array.isArray(v) ? v.every(finite) : v && typeof v === 'object' ? Object.values(v).every(finite) : v !== undefined);
for (const id of FULL) {
  const def = MOTION_RECIPES[id];
  ok(def.fields.every((f) => f.label && ['text', 'colour', 'choice', 'picture'].includes(f.type)), `${id}: every setting can be shown`);
  ok(def.fields.some((f) => f.type === 'text') && def.fields.some((f) => f.type === 'colour'), `${id}: its words and colours can be changed`);
  for (const [cw, ch] of [[192, 108], [108, 192], [108, 108]]) {
    for (const [name, params] of [['plain', {}], ...Object.entries(awkward)]) {
      const layer = createMotionLayer({ recipe: id, start: 0, params });
      const scene = motionLayerScene(layer, { canvasWidth: cw, canvasHeight: ch, glyphs: exportGlyphs });
      const at = `${id} ${cw}x${ch} ${name}`;
      ok(finite(scene) && new Set(scene.nodes.map((n) => n.id)).size === scene.nodes.length, `${at}: a sound scene`);
      ok(scene.nodes.filter((n) => n.kind === 'text').every((n) => n.text.size >= 8), `${at}: no words vanish`);
      ok(scene.nodes.every((n) => !n.code), `${at}: nothing in it needs code`);
      for (const t of [0, def.duration / 2, def.duration - 0.05]) {
        const c = canvasOf(cw, ch); const ctx = c.getContext('2d');
        const drawn = drawMotionLayer(ctx, layer, { canvasWidth: cw, canvasHeight: ch, time: t, glyphs: exportGlyphs, media: () => null, createCanvas: canvasOf });
        const px = ctx.getImageData(0, 0, cw, ch).data;
        let clear = 0; for (let i = 3; i < px.length; i += 4) if (px[i] < 250) clear += 1;
        ok(drawn && clear === 0, `${at} at ${t}: it covers the whole screen (${clear} clear)`);
      }
    }
  }
  // Turned into parts (what the Studio does), it is the same picture.
  const layer = createMotionLayer({ recipe: id, start: 0 });
  const parts = normalizeMotionLayer({ ...layer, recipe: null, params: {}, scene: JSON.parse(JSON.stringify(motionLayerScene(layer, { canvasWidth: 192, canvasHeight: 108, glyphs: exportGlyphs }))) });
  const [a, b] = [layer, parts].map((l) => { const c = canvasOf(192, 108); drawMotionLayer(c.getContext('2d'), l, { canvasWidth: 192, canvasHeight: 108, time: 2, glyphs: exportGlyphs, createCanvas: canvasOf }); return c.getContext('2d').getImageData(0, 0, 192, 108).data; });
  ok(Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0, `${id}: as parts it draws the same`);
}

// 4. What a setting does.
{
  const count = (n) => motionLayerScene(createMotionLayer({ recipe: 'knockOff', params: { count: n } }), { canvasWidth: 192, canvasHeight: 108, glyphs: exportGlyphs }).nodes.filter((x) => /^Knocked off/.test(x.name)).length;
  ok(count('1') === 1 && count('2') === 2 && count('4') === 4, 'as many letters go as were asked for');
  ok(motionLayerShowsVideo(createMotionLayer({ recipe: 'stepBack' })) && motionLayerShowsVideo(createMotionLayer({ recipe: 'reveal' })) && !motionLayerShowsVideo(createMotionLayer({ recipe: 'bigWord' })), 'the export knows which scenes show the video');
  const pic = createMotionLayer({ recipe: 'standInFront', params: { picture: 'image:abc', pictureRatio: 0.5 } });
  ok(pic.params.picture === 'image:abc' && pic.params.pictureRatio === 0.5, 'a picture and its shape are kept');
  ok(motionLayerPictureAssets([pic]).map((p) => p.assetId).join() === 'abc', 'and the export, the project and Media know it is used');
  const node = motionLayerScene(pic, { canvasWidth: 1920, canvasHeight: 1080, glyphs: exportGlyphs }).nodes.find((n) => n.id === 'person');
  ok(node.kind === 'media' && Math.abs(node.media.w / node.media.h - 0.5) < 0.01, 'it stands there in its own shape');
  const bad = createMotionLayer({ recipe: 'signOff', params: { picture: 'http://x/y.png', color: 'red', name: '' } });
  ok(bad.params.picture === '' && bad.params.color === '#FFFFFF' && bad.params.name === 'Your name', 'anything unusable falls back');
}
console.log(`✅ ${checks} checks passed`);
