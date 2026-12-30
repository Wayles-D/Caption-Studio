/**
 * COLOUR, GLASS AND LINES (V2.9.117): swirl gradients, frosted glass, the
 * two-colour look, lines with a gradient along them and pointed ends — what
 * is really drawn (napi canvas), and the editing rules.
 */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { normalizeScene, sceneMotionSpans, glassSeesVideo } from '../shared/motionStudio/scene.js';
import { drawMotionScene } from '../shared/motionStudio/render.js';
import { gradientOfType, gradientStops } from '../shared/motionStudio/gradient.js';
import { softBehind, glassAt } from '../shared/motionStudio/glass.js';
import { taperAt, colourAt, isShapedLine } from '../shared/motionStudio/line.js';
import { setGlass, setLineGradient, setValue, findNode, animatedProps, setLook, duplicateNode } from '../shared/motionStudio/edit.js';
import { motionLayerShowsVideo } from '../shared/motionLayer.js';

globalThis.Path2D ??= Path2D;
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, e, m) => ok(Math.abs(a - b) <= e, `${m} (${a} vs ${b})`);
const W = 600; const H = 600;
const film = createCanvas(W, H); { const f = film.getContext('2d'); f.fillStyle = '#000000'; f.fillRect(0, 0, W, H); f.fillStyle = '#FFFFFF'; f.fillRect(300, 0, 300, H); }
const scene = (nodes, extra = {}) => normalizeScene({ width: W, height: H, nodes, ...extra });
const shape = (id, spec, extra = {}) => ({ id, name: id, kind: 'shape', transform: { x: 300, y: 300, ...extra.transform }, shape: spec, ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== 'transform')) });
const draw = (s, t = 0, o = {}) => {
  const c = createCanvas(W, H); const x = c.getContext('2d');
  drawMotionScene(x, s, { width: W, height: H, time: t, sources: { canvas: (w, h) => createCanvas(w, h), media: (src) => (o.film && src === 'video' ? { image: film, width: W, height: H } : null) } });
  const d = x.getImageData(0, 0, W, H).data;
  return { at: (px, py) => [...d.slice((py * W + px) * 4, (py * W + px) * 4 + 4)], count: (test) => { let n = 0; for (let i = 0; i < d.length; i += 4) if (test(d[i], d[i + 1], d[i + 2], d[i + 3])) n += 1; return n; } };
};
const like = (a, b, e = 40) => a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) <= e);
const rect = (w, h, r = 0) => ({ type: 'rect', w, h, r });

// 1. Swirls.
{
  const g = { type: 'conic', angle: 0, cx: 0.5, cy: 0.5, turns: 1, colors: ['#FF0000', '#00FF00', '#0000FF'] };
  const p = draw(scene([shape('a', rect(600, 600), { fill: { gradient: g } })]));
  ok(like(p.at(580, 302), [255, 0, 0]) && like(p.at(580, 296), [255, 0, 0]), 'the first colour points right, and the last runs back into it: no seam');
  ok(like(p.at(160, 542), [0, 255, 0], 60) && like(p.at(160, 58), [0, 0, 255], 60), 'the others a third of the way round each');
  const two = draw(scene([shape('a', rect(600, 600), { fill: { gradient: { ...g, turns: 2 } } })]));
  ok(like(two.at(20, 300), [255, 0, 0]), 'twice round: the first colour points left as well');
  const off = draw(scene([shape('a', rect(600, 600), { fill: { gradient: { ...g, cx: 0, cy: 0, angle: 90 } } })]));
  ok(like(off.at(2, 590), [255, 0, 0]), 'its middle and its turn can be moved');
  ok(gradientStops({ ...g, turns: 99 }).length === 25 && gradientOfType({ type: 'linear', colors: ['#111111', '#222222'], along: true }, 'conic').along, 'turns are held to 8; changing kind keeps the colours along the line');
}

// 2. Glass: the video and the parts under it, softened, inside its outline only.
{
  const glass = (g, extra = {}) => shape('g', rect(300, 200, 0), { fill: { color: '#FF0000' }, glass: { blur: 20, tint: 0, edge: 0, ...g }, ...extra });
  const p = draw(scene([glass()]), 0, { film: true });
  near(p.at(300, 300)[0], 128, 14, 'the edge between black and white is grey through it');
  ok(p.at(200, 300)[0] < 6 && p.at(400, 300)[0] > 249 && p.at(200, 300)[3] > 250, 'far from the edge it is what is there');
  ok(p.at(300, 150)[3] === 0, 'outside it nothing is drawn: the video itself shows');
  const under = draw(scene([shape('u', rect(300, 600), { transform: { x: 150 }, fill: { color: '#00FF00' } }), glass()], { background: { color: '#000000', opacity: 1 } }));
  near(under.at(300, 300)[1], 128, 16, 'a part under it is softened too');
  ok(under.at(299, 150)[1] === 255 && under.at(301, 150)[1] === 0, 'and stays sharp beside it');
  const sharp = draw(scene([glass({ blur: 0, tint: 1 })]), 0, { film: true });
  ok(like(sharp.at(300, 300), [255, 0, 0], 2), 'all tint is the solid shape');
  const some = draw(scene([glass({ tint: 0.5 })]), 0, { film: true }); near(some.at(200, 300)[0], 128, 6, 'half tint is half its colour');
  // The same inside groups that are drawn on a canvas of their own first.
  for (const [name, wrap] of Object.entries({ 'a soft group': { effects: { blur: 1 } }, 'a special effect': { looks: { grain: 0.01 } }, 'motion blur': { motionBlur: true, transform: { x: { k: [{ t: 0, v: 0 }, { t: 1, v: 4 }] } } } })) {
    const q = draw(scene([{ id: 'w', name: 'W', kind: 'group', ...wrap }, glass({}, { parent: 'w' })]), 0.5, { film: true });
    near(q.at(300, 300)[0], 128, 22, `${name}: it still sees what is behind`); ok(q.at(170, 300)[0] < 12 && q.at(430, 300)[0] > 243, `${name}: in the right place`);
  }
  const edge = draw(scene([shape('g', rect(400, 200), { transform: { x: 500 }, glass: { blur: 40, tint: 0, edge: 0 }, fill: { color: '#FF0000' } })]), 0, { film: true });
  ok(edge.at(598, 300)[0] > 249, 'against the side of the frame it does not go dim');
  ok(glassSeesVideo(scene([glass()]), scene([glass()]).nodes[0]) && motionLayerShowsVideo({ scene: scene([glass()]) }) && sceneMotionSpans(scene([glass()])).some((s) => s.video), 'the export brings the video along, frame by frame');
  ok(!motionLayerShowsVideo({ scene: scene([glass()], { background: { color: '#000000', opacity: 1 } }) }), 'but not behind a solid background');
  ok(glassAt({ blur: 'x', tint: 9 }).blur === 28 && glassAt({ tint: 9 }).tint === 1 && glassAt(null) === null, 'broken values are made safe');
  // As soft as a true blur of the same size, at any size.
  for (const b of [6, 12, 28, 60]) {
    const pool = {}; const scratch = (k, w, h) => (pool[k]?.width >= w && pool[k]?.height >= h ? pool[k] : (pool[k] = createCanvas(w, h)));
    const r = softBehind({ x0: 50, y0: 200, x1: 550, y1: 400 }, b, { W, H, scratch, behind: (c, x, y, q) => c.drawImage(film, -x * q, -y * q, W * q, H * q) });
    const o = createCanvas(W, H); const c = o.getContext('2d'); c.drawImage(r.image, 0, 0, r.sw, r.sh, r.x, r.y, r.w, r.h);
    const d = c.getImageData(0, 300, W, 1).data; let t = 0; let m = 0; let v = 0;
    for (let x = 60; x < 540; x++) { const g = d[(x + 1) * 4] - d[x * 4]; t += g; m += g * x; } m /= t; for (let x = 60; x < 540; x++) v += (d[(x + 1) * 4] - d[x * 4]) * (x - m) ** 2;
    const sigma = Math.sqrt(v / t) / b; ok(sigma > 0.75 && sigma < 1.25, `${b} px is ${b} px of blur (${sigma.toFixed(2)})`); near(m, 299, 4, `${b} px: and nothing shifts`);
  }
}

// 3. Two colours.
{
  const film2 = { id: 'v', name: 'V', kind: 'media', transform: { x: 300, y: 300 }, media: { source: 'video', w: 600, h: 600 }, looks: { duotone: 1, duoDark: '#0000FF', duoLight: '#FFFF00' } };
  const p = draw(scene([film2]), 0, { film: true });
  ok(like(p.at(100, 300), [0, 0, 255], 3) && like(p.at(500, 300), [255, 255, 0], 3), 'dark parts one colour, light parts the other');
  const half = draw(scene([{ ...film2, looks: { ...film2.looks, duotone: 0.5 } }]), 0, { film: true }); near(half.at(100, 300)[2], 128, 3, 'half way is half');
  const on = setLook(scene([{ ...film2, looks: undefined }]), 'v', 'duotone', true); ok(findNode(on, 'v').looks.duotone === 1, 'one press puts it on');
}

// 4. Lines.
{
  ok(taperAt(0, 0.5, 0) === 0 && taperAt(0.5, 0.5, 0) === 1 && taperAt(1, 0, 1) === 0 && taperAt(0.3, 0, 0) === 1, 'thin at an end, full in the middle');
  ok(colourAt(['#000000', '#FFFFFF'], 0.5).toUpperCase() === '#808080' && colourAt(['#FF0000'], 0.7) === '#FF0000' && !isShapedLine({ color: '#FFF', width: 3 }), 'colour part of the way; a plain line is left to the canvas');
  const line = (stroke, extra = {}) => scene([shape('l', { type: 'line', x1: -250, y1: 0, x2: 250, y2: 0 }, { stroke: { color: '#FF0000', width: 60, ...stroke }, ...extra })]);
  const tall = (p, x) => { let n = 0; for (let y = 200; y < 400; y++) if (p.at(x, y)[3] > 128) n += 1; return n; };
  const p = draw(line({ taperEnd: 1 }));
  near(tall(p, 60), 59, 3, 'thick where it starts'); near(tall(p, 300), 30, 3, 'half in the middle'); ok(tall(p, 540) < 5, 'a point at the end');
  ok(p.count((r, g, b, a) => a > 60 && a < 245) < 1100, 'its edges are smooth and it has no seams across it');
  const drawn = draw(line({ taperEnd: 1, trimEnd: 0.5 })); ok(tall(drawn, 290) < 5 && tall(drawn, 60) > 50 && tall(drawn, 350) === 0, 'half drawn, the point is at the front');
  const g = draw(line({ gradient: { type: 'linear', along: true, colors: ['#FF0000', '#0000FF'] } }));
  ok(like(g.at(55, 300), [255, 0, 0], 12) && like(g.at(300, 300), [128, 0, 128], 6) && like(g.at(545, 300), [0, 0, 255], 12), 'its colours run along it');
  const ring = { type: 'ellipse', w: 400, h: 400 };
  const across = draw(scene([shape('r', ring, { stroke: { width: 40, color: '#FFFFFF', gradient: { type: 'linear', angle: 0, colors: ['#FF0000', '#0000FF'] } } })]));
  ok(like(across.at(100, 300), [255, 0, 0], 12) && like(across.at(500, 300), [0, 0, 255], 12), 'or lie across the shape');
  const see = draw(line({ gradient: { along: true, colors: ['#FF0000', '#FF0000'] } }, { transform: { opacity: 0.5 } }));
  near(see.at(300, 300)[3], 128, 2, 'half see-through, every bit of it is: nothing is counted twice'); near(see.at(301, 300)[3], see.at(303, 300)[3], 1, 'evenly');
  const slid = draw(scene([shape('r', ring, { stroke: { width: 40, color: '#FF0000', trimEnd: 0.5, trimOffset: 0.75, taperStart: 0.01 } })])); ok(slid.count((r, gg, b, a) => a > 128) > 20000, 'past the end of a ring it goes on round');
  ok(draw(line({ width: 60, taperEnd: 1, trimStart: 0.4, trimEnd: 0.4 })).count((r, gg, b, a) => a > 0) === 0, 'nothing drawn yet is nothing');
}

// 5. Editing.
{
  let s = scene([shape('a', rect(100, 100), { fill: { color: '#00FF00' }, stroke: { color: '#123456', width: 5 } })]);
  s = setGlass(s, 'a', true); ok(findNode(s, 'a').glass.blur === 28 && !findNode(setGlass(s, 'a', false), 'a').glass, 'glass on and off');
  s = setValue(s, 'a', 'glass.blur', 50, 0); ok(findNode(s, 'a').glass.blur === 50, 'and changed');
  s = setLineGradient(s, 'a', true); ok(findNode(s, 'a').stroke.gradient.along && findNode(s, 'a').stroke.gradient.colors[0] === '#123456' && findNode(s, 'a').stroke.width === 5, 'a line gradient starts from its colour');
  ok(findNode(setLineGradient(s, 'a', false), 'a').stroke.color === '#123456' && !findNode(setLineGradient(s, 'a', false), 'a').stroke.gradient, 'and back');
  ok(findNode(setLineGradient(setValue(s, 'a', 'stroke', { color: '#FFFFFF', width: 0 }, 0), 'a', true), 'a').stroke.width === 12, 'with no outline yet, it gets one that can be seen');
  s = setValue(s, 'a', 'stroke.taperEnd', 0.5, 0);
  ok(JSON.stringify(normalizeScene(JSON.parse(JSON.stringify(s)))) === JSON.stringify(normalizeScene(s)) && normalizeScene(s).nodes[0].stroke.taperEnd === 0.5, 'saved and opened, it is the same');
  const c = duplicateNode(s, 'a'); ok(findNode(c.scene, c.id).glass.blur === 50, 'a copy is glass too');
  ok(animatedProps({ ...findNode(s, 'a'), glass: { blur: { k: [{ t: 0, v: 0 }] } } }).some((p) => p.root === 'glass.blur'), 'its keys are on the timeline');
}
console.log(`✓ Colour, glass and lines: ${checks} checks passed`);
