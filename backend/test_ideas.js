/** IDEAS, SHOWN, the two looks that came with them, the script check and words heard in two pieces (V2.9.133). */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { registerBackendCanvasFonts } from './utils/graphicsFontLoader.js';
import { IDEA_SCENES, listOf, arrivals } from '../shared/motionStudio/ideaScenes.js';
import { evaluateScene, normalizeScene } from '../shared/motionStudio/scene.js';
import { drawMotionScene } from '../shared/motionStudio/render.js';
import { MOTION_RECIPES, createMotionLayer, normalizeMotionLayer, motionLayerScene, recipeFonts, drawMotionLayer } from '../shared/motionLayer.js';
import { scriptCheck, sentencesOf } from '../shared/scriptCheck.js';
import { exportGlyphs } from './utils/motionGlyphs.js';
import { joinSplitWords } from './services/whisperService.js';

globalThis.Path2D ??= Path2D; registerBackendCanvasFonts();
let checks = 0; const ok = (c, m) => { assert.ok(c, m); checks += 1; }; const same = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks += 1; };
for (const f of recipeFonts(MOTION_RECIPES.stackUp)) await exportGlyphs.ready(f.font, f.weight);
const frames = [[1080, 1920], [1920, 1080], [1080, 1080]]; const tall = { canvasWidth: 1080, canvasHeight: 1920, glyphs: exportGlyphs };
const sceneFor = (recipe, params = {}, duration = 6, frame = tall) => motionLayerScene(createMotionLayer({ recipe, start: 0, duration, params }), frame);
const node = (s, id) => s.nodes.find((n) => n.id === id);
const said = (list) => list.map(([w, t]) => ({ w, t, e: t + 0.3 }));
const heardScene = (recipe, params, duration, heard) => motionLayerScene(normalizeMotionLayer({ ...createMotionLayer({ recipe, start: 0, duration, params }), follow: true, heard }), tall);

{ // Every one builds and draws in every shape, with nothing filled in, too much, or a second to do it in.
  const long = Array.from({ length: 20 }, (_, i) => `A rather long thing number ${i + 1}`).join('; ');
  for (const id of Object.keys(IDEA_SCENES)) for (const [canvasWidth, canvasHeight] of frames) for (const [params, duration] of [[{}, 5], [{ items: ';;', line: '', word: '', title: '', middle: '' }, 1], [{ items: long, line: 'A far longer line than anyone would want', middle: 'Something in the middle', top: 'words', pictures: ['image:a', 'image:b', 'image:c'], picture: 'image:a', cut: 'image:b' }, 8]]) {
    const layer = createMotionLayer({ recipe: id, start: 0, duration, params }); const s = motionLayerScene(layer, { canvasWidth, canvasHeight, glyphs: exportGlyphs }); const text = JSON.stringify(s);
    ok(s?.nodes.length > 1 && !/NaN|undefined|Infinity/.test(text) && !/"(x|y|v|t|size|w|h)":null/.test(text), `${id} builds`); ok(new Set(s.nodes.map((n) => n.id)).size === s.nodes.length, `${id} names`); ok(s.nodes.every((n) => !(n.in > duration)), `${id} all arrives in time`);
    ok(normalizeScene(JSON.parse(text)).nodes.length === s.nodes.length, `${id} is ordinary parts`);
    const c = createCanvas(canvasWidth / 6, canvasHeight / 6); ok(drawMotionLayer(c.getContext('2d'), layer, { canvasWidth: canvasWidth / 6, canvasHeight: canvasHeight / 6, time: duration * 0.9, glyphs: exportGlyphs, createCanvas }), `${id} draws`);
  }
}
{ // Lists, and when each thing in them comes.
  same(listOf('a; b ;; c', 8), ['a', 'b', 'c'], 'semicolons'); same(listOf('a, b', 8), ['a', 'b'], 'commas'); same(listOf('one, two; three', 8), ['one, two', 'three'], 'a comma inside one'); same(listOf('a;b;c', 2), ['a', 'b'], 'no more than fit');
  const plain = arrivals(['a', 'b', 'c'], null, 6); ok(plain[0] < 0.3 && plain[2] < 4.5 && plain[1] - plain[0] > 1, 'evenly, without a voice');
  const heard = said([['First', 0.5], ['the', 0.8], ['body,', 1], ['then', 2], ['the', 2.4], ['body', 3], ['again', 3.4]]); const at = arrivals(['Body', 'Body'], heard, 6);
  ok(Math.abs(at[0] - 0.9) < 0.02 && Math.abs(at[1] - 2.9) < 0.02, 'a word said twice is two places');
  const rush = arrivals(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], null, 1); ok(rush.every((t, i) => t <= 1 && (!i || t >= rush[i - 1])), 'in order, in time');
}
{ // Blocks: each lands on its word, stands under the one before it, and what is written on it is on top of it.
  const s = heardScene('stackUp', { items: 'Hook; Story; Proof' }, 6, said([['Hook', 0.6], ['story', 2], ['proof', 3.5]]));
  ok(Math.abs(node(s, 'block-2').in - 1.9) < 0.02 && Math.abs(node(s, 'block-3').in - 3.4) < 0.02, 'on their words');
  const { resolved } = evaluateScene(s, 5.5, {}); const y = (i) => resolved.get(`block-${i}`).world3[7]; ok(y(1) < y(2) && y(2) < y(3), 'one under another'); ok(node(s, 'block-1-words').parent === 'block-1-front', 'written on its front');
  const draw = (recipe, params, time, w = 270, h = 480) => { const c = createCanvas(w, h); drawMotionLayer(c.getContext('2d'), createMotionLayer({ recipe, start: 0, duration: 6, params }), { canvasWidth: w, canvasHeight: h, time, glyphs: exportGlyphs, createCanvas }); return c.getContext('2d').getImageData(0, 0, w, h).data; };
  const white = (d) => { let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240) n += 1; return n; };
  ok(white(draw('stackUp', { items: 'Hook; Story', top: 'none', c1: '#4C7DFF', c2: '#1144AA' }, 5)) > 60, 'the words can be seen on the blocks');
}
{ // Joined up: a line sets out before what it leads to, and round a middle nothing lies on it.
  const s = sceneFor('ideaWeb'); ok(node(s, 'line-1').in < node(s, 'label-2').in && !node(s, 'line-0'), 'the line first');
  for (const frame of frames) for (let n = 1; n <= 7; n += 1) { const [canvasWidth, canvasHeight] = frame; const web = sceneFor('ideaWeb', { middle: 'One app', items: 'Captions;Cut-outs;Sound;Motion;Voice;Pictures;Music'.split(';').slice(0, n).join(';') }, 6, { ...tall, canvasWidth, canvasHeight });
    const boxes = web.nodes.filter((q) => /^label-\d+-box$/.test(q.id)).map((q) => { const at = node(web, q.parent).transform; return [at.x, at.y, q.shape.w / 2, q.shape.h / 2]; });
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(Math.abs(a[0] - b[0]) > a[2] + b[2] || Math.abs(a[1] - b[1]) > a[3] + b[3], `${n} round a middle at ${frame}: two labels meet`))); ok(boxes.length === n + 1 && boxes.every(([x, y, w, h]) => x - w > 0 && x + w < canvasWidth && y - h > 0 && y + h < canvasHeight), 'all inside the frame'); }
}
{ // The camera is there first: a label is in the frame from the moment it can be seen.
  for (const middle of ['', 'One app']) for (const frame of frames) { const [canvasWidth, canvasHeight] = frame; const s = sceneFor('ideaWeb', { middle }, 6, { ...tall, canvasWidth, canvasHeight });
    s.nodes.filter((q) => /^label-\d+$/.test(q.id)).forEach((q) => { const t = q.in + 0.12; const [, , , , x, y] = evaluateScene(s, t, {}).resolved.get(q.id).world; const { w, h } = node(s, `${q.id}-box`).shape; assert.ok(x - w / 2 > -w * 0.1 && x + w / 2 < canvasWidth + w * 0.1 && y - h / 2 > 0 && y + h / 2 < canvasHeight, `${q.id} at ${frame} is cut off`); }); ok(true, 'in the frame'); }
}
{ // The light goes out on the word; pages turn as they are said; a photo and its cut-out lie exactly over each other.
  const ring = heardScene('spinRing', { line: 'Some people wait', word: 'years' }, 5, said([['Some', 0.2], ['people', 0.5], ['wait', 0.9], ['years', 1.8]])); ok(Math.abs(node(ring, 'word').in - 1.7) < 0.02 && node(ring, 'line').out === node(ring, 'word').in, 'one gives way to the other'); ok(!node(sceneFor('spinRing', { word: '' }), 'dark'), 'no word, no dark');
  const pages = heardScene('numberedPages', { items: 'Contrast; Balance' }, 6, said([['contrast', 0.3], ['balance', 2.5]])); ok(Math.abs(node(pages, 'page-2').in - 2.4) < 0.02 && node(pages, 'page-1').out > 2.4 && node(pages, 'page-1').out < 3, 'on their words'); ok(node(sceneFor('numberedPages'), 'page-1').in === 0, 'never an empty window');
  const over = sceneFor('photoGrows', { picture: 'image:a', pictureRatio: 0.7, cut: 'image:b', cutRatio: 0.7 }); same([node(over, 'person').media.w, node(over, 'person').media.h, node(over, 'person').transform.y], [node(over, 'photo').media.w, node(over, 'photo').media.h, node(over, 'photo').transform.y], 'exactly over it');
  ok(IDEA_SCENES.photoGrows.fields.find((f) => f.key === 'cut').whole === true, 'and it is cut out at the photo\'s own size');
}
{ // Words and pictures: a pill holds a run of words, a picture stands before its word, everything lands as said and stays in the frame.
  const base = { line: 'Turn one idea into a video', pills: 'one idea', before: 'video', pictures: ['image:a'] };
  const s = heardScene('wordsAndPictures', base, 5, said([['Turn', 0.2], ['one', 0.6], ['idea', 0.9], ['into', 1.4], ['a', 1.6], ['video', 2.4]])); const by = (name) => s.nodes.find((q) => q.kind === 'group' && q.name === name);
  ok(node(s, `${by('one idea').id}-pill`) && !node(s, `${by('into').id}-pill`), 'one pill for two words'); same([by('one idea').in, by('Picture 1').in, by('video').in].map((t) => Math.round(t * 10) / 10), [0.5, 2.3, 2.3], 'on their words');
  ok(!sceneFor('wordsAndPictures', { ...base, before: '', pills: 'nothing here' }).nodes.some((q) => /-(pill|picture)$/.test(q.id)), 'words that are not there change nothing');
  for (const [canvasWidth, canvasHeight] of frames) for (const line of ['Go', base.line, 'A much longer line that goes on for a good while and still has to fit inside of the frame with one idea and a video']) { const q = sceneFor('wordsAndPictures', { ...base, line }, 5, { ...tall, canvasWidth, canvasHeight }); const r = evaluateScene(q, 4.9, {}).resolved; q.nodes.filter((e) => /-(pill|picture)$/.test(e.id)).forEach((e) => { const [, , , , x, y] = r.get(e.id).world; assert.ok(x - e.shape.w / 2 > 0 && x + e.shape.w / 2 < canvasWidth && y - e.shape.h / 2 > 0 && y + e.shape.h / 2 < canvasHeight, 'cut off'); }); ok(true, 'fits'); }
}
{ // Melt into one: the drops are one group that melts, and end where the one is; the logo's edge is there before the logo.
  const s = sceneFor('meltIntoOne'); const r = evaluateScene(s, 4.8, {}).resolved; const at = (id) => r.get(id).world.slice(4, 6).map(Math.round); ok(node(s, 'drops').looks.melt > 0, 'they melt'); same(at('drop-3'), at('one'), 'all in the middle');
  const late = heardScene('meltIntoOne', { items: 'Cuts; Sound', one: 'One video' }, 6, said([['cuts', 0.3], ['sound', 1], ['one', 4], ['video', 4.3]])); ok(node(late, 'one').in > 3 && node(late, 'one').in < 4, 'they wait for it to be said');
  const logo = sceneFor('logoDraws', { picture: 'image:a', pictureRatio: 2 }); ok(!(node(logo, 'edge').in > 0) && node(logo, 'logo').in > 0.5 && node(logo, 'edge').out > node(logo, 'logo').in, 'its line first');
}
{ // The two looks behind them.
  const paint = (nodes) => { const c = createCanvas(400, 400); drawMotionScene(c.getContext('2d'), normalizeScene({ width: 400, height: 400, nodes }), { width: 400, height: 400, time: 0, sources: { canvas: createCanvas } }); return (x, y) => [...c.getContext('2d').getImageData(x, y, 1, 1).data]; };
  const box = (trace) => paint([{ id: 'b', kind: 'shape', shape: { type: 'rect', w: 100, h: 100 }, fill: { color: '#336600' }, transform: { x: 200, y: 200 }, looks: { trace, traceWidth: 6, traceColor: '#FF0000' } }]);
  same([box(0.5)(253, 200), box(0.5)(147, 200)[3], box(1)(147, 200), box(1)(200, 200)], [[255, 0, 0, 255], 0, [255, 0, 0, 255], [51, 102, 0, 255]], 'halfway round it is on the right only; all the way, on both; its inside untouched');
  const two = (melt, gap) => paint([{ id: 'g', kind: 'group', transform: {}, looks: { melt } }, ...[-1, 1].map((q) => ({ id: `d${q + 1}`, kind: 'shape', parent: 'g', shape: { type: 'ellipse', w: 100, h: 100 }, fill: { color: '#336600' }, transform: { x: 200 + q * (50 + gap / 2), y: 200 } }))]);
  same([two(0, 8)(200, 200)[3], two(30, 8)(200, 200)[3], two(30, 90)(200, 200)[3]], [0, 255, 0], 'near drops join, far ones do not'); const [r, g, b] = two(30, 8)(200, 200); ok(Math.abs(r - 51) < 4 && Math.abs(g - 102) < 4 && b < 4, 'in their own colour');
}
{ // Echo rings: two colours in turn, a band wide each, as far as they are let; a line drawing: flat where there is nothing, a line at an edge.
  const box = (looks) => normalizeScene({ width: 400, height: 400, nodes: [{ id: 'b', kind: 'shape', shape: { type: 'rect', w: 100, h: 100 }, fill: { color: '#336600' }, transform: { x: 200, y: 200 }, looks }] });
  const draw = (scene, time = 0) => { const c = createCanvas(400, 400); drawMotionScene(c.getContext('2d'), scene, { width: 400, height: 400, time, sources: { canvas: createCanvas } }); return (x, y) => [...c.getContext('2d').getImageData(x, y, 1, 1).data]; };
  const at = draw(box({ echo: 80, echoGap: 20, echoFlow: 1, echoColor: '#FF0000', echoColor2: '#0000FF' })); same([at(200, 200), at(200, 140), at(200, 120), at(200, 100)], [[51, 102, 0, 255], [255, 0, 0, 255], [0, 0, 255, 255], [255, 0, 0, 255]], 'bands'); ok(at(200, 60)[3] === 0, 'no farther');
  same(draw(box({ echo: 80, echoGap: 20, echoFlow: 1, echoColor: '#FF0000', echoColor2: '#0000FF' }), 1)(200, 140), [0, 0, 255, 255], 'a second later the bands have moved one on');
  const pen = draw(box({ sketch: 1, sketchLine: '#FFFFFF', sketchPaper: '#0000AA' })); same(pen(200, 200), [0, 0, 170, 255], 'plain paper inside'); ok(pen(151, 200)[0] > 100, 'a line at the edge');
}
{ // A plain face leaning away is filled where its corners are, in its own colour.
  const c = createCanvas(300, 300); const s = normalizeScene({ width: 300, height: 300, nodes: [{ id: 'f', kind: 'shape', shape: { type: 'rect', w: 200, h: 200 }, fill: { color: '#22AA66' }, transform: { x: 150, y: 150, rotateX: 30, rotateY: 40, opacity: 0.5 } }] });
  drawMotionScene(c.getContext('2d'), s, { width: 300, height: 300, time: 0, sources: { canvas: createCanvas } }); const d = c.getContext('2d').getImageData(150, 150, 1, 1).data; ok(Math.abs(d[0] - 34) < 3 && Math.abs(d[1] - 170) < 3 && Math.abs(d[3] - 128) < 3, 'its colour and how see-through it is'); ok(c.getContext('2d').getImageData(55, 150, 1, 1).data[3] === 0, 'narrower than when it faces you');
}
{ // Will people stay?
  const id = (text) => Object.fromEntries(scriptCheck(text).notes.map((n) => [n.id, n.good]));
  same(scriptCheck('Too short to say').notes, [], 'nothing to say about a few words'); same(sentencesOf('One two. Three? [laughs] Four').map((s) => s.words), [2, 1, 1], 'sentences');
  const good = 'Editors spend years looking for a style. Most never find it. Why? Because nobody tells them the rule. Pick one colour. Then make everything follow it. But there is a catch. The words have to follow it too, or it all falls apart. Look at your last video and count the colours. If there are five, that is why it feels loud. Save this and try it tonight.';
  const g = id(good); ok(g.open && g.long && g.turn, 'one that holds'); same(id(good.replace('Save this and try it tonight.', 'Save this for later.')).ask, true, 'one ask'); same(id(good.replace('tonight.', 'tonight. Then follow me and share this.')).ask, false, 'three asks');
  ok(id('Hey guys, welcome back. Today I want to show you a thing that I made for you.').open === false && id('In this video we are going to look at the way that light works in a room.').open === false, 'a greeting');
  ok(id(`${'This is the thing that we made and then we did it again. '.repeat(10)}`).turn === false, 'nothing to stay for'); ok(id(`Stop. ${'and the thing is that '.repeat(6)}end.`).long === false, 'too long to follow'); ok(id(good.repeat(6)).time === false, 'too long');
  ok(id('So many people use colour every day. And most of them get it wrong without ever knowing why.').ask === false, 'getting it wrong is not an ask');
  const other = id('Hoy vamos a ver algo que nadie te cuenta sobre tu cámara. Mira esto. Funciona siempre. Guarda este video para después, amigo.'); ok(!('ask' in other) && 'long' in other, 'another language is only judged on length'); ok(scriptCheck(good).notes.every((n) => !/[–—]/.test(n.say)), 'plain words');
}
{ // Words heard in two pieces.
  const w = (list) => list.map(([word, start, end]) => ({ word, start, end })); const j = (list) => joinSplitWords(w(list)).map((x) => x.word);
  same(joinSplitWords(w([['hand', 0, 0.3], ['-drawn', 0.3, 0.6], ['lines', 0.6, 1]])), w([['hand-drawn', 0, 0.6], ['lines', 0.6, 1]]), 'one word, all its time'); same(j([[' don', 0, 1], ["'t", 1, 1.1]]), [" don't"], 'don\'t');
  same(j([['is', 0, 0.2], ['-5', 0.2, 0.4]]), ['is', '-5'], 'a number below zero'); same(j([['wait', 0, 0.2], ['-', 0.2, 0.3], ['what', 0.3, 0.5]]), ['wait', '-', 'what'], 'a dash on its own'); same(j([['one', 0, 0.2], ['-two', 2, 2.4]]), ['one', '-two'], 'said apart'); same(j([['-hello', 0, 1]]), ['-hello'], 'the first');
}
console.log(`Ideas: ${checks} checks passed`);
