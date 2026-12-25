/**
 * PINNED INTO A SURFACE (V2.9.70) — a text, picture, shape or graphic drawn
 * INTO the four corners of a tracked surface (./surface.js) on every frame:
 * its flat drawing is mapped onto them, so it leans and shrinks with a road
 * or a wall by itself.
 *
 *   layer.pin
 *   ├── surfaceKey   the surface it was pinned to (for the panel)
 *   ├── label        its name then ("Surface 1")
 *   └── samples[]    { t: timeline seconds, quad: [[x, y] ×4] 0-1 of the
 *                    CANVAS, clockwise from top-left }
 *
 * Like a stick (./stick.js), the surface is BAKED into the layer when it is
 * pinned: the export never needs the tracker, the video's placement or the
 * cut list — the same corners reach both renderers. Pinning again (after
 * re-tracking, or after moving the video) refreshes them. Times are the
 * timeline's own, because the surface belongs to the video, not the layer:
 * moved past the tracked stretch, the layer holds the nearest corners.
 *
 * What maps onto the corners is the layer's own box at that moment (before
 * its rotation), so it always fills the surface; a turn, a motion's wobble or
 * a pop still play, flattened onto the surface with it.
 */
import { quadHomography } from './surface.js';

const finite = (v) => Number.isFinite(+v) && v !== null && v !== '';

export function normalizePin(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const samples = (Array.isArray(raw.samples) ? raw.samples : [])
    .map((s) => {
      const q = Array.isArray(s?.quad) && s.quad.length === 4 && s.quad.every((c) => Array.isArray(c) && finite(c[0]) && finite(c[1]))
        ? s.quad.map((c) => [+c[0], +c[1]]) : null;
      return q && finite(s.t) ? { t: +s.t, quad: q } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.t - b.t);
  if (!samples.length) return null;
  return {
    surfaceKey: typeof raw.surfaceKey === 'string' ? raw.surfaceKey : '',
    label: typeof raw.label === 'string' ? raw.label.slice(0, 40) : 'Surface',
    samples
  };
}

/** For a normalizer: `{ pin }` when there is a valid one, else nothing. */
export function pinField(raw) {
  const pin = normalizePin(raw);
  return pin ? { pin } : {};
}

/** The corners at timeline `time` (0-1 of the canvas): between samples, the nearest outside them; null without a pin. */
export function pinQuadAt(pin, time) {
  const s = pin?.samples;
  if (!s?.length || !Number.isFinite(time)) return null;
  if (time <= s[0].t) return s[0].quad;
  if (time >= s[s.length - 1].t) return s[s.length - 1].quad;
  let lo = 0;
  let hi = s.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (s[mid].t <= time) lo = mid; else hi = mid;
  }
  const a = s[lo];
  const b = s[hi];
  const f = (time - a.t) / Math.max(1e-9, b.t - a.t);
  return a.quad.map((c, i) => [c[0] + (b.quad[i][0] - c[0]) * f, c[1] + (b.quad[i][1] - c[1]) * f]);
}

/**
 * The homography taking the layer's resting rectangle (canvas px: centre,
 * width, height) onto the pinned corners at `time` (canvas px); null without
 * a pin.
 */
export function pinHomographyAt(pin, time, { centerX, centerY, width, height }, canvasWidth, canvasHeight) {
  const quad = pinQuadAt(pin, time);
  if (!quad || !(width > 0) || !(height > 0)) return null;
  const x0 = centerX - width / 2;
  const y0 = centerY - height / 2;
  const rect = [[x0, y0], [x0 + width, y0], [x0 + width, y0 + height], [x0, y0 + height]];
  return quadHomography(rect, quad.map(([x, y]) => [x * canvasWidth, y * canvasHeight]));
}

/** Where a pinned layer moves (the exporter samples it frame by frame there): the tracked stretch inside the layer. */
export function pinSpans(layer) {
  const s = layer?.pin?.samples;
  if (!s?.length) return [];
  const start = Math.max(layer.start, s[0].t);
  const end = Math.min(layer.end, s[s.length - 1].t);
  return end > start ? [{ start, end }] : [];
}
