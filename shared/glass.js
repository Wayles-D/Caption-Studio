/**
 * COLOUR TONES AND THE GLASS LOOK (V2.9.30) — shared by graphics, shapes and
 * pictures, in the editor and the export alike.
 *
 *   tone   a colour's own opacity (0-100) and how much darker (-100) or
 *          lighter (+100) it is drawn — the stored colour never changes.
 *   glass  a frosted surface, like iPhone's panels: the VIDEO behind it
 *          really blurred (frost, 0-100), the surface's colour laid over it
 *          as a tint, a soft sheen from the top and a light edge.
 *
 * The blur needs the video's pixels, which each side has differently, so it
 * is NOT drawn by the layer itself: each glass layer draws its surfaces as a
 * white MASK (drawGlassMask, by the layer's own painting code, so the mask
 * follows its animation exactly), and
 *   - the preview lays a blurred copy of the video through it on the canvas
 *     that sits directly on the video (objectEffects.js), and
 *   - the export does the same with FFmpeg — one masked gblur pass per frost
 *     strength, the object blur's own stages (graphicsCompositor.js).
 * Both blur the video beneath every layer, so they agree.
 */

const finite = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const HEX = /^#[0-9a-f]{6}$/i;

// --- Tones ---------------------------------------------------------------------------
export const NEUTRAL_TONE = Object.freeze({ opacity: 100, shade: 0 });

export function normalizeTone(raw) {
  return {
    opacity: clamp(Math.round(finite(raw?.opacity, 100)), 0, 100),
    shade: clamp(Math.round(finite(raw?.shade, 0)), -100, 100)
  };
}

export const isNeutralTone = (t) => !t || ((t.opacity ?? 100) >= 100 && !(t.shade));

/** The colour as drawn: darker towards black, lighter towards white, at its opacity. */
export function toneColour(hex, tone = null, alphaScale = 1) {
  const h = HEX.test(hex || '') ? hex : '#FFFFFF';
  const n = parseInt(h.slice(1), 16);
  let r = (n >> 16) & 255; let g = (n >> 8) & 255; let b = n & 255;
  const shade = clamp(finite(tone?.shade, 0), -100, 100) / 100;
  const to = shade < 0 ? 0 : 255;
  const k = Math.abs(shade);
  r = Math.round(r + (to - r) * k); g = Math.round(g + (to - g) * k); b = Math.round(b + (to - b) * k);
  const a = clamp(finite(tone?.opacity, 100), 0, 100) / 100 * alphaScale;
  return a >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Math.round(a * 1000) / 1000})`;
}

// --- Glass ---------------------------------------------------------------------------
export const DEFAULT_FROST = 50;
/** A picture's glass CARD: how far it reaches past the picture (authored px), and its tint. */
export const DEFAULT_GLASS_CARD = Object.freeze({ padding: 12, color: '#FFFFFF', opacity: 18, shade: 0 });

/**
 * A layer's glass, or null when it has none. `card` adds a picture's card
 * fields (its padding and tint).
 */
export function normalizeGlass(raw, { card = false } = {}) {
  if (!raw || typeof raw !== 'object' || raw.enabled === false) return null;
  const glass = { enabled: true, frost: clamp(Math.round(finite(raw.frost, DEFAULT_FROST)), 0, 100) };
  if (card) {
    glass.padding = clamp(finite(raw.padding, DEFAULT_GLASS_CARD.padding), 0, 60);
    glass.color = HEX.test(raw.color || '') ? raw.color.toUpperCase() : DEFAULT_GLASS_CARD.color;
    Object.assign(glass, normalizeTone({ opacity: raw.opacity ?? DEFAULT_GLASS_CARD.opacity, shade: raw.shade }));
  }
  return glass;
}

/** `{ glass }` for a layer that has it, `{}` for one that does not — so older projects keep their shape. */
export const glassField = (raw, opts) => {
  const glass = normalizeGlass(raw, opts);
  return glass ? { glass } : {};
};

export const hasGlass = (layer) => !!layer?.glass?.enabled;

/**
 * The blur's Gaussian sigma in this canvas's pixels — the export's gblur
 * gets the same number. Frost moves in steps of 10, so a project needs at
 * most a handful of blur passes in the export.
 */
export function glassSigma(frost, canvasWidth) {
  const step = Math.round(clamp(finite(frost, DEFAULT_FROST), 0, 100) / 10) * 10;
  return Math.round(Math.max(1, step * 0.14) * (canvasWidth / 330) * 10) / 10;
}

/**
 * The glass's own light, over a surface whose path is the CURRENT path (in
 * the current transform): a soft sheen from the top and a thin light edge,
 * brighter along the top. `box` is the surface's bounds in the same space,
 * `unit` the layer's px per authored px.
 */
export function finishGlass(o, box, unit) {
  const { y, h } = box;
  o.save();
  const sheen = o.createLinearGradient(0, y, 0, y + h);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.26)');
  sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.07)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0.02)');
  o.fillStyle = sheen;
  o.fill();
  const edge = o.createLinearGradient(0, y, 0, y + h);
  edge.addColorStop(0, 'rgba(255, 255, 255, 0.7)');
  edge.addColorStop(0.5, 'rgba(255, 255, 255, 0.22)');
  edge.addColorStop(1, 'rgba(255, 255, 255, 0.38)');
  o.strokeStyle = edge;
  o.lineWidth = Math.max(1, 1.1 * unit);
  o.lineJoin = 'round';
  o.stroke();
  o.restore();
}
