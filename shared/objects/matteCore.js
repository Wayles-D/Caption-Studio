/**
 * THE FINE EDGE (V2.9.3; worked out by our own code since V2.9.96).
 *
 * The follow model (EdgeTAM), or the outline model for a picture, says WHICH
 * pixels are the subject, coarsely. Here, in a band round that outline, it is
 * worked out how much of each pixel is the subject: hair, ear rims,
 * fingertips (edgeFinder.js). Outside the band the outline stands, so the edge
 * can never pick up anything else in the picture.
 *
 * Pure: the same in the worker, in the tests, and by hand.
 */
import { boxMean, findEdge } from './edgeFinder.js';

export { boxMean };

/**
 * The trimap at the crop's size: 2 sure inside (the mask shrunk), 0 sure
 * outside (the mask grown), 1 the band between, to be worked out.
 */
export function trimapFor(coarse, cw, ch, w, h) {
  const n = w * h;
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
  const inside = boxMean(solid, w, h, Math.max(3, Math.round(long * 0.012)));
  const grown = boxMean(solid, w, h, Math.max(6, Math.round(long * 0.03)));
  const tri = new Uint8Array(n);
  let band = 0;
  for (let i = 0; i < n; i++) { tri[i] = inside[i] > 0.999 ? 2 : grown[i] < 0.001 ? 0 : 1; if (tri[i] === 1) band++; }
  return { tri, band, solid };
}

/**
 * The fine edge. `rgba` is the crop (w x h), `coarse` the outline on its own
 * grid over the SAME crop. Returns the alpha at the crop's size: 255 inside,
 * 0 outside, worked out in the band. `steady`: a frame of a video.
 */
export function matteEdge({ rgba, width: w, height: h, coarse, coarseWidth: cw, coarseHeight: ch, steady = false }) {
  const { tri, band, solid } = trimapFor(coarse, cw, ch, w, h);
  if (!band) return { alpha: Uint8Array.from(tri, (v) => (v === 2 ? 255 : 0)), band };
  // The outline, softly: how far inside or outside it a pixel is.
  const soft = Math.max(2, Math.round(Math.max(w, h) * 0.006));
  const lean = boxMean(boxMean(solid, w, h, soft), w, h, soft);
  const edge = findEdge({ rgba, width: w, height: h, tri, lean, steady });
  return { alpha: Uint8Array.from(edge, (v) => Math.round(255 * Math.max(0, Math.min(1, v)))), band };
}
