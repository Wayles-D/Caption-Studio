/**
 * THE SURFACE TRACKER (V2.9.70) — follows a flat surface's four corners from
 * frame to frame with OpenCV (handed in as `cv`, so the browser's worker and
 * the Node tests run exactly this code).
 *
 * One step, frame A → frame B (createSurfaceStep):
 *   1. the points that agreed with the surface last step, carried on; new
 *      corners found inside the marked area of A (goodFeaturesToTrack, kept a
 *      little inside the edges) only to top them up. A point that disagreed is
 *      dropped for good, so a face or a car moving through the area cannot
 *      take the vote over a plain wall or road (V2.9.71).
 *   2. each followed into B (pyramidal Lucas–Kanade optical flow) and back
 *      again: a point that does not come back to where it started is dropped
 *   3. the surface's movement between A and B fitted to the points that agree
 *      (findHomography with RANSAC: points on a passing car are outvoted)
 *   4. the four corners moved by it
 * Lost when too few points agree, or the corners fold, or the area jumps —
 * or, over the whole track, the four have squashed or stretched far beyond
 * the shape that was marked (drift is reported as lost, never drawn).
 *
 * Then trackSurface runs the steps forward to the end and back to the start
 * from the marked frame (or only through `span`), frame by frame.
 *
 * Frames: { data: Uint8Array (grey, one byte a pixel), width, height }.
 * Corners: [[x, y] ×4] — in PIXELS of those frames inside a step, 0-1 of the
 * frame in what trackSurface takes and returns.
 */
import { isConvexQuad, quadArea } from './surface.js';

export const SURFACE_TRACK_CONFIG = {
  frameStep: 1 / 24,
  frameWidth: 640,
  maxPoints: 300,
  minPoints: 10,
  minAgree: 0.35,
  backCheckPx: 1,
  ransacPx: 2.5,
  maxAreaJump: 1.6,
  // Top up with new points when fewer than this share of maxPoints are carried.
  refill: 0.5,
  // How far the four may drift from the marked shape before it counts as lost:
  // area 1/5 to 5 times, every corner's angle between these (degrees).
  maxAreaDrift: 4,
  minCornerDeg: 15
};

/** Whether a point is inside the four corners (convex, either winding). */
function insideQuad(c, x, y) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = c[i];
    const [bx, by] = c[(i + 1) % 4];
    const z = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (!z) continue;
    if (!sign) sign = Math.sign(z);
    else if (Math.sign(z) !== sign) return false;
  }
  return true;
}

/** The smallest of the four corners' angles, in degrees. */
function minCornerAngle(c) {
  let min = 180;
  for (let i = 0; i < 4; i++) {
    const [px, py] = c[(i + 3) % 4];
    const [x, y] = c[i];
    const [nx, ny] = c[(i + 1) % 4];
    const ux = px - x, uy = py - y, vx = nx - x, vy = ny - y;
    const cos = (ux * vx + uy * vy) / Math.max(1e-12, Math.hypot(ux, uy) * Math.hypot(vx, vy));
    min = Math.min(min, (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI);
  }
  return min;
}

/** The corners pulled toward their centre by `k` (0.08 = 8%), for the search mask. */
function inset(corners, k) {
  const cx = corners.reduce((s, c) => s + c[0], 0) / 4;
  const cy = corners.reduce((s, c) => s + c[1], 0) / 4;
  return corners.map(([x, y]) => [x + (cx - x) * k, y + (cy - y) * k]);
}

/** One step's function, bound to an OpenCV instance. */
export function createSurfaceStep(cv, config = SURFACE_TRACK_CONFIG) {
  const mat = (f) => {
    const m = new cv.Mat(f.height, f.width, cv.CV_8UC1);
    m.data.set(f.data);
    return m;
  };
  const winSize = new cv.Size(21, 21);
  const criteria = new cv.TermCriteria(cv.TERM_CRITERIA_EPS | cv.TERM_CRITERIA_COUNT, 30, 0.01);

  /**
   * `carry`: the previous step's `keep` (flat [x, y, ...] in prevFrame's
   * pixels) — the points that agreed with the surface. Absent on the first step.
   * `exclude`: { prev: [{x, y, width, height}], next: [...] } in each frame's
   * pixels — things tracked in Objects (a car, a person) whose pixels never
   * count as the surface's, in either frame (V2.9.71).
   */
  return function step(prevFrame, nextFrame, corners, carry = null, exclude = null) {
    const inBoxes = (boxes, x, y) => (boxes || []).some((r) => x >= r.x && y >= r.y && x <= r.x + r.width && y <= r.y + r.height);
    const made = [];
    const keep = (m) => { made.push(m); return m; };
    try {
      const a = keep(mat(prevFrame));
      const b = keep(mat(nextFrame));
      // 1. Points inside the surface.
      const mask = keep(cv.Mat.zeros(a.rows, a.cols, cv.CV_8UC1));
      const poly = keep(cv.matFromArray(4, 1, cv.CV_32SC2, inset(corners, 0.08).flat().map(Math.round)));
      const polys = keep(new cv.MatVector());
      polys.push_back(poly);
      cv.fillPoly(mask, polys, new cv.Scalar(255));
      (exclude?.prev || []).forEach((r) => cv.rectangle(mask, new cv.Point(Math.floor(r.x), Math.floor(r.y)), new cv.Point(Math.ceil(r.x + r.width), Math.ceil(r.y + r.height)), new cv.Scalar(0), -1));
      const minDist = Math.max(4, Math.sqrt(quadArea(corners) / config.maxPoints) * 0.6);
      const start = [];
      if (Array.isArray(carry)) for (let i = 0; i + 1 < carry.length; i += 2) if (!inBoxes(exclude?.prev, carry[i], carry[i + 1])) start.push(carry[i], carry[i + 1]);
      if (start.length / 2 < config.maxPoints * (config.refill ?? 0.5)) {
        const found = keep(new cv.Mat());
        cv.goodFeaturesToTrack(a, found, config.maxPoints, 0.01, minDist, mask, 5, false, 0.04);
        const have = start.length / 2;
        for (let i = 0; i < found.rows && start.length / 2 < config.maxPoints; i++) {
          const x = found.data32F[i * 2], y = found.data32F[i * 2 + 1];
          let near = false;
          for (let j = 0; j < have && !near; j++) near = Math.abs(start[j * 2] - x) < minDist && Math.abs(start[j * 2 + 1] - y) < minDist;
          if (!near) start.push(x, y);
        }
      }
      if (start.length / 2 < config.minPoints) return { lost: true, why: 'there is too little detail there to follow' };
      const pts = keep(cv.matFromArray(start.length / 2, 1, cv.CV_32FC2, start));
      // 2. Followed there and back.
      const there = keep(new cv.Mat());
      const back = keep(new cv.Mat());
      const s1 = keep(new cv.Mat()); const e1 = keep(new cv.Mat());
      const s2 = keep(new cv.Mat()); const e2 = keep(new cv.Mat());
      cv.calcOpticalFlowPyrLK(a, b, pts, there, s1, e1, winSize, 3, criteria);
      cv.calcOpticalFlowPyrLK(b, a, there, back, s2, e2, winSize, 3, criteria);
      const from = [];
      const to = [];
      for (let i = 0; i < pts.rows; i++) {
        if (!s1.data[i] || !s2.data[i]) continue;
        const x0 = pts.data32F[i * 2], y0 = pts.data32F[i * 2 + 1];
        const bx = back.data32F[i * 2], by = back.data32F[i * 2 + 1];
        if (Math.hypot(bx - x0, by - y0) > config.backCheckPx) continue;
        if (inBoxes(exclude?.next, there.data32F[i * 2], there.data32F[i * 2 + 1])) continue;
        from.push(x0, y0);
        to.push(there.data32F[i * 2], there.data32F[i * 2 + 1]);
      }
      const n = from.length / 2;
      if (n < config.minPoints) return { lost: true, why: 'the picture moved too fast or blurred' };
      // 3. The surface's own movement, from the points that agree.
      const src = keep(cv.matFromArray(n, 1, cv.CV_32FC2, from));
      const dst = keep(cv.matFromArray(n, 1, cv.CV_32FC2, to));
      const inliers = keep(new cv.Mat());
      const H = keep(cv.findHomography(src, dst, cv.RANSAC, config.ransacPx, inliers));
      if (H.empty()) return { lost: true, why: 'too much moved across it' };
      let agree = 0;
      for (let i = 0; i < n; i++) if (inliers.data[i]) agree++;
      const confidence = agree / n;
      if (agree < config.minPoints || confidence < config.minAgree) return { lost: true, why: 'too much moved across it' };
      // 4. The corners moved.
      const c0 = keep(cv.matFromArray(4, 1, cv.CV_32FC2, corners.flat()));
      const c1 = keep(new cv.Mat());
      cv.perspectiveTransform(c0, c1, H);
      const next = [0, 1, 2, 3].map((i) => [c1.data32F[i * 2], c1.data32F[i * 2 + 1]]);
      const jump = quadArea(next) / Math.max(1e-9, quadArea(corners));
      if (!isConvexQuad(next) || jump > config.maxAreaJump || jump < 1 / config.maxAreaJump) return { lost: true, why: 'it jumped suddenly (a cut or a very fast move)' };
      // The points that agreed, where they are in B and still on the surface: carried to the next step.
      const kept = [];
      for (let i = 0; i < n; i++) {
        if (!inliers.data[i]) continue;
        const x = to[i * 2], y = to[i * 2 + 1];
        if (x >= 0 && y >= 0 && x < b.cols && y < b.rows && insideQuad(next, x, y)) kept.push(x, y);
      }
      return { corners: next, confidence, points: agree, keep: kept };
    } finally {
      made.forEach((m) => { try { m.delete(); } catch { /* already gone */ } });
    }
  };
}

/**
 * Follows the surface marked by `corners` (0-1 of the frame) at `time`,
 * forward then backward, a frame step at a time.
 *
 * @param {object}   o
 * @param {Function} o.grab        async (time) → a grey frame (always the same size)
 * @param {Function} o.step        async (prevFrame, nextFrame, cornersPx) → a step result (createSurfaceStep's, maybe through a worker)
 * @param {number[][]} o.corners   as marked, 0-1 of the frame
 * @param {number}   o.time        where they were marked
 * @param {number}   o.duration    the video's length
 * @param {{start:number,end:number}} [o.span]  only this part
 * @param {Function} [o.exclude]   (time) → boxes (0-1 of the frame) whose pixels are not the surface's
 * @returns {Promise<{samples:object[], ends:object, anchorTime:number}>}
 */
export async function trackSurface({ grab, step, corners, time, duration, span = null, exclude = null, config = SURFACE_TRACK_CONFIG, onProgress = () => {}, isCancelled = () => false }) {
  const lo = Math.max(0, span ? span.start : 0);
  const hi = Math.min(duration, span ? span.end : duration);
  const dt = config.frameStep;
  const total = Math.max(1, Math.round((hi - lo) / dt));
  let done = 0;
  const first = await grab(time);
  const toPx = (c) => c.map(([x, y]) => [x * first.width, y * first.height]);
  const toFrac = (c) => c.map(([x, y]) => [x / first.width, y / first.height]);
  // What to ignore at a moment (tracked objects), from 0-1 boxes to pixels.
  const ignoreAt = (t) => (exclude ? (exclude(t) || []).map((b) => ({ x: b.x * first.width, y: b.y * first.height, width: b.width * first.width, height: b.height * first.height })) : null);
  const samples = [{ time, corners: corners.map((c) => [...c]), confidence: 1 }];
  const ends = {};
  for (const dir of [1, -1]) {
    let prev = first;
    let at = toPx(corners);
    let carry = null;
    const markedArea = quadArea(at);
    let t = time;
    const edge = dir > 0 ? hi : lo;
    const atEdge = dir > 0 ? (span && span.end < duration ? 'span' : 'video-end') : (span && span.start > 0 ? 'span' : 'video-start');
    let end = null;
    while (!end) {
      if (isCancelled()) { end = { reason: 'cancelled', time: t }; break; }
      const nt = t + dir * dt;
      if (dir > 0 ? nt > edge + 1e-6 : nt < edge - 1e-6) { end = { reason: atEdge, time: t }; break; }
      const next = await grab(nt);
      const r = await step(prev, next, at, carry, exclude ? { prev: ignoreAt(t), next: ignoreAt(nt) } : null);
      done++;
      onProgress(Math.min(done, total), total);
      if (r.lost) { end = { reason: 'lost', time: t, why: r.why }; break; }
      // Drift: squashed or stretched far beyond the marked shape.
      const drift = quadArea(r.corners) / Math.max(1e-9, markedArea);
      const maxDrift = config.maxAreaDrift ?? 5;
      if (drift > maxDrift || drift < 1 / maxDrift || minCornerAngle(r.corners) < (config.minCornerDeg ?? 12)) {
        end = { reason: 'lost', time: t, why: 'it slid out of shape' };
        break;
      }
      carry = r.keep || null;
      at = r.corners;
      prev = next;
      t = nt;
      samples.push({ time: +t.toFixed(4), corners: toFrac(at), confidence: r.confidence });
    }
    ends[dir > 0 ? 'forward' : 'backward'] = end;
  }
  samples.sort((a, b) => a.time - b.time);
  return { samples, ends, anchorTime: time };
}
