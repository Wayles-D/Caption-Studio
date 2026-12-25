/**
 * A FLAT SURFACE FILMED BY A MOVING CAMERA, with the answer known — for the
 * surface tracker's tests (backend/test_surface_tracking.js) and the editor
 * test (tests/e2e/surface-pin.spec.js).
 *
 * A textured plane (blocks, dots and lines from a fixed seed) is seen through
 * a homography that changes over time: the camera pans left and up, comes a
 * little closer and leans back (the top of the plane shrinks, as a road or a
 * wall does). A dark "car" crosses in front, over part of the marked area,
 * and is not part of the plane. At t = 0 the frame IS the plane, so the
 * marked rectangle's true corners at any t are that homography applied to it.
 *
 *   const scene = makeSurfaceScene({ createCanvas });
 *   scene.frameAt(t)  → { data (RGBA), width, height }
 *   scene.truthAt(t)  → [[x, y] ×4], 0-1 of the frame
 *   scene.marked      → the same at t = 0
 */
import { quadHomography } from '../../shared/objects/surface.js';
import { projectCanvasRegion } from '../../shared/transform3d.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/**
 * `car`: 'plain' (a dark ellipse crossing — no detail, outvoted by itself) or
 * 'textured' (V2.9.71: a big, busy panel over much of the marked area, moving
 * its own way — without being ignored it would pull the corners with it).
 * carBoxAt(t) is where it is (0-1 of the frame), as a track's box would be.
 */
export function makeSurfaceScene({ createCanvas, width = 640, height = 360, seed = 7, car = 'plain' } = {}) {
  const W = width;
  const H = height;
  // The plane: bigger than the frame, so the edges never come into view.
  const pad = Math.round(W * 0.6);
  const plane = createCanvas(W + pad * 2, H + pad * 2);
  const pc = plane.getContext('2d');
  const r = rng(seed);
  pc.fillStyle = '#6b6b6b';
  pc.fillRect(0, 0, plane.width, plane.height);
  for (let i = 0; i < 2600; i++) {
    const g = Math.floor(40 + r() * 190);
    pc.fillStyle = `rgb(${g},${Math.floor(g * (0.8 + r() * 0.4))},${Math.floor(g * (0.7 + r() * 0.5))})`;
    const s = 4 + r() * 22;
    pc.fillRect(r() * plane.width, r() * plane.height, s, s * (0.5 + r()));
  }
  for (let i = 0; i < 500; i++) {
    pc.strokeStyle = r() > 0.5 ? '#f4f4f4' : '#111111';
    pc.lineWidth = 1 + r() * 3;
    pc.beginPath();
    const x = r() * plane.width;
    const y = r() * plane.height;
    pc.moveTo(x, y);
    pc.lineTo(x + (r() - 0.5) * 60, y + (r() - 0.5) * 60);
    pc.stroke();
  }
  // The camera: a reference square, and where it is seen at t.
  const ref = [[W * 0.15, H * 0.15], [W * 0.85, H * 0.15], [W * 0.85, H * 0.85], [W * 0.15, H * 0.85]];
  const seen = (t) => {
    const k = 1 + 0.06 * t;
    const cx = W / 2 - 0.12 * W * t;
    const cy = H / 2 - 0.05 * H * t;
    const lean = 0.04 * W * t;
    return ref.map(([x, y], i) => {
      const top = i < 2;
      const nx = cx + (x - W / 2) * k + (top ? (i === 0 ? lean : -lean) : 0);
      const ny = cy + (y - H / 2) * k + (top ? 0.03 * H * t : 0);
      return [nx, ny];
    });
  };
  const homographyAt = (t) => quadHomography(ref, seen(t));
  const apply = (h, [x, y]) => {
    const w = h[6] * x + h[7] * y + h[8];
    return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
  };
  const markedPx = [[W * 0.34, H * 0.34], [W * 0.66, H * 0.34], [W * 0.66, H * 0.7], [W * 0.34, H * 0.7]];
  const truthAt = (t) => markedPx.map((p) => apply(homographyAt(t), p)).map(([x, y]) => [x / W, y / H]);

  // The textured car: busy squares and lines, so it has many points of its own.
  const PW = Math.round(W * 0.2);
  const PH = Math.round(H * 0.32);
  const panel = createCanvas(PW, PH);
  {
    const p = panel.getContext('2d');
    const pr = rng(seed + 99);
    p.fillStyle = '#2b5fc0';
    p.fillRect(0, 0, PW, PH);
    for (let i = 0; i < 260; i++) {
      p.fillStyle = pr() > 0.5 ? '#ffffff' : '#111111';
      const sz = 2 + pr() * 7;
      p.fillRect(pr() * PW, pr() * PH, sz, sz);
    }
  }
  // It drives slowly up and to the right across the marked area, against the floor's own drift.
  const carBoxAt = (t) => ({ x: 0.36 + 0.06 * t, y: 0.42 - 0.04 * t, width: PW / W, height: PH / H });
  const frameAt = (t) => {
    const c = createCanvas(W, H);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    projectCanvasRegion(ctx, plane, -pad, -pad, homographyAt(t), { canvasWidth: W, canvasHeight: H, createOffscreenCanvas: (w, h) => createCanvas(w, h) });
    if (car === 'textured') {
      const b = carBoxAt(t);
      ctx.drawImage(panel, b.x * W, b.y * H);
    } else {
      // The car: crosses left to right over the lower part of the marked area.
      const carX = -0.2 * W + (t / 3) * 1.4 * W;
      ctx.fillStyle = '#151820';
      ctx.beginPath();
      ctx.ellipse(carX, H * 0.62, W * 0.09, H * 0.07, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const img = ctx.getImageData(0, 0, W, H);
    return { data: img.data, width: W, height: H };
  };
  return { width: W, height: H, frameAt, truthAt, carBoxAt, marked: truthAt(0) };
}

/** RGBA → one grey byte a pixel (what the tracker reads). */
export function toGrey({ data, width, height }) {
  const out = new Uint8Array(width * height);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  return { data: out, width, height };
}
