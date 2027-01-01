/** THE FLYING CAMERA (V2.9.138): shared/motionStudio/flightScenes.js. */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { cleanStops, flightTimes, EXAMPLE_STOPS, FLIGHT_STYLES, MAX_STOPS } from '../shared/motionStudio/flightScenes.js';
import { mainColour } from '../shared/motionStudio/mainColour.js';
import { evaluateProp } from '../shared/motionStudio/props.js';
import { evaluateScene } from '../shared/motionStudio/scene.js';
import { perspectiveDistance } from '../shared/transform3d.js';
import { depthOf } from '../shared/motionStudio/space3d.js';
import { MOTION_RECIPES, createMotionLayer, normalizeMotionLayer, motionLayerScene, motionLayerPictureAssets, motionPictureId, recipeFonts, drawMotionLayer } from '../shared/motionLayer.js';
import { SET_BY_HAND } from '../shared/motionStudio/ai/plan.js';
import { exportGlyphs } from './utils/motionGlyphs.js';

globalThis.Path2D ??= Path2D;
let checks = 0; const ok = (c, m) => { assert.ok(c, m); checks += 1; };
for (const f of recipeFonts(MOTION_RECIPES.flight)) await exportGlyphs.ready(f.font, f.weight);
const stop = (i, more = {}) => ({ source: i % 3 === 2 ? '' : `image:p${i}`, ratio: [0.7, 1.6, 1][i % 3], text: `Stop number ${i + 1}`, word: '', stay: 'normal', ...more });
const list = (n) => Array.from({ length: n }, (_, i) => stop(i));
const flight = (params = {}, duration = 9, extra = {}) => createMotionLayer({ recipe: 'flight', start: 0, duration, params, ...extra });
const sceneOf = (layer, canvasWidth = 1080, canvasHeight = 1920) => motionLayerScene(layer, { canvasWidth, canvasHeight, glyphs: exportGlyphs });

{ // The stops: safe, kept in order, saved and opened the same.
  ok(JSON.stringify(cleanStops(undefined, motionPictureId)) === JSON.stringify(EXAMPLE_STOPS) && cleanStops([], motionPictureId).length === 0, 'examples only when there never were any');
  const odd = cleanStops([null, 4, { source: 'video', ratio: 'x', text: '  two   words ', stay: 'forever' }, { source: 'image:a', ratio: 1.5, text: 'z'.repeat(200) }, ...list(30)], motionPictureId);
  ok(odd.length === MAX_STOPS && odd[0].source === '' && odd[0].ratio === 1 && odd[0].text === 'two words ' && odd[0].stay === 'normal' && odd[1].source === 'image:a' && odd[1].text.length === 60, 'cleaned');
  const l = flight({ stops: list(4) }); ok(JSON.stringify(normalizeMotionLayer(JSON.parse(JSON.stringify(l)))) === JSON.stringify(l), 'saved and opened');
  ok(motionLayerPictureAssets([l]).map((a) => a.assetId).join() === 'p0,p1,p3', 'the export is sent its pictures'); ok(SET_BY_HAND.includes('flight'), 'not picked by Describe it');
}
{ // When it gets there: in order, within the clip, longer where asked, on the word when it follows the voice.
  for (const n of [1, 2, 3, 7, 12]) for (const D of [0.2, 1, 3, 9, 60]) for (const all of [true, false]) {
    const { stops, show } = flightTimes(list(n), D, { all }); let t = 0; for (const s of stops) { assert.ok(s.at >= t - 1e-6 && s.leave >= s.at - 1e-6 && s.leave <= D + 1e-3, `${n} ${D}`); t = s.leave; } ok(stops[0].at === 0 && (all ? show < D && show >= stops.at(-1).at : show === null), 'in order, in time');
  }
  const long = flightTimes([stop(0), stop(1, { stay: 'long' }), stop(2)], 10, {}).stops; ok(long[1].leave - long[1].at > 1.5 * (long[0].leave - long[0].at), 'it stays longer');
  const heard = 'so first came alpha and later on beta then finally gamma'.split(' ').map((w, i) => ({ w, t: i * 0.7, e: i * 0.7 + 0.5 }));
  const said = flightTimes([stop(0), stop(1, { word: 'alpha' }), stop(2, { text: 'Beta' }), stop(3, { word: 'not said' }), stop(4, { word: 'gamma' })], 9, { heard }).stops.map((s) => s.at);
  ok(Math.abs(said[1] - 2) < 0.01 && Math.abs(said[2] - 4.8) < 0.01 && Math.abs(said[4] - 6.9) < 0.01, `on its word ${said}`); ok(said[3] > said[2] && said[3] < said[4], 'one not said sits between');
  const back = flightTimes([stop(0), stop(1, { word: 'gamma' }), stop(2, { word: 'alpha' })], 9, { heard }).stops.map((s) => s.at); ok(back[2] > back[1], 'never backwards');
}
/** Where a stop's middle lands on the frame, and how far off it is (1 = as made). */
const landing = (scene, id, t) => {
  const { resolved } = evaluateScene(scene, t, {}); const r = resolved.get(id); const w = r.world3; const P = resolved.view.P; const p = [w[3], w[7], w[11], 1];
  const [X, Y, W] = [0, 4, 8].map((o) => P[o] * p[0] + P[o + 1] * p[1] + P[o + 2] * p[2] + P[o + 3]); return { x: X / W, y: Y / W, w: W, opacity: r.opacity, z: depthOf(w) };
};
{ // In every flight, every shape: the stop it is at is in the middle, seen, and big; at the end all of them are in the frame.
  for (const [style] of FLIGHT_STYLES) for (const [cw, ch] of [[1080, 1920], [1920, 1080], [1080, 1080]]) for (const n of [1, 2, 5, 12]) {
    const stops = list(n); const scene = sceneOf(flight({ stops, style, title: 'All of it' }, 14), cw, ch); const times = flightTimes(stops, 14, { all: n > 1, title: 'All of it' });
    const text = JSON.stringify(scene); ok(!text.includes('NaN') && !text.includes('undefined') && !/e-\d/.test(text), `${style} ${n} numbers`); ok(new Set(scene.nodes.map((x) => x.id)).size === scene.nodes.length, 'names');
    times.stops.forEach((s, i) => { for (const t of [s.at, (s.at + s.leave) / 2]) { const at = landing(scene, `stop-${i + 1}`, t); assert.ok(Math.abs(at.x - scene.width / 2) < scene.width * 0.09 && Math.abs(at.y - scene.height / 2) < scene.height * 0.09 && at.opacity > 0.98, `${style} ${cw}x${ch} ${n}: stop ${i + 1} at ${t}: ${JSON.stringify(at)}`); } }); checks += 1;
    if (n > 1) for (let i = 0; i < n; i++) { const at = landing(scene, `stop-${i + 1}`, 13.99); assert.ok(at.x > 0 && at.x < scene.width && at.y > 0 && at.y < scene.height && at.opacity > 0.98, `${style} ${cw}x${ch} ${n}: all of them, ${i + 1} ${JSON.stringify(at)}`); } checks += 1;
  }
}
{ // Nothing is drawn as it goes through the lens, and the camera never jumps.
  for (const [style] of FLIGHT_STYLES) {
    const scene = sceneOf(flight({ stops: list(6), style }, 12)); let before = null;
    for (let t = 0; t < 12; t += 1 / 30) {
      const { resolved } = evaluateScene(scene, t, {}); const f = resolved.view.f; for (let i = 1; i <= 6; i++) { const at = landing(scene, `stop-${i}`, t); assert.ok(at.opacity < 0.02 || at.w > f * 0.28, `${style} ${t}: stop ${i} in the lens`); }
      const cam = resolved.view.V; if (before) assert.ok(Math.hypot(cam[3] - before[3], cam[7] - before[7], cam[11] - before[11]) < 1080, `${style} jumps at ${t}`); before = cam;
    } checks += 1;
  }
}
{ // Like a gimbal (V2.9.146): straight above, then low, all the way round, and straight above again; they stand up and lie down.
  const scene = sceneOf(flight({ stops: list(6).map((s) => ({ ...s, source: 'image:p' })), style: 'gimbal' }, 12)); const by = (id) => scene.nodes.find((x) => x.id === id).transform; const at = (id, k, t) => evaluateProp(by(id)[k], t);
  const { stops: T } = flightTimes(list(6), 12, {}); const mid = (T[2].at + T[2].leave) / 2; ok(at('middle', 'rotateX', 0) < 20 && at('middle', 'rotateX', mid) > 70 && at('middle', 'rotateX', 11.99) < 3, 'above, low, above');
  ok(at('floor', 'rotation', 0) - at('floor', 'rotation', 11.99) > 360, 'all the way round'); ok(at('stop-3', 'rotateX', mid) < -80 && Math.abs(at('stop-3', 'rotateX', 0)) < 1 && Math.abs(at('stop-3', 'rotateX', 11.99)) < 1, 'stands up, lies down');
  let still = 0; for (let t = 0.1; t < T[5].leave; t += 0.1) if (Math.abs(at('floor', 'rotation', t) - at('floor', 'rotation', t - 0.1)) < 0.15) still += 1; ok(still < 4, `never stands still ${still}`);
  // The light on the floor never reaches the lens (it would blink out there).
  for (let t = 0; t < 12; t += 0.1) { const near = at('camera', 'z', t); const tip = (at('middle', 'rotateX', t) * Math.PI) / 180; const dist = perspectiveDistance(80, 1080) - near; assert.ok(1000 * at('floor-light', 'scale', t) * Math.SQRT2 * Math.sin(tip) < dist * 0.9, `light ${t}`); } checks += 1;
  ok(scene.nodes.some((x) => x.id === 'stop-1-back') && sceneOf(flight({ stops: list(3), style: 'gimbal', behind: 'video' })).background == null, 'backs, and over the video');
}
{ // Every look draws, on any shape, blank or full, with and without pictures.
  const photo = createCanvas(60, 40); photo.getContext('2d').fillRect(0, 0, 60, 40); const media = (s) => (motionPictureId(s) ? { image: photo, width: 60, height: 40 } : null);
  for (const look of ['plain', 'print', 'card', 'news']) for (const [cw, ch] of [[270, 480], [480, 270]]) for (const stops of [list(4), [], [stop(0, { text: '' })], [stop(2, { text: '' }), stop(2, { text: 'A much longer line that has to be broken up to fit in' })]]) for (const style of ['past', 'trail', 'gimbal']) {
    const layer = flight({ stops, look, style, colours: 'grey', behind: 'video' }, 3); for (const time of [0, 1.4, 2.9]) { const c = createCanvas(cw, ch); assert.ok(drawMotionLayer(c.getContext('2d'), layer, { canvasWidth: cw, canvasHeight: ch, time, glyphs: exportGlyphs, createCanvas, media })); } checks += 1;
  }
  // A photo keeps its own shape on every paper: a tall one never loses its head.
  for (const look of ['plain', 'print', 'card', 'news']) for (const ratio of [0.62, 0.75, 1, 1.4]) for (const [cw, ch] of [[1080, 1920], [1920, 1080]]) { const { w, h } = sceneOf(flight({ stops: [stop(0, { ratio }), stop(1)], look }), cw, ch).nodes.find((x) => x.id === 'stop-1-picture').shape; assert.ok(Math.abs(w / h / ratio - 1) < 0.03, `${look} ${ratio} ${cw}: ${w}x${h}`); } checks += 1;
  ok(!sceneOf(flight({ behind: 'video' })).background && sceneOf(flight()).background, 'the video, or a colour');
  const has = (p, id) => sceneOf(flight({ stops: list(4), ...p })).nodes.some((x) => x.id.startsWith(id)); ok(has({ style: 'trail' }, 'way-') && !has({ style: 'trail', lines: 'off' }, 'way-') && !has({ style: 'past' }, 'way-'), 'the line'); ok(has({ title: 'Us' }, 'title') && !has({ title: 'Us', ending: 'last' }, 'title'), 'the title');
}
{ // Their own colours (V2.9.144): each stop's behind it while the camera is there, words alone keep the last one, pale at the end.
  const stops = [stop(0, { tone: '#E0C020' }), stop(2, { tone: '#123456' }), stop(1, { tone: '#2060D0' })]; const layer = flight({ stops, behind: 'own', title: 'All' }, 10); ok(layer.params.stops[1].tone === '', 'no picture, no colour of its own');
  const scene = sceneOf(layer); const { stops: T } = flightTimes(layer.params.stops, 10, {}); const at = (t) => evaluateProp(scene.background.color, t); const near = (a, b) => [1, 3, 5].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) < 45);
  ok(near(at(T[0].at), '#E0C020') && near(at(T[1].at), '#E0C020') && near(at(T[2].at), '#2060D0') && near(at(9.99), '#FFFFFF'), 'the colours');
  // Out of its photo: the cut-out is sent along, sits nearer, and the photo's top is lower.
  const out = flight({ stops: [stop(0, { front: 'image:cut', lift: 0.3 }), stop(1, { front: 'video', lift: 9 })] }); ok(out.params.stops[1].front === '' && out.params.stops[1].lift === 0, 'only a picture stands out');
  ok(motionLayerPictureAssets([out]).some((a) => a.assetId === 'cut'), 'the export is sent the cut-out'); const nodes = sceneOf(out).nodes; ok(nodes.find((x) => x.id === 'stop-1-front').transform.z < 0 && !nodes.some((x) => x.id === 'stop-2-front'), 'nearer');
  ok(!sceneOf(flight({ stops: [stop(0, { front: 'image:cut', lift: 0.3 })], look: 'card' })).nodes.some((x) => x.id.endsWith('-front')), 'not on paper');
}
{ // The colour a picture is remembered by: the strong one, not the average.
  const px = (list) => new Uint8ClampedArray(list.flatMap(([c, n]) => Array.from({ length: n }, () => [...c, 255]).flat()));
  ok(/^#F/.test(mainColour(px([[[240, 200, 30], 50], [[60, 60, 60], 50]]))), 'the yellow'); ok(mainColour(px([[[128, 128, 128], 100]])) === '#807F7C', 'grey stays grey'); ok(mainColour(new Uint8ClampedArray(16)) === '', 'nothing there');
}
console.log(`flight: ${checks} checks passed`);
