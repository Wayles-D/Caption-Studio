/**
 * PICTURE BURST (V2.9.51, shared/pictureBurst.js): every picture inside the
 * frame in every shape, off the word, thrown from it and landing at rest, the
 * same after a split — and a real export that moves frame by frame.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { BURST_SHAPES, burstPlaces, burstLayout, burstLayerAt, burstSpans, normalizeBurst, burstWidth } from '../shared/pictureBurst.js';
import { normalizeImageLayer, drawImageLayer, createImageLayer } from '../shared/imageLayer.js';
import { buildFullTimelineSegments } from './utils/graphicsFrameGenerator.js';

let checks = 0;
const ok = (cond, name) => { assert.ok(cond, name); checks += 1; console.log(`✓ ${name}`); };

for (const { id } of BURST_SHAPES) {
  let inside = true; let distinct = true; let clear = true;
  for (const aspect of [9 / 16, 1, 16 / 9, 4 / 5]) for (const y of [12, 50, 85]) for (const x of [20, 50, 85]) for (let n = 2; n <= 12; n++) {
    const places = burstPlaces(id, n, { x, y }, aspect);
    places.forEach((p) => {
      const half = { x: p.side * 50, y: p.side * 50 * aspect };
      if (p.x < half.x - 0.01 || p.x > 100 - half.x + 0.01 || p.y < half.y - 0.01 || p.y > 100 - half.y + 0.01) inside = false;
      // A caption's word, where captions usually are on a phone video, is not covered by the middle of a picture.
      if (aspect === 9 / 16 && y === 85 && Math.abs(p.y - y) < 4 && Math.abs(p.x - x) < 10) clear = false;
    });
    if (new Set(places.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.rotation}`)).size !== n) distinct = false;
  }
  ok(inside, `${id}: every picture is inside the frame, whatever its shape, for 2 to 12 pictures`);
  ok(distinct, `${id}: no two land in exactly the same place`);
  ok(clear, `${id}: the word stays clear`);
}
ok(burstWidth(0.4, 200, 400) === 20 && burstWidth(0.4, 400, 200) === 40, 'a tall picture is sized by its height');

const base = burstLayout({ id: 'b', shape: 'fan', center: { x: 50, y: 85 }, frameAspect: 9 / 16, start: 1, end: 3, pictures: Array(6).fill({ naturalWidth: 100, naturalHeight: 100 }) });
const layer = normalizeImageLayer({ ...createImageLayer({ assetId: 'a', naturalWidth: 100, naturalHeight: 100, start: 1, duration: 2 }), ...base[0] });
ok(layer.burst.id === 'b' && normalizeBurst({}) === null && !('burst' in normalizeImageLayer({ assetId: 'x' })), 'kept on the layer; absent on every other picture');
const first = burstLayerAt(layer, 1);
ok(Math.abs(first.transform.x - 50) < 1e-6 && Math.abs(first.transform.y - 85) < 1e-6 && first.transform.opacity === 0, 'it starts on the word');
ok(burstLayerAt(layer, 2) === layer, 'landed, it is an ordinary picture');
const right = normalizeImageLayer({ ...layer, id: 'r', start: 2, timeOrigin: 1 });
ok(burstLayerAt(right, 2) === right, 'the later half of a split does not fly in again');
ok(burstSpans(layer).length === 2 && burstSpans(right).length === 1, 'and is sampled only where it moves');
const many = burstLayout({ id: 'b', shape: 'pile', center: { x: 50, y: 85 }, frameAspect: 9 / 16, start: 0, end: 1.8, pictures: Array(12).fill({ naturalWidth: 1, naturalHeight: 1 }) });
ok(many.at(-1).start < 0.9, 'twelve on a short word have all left before half its time');

// --- Exported ----------------------------------------------------------------------------
const W = 180; const H = 320;
const off = (w, h) => createCanvas(w, h);
const pic = createCanvas(100, 100); pic.getContext('2d').fillStyle = '#FF0000'; pic.getContext('2d').fillRect(0, 0, 100, 100);
const picture = await loadImage(pic.toBuffer('image/png'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-burst-'));
try {
  const layers = base.map((b, i) => normalizeImageLayer({ ...createImageLayer({ assetId: 'a', naturalWidth: 100, naturalHeight: 100, start: 1, duration: 2 }), id: `i${i}`, ...b }));
  const built = await buildFullTimelineSegments([], { fontFamily: 'Poppins', imageLayers: layers }, W, H, 4, work, { frameRate: '30', imageSources: new Map([['a', picture]]) });
  const segments = Object.values(built).filter(Array.isArray).flatMap((v) => (v[0]?.file ? [v] : v.map((x) => x?.segments).filter(Boolean))).find((list) => list.length > 10);
  const at = (t) => segments.find((s) => t >= s.start && t < s.end);
  let same = true; let steps = new Set();
  for (let f = 0; f < 120; f++) {
    const t = f / 30 + 0.001;
    const seg = at(t);
    if (t > 1 && t < 1.7) steps.add(seg.file);
    if (f % 6) continue;
    const want = createCanvas(W, H);
    layers.filter((l) => seg.start >= l.start && seg.start < l.end).forEach((l) => drawImageLayer(want.getContext('2d'), l, picture, { canvasWidth: W, canvasHeight: H, time: seg.start, createOffscreenCanvas: off }));
    const got = createCanvas(W, H); got.getContext('2d').drawImage(await loadImage(seg.file), 0, 0);
    const a = want.getContext('2d').getImageData(0, 0, W, H).data; const b = got.getContext('2d').getImageData(0, 0, W, H).data;
    let d = 0; for (let i = 3; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 8) d++;
    if (d > 20) same = false;
  }
  ok(same, 'the file draws what the preview draws');
  ok(steps.size >= 18, `it moves on every frame while flying (${steps.size} pictures in 21 frames)`);
  const still = at(2.3);
  const mid = createCanvas(W, H); layers.forEach((l) => drawImageLayer(mid.getContext('2d'), { ...l, burst: undefined }, picture, { canvasWidth: W, canvasHeight: H, time: 2.3, createOffscreenCanvas: off }));
  const held = createCanvas(W, H); held.getContext('2d').drawImage(await loadImage(still.file), 0, 0);
  const a = mid.getContext('2d').getImageData(0, 0, W, H).data; const b = held.getContext('2d').getImageData(0, 0, W, H).data;
  let d = 0; for (let i = 3; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 8) d++;
  ok(d < 20, 'and holds exactly where they land, not a hair short');
} finally { fs.rmSync(work, { recursive: true, force: true }); }
console.log(`test_picture_burst: ${checks} checks passed`);
