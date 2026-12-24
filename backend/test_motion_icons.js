/**
 * ICONS, DRAWINGS AND THE POINTER-AND-WINDOW PIECE (V2.9.66) — icons from the
 * library as Motion Studio parts (outlines, centred, any size), every SVG
 * command read correctly, changing a part's shape to and from an outline-only
 * shape, a shape drawn by hand, and the ready-made "Pointer clicks in a
 * window", rendered on the export's canvas and measured in pixels.
 */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { normalizeScene, drawMotionScene, evaluateScene } from '../shared/motionStudio/index.js';
import { absolutePath, pathData, boundsOfD, isClosedSpec } from '../shared/motionStudio/paths.js';
import { interpolateValue } from '../shared/motionStudio/props.js';
import { addNode, setShapeType, turnNodeInto, addDrawnShape, partSize, findNode, valueAt, iconStroke } from '../shared/motionStudio/edit.js';
import { runSceneScript } from '../shared/motionStudio/code.js';
import { MOTION_RECIPES, createMotionLayer, motionLayerScene } from '../shared/motionLayer.js';

if (typeof globalThis.Path2D !== 'function') globalThis.Path2D = Path2D;
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m} (${a} vs ${b})`);
console.log('--- Icons, drawings and the pointer-and-window piece ---');

const W = 600; const H = 600;
function render(scene, time = 0, size = [W, H]) {
  const c = createCanvas(size[0], size[1]); const ctx = c.getContext('2d');
  drawMotionScene(ctx, scene, { width: size[0], height: size[1], time, sources: { canvas: (a, b) => createCanvas(a, b) } });
  return { px: ctx.getImageData(0, 0, size[0], size[1]).data, w: size[0], h: size[1] };
}
function box({ px, w, h }, test = (r, g, b, a) => a > 40) {
  let x0 = w; let y0 = h; let x1 = -1; let y1 = -1; let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (test(px[i], px[i + 1], px[i + 2], px[i + 3])) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  return { n, x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}
const pixel = ({ px, w }, x, y) => { const i = (Math.round(y) * w + Math.round(x)) * 4; return [px[i], px[i + 1], px[i + 2], px[i + 3]]; };

// 1. Every SVG command, relative ones too, ends up absolute M / L / C / Z.
{
  const sq = boundsOfD(absolutePath('m10 10h20v20h-20z'));
  ok(sq.x === 10 && sq.y === 10 && sq.w === 20 && sq.h === 20, 'relative m, h, v and z');
  const moved = boundsOfD(absolutePath('M0 0H10V10H0Z', 2, 5, -5));
  ok(moved.x === 5 && moved.y === -5 && moved.w === 20 && moved.h === 20, 'scaled and moved');
  const out = absolutePath('M0 0l10 0 0 10');
  ok(/^M[^a-z]*$/.test(out) && (out.match(/L/g) || []).length === 2, `implicit repeats of l become L (${out})`);
  const arc = boundsOfD(absolutePath('M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z'));
  near(arc.w, 20, 0.6, 'an arc circle is 20 wide'); near(arc.h, 20, 0.6, 'and 20 tall');
  ok(!/[AaQqSsTtHhVv]/.test(absolutePath('M0 0Q5 10 10 0T20 0S30 10 40 0A5 5 0 0 1 50 0')), 'Q, T, S and A all become curves');
  const smooth = boundsOfD(absolutePath('M0 0C0 10 10 10 10 0S20 -10 20 0'));
  ok(smooth.y < -4 && smooth.y + smooth.h > 4, 'S mirrors the last control point');
  ok(absolutePath('') === '' && absolutePath('M') === '', 'nothing in, nothing out');
}

// 2. Icons: outlines from the library, centred on the part, at any size.
{
  const heart = boundsOfD(pathData({ type: 'icon', name: 'Heart', size: 240 }));
  near(heart.x + heart.w / 2, 0, 3, 'the heart is centred across'); near(heart.y + heart.h / 2, 0, 3, 'and down');
  ok(heart.w > 180 && heart.w <= 240, `it fills its size (${heart.w})`);
  const small = boundsOfD(pathData({ type: 'icon', name: 'Heart', size: 24 }));
  near(small.w * 10, heart.w, 2, 'size scales it');
  ok(pathData({ type: 'icon', name: 'NoSuchIcon', size: 100 }) === '' || boundsOfD(pathData({ type: 'icon', name: 'NoSuchIcon', size: 100 })) != null, 'an unknown icon does not throw');
  ok(!isClosedSpec({ type: 'icon', name: 'Heart', size: 100 }), 'an icon is an outline, not a fill');
  const scene = normalizeScene({ width: W, height: H, nodes: [{ id: 'i', kind: 'shape', transform: { x: 300, y: 300 }, shape: { type: 'icon', name: 'Rocket', size: 300 }, stroke: { color: '#FF0000', width: 20 } }] });
  const b = box(render(scene), (r, g, bl, a) => a > 100 && r > 200 && g < 60);
  ok(b.n > 3000, `the rocket is drawn in its outline colour (${b.n} px)`);
  near(b.cx, 300, 30, 'about the part\'s middle'); ok(b.w > 200 && b.w < 340, `about its size (${b.w})`);
  const thin = box(render(normalizeScene({ ...scene, nodes: [{ ...scene.nodes[0], stroke: { color: '#FF0000', width: 4 } }] })), (r, g, bl, a) => a > 100 && r > 200);
  ok(thin.n < b.n * 0.5, 'the outline width is its thickness');
  const drawn = box(render(normalizeScene({ ...scene, nodes: [{ ...scene.nodes[0], stroke: { color: '#FF0000', width: 20, trimEnd: 0.3 } }] })), (r, g, bl, a) => a > 100 && r > 200);
  ok(drawn.n < b.n * 0.6 && drawn.n > 0, 'Drawn to draws only part of it (draw-on)');
}

// 3. Adding an icon part, and changing shapes to and from outline-only ones.
{
  const base = { width: 1080, height: 1920, nodes: [] };
  const { scene, id } = addNode(base, { kind: 'shape', shapeType: 'icon', icon: 'MousePointer2' });
  const nd = findNode(scene, id);
  ok(nd.shape.type === 'icon' && nd.shape.name === 'MousePointer2', 'Add › Icon makes the icon asked for');
  ok(nd.name === 'Mouse Pointer2' || /Mouse/.test(nd.name), `named in words (${nd.name})`);
  ok(!nd.fill && nd.stroke && nd.stroke.width === iconStroke(nd.shape.size), 'an outline, as thick as the library draws it, with no fill');
  ok(partSize(nd).w === nd.shape.size, 'its size is its icon size');
  const plain = addNode(base, { kind: 'shape', shapeType: 'icon' });
  ok(findNode(plain.scene, plain.id).shape.name === 'Heart', 'without a name it starts as a heart');

  const circle = addNode(base, { kind: 'shape', shapeType: 'ellipse', colour: '#00FF00' });
  const asIcon = findNode(setShapeType(circle.scene, circle.id, 'icon'), circle.id);
  ok(asIcon.shape.type === 'icon' && !asIcon.fill && asIcon.stroke.color === '#00FF00', 'a circle made an icon keeps its colour as the outline');
  const back = findNode(setShapeType(setShapeType(circle.scene, circle.id, 'icon'), circle.id, 'star'), circle.id);
  ok(back.shape.type === 'star' && back.fill?.color === '#00FF00', 'and back to a filled shape, still visible');
  const letter = findNode(setShapeType(setShapeType(circle.scene, circle.id, 'icon'), circle.id, 'glyph'), circle.id);
  ok(letter.shape.type === 'glyph' && letter.fill, 'an icon made a letter is filled');
  const rect = findNode(setShapeType(circle.scene, circle.id, 'rect'), circle.id);
  ok(rect.shape.type === 'rect' && rect.fill.color === '#00FF00', 'a filled shape to another keeps its fill');
  const turned = findNode(turnNodeInto(addNode(base, { kind: 'text' }).scene, 'text', 'shape:icon'), 'text');
  ok(turned.kind === 'shape' && turned.shape.type === 'icon' && turned.stroke, 'Turn into › Icon works from text');
}

// 4. Icons in between keys: the same icon grows; two icons morph.
{
  const a = { type: 'icon', name: 'Heart', size: 100 };
  const grown = interpolateValue(a, { ...a, size: 200 }, 0.5);
  ok(grown.type === 'icon' && grown.size === 150, 'the same icon changes size smoothly');
  let morphed = false;
  interpolateValue(a, { type: 'icon', name: 'Star', size: 100 }, 0.5, () => { morphed = true; return { type: 'svg', d: 'M0 0' }; });
  ok(morphed, 'two different icons morph');
  const scene = normalizeScene({ width: W, height: H, nodes: [{ id: 'm', kind: 'shape', transform: { x: 300, y: 300 }, shape: { k: [{ t: 0, v: a }, { t: 1, v: { type: 'icon', name: 'Star', size: 100 } }] }, stroke: { color: '#FFFFFF', width: 8 } }] });
  ok(evaluateScene(scene, 0.5).resolved.get('m').d.length > 10, 'the morph has an outline half-way');
}

// 5. A shape drawn by hand: a visible outline part, centred where it was drawn.
{
  const { scene, id } = addDrawnShape({ width: W, height: H, nodes: [] }, 'M100,100 L300,100 L300,200', { colour: '#00FFFF' });
  const nd = findNode(scene, id);
  ok(nd && nd.visible !== false && nd.stroke.color === '#00FFFF' && !nd.fill, 'a visible outline part');
  ok(nd.transform.x === 200 && nd.transform.y === 150, 'its middle is the drawing\'s middle');
  const b = boundsOfD(nd.shape.d);
  near(b.x, -100, 0.01, 'its outline is drawn round that middle'); near(b.y, -50, 0.01, 'down too');
  const drawn = box(render(normalizeScene(scene)), (r, g, bl, a) => a > 100 && g > 200 && bl > 200 && r < 60);
  near(drawn.x0, 100, 8, 'it shows where it was drawn'); near(drawn.x1, 300, 8, 'to its end');
  ok(addDrawnShape({ width: W, height: H, nodes: [] }, '').id === null, 'nothing drawn, nothing added');
}

// 6. The ready-made: a window, items, a pointer that clicks each in turn.
{
  const def = MOTION_RECIPES.clicks;
  ok(def && def.duration === 5 && def.fields.length === 4, 'it is in the gallery with four settings');
  const params = def.normalize({ items: ' Bold ,Glow,, Pop , Neon, Extra, Six' }, def.defaults);
  const layer = createMotionLayer({ recipe: 'clicks', params });
  const scene = motionLayerScene(layer, { canvasWidth: 1080, canvasHeight: 1920 });
  const items = scene.nodes.filter((n) => /^item-\d+$/.test(n.id));
  ok(items.length === 5, `empty items are skipped and at most five are kept (${items.length})`);
  ok(scene.nodes.find((n) => n.id === 'item-1-label').text.content === 'Bold', 'labels are trimmed');
  ok(scene.nodes.filter((n) => /tick$/.test(n.id)).every((n) => n.shape.type === 'icon' && n.shape.name === 'Check'), 'each item has a tick icon');
  const pointer = scene.nodes.find((n) => n.id === 'pointer');
  ok(pointer.shape.type === 'svg' && /Z$/.test(pointer.shape.d) && pointer.fill && pointer.stroke, 'the pointer is a filled arrow with an outline');
  ok(scene.nodes.at(-1).id === 'pointer', 'drawn on top of everything');

  const simple = motionLayerScene(createMotionLayer({ recipe: 'clicks', params: def.normalize({}, def.defaults) }), { canvasWidth: 1080, canvasHeight: 1920 });
  const size = [540, 960];
  const s = normalizeScene({ ...simple, nodes: simple.nodes });
  // The scene is 1080 wide; draw it at half size.
  const at = (t) => render(s, t, size);
  const accent = (r, g, b) => Math.abs(r - 0x7C) < 20 && Math.abs(g - 0x5C) < 20 && b > 220;
  const itemCentre = (i) => { const n = s.nodes.find((x) => x.id === `item-${i}`); return [(540 + n.transform.x) / 2, (960 + n.transform.y) / 2]; };
  const lit = (frame, i) => { const [x, y] = itemCentre(i); const [r, g, b] = pixel(frame, x + 60, y); return accent(r, g, b); };
  const f0 = at(1.0);
  ok([1, 2, 3, 4].every((i) => !lit(f0, i)), 'before the first click nothing is lit');
  const f1 = at(1.5);
  ok(lit(f1, 1) && !lit(f1, 2), 'the first click lights the first item');
  const f2 = at(2.3);
  ok(!lit(f2, 1) && lit(f2, 2), 'the next click moves the light to the next item');
  const end = at(4.9);
  ok(lit(end, 4) && !lit(end, 1), 'the last item stays lit at the end');
  // The pointer is where it clicks at each click.
  const ev = (t) => evaluateScene(s, t).resolved.get('pointer');
  const tipAt = (t) => { const m = ev(t).world; return [m[4], m[5]]; };
  const [x1, y1] = tipAt(1.2);
  const item1 = s.nodes.find((n) => n.id === 'item-1');
  near(y1, 960 + item1.transform.y, item1.shape.h * 0.3, 'at the first click the pointer is on the first item');
  ok(tipAt(0)[0] > x1, 'it comes in from the right');
  const press = s.nodes.find((n) => n.id === 'pointer').transform.scale.k;
  ok(press.some((k) => k.v < 0.9), 'it presses down at each click');
  const before = box(at(0.05), (r, g, b, a) => a > 200);
  const shown = box(at(1.0), (r, g, b, a) => a > 200);
  ok(before.n < shown.n * 0.5, 'the window pops in');
  const land = motionLayerScene(createMotionLayer({ recipe: 'clicks', params: def.normalize({}, def.defaults) }), { canvasWidth: 1920, canvasHeight: 1080 });
  const body = land.nodes.find((n) => n.id === 'window-body');
  ok(body.shape.h < land.height * 0.95, 'on a wide video the window fits the height');
  const light = def.normalize({ windowColor: '#F4F4F6' }, def.defaults);
  const ls = motionLayerScene(createMotionLayer({ recipe: 'clicks', params: light }), { canvasWidth: 1080, canvasHeight: 1920 });
  ok(ls.nodes.find((n) => n.id === 'item-1-label').text.color === '#111318', 'a light window gets dark words');
}

// 7. Scene code: icon("Name", size).
{
  const run = await runSceneScript('shape({ name: "Cart", shape: icon("ShoppingCart", 160), stroke: { color: "#FFFFFF", width: 12 } });', { width: 1080, height: 1920, duration: 3 });
  ok(run.ok, `the script runs (${run.error || ''})`);
  const cart = normalizeScene(run.scene).nodes.find((n) => n.name === 'Cart');
  ok(cart.shape.type === 'icon' && cart.shape.name === 'ShoppingCart' && cart.shape.size === 160, 'icon() makes an icon part');
}

console.log(`All ${checks} icon checks passed.`);
