/**
 * SURFACES (V2.9.70) — a FLAT thing in the video (a road, a wall, a screen, a
 * sign) followed by its four corners over time, so a layer can be pinned
 * into it (shared/objects/pin.js) and lean and shrink with it.
 *
 *   SurfaceTrack
 *   ├── analysisType  'surfaceTracking'
 *   ├── key           'srf…' — what pins point at
 *   ├── label         'Surface 1'
 *   ├── source        { videoKey } — the video it was tracked on
 *   ├── anchorTime    where the corners were marked
 *   ├── startTime, endTime
 *   ├── samples[]     { time, corners: [[x, y] ×4] (0-1 of the video frame,
 *   │                 clockwise from top-left as marked), confidence 0-1 }
 *   │                 time-sorted, in the ORIGINAL video's seconds
 *   └── ends          { forward, backward }: { reason, time }
 *                     reason: 'video-start' | 'video-end' | 'lost' | 'cancelled' | 'span'
 *
 * Pure: no pixels, no OpenCV (that is ./surfaceTracker.js). The maths here
 * (quadHomography) is what the renderers use, in the browser and in Node.
 */

export const SURFACE_ANALYSIS_TYPE = 'surfaceTracking';
const SURFACE_END_REASONS = ['video-start', 'video-end', 'lost', 'cancelled', 'span'];

const finite = (v) => Number.isFinite(+v) && v !== null && v !== '';

function normalizeCorners(raw) {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const out = raw.map((c) => (Array.isArray(c) && finite(c[0]) && finite(c[1]) ? [+c[0], +c[1]] : null));
  return out.every(Boolean) ? out : null;
}

let seq = 0;
export function newSurfaceKey() {
  seq = (seq + 1) % 1e6;
  return `srf${Date.now().toString(36)}${seq.toString(36)}`;
}

/** A stored or new surface track made whole — or null if it is not one. */
export function normalizeSurfaceTrack(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.key !== 'string' || !raw.key) return null;
  const samples = (Array.isArray(raw.samples) ? raw.samples : [])
    .map((s) => {
      const corners = normalizeCorners(s?.corners);
      return corners && finite(s.time) ? { time: +s.time, corners, confidence: Math.min(1, Math.max(0, finite(s.confidence) ? +s.confidence : 1)) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.time - b.time);
  if (!samples.length) return null;
  const end = (e) => (e && SURFACE_END_REASONS.includes(e.reason) && finite(e.time)
    ? { reason: e.reason, time: +e.time, ...(typeof e.why === 'string' && e.why ? { why: e.why.slice(0, 80) } : {}) }
    : null);
  return {
    analysisType: SURFACE_ANALYSIS_TYPE,
    key: raw.key,
    label: typeof raw.label === 'string' && raw.label ? raw.label.slice(0, 40) : 'Surface',
    source: { videoKey: typeof raw.source?.videoKey === 'string' ? raw.source.videoKey : '' },
    anchorTime: finite(raw.anchorTime) ? +raw.anchorTime : samples[0].time,
    startTime: samples[0].time,
    endTime: samples[samples.length - 1].time,
    samples,
    ends: { forward: end(raw.ends?.forward), backward: end(raw.ends?.backward) }
  };
}

/**
 * The surface's corners at `time` (original seconds): straight between the
 * two samples around it; null outside the tracked stretch. Samples are a
 * frame step apart, so a straight line between them is exact enough.
 */
export function surfaceAt(track, time) {
  const s = track?.samples;
  if (!s?.length || time < s[0].time - 1e-6 || time > s[s.length - 1].time + 1e-6) return null;
  let lo = 0;
  let hi = s.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (s[mid].time <= time) lo = mid; else hi = mid;
  }
  const a = s[lo];
  const b = s[hi];
  if (a === b || b.time - a.time < 1e-9) return a.corners.map((c) => [...c]);
  const f = Math.min(1, Math.max(0, (time - a.time) / (b.time - a.time)));
  return a.corners.map((c, i) => [c[0] + (b.corners[i][0] - c[0]) * f, c[1] + (b.corners[i][1] - c[1]) * f]);
}

/**
 * The homography (row-major 3×3, maps [x, y, 1]) taking the four points
 * `from` onto the four points `to` — each [[x, y] ×4] in the same order.
 * Null when the points are degenerate (three in a line, a corner on another).
 */
export function quadHomography(from, to) {
  // h22 = 1; eight unknowns, two equations a point.
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i];
    const [u, v] = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return h ? [...h, 1] : null;
}

/** Gaussian elimination with partial pivoting; null when singular. */
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** Whether four corners make a proper (convex, not folded) quadrilateral. */
export function isConvexQuad(c) {
  if (!c || c.length !== 4) return false;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = c[i];
    const [bx, by] = c[(i + 1) % 4];
    const [cx, cy] = c[(i + 2) % 4];
    const z = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
    if (Math.abs(z) < 1e-12) return false;
    if (!sign) sign = Math.sign(z);
    else if (Math.sign(z) !== sign) return false;
  }
  return true;
}

/** The area of four corners (shoelace), in the corners' own units². */
export function quadArea(c) {
  let a = 0;
  for (let i = 0; i < 4; i++) a += c[i][0] * c[(i + 1) % 4][1] - c[(i + 1) % 4][0] * c[i][1];
  return Math.abs(a) / 2;
}
