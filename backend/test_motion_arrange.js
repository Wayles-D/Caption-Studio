/**
 * SEVERAL PARTS, PIECES AND CURVES (V2.9.118): lining up, spacing, grouping,
 * pieces put down in another frame, the ready-made ones, the pointer's click,
 * picking on the frame, snapping, and the speed graph.
 */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { normalizeScene, evaluateScene } from '../shared/motionStudio/scene.js';
import { drawMotionScene } from '../shared/motionStudio/render.js';
import { keys } from '../shared/motionStudio/props.js';
import { findNode, addNode, setFlow, nodeFrame, valueAt } from '../shared/motionStudio/edit.js';
import * as A from '../shared/motionStudio/arrange.js';
import * as P from '../shared/motionStudio/pieces.js';
import * as G from '../shared/motionStudio/graph.js';
import { applyEasing, bezierNear, BEZIER_EQUIVALENTS, resolveEasing } from '../shared/motion/easing.js';

globalThis.Path2D ??= Path2D;
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, e, m) => ok(Math.abs(a - b) <= e, `${m} (${a} vs ${b})`);
const rect = (id, x, y, w, h, extra = {}) => ({ id, name: id, kind: 'shape', transform: { x, y, ...extra.transform }, shape: { type: 'rect', w, h }, fill: { color: '#FF0000' }, ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== 'transform')) });
const scene = (nodes) => normalizeScene({ width: 1000, height: 1000, nodes });
const B = (s, id, t = 0) => A.boxOnFrame(s, id, t);
const same = (s1, s2, ids, t, m) => ids.forEach((id) => { const a = B(s1, id, t); const b = B(s2, id, t); ['x', 'y', 'w', 'h'].forEach((k) => near(a[k], b[k], 0.6, `${m}: ${id}.${k}`)); });

// 1. Lining up and spacing.
{
  const s = scene([rect('a', 200, 200, 100, 100), rect('b', 500, 300, 200, 50), rect('c', 800, 700, 50, 50)]);
  const L = A.alignParts(s, ['a', 'b', 'c'], 'left'); ok(['a', 'b', 'c'].every((id) => Math.abs(B(L, id).x - 150) < 0.01), 'left edges on one line'); near(B(L, 'b').y, 275, 0.01, 'and nothing moves up or down');
  ok(A.alignParts(s, ['a', 'b'], 'right') !== s && Math.abs(B(A.alignParts(s, ['a', 'b'], 'right'), 'a').x - 500) < 0.01, 'right edges');
  const m = A.alignParts(s, ['a', 'b', 'c'], 'middle'); const mids = ['a', 'b', 'c'].map((id) => B(m, id).y + B(m, id).h / 2); ok(Math.max(...mids) - Math.min(...mids) < 0.01, 'middles');
  near(B(A.alignParts(s, ['a'], 'center'), 'a').x, 450, 0.01, 'one alone goes to the frame'); near(B(A.alignParts(s, ['a', 'b'], 'bottom', 0, { to: 'frame' }), 'b').y, 950, 0.01, 'or several, when asked');
  const e = A.spaceParts(s, ['a', 'b', 'c'], 'x'); const g1 = B(e, 'b').x - B(e, 'a').x - 100; const g2 = B(e, 'c').x - B(e, 'b').x - 200; near(g1, g2, 0.01, 'the same space between'); ok(B(e, 'a').x === 150 && B(e, 'c').x === 775, 'the ends stay');
  const f = A.spaceParts(s, ['c', 'a', 'b'], 'x', { gap: 30 }); near(B(f, 'b').x, 280, 0.01, 'exactly 30 apart'); near(B(f, 'c').x, 510, 0.01, 'one after another');
  ok(A.spaceParts(s, ['a', 'b'], 'x') === s && JSON.stringify(A.spaceBetween(A.spaceParts(m, ['a', 'b', 'c'], 'x', { gap: 30 }), ['a', 'b', 'c'])) === '{"axis":"x","gap":30}' && A.spaceBetween(s, ['a']) === null, 'two alone have nothing to share; the space is read back');
  // A part that slides in still slides in, to its new place.
  const slides = scene([rect('a', 0, 200, 100, 100, { transform: { x: keys([[0, -200], [1, 200]]) } }), rect('b', 600, 400, 100, 100)]);
  const n = findNode(A.alignParts(slides, ['a', 'b'], 'right', 1), 'a'); ok(n.transform.x.k.length === 2 && n.transform.x.k[0].v === 200 && n.transform.x.k[1].v === 600, 'its whole movement goes along, no new key');
  // Inside a turned, grown parent: on the frame it still lands right.
  const deep = scene([{ id: 'g', kind: 'group', transform: { x: 300, y: 300, rotation: 30, scale: 2 } }, rect('k', 20, 40, 50, 50, { parent: 'g' }), rect('z', 700, 700, 100, 100)]);
  near(B(A.alignParts(deep, ['k', 'z'], 'bottom'), 'k').y + B(deep, 'k').h, 750, 0.05, 'inside a turned group'); ok(A.topParts(deep, ['k', 'g', 'z']).join() === 'g,z', 'what is inside a picked one goes with it');
  const row = setFlow(scene([{ id: 'g', kind: 'group', transform: { x: 500, y: 500 } }, rect('k', -100, 0, 50, 50, { parent: 'g' }), rect('l', 100, 0, 50, 50, { parent: 'g' })]), 'g', { dir: 'row' }); ok(A.alignParts(row, ['k', 'l'], 'left') === row, 'a row keeps its own order');
}

// 2. Groups: in and out, nothing on the frame moves, at any moment.
{
  const s = scene([rect('a', 200, 200, 100, 100, { transform: { rotation: 20 } }), rect('mid', 400, 400, 10, 10), rect('b', 0, 300, 80, 80, { transform: { x: keys([[0, 100], [2, 700]]), scale: 1.5 } }), rect('top', 900, 900, 10, 10)]);
  const { scene: g, id } = A.groupParts(s, ['a', 'b']);
  [0, 1, 2].forEach((t) => same(s, g, ['a', 'b'], t, `grouped at ${t}`)); ok(g.nodes.map((n) => n.id).join() === `mid,${id},a,b,top`, 'the group stands where the front-most one stood');
  near(nodeFrame(g, id, 0).box.w, B(g, id).w, 0.1, 'its frame is round all that is in it');
  const back = A.ungroupPart(g, id); [0, 1, 2].forEach((t) => same(s, back.scene, ['a', 'b'], t, `taken apart at ${t}`)); ok(!findNode(back.scene, id) && back.ids.join() === 'a,b', 'the group is gone');
  const turned = { ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, transform: { ...n.transform, rotation: 40, scale: 0.7, opacity: 0.5 } } : n)) };
  const flat = A.ungroupPart(turned, id).scene; [0, 2].forEach((t) => same(turned, flat, ['a', 'b'], t, `a turned one at ${t}`)); near(valueAt(findNode(flat, 'a'), 'transform.opacity', 0), 0.5, 0.001, 'its fade stays');
  const mixed = scene([{ id: 'g', kind: 'group', transform: { x: 100, y: 50, scale: 1 } }, rect('k', 50, 50, 40, 40, { parent: 'g' }), rect('z', 600, 600, 40, 40)]); same(mixed, A.groupParts(mixed, ['k', 'z']).scene, ['k', 'z'], 0, 'from different places');
  const row = setFlow(scene([{ id: 'g', kind: 'group', transform: { x: 500, y: 500 } }, ...[1, 2, 3].map((i) => rect(`k${i}`, i * 100, 0, 50 * i, 50, { parent: 'g' }))]), 'g', { dir: 'row', gap: 10 });
  same(row, A.groupParts(row, ['k1', 'k2']).scene, ['k1', 'k2', 'k3'], 0, 'part of a row'); same(row, A.ungroupPart(row, 'g').scene, ['k1', 'k2', 'k3'], 0, 'a row taken apart');
  const d = A.duplicateParts(s, ['a', 'b']); ok(d.ids.length === 2 && d.scene.nodes.length === 6 && A.removeParts(d.scene, d.ids).nodes.length === 4, 'copied and removed together');
  const an = A.animateParts(s, ['top', 'a', 'mid'], 'pop-in', { t: 0, length: 5, apart: 0.2 }); ok([['a', 0], ['mid', 0.2], ['top', 0.4]].every(([k, t]) => Math.abs(findNode(an, k).transform.scale.k[0].t - t) < 1e-6), 'one animation, a moment apart, left to right');
  const moved = A.dragParts(s, ['a', 'mid'].map((k) => ({ id: k, x: findNode(s, k).transform.x, y: findNode(s, k).transform.y, parentWorld: [1, 0, 0, 1, 0, 0] })), 30, -10, 0); ok(findNode(moved, 'a').transform.x === 230 && findNode(moved, 'mid').transform.y === 390, 'dragged together');
}

// 3. Picking on the frame, and what a drag catches on.
{
  const s = scene([rect('back', 500, 500, 600, 600), { id: 'g', kind: 'group', transform: { x: 500, y: 500 } }, rect('k', 0, 0, 100, 100, { parent: 'g', transform: { rotation: 45 } }), rect('gone', 500, 500, 900, 900, { transform: { opacity: 0 } })]);
  ok(A.partAt(s, 500, 500, 0).chain.join() === 'g,k' && A.partAt(s, 545, 545, 0).id === 'back' && A.partAt(s, 50, 50, 0) === null, 'the front-most one there, by its real outline box; not one that cannot be seen');
  ok(A.partsIn(s, { x: 0, y: 0, w: 210, h: 210 }, 0).join() === 'back,gone' && A.partsIn(s, { x: 0, y: 0, w: 20, h: 20 }, 0).length === 0, 'a box dragged over parts');
  const snap = A.snapBox({ x: 446, y: 100, w: 100, h: 50 }, [{ x: 700, y: 103, w: 10, h: 10 }], { x: 0, y: 0, w: 1000, h: 1000 }, 6); ok(snap.dx === 4 && snap.dy === 3 && snap.lines.length === 2, 'catches the middle of the frame and another part\'s edge'); ok(A.snapBox({ x: 420, y: 80, w: 100, h: 50 }, [], { x: 0, y: 0, w: 1000, h: 1000 }, 6).lines.length === 0, 'and nothing far away');
}

// 4. Pieces.
{
  const s = scene([rect('a', 200, 200, 100, 100, { transform: { scale: keys([[1, 0], [1.5, 1]]) } }), { id: 't', name: 'Words', kind: 'text', in: 2, transform: { x: 300, y: 260 }, text: { content: 'Hello', size: 40 }, textAnim: { in: { style: 'rise', start: 2 } } }]);
  const p = P.takePiece(s, ['a', 't'], 3); ok(p.nodes.filter((n) => !n.parent).length === 1 && P.startOfNode(p.nodes.find((n) => n.id === 'a')) === 0, 'several become one, starting at nothing');
  const wide = normalizeScene({ width: 2000, height: 4000, nodes: [rect('a', 1, 1, 1, 1)] }); const r = P.addPiece(wide, p, { t: 5 });
  const box = B(r.scene, r.id, 10); near(box.x + box.w / 2, 1000, 1, 'put down in the middle'); near(box.w, B(A.groupParts(s, ['a', 't'], 3).scene, 'group', 3).w * 2, 2, 'at the size that suits the frame');
  const mine = r.scene.nodes.filter((n) => n.id !== 'a'); near(Math.min(...mine.map(P.startOfNode)), 5, 1e-6, 'its animation starts at the playhead'); ok(mine.find((n) => n.kind === 'text').textAnim.in.start === 6, 'and keeps its own timing'); ok(new Set(r.scene.nodes.map((n) => n.id)).size === r.scene.nodes.length, 'no two parts share a name inside');
  ok(P.readPiece({ nodes: [] }) === null && P.readPiece(null) === null && P.readPiece({ w: 100, h: 100, nodes: [rect('a', 0, 0, 1, 1), rect('b', 0, 0, 1, 1)] }) === null && P.addPiece(s, null).scene === s, 'a damaged one is left out');
  const drawn = scene([{ ...rect('way', 500, 500, 10, 10), drawnFor: 'a', visible: false }, rect('a', 0, 0, 50, 50, { follow: { target: 'way', progress: 0.5 } }), rect('m', 1, 1, 1, 1)]); const dp = P.takePiece(drawn, ['a']); ok(dp.nodes.length === 3 && dp.nodes.find((n) => n.id === 'a').follow.target === 'way', 'a path drawn for a part comes with it');
  const alone = P.takePiece(scene([rect('w', 1, 1, 1, 1), rect('a', 0, 0, 50, 50, { matte: 'w' })]), ['a']); ok(!alone.nodes[0].matte && alone.nodes.length === 1, 'what it did not bring is let go');
}

// 5. The ready-made ones: whole, drawn, their own size, on any frame.
{
  const shot = (s, t) => { const c = createCanvas(s.width / 4, s.height / 4); drawMotionScene(c.getContext('2d'), s, { width: c.width, height: c.height, time: t, sources: { canvas: (w, h) => createCanvas(w, h) } }); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 100) n += 1; return n; };
  for (const b of P.BLOCKS) for (const [w, h] of [[1080, 1920], [1920, 1080]]) {
    const r = P.addPiece(normalizeScene({ width: w, height: h, nodes: [] }), b, { t: 1 }); const s = normalizeScene(r.scene);
    ok(r.id && s.nodes.length === b.nodes.length && JSON.stringify(s) === JSON.stringify(r.scene), `${b.id}: whole and clean`); ok(shot(s, 4) > 100, `${b.id}: drawn`);
    const box = B(s, r.id, 4); ok(box.x > -1 && box.y > (b.id === 'phone' ? -100 : -1) && box.x + box.w < w + 1, `${b.id}: on the frame at ${w}×${h}`);
  }
  const one = P.addPiece(normalizeScene({ width: 1080, height: 1920, nodes: [] }), P.blockOf('bubble')); const before = B(one.scene, one.id).w;
  const long = { ...one.scene, nodes: one.scene.nodes.map((n) => (n.kind === 'text' ? { ...n, text: { ...n.text, content: 'On my way right now, wait for me' } } : n)) }; ok(B(long, one.id).w > before * 1.6, 'a bubble grows with its message');
  // The pointer goes there and presses.
  let s = P.addPiece(normalizeScene({ width: 1080, height: 1920, nodes: [] }), P.blockOf('button')).scene; const btn = s.nodes[0].id;
  const c = P.addPiece(s, P.blockOf('cursor'), { x: 900, y: 1700 }); ok(findNode(c.scene, c.id).block === 'pointer', 'the pointer knows what it is');
  s = A.clickOn(c.scene, c.id, btn, 1, { length: 5 }); const tip = nodeFrame(s, c.id, 1.7).origin; const b = B(s, btn, 1.7);
  ok(tip[0] > b.x && tip[0] < b.x + b.w && tip[1] > b.y && tip[1] < b.y + b.h, 'its tip is on the button'); ok(valueAt(findNode(s, btn), 'transform.scale', 1.8) < 0.95 && Math.abs(valueAt(findNode(s, btn), 'transform.scale', 2.2) - 1) < 1e-6, 'the button dips and comes back'); near(nodeFrame(s, c.id, 1).origin[0], nodeFrame(c.scene, c.id, 0).origin[0], 0.5, 'from where it was'); ok(A.clickOn(s, c.id, c.id, 1) === s, 'never itself');
}

// 6. The speed graph.
{
  const s = scene([rect('a', 0, 0, 10, 10, { transform: { x: keys([[0, 100], [1, 300, 'cubic-in-out'], [2, 300], [3, 0, 'spring']]) }, fill: { color: keys([[0, '#000000'], [1, '#FFFFFF']]) } })]);
  const node = findNode(s, 'a'); const g = G.graphOf(node, 'transform.x'); ok(g.numeric && g.points.length === 4 && !G.graphOf(node, 'fill.color').numeric && G.graphOf(node, 'transform.y') === null, 'numbers as themselves, colours as steps');
  const h = G.segmentHandles(g.points[0], g.points[1]); near(h[0].t, 0.65, 1e-6, 'its handles are where its curve has them'); ok(G.segmentHandles(g.points[1], g.points[2]) === null && G.segmentHandles(g.points[2], g.points[3]) === null, 'none where nothing changes, or on a spring');
  const spec = G.pulledCurve(g.points[0], g.points[1], 0, 0.9, 100); const p = G.setCurve(s, 'a', 'transform.x', 1, spec); ok(/^cubic-bezier\(0\.9, 0, /.test(findNode(p, 'a').transform.x.k[1].e) && valueAt(findNode(p, 'a'), 'transform.x', 0.5) < 200, 'pulled along: it starts slower');
  ok(/^cubic-bezier\(1, 2, /.test(G.pulledCurve(g.points[0], g.points[1], 0, 9, 9999)), 'held to a sensible pull');
  const m = G.moveGraphKey(s, node, 'transform.x', 1, { t: 5, v: 420 }); ok(m.t < 2 && m.t > 1.9 && findNode(m.scene, 'a').transform.x.k.length === 4 && valueAt(findNode(m.scene, 'a'), 'transform.x', m.t) === 420, 'a key moves both ways but not past its neighbour');
  const [lo, hi] = G.graphRange([g]); ok(lo < 0 && hi > 300, 'there is room for all of it');
  Object.entries(BEZIER_EQUIVALENTS).forEach(([name, b]) => { const fn = resolveEasing(name); const spec2 = `cubic-bezier(${b.join(', ')})`; let far = 0; for (let i = 0; i <= 20; i++) far = Math.max(far, Math.abs(fn(i / 20) - applyEasing(i / 20, spec2))); ok(far < 0.07, `${name}: its twin is close (${far.toFixed(3)})`); }); ok(bezierNear('spring') === null && bezierNear('linear').join() === '0,0,1,1', 'springs have no handles');
}
void evaluateScene; void addNode;
console.log(`✓ Several parts, pieces and curves: ${checks} checks passed`);
