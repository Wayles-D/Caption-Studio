/**
 * THE FINE EDGE, MOVED (V2.9.81): the matting step left the follow model's
 * worker for a pool of its own (src/js/objects/mattePool.js), with its code
 * in shared/objects/matteCore.js. This checks that:
 *  1. it gives exactly what the V2.9.80 worker gave (that code is kept below,
 *     word for word, as the reference), with a stand-in model;
 *  2. the model is only asked when there is an edge, and only the band moves;
 *  3. the pool's size follows the device (cores and memory).
 */
import assert from 'assert';
import { matteEdge } from '../shared/objects/matteCore.js';
import { poolSize } from '../src/js/objects/mattePool.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; console.log(`✓ ${m}`); };

// --- The V2.9.80 code (src/js/objects/tamWorker.js), the session swapped for a stand-in.
function oldBoxMean(src, w, h, r) {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) { tmp[y * w + x] = s / (2 * r + 1); s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)]; }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) { out[y * w + x] = s / (2 * r + 1); s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; }
  }
  return out;
}
async function oldMatte(run, { rgba, width: w, height: h, coarse, coarseWidth: cw, coarseHeight: ch }) {
  const n = w * h;
  // EdgeTAM's answer at the crop's size (bilinear), then the trimap: sure
  // inside (shrunk), sure outside (grown), the band between to be worked out.
  const solid = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const gy = Math.max(0, Math.min(ch - 1, ((y + 0.5) / h) * ch - 0.5));
    const y0 = Math.floor(gy); const y1 = Math.min(ch - 1, y0 + 1); const fy = gy - y0;
    for (let x = 0; x < w; x++) {
      const gx = Math.max(0, Math.min(cw - 1, ((x + 0.5) / w) * cw - 0.5));
      const x0 = Math.floor(gx); const x1 = Math.min(cw - 1, x0 + 1); const fx = gx - x0;
      const v = (coarse[y0 * cw + x0] * (1 - fx) + coarse[y0 * cw + x1] * fx) * (1 - fy) + (coarse[y1 * cw + x0] * (1 - fx) + coarse[y1 * cw + x1] * fx) * fy;
      solid[y * w + x] = v > 127 ? 1 : 0;
    }
  }
  const long = Math.max(w, h);
  const inside = oldBoxMean(solid, w, h, Math.max(3, Math.round(long * 0.012)));
  const grown = oldBoxMean(solid, w, h, Math.max(6, Math.round(long * 0.03)));
  const tri = new Uint8Array(n); // 0 outside, 1 band, 2 inside
  let band = 0;
  for (let i = 0; i < n; i++) { tri[i] = inside[i] > 0.999 ? 2 : grown[i] < 0.001 ? 0 : 1; if (tri[i] === 1) band++; }
  const out = new Uint8Array(n);
  if (!band) { for (let i = 0; i < n; i++) out[i] = tri[i] === 2 ? 255 : 0; return out; }
  // The model wants sides in multiples of 32: the crop padded at its edges.
  const pw = Math.ceil(w / 32) * 32; const ph = Math.ceil(h / 32) * 32; const pn = pw * ph;
  const input = new Float32Array(4 * pn);
  for (let y = 0; y < ph; y++) {
    const sy = Math.min(h - 1, y);
    for (let x = 0; x < pw; x++) {
      const sx = Math.min(w - 1, x); const si = sy * w + sx; const di = y * pw + x;
      for (let c = 0; c < 3; c++) input[c * pn + di] = (rgba[si * 4 + c] / 255 - 0.5) / 0.5;
      input[3 * pn + di] = tri[si] / 2;
    }
  }
  const a = await run(input, pw, ph);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    out[i] = tri[i] === 2 ? 255 : tri[i] === 0 ? 0 : Math.round(255 * Math.max(0, Math.min(1, a[y * pw + x])));
  }
  return out;
}
// --- end of the reference.

function coarseBlob(cw, ch) {
  const a = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const u = (x + 0.5) / cw; const v = (y + 0.5) / ch;
    const body = ((u - 0.5) / 0.34) ** 2 + ((v - 0.72) / 0.3) ** 2 < 1;
    const head = ((u - 0.5) / 0.14) ** 2 + ((v - 0.28) / 0.12) ** 2 < 1;
    a[y * cw + x] = body || head ? 255 : 0;
  }
  return a;
}
function picture(w, h) {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    rgba[i] = (x * 7 + y * 3) & 255; rgba[i + 1] = (x * x + y) & 255; rgba[i + 2] = (x ^ y) & 255; rgba[i + 3] = 255;
  }
  return rgba;
}
/** A stand-in that looks at a 5x5 neighbourhood of every plane, as a real model looks around. */
function standIn() {
  const m = { calls: 0, sizes: [] };
  m.run = async (input, w, h) => {
    m.calls += 1; m.sizes.push([w, h]);
    const n = w * h; const out = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const j = Math.min(h - 1, Math.max(0, y + dy)) * w + Math.min(w - 1, Math.max(0, x + dx));
        s += input[j] * 0.2 + input[n + j] * 0.3 + input[2 * n + j] * 0.1 + input[3 * n + j];
      }
      out[y * w + x] = s / 25 - 0.1;
    }
    return out;
  };
  return m;
}

// 1. The same answer as before, at the size measured on the user's capture and at an odd one.
for (const [w, h, cw, ch] of [[579, 768, 193, 256], [301, 417, 96, 128]]) {
  const frame = { rgba: picture(w, h), width: w, height: h, coarse: coarseBlob(cw, ch), coarseWidth: cw, coarseHeight: ch };
  const before = await oldMatte(standIn().run, frame);
  const m = standIn();
  const { alpha } = await matteEdge(frame, m.run);
  let diff = 0;
  for (let i = 0; i < alpha.length; i++) if (alpha[i] !== before[i]) diff++;
  ok(diff === 0, `${w}x${h}: the same edge as V2.9.80, pixel for pixel (${diff} differ)`);
  ok(m.calls === 1 && m.sizes[0][0] % 32 === 0 && m.sizes[0][1] % 32 === 0 && m.sizes[0][0] >= w && m.sizes[0][1] >= h, `${w}x${h}: one model run, padded to ${m.sizes[0].join('x')}`);
}

// 2. Nothing found: the model is not asked.
{
  const m = standIn();
  const { alpha } = await matteEdge({ rgba: picture(300, 300), width: 300, height: 300, coarse: new Uint8Array(64 * 64), coarseWidth: 64, coarseHeight: 64 }, m.run);
  ok(m.calls === 0 && alpha.every((v) => v === 0), 'nothing found: the model is not run, the mask stays empty');
}
// Only the band takes the model's answer: deep inside stays solid, far outside stays empty.
{
  const w = 400; const h = 520;
  const { alpha } = await matteEdge({ rgba: picture(w, h), width: w, height: h, coarse: coarseBlob(100, 130), coarseWidth: 100, coarseHeight: 130 }, async (input, pw, ph) => new Float32Array(pw * ph).fill(0.5));
  ok(alpha[Math.round(h * 0.72) * w + Math.round(w * 0.5)] === 255 && alpha[5 * w + 5] === 0, 'inside stays 255, outside stays 0');
  ok(alpha.some((v) => v === 128), 'the band takes the model\'s answer');
}

// 3. The pool's size.
ok(poolSize({ hardwareConcurrency: 8 }) === 3, '8 cores: three edge workers');
ok(poolSize({ hardwareConcurrency: 4 }) === 2, '4 cores: two');
ok(poolSize({ hardwareConcurrency: 2 }) === 1 && poolSize({}) === 1, '2 cores, or unknown: one');
ok(poolSize({ hardwareConcurrency: 8, deviceMemory: 4 }) === 1, 'a device with 4 GB or less: one, whatever its cores');
ok(poolSize({ hardwareConcurrency: 8, deviceMemory: 8 }) === 3, '8 GB and 8 cores: three');

console.log(`\n${checks} checks passed`);
