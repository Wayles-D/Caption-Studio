/**
 * TEXT THAT KNOWS ITS SIZE (V2.9.116): word styles, gradients, markers,
 * curves, words along a shape, lines that grow, boxes that fit their words,
 * rows and columns — the sums, and what is really drawn (napi canvas).
 */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { normalizeScene, evaluateScene, sceneMotionSpans } from '../shared/motionStudio/scene.js';
import { drawMotionScene } from '../shared/motionStudio/render.js';
import { typeset, findWords, normalizeWordStyles, isRichText, measureWith } from '../shared/motionStudio/typeset.js';
import { FLOW_EASE } from '../shared/motionStudio/fit.js';
import { setWordStyle, setOnPath, setHug, setFlow, removeNode, duplicateNode, setParent, findNode, nodeFrame, animatedProps } from '../shared/motionStudio/edit.js';
import { runSceneScript, loadMotionCode } from '../shared/motionStudio/code.js';
import { createMotionLayer, motionLayerMotionSpans } from '../shared/motionLayer.js';

globalThis.Path2D ??= Path2D;
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, e, m) => ok(Math.abs(a - b) <= e, `${m} (${a} vs ${b})`);
const W = 600; const H = 600;
const canvas = createCanvas(W, H); const ctx = canvas.getContext('2d');
const measure = measureWith(createCanvas(4, 4).getContext('2d'));
const scene = (nodes) => normalizeScene({ width: W, height: H, nodes });
const text = (extra = {}, t = {}) => ({ id: 't', name: 'T', kind: 'text', transform: { x: 300, y: 300 }, text: { content: 'one two three', size: 50, weight: 700, color: '#FFFFFF', ...t }, ...extra });
const draw = (s, t = 0) => { ctx.clearRect(0, 0, W, H); drawMotionScene(ctx, s, { width: W, height: H, time: t }); return ctx.getImageData(0, 0, W, H).data; };
/** The box of the pixels that pass a test, and how many. */
const boxOf = (d, test = (r, g, b, a) => a > 40) => { let x0 = W; let x1 = -1; let y0 = H; let y1 = -1; let n = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (test(d[i], d[i + 1], d[i + 2], d[i + 3])) { n += 1; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } } return { x0, x1, y0, y1, n, cx: (x0 + x1) / 2 }; };
const red = (r, g, b, a) => a > 128 && r > 180 && g < 90 && b < 90;
const green = (r, g, b, a) => a > 128 && g > 180 && r < 90 && b < 90;

// 1. Finding words.
ok(JSON.stringify(findWords('art of the start art', { words: 'art' })) === '[[0,3],[17,20]]', 'whole words only');
ok(JSON.stringify(findWords('Free and free', { words: 'free' })) === '[[9,13]]' && findWords('FREE', { words: 'free' }).length === 1, 'the exact capitals first, any capitals if there are none');
ok(JSON.stringify(findWords('a b a b', { words: 'b', nth: 2 })) === '[[6,7]]', 'only the second one');
ok(findWords("it's £5.", { words: '£5.' }).length === 1 && findWords('été là', { words: 'là' }).length === 1, 'signs and accents');
ok(normalizeWordStyles([{ words: '' }, null, { words: 'x', color: 'red', size: 99 }]).length === 1 && normalizeWordStyles([]) === null, 'junk goes, limits hold');

// 2. Plain text is still plain; its layout is where the canvas puts it.
{
  const s = scene([text()]);
  ok(!isRichText(s.nodes[0], s.nodes[0].text) && !evaluateScene(s, 0).resolved.get('t').set, 'a text with none of this keeps the plain drawing');
  const plain = boxOf(draw(s));
  const same = boxOf(draw(scene([text({ wordStyles: [{ words: 'two', color: '#FFFFFF' }] })])));
  ['x0', 'x1', 'y0', 'y1'].forEach((k) => near(same[k], plain[k], 2, `styled in its own colour, a word does not move: ${k}`));
  ['left', 'right'].forEach((align) => near(boxOf(draw(scene([text({ wordStyles: [{ words: 'two', color: '#FFFFFF' }] }, { align })]))).x0, boxOf(draw(scene([text({}, { align })]))).x0, 2, `set ${align} too`));
}

// 3. A word's own colour, size, gradient, marker.
{
  const d = draw(scene([text({ wordStyles: [{ words: 'two', color: '#FF0000' }] })]));
  const r = boxOf(d, red); const all = boxOf(d);
  ok(r.n > 200 && r.x0 > all.x0 + 60 && r.x1 < all.x1 - 60, 'only the middle word is red');
  const big = typeset(scene([text({ wordStyles: [{ words: 'two', size: 2 }] })]).nodes[0], text().text, 0, measure);
  const small = typeset(scene([text({ wordStyles: [{ words: 'two', color: '#FF0000' }] })]).nodes[0], text().text, 0, measure);
  ok(big.box.w > small.box.w + 50 && big.box.h > small.box.h + 30, 'a bigger word makes the line longer and taller');
  const g = draw(scene([text({ wordStyles: [{ words: 'one', gradient: { type: 'linear', angle: 0, colors: ['#FF0000', '#00FF00'] } }] })]));
  const gr = boxOf(g, red); const gg = boxOf(g, green);
  ok(gr.n > 20 && gg.n > 20 && gr.x1 < gg.x1 && gg.x0 > gr.x0, 'a gradient runs across just that word');
  const whole = draw(scene([text({}, { gradient: { type: 'linear', angle: 0, colors: ['#FF0000', '#00FF00'] } })]));
  ok(boxOf(whole, green).x1 > boxOf(g, green).x1 + 100, 'or across all the words');
  const m = scene([text({ wordStyles: [{ words: 'two', marker: { color: '#00FF00', start: 1, each: 1 } }] })]);
  const w = [0.9, 1.2, 1.5, 2.5].map((t) => { const b = boxOf(draw(m, t), green); return b.n ? b.x1 - b.x0 : 0; });
  ok(w[0] === 0 && w[1] > 0 && w[1] < w[2] && w[2] < w[3], 'a timed marker is drawn from its start');
  const layer = { ...createMotionLayer({ recipe: 'ball', start: 0 }), recipe: null, scene: m, start: 0, end: 5 };
  ok(motionLayerMotionSpans(layer, { canvasWidth: W, canvasHeight: H }).some((x) => x.start <= 1.01 && x.end >= 1.99), 'and the export draws every frame of it');
}

// 4. Curves.
{
  const flat = boxOf(draw(scene([text()]))); const up = boxOf(draw(scene([text({}, { bend: 120 })]))); const down = boxOf(draw(scene([text({}, { bend: -120 })])));
  ok(up.y1 - up.y0 > (flat.y1 - flat.y0) * 2 && down.y0 < flat.y0 - 20 && up.y1 > flat.y1 + 20, '+ arches up (its ends drop), - hangs down');
  near(up.cx, 300, 6, 'still in the middle');
  const ring = { id: 'r', name: 'Ring', kind: 'shape', visible: false, transform: { x: 300, y: 300 }, shape: { type: 'ellipse', w: 400, h: 400 } };
  const on = scene([ring, text({ transform: { x: 0, y: 0 }, onPath: { target: 'r', start: 0.75, offset: 0 } })]);
  const set = evaluateScene(on, 0, { measure }).resolved.get('t').set;
  ok(set.letters.filter((l) => l.ch.trim()).every((l) => Math.abs(Math.hypot(l.rx, l.ry) - 200) < 1.5), 'every letter sits on the ring');
  const line = { id: 'r', name: 'Line', kind: 'shape', visible: false, transform: { x: 300, y: 300 }, shape: { type: 'line', x1: -100, y1: 0, x2: 100, y2: 0 } };
  const off = scene([line, text({ transform: { x: 0, y: 0 }, onPath: { target: 'r', start: 1, offset: -30 } })]);
  const o = evaluateScene(off, 0, { measure }).resolved.get('t').set;
  ok(o.letters.some((l) => l.hidden) && o.letters.filter((l) => !l.hidden).every((l) => Math.abs(l.ry - 30) < 1.5), 'letters past an open end are not drawn; a minus offset lowers the rest');
  ok(evaluateScene(scene([text({ onPath: { target: 'gone' } })]), 0).resolved.get('t'), 'a missing path breaks nothing');
}

// 5. A line that grows, and the colour it arrives in.
{
  const s = scene([text({ textAnim: { in: { style: 'fade', by: 'word', start: 0, each: 0.4, gap: 0.5, grow: true, color: '#FF0000' } } })]);
  const w = [0.45, 0.95, 2].map((t) => boxOf(draw(s, t)));
  ok(w[0].x1 - w[0].x0 < w[1].x1 - w[1].x0 && w[1].x1 - w[1].x0 < w[2].x1 - w[2].x0, 'it gets longer a word at a time');
  w.forEach((b, i) => near(b.cx, 300, 8, `and stays centred (${i})`));
  ok(boxOf(draw(s, 0.12), (r, g, b, a) => a > 60 && r > g + 60).n > 50 && boxOf(draw(s, 2), red).n === 0, 'words arrive red and settle to white');
}

// 6. Boxes that fit their words; no loops.
const bubble = (words, extra = {}) => [{ id: 'b', name: 'B', kind: 'shape', transform: { x: 300, y: 300 }, shape: { type: 'rect', w: 10, h: 10, r: 8 }, fill: { color: '#FF0000' }, hug: { padX: 20, padY: 10 }, ...extra }, text({ parent: 'b', transform: { x: 0, y: 0 } }, { content: words })];
{
  const size = (w, extra) => { const b = boxOf(draw(scene(bubble(w, extra))), (r, g, bl, a) => a > 128); return [b.x1 - b.x0, b.y1 - b.y0]; };
  const [a, ah] = size('hi'); const [c, ch] = size('hello there'); const [, two] = size('a\nb');
  ok(c > a + 100 && Math.abs(ch - ah) < 2 && two > ah + 40, 'wider for more words, taller for more lines');
  near(c, measure('700 50px "Poppins", "Poppins", sans-serif', 'hello there') + 40, 3, 'exactly the words and the space round them');
  near(size('hi', { hug: { padX: 0, padY: 0, minW: 300 } })[0], 300, 2, 'never under its smallest size');
  const next = scene([text(), { id: 'b', name: 'B', kind: 'shape', transform: { x: 50, y: 50, scale: 2 }, shape: { type: 'rect', w: 10, h: 10, r: 0 }, fill: { color: '#FF0000' }, hug: { target: 't', padX: 0, padY: 0 } }]);
  const b = boxOf(draw(next), red); const words = evaluateScene(next, 0, { measure }).resolved.get('t');
  near(b.x1 - b.x0, measure('700 50px "Poppins", "Poppins", sans-serif', words.text.content), 3, 'round another part, whatever its own size and place');
  near(b.cx, 300, 2, 'and where that part is');
  const loop = scene([{ id: 'a', name: 'A', kind: 'shape', shape: { type: 'rect', w: 50, h: 50 }, fill: { color: '#FF0000' }, hug: { target: 'c' } }, { id: 'c', name: 'C', kind: 'shape', shape: { type: 'rect', w: 60, h: 60 }, fill: { color: '#FF0000' }, hug: { target: 'a' } }]);
  ok(evaluateScene(loop, 0, { measure }).resolved.size === 2, 'two that fit round each other do not hang');
}

// 7. Rows and columns.
const box = (id, w, extra = {}) => ({ id, name: id, kind: 'shape', parent: 'g', transform: { x: 0, y: 0 }, shape: { type: 'rect', w, h: 40, r: 0 }, fill: { color: '#FF0000' }, ...extra });
{
  const row = (flow, kids) => scene([{ id: 'g', name: 'G', kind: 'group', transform: { x: 300, y: 300 }, flow }, ...kids]);
  const xs = (s, t = 0) => { const { resolved } = evaluateScene(s, t, { measure }); return s.nodes.filter((n) => n.parent).map((n) => [resolved.get(n.id).world[4], resolved.get(n.id).world[5]]); };
  const r = xs(row({ dir: 'row', gap: 10 }, [box('a', 100), box('b', 50)]));
  ok(r[0][0] === 270 && r[1][0] === 355, '100 and 50 wide, 10 apart, centred together');
  ok(xs(row({ dir: 'column', gap: 10, align: 'start', cross: 'start' }, [box('a', 100), box('b', 50)])).join() === '350,320,325,370', 'a column from its top, left edges together');
  const s = row({ dir: 'row', gap: 10 }, [box('a', 100), box('b', 50, { in: 1 })]);
  const at = [0.5, 1 + FLOW_EASE / 2, 2].map((t) => xs(s, t)[0][0]);
  ok(at[0] === 300 && at[1] < 300 && at[1] > 270 && at[2] === 270, 'the row makes room as a part comes');
  const ended = row({ dir: 'row', gap: 0, align: 'end' }, [box('a', 100, { in: 0 })]);
  [0.05, 0.2, 1].forEach((t) => near(xs(ended, t)[0][0] + 50, 300, 0.01, `kept to its right end, it never pokes past it (${t}s)`));
  ok(sceneMotionSpans(s).some((x) => x.start <= 1 && x.end >= 1 + FLOW_EASE), 'and the export draws that');
  const typed = row({ dir: 'row', gap: 0 }, [text({ parent: 'g', transform: { x: 0, y: 0 }, textAnim: { in: { style: 'type', by: 'letter', start: 0, gap: 0.1, grow: true } } }), box('b', 50)]);
  ok(xs(typed, 0.05)[1][0] < xs(typed, 3)[1][0] - 100, 'what is beside typed words is pushed along by them');
}

// 8. Editing: made, changed, taken away; ids kept right.
{
  let s = scene([text(), { id: 'p', name: 'P', kind: 'shape', transform: { x: 300, y: 300 }, shape: { type: 'ellipse', w: 200, h: 200 } }]);
  s = setWordStyle(s, 't', 0, { words: 'two', color: '#FF0000' });
  s = setWordStyle(s, 't', 0, { marker: { kind: 'underline' } });
  ok(findNode(s, 't').wordStyles[0].color === '#FF0000' && findNode(s, 't').wordStyles[0].marker.kind === 'underline', 'a style keeps what is not changed');
  ok(!findNode(setWordStyle(s, 't', 0, { marker: null }), 't').wordStyles[0].marker && !findNode(setWordStyle(s, 't', 0, null), 't').wordStyles, 'marker off, style off');
  const along = setOnPath(s, 't', 'p');
  ok(findNode(along, 't').onPath.start === 0.5 && findNode(along, 't').transform.x === 0, 'put on a line, it sits on it');
  ok(!findNode(removeNode(along, 'p'), 't').onPath, 'the line deleted, the words are free again');
  ok(findNode(setOnPath(along, 't', null), 't').transform.x === 300, 'taken off, it is back on screen');
  const frame = nodeFrame(along, 't', 0); ok(frame && frame.corners.every((c) => c.every(Number.isFinite)), 'its box on the video is real');
  let g = scene([{ id: 'g', name: 'G', kind: 'group', transform: { x: 100, y: 0 } }, box('a', 100, { transform: { x: 200, y: 50 } }), box('b', 50, { transform: { x: 40, y: 50 } }), box('free', 30, { parent: null })]);
  g = setFlow(g, 'g', { dir: 'row' });
  ok(g.nodes.filter((n) => n.parent === 'g').map((n) => n.id).join() === 'b,a', 'the row keeps the order they stand in');
  ok(findNode(g, 'g').transform.x === 220 && findNode(g, 'g').transform.y === 50 && findNode(g, 'a').transform.x === 0, 'and where they are');
  const place = (sc) => ['a', 'b'].map((id) => Math.round(evaluateScene(sc, 0).resolved.get(id).world[4]));
  const loose = setFlow(g, 'g', null); ok(!findNode(loose, 'g').flow && place(loose).join() === place(g).join(), 'turned off, nothing jumps');
  ok(findNode(setParent(g, 'free', 'g'), 'free').transform.x === 0, 'a part put in a row takes its place in it');
  const h = setHug(scene(bubble('hi')), 'b', { target: 't', padX: 5 }); ok(findNode(h, 'b').hug.padX === 5 && findNode(h, 'b').hug.padY === 10 && !findNode(setHug(h, 'b', null), 'b').hug, 'fit round: on, changed, off');
  const copy = duplicateNode(h, 'b'); const c = findNode(copy.scene, copy.id); ok(c.hug.target !== 't' && findNode(copy.scene, c.hug.target)?.parent === copy.id, "a copied bubble fits its own copy's words");
  ok(JSON.stringify(normalizeScene(JSON.parse(JSON.stringify(along)))) === JSON.stringify(normalizeScene(along)), 'saved and opened, it is the same');
  const keyed = scene([text({ onPath: { target: 'p', start: { k: [{ t: 0, v: 0 }, { t: 1, v: 1 }] } } })]);
  ok(animatedProps(keyed.nodes[0]).some((p) => p.root === 'onPath.start'), 'its keys are on the timeline');
}

// 9. In code.
{
  await loadMotionCode();
  const r = await runSceneScript("const g = row({ x: 300, y: 300, gap: 8 }); text({ parent: g, name: 'Word', text: 'abc', size: 50, styles: [{ words: 'abc', color: '#FF0000' }], bend: 20 }); shape({ parent: g, shape: rect(10, 10), hug: true, color: '#fff' }); shape({ name: 'Bar', shape: rect(10, 4), color: '#fff', x: 0, y: 0, code: { 'transform.x': 'prop(\"Word\", \"size.w\")' } });", { width: W, height: H });
  r.scene = normalizeScene(r.scene); // what the editor does with it
  ok(r.ok && r.scene.nodes[0].flow.gap === 8 && r.scene.nodes[1].wordStyles[0].color === '#FF0000' && r.scene.nodes[1].text.bend === 20 && r.scene.nodes[2].hug.padX === 40, `row, styles, bend and hug (${r.error || ''})`);
  const e = evaluateScene(r.scene, 0, { measure }); ok(e.resolved.get(r.scene.nodes[3].id).world[4] > 60, "code can read how wide a part is");
  ok(/styles takes a list/.test((await runSceneScript("text({ text: 'a', styles: 'red' })", { width: W, height: H })).error?.message || JSON.stringify((await runSceneScript("text({ text: 'a', styles: 'red' })", { width: W, height: H })).error)), 'a wrong styles is said plainly');
}
console.log(`✓ Text that knows its size: ${checks} checks passed`);
