/**
 * PICTURE BURST (V2.9.51) — pictures thrown out from a word: fanned like a
 * hand of cards, ringed round it, scattered over the frame, or dropped on one
 * pile. Where each one lands, when it goes, and how it flies.
 *
 * Every picture stays an ordinary image layer (shared/imageLayer.js) at rest
 * where it lands, so it can be moved, resized or swapped by itself. `burst`
 * on the layer says which burst it belongs to and where it is thrown from,
 * measured from its own resting place — so it still flies in after a move.
 */
import { applyEasing } from './motion/easing.js';

export const MIN_BURST = 2;
export const MAX_BURST = 12;
/** The shortest a burst stays up, in seconds: enough to land, be seen and leave. */
export const MIN_BURST_SECONDS = 1.8;

export const BURST_SHAPES = [
  { id: 'fan', label: 'Fan', description: 'Held out like a hand of cards', gap: 0.06, in: 0.42, out: 0.25 },
  { id: 'ring', label: 'Ring', description: 'Round the word', gap: 0.05, in: 0.42, out: 0.25 },
  { id: 'scatter', label: 'Scatter', description: 'Thrown all over the frame', gap: 0.05, in: 0.42, out: 0.25 },
  { id: 'pile', label: 'Pile', description: 'Dropped one on another', gap: 0.17, in: 0.24, out: 0.2 }
];
export const getBurstShape = (id) => BURST_SHAPES.find((s) => s.id === id) || BURST_SHAPES[0];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const finite = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/** A layer's burst, complete and safe — or null. */
export function normalizeBurst(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
  return {
    id: raw.id,
    shape: getBurstShape(raw.shape).id,
    // From where it is thrown, % of the frame, measured from its resting place.
    dx: clamp(finite(raw.dx, 0), -200, 200),
    dy: clamp(finite(raw.dy, 0), -200, 200),
    spin: clamp(finite(raw.spin, 0), -360, 360),
    in: clamp(finite(raw.in, 0.42), 0, 3),
    out: clamp(finite(raw.out, 0.25), 0, 3)
  };
}

// --- Where they land -----------------------------------------------------------------

/** The longest unbroken run of angles (degrees) for which `ok` holds; a full turn as [0, 360]. */
function openArc(ok) {
  const free = Array.from({ length: 360 }, (_, a) => ok(a));
  if (free.every(Boolean)) return [0, 360];
  let best = null;
  for (let a = 0; a < 360; a++) {
    if (!free[a] || free[(a + 359) % 360]) continue;
    let n = 0;
    while (n < 360 && free[(a + n) % 360]) n++;
    if (!best || n > best[1]) best = [a, n];
  }
  return best;
}

/**
 * The resting places of `count` pictures round `center` ({x, y}, % of the
 * frame): each its own centre (%), turn, and `side` — the longer side of the
 * picture, as a fraction of the frame's width. Every one is inside the frame.
 */
export function burstPlaces(shape, count, center, frameAspect = 9 / 16) {
  const n = clamp(Math.round(count), 1, MAX_BURST);
  const W = frameAspect >= 1 ? frameAspect : 1; // in units of the frame's shorter side
  const H = frameAspect >= 1 ? 1 : 1 / frameAspect;
  const c = { x: (clamp(center.x, 0, 100) / 100) * W, y: (clamp(center.y, 0, 100) / 100) * H };
  // Pictures go on whichever side of the word has the room.
  const above = c.y > H / 2 ? -1 : 1;
  const place = (x, y, rotation, side) => {
    const reach = side / 2;
    return {
      x: (clamp(x, reach, W - reach) / W) * 100,
      y: (clamp(y, reach, H - reach) / H) * 100,
      rotation: Math.round(rotation * 10) / 10,
      side: side / W
    };
  };
  const list = Array.from({ length: n }, (_, i) => i);

  if (shape === 'ring') {
    const side = Math.min(0.3, 2 / n);
    const rx = 0.5 - side / 2 - 0.02;
    const ry = Math.min(0.42, H / 2 - side / 2 - 0.01);
    const cx = clamp(c.x, rx + side / 2, W - rx - side / 2);
    // Near an edge it is as much of a ring as the frame has room for.
    // (A word far to one side is on the ring itself: nothing lands on it.)
    const fits = (a) => {
      const x = cx + rx * Math.cos((a * Math.PI) / 180);
      const y = c.y + ry * Math.sin((a * Math.PI) / 180);
      return y >= side / 2 && y <= H - side / 2 && (Math.abs(y - c.y) > side * 0.62 || Math.abs(x - c.x) > side * 0.75);
    };
    const [from, length] = openArc(fits) || [180, 180];
    const whole = length >= 360;
    return list.map((i) => {
      const a = whole ? -90 + (i * 360) / n : from + (n === 1 ? length / 2 : (i * length) / (n - 1));
      return place(cx + rx * Math.cos((a * Math.PI) / 180), c.y + ry * Math.sin((a * Math.PI) / 180), 0, whole ? side : Math.min(side, 1.5 / n));
    });
  }
  if (shape === 'scatter') {
    // A sunflower's spread over the whole frame: even, never in rows, the same every time.
    const side = clamp(0.95 / Math.sqrt(n), 0.26, 0.46);
    return list.map((i) => {
      const r = Math.sqrt((i + 0.6) / n);
      const a = i * 2.399963 + 0.7;
      let x = W / 2 + Math.cos(a) * r * (W / 2 - side * 0.45);
      let y = H / 2 + Math.sin(a) * r * (H / 2 - side * 0.45);
      // Off the word, up or down.
      const near = side * 0.62;
      if (Math.abs(y - c.y) < near && Math.abs(x - c.x) < side) y = c.y + (Math.sign(y - c.y) || above) * near;
      if (y < side / 2 || y > H - side / 2) y = c.y + above * near;
      return place(x, y, ((i * 37) % 25) - 12, side);
    });
  }
  if (shape === 'pile') {
    const side = 0.62;
    const y = c.y + above * (side * 0.5 + 0.12);
    return list.map((i) => place(W / 2 + (((i * 29) % 11) - 5) * 0.008, y + (((i * 17) % 11) - 5) * 0.008, ((i * 41) % 17) - 8, side));
  }
  // Fan: along an arc whose centre is far below, each turned with it.
  const side = clamp(0.44 - n * 0.018, 0.24, 0.4);
  const sweep = Math.min(64, 15 * (n - 1));
  const R = 0.56;
  const y = c.y + above * (side * 0.5 + 0.14);
  return list.map((i) => {
    const a = n === 1 ? 0 : -sweep / 2 + (i * sweep) / (n - 1);
    const rad = (a * Math.PI) / 180;
    return place(clamp(c.x, 0.5, W - 0.5) + R * Math.sin(rad), y + R * (1 - Math.cos(rad)), a * 0.8, side);
  });
}

/** A picture's width (% of the frame) for its longer side to be `side` of the frame's width. */
export function burstWidth(side, naturalWidth, naturalHeight) {
  const aspect = Math.max(1, naturalWidth || 1) / Math.max(1, naturalHeight || 1);
  return Math.round(side * Math.min(1, aspect) * 1000) / 10;
}

/** What changes on each layer (in order) for it to take part in a burst of this shape. */
export function burstLayout({ id, shape, pictures, center, frameAspect, start, end }) {
  const spec = getBurstShape(shape);
  const places = burstPlaces(spec.id, pictures.length, center, frameAspect);
  const length = end - start;
  // All landed before half its time is gone, however many there are.
  const gap = Math.min(spec.gap, (length * 0.45) / Math.max(1, pictures.length));
  return pictures.map((p, i) => {
    const at = places[i];
    return {
      start: start + i * gap,
      end,
      transform: { x: at.x, y: at.y, width: burstWidth(at.side, p.naturalWidth, p.naturalHeight), scale: 1, rotation: at.rotation, opacity: 100 },
      burst: normalizeBurst({
        id, shape: spec.id, dx: center.x - at.x, dy: center.y - at.y, spin: (i % 2 ? 1 : -1) * 28,
        in: Math.min(spec.in, length * 0.4), out: Math.min(spec.out, length * 0.2)
      })
    };
  });
}

// --- How they fly --------------------------------------------------------------------

const originOf = (layer) => (Number.isFinite(layer.timeOrigin) ? layer.timeOrigin : layer.start);

/** The layer as it is at `time` of its flight; itself, untouched, once it has landed. */
export function burstLayerAt(layer, time) {
  const b = layer?.burst;
  if (!b) return layer;
  const arriving = b.in > 0 ? clamp((time - originOf(layer)) / b.in, 0, 1) : 1;
  const leaving = b.out > 0 ? clamp((time - (layer.end - b.out)) / b.out, 0, 1) : 0;
  if (arriving >= 1 && leaving <= 0) return layer;
  // Out with a little overshoot, back the way it came gathering speed.
  const there = applyEasing(arriving, 'back-out') * (1 - applyEasing(leaving, 'cubic-in'));
  const t = layer.transform;
  return {
    ...layer,
    transform: {
      ...t,
      x: t.x + b.dx * (1 - there),
      y: t.y + b.dy * (1 - there),
      scale: t.scale * Math.max(0.05, 0.12 + 0.88 * there),
      rotation: t.rotation + b.spin * (1 - there),
      opacity: t.opacity * Math.min(1, arriving * 5, (1 - leaving) * 3)
    }
  };
}

/** When it is in the air: what the exporter draws frame by frame. */
export function burstSpans(layer) {
  const b = layer?.burst;
  if (!b) return [];
  const from = originOf(layer);
  return [
    { start: Math.max(layer.start, from), end: Math.min(layer.end, from + b.in) },
    { start: Math.max(layer.start, layer.end - b.out), end: layer.end }
  ].filter((s) => s.end > s.start);
}
