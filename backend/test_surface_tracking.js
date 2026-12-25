/**
 * SURFACE TRACKING (V2.9.70) — shared/objects/surface.js (the data and the
 * four-point maths) and shared/objects/surfaceTracker.js (OpenCV), run on a
 * generated flat surface filmed by a moving, leaning camera with a car
 * crossing it (tests/fixtures/surfaceSynth.js), whose true corners are known.
 *
 *   node backend/test_surface_tracking.js
 */
import assert from 'assert';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import { createCanvas } from '@napi-rs/canvas';
import { quadHomography, surfaceAt, normalizeSurfaceTrack, isConvexQuad, quadArea } from '../shared/objects/surface.js';
import { createSurfaceStep, trackSurface, SURFACE_TRACK_CONFIG } from '../shared/objects/surfaceTracker.js';
import { makeSurfaceScene, toGrey } from '../tests/fixtures/surfaceSynth.js';
import { openCvReady } from '../shared/objects/openCvReady.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m} (${a} vs ${b})`);
console.log('--- Surface tracking ---');

// --- 1. The maths ----------------------------------------------------------------------
{
  const from = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const to = [[10, 20], [110, 30], [120, 140], [5, 130]];
  const h = quadHomography(from, to);
  const at = ([x, y]) => { const w = h[6] * x + h[7] * y + h[8]; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };
  from.forEach((p, i) => { near(at(p)[0], to[i][0], 1e-6, `corner ${i} x lands`); near(at(p)[1], to[i][1], 1e-6, `corner ${i} y lands`); });
  ok(quadHomography(from, [[0, 0], [1, 0], [2, 0], [3, 0]]) === null || !isConvexQuad([[0, 0], [1, 0], [2, 0], [3, 0]]), 'points in a line: no proper quad');
  ok(isConvexQuad(to) && !isConvexQuad([[0, 0], [1, 1], [1, 0], [0, 1]]), 'a folded quad is caught');
  near(quadArea(from), 1, 1e-12, 'area');
}

// --- 2. The data -----------------------------------------------------------------------
{
  const t = normalizeSurfaceTrack({ key: 'srfA', samples: [
    { time: 1, corners: [[0.1, 0.1], [0.5, 0.1], [0.5, 0.5], [0.1, 0.5]], confidence: 0.9 },
    { time: 0, corners: [[0.2, 0.1], [0.6, 0.1], [0.6, 0.5], [0.2, 0.5]] },
    { time: 2, corners: 'junk' }
  ] });
  ok(t.samples.length === 2 && t.startTime === 0 && t.endTime === 1, 'sorted, junk dropped, its span');
  near(surfaceAt(t, 0.5)[0][0], 0.15, 1e-9, 'between samples: straight between them');
  ok(surfaceAt(t, 1.5) === null && surfaceAt(t, -0.1) === null, 'nothing outside its span');
  ok(normalizeSurfaceTrack({ key: 'x', samples: [] }) === null && normalizeSurfaceTrack(null) === null, 'no samples, no track');
}

// --- 3. Tracking the generated footage --------------------------------------------------
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cvModule = createRequire(path.join(root, 'package.json'))('@techstark/opencv-js');
const { cv } = await openCvReady(cvModule);
const scene = makeSurfaceScene({ createCanvas });
const step = createSurfaceStep(cv);
const frames = new Map();
const grab = async (t) => {
  const k = t.toFixed(4);
  if (!frames.has(k)) frames.set(k, toGrey(scene.frameAt(t)));
  return frames.get(k);
};
{
  // Standing still: the corners stay put.
  const f = await grab(1);
  const px = scene.truthAt(1).map(([x, y]) => [x * f.width, y * f.height]);
  const still = step(f, f, px);
  ok(!still.lost && still.corners.every((c, i) => Math.hypot(c[0] - px[i][0], c[1] - px[i][1]) < 0.5), 'the same frame twice: the corners do not move');
}
const t0 = Date.now();
const marked = scene.truthAt(1);
const raw = await trackSurface({ grab, step: async (...x) => step(...x), corners: marked, time: 1, duration: 3 });
const track = normalizeSurfaceTrack({ key: 'srfT', label: 'Surface 1', ...raw });
console.log(`   tracked ${track.samples.length} frames in ${Date.now() - t0} ms`);
ok(raw.ends.forward.reason === 'video-end' && raw.ends.backward.reason === 'video-start', `followed to both ends (${raw.ends.forward.reason} / ${raw.ends.backward.reason})`);
ok(track.startTime === 0 && Math.abs(track.endTime - 3) < SURFACE_TRACK_CONFIG.frameStep + 1e-6, 'over the whole clip');
let worst = 0;
let worstAt = 0;
for (const s of track.samples) {
  const truth = scene.truthAt(s.time);
  const e = Math.max(...s.corners.map((c, i) => Math.hypot((c[0] - truth[i][0]) * scene.width, (c[1] - truth[i][1]) * scene.height)));
  if (e > worst) { worst = e; worstAt = s.time; }
}
console.log(`   worst corner error ${worst.toFixed(2)} px at ${worstAt.toFixed(2)} s (frame ${scene.width} px wide)`);
ok(worst < scene.width * 0.012, `every corner within 1.2% of the frame of the truth, the camera leaning and a car crossing (worst ${worst.toFixed(2)} px)`);
const lean = surfaceAt(track, 3);
ok((lean[1][0] - lean[0][0]) < (lean[2][0] - lean[3][0]), 'it leans: the far (top) edge is shorter by the end, as the camera tilted');

// --- 4. A cut: lost, not wrong ------------------------------------------------------------
{
  const other = makeSurfaceScene({ createCanvas, seed: 99 });
  const cutGrab = async (t) => (t > 1.5 ? toGrey(other.frameAt(t)) : grab(t));
  const cut = await trackSurface({ grab: cutGrab, step: async (...x) => step(...x), corners: marked, time: 1, duration: 3 });
  ok(cut.ends.forward.reason === 'lost', `after a cut to another shot it says it lost the surface (${cut.ends.forward.reason})`);
  ok(cut.ends.forward.time <= 1.5 + 1e-6, 'and keeps nothing past the cut');
}

// --- 5. Stopped by the person: what was followed is kept --------------------------------
{
  let steps = 0;
  const stopped = await trackSurface({ grab, step: async (...x) => { steps++; return step(...x); }, corners: marked, time: 1, duration: 3, isCancelled: () => steps >= 5 });
  ok(stopped.ends.forward.reason === 'cancelled' && stopped.samples.length >= 5, 'stopped: marked as stopped, what was followed kept');
}

const worstError = (sc, samples) => samples.reduce((w, smp) => {
  const truth = sc.truthAt(smp.time);
  return Math.max(w, ...smp.corners.map((c, i) => Math.hypot((c[0] - truth[i][0]) * sc.width, (c[1] - truth[i][1]) * sc.height)));
}, 0);

// --- 6. A busy car over much of the surface (V2.9.71) --------------------------------------
// Ignoring what is tracked in Objects keeps the corners on the floor.
{
  const busy = makeSurfaceScene({ createCanvas, car: 'textured' });
  const bf = new Map();
  const bgrab = async (t) => { const k = t.toFixed(4); if (!bf.has(k)) bf.set(k, toGrey(busy.frameAt(t))); return bf.get(k); };
  const grow = (b) => ({ x: b.x - 0.02, y: b.y - 0.02, width: b.width + 0.04, height: b.height + 0.04 });
  const ignored = await trackSurface({ grab: bgrab, step: async (...x) => step(...x), corners: busy.truthAt(1), time: 1, duration: 3, exclude: (t) => [grow(busy.carBoxAt(t))] });
  const e1 = worstError(busy, ignored.samples);
  console.log(`   busy car ignored: ${ignored.samples[0].time.toFixed(2)}-${ignored.samples.at(-1).time.toFixed(2)} s, worst ${e1.toFixed(2)} px`);
  ok(ignored.ends.forward.reason === 'video-end' && ignored.ends.backward.reason === 'video-start', `car ignored: followed to both ends (${ignored.ends.forward.reason} / ${ignored.ends.backward.reason})`);
  ok(e1 < busy.width * 0.012, `car ignored: every corner within 1.2% of the truth (worst ${e1.toFixed(2)} px)`);
  const plain = await trackSurface({ grab: bgrab, step: async (...x) => step(...x), corners: busy.truthAt(1), time: 1, duration: 3 });
  const e2 = worstError(busy, plain.samples);
  console.log(`   busy car NOT ignored: ${plain.samples[0].time.toFixed(2)}-${plain.samples.at(-1).time.toFixed(2)} s (${plain.ends.backward.reason} / ${plain.ends.forward.reason}), worst ${e2.toFixed(2)} px`);
  // Measured, not required: a busy thing moving across the surface can take the corners with it when it is not ignored — why the editor ignores everything tracked in Objects.
}


console.log(`All ${checks} surface tracking checks passed.`);
process.exit(0);
