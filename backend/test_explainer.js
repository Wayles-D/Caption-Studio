/** EXPLAINER SCENES and MOVED BY HAND (V2.9.122): shared/motionStudio/explainerScenes.js, handmade.js. */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { normalizeHandmade, handmadeTime, handmadeShift } from '../shared/motionStudio/handmade.js';
import { normalizeScene, evaluateScene, sceneMotionSpans } from '../shared/motionStudio/scene.js';
import { drawMotionScene } from '../shared/motionStudio/render.js';
import { EXPLAINER_SCENES } from '../shared/motionStudio/explainerScenes.js';
import { MOTION_RECIPES, createMotionLayer, normalizeMotionLayer, motionLayerScene, recipeFonts, drawMotionLayer } from '../shared/motionLayer.js';
import { exportGlyphs } from './utils/motionGlyphs.js';

globalThis.Path2D ??= Path2D;
let checks = 0; const ok = (c, m) => { assert.ok(c, m); checks += 1; };
for (const f of recipeFonts(MOTION_RECIPES.paperPerson)) await exportGlyphs.ready(f.font, f.weight);
const size = { canvasWidth: 1080, canvasHeight: 1920, glyphs: exportGlyphs };
const sceneFor = (recipe, params = {}, duration = 4, frame = size) => motionLayerScene(createMotionLayer({ recipe, start: 0, duration, params }), frame);
const node = (s, id) => s.nodes.find((n) => n.id === id);

{ // The setting itself.
  ok(normalizeHandmade(null) === null && normalizeHandmade(true).fps === 12 && normalizeHandmade({ fps: 900, wobble: -4 }).fps === 30 && normalizeHandmade({ fps: 'x', wobble: 9 }).wobble === 3, 'safe settings');
  const h = { fps: 12, wobble: 1 };
  ok(handmadeTime(h, 0.09) === 1 / 12 && handmadeTime(h, 0.08) === 0 && handmadeTime(h, 1) === 1 && handmadeTime(null, 0.09) === 0.09, 'a picture holds until the next');
  const a = handmadeShift(h, 'x', 1, 1080); ok(JSON.stringify(a) === JSON.stringify(handmadeShift(h, 'x', 1.1, 1080)) && JSON.stringify(a) !== JSON.stringify(handmadeShift(h, 'x', 1.2, 1080)) && JSON.stringify(a) !== JSON.stringify(handmadeShift(h, 'y', 1, 1080)), 'the same every time, different by part and picture');
  for (let i = 0; i < 200; i++) { const s = handmadeShift(h, `p${i}`, i / 6, 1080); assert.ok(Math.abs(s.x) < 1.4 && Math.abs(s.y) < 1.4 && Math.abs(s.rotation) < 0.23); } ok(true, 'only ever a hair');
  ok(handmadeShift({ fps: 12, wobble: 0 }, 'x', 1, 1080) === null, 'no wobble');
}
{ // In a scene: kept when saved, parts move, still ones and groups do not, drawn in steps, sampled all along.
  const shape = (id, more) => ({ id, kind: 'shape', shape: { type: 'rect', w: 200, h: 200 }, fill: { color: '#FF0000' }, transform: { x: 300, y: 300, rotation: 0 }, ...more });
  const s = normalizeScene({ width: 600, height: 600, handmade: true, nodes: [shape('a'), shape('b', { still: true }), { id: 'g', kind: 'group', transform: { x: 5 } }] });
  ok(JSON.stringify(normalizeScene(JSON.parse(JSON.stringify(s)))) === JSON.stringify(s) && s.handmade.fps === 12 && s.nodes[1].still, 'saved and opened the same');
  const { resolved } = evaluateScene(s, 1, {}); ok(resolved.get('a').world[4] !== 300 && resolved.get('b').world[4] === 300 && resolved.get('g').world[4] === 5, 'what moves');
  ok(sceneMotionSpans(s).some((x) => x.end === Infinity) && !sceneMotionSpans(normalizeScene({ ...s, handmade: null })).length, 'never still for the export');
  const draw = (scene, time) => { const c = createCanvas(300, 300); drawMotionScene(c.getContext('2d'), scene, { width: 300, height: 300, time, sources: {} }); return Buffer.from(c.getContext('2d').getImageData(0, 0, 300, 300).data); };
  const moving = normalizeScene({ width: 600, height: 600, handmade: { fps: 10, wobble: 0 }, nodes: [shape('a', { transform: { x: { k: [{ t: 0, v: 0 }, { t: 1, v: 600 }] }, y: 300 } })] });
  ok(draw(moving, 0.41).equals(draw(moving, 0.49)) && !draw(moving, 0.41).equals(draw(moving, 0.51)), 'it moves in steps');
}
{ // Every one builds and draws, whatever it is given, on every frame, in time.
  for (const id of Object.keys(EXPLAINER_SCENES)) for (const [canvasWidth, canvasHeight] of [[1080, 1920], [1920, 1080], [1080, 1080]]) for (const [params, duration] of [[{}, 4], [{ line: '', mark: '', name: '', date: '', note: '', bars: ';;', places: 'Nowhere at all' }, 1.5], [{ line: 'A far longer line than anyone would ever want on a screen', mark: 'longer line than', name: 'Someone', note: 'and a note', crowd: 'on', ring: 'on', bars: 'One: 1; Two: 2; Three: 3; Four: 4; Five: 5; Six: 6', places: 'Lagos, Tokyo, New York' }, 6]]) {
    const layer = createMotionLayer({ recipe: id, start: 0, duration, params }); const s = motionLayerScene(layer, { canvasWidth, canvasHeight, glyphs: exportGlyphs });
    ok(s && s.handmade && s.nodes.length > 5 && !JSON.stringify(s).includes('NaN') && !JSON.stringify(s).includes('undefined'), `${id} builds`);
    ok(s.nodes.every((n) => !(n.in > duration)), `${id} all arrives in time`); ok(new Set(s.nodes.map((n) => n.id)).size === s.nodes.length, `${id} names`);
    const c = createCanvas(canvasWidth / 4, canvasHeight / 4); ok(drawMotionLayer(c.getContext('2d'), layer, { canvasWidth: canvasWidth / 4, canvasHeight: canvasHeight / 4, time: duration * 0.9, glyphs: exportGlyphs, createCanvas }), `${id} draws`);
  }
}
{ // The highlighter goes through the words that were asked for, a stroke a line.
  const marks = (line, mark) => node(sceneFor('paperPerson', { line, mark }), 'line').wordStyles?.map((w) => [w.words, w.nth]) || [];
  ok(JSON.stringify(marks('Stealing her made her famous', 'made her famous')) === JSON.stringify([['made', 1], ['her famous', 1]]), 'over two lines'); ok(marks('It was here', 'gone').length === 0 && marks('It was here', '').length === 0, 'words that are not there');
  ok(marks('Gone is gone', 'gone')[0][1] >= 1 && marks('She was gone.', 'gone')[0][0] === 'gone', 'the full stop is left out');
}
{ // Blank stays blank; a chart is true; a map asks for nothing it does not know.
  ok(!node(sceneFor('paperPerson', { name: '' }), 'name') && node(sceneFor('paperPerson'), 'name'), 'a name taken away stays away'); ok(normalizeMotionLayer(createMotionLayer({ recipe: 'emptyFrame', start: 0, duration: 4, params: { name: '' } })).params.name === '', 'and is saved so');
  const s = sceneFor('paperBars', { bars: 'a: 10; b: 40' }); const { resolved } = evaluateScene(s, 3.9, {}); const high = (id) => { const d = resolved.get(id).d; const ys = d.match(/-?[\d.]+,-?[\d.]+/g).map((p) => Number(p.split(',')[1])); return Math.max(...ys) - Math.min(...ys); };
  ok(Math.abs(high('bar-2') / high('bar-1') - 4) < 0.25, 'four times as much is four times as tall'); ok(node(sceneFor('paperBars', { bars: 'a: 1 day = 1; b: 28 months = 843' }), 'value-2').text.content === '28 months', 'shown one way, measured another');
  ok(node(sceneFor('paperMap'), 'stop-2') && !node(sceneFor('paperMap', { places: 'Paris' }), 'way') && node(sceneFor('emptyFrame', { crowd: 'on' }), 'person-1-1') && !node(sceneFor('emptyFrame', { crowd: 'on' }), 'hung'), 'map and crowd');
}
{ // Film grain: over everything, moving, and gone when turned off.
  const last = (g) => sceneFor('paperPhoto', { grain: g }).nodes.at(-1); ok(last('fine').id === 'film-grain' && last('strong').looks.grain > last('fine').looks.grain && last('off').id !== 'film-grain', 'fine, strong, off');
  const draw = (g, time) => { const c = createCanvas(270, 480); drawMotionLayer(c.getContext('2d'), createMotionLayer({ recipe: 'paperPhoto', start: 0, duration: 4, params: { grain: g, line: '' } }), { canvasWidth: 270, canvasHeight: 480, time, glyphs: exportGlyphs, createCanvas }); return c.getContext('2d').getImageData(20, 20, 200, 60).data; };
  const spread = (d) => { let a = 0, b = 0, n = d.length / 4; for (let i = 0; i < d.length; i += 4) { a += d[i]; b += d[i] ** 2; } return { mean: a / n, dev: Math.sqrt(b / n - (a / n) ** 2) }; };
  const [off, fine, strong] = ['off', 'fine', 'strong'].map((g) => spread(draw(g, 3))); ok(fine.dev > off.dev + 1 && strong.dev > fine.dev + 1 && Math.abs(fine.mean - off.mean) < 14, 'noise, and the colour stays');
  ok(!Buffer.from(draw('fine', 3)).equals(Buffer.from(draw('fine', 3.1))) && Buffer.from(draw('fine', 3)).equals(Buffer.from(draw('fine', 3.05))), 'it moves with the pictures');
}
{ // The collage: layers glide while the paper moves in steps, the word is wiped on behind the cut-out, each part can be left out.
  const of = (params) => sceneFor('paperCollage', params); const s = of({}); const at = (id) => s.nodes.findIndex((n) => n.id === id);
  ok(['cam-far', 'cam-mid', 'cam-near'].every((id) => node(s, id).smooth) && at('news') < at('strip') && at('strip') < at('title') && at('title') < at('picture') && at('picture') < at('slip'), 'in front of one another');
  const cam = (time, now) => evaluateScene(s, time, { now }).resolved.get('cam-near').world[0]; ok(cam(2, 2.01) !== cam(2, 2.06) && Math.abs(cam(0, 0) - 1.13) < 0.01 && Math.abs(cam(4, 4) - 1) < 0.01, 'the camera glides');
  ok(!node(of({ title: '' }), 'title') && !node(of({ line: '' }), 'slip') && !node(of({ behind: 'none' }), 'strip') && node(of({ behind: 'round' }), 'round') && !node(of({ behind: 'round' }), 'strip'), 'left out');
  const p = { picture: 'image:x', pictureRatio: 0.7 }; ok(!node(of(p), 'picture').looks.duotone && node(of({ ...p, colours: 'print' }), 'picture').looks.duotone === 1 && node(of({ back: 'image:y', backRatio: 1.5 }), 'strip-picture').media.source === 'image:y', 'its pictures');
  ok(JSON.stringify(normalizeScene(JSON.parse(JSON.stringify(normalizeScene(s))))) === JSON.stringify(normalizeScene(s)), 'saved and opened the same');
}
{ // A pen line drawn afresh: never the same for long, never far off, whole again without it.
  const line = (boil) => normalizeScene({ width: 600, height: 600, handmade: true, nodes: [{ id: 'l', kind: 'shape', boil, shape: { type: 'svg', d: 'M0,0L400,0' }, stroke: { color: '#000', width: 8 }, transform: { x: 0, y: 0 } }] });
  const d = (boil, t) => evaluateScene(line(boil), t, {}).resolved.get('l').d; ok(d(3, 1) !== d(3, 1.2) && d(3, 1) === d(3, 1.05) && d(0, 1) === d(0, 1.2), 'alive');
  ok(d(3, 1).match(/-?[\d.]+,-?[\d.]+/g).every((q) => { const [x, y] = q.split(',').map(Number); return Math.abs(y) <= 3.1 && x > -3.1 && x < 403.1; }), 'only a little');
  const two = normalizeScene({ ...line(3), nodes: [{ ...line(3).nodes[0], shape: { type: 'svg', d: 'M0,0L9,0M20,0L30,0' } }] }); ok(evaluateScene(two, 1, {}).resolved.get('l').d === evaluateScene(two, 1.2, {}).resolved.get('l').d, 'several lines in one are left alone');
}
{ // Pieces land: one after another, the last in front, the camera close and then back with all of it in view; a note stays with its picture.
  const pics = ['image:a', 'image:b', 'image:c', 'image:d']; const s = sceneFor('piecesLand', { pictures: pics, notes: 'One;;Three;The line', title: 'All' }, 6); const at = (id) => s.nodes.findIndex((n) => n.id === id);
  ok(pics.every((_, i) => !i || (node(s, `piece-${i + 1}`).in > node(s, `piece-${i}`).in && at(`piece-${i + 1}`) > at(`piece-${i}`))), 'in turn');
  ok(node(s, 'scrap-1') && !node(s, 'scrap-2') && node(s, 'scrap-3') && node(s, 'scrap-4') && at('scrap-4') > at('piece-4'), 'a blank note is skipped, the rest keep their places');
  const cam = (t) => { const m = evaluateScene(s, t, { now: t }).resolved.get('world').world; return { k: m[0], x: m[4], y: m[5] }; };
  ok(cam(0.2).k > 1.2 && Math.abs(cam(6).k - 1) < 0.01, 'close, then all of it'); for (let t = 0; t <= 6; t += 0.1) { const c = cam(t); assert.ok(c.k >= 0.999 && c.x <= 0.5 && c.y <= 0.5 && c.x + 1080 * c.k >= 1079.5 && c.y + 1920 * c.k >= 1919.5, `past the edge at ${t}`); } ok(true, 'never past the edge of the paper');
  // A camera held by a person: its speed changes a little at a time.
  const k = 30; const path = Array.from({ length: 6 * k + 1 }, (_, i) => { const m = evaluateScene(s, i / k, { now: i / k }).resolved.get('world').world; return [(540 - m[4] * 1) / m[0], (960 - m[5]) / m[0]]; });
  if (path.every((q) => q.every(Number.isFinite))) { const v = path.slice(1).map((q, i) => Math.hypot(q[0] - path[i][0], q[1] - path[i][1]) / 1080 * k); assert.ok(Math.max(...v) < 1.6, `fastest ${Math.max(...v)}`); assert.ok(v.slice(1).every((q, i) => Math.abs(q - v[i]) < 0.35), 'no jerk'); ok(true, 'smooth'); } else ok(false, 'camera not read');
  ok(sceneFor('piecesLand', { pictures: pics.concat(pics) }, 2).nodes.every((n) => !(n.in > 2)), 'eight in two seconds');
}
{ // The pin board: string only between photos that are there; window light over everything but the grain, on any of the scenes.
  const s = sceneFor('pinBoard', { pictures: ['image:a', 'image:b'] }, 5); ok(node(s, 'string-2') && !node(s, 'string-3') && node(s, 'round-1') && !node(s, 'round-2') && !node(sceneFor('pinBoard', { ring: 'off', label: '' }), 'ring') && !node(sceneFor('pinBoard', { label: '' }), 'tab'), 'only what is there');
  ok(s.nodes.at(-1).id === 'film-grain' && s.nodes.at(-2).id === 'light', 'light under the grain');
  for (const id of Object.keys(EXPLAINER_SCENES)) ok(node(sceneFor(id, { light: 'beam' }), 'light') && !node(sceneFor(id, { light: 'off' }), 'light'), `${id} light`);
}
{ // Inside a photo: they are gone before the ring, the camera ends on the spot, and the ring and the words stay in what it sees.
  for (const [canvasWidth, canvasHeight] of [[1080, 1920], [1920, 1080]]) for (const spot of ['tl', 'tc', 'tr', 'cl', 'cc', 'cr', 'bl', 'bc', 'br']) {
    const s = sceneFor('insidePhoto', { spot, name: 'right in here', people: 'image:a' }, 7, { ...size, canvasWidth, canvasHeight }); ok(node(s, 'people').out <= node(s, 'ring').in && node(s, 'slip').out <= node(s, 'slip-after').in + 0.01, 'one thing at a time');
    const { resolved } = evaluateScene(s, 6.9, {}); const at = (id) => resolved.get(id).world; const r = at('ring'); assert.ok(r[4] > canvasWidth * 0.2 && r[4] < canvasWidth * 0.8 && r[5] > canvasHeight * 0.12 && r[5] < canvasHeight * 0.88, `${spot} ring at ${r[4]}, ${r[5]}`); const n = at('name'); assert.ok(n[4] > canvasWidth * 0.1 && n[4] < canvasWidth * 0.9 && n[5] > 0 && n[5] < canvasHeight, `${spot} words at ${n[4]}, ${n[5]}`); ok(true, 'seen');
  }
  for (const frame of [size, { ...size, canvasWidth: 1920, canvasHeight: 1080 }]) for (const title of ['Sold?', 'Colleague?', 'A']) for (const count of [2, 3, 6]) { const board = sceneFor('piecesLand', { title, pictures: Array.from({ length: count }, (_, i) => `image:p${i}`) }, 5, frame); const t = node(board, 'title'); const top = t.transform.y - t.text.size * 0.74; assert.ok(top > board.height * 0.03, `${title} over ${count}: top at ${top}`); } ok(true, 'the big word stays in the frame');
  const long = sceneFor('paperPerson', { name: 'Vincenzo Peruggia', picture: 'image:a', pictureRatio: 0.38 }); ok(node(long, 'name').text.content.includes('\n') && !node(sceneFor('paperPerson', { name: 'Vincenzo Peruggia', picture: 'image:a', pictureRatio: 0.8 }), 'name').text.content.includes('\n'), 'a long name beside someone narrow');
  ok(node(sceneFor('insidePhoto', { after: '' }, 6), 'people').out == null && !node(sceneFor('insidePhoto', { after: '' }, 6), 'slip-after'), 'without a second line they stay');
}
{ // With a voice: the marker waits for its words, a bar for its number, a last note for the pull back.
  const said = (text, from, each) => text.split(' ').map((w, i) => ({ w, t: from + i * each, e: from + i * each + each * 0.8 })); const withVoice = (recipe, params, duration, heard) => motionLayerScene(createMotionLayer({ recipe, start: 0, duration, params, follow: true, heard }), size);
  const pen = (n) => n.wordStyles[0].marker.start; const line = { line: 'Nobody noticed until the next day', mark: 'next day' }; const heard = said('Nobody noticed until the next day.', 0.5, 0.5);
  for (const [id, words] of [['pinBoard', 'slip-words'], ['paperCollage', 'line'], ['emptyFrame', 'line']]) { const at = pen(node(withVoice(id, line, 5, heard), words)); assert.ok(at >= 3 && at < 3.2, `${id} marks at ${at}`); ok(pen(node(sceneFor(id, line, 5), words)) < 2.6, `${id} without a voice as before`); }
  const bars = withVoice('paperBars', { line: '', bars: 'to notice: 1 day; to find her: 28 months' }, 6, said('One day to notice she was gone Twenty-eight months to find her', 0.4, 0.4)); ok(Math.abs(node(bars, 'bar-1').in - 0.3) < 0.01 && Math.abs(node(bars, 'bar-2').in - 3.1) < 0.01, 'bars grow on their numbers');
  const last = withVoice('piecesLand', { pictures: ['image:a', 'image:b'], notes: ';one of the most famous faces' }, 5, said('one of the most famous faces', 0.2, 0.2)); ok(node(last, 'scrap-2').in > 2.5, 'never while the camera is close');
}
console.log(`Explainer: ${checks} checks passed`);
