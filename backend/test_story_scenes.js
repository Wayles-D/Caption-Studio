/**
 * STORY SCENES (V2.9.87): every scene in a tall, a wide and a square frame,
 * with ordinary, very long and very short words, drawn on the export's own
 * canvas and measured: sound, the same every time, covering the frame, its
 * words inside it, its pictures where they belong, and what each setting does.
 */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { registerBackendCanvasFonts } from './utils/graphicsFontLoader.js';
import { MOTION_RECIPES, MOTION_RECIPE_IDS, createMotionLayer, normalizeMotionLayer, motionLayerScene, drawMotionLayer, motionLayerShowsVideo, motionLayerPictureAssets, motionLayerGlyphsReady, prepareMotionLayer, recipeFonts } from '../shared/motionLayer.js';
import { createGlyphSource } from '../shared/motionStudio/index.js';
import { exportGlyphs, loadMotionGlyphs } from './utils/motionGlyphs.js';

globalThis.Path2D ??= Path2D;
registerBackendCanvasFonts();
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
console.log('--- Story scenes ---');
const canvasOf = (w, h) => createCanvas(w, h);
const flat = (color) => { const c = canvasOf(40, 40); const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, 40, 40); return { image: c, width: 40, height: 40 }; };
const MEDIA = { 'image:red': flat('#FF0000'), 'image:green': flat('#00FF00'), 'image:blue': flat('#0000FF'), video: flat('#00FF00') };
const draw = (layer, w, h, time) => {
  const c = canvasOf(w, h);
  const drawn = drawMotionLayer(c.getContext('2d'), layer, { canvasWidth: w, canvasHeight: h, time, glyphs: exportGlyphs, media: (s) => MEDIA[s] || null, createCanvas: canvasOf });
  return { drawn, px: c.getContext('2d').getImageData(0, 0, w, h).data };
};
const count = (px, test) => { let n = 0; for (let i = 0; i < px.length; i += 4) if (test(px[i], px[i + 1], px[i + 2], px[i + 3])) n += 1; return n; };
const sceneAt = (layer, w, h) => motionLayerScene(layer, { canvasWidth: w, canvasHeight: h, glyphs: exportGlyphs });
const finite = (v) => (typeof v === 'number' ? Number.isFinite(v) : Array.isArray(v) ? v.every(finite) : v && typeof v === 'object' ? Object.values(v).every(finite) : v !== undefined);

const STORY = MOTION_RECIPE_IDS.filter((id) => MOTION_RECIPES[id].story);
ok(STORY.length === 6 && STORY.every((id) => !MOTION_RECIPES[id].full && !MOTION_RECIPES[id].effect), `six story scenes, on a shelf of their own (${STORY.length})`);

// 1. They wait for every face they are set in, not only the first.
{
  const layer = createMotionLayer({ recipe: 'photoDesk' });
  ok(new Set(recipeFonts(MOTION_RECIPES.photoDesk).map((f) => f.font)).size === 2, 'two fonts');
  const held = createGlyphSource((file) => (/Anton/.test(file) ? new Promise(() => {}) : Promise.reject(new Error('gone'))));
  ok(!motionLayerGlyphsReady(layer, held), 'not ready with none in');
  loadMotionGlyphs([layer]);
  ok(motionLayerGlyphsReady(layer, exportGlyphs) && await prepareMotionLayer(layer, exportGlyphs), 'ready once all are in');
}

// 2. Sound in every frame, whatever is typed.
const LONG = 'Supercalifragilistic words that somebody really might type in here';
for (const id of STORY) {
  const def = MOTION_RECIPES[id];
  const texts = def.fields.filter((f) => f.type === 'text').map((f) => f.key);
  const all = (v) => Object.fromEntries(texts.map((k) => [k, v]));
  for (const [w, h] of [[108, 192], [192, 108], [108, 108]]) {
    for (const [name, params] of [['plain', {}], ['long', all(LONG)], ['tiny', all('!')], ['many', all('a b c d e f g h i j k l m n o p')]]) {
      const layer = createMotionLayer({ recipe: id, params }); const at = `${id} ${w}x${h} ${name}`;
      const scene = sceneAt(layer, w, h);
      ok(finite(scene) && new Set(scene.nodes.map((n) => n.id)).size === scene.nodes.length, `${at}: a sound scene`);
      ok(scene.nodes.filter((n) => n.kind === 'text').every((n) => n.text.size >= 8), `${at}: no words vanish`);
      for (const t of [0, 0.3, def.duration / 2, def.duration - 0.05]) {
        const { drawn, px } = draw(layer, w, h, t);
        ok(drawn && count(px, (r, g, b, a) => a < 250) === 0, `${at} at ${t}: it covers the frame`);
      }
    }
  }
  const layer = createMotionLayer({ recipe: id });
  const again = createMotionLayer({ recipe: id });
  ok(JSON.stringify(sceneAt(layer, 108, 192)) === JSON.stringify(sceneAt(again, 108, 192)), `${id}: the same settings always give the same scene`);
  const parts = normalizeMotionLayer({ ...layer, recipe: null, params: {}, scene: JSON.parse(JSON.stringify(sceneAt(layer, 108, 192))) });
  ok(Buffer.compare(Buffer.from(draw(layer, 108, 192, 2).px), Buffer.from(draw(parts, 108, 192, 2).px)) === 0, `${id}: as parts it draws the same`);
}

// 3. Words stay inside the frame once they have landed (drawn in a colour nothing else has).
for (const [id, keysOf, extra] of [['photoDesk', ['date'], { deskColor: '#000000' }], ['intoPicture', ['word', 'line'], { ending: 'colour' }], ['floatingWords', ['line'], { background: '#000000' }], ['oldTv', ['line'], { wallColor: '#000000', bodyColor: '#000000' }]]) {
  const magenta = (r, g, b) => r > 90 && b > 90 && g < Math.min(r, b) * 0.45;
  for (const [w, h] of [[216, 384], [384, 216], [240, 240]]) {
    for (const text of ['1872', 'Nobody ever discovered what truly happened']) {
      const layer = createMotionLayer({ recipe: id, params: { ...extra, ...Object.fromEntries(keysOf.map((k) => [k, text])), color: '#FF00FF' } });
      for (const t of id === 'floatingWords' ? [0.6, 1.2, 1.8, 2.4, 3, 4.4] : [2.6, MOTION_RECIPES[id].duration - 0.05]) {
        const { px } = draw(layer, w, h, t);
        let edge = 0; let any = 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (magenta(px[i], px[i + 1], px[i + 2])) { any += 1; if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) edge += 1; } }
        ok(any > 15 && edge === 0, `${id} ${w}x${h} "${text}" at ${t}: words seen (${any}) and none cut off (${edge})`);
      }
    }
  }
}

// 4. Pictures and settings.
{
  const pic = (recipe, params, t = 2.6) => draw(createMotionLayer({ recipe, params }), 216, 384, t).px;
  const red = (r, g, b) => r > 120 && g < r * 0.45 && b < r * 0.45; const blue = (r, g, b) => b > 120 && r < b * 0.45 && g < b * 0.45;
  ok(count(pic('photoDesk', { picture: 'image:blue', pictureRatio: 0.8 }), blue) > 5000, 'the photo is in its white border');
  ok(count(pic('tornWord', { picture: 'image:blue', pictureRatio: 0.8 }), blue) > 5000, 'the picture lies on the old paper');
  ok(count(pic('newsHeadline', { picture: 'image:blue', deskColor: '#000000' }), blue) === 0, 'the newspaper prints its photo without colour');
  const both = { back: 'image:red', backRatio: 1, front: 'image:blue', frontRatio: 0.6 };
  const early = pic('intoPicture', both, 2.6); const late = pic('intoPicture', both, 4.5); const stays = pic('intoPicture', { ...both, ending: 'colour' }, 4.5);
  ok(count(early, red) > 15000 && count(early, blue) > 10000, 'a back and a front picture');
  ok(count(late, red) === 0 && count(late, blue) > 10000, 'the back turns grey, the front keeps its colour');
  ok(count(stays, red) > 15000, 'unless it is asked to stay');
  ok(motionLayerPictureAssets([createMotionLayer({ recipe: 'intoPicture', params: both })]).map((p) => p.assetId).sort().join() === 'blue,red', 'both pictures go to the export');
  // The export only pulls the video's frames for a scene that says it shows them.
  let withVideo = 0;
  for (const id of MOTION_RECIPE_IDS) for (const params of [{}, { shows: 'video' }, { shows: 'pictures' }]) {
    const l = createMotionLayer({ recipe: id, params });
    await prepareMotionLayer(l, exportGlyphs);
    const scene = motionLayerScene(l, { canvasWidth: 1920, canvasHeight: 1080, glyphs: exportGlyphs });
    assert.ok(scene, `${id} builds`);
    if (!/"(media|source)":"video"/.test(JSON.stringify(scene))) continue;
    withVideo += 1; assert.ok(motionLayerShowsVideo(l), `${id} shows the video but does not say so, so it would export empty`);
  }
  ok(withVideo > 8, 'every scene that shows the video tells the export so');
  ok(motionLayerShowsVideo(createMotionLayer({ recipe: 'oldTv' })) && STORY.filter((id) => motionLayerShowsVideo(createMotionLayer({ recipe: id }))).length === 1, 'only the TV shows the video');
  ok(count(pic('oldTv', {}), (r, g, b) => g > 90 && r < g * 0.6 && b < g * 0.6) > 8000, 'and it plays on the screen');
  const yellow = (px) => count(px, (r, g, b) => r > 170 && g > 130 && b < 70);
  const marked = [0.9, 1.6, 2.4, 4.4].map((t) => yellow(pic('newsHeadline', { deskColor: '#000000' }, t)));
  ok(marked[0] === 0 && marked[1] > 0 && marked[2] > marked[1] && marked[3] > marked[2], `the headline is highlighted a line at a time (${marked})`);
  const desks = ['plain', 'grid', 'wood'].map((surface) => sceneAt(createMotionLayer({ recipe: 'tornWord', params: { surface } }), 108, 192).nodes.length);
  ok(new Set(['plain', 'grid', 'wood'].map((surface) => Buffer.from(pic('tornWord', { surface })).toString('base64'))).size === 3 && desks[2] > desks[0], 'three desks, three pictures');
  ok(createMotionLayer({ recipe: 'tornWord', params: { surface: 'lava' } }).params.surface === 'plain', 'an unknown desk falls back');
}
console.log(`✅ ${checks} checks passed`);
