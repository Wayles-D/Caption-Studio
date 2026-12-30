/**
 * THE FINE EDGE, WORKED OUT (V2.9.96): how much of each pixel along an outline
 * is the subject (hair, fur, soft edges), from the picture's own colours.
 *
 * It takes the place of a trained model whose weights came from pictures
 * licensed for research only. Nothing here was trained on anything, so there
 * is nothing to license, and nothing to download.
 *
 * A pixel on the edge is a mix of the subject and the background. In order:
 *   palettes   what colours each side is made of, near by
 *   grown      the plain parts settled first, so only the real edge is left
 *   reopened   and what was settled too soon taken back (still pictures)
 *   findEdge   the nearest sure colours in every direction; the pairs that mix
 *              best into the pixel's own colour say how much of each it is
 *   doubt      a broad patch outside the outline is background of a like colour
 *   agree      neighbours of one colour get one answer; where the two sides
 *              look alike, the outline's
 *   filled     a light check on a checked coat is not a hole
 *   attached   what does not hold on to the subject is not part of it, and a
 *              speck well inside it is not a gap
 *
 * Measured against that model on drawn hair, fur and hard edges over
 * photographs, where the true answer is known: a little behind where the
 * picture is sharp (4.2% off against 4.0%), clearly behind where it is out of
 * focus (7.3% against 5.1%; `steady` 8.1%), and several times faster. It is
 * also weak on a subject the colour of what is behind it, where the outline is
 * all there is to go by.
 *
 * Pure. `tri` is matteCore's: 2 surely the subject, 0 surely not, 1 to be found.
 */

/** Mean over a (2r+1)^2 square, edges clamped: for growing and shrinking a mask. */
export function boxMean(src, w, h, r) {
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

const DIRECTIONS = 16;
const RAYS = Array.from({ length: DIRECTIONS }, (_, i) => [Math.cos((i / DIRECTIONS) * Math.PI * 2), Math.sin((i / DIRECTIONS) * Math.PI * 2)]);

/** The picture with each pixel averaged with its neighbours of the same kind, so one odd pixel is never taken for the colour of a side. */
function steadied(rgba, tri, w, h) {
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; const kind = tri[i];
    if (kind === 1) continue;
    let r = 0; let g = 0; let b = 0; let n = 0;
    for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {
      const j = v * w + u; if (tri[j] !== kind) continue;
      r += rgba[j * 4]; g += rgba[j * 4 + 1]; b += rgba[j * 4 + 2]; n++;
    }
    out[i * 3] = r / n; out[i * 3 + 1] = g / n; out[i * 3 + 2] = b / n;
  }
  return out;
}

/**
 * The answer for every pixel in the band, 0-1 (others 0 or 1).
 * @param {Float32Array} lean - the outline itself, softly: near 1 well inside it, near 0 well outside.
 * @param {boolean} steady - for a frame of a video: the faintest hairs are left, because what
 *   finds them changes its mind from frame to frame, and the edge would shimmer.
 */
export function findEdge({ rgba, width: w, height: h, tri: first, lean, steady = false }) {
  const { sides, alike, has } = palettes({ rgba, w, h, tri: first, lean });
  const tri = grown({ rgba, w, h, tri: first, lean, sides, alike, has, steady });
  const n = w * h;
  const alpha = new Float32Array(n); const trust = new Float32Array(n);
  const band = [];
  for (let i = 0; i < n; i++) { if (tri[i] === 1) band.push(i); else alpha[i] = tri[i] / 2; }
  const known = steadied(rgba, tri, w, h);
  const far = Math.max(w, h);
  const F = new Int32Array(DIRECTIONS * 2); const Fd = new Float32Array(DIRECTIONS * 2);
  const B = new Int32Array(DIRECTIONS * 2); const Bd = new Float32Array(DIRECTIONS * 2);
  for (const i of band) {
    const x = i % w; const y = (i - x) / w;
    let nf = 0; let nb = 0; let near = Infinity; let nearB = Infinity;
    for (const [dx, dy] of RAYS) {
      let f = false; let b = false;
      for (let s = 1; s < far && !(f && b); s += s < 24 ? 1 : 3) {
        const u = Math.round(x + dx * s); const v = Math.round(y + dy * s);
        if (u < 0 || v < 0 || u >= w || v >= h) break;
        const j = v * w + u;
        if (tri[j] === 2 && !f) { f = true; F[nf] = j; Fd[nf++] = s; if (s < near) near = s; } else if (tri[j] === 0 && !b) { b = true; B[nb] = j; Bd[nb++] = s; if (s < nearB) nearB = s; }
      }
    }
    if (!nf || !nb) { alpha[i] = lean[i]; trust[i] = 0.05; continue; }
    const r = rgba[i * 4]; const g = rgba[i * 4 + 1]; const bl = rgba[i * 4 + 2];
    // Every pair, averaged by how well it fits.
    let sum = 0; let weight = 0; let best = Infinity; let apart = 0;
    for (let p = 0; p < nf; p++) {
      const fj = F[p] * 3; const fr = known[fj]; const fg = known[fj + 1]; const fb = known[fj + 2];
      for (let q = 0; q < nb; q++) {
        const bj = B[q] * 3; const br = known[bj]; const bg = known[bj + 1]; const bb = known[bj + 2];
        const dr = fr - br; const dg = fg - bg; const db = fb - bb; const d2 = dr * dr + dg * dg + db * db + 1;
        const a = Math.max(0, Math.min(1, ((r - br) * dr + (g - bg) * dg + (bl - bb) * db) / d2));
        const er = r - br - a * dr; const eg = g - bg - a * dg; const eb = bl - bb - a * db;
        // How far off the mix is, how far away the two are, and against the outline.
        const off = (er * er + eg * eg + eb * eb) / 200;
        const cost = off + 0.15 * (Fd[p] / near + Bd[q] / nearB) + 0.6 * (a - lean[i]) * (a - lean[i]) + 250 / d2;
        const e = Math.exp(-cost * 2);
        sum += a * e; weight += e;
        if (cost < best) { best = cost; apart = d2; }
      }
    }
    alpha[i] = weight > 1e-30 ? sum / weight : lean[i];
    // Sides that look alike, or a colour neither explains: little to go on.
    trust[i] = Math.min(1, apart / 2500) * Math.exp(-Math.max(0, best - 0.7) / 3) * (1 - 0.95 * alike[i]);
  }
  doubt({ w, h, band, alpha, lean });
  agree({ rgba, w, h, band, alpha, trust, lean, alike });
  filled({ rgba, w, h, first, alpha, lean });
  attached({ w, h, tri, alpha, fade: 60 });
  // The same the other way round, well inside: a gap that does not open to the
  // outside is a speck in the hair, not a gap.
  const gaps = Float32Array.from(alpha, (v) => 1 - v);
  attached({ w, h, tri: tri.map((v) => 2 - v), alpha: gaps, fade: 8 });
  for (const i of band) alpha[i] += (1 - gaps[i] - alpha[i]) * Math.max(0, (lean[i] - 0.8) * 4);
  return alpha;
}

/** Neighbours of one colour brought to one answer; where little was known, the outline's. */
function agree({ rgba, w, h, band, alpha, trust, lean, alike }) {
  const count = band.length;
  const start = new Float32Array(count); const hold = new Float32Array(count);
  const links = new Float32Array(count * 4); const to = [1, w - 1, w, w + 1];
  const place = new Int32Array(w * h).fill(-1);
  band.forEach((i, k) => { place[i] = k; });
  const like = (i, j) => {
    const r = rgba[i * 4] - rgba[j * 4]; const g = rgba[i * 4 + 1] - rgba[j * 4 + 1]; const b = rgba[i * 4 + 2] - rgba[j * 4 + 2];
    return Math.exp(-(r * r + g * g + b * b) / 180) * (1 - 0.95 * Math.max(alike[i], alike[j]));
  };
  const inside = (i, dx, dy) => { const x = (i % w) + dx; const y = Math.floor(i / w) + dy; return x >= 0 && x < w && y >= 0 && y < h; };
  const step = [[1, 0], [-1, 1], [0, 1], [1, 1]];
  band.forEach((i, k) => {
    const own = trust[i];
    hold[k] = 0.04 + own * 0.9;
    start[k] = (alpha[i] * own * 0.9 + lean[i] * 0.04) / hold[k];
    alpha[i] = start[k];
    for (let d = 0; d < 4; d++) links[k * 4 + d] = inside(i, ...step[d]) ? like(i, i + to[d]) : 0;
  });
  const back = step.map(([dx, dy]) => [-dx, -dy]);
  const linkBack = (i, d) => { if (!inside(i, ...back[d])) return 0; const j = i - to[d]; const k = place[j]; return k >= 0 ? links[k * 4 + d] : like(i, j); };
  const before = new Float32Array(count * 4);
  band.forEach((i, k) => { for (let d = 0; d < 4; d++) before[k * 4 + d] = linkBack(i, d); });
  for (let round = 0; round < 24; round++) {
    for (let m = 0; m < count; m++) {
      const k = round % 2 ? count - 1 - m : m; const i = band[k];
      let s = start[k] * hold[k]; let t = hold[k];
      for (let d = 0; d < 4; d++) {
        const a = links[k * 4 + d] * 0.5; if (a) { s += a * alpha[i + to[d]]; t += a; }
        const b = before[k * 4 + d] * 0.5; if (b) { s += b * alpha[i - to[d]]; t += b; }
      }
      alpha[i] = s / t;
    }
  }
}

/**
 * Well outside the outline only thin things belong to the subject (a hair, a
 * whisker): anything as wide as that would be in the outline already. So a
 * broad patch found out there is background of a like colour. And the other
 * way round inside it.
 */
function doubt({ w, h, band, alpha, lean }) {
  const r = Math.max(2, Math.round(Math.max(w, h) * 0.008));
  const around = boxMean(alpha, w, h, r);
  for (const i of band) {
    const odd = Math.abs(around[i] - lean[i]);
    const cut = Math.max(0, Math.min(1, (odd - 0.4) / 0.35));
    const side = around[i] > lean[i] ? alpha[i] > lean[i] : alpha[i] < lean[i];
    if (side && cut) alpha[i] += (lean[i] - alpha[i]) * cut;
  }
}

/** What does not hold on to the subject is not part of it: each pixel is no more solid than the best way back to it, and a faint way back wears out (`fade`). */
function attached({ w, h, tri, alpha, fade }) {
  const n = w * h; const reach = new Uint8Array(n); const levels = Array.from({ length: 256 }, () => []);
  for (let i = 0; i < n; i++) if (tri[i] === 2) { reach[i] = 255; const x = i % w; if ((x && tri[i - 1] === 1) || (x < w - 1 && tri[i + 1] === 1) || (i >= w && tri[i - w] === 1) || (i < n - w && tri[i + w] === 1)) levels[255].push(i); }
  for (let level = 255; level > 0; level--) {
    const list = levels[level];
    for (let q = 0; q < list.length; q++) {
      const i = list[q]; if (reach[i] !== level) continue;
      const x = i % w; const y = (i - x) / w;
      for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {
        const j = v * w + u; if (tri[j] !== 1) continue;
        // A hair may fade a little and go on.
        const to = Math.min(level - Math.round(fade * (1 - alpha[j])), Math.min(255, Math.round(alpha[j] * 255 * 1.6 + 12)));
        if (to > reach[j]) { reach[j] = to; levels[to].push(j); }
      }
    }
  }
  for (let i = 0; i < n; i++) if (tri[i] === 1) alpha[i] = Math.min(alpha[i], reach[i] <= 12 ? 0 : reach[i] / 255);
}

/**
 * The two sure sides, each let in from its edge of the band for as long as the
 * next pixel plainly carries on what is beside it and is nothing like the
 * other side. What is left between them is the real edge, and every pixel
 * left there has both sides close by to compare with.
 */
function grown({ rgba, w, h, tri: from, lean, sides, alike, has, steady }) {
  const tri = from.slice(); const n = w * h;
  const near = 1000; const R = 2;
  const gap = (i, j) => { const r = rgba[i * 4] - rgba[j * 4]; const g = rgba[i * 4 + 1] - rgba[j * 4 + 1]; const b = rgba[i * 4 + 2] - rgba[j * 4 + 2]; return r * r + g * g + b * b; };
  const joins = (i, kind) => {
    const x = i % w; const y = (i - x) / w; let own = Infinity;
    for (let v = Math.max(0, y - R); v <= Math.min(h - 1, y + R); v++) for (let u = Math.max(0, x - R); u <= Math.min(w - 1, x + R); u++) { const j = v * w + u; if (tri[j] === kind) own = Math.min(own, gap(i, j)); }
    if (own > near) return false;
    const side = kind ? sides[i] : 1 - sides[i];
    // Past the outline, only a colour the other side does not have.
    if ((kind ? lean[i] < 0.5 : lean[i] > 0.5) && alike[i] > 0.05) return false;
    if (has[kind >> 1][i] < 0.001) return false;
    return side > 0.75;
  };
  let edge = []; const queued = new Uint8Array(n);
  const around = (i, f) => { const x = i % w; if (x) f(i - 1); if (x < w - 1) f(i + 1); if (i >= w) f(i - w); if (i < n - w) f(i + w); };
  for (let i = 0; i < n; i++) if (tri[i] === 1) around(i, (j) => { if (tri[j] !== 1 && !queued[i]) { queued[i] = 1; edge.push(i); } });
  while (edge.length) {
    const set = [];
    for (const i of edge) {
      queued[i] = 0; let zero = false; let two = false; around(i, (j) => { if (tri[j] === 0) zero = true; else if (tri[j] === 2) two = true; });
      if (zero && lean[i] < 0.7 && joins(i, 0)) set.push(i, 0); else if (two && lean[i] > 0.3 && joins(i, 2)) set.push(i, 2);
    }
    const next = [];
    for (let k = 0; k < set.length; k += 2) tri[set[k]] = set[k + 1];
    for (let k = 0; k < set.length; k += 2) around(set[k], (j) => { if (tri[j] === 1 && !queued[j]) { queued[j] = 1; next.push(j); } });
    edge = next;
  }
  return steady ? tri : reopened({ rgba, w, h, from, tri });
}

/**
 * What colours each side is made of, near by. A checked coat on a white wall
 * has white on both sides, and one nearest colour would call its white checks
 * wall; the whole mix of colours says they could be either.
 * @returns {{sides: Float32Array, alike: Float32Array}} for each pixel in the
 *   band: how likely the subject's (0-1), and how much both sides have its colour.
 */
function palettes({ rgba, w, h, tri, lean }) {
  const n = w * h; const sides = new Float32Array(n); const alike = new Float32Array(n); const has = [new Float32Array(n), new Float32Array(n)];
  const T = Math.max(12, Math.round(Math.max(w, h) * 0.05)); const reach = Math.round(T * 1.5);
  const S = 14; const cells = S * S * S; const width = 256 / (S - 2);
  const mixes = [new Float32Array(cells), new Float32Array(cells)]; const spare = new Float32Array(cells);
  const at = (i) => (1 + Math.floor(rgba[i * 4] / width)) * S * S + (1 + Math.floor(rgba[i * 4 + 1] / width)) * S + 1 + Math.floor(rgba[i * 4 + 2] / width);
  const read = (m, i) => {
    const r = rgba[i * 4] / width + 0.5; const g = rgba[i * 4 + 1] / width + 0.5; const b = rgba[i * 4 + 2] / width + 0.5;
    const r0 = Math.floor(r); const g0 = Math.floor(g); const b0 = Math.floor(b); const fr = r - r0; const fg = g - g0; const fb = b - b0;
    let v = 0;
    for (let c = 0; c < 8; c++) v += m[Math.min(S - 1, r0 + (c >> 2)) * S * S + Math.min(S - 1, g0 + ((c >> 1) & 1)) * S + Math.min(S - 1, b0 + (c & 1))] * (c >> 2 ? fr : 1 - fr) * ((c >> 1) & 1 ? fg : 1 - fg) * (c & 1 ? fb : 1 - fb);
    return v;
  };
  for (let ty = 0; ty < h; ty += T) for (let tx = 0; tx < w; tx += T) {
    const x1 = Math.min(w, tx + T); const y1 = Math.min(h, ty + T); let any = false;
    for (let y = ty; y < y1 && !any; y++) for (let x = tx; x < x1; x++) if (tri[y * w + x] === 1) { any = true; break; }
    if (!any) continue;
    const got = [0, 0]; let r = reach;
    // Wider until there is enough of both to go by.
    for (;;) {
      mixes[0].fill(0); mixes[1].fill(0); got[0] = 0; got[1] = 0; const step = Math.max(1, Math.round(r / 24));
      for (let y = Math.max(0, ty - r); y < Math.min(h, y1 + r); y += step) for (let x = Math.max(0, tx - r); x < Math.min(w, x1 + r); x += step) { const j = y * w + x; if (tri[j] === 1) continue; const k = tri[j] >> 1; mixes[k][at(j)]++; got[k]++; }
      if ((got[0] > 150 && got[1] > 150) || r > Math.max(w, h)) break;
      r *= 2;
    }
    for (let k = 0; k < 2; k++) {
      let m = mixes[k]; let o = spare;
      for (const d of [1, S, S * S]) { for (let c = 0; c < cells; c++) o[c] = (0.5 * m[c] + 0.25 * ((c >= d ? m[c - d] : 0) + (c + d < cells ? m[c + d] : 0))) / (d === 1 ? got[k] || 1 : 1); [m, o] = [o, m]; }
      if (m !== mixes[k]) mixes[k].set(m);
    }
    for (let y = ty; y < y1; y++) for (let x = tx; x < x1; x++) {
      const i = y * w + x; if (tri[i] !== 1) continue;
      const f = read(mixes[1], i) + 1e-5; const b = read(mixes[0], i) + 1e-5; const l = 0.02 + 0.96 * lean[i];
      has[0][i] = b; has[1][i] = f;
      sides[i] = (f * l) / (f * l + b * (1 - l));
      const less = Math.min(f, b); alike[i] = Math.min(1, 30 * Math.max(0, less - 1e-3));
    }
  }
  return { sides, alike, has };
}

/** A small gap within the outline with the subject all round it is a light patch on the subject, not a hole. */
function filled({ rgba, w, h, first, alpha, lean }) {
  const ramp = (v, from, to) => Math.max(0, Math.min(1, (v - from) / (to - from)));
  const r = Math.max(2, Math.round(Math.max(w, h) * 0.008));
  const around = boxMean(alpha, w, h, r);
  // Solid nearly all round, whichever way you look: a gap between hairs is open
  // along the hairs, a light check on a coat is not.
  const reach = Math.max(4, Math.round(Math.max(w, h) * 0.012));
  const walls = (i) => {
    const x = i % w; const y = (i - x) / w; let hit = 0;
    for (const [dx, dy] of RAYS) for (let s = 1; s <= reach; s++) { const u = Math.round(x + dx * s); const v = Math.round(y + dy * s); if (u < 0 || v < 0 || u >= w || v >= h) break; if (was[v * w + u] > 0.85) { let run = 0; for (let t = 0; t < 4; t++) { const p = Math.round(x + dx * (s + t)); const q = Math.round(y + dy * (s + t)); if (p >= 0 && q >= 0 && p < w && q < h && was[q * w + p] > 0.7) run++; } if (run >= 4) { hit++; break; } } }
    return hit / DIRECTIONS;
  };
  const was = alpha.slice();
  // Only on a bold pattern (checks, stripes, spots): how much the subject's own
  // light and dark change within a few pixels, near by.
  const n = w * h; const light = new Float32Array(n); const sure = new Float32Array(n);
  for (let i = 0; i < n; i++) if (first[i] === 2) { sure[i] = 1; light[i] = 0.3 * rgba[i * 4] + 0.59 * rgba[i * 4 + 1] + 0.11 * rgba[i * 4 + 2]; }
  const some = boxMean(sure, w, h, r); const even = boxMean(light, w, h, r); const change = new Float32Array(n);
  for (let i = 0; i < n; i++) if (sure[i]) change[i] = Math.abs(light[i] - even[i] / some[i]);
  const wide = Math.max(8, Math.round(Math.max(w, h) * 0.035));
  const changes = boxMean(change, w, h, wide); const sureNear = boxMean(sure, w, h, wide);
  const bold = (i) => (sureNear[i] > 0.02 ? ramp(changes[i] / sureNear[i], 18, 30) : 0);
  for (let i = 0; i < w * h; i++) {
    if (first[i] !== 1 || was[i] >= 1 || lean[i] < 0.45 || around[i] < 0.4) continue;
    const much = bold(i); if (!much) continue;
    alpha[i] += much * (1 - was[i]) * ramp(lean[i], 0.45, 0.75) * ramp(walls(i), 0.45, 0.65);
  }
}

/**
 * Settled too soon: a pixel well off its side's own colour, or a little off it
 * and towards the other side's, is opened again. That is a faint hair, or the
 * gap between two. A pattern's differences point every way, a blend's one way.
 */
function reopened({ rgba, w, h, from, tri }) {
  const n = w * h; const out = tri.slice(); const r = 3; const wide = 14;
  for (const kind of [0, 2]) {
    const has = Float32Array.from(tri, (v) => (v === kind ? 1 : 0)); const count = boxMean(has, w, h, r);
    const mean = [0, 1, 2].map((c) => { const p = new Float32Array(n); for (let i = 0; i < n; i++) p[i] = has[i] * rgba[i * 4 + c]; return boxMean(p, w, h, r); });
    const gap = new Float32Array(n);
    for (let i = 0; i < n; i++) if (has[i]) { let d = 0; for (let c = 0; c < 3; c++) { const e = rgba[i * 4 + c] - mean[c][i] / count[i]; d += e * e; } gap[i] = d; }
    // The other side's colour, from a little further off.
    const oth = Float32Array.from(tri, (v) => (v === 2 - kind ? 1 : 0)); const oc = boxMean(oth, w, h, wide);
    const om = [0, 1, 2].map((c) => { const p = new Float32Array(n); for (let i = 0; i < n; i++) p[i] = oth[i] * rgba[i * 4 + c]; return boxMean(p, w, h, wide); });
    const toward = (i) => { if (oc[i] < 0.005) return 0; let de = 0; let dd = 0; let ee = 0; for (let c = 0; c < 3; c++) { const m = mean[c][i] / count[i]; const e = rgba[i * 4 + c] - m; const d = om[c][i] / oc[i] - m; de += d * e; dd += d * d; ee += e * e; } return dd > 300 ? de / Math.sqrt(dd * ee + 1) : 0; };
    const usual = boxMean(gap, w, h, r * 3); const many = boxMean(has, w, h, r * 3);
    for (let i = 0; i < n; i++) {
      if (!has[i] || from[i] !== 1) continue;
      if (gap[i] > 150 + 3 * usual[i] / many[i]) { out[i] = 1; continue; }
      if (gap[i] > 20 + 0.7 * usual[i] / many[i] && toward(i) > 0.9) { out[i] = 1; continue; }
    }
  }
  return out;
}

