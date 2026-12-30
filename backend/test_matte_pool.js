/**
 * THE FINE EDGE (V2.9.96, shared/objects/edgeFinder.js and matteCore.js): our
 * own, with no trained model. Checked on drawn pictures, where the true answer
 * is known:
 *  1. hair over a photo-like background: far closer than the outline alone,
 *     for a picture and for a frame of a video, and no pinholes inside;
 *  2. a plain hard edge: nearly exact;
 *  3. a checked coat on a white wall keeps its white checks;
 *  4. a line in the background that touches the subject is not taken for a hair;
 *  5. subject and background of one colour: the outline is kept;
 *  6. nothing to work out, odd sizes and a subject that fills the picture;
 *  7. the pool's size follows the device (cores and memory).
 */
import assert from 'assert';
import { matteEdge, trimapFor } from '../shared/objects/matteCore.js';
import { poolSize } from '../src/js/objects/mattePool.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; console.log(`✓ ${m}`); };

let seed = 11;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

const W = 300; const H = 360; const HEAD = { x: 150, y: 200, r: 85 };
const inHead = (x, y) => Math.hypot(x - HEAD.x, y - HEAD.y) < HEAD.r;
/** How much of each pixel the head covers (and its hair), 0-1. */
function cover({ hairs = 0 } = {}) {
  const Z = 3; const big = new Uint8Array(W * Z * H * Z);
  for (let y = 0; y < H * Z; y++) for (let x = 0; x < W * Z; x++) if (inHead(x / Z, y / Z)) big[y * W * Z + x] = 1;
  for (let k = 0; k < hairs; k++) {
    const a = random() * Math.PI * 2; const long = 5 + random() * 11; const bend = (random() - 0.5) * 0.9;
    for (let s = -3; s < long; s += 0.15) {
      const t = a + bend * (s / long); const x = HEAD.x + Math.cos(a) * HEAD.r + Math.cos(t) * s; const y = HEAD.y + Math.sin(a) * HEAD.r + Math.sin(t) * s;
      for (let v = 0; v < 2; v++) for (let u = 0; u < 2; u++) { const X = Math.round(x * Z) + u; const Y = Math.round(y * Z) + v; if (X >= 0 && Y >= 0 && X < W * Z && Y < H * Z) big[Y * W * Z + X] = 1; }
    }
  }
  const out = new Float32Array(W * H);
  for (let y = 0; y < H * Z; y++) for (let x = 0; x < W * Z; x++) out[Math.floor(y / Z) * W + Math.floor(x / Z)] += big[y * W * Z + x] / (Z * Z);
  return out;
}
/** The picture, and the outline as the follow model gives it: coarse, and without the hair. */
function scene(truth, subject, behind) {
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; const f = subject(x, y); const b = behind(x, y);
    for (let c = 0; c < 3; c++) rgba[i * 4 + c] = f[c] * truth[i] + b[c] * (1 - truth[i]) + (random() - 0.5) * 5;
    rgba[i * 4 + 3] = 255;
  }
  const cw = W / 3; const ch = H / 3; const coarse = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) coarse[y * cw + x] = inHead(x * 3 + 1 + 2 * Math.sin(y / 5), y * 3 + 1 + 2 * Math.sin(x / 6)) ? 255 : 0;
  return { rgba, width: W, height: H, coarse, coarseWidth: cw, coarseHeight: ch };
}
/** How far off, on average, over the band: percent. The plain outline's own figure beside it. */
function off(alpha, truth, q) {
  const { tri, solid } = trimapFor(q.coarse, q.coarseWidth, q.coarseHeight, W, H); let a = 0; let plain = 0; let n = 0;
  for (let i = 0; i < W * H; i++) if (tri[i] === 1) { a += Math.abs(alpha[i] / 255 - truth[i]); plain += Math.abs(solid[i] - truth[i]); n++; }
  return { a: (a / n) * 100, plain: (plain / n) * 100 };
}
const garden = (x, y) => [150 + 50 * Math.sin(x / 40), 170 + 40 * Math.sin(y / 33 + x / 90), 120 + 40 * Math.cos((x + y) / 50)];
const skin = () => [70, 42, 30];
const pct = (v) => v.toFixed(1);

// 1. Hair.
{
  for (const hairs of [60, 120, 200]) {
    const truth = cover({ hairs }); const q = scene(truth, skin, garden); const { alpha } = matteEdge(q); const e = off(alpha, truth, q);
    ok(e.a < e.plain * 0.4, `${hairs} hairs: ${pct(e.a)}% off, where the outline alone is ${pct(e.plain)}% off`);
  }
}
{
  const truth = cover({ hairs: 120 }); const q = scene(truth, skin, garden); const { alpha } = matteEdge({ ...q, steady: true }); const e = off(alpha, truth, q);
  ok(e.a < e.plain * 0.4, `a frame of a video: ${pct(e.a)}% off (outline ${pct(e.plain)}%)`);
  // Light specks on the subject, near its edge, the colour of what is behind it.
  const spots = scene(cover(), (x, y) => (x % 9 === 0 && y % 9 === 0 ? garden(x, y) : skin()), garden); const cut = matteEdge(spots).alpha;
  let least = 255; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.hypot(x - HEAD.x, y - HEAD.y) < HEAD.r - 7) least = Math.min(least, cut[y * W + x]);
  ok(least > 150, `a speck inside the subject is not a hole (${least} of 255 at the least)`);
}
// 2. A hard edge.
{
  const truth = cover(); const q = scene(truth, skin, garden); const { alpha } = matteEdge(q); const e = off(alpha, truth, q);
  ok(e.a < 1, `a hard edge: ${pct(e.a)}% off (outline ${pct(e.plain)}%)`);
}
// 3. White checks against a white wall.
{
  const truth = cover(); const checked = (x, y) => ((Math.floor(x / 5) + Math.floor(y / 5)) % 2 ? [226, 225, 222] : [50, 50, 54]);
  const q = scene(truth, checked, () => [232, 231, 228]); const { alpha } = matteEdge(q);
  let kept = 0; let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const d = Math.hypot(x - HEAD.x, y - HEAD.y); if (d < HEAD.r - 5 && d > HEAD.r - 14 && checked(x, y)[0] > 200) { n++; if (alpha[y * W + x] > 200) kept++; } }
  ok(kept / n > 0.93, `a checked coat on a white wall: ${pct((kept / n) * 100)}% of its white checks near the edge are kept`);
}
// 4. A faint line behind, running into the subject.
{
  const truth = cover(); const q = scene(truth, skin, (x, y) => (Math.abs(y - 200) < 1 ? garden(x, y).map((v) => v * 0.62) : garden(x, y))); const { alpha } = matteEdge(q);
  let most = 0; for (let y = 197; y <= 203; y++) for (let x = 46; x <= 57; x++) most = Math.max(most, alpha[y * W + x]);
  ok(most < 40, `a line behind the subject fades out within a few pixels of it (${most} of 255 left)`);
}
// 5. One colour on both sides.
{
  const truth = cover(); const grey = () => [120, 120, 120]; const q = scene(truth, grey, grey); const { alpha } = matteEdge(q); const e = off(alpha, truth, q);
  ok(e.a < 13, `the same colour on both sides: it stays with the outline (${pct(e.a)}% off)`);
}
// 6. The ends of the range.
{
  const empty = matteEdge({ rgba: new Uint8ClampedArray(300 * 300 * 4), width: 300, height: 300, coarse: new Uint8Array(64 * 64), coarseWidth: 64, coarseHeight: 64 });
  ok(empty.band === 0 && empty.alpha.every((v) => v === 0), 'nothing found: nothing is worked out, the mask stays empty');
  const full = matteEdge({ rgba: new Uint8ClampedArray(64 * 40 * 4).fill(90), width: 64, height: 40, coarse: new Uint8Array(16).fill(255), coarseWidth: 4, coarseHeight: 4 });
  ok(full.alpha.every((v) => v === 255), 'a subject that fills the picture stays whole');
  // Tiny, and a band with no sure inside at all.
  const speck = new Uint8Array(33 * 47); for (let y = 20; y < 24; y++) for (let x = 14; x < 18; x++) speck[y * 33 + x] = 255;
  const small = matteEdge({ rgba: Uint8ClampedArray.from({ length: 33 * 47 * 4 }, () => random() * 255), width: 33, height: 47, coarse: speck, coarseWidth: 33, coarseHeight: 47 });
  ok(small.alpha.length === 33 * 47 && small.alpha[0] === 0, 'an odd size and a speck of a subject do not break it');
  const truth = cover(); const q = scene(truth, skin, garden); const a = matteEdge(q).alpha; const b = matteEdge(q).alpha;
  ok(a[HEAD.y * W + HEAD.x] === 255 && a[5 * W + 5] === 0 && a.every((v, i) => v === b[i]), 'inside stays solid, outside stays empty, and the same picture always gives the same edge');
}

// 7. The pool's size.
ok(poolSize({ hardwareConcurrency: 8 }) === 3, '8 cores: three edge workers');
ok(poolSize({ hardwareConcurrency: 4 }) === 2, '4 cores: two');
ok(poolSize({ hardwareConcurrency: 2 }) === 1 && poolSize({}) === 1, '2 cores, or unknown: one');
ok(poolSize({ hardwareConcurrency: 8, deviceMemory: 4 }) === 1, 'a device with 4 GB or less: one, whatever its cores');
ok(poolSize({ hardwareConcurrency: 8, deviceMemory: 8 }) === 3, '8 GB and 8 cores: three');

console.log(`\n${checks} checks passed`);
