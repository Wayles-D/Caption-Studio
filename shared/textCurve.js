/**
 * CURVED TEXT (V2.9.19) — a caption or a text laid along a curve instead of a
 * straight line, and moving along it. The same maths for the preview and the
 * export (shared/captionGraphics.js paints each letter where this says).
 *
 * Settings (params, all captions / one caption / a text):
 *   textCurve        { shape, waves, motion, speed }
 *     shape  'none' | 'arc' (a bend, up or down) | 'circle' (all the way round) | 'wave'
 *     waves  how many waves across the text (wave only)
 *     motion 'none' | 'bend-in' (flat to curved as it appears) | 'flow' (slides
 *            along the curve — round and round on a circle) | 'ripple' (a wave
 *            running through it)
 *     speed  how fast flow / ripple go (0.25 – 3, 1 = normal)
 *   textCurveAmount  how far it curves, −100…100 — eased between keyframes
 *                    under the property 'curve' (shared/keyframes.js).
 *     arc: 100 bends it into half a circle, arching up; −100 the same, down
 *     circle: how much of the circle the text fills (20…100, sign = which way)
 *     wave: how tall the waves are
 *
 * A point of the flat layout — `s` px along its line from the line's centre,
 * `dy` px below its baseline — maps to where it lies on the curve and which
 * way it then faces (curvePoint). Lines below the first follow the same curve,
 * one line further in.
 */
import { applyEasing } from './motion/easing.js';

export const CURVE_SHAPES = [
  { id: 'none', label: 'Straight', description: 'Text on a straight line.' },
  { id: 'arc', label: 'Arc', description: 'Bends up like a rainbow, or down like a smile.' },
  { id: 'circle', label: 'Circle', description: 'Text all the way round a circle.' },
  { id: 'wave', label: 'Wave', description: 'Text rides a wave.' }
];
export const CURVE_MOTIONS = [
  { id: 'none', label: 'None', description: 'The curve stays still.' },
  { id: 'bend-in', label: 'Bend in', description: 'Straight as it appears, then curves into shape.' },
  { id: 'flow', label: 'Flow along', description: 'Slides along its curve — round and round on a circle.' },
  { id: 'ripple', label: 'Ripple', description: 'A wave runs through the text.' }
];

const SHAPE_IDS = new Set(CURVE_SHAPES.map((c) => c.id));
const MOTION_IDS = new Set(CURVE_MOTIONS.map((c) => c.id));
export const CURVE_AMOUNT_MAX = 100;
const BEND_IN_SECONDS = 0.7;
const DEFAULT_AMOUNT = { arc: 50, circle: 100, wave: 40 };

const finite = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** A textCurve object made safe (never null: shape 'none' when absent or broken). */
export function normalizeTextCurve(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  return {
    shape: SHAPE_IDS.has(c.shape) ? c.shape : 'none',
    waves: clamp(finite(c.waves, 1.5), 0.5, 4),
    motion: MOTION_IDS.has(c.motion) ? c.motion : 'none',
    speed: clamp(finite(c.speed, 1), 0.25, 3)
  };
}

/** The amount a shape starts at when it is first chosen. */
export const defaultCurveAmount = (shape) => DEFAULT_AMOUNT[shape] ?? 0;

/** Whether these params curve their text at all. */
export function hasTextCurve(params) {
  return normalizeTextCurve(params?.textCurve).shape !== 'none';
}

/**
 * The curve in force at `time` for text on screen over `span` ({ start }),
 * or null for straight text. `amount` already has Bend in applied; `travel`
 * is how far (in text widths) Flow has carried it; `ripple` the wave's phase.
 */
export function resolveTextCurve(params, time, span) {
  const curve = normalizeTextCurve(params?.textCurve);
  if (curve.shape === 'none') return null;
  let amount = clamp(finite(params?.textCurveAmount, defaultCurveAmount(curve.shape)), -CURVE_AMOUNT_MAX, CURVE_AMOUNT_MAX);
  const since = Math.max(0, (Number.isFinite(time) ? time : 0) - (Number(span?.start) || 0));
  if (curve.motion === 'bend-in') amount *= applyEasing(Math.min(1, since / BEND_IN_SECONDS), 'ease-out');
  if (Math.abs(amount) < 0.5 && curve.motion !== 'ripple') return null;
  return {
    shape: curve.shape,
    amount,
    waves: curve.waves,
    travel: curve.motion === 'flow' ? since * 0.25 * curve.speed : 0,
    ripple: curve.motion === 'ripple' ? since * Math.PI * 2 * 0.9 * curve.speed : null
  };
}

/** Where a curve's motion changes the picture over `span` — what the exporter samples densely. */
export function textCurveMotionSpans(params, span) {
  const curve = normalizeTextCurve(params?.textCurve);
  if (curve.shape === 'none' || curve.motion === 'none' || !span) return [];
  if (curve.motion === 'bend-in') return [{ start: span.start, end: Math.min(span.end, span.start + BEND_IN_SECONDS) }];
  return [{ start: span.start, end: span.end }];
}

/**
 * Where the flat point (`s` px from its line's centre, `dy` px below its
 * baseline) lies on the curve, relative to that line's centre on its
 * baseline, and the angle (radians) it faces. `width` is the widest line's
 * width, `fontSizePx` the caption's size, `lineIndex` which line (0 = first).
 */
export function curvePoint(curve, { s, dy, width, fontSizePx, lineIndex = 0, lineHeightPx = 0 }) {
  const w = Math.max(1, width);
  const rippleAt = (x) => (curve.ripple == null ? 0 : Math.sin((x / w) * Math.PI * 4 - curve.ripple) * fontSizePx * 0.22);
  const rippleSlope = (x) => (curve.ripple == null ? 0 : Math.cos((x / w) * Math.PI * 4 - curve.ripple) * fontSizePx * 0.22 * ((Math.PI * 4) / w));

  if (curve.shape === 'wave') {
    const height = (curve.amount / CURVE_AMOUNT_MAX) * fontSizePx * 1.4;
    const k = (Math.PI * 2 * curve.waves) / w;
    const x = s + curve.travel * w;
    const y = height * Math.sin(k * x) + rippleAt(x);
    const slope = height * k * Math.cos(k * x) + rippleSlope(x);
    return { x: s, y: y + dy, angle: Math.atan(slope) };
  }

  // Arc and circle: the line wraps round a circle below (arching up) or above
  // (bending down) its centre. An arc of 100 is half a circle; a circle of
  // 100 goes all the way round.
  const up = curve.amount >= 0 ? 1 : -1;
  const sweep = curve.shape === 'circle'
    ? Math.PI * 2 * clamp(Math.abs(curve.amount) / CURVE_AMOUNT_MAX, 0.2, 1)
    : Math.PI * (Math.abs(curve.amount) / CURVE_AMOUNT_MAX);
  // Round a circle, the text's end would run into its start: a word's gap between them.
  const radius = (curve.shape === 'circle' ? w + fontSizePx * 0.8 : w) / Math.max(1e-3, sweep);
  // Lines below the first: on an arc, each follows the same curve one line
  // lower (an arc of smaller circles would crush shorter lines); round a
  // circle, each sits one line further in.
  const ring = curve.shape === 'circle' ? lineIndex : 0;
  const r0 = radius - up * ring * lineHeightPx;
  const travelled = s + curve.travel * w;
  const phi = travelled / radius;
  const r = r0 - up * dy + rippleAt(travelled);
  return {
    x: r * Math.sin(phi),
    // Relative to THIS line's own baseline, which sits lineIndex lines below the first.
    y: up * (radius - r * Math.cos(phi)) - ring * lineHeightPx,
    angle: up * phi
  };
}
