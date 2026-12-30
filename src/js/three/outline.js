/**
 * A PICTURE'S OUTLINE, for giving a logo thickness (V2.9.121): the edge of
 * what is not see-through, or, for a logo on a plain background, of what is
 * not that background. Pixels in, one path out (inside on the same side all
 * the way round, so holes stay holes).
 */

/** How much each pixel belongs to the thing (0..1), from RGBA pixels. */
export function solidness(data, w, h, cut = true) {
  const out = new Float32Array(w * h); let clear = 0;
  for (let i = 0; i < out.length; i++) { out[i] = data[i * 4 + 3] / 255; if (out[i] < 0.5) clear += 1; }
  if (clear > out.length * 0.005 || !cut) return { mask: out, cutOut: clear > out.length * 0.005 };
  // No see-through part: a plain background is taken away from the edges inwards.
  const edge = []; for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x); for (let y = 0; y < h; y++) edge.push(y * w, y * w + w - 1);
  const mid = [0, 1, 2].map((c) => edge.map((i) => data[i * 4 + c]).sort((a, b) => a - b)[edge.length >> 1]);
  const off = (i) => Math.max(Math.abs(data[i * 4] - mid[0]), Math.abs(data[i * 4 + 1] - mid[1]), Math.abs(data[i * 4 + 2] - mid[2]));
  if (edge.filter((i) => off(i) < 20).length < edge.length * 0.85) return { mask: out, cutOut: false };
  const seen = new Uint8Array(w * h); const queue = edge.filter((i) => off(i) < 48 && !seen[i] && (seen[i] = 1)); let gone = 0;
  while (queue.length) {
    const i = queue.pop(); const d = off(i); gone += 1;
    // Half way between the background and the thing counts half, so the edge stays smooth.
    out[i] = Math.max(0, Math.min(1, (d - 8) / 64));
    if (d >= 48) continue;
    const x = i % w;
    for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (n >= 0 && n < seen.length && !seen[n]) { seen[n] = 1; queue.push(n); }
  }
  if (gone > out.length * 0.995) return { mask: out.fill(1), cutOut: false };
  return { mask: out, cutOut: true };
}

const area = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; };

function simplify(points, tol) {
  if (points.length < 5) return points;
  // A closed line: split at the point furthest from the first, each half thinned on its own.
  let far = 0; let most = -1;
  points.forEach((p, i) => { const d = (p[0] - points[0][0]) ** 2 + (p[1] - points[0][1]) ** 2; if (d > most) { most = d; far = i; } });
  const thin = (list) => {
    const keep = new Uint8Array(list.length); keep[0] = 1; keep[list.length - 1] = 1; const stack = [[0, list.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop(); const [ax, ay] = list[a]; const dx = list[b][0] - ax; const dy = list[b][1] - ay; const len = Math.hypot(dx, dy) || 1e-9;
      let at = -1; let worst = tol;
      for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * (list[i][0] - ax) - dx * (list[i][1] - ay)) / len; if (d > worst) { worst = d; at = i; } }
      if (at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
    }
    return list.filter((_, i) => keep[i]);
  };
  return [...thin(points.slice(0, far + 1)).slice(0, -1), ...thin([...points.slice(far), points[0]]).slice(0, -1)];
}

/** Evens out the pixel steps of a closed line, leaving its corners where they are. */
function smooth(p, reach = 4) {
  const n = p.length; if (n < reach * 4) return p;
  const at = (i) => p[(i + n) % n];
  const corner = p.map((q, i) => { const a = at(i - reach); const b = at(i + reach); const u = Math.atan2(q[1] - a[1], q[0] - a[0]); const v = Math.atan2(b[1] - q[1], b[0] - q[0]); return Math.abs(Math.atan2(Math.sin(v - u), Math.cos(v - u))) > 0.7; });
  return p.map((q, i) => {
    let r = 0; while (r < reach && !corner[(i - r + n) % n] && !corner[(i + r) % n]) r += 1;
    let x = 0; let y = 0; for (let k = -r; k <= r; k++) { x += at(i + k)[0]; y += at(i + k)[1]; }
    return [x / (2 * r + 1), y / (2 * r + 1)];
  });
}

/** Takes out edges too short to be rounded: the lines on either side meet instead, so a corner is one point. */
function whole(points, least) {
  const p = points.slice();
  for (let guard = points.length * 2; guard > 0 && p.length > 3; guard--) {
    let at = -1; let short = least;
    p.forEach((a, i) => { const b = p[(i + 1) % p.length]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < short) { short = l; at = i; } });
    if (at < 0) break;
    const n = p.length; const a = p[(at + n - 1) % n]; const b = p[at]; const c = p[(at + 1) % n]; const d = p[(at + 2) % n];
    const ux = b[0] - a[0]; const uy = b[1] - a[1]; const vx = d[0] - c[0]; const vy = d[1] - c[1]; const cross = ux * vy - uy * vx;
    let m = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2];
    if (Math.abs(cross) > 1e-6) { const s = ((c[0] - a[0]) * vy - (c[1] - a[1]) * vx) / cross; const q = [a[0] + ux * s, a[1] + uy * s]; if (Math.hypot(q[0] - m[0], q[1] - m[1]) < least) m = q; }
    p[at] = m; p.splice((at + 1) % n, 1);
  }
  return p;
}

/** The outlines of a mask as one path, in its pixels: '' when there is nothing. `short`: the shortest edge left in it. */
export function traceMask(mask, w, h, { level = 0.55, tol = 0.3, least = 10, short = 1.5 } = {}) {
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : mask[y * w + x]);
  const next = new Map(); const spot = new Map();
  // Crossings are named by the grid edge they are on; inside is always kept on the same side.
  const H = (x, y) => `h${x},${y}`; const V = (x, y) => `v${x},${y}`;
  const along = (a, b) => (level - a) / (b - a || 1e-9);
  const top = (x, y) => { const k = H(x, y); if (!spot.has(k)) spot.set(k, [x + along(at(x, y), at(x + 1, y)), y]); return k; };
  const left = (x, y) => { const k = V(x, y); if (!spot.has(k)) spot.set(k, [x, y + along(at(x, y), at(x, y + 1))]); return k; };
  for (let y = -1; y < h; y++) for (let x = -1; x < w; x++) {
    const code = (at(x, y) > level ? 8 : 0) | (at(x + 1, y) > level ? 4 : 0) | (at(x + 1, y + 1) > level ? 2 : 0) | (at(x, y + 1) > level ? 1 : 0);
    if (code === 0 || code === 15) continue;
    const T = () => top(x, y); const B = () => top(x, y + 1); const L = () => left(x, y); const R = () => left(x + 1, y);
    const go = (a, b) => next.set(a, b);
    switch (code) {
      case 1: go(L(), B()); break; case 2: go(B(), R()); break; case 3: go(L(), R()); break; case 4: go(R(), T()); break;
      case 5: go(L(), T()); go(R(), B()); break; case 6: go(B(), T()); break; case 7: go(L(), T()); break; case 8: go(T(), L()); break;
      case 9: go(T(), B()); break; case 10: go(T(), R()); go(B(), L()); break; case 11: go(T(), R()); break; case 12: go(R(), L()); break;
      case 13: go(R(), B()); break; default: go(B(), L());
    }
  }
  let d = '';
  while (next.size) {
    const first = next.keys().next().value; const line = []; let k = first;
    while (next.has(k)) { line.push(spot.get(k)); const n = next.get(k); next.delete(k); k = n; }
    if (line.length < 4 || Math.abs(area(line)) < least) continue;
    const p = whole(simplify(smooth(line), tol), short);
    if (p.length >= 3) d += `M${p.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`;
  }
  return d;
}
