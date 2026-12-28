/**
 * CUT A PICTURE OUT (V2.9.90, shared/objects/pictureCutout.js):
 *  1. which of the things found is the subject, and what comes with it;
 *  2. a plain background is known by its colour, a busy one is not;
 *  3. taps add and take away;
 *  4. the edge: no old background left in it, paper all round, trimmed or whole;
 *  5. the real models, on a drawn picture, find the subject and cut it clean.
 */
import assert from 'assert';
import { createCanvas } from '@napi-rs/canvas';
import {
  planSubject, plainBackdrop, rimShare, promptFor, maskHas, addMask, takeMask, thingAt, trimBox, edgeCrop, fitSize, cleanEdges, paperEdge, paperWidth,
  makeCutout, findSubject, tapSubject, loopMask, loopSubject, isEmptyMask, maskShare
} from '../shared/objects/pictureCutout.js';
import { openPicture } from './cutoutHarness.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; console.log(`✓ ${m}`); };
const thing = (cls, confidence, x, y, width, height) => ({ class: cls, confidence, box: { x, y, width, height } });

// 1 ── the subject
const horse = thing('horse', 0.8, 0.2, 0.3, 0.6, 0.5); const rider = thing('person', 0.6, 0.4, 0.1, 0.2, 0.4);
ok(planSubject([horse, rider]).length === 2, 'a rider comes with the horse');
ok(planSubject([horse, thing('person', 0.9, 0.02, 0.05, 0.04, 0.12)]).length === 1, 'someone small far behind does not');
ok(planSubject([thing('person', 0.9, 0.05, 0.2, 0.3, 0.7), thing('person', 0.9, 0.4, 0.2, 0.3, 0.7)]).length === 2, 'two people about as big are both kept');
ok(planSubject([thing('dining table', 0.9, 0, 0.3, 1, 0.7), thing('cup', 0.8, 0.4, 0.3, 0.3, 0.35)])[0].width === 0.3, 'the cup, not the table it is on');
ok(planSubject([thing('cat', 0.2, 0.2, 0.2, 0.6, 0.6)]).length === 0 && planSubject(null).length === 0, 'a guess is not a subject');

// 2 ── the background's colour
const W = 120; const H = 90;
const paint = (f) => { const d = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d.set([...f(x, y), 255], (y * W + x) * 4); return { data: d, width: W, height: H }; };
const disc = (x, y) => Math.hypot(x - 60, y - 45) < 25;
const plain = plainBackdrop(paint((x, y) => (disc(x, y) ? [200, 30, 30] : [250, 250, 248])));
ok(plain && Math.abs(plain.box.x * W - 35) <= 2 && Math.abs(plain.box.width * W - 50) <= 3, 'on a plain background, the box is round what is on it');
ok(plainBackdrop(paint((x, y) => [(x * 37) % 255, (y * 53) % 255, (x * y) % 255])) === null, 'a busy background is not called plain');
ok(plainBackdrop(paint(() => [9, 9, 9])) === null, 'an empty picture has no subject');
ok(rimShare(new Uint8Array(W * H).fill(255), W, H) === 1 && rimShare(plain.mask, W, H) === 0, 'a background runs along the rim, a subject does not');

// 3 ── prompts and taps
ok(JSON.stringify(promptFor({ point: { x: 0.5, y: 0.5 } }, 100, 80)) === JSON.stringify({ coords: [50, 40, 0, 0], labels: [1, -1] }), 'a tap alone is asked with the padding point the model wants');
ok(promptFor({ box: horse.box, point: { x: 0.5, y: 0.5 } }, 100, 100).labels.join() === '1,2,3', 'a tap on a known thing is asked with its box');
ok(thingAt([horse, rider], { x: 0.5, y: 0.35 }) === rider.box, 'the smallest thing under a tap is meant');
const box = (x0, y0, x1, y1) => { const m = new Uint8Array(W * H); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * W + x] = 255; return m; };
const a = box(10, 10, 60, 60); const b = box(55, 10, 90, 60);
const both = addMask(a, b);
ok(maskHas(both, W, H, { x: 0.1, y: 0.3 }) && maskHas(both, W, H, { x: 0.7, y: 0.3 }), 'a tap outside adds');
ok(!maskHas(takeMask(both, b, W, H), W, H, { x: 0.7, y: 0.3 }) && maskHas(takeMask(both, b, W, H), W, H, { x: 0.1, y: 0.3 }), 'a tap inside takes only that part away');
ok(isEmptyMask(takeMask(a, a, W, H)), 'taking away all of it leaves nothing, not a sliver');
const logitsOf = (m) => Float32Array.from(m, (v) => (v ? 5 : -5));
ok(maskShare(await tapSubject({ mask: null, point: { x: 0.3, y: 0.3 }, detections: [], width: W, height: H, outline: async () => ({ logits: logitsOf(a), iou: 1 }) })) > 0.2, 'the first tap starts the choice when nothing was found');
ok((await tapSubject({ mask: a, point: { x: 0.9, y: 0.9 }, detections: [], width: W, height: H, outline: async () => ({ logits: logitsOf(new Uint8Array(W * H)), iou: 0 }) })) === a, 'a tap that finds nothing changes nothing');
// A model that answers inside out on a plain background.
const inside = await findSubject({ frame: paint((x, y) => (disc(x, y) ? [0, 0, 0] : [255, 255, 255])), width: W, height: H, detect: async () => [], outline: async () => ({ logits: Float32Array.from(plain.mask, (v) => (v ? -5 : 5)), iou: 0.99 }) });
ok(maskHas(inside.mask, W, H, { x: 0.5, y: 0.5 }) && !maskHas(inside.mask, W, H, { x: 0.05, y: 0.05 }), 'an outline that comes back inside out is put right by the colour');

// 4 ── the picture
ok(fitSize(4000, 2000, 2400).width === 2400 && fitSize(300, 200, 2400).width === 300, 'made smaller to fit, never bigger');
const red = paint((x, y) => (disc(x, y) ? [200, 30, 30] : [20, 220, 20])); const alpha = new Uint8Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const d = Math.hypot(x - 60, y - 45); alpha[y * W + x] = Math.round(255 * Math.max(0, Math.min(1, (26 - d) / 2))); const m = alpha[y * W + x] / 255; const i = (y * W + x) * 4; red.data[i] = 200 * m + 20 * (1 - m); red.data[i + 1] = 30 * m + 220 * (1 - m); }
const before = red.data.slice(); cleanEdges(red.data, alpha, W, H);
let green = 0; let was = 0; let soft = 0;
for (let i = 0; i < W * H; i++) if (alpha[i] > 20 && alpha[i] < 200) { soft++; green += red.data[i * 4 + 1]; was += before[i * 4 + 1]; }
ok(soft > 50 && green / soft < 60 && was / soft > 90, `the old background's green is gone from the soft edge (${Math.round(was / soft)} to ${Math.round(green / soft)}; the subject has 30)`);
const R = paperWidth(W, H); const p = red.data.slice(); paperEdge(p, W, H);
const px = (d, x, y) => [...d.slice((y * W + x) * 4, (y * W + x) * 4 + 4)];
ok(px(p, 60 + 26 + Math.round(R * 0.5), 45)[3] > 240 && px(p, 60 + 26 + Math.round(R * 0.5), 45)[1] > 235 && px(p, 60 + 26 + R * 3, 45)[3] === 0, 'paper runs round the shape, and stops');
ok(px(p, 60, 45).join() === px(red.data, 60, 45).join(), 'the subject itself is untouched by the paper');
ok(trimBox(new Uint8Array(20), 5, 4) === null && edgeCrop(new Uint8Array(20), 5, 4) === null, 'nothing chosen has no box');

const src = createCanvas(600, 450); const sc = src.getContext('2d'); sc.fillStyle = '#1c8'; sc.fillRect(0, 0, 600, 450); sc.fillStyle = '#b22'; sc.fillRect(150, 100, 200, 250);
const crop = async (part, w, h) => { const c = createCanvas(w, h).getContext('2d'); c.drawImage(src, part.x * 600, part.y * 450, part.width * 600, part.height * 450, 0, 0, w, h); return c.getImageData(0, 0, w, h).data; };
const args = { mask: box(30, 20, 70, 70), maskWidth: W, maskHeight: H, width: 600, height: 450, crop, matte: null };
const cut = await makeCutout(args);
ok(Math.abs(cut.width - 200) <= 8 && Math.abs(cut.height - 250) <= 8 && Math.abs(cut.place.x * 600 - 150) <= 5, 'trimmed to the subject, and it knows where it was');
const whole = await makeCutout({ ...args, whole: true });
ok(whole.width === 600 && whole.height === 450 && whole.data[3] === 0 && whole.data[(225 * 600 + 250) * 4 + 3] === 255 && whole.data[(225 * 600 + 500) * 4 + 3] === 0, 'whole: the size of the original, so it can take its place');
const odd = await makeCutout({ ...args, width: 601, height: 449, whole: true, mask: box(33, 21, 71, 68) });
ok(odd.width === 601 && odd.height === 449, 'whole is the exact size, whatever the size');
const withPaper = await makeCutout({ ...args, paper: true });
ok(withPaper.width > cut.width && withPaper.height > cut.height, 'paper adds its border outside the subject');
ok(await makeCutout({ ...args, mask: new Uint8Array(W * H) }) === null, 'nothing chosen makes nothing');

// Drawn round by hand: kept as drawn, a second line adds, a line inside takes away.
{ const ring = (x0, y0, x1, y1) => loopMask([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], W, H);
  const a = ring(0.2, 0.2, 0.6, 0.7); ok(maskHas(a, W, H, { x: 0.4, y: 0.4 }) && !maskHas(a, W, H, { x: 0.7, y: 0.4 }) && Math.abs(maskShare(a) - 0.2) < 0.02, 'what the line goes round');
  const both = loopSubject({ mask: a, loop: ring(0.5, 0.2, 0.9, 0.7) }); ok(maskHas(both, W, H, { x: 0.8, y: 0.4 }) && maskHas(both, W, H, { x: 0.3, y: 0.4 }), 'a second one adds');
  const less = loopSubject({ mask: both, loop: ring(0.3, 0.3, 0.5, 0.5) }); ok(!maskHas(less, W, H, { x: 0.4, y: 0.4 }) && maskHas(less, W, H, { x: 0.25, y: 0.4 }), 'one inside takes away');
  ok(loopSubject({ mask: a, loop: loopMask([{ x: 0.1, y: 0.1 }, { x: 0.101, y: 0.1 }], W, H) }) === a, 'a slip of the finger does nothing');
  const wrong = await makeCutout({ ...args, mask: a, exact: a, matte: async (m) => new Uint8Array(m.width * m.height) }); ok(wrong && wrong.data[(Math.floor(wrong.height / 2) * wrong.width + Math.floor(wrong.width / 2)) * 4 + 3] === 255, 'and it stays as drawn, whatever the edge finder says'); }

// 5 ── the real models: a mug on a table-top of stripes.
const c = createCanvas(640, 480); const g = c.getContext('2d');
for (let x = 0; x < 640; x += 40) { g.fillStyle = (x / 40) % 2 ? '#6f8fb0' : '#88a8c4'; g.fillRect(x, 0, 40, 480); }
g.strokeStyle = '#a62c1c'; g.lineWidth = 26; g.beginPath(); g.arc(425, 250, 52, 0, 7); g.stroke();
g.fillStyle = '#c23a26'; g.fillRect(220, 140, 200, 230); g.beginPath(); g.ellipse(320, 370, 100, 24, 0, 0, 7); g.fill(); g.fillStyle = '#7a1c10'; g.beginPath(); g.ellipse(320, 140, 100, 24, 0, 0, 7); g.fill();
const pic = await openPicture(c.toBuffer('image/png')); const size = { width: pic.outlineWidth, height: pic.outlineHeight };
const found = await findSubject({ ...pic, ...size });
ok(found.mask && maskHas(found.mask, size.width, size.height, { x: 0.5, y: 0.6 }) && !maskHas(found.mask, size.width, size.height, { x: 0.1, y: 0.1 }) && !maskHas(found.mask, size.width, size.height, { x: 0.9, y: 0.9 }), `the models find it by themselves (${found.how})`);
const real = await makeCutout({ ...pic, mask: found.mask, maskWidth: size.width, maskHeight: size.height });
let solid = 0; let off = 0; for (let i = 0; i < real.data.length; i += 4) if (real.data[i + 3] > 200) { solid++; if (real.data[i + 2] > 120) off++; }
ok(solid > 40000 && off / solid < 0.01, `and cut it clean (${((off / solid) * 100).toFixed(2)}% of what is kept is background)`);
const less = await tapSubject({ mask: found.mask, point: { x: 0.5, y: 0.6 }, detections: found.detections, ...size, outline: pic.outline });
ok(maskShare(less) < maskShare(found.mask) * 0.6, 'a tap on it takes it away');

console.log(`\nPicture cut-out: ${checks} checks passed.`);
process.exit(0);
