/**
 * Moving collage (V2.9.92): shared/motionStudio/collageScenes.js and
 * worldMap.js, and stories told with them (shared/story.js), drawn as the
 * export draws them.
 */
import assert from 'node:assert/strict';
import canvasPkg from '@napi-rs/canvas';
import { registerBackendCanvasFonts } from './utils/graphicsFontLoader.js';
import { scriptWords, readingTimes, planStory, storyScenes, placesSaid, kindsOf } from '../shared/story.js';
import { COLLAGE_SCENES, COLLAGE_COLOURS, ARRIVALS, ARRIVE, placeAt, placesIn, numbersIn, numberCue } from '../shared/motionStudio/index.js';
import { MOTION_RECIPES, createMotionLayer, drawMotionLayer, motionLayerScene, motionPictureSource, normalizeMotionLayer, motionLayerPictureAssets } from '../shared/motionLayer.js';
import { flat, landPath } from '../shared/motionStudio/worldMap.js';
import { exportGlyphs } from './utils/motionGlyphs.js';

const { createCanvas, Path2D } = canvasPkg;
globalThis.Path2D ??= Path2D;
registerBackendCanvasFonts();
exportGlyphs.readySync('Anton', 400); exportGlyphs.readySync('Instrument Sans Narrow', 700);
let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`  ok  ${name}`); };

const card = createCanvas(300, 200); { const c = card.getContext('2d'); c.fillStyle = '#ff0000'; c.fillRect(0, 0, 300, 200); }
const draw = (layer, time, W, H) => { const c = createCanvas(W, H); drawMotionLayer(c.getContext('2d'), layer, { canvasWidth: W, canvasHeight: H, time, glyphs: exportGlyphs, createCanvas: (w, h) => createCanvas(w, h), media: () => ({ image: card, width: 300, height: 200 }) }); return c.getContext('2d').getImageData(0, 0, W, H).data; };
const holes = (d) => { let n = 0; for (let i = 3; i < d.length; i += 4 * 7) if (d[i] < 250) n += 1; return n; };
const share = (d, test) => { let n = 0; for (let i = 0; i < d.length; i += 4) if (test(d[i], d[i + 1], d[i + 2])) n += 1; return n / (d.length / 4); };
const src = motionPictureSource('abc123'); const pictured = { picture: src, pictureRatio: 1.5, front: src, frontRatio: 0.7, pictures: [src, src, src], picturesRatio: 1.5 };
const LOOKS = Object.keys(COLLAGE_COLOURS);

console.log('Collage: the scenes');
for (const [id, def] of Object.entries(COLLAGE_SCENES)) {
  check(`${def.label}: covers every frame, wide, tall and square, short and long, with and without pictures`, () => {
    [[320, 180], [180, 320], [240, 240]].forEach(([W, H]) => [1.2, def.duration, 11].forEach((duration, q) => {
      const l = createMotionLayer({ recipe: id, duration, params: { ...(q === 1 ? {} : pictured), look: LOOKS[q], tone: 'grey', arrive: 'cut' } });
      [0, duration / 2, duration - 0.02].forEach((t) => assert.equal(holes(draw(l, t, W, H)), 0, `${id} ${W}x${H} ${duration}s at ${t}`));
    }));
  });
  check(`${def.label}: very short and very long words never break it`, () => ['A', 'Extraordinarily complicated words, one after another, that nobody asked for at all', '…'].forEach((words) => {
    const params = Object.fromEntries(def.fields.filter((f) => f.type === 'text').map((f) => [f.key, words])); const l = createMotionLayer({ recipe: id, params });
    [0.3, def.duration - 0.1].forEach((t) => draw(l, t, 320, 180));
    const bad = JSON.stringify(motionLayerScene(l, { canvasWidth: 320, canvasHeight: 180, glyphs: exportGlyphs })); assert.ok(!/null,null|NaN|Infinity/.test(bad), words);
  }));
}
check('a name written its own way keeps its capitals (V2.9.94), everything else is in capitals', () => {
  const said = (recipe, params) => JSON.stringify(motionLayerScene(createMotionLayer({ recipe, params }), { canvasWidth: 1920, canvasHeight: 1080, glyphs: exportGlyphs }));
  for (const recipe of ['turnWords', 'stackWords', 'cutPop']) {
    const scene = said(recipe, { line: 'That is why McDonald built bhYnd.', strong: 'bhYnd' });
    assert.ok(/bhYnd/.test(scene) && !/BHYND/.test(scene), `${recipe}: bhYnd`);
    assert.ok(/MCDONALD/.test(scene) && /BUILT/.test(scene), `${recipe}: the rest`);
  }
  const dive = said('throughWord', { word: 'bhYnd' }); assert.ok(!/BHYND/.test(dive));
});
check('each way in shows the scene before at first, and covers it once in', () => ARRIVALS.filter(([a]) => a !== 'cut').forEach(([arrive]) => {
  const l = createMotionLayer({ recipe: 'turnWords', params: { arrive } });
  [[320, 180], [180, 320]].forEach(([W, H]) => { assert.ok(holes(draw(l, 0.03, W, H)) > (W * H) / 7 / 2, `${arrive}: hides it at once`); assert.equal(holes(draw(l, ARRIVE + 0.02, W, H)), 0, `${arrive}: leaves a gap`); });
}));
check('the picture fills the frame once the camera is through the word, and not before', () => {
  const l = createMotionLayer({ recipe: 'throughWord', duration: 4.5, params: { ...pictured, word: 'Boat', line: '', look: 'black' } }); const red = (r, g, b) => r > 200 && g < 60 && b < 60;
  const early = share(draw(l, 1.1, 480, 270), red); assert.ok(early > 0.1 && early < 0.6, `${early}`); assert.ok(share(draw(l, 4, 480, 270), red) > 0.99);
  // No jump: by the last frame of the dive the letter already covers everything.
  const scene = motionLayerScene(l, { canvasWidth: 480, canvasHeight: 270, glyphs: exportGlyphs }); assert.ok(share(draw(l, scene.nodes.find((n) => n.id === 'full').in - 0.01, 480, 270), red) > 0.99);
});
check('black and white takes the colour out of the picture and leaves the label', () => {
  const l = createMotionLayer({ recipe: 'pictureArrives', params: { ...pictured, tone: 'grey', look: 'yellow', line: 'Look here' } }); const d = draw(l, 3, 480, 270);
  assert.equal(share(d, (r, g, b) => r > 200 && g < 60 && b < 60), 0); assert.ok(share(d, (r, g, b) => b > 200 && r < 60) > 0.01);
});
check('the number stops on the number, however it is typed', () => {
  const at = (to) => motionLayerScene(createMotionLayer({ recipe: 'countRoll', params: { from: '80', to } }), { canvasWidth: 480, canvasHeight: 270, glyphs: exportGlyphs }).nodes;
  const shown = (nodes) => [1, 2, 3, 4, 5].map((p) => { const strip = nodes.find((n) => n.id === `strip-${p}`); if (!strip) return ''; const y = strip.transform.y.k ? strip.transform.y.k.at(-1).v : strip.transform.y; const i = nodes.filter((n) => n.parent === strip.id).map((n) => [n.text.content, Number(n.id.split('-')[2])]); const step = nodes.find((n) => n.id === `digit-${p}-1`) && nodes.find((n) => n.id === `digit-${p}-0`) ? nodes.find((n) => n.id === `digit-${p}-1`).transform.y - nodes.find((n) => n.id === `digit-${p}-0`).transform.y : 1; return i.find(([, k]) => Math.abs(k * step + y) < 1)?.[0] || ''; }).join('');
  assert.equal(shown(at('72')), '72'); assert.equal(shown(at('1,250')), '1250'); assert.equal(shown(at('9')), '9');
});
check('places on a picture are kept, held to the picture, and may be missing', () => assert.deepEqual(normalizeMotionLayer({ recipe: 'pointOut', params: { spots: [[0.2, 0.3], null, [2, -1], 'x'] } }).params.spots, [[0.2, 0.3], null, [1, 0], null]));
check('their pictures are kept for the export', () => assert.deepEqual(motionLayerPictureAssets([createMotionLayer({ recipe: 'photoToss', params: { pictures: [motionPictureSource('one'), motionPictureSource('two')] } })]).map((a) => a.assetId), ['one', 'two']));

console.log('Collage: the map');
check('places are found by the names people use', () => { [['New York', 40.7, -74], ['lagos', 6.5, 3.4], ['São Paulo', -23.5, -46.6], ['Sao Paulo', -23.5, -46.6], ['Port Said', 31.3, 32.3], ['Nigeria', 9.6, 8], ['UK', 53, -2]].forEach(([n, lat, lon]) => { const p = placeAt(n); assert.ok(p && Math.abs(p.lat - lat) < 2 && Math.abs(p.lon - lon) < 2, `${n}: ${JSON.stringify(p)}`); }); assert.equal(placeAt('Nowhereville'), null); assert.equal(placeAt(''), null); });
check('a place it does not know is said, not guessed', () => { assert.deepEqual(placesIn('Paris, Nowhereville, Rome').unknown, ['Nowhereville']); assert.match(MOTION_RECIPES.travelMap.fields[0].check('Paris, Nowhereville'), /Nowhereville/); assert.equal(MOTION_RECIPES.travelMap.fields[0].check('Paris, Rome'), null); });
check('a route takes the shorter way, over the edge of the map if need be', () => { const n = motionLayerScene(createMotionLayer({ recipe: 'travelMap', params: { places: 'Yokohama, San Francisco' } }), { canvasWidth: 480, canvasHeight: 270, glyphs: exportGlyphs }).nodes; const [a, b] = ['stop-1', 'stop-2'].map((id) => n.find((x) => x.id === id).transform.x); assert.ok(b > a && b - a < 180 * 6); });
check('every continent is where its cities are', () => {
  const x = createCanvas(4, 4).getContext('2d'); const land = new Path2D(landPath(6, [0]));
  ['Paris', 'Madrid', 'Nairobi', 'Delhi', 'Moscow', 'Denver', 'Brasilia', 'Alice Springs', 'Johannesburg'].forEach((n) => { const p = placeAt(n); if (!p) return; const [a, b] = flat(p.lon, p.lat); assert.ok(x.isPointInPath(land, a * 6, b * 6), n); });
  assert.ok(!x.isPointInPath(land, ...flat(-35, 35).map((v) => v * 6)), 'the Atlantic is sea');
});
check('nothing known still draws the world', () => assert.equal(holes(draw(createMotionLayer({ recipe: 'travelMap', params: { places: 'Nowhereville' } }), 2, 320, 180)), 0));

console.log('Collage: a story');
check('numbers are heard in figures and in words', () => { const v = (s) => numbersIn(s.split(' ')).map((x) => x.value); assert.deepEqual(v('in seventy-two days'), [72]); assert.deepEqual(v('seventy two days'), [72]); assert.deepEqual(v('one, two, three'), [1, 2, 3]); assert.deepEqual(v('two thousand five hundred and six people'), [2506]); assert.deepEqual(v('1,200 miles and more'), [1200]); assert.deepEqual(v('no one'), [1]); assert.ok(Math.abs(numberCue(80, [{ w: 'in', t: 0, e: 0.2 }, { w: 'eighty', t: 1, e: 1.4 }], null) - 0.9) < 1e-9); });
check('places are read from a sentence, ordinary words are not places', () => { assert.deepEqual(placesSaid('She left New York for London, then Port Said.'.split(' ')), ['New York', 'London', 'Port Said']); assert.deepEqual(placesSaid('It was a nice male reading a book'.split(' ')), []); });
const SCRIPT = 'Ada Obi wanted to see the world.\n\nIt would take ninety days.\n\nLagos, Cairo, Paris.\n\nTokyo, San Francisco.\n\nBy boat. By train.\n\nOne coat. One bag.\n\nNobody believed her at all.\n\nShe went anyway.';
const words = scriptWords(SCRIPT); const pic = (name, more = {}) => ({ assetId: name, name, width: 900, height: 1200, ...more });
const plan = planStory({ words, times: readingTimes(words), style: 'collage', pictures: [pic('Ada.jpg'), pic('boat.jpg'), pic('train.jpg'), pic('coat.png', { cutFrom: {} })] });
check('the script picks the scene: a name opens, a number rolls, places are one journey, lists are shown', () => assert.deepEqual(plan.map((b) => b.kind), ['throughWord', 'countRoll', 'travelMap', 'photoToss', 'pointOut', 'turnWords', 'stackWords']));
check('what each shows comes from what is said', () => { assert.equal(plan[0].line, 'Ada'); assert.equal(plan[1].number, 90); assert.equal(plan[2].line, 'Lagos, Cairo, Paris, Tokyo, San Francisco'); assert.deepEqual(plan[3].pictures.map((p) => p.name), ['boat.jpg', 'train.jpg']); assert.equal(plan[4].line, 'One coat, One bag'); });
check('no two scenes in a row share a colour, a way in or a kind', () => plan.slice(1).forEach((b, i) => { assert.notEqual(b.look, plan[i].look); assert.notEqual(b.arrive, plan[i].arrive); assert.notEqual(b.kind, plan[i].kind); assert.ok(kindsOf('collage').some((k) => k.id === b.kind)); }));
check('every scene waits under the next until it is covered, and the ending closes it', () => {
  const s = storyScenes(plan, { style: 'collage', ending: 'Made by me', source: (p) => motionPictureSource(p.assetId) });
  s.slice(1).forEach((x, i) => { assert.ok(s[i].end - x.start > ARRIVE - 0.01 && s[i].end - x.start < ARRIVE + 0.01, `${i}: ${s[i].end - x.start}`); assert.ok(x.start > s[i].start); }); assert.equal(s.at(-1).recipe, 'fullStop'); assert.equal(s[1].params.to, '90');
});
console.log(`\nMoving collage: ${passed} checks passed.`);
