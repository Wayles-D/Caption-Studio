/**
 * 3D IN MOTION STUDIO (V2.9.65) — parts placed in depth and tilted, groups
 * turning in 3D with what is inside them, nearer parts drawn on top, and the
 * camera (push in, glide, orbit, lens), rendered on the export's canvas and
 * measured in pixels. A motion without 3D is drawn exactly as before.
 */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { normalizeScene, drawMotionScene, evaluateScene, sceneMotionSpans } from '../shared/motionStudio/index.js';
import { blurNeeded } from '../shared/motionStudio/motionBlur.js';
import { sceneIs3d, viewFor, planeHomography, affineOf } from '../shared/motionStudio/space3d.js';
import { perspectiveDistance } from '../shared/transform3d.js';
import { addNode, setValue } from '../shared/motionStudio/edit.js';
import { runSceneScript } from '../shared/motionStudio/code.js';

if (typeof globalThis.Path2D !== 'function') globalThis.Path2D = Path2D;
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m} (${a} vs ${b})`);
console.log('--- 3D parts and camera ---');

const W = 600; const H = 600;
const canvas = (w, h) => createCanvas(w, h);
function render(scene, time = 0) {
  const c = createCanvas(W, H); const ctx = c.getContext('2d');
  drawMotionScene(ctx, scene, { width: W, height: H, time, sources: { canvas } });
  return ctx.getImageData(0, 0, W, H).data;
}
/** Box of pixels of a colour (by its strongest channel). */
function box(px, which = 'r') {
  const ch = { r: 0, g: 1, b: 2 }[which];
  let x0 = W, y0 = H, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    const i = (y * W + x) * 4;
    if (px[i + 3] > 128 && px[i + ch] > 150 && px[i + ((ch + 1) % 3)] < 100 && px[i + ((ch + 2) % 3)] < 100) {
      n += 1; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  return { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1, n, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}
/** Height of the coloured run in column x. */
function colHeight(px, x) { let n = 0; for (let y = 0; y < H; y += 1) { const i = (y * W + x) * 4; if (px[i + 3] > 128 && px[i] > 150) n += 1; } return n; }
const sq = (extra = {}, tr = {}) => ({ id: 'sq', kind: 'shape', shape: { type: 'rect', w: 200, h: 200 }, fill: { color: '#FF0000' }, transform: { x: 300, y: 300, ...tr }, ...extra });
const sceneOf = (...nodes) => normalizeScene({ width: W, height: H, nodes });
const f = perspectiveDistance(50, W);

// 1. Without 3D nothing changes, and 3D set to nothing is not 3D.
{
  const flat = sceneOf(sq());
  ok(!sceneIs3d(flat), 'a flat motion is not 3D');
  ok(!sceneIs3d(sceneOf(sq({}, { rotateX: 0, z: 0 }))), 'zero tilt and depth is not 3D');
  ok(sceneIs3d(sceneOf(sq({}, { z: 10 }))), 'any depth is');
  ok(!evaluateScene(flat, 0).resolved.view, 'no view, no 3D work');
  // A 3D scene where this part is untilted at depth 0: drawn exactly as the flat one.
  const a = render(flat);
  const b = render(sceneOf(sq(), { id: 'far', kind: 'shape', shape: { type: 'rect', w: 10, h: 10 }, fill: { color: '#0000FF' }, transform: { x: 20, y: 20, z: 100 } }));
  const ba = box(a); const bb = box(b);
  ok(ba.x0 === bb.x0 && ba.x1 === bb.x1 && ba.y0 === bb.y0 && ba.y1 === bb.y1 && Math.abs(ba.n - bb.n) <= 2, 'at depth 0 in a 3D motion it lands exactly where it did');
  const h = planeHomography([1, 0, 0, 1, 0, 0], viewFor({ width: W, height: H }, null), null, [1, 0, 0, 5, 0, 1, 0, 7, 0, 0, 1, 0, 0, 0, 0, 1]);
  const m = affineOf(h);
  ok(m && Math.abs(m[4] - 5) < 1e-9 && Math.abs(m[5] - 7) < 1e-9 && Math.abs(m[0] - 1) < 1e-9, 'the default camera sees the plane as it is');
}

// 2. Depth: pushed back one camera distance, half the size; brought closer, bigger.
{
  const back = box(render(sceneOf(sq({}, { z: f }))));
  near(back.w, 100, 3, 'one camera distance back: half as wide');
  near(back.cx, 300, 2, 'shrinking toward the middle of the frame');
  const close = box(render(sceneOf(sq({}, { z: -f / 2 }))));
  near(close.w, 400, 4, 'half a camera distance closer: twice as wide');
  const off = box(render(sceneOf(sq({}, { x: 450, z: f }))));
  near(off.cx, 375, 3, 'off-centre parts slide toward the middle as they go back');
}

// 3. Tilts.
{
  const turned = render(sceneOf(sq({}, { rotateY: 60 })));
  const t = box(turned);
  ok(t.w < 140 && t.w > 80, `turned 60° sideways: about half as wide (${t.w})`);
  const left = colHeight(turned, t.x0 + 3); const right = colHeight(turned, t.x1 - 3);
  ok(right < left - 8, `the right side swings away: shorter (${right} vs ${left})`);
  const tipped = render(sceneOf(sq({}, { rotateX: 60 })));
  const tp = box(tipped);
  ok(tp.h < 140, `tipped 60°: about half as tall (${tp.h})`);
  let top = 0; let bottom = 0;
  for (let x = 0; x < W; x += 1) { const it = (( tp.y0 + 2) * W + x) * 4; const ib = ((tp.y1 - 2) * W + x) * 4; if (tipped[it] > 150 && tipped[it + 3] > 128) top += 1; if (tipped[ib] > 150 && tipped[ib + 3] > 128) bottom += 1; }
  ok(top < bottom - 8, `the top tips away: narrower (${top} vs ${bottom})`);
  const flip = box(render(sceneOf(sq({}, { rotateY: 180 }))));
  near(flip.w, 200, 3, 'turned right round it shows again, full width');
  const edge = box(render(sceneOf(sq({}, { rotateX: 89 }))));
  ok(edge.n < 2500, `edge-on it nearly vanishes (${edge.n} px)`);
}

// 4. A group turns in 3D with what is inside it.
{
  const nodes = [
    { id: 'g', kind: 'group', transform: { x: 300, y: 300, rotateY: 180 } },
    { id: 'kid', kind: 'shape', parent: 'g', shape: { type: 'rect', w: 60, h: 60 }, fill: { color: '#FF0000' }, transform: { x: 150, y: 0 } }
  ];
  const k = box(render(sceneOf(...nodes)));
  near(k.cx, 150, 4, 'a part inside a group turned round comes out on the other side');
  const half = box(render(sceneOf({ ...nodes[0], transform: { x: 300, y: 300, rotateY: 60 } }, nodes[1])));
  ok(half.cx > 300 && half.cx < 400 && half.w < 50, `turned 60°: nearer the middle and narrower (${half.cx}, ${half.w})`);
}

// 5. Nearer parts are drawn on top, whatever the list says.
{
  const red = sq({ id: 'red' }, { z: 200 });
  const green = { id: 'green', kind: 'shape', shape: { type: 'rect', w: 200, h: 200 }, fill: { color: '#00FF00' }, transform: { x: 300, y: 300, z: 400 } };
  const px = render(sceneOf(red, green)); // green last in the list, but farther away
  const i = (300 * W + 300) * 4;
  ok(px[i] > 150 && px[i + 1] < 100, 'the nearer red is on top though the green comes later in the list');
  const flat = render(sceneOf(sq({ id: 'red' }), { ...green, transform: { x: 300, y: 300 } }));
  ok(flat[i + 1] > 150 && flat[i] < 100, 'without depth the list order holds');
}

// 6. The camera.
{
  const cam = (tr = {}, extra = {}) => ({ id: 'cam', kind: 'camera', transform: { x: 300, y: 300, ...tr }, ...extra });
  const still = box(render(sceneOf(sq(), cam())));
  near(still.w, 200, 2, 'a camera left as it was changes nothing');
  near(still.cx, 300, 1, 'nor where things are');
  const pushed = box(render(sceneOf(sq(), cam({ z: f / 2 }))));
  near(pushed.w, 400, 4, 'pushed in half way: everything twice the size');
  const glide = box(render(sceneOf(sq(), cam({ x: 400 }))));
  near(glide.cx, 200, 2, 'looking 100 to the right: the part shows 100 to the left');
  // Parallax: a glide moves near parts more than far ones.
  const nearPart = sq({ id: 'n', fill: { color: '#FF0000' } }, { z: -f / 2 });
  const farPart = { id: 'f', kind: 'shape', shape: { type: 'rect', w: 200, h: 200 }, fill: { color: '#0000FF' }, transform: { x: 300, y: 100, z: f } };
  const a = render(sceneOf(farPart, nearPart, cam()));
  const b = render(sceneOf(farPart, nearPart, cam({ x: 350 })));
  const nearShift = box(a, 'r').cx - box(b, 'r').cx; const farShift = box(a, 'b').cx - box(b, 'b').cx;
  ok(nearShift > farShift * 3, `parallax: the near part moves more than the far one (${nearShift} vs ${farShift})`);
  // Orbit: turning round the point it looks at shows the part from the side.
  const orbit = box(render(sceneOf(sq(), cam({ rotateY: 60 }))));
  ok(orbit.w < 140, `orbiting 60° shows it from the side (${orbit.w})`);
  // Lens: wider lens, stronger perspective.
  const wide = render(sceneOf(sq({}, { rotateY: 50 }), cam({}, { camera: { perspective: 100 } })));
  const flatLens = render(sceneOf(sq({}, { rotateY: 50 }), cam({}, { camera: { perspective: 0 } })));
  const diff = (px) => { const b2 = box(px); return colHeight(px, b2.x0 + 3) - colHeight(px, b2.x1 - 3); };
  ok(diff(wide) > diff(flatLens) + 10, `a wide lens shows more perspective (${diff(wide)} vs ${diff(flatLens)})`);
  // A camera off screen (outside its in/out) is not used.
  near(box(render(sceneOf(sq(), cam({ z: f / 2 }, { in: 5 })))).w, 200, 2, 'a camera before its in-point is not looked through');
  // Keyframed camera: moves over time, counts as motion, and blurs parts that are still.
  const moving = sceneOf(sq({ motionBlur: true }), cam({ x: { k: [{ t: 0, v: 300 }, { t: 1, v: 600, e: 'linear' }] } }));
  ok(sceneMotionSpans(moving).some((s) => s.start === 0 && s.end === 1), 'a camera move is sampled densely in the export');
  ok(blurNeeded(moving, 'sq', moving.nodes[0].motionBlur, 0.5), 'a still part blurs while the camera moves past it');
  ok(normalizeScene(moving).nodes[1].camera.perspective === 50, 'the camera keeps its lens');
}

// 7. Edits: a camera part, 3D values set like any other.
{
  let s = sceneOf(sq());
  const added = addNode(s, { kind: 'camera' });
  s = added.scene;
  const camNode = s.nodes.find((n) => n.id === added.id);
  ok(camNode.kind === 'camera' && camNode.name === 'Camera' && camNode.camera.perspective === 50, 'a camera part is added with its lens');
  ok(camNode.transform.x === W / 2 && camNode.transform.y === H / 2, 'looking at the middle');
  s = setValue(s, 'sq', 'transform.rotateY', 45, 0);
  ok(s.nodes[0].transform.rotateY === 45, 'a tilt is set like any value');
  ok(normalizeScene(s).nodes[0].transform.rotateY === 45, 'and kept by the scene');
}

// 8. Text, a picture of the video and effects survive the projection.
{
  const t = render(sceneOf({ id: 't', kind: 'text', text: { content: 'BHYND', size: 120, color: '#FF0000' }, transform: { x: 300, y: 300, rotateY: 40 } }));
  const tb = box(t);
  ok(tb.n > 2000 && tb.w > 150, `tilted text is drawn (${tb.n} px, ${tb.w} wide)`);
  const glow = render(sceneOf(sq({ effects: { glow: 30, glowColor: '#FF0000' } }, { rotateY: 40 })));
  ok(box(glow).w > box(render(sceneOf(sq({}, { rotateY: 40 })))).w, 'its glow goes with it');
  const again = render(sceneOf({ id: 't', kind: 'text', text: { content: 'BHYND', size: 120, color: '#FF0000' }, transform: { x: 300, y: 300, rotateY: 40 } }));
  ok(Buffer.compare(Buffer.from(t), Buffer.from(again)) === 0, 'the same pixels every time');
}

// 9. Scene code: 3D settings and a camera.
{
  const run = await runSceneScript('shape({ name: "Card", rotateY: keys([[0, -90], [1, 0]]), z: 200 }); camera({ z: 100, perspective: 70 });', { width: 1080, height: 1920, duration: 3 });
  ok(run.ok, `the script runs (${run.error || ''})`);
  const s = normalizeScene(run.scene);
  const card = s.nodes.find((n) => n.name === 'Card'); const cam = s.nodes.find((n) => n.kind === 'camera');
  ok(card.transform.z === 200 && card.transform.rotateY.k.length === 2, 'its 3D settings are kept, keys included');
  ok(cam && cam.transform.x === 540 && cam.transform.z === 100 && cam.camera.perspective === 70, 'the camera looks at the middle, pushed in, with its lens');
  const two = await runSceneScript('camera({}); camera({});', { width: 1080, height: 1920, duration: 3 });
  ok(!two.ok && /one camera/.test(two.error), 'a second camera gets a plain message');
}

// On a tilted card (V2.9.151): what lies on it keeps the list's order, lifted parts are over it, and a screen crops what is on it.
{
  const rect = (id, w, h, x, y, color, more = {}) => ({ id, kind: 'shape', parent: 'card', shape: { type: 'rect', w, h, r: 0 }, fill: { color }, ...more, transform: { x, y, ...(more.transform || {}) } });
  const card = (rotateX, rotateY, nodes) => normalizeScene({ width: W, height: H, nodes: [{ id: 'card', kind: 'group', transform: { x: 300, y: 300, rotateX, rotateY } }, ...nodes] });
  const count = (s, c) => box(render(s), c).n;
  for (const tilt of [[50, 0], [-50, 0], [0, 50], [0, -50], [35, 30]]) for (const [x, y] of [[0, 120], [0, -120], [120, 0], [-120, 0]]) {
    ok(count(card(...tilt, [rect('board', 400, 400, 0, 0, '#0000FF'), rect('dot', 60, 60, x, y, '#FF0000')]), 'r') > 700, `a part low or high on a card tilted ${tilt} is not hidden by it (${x}, ${y})`);
    ok(count(card(...tilt, [rect('dot', 60, 60, x, y, '#FF0000', { transform: { z: -20 } }), rect('board', 400, 400, 0, 0, '#0000FF')]), 'r') > 700, 'lifted off it: over it, wherever it is listed');
    ok(count(card(...tilt, [rect('board', 400, 400, 0, 0, '#0000FF'), rect('dot', 60, 60, x, y, '#FF0000', { transform: { z: 20 } })]), 'r') === 0, 'pushed behind it: under it');
  }
  const screen = (on) => card(20, 35, [{ ...rect('screen', 200, 300, 0, 0, '#0000FF'), mask: on }, { id: 'wide', kind: 'shape', parent: 'screen', shape: { type: 'rect', w: 500, h: 100, r: 0 }, fill: { color: '#FF0000' }, transform: { x: 0, y: 0 } }]);
  const open = box(render(screen(false)), 'r'); const cut = box(render(screen(true)), 'r'); const edge = box(render(card(20, 35, [rect('screen', 200, 300, 0, 0, '#0000FF')])), 'b');
  ok(open.w > cut.w * 1.8 && cut.x0 >= edge.x0 - 1 && cut.x1 <= edge.x1 + 1 && cut.n > 2000, 'what is on a turned screen stays inside it');
  // Turned right round on a tilted table, its edge is as straight as before.
  const wedge = (rotation) => card(20, 0, [{ id: 'w', kind: 'shape', parent: 'card', shape: { type: 'path', d: 'M-150,-150 L150,-150 L-150,150 Z' }, fill: { color: '#FF0000' }, stroke: { color: '#FF0000', width: 2 }, transform: { x: 0, y: 0, rotation } }]);
  for (const turn of [0, 90, 180, 258]) {
    const px = render(wedge(turn)); const wide = []; for (let y = 0; y < H; y += 1) { let n = 0; for (let x = 0; x < W; x += 1) if (px[(y * W + x) * 4 + 3] > 128) n += 1; if (n > 12) wide.push(n); }
    ok(wide.length > 150 && Math.max(...wide.slice(6, -6).map((n, i) => Math.abs(n - wide[i + 5]))) <= 5, `a slanted edge turned ${turn} has no steps in it`);
  }
}

console.log(`All ${checks} 3D checks passed.`);
