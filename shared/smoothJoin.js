/**
 * A JOIN THAT DOES NOT SHOW (V2.9.137) — cutting a piece out of someone
 * talking makes the head jump. Three things hide it:
 *  1. WHERE: of the moments the cut may fall on, both sides, the pair where the
 *     picture is most alike (chooseJoin).
 *  2. THE BLEND: for a fifth of a second the last picture before the cut is
 *     bent, part by part, onto the first one after it while it fades
 *     (joinWarp works out the bend, drawJoinWarp draws it), so a head that is
 *     a little elsewhere glides there.
 *  3. SAYING SO: what no bend can hide (a hand that was not there) is measured
 *     as `shows`, so the editor can leave that pause alone.
 *
 * No model: small grey pictures compared by difference. A frame here is
 * { data: Uint8Array | Float32Array, w, h }, one byte per point. The bend is a
 * grid of offsets in thousandths of the picture's width and height: where in
 * the OLD picture each point of the NEW one comes from.
 */
export const JOIN_SECONDS = 0.24;
/** It starts this much before the cut: a cut between two frames would else flash one of the new shot first. */
export const JOIN_LEAD = 0.045;
/** The bend is made for where the new picture is this far into the blend, when both show. */
export const JOIN_MIDDLE = 0.125;
export const WARP_COLS = 10;
export const WARP_ROWS = 14;
/** `shows` over this: the join will be seen. */
export const JOIN_SHOWS = 45;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Mean difference of two pictures (0 the same, 255 opposite). */
export function frameDifference(a, b) {
  let sum = 0;
  for (let i = 0; i < a.data.length; i += 1) sum += Math.abs(a.data[i] - b.data[i]);
  return sum / a.data.length;
}

/**
 * The cut itself. `before` and `after` are the frames the last picture kept and
 * the first one kept may be: [{ t, frame, middle? }], t in seconds, `middle`
 * the picture halfway through the blend, which counts most (a head may be turning); `keeps(out, in)` is
 * the silence that would stay, `target` the silence wanted, `slack` how much more is
 * fine and `patience` what each second more costs against a better match;
 * `least`: the shortest cut worth making.
 * @returns {{ out:number, in:number, difference:number, a, b } | null}
 */
export function chooseJoin(before, after, { keeps, target, slack = 0.2, patience = 14, least = 0.08 }) {
  let best = null;
  before.forEach((o) => after.forEach((i) => {
    if (i.t - o.t < least) return;
    const off = keeps(o.t, i.t) - target;
    const over = Math.max(0, off - slack) + Math.max(0, -off - 0.12);
    const difference = i.middle ? (frameDifference(o.frame, i.frame) + 2 * frameDifference(o.frame, i.middle)) / 3 : frameDifference(o.frame, i.frame);
    const cost = difference + Math.abs(off) * patience + over * 200;
    if (!best || cost < best.cost) best = { cost, out: o.t, in: i.t, difference, a: o.frame, b: i.middle || i.frame };
  }));
  if (!best) return null;
  const { cost, ...join } = best;
  return join;
}

/**
 * The bend from `a` (before the cut) to `b` (after it): { cols, rows, d } — d
 * holds dx, dy per grid point, row by row — and `shows`, how much is left
 * unlike after it (the worst parts of the picture, 0-255).
 */
export function joinWarp(a, b, { cols = WARP_COLS, rows = WARP_ROWS } = {}) {
  const { w, h } = a;
  const R = Math.round(w * 0.09); // half a patch
  const S = Math.round(w * 0.16); // how far a part may move
  const at = (f, x, y) => f.data[clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)];
  const nodes = [];
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) nodes.push([Math.round((c / (cols - 1)) * (w - 1)), Math.round((r / (rows - 1)) * (h - 1))]);
  // How unlike each patch of b is from a, for every move.
  const side = 2 * S + 1;
  const cost = nodes.map(([x, y]) => {
    const out = new Float32Array(side * side);
    for (let dy = -S; dy <= S; dy += 1) {
      for (let dx = -S; dx <= S; dx += 1) {
        let sum = 0; let count = 0;
        for (let v = -R; v <= R; v += 2) {
          for (let u = -R; u <= R; u += 2) { sum += Math.abs(at(b, x + u, y + v) - at(a, x + u + dx, y + v + dy)); count += 1; }
        }
        out[(dy + S) * side + dx + S] = sum / count;
      }
    }
    return out;
  });
  // Each part goes where it matches best, held to its neighbours: a face moves together.
  const still = S * side + S;
  let d = nodes.map(() => [0, 0]);
  for (let pass = 0; pass < 14; pass += 1) {
    const hold = 0.02 + pass * 0.02;
    const near = d.map((_, i) => {
      const c = i % cols; const r = (i - c) / cols; let sx = 0; let sy = 0; let n = 0;
      for (const [cc, rr] of [[c - 1, r], [c + 1, r], [c, r - 1], [c, r + 1]]) {
        if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) continue;
        const [x, y] = d[rr * cols + cc]; sx += x; sy += y; n += 1;
      }
      return [sx / n, sy / n];
    });
    d = nodes.map((_, i) => {
      let best = still; let bestCost = Infinity;
      for (let k = 0; k < side * side; k += 1) {
        const dx = (k % side) - S; const dy = Math.floor(k / side) - S;
        const [nx, ny] = pass ? near[i] : [0, 0];
        const total = cost[i][k] + hold * ((dx - nx) ** 2 + (dy - ny) ** 2);
        if (total < bestCost - 1e-6) { bestCost = total; best = k; }
      }
      return [(best % side) - S, Math.floor(best / side) - S];
    });
  }
  // Rounded steps smoothed away.
  for (let pass = 0; pass < 2; pass += 1) {
    d = d.map((v, i) => {
      const c = i % cols; const r = (i - c) / cols; let sx = v[0] * 2; let sy = v[1] * 2; let n = 2;
      for (const [cc, rr] of [[c - 1, r], [c + 1, r], [c, r - 1], [c, r + 1]]) {
        if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) continue;
        sx += d[rr * cols + cc][0]; sy += d[rr * cols + cc][1]; n += 1;
      }
      return [sx / n, sy / n];
    });
  }
  // What the bend leaves unlike, in blocks: the mean of the worst twentieth.
  const B = Math.max(4, Math.round(w / 15)); const blocks = [];
  for (let y = 0; y + B <= h; y += B) {
    for (let x = 0; x + B <= w; x += B) {
      let sum = 0;
      for (let v = 0; v < B; v += 1) {
        for (let u = 0; u < B; u += 1) {
          const [dx, dy] = gridAt(d, cols, rows, (x + u) / (w - 1), (y + v) / (h - 1));
          sum += Math.abs(b.data[(y + v) * w + x + u] - at(a, Math.round(x + u + dx), Math.round(y + v + dy)));
        }
      }
      blocks.push(sum / (B * B));
    }
  }
  blocks.sort((p, q) => q - p);
  const worst = blocks.slice(0, Math.max(1, Math.round(blocks.length / 20)));
  return {
    cols, rows,
    d: d.flatMap(([x, y]) => [Math.round((x / w) * 1000), Math.round((y / h) * 1000)]),
    shows: +(worst.reduce((s, v) => s + v, 0) / worst.length).toFixed(1)
  };
}

function gridAt(d, cols, rows, u, v) {
  const x = clamp(u, 0, 1) * (cols - 1); const y = clamp(v, 0, 1) * (rows - 1);
  const c = Math.min(cols - 2, Math.floor(x)); const r = Math.min(rows - 2, Math.floor(y));
  const fx = x - c; const fy = y - r; const i = r * cols + c;
  return [0, 1].map((k) => (d[i][k] * (1 - fx) + d[i + 1][k] * fx) * (1 - fy) + (d[i + cols][k] * (1 - fx) + d[i + cols + 1][k] * fx) * fy);
}

/** A stored bend made safe, or null. */
export function normalizeWarp(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.d)) return null;
  const cols = Math.round(Number(raw.cols)); const rows = Math.round(Number(raw.rows));
  if (!(cols >= 2 && cols <= 40 && rows >= 2 && rows <= 40) || raw.d.length !== cols * rows * 2 || !raw.d.every((v) => Number.isFinite(v))) return null;
  return { cols, rows, d: raw.d.map((v) => clamp(Math.round(v), -400, 400)) };
}

const ease = (p) => { const x = clamp(p, 0, 1); return x * x * (3 - 2 * x); };
/** How far bent, and how much of the old picture still shows, `p` (0-1) through the blend: bent first, then gone. */
export const joinLook = (p) => ({ bend: ease(p / 0.7), shown: 1 - ease((p - 0.2) / 0.8) });

/**
 * Draws `source` (w × h) bent by `amount` (0-1) of the way: small triangles,
 * each drawn from where it comes from, overlapping a hair so no seam shows.
 */
export function drawJoinWarp(ctx, source, warp, amount, w, h) {
  const { cols, rows, d } = warp;
  const P = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i = (r * cols + c) * 2; const x = (c / (cols - 1)) * w; const y = (r / (rows - 1)) * h;
      P.push([x, y, x + (d[i] / 1000) * w * amount, y + (d[i + 1] / 1000) * h * amount]);
    }
  }
  // What lies past the old picture's edge shows its own edge.
  ctx.drawImage(source, 0, 0, w, h);
  const triangle = (p, q, s) => {
    const det = (q[2] - p[2]) * (s[3] - p[3]) - (s[2] - p[2]) * (q[3] - p[3]);
    if (Math.abs(det) < 1e-3) return;
    const a = ((q[0] - p[0]) * (s[3] - p[3]) - (s[0] - p[0]) * (q[3] - p[3])) / det;
    const c = ((s[0] - p[0]) * (q[2] - p[2]) - (q[0] - p[0]) * (s[2] - p[2])) / det;
    const b = ((q[1] - p[1]) * (s[3] - p[3]) - (s[1] - p[1]) * (q[3] - p[3])) / det;
    const e = ((s[1] - p[1]) * (q[2] - p[2]) - (q[1] - p[1]) * (s[2] - p[2])) / det;
    const mx = (p[0] + q[0] + s[0]) / 3; const my = (p[1] + q[1] + s[1]) / 3;
    const out = ([x, y]) => { const l = Math.hypot(x - mx, y - my) || 1; return [x + ((x - mx) / l) * 1.2, y + ((y - my) / l) * 1.2]; };
    ctx.save();
    ctx.beginPath();
    [p, q, s].map(out).forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.clip();
    ctx.transform(a, b, c, e, p[0] - a * p[2] - c * p[3], p[1] - b * p[2] - e * p[3]);
    ctx.drawImage(source, 0, 0, w, h);
    ctx.restore();
  };
  for (let r = 0; r < rows - 1; r += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const i = r * cols + c;
      triangle(P[i], P[i + 1], P[i + cols]);
      triangle(P[i + 1], P[i + cols + 1], P[i + cols]);
    }
  }
}
