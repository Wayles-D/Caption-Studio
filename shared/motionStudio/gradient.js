/**
 * A GRADIENT INSIDE A SHAPE (drawn since V2.10, editable since V2.9.84):
 *
 *   fill.gradient = { type, colors, angle, cx, cy, radius, fade }
 *
 *   type    'linear' (straight across), 'radial' (from a middle, outwards) or 'conic' (round a
 *           middle, like a swirl: V2.9.117)
 *   colors  2 to 6 colours, evenly spaced along it
 *   angle   linear: degrees, 0 left to right, 90 top to bottom; conic: where the first colour points
 *   turns   conic: how many times the colours come round (1 to 8); they always join up
 *   cx, cy  radial, conic: where its middle is in the shape (0..1; 0.5, 0.5 the centre)
 *   radius  radial: how far it reaches, as a share of the shape's longer side
 *           (0.5: exactly its edge)
 *   fade    it melts away to nothing at its end: a circle filled so is a soft
 *           light, with no blur to draw
 *
 * One property: it is keyframed whole, and two gradients with as many colours
 * as each other blend (./props.js). One draw for the preview and the export.
 */
import { mixColours } from '../keyframes.js';

export const MIN_GRADIENT_COLOURS = 2;
export const MAX_GRADIENT_COLOURS = 6;
export const GRADIENT_DEFAULTS = {
  linear: { type: 'linear', angle: 90 },
  radial: { type: 'radial', cx: 0.5, cy: 0.5, radius: 0.5 },
  conic: { type: 'conic', angle: 0, cx: 0.5, cy: 0.5, turns: 1 }
};

const HEX6 = /^#[0-9a-f]{6}$/i;

/** Looks to start from (the panel's swatches): their colours only, so the kind and direction stay as set. */
export const GRADIENT_LOOKS = [
  { id: 'dawn', label: 'Dawn', colors: ['#0A1C9E', '#2C55FF', '#8FC4FF', '#FFD0B0'] },
  { id: 'ember', label: 'Ember', colors: ['#E5380F', '#FF6A2C', '#FFB27F'] },
  { id: 'cobalt', label: 'Cobalt to orange', colors: ['#1E3CFF', '#6C8BFF', '#FFB48A', '#FF4A1C'] },
  { id: 'glow', label: 'Glowing ball', colors: ['#FFE3C2', '#FFA25C', '#FF5A1F', '#E0300F'] },
  { id: 'lagoon', label: 'Lagoon', colors: ['#063B4F', '#0FA3A3', '#B8F2D0'] },
  { id: 'orchid', label: 'Orchid', colors: ['#3A0F6B', '#C03CC8', '#FFB3D1'] },
  { id: 'steel', label: 'Steel', colors: ['#FFFFFF', '#B9BBC6', '#50525E'] },
  { id: 'night', label: 'Night', colors: ['#0A0A0D', '#10132E', '#2A1410'] },
  { id: 'swirl', label: 'Swirl', colors: ['#E11D2E', '#F5D90A', '#FFF4D0', '#F08AD0', '#EE2FA5'] },
  { id: 'chrome', label: 'Chrome', colors: ['#F4F6FA', '#7C8594', '#FFFFFF', '#3C434F'] },
  { id: 'citrus', label: 'Citrus', colors: ['#D9F99D', '#A3E635', '#FACC15'] },
  { id: 'ocean', label: 'Ocean', colors: ['#0EA5E9', '#22D3EE', '#E0F7FF', '#1D4ED8'] }
];

/** A first gradient from one colour: a lighter version of it at the other end. */
export function gradientFromColour(hex) {
  const from = HEX6.test(hex) ? hex.toUpperCase() : '#7C5CFF';
  // White has nowhere lighter to go: it shades down instead.
  const light = parseInt(from.slice(1, 3), 16) + parseInt(from.slice(3, 5), 16) + parseInt(from.slice(5, 7), 16) > 660;
  return { ...GRADIENT_DEFAULTS.linear, colors: [from, mixColours(from, light ? '#8A8FA3' : '#FFFFFF', 0.55).toUpperCase()] };
}

/** The other kind, keeping its colours and fade. */
export function gradientOfType(g, type) {
  if (g?.type === type) return g;
  return { ...GRADIENT_DEFAULTS[type], colors: g.colors, ...(g.fade ? { fade: true } : {}), ...(g.along ? { along: true } : {}) };
}

/** One colour more (between the last two, so nothing jumps) or, with `index`, that one fewer. */
export function addGradientColour(g) {
  if (g.colors.length >= MAX_GRADIENT_COLOURS) return g;
  const c = g.colors;
  return { ...g, colors: [...c.slice(0, -1), mixColours(c[c.length - 2], c[c.length - 1], 0.5).toUpperCase(), c[c.length - 1]] };
}
export function removeGradientColour(g, index) {
  if (g.colors.length <= MIN_GRADIENT_COLOURS) return g;
  return { ...g, colors: g.colors.filter((_, i) => i !== index) };
}

const FADE_STEPS = 12;
const alphaHex = (a) => Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0');

/** The colour stops [[at, colour]]: evenly spaced; a fade eases every one down to nothing at the end. */
export function gradientStops(g) {
  const colors = Array.isArray(g.colors) && g.colors.length ? g.colors : ['#FFFFFF', '#000000'];
  const n = colors.length - 1;
  if (g.type === 'conic') {
    // Round and round, the last colour running back into the first.
    const turns = Math.max(1, Math.min(8, Math.round(Number(g.turns) || 1))); const all = colors.length * turns;
    return Array.from({ length: all + 1 }, (_, i) => [i / all, colors[i % colors.length]]);
  }
  if (!g.fade || !colors.every((c) => HEX6.test(c))) return colors.map((c, i) => [n ? i / n : 0, c]);
  return Array.from({ length: FADE_STEPS + 1 }, (_, i) => {
    const at = i / FADE_STEPS;
    const seg = Math.min(n - 1, Math.floor(at * n));
    const c = n ? mixColours(colors[seg], colors[seg + 1], at * n - seg) : colors[0];
    // Smooth at both ends, so neither the middle nor the edge shows a ring.
    const left = (1 + Math.cos(Math.PI * at)) / 2;
    return [at, `${c}${alphaHex(left)}`];
  });
}

/**
 * A swirl's stops with its angle worked into them. The export's canvas always
 * starts one at the top and ignores the angle it is given, so both start there
 * and the colours are moved round instead: the same swirl on both.
 */
function turnedStops(g) {
  const stops = gradientStops(g); const n = stops.length - 1;
  const by = (((((Number(g.angle) || 0) + 90) / 360) % 1) + 1) % 1;
  if (by < 1e-6) return stops;
  const at = (1 - by) * n; const i = Math.min(n - 1, Math.floor(at)); const [a, b] = [stops[i][1], stops[i + 1][1]];
  const top = HEX6.test(a) && HEX6.test(b) ? mixColours(a, b, at - i) : a;
  return [[0, top], ...stops.slice(0, -1).map(([x, c]) => [(x + by) % 1, c]).sort((p, q) => p[0] - q[0]), [1, top]];
}

/** The canvas gradient for a shape whose outline fills the box { x, y, w, h }. */
export function gradientFor(ctx, g, b) {
  let grad;
  if (g.type === 'conic' && ctx.createConicGradient) {
    grad = ctx.createConicGradient(-Math.PI / 2, b.x + b.w * (g.cx ?? 0.5), b.y + b.h * (g.cy ?? 0.5));
  } else if (g.type === 'radial') {
    const cx = b.x + b.w * (g.cx ?? 0.5); const cy = b.y + b.h * (g.cy ?? 0.5);
    grad = ctx.createRadialGradient(cx, cy, 0, b.x + b.w / 2, b.y + b.h / 2, Math.max(0.01, Math.max(b.w, b.h) * (g.radius ?? 0.6)));
  } else {
    const a = ((g.angle ?? 90) * Math.PI) / 180;
    const cx = b.x + b.w / 2; const cy = b.y + b.h / 2;
    const reach = (Math.abs(Math.cos(a)) * b.w + Math.abs(Math.sin(a)) * b.h) / 2;
    grad = ctx.createLinearGradient(cx - Math.cos(a) * reach, cy - Math.sin(a) * reach, cx + Math.cos(a) * reach, cy + Math.sin(a) * reach);
  }
  // A colour the canvas cannot read (written by code) is left out rather than stopping the frame.
  (g.type === 'conic' && ctx.createConicGradient ? turnedStops(g) : gradientStops(g)).forEach(([at, c]) => { try { grad.addColorStop(at, c); } catch { /* skipped */ } });
  return grad;
}
