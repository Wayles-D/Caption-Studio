/**
 * GRAPHICS (V2.9.29): ready-made graphic pieces — each a live, editable card
 * on its own lane, drawn by THIS code in the editor and the export alike:
 *
 *   highlight   two lines; the second on a coloured highlight bar
 *   lowerthird  a name and a role on a bar, low on the screen
 *   tag         a short word in a rounded pill (an icon if wanted)
 *   typed       a card whose text types itself in, with a cursor
 *   icontile    a rounded square holding an icon, a label under it
 *
 * Each animates in (and out) in its own way over `animIn` / `animOut`
 * seconds. Like a shape, a graphic has a place (transform: x, y, scale,
 * rotation, opacity — keyframeable), fades, and a span on the timeline.
 * Sizes are authored against a 330px-wide frame (as every layer is) and
 * scale with the canvas.
 *
 * V2.9.30: each colour has a tone (its opacity, darker / lighter), the
 * piece's main surface can be glass (shared/glass.js), and a caption or a
 * word can BECOME a graphic (graphicFromCaption).
 */
import { createClipId } from './audioTimeline.js';
import { layerKeyframesField, layerAtTime, layerKeyframeSpans } from './layerKeyframes.js';
import { fadeFactor, fadeSpans, normalizeFade } from './adjust.js';
import { keywordIconPaths, isKeywordIcon } from './motion/keywordIcons.js';
import { normalizeMotionList, evaluateMotions, motionActiveSpans } from './motion/motion.js';
import { applyMotionToCanvas } from './motion/canvas.js';
import { transform3dField } from './transform3d.js';
import { normalizeTone, isNeutralTone, toneColour, glassField, hasGlass, finishGlass } from './glass.js';

const AUTHORED_FRAME_WIDTH = 330;
export const DEFAULT_GRAPHIC_DURATION = 4;
const MIN_GRAPHIC_DURATION = 0.2;

const finite = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const colour = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
const text = (v, d) => (typeof v === 'string' ? v.slice(0, 120) : d);

// --- The templates -------------------------------------------------------------
/**
 * Each template: its label, where it sits by default (x, y in %), and its
 * starting words and colours. `fields` are what its panel lets you edit.
 */
export const GRAPHIC_TEMPLATES = {
  highlight: {
    label: 'Highlight label', x: 50, y: 34,
    content: { line1: 'This is the', line2: 'BIG IDEA' },
    style: { textColor: '#FFFFFF', accent: '#FFD60A', accentText: '#111114' },
    fields: [['line1', 'First line'], ['line2', 'Highlighted line']]
  },
  lowerthird: {
    label: 'Name lower-third', x: 38, y: 80,
    content: { name: 'Alex Morgan', role: 'Founder, BHYND' },
    style: { textColor: '#FFFFFF', accent: '#7C5CFF', accentText: '#FFFFFF', panel: '#111114' },
    fields: [['name', 'Name'], ['role', 'Role']]
  },
  tag: {
    label: 'Tag pill', x: 50, y: 22,
    content: { text: 'NEW', icon: 'Zap' },
    style: { accent: '#FF3B6B', accentText: '#FFFFFF' },
    fields: [['text', 'Word']]
  },
  typed: {
    label: 'Typed-text card', x: 50, y: 50,
    content: { text: 'Here is what nobody tells you…' },
    style: { textColor: '#111114', panel: '#FFFFFF', accent: '#111114' },
    fields: [['text', 'Text']],
    typeSpeed: 18
  },
  icontile: {
    label: 'Icon tile', x: 50, y: 40,
    content: { icon: 'Lightbulb', label: 'Big idea' },
    style: { accent: '#0A84FF', accentText: '#FFFFFF', textColor: '#FFFFFF' },
    fields: [['label', 'Label']]
  }
};
export const GRAPHIC_KINDS = Object.keys(GRAPHIC_TEMPLATES);
export const isGraphicKind = (k) => GRAPHIC_KINDS.includes(k);
/** The templates that hold an icon. */
export const GRAPHIC_ICON_KINDS = ['tag', 'icontile'];
/** Each template's main surface — the colour that becomes the glass (V2.9.30), and its name in the panel. */
export const GRAPHIC_GLASS_SURFACE = {
  highlight: { key: 'accent', name: 'bar' },
  lowerthird: { key: 'panel', name: 'panel' },
  tag: { key: 'accent', name: 'pill' },
  typed: { key: 'panel', name: 'card' },
  icontile: { key: 'accent', name: 'tile' }
};

// --- The model ---------------------------------------------------------------------
export function normalizeGraphicLayer(raw) {
  if (!raw || typeof raw !== 'object' || !isGraphicKind(raw.kind)) return null;
  const kind = raw.kind;
  const tpl = GRAPHIC_TEMPLATES[kind];
  const start = Math.max(0, finite(raw.start, 0));
  const end = Math.max(start + MIN_GRAPHIC_DURATION, finite(raw.end, start + DEFAULT_GRAPHIC_DURATION));
  const t = raw.transform || {};
  const c = raw.content || {};
  const s = raw.style || {};
  const content = {};
  Object.entries(tpl.content).forEach(([k, d]) => { content[k] = k === 'icon' ? (isKeywordIcon(c[k]) ? c[k] : (c[k] === '' ? '' : d)) : text(c[k], d); });
  const style = {};
  Object.entries(tpl.style).forEach(([k, d]) => { style[k] = colour(s[k], d); });
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : createClipId('gfx'),
    kind,
    start,
    end,
    enabled: raw.enabled !== false,
    transform: {
      x: finite(t.x, tpl.x),
      y: finite(t.y, tpl.y),
      scale: clamp(finite(t.scale, 1), 0.05, 20),
      rotation: finite(t.rotation, 0),
      opacity: clamp(finite(t.opacity, 100), 0, 100)
    },
    content,
    style: { ...style, fontFamily: typeof s.fontFamily === 'string' && s.fontFamily ? s.fontFamily : null },
    // Each colour's tone (shared/glass.js) — only those changed.
    ...tonesField(raw.tones, tpl.style),
    // How long its way in and way out take (seconds); each held to half its span.
    animIn: clamp(finite(raw.animIn, 0.6), 0, 3),
    animOut: clamp(finite(raw.animOut, 0.4), 0, 3),
    ...(kind === 'typed' ? { typeSpeed: clamp(finite(raw.typeSpeed, tpl.typeSpeed), 2, 80) } : {}),
    ...(normalizeFade(raw.fadeIn) > 0 ? { fadeIn: normalizeFade(raw.fadeIn) } : {}),
    ...(normalizeFade(raw.fadeOut) > 0 ? { fadeOut: normalizeFade(raw.fadeOut) } : {}),
    ...layerKeyframesField(raw.keyframes),
    ...(Number.isFinite(raw.timeOrigin) ? { timeOrigin: raw.timeOrigin } : {}),
    ...transform3dField(raw.transform3d),
    ...glassField(raw.glass),
    // The shared motion engine (V2.9.31): entrance, emphasis, exit, loop — on
    // top of its own way in and out. Only stored when it has any.
    ...motionsField(raw.motions)
  };
}

function motionsField(raw) {
  const motions = normalizeMotionList(raw);
  return motions.length ? { motions } : {};
}

// How far a motion's offsets move a graphic, per object unit: a fifth of its
// shorter side (as for pictures and shapes), never less than a small step.
const GRAPHIC_MOTION_UNIT = 0.2;

function tonesField(raw, styleKeys) {
  const tones = {};
  Object.keys(styleKeys).forEach((k) => {
    const t = raw?.[k] ? normalizeTone(raw[k]) : null;
    if (t && !isNeutralTone(t)) tones[k] = t;
  });
  return Object.keys(tones).length ? { tones } : {};
}

export function normalizeGraphicLayerList(raw) {
  let list = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw); } catch { return []; }
  }
  return (Array.isArray(list) ? list : []).map(normalizeGraphicLayer).filter(Boolean);
}

/** A new graphic of a kind at `start`: its template's words, colours and place. */
export function createGraphicLayer({ kind = 'highlight', start = 0, duration = DEFAULT_GRAPHIC_DURATION, ...rest } = {}) {
  return normalizeGraphicLayer({ ...rest, id: createClipId('gfx'), kind, start, end: start + duration });
}

/**
 * A CAPTION (or one word of it) AS A GRAPHIC: its words poured into the
 * template — the last of them on the highlight's bar, all of them as a
 * name, a pill's word, a typed line or a tile's label — over the caption's
 * own span, centred where the caption sat (`x`, `y` in %). The typed card
 * types at the pace the words were spoken, finishing a little before the
 * line ends.
 */
export function graphicFromCaption({ kind, words, start, end, x = 50, y = 50 }) {
  const list = (words || []).map((w) => String(w || '').trim()).filter(Boolean);
  const all = list.join(' ');
  if (!isGraphicKind(kind) || !all) return null;
  let content;
  if (kind === 'highlight') {
    const onBar = list.length > 1 ? Math.max(1, Math.ceil(list.length / 3)) : 1;
    content = { line1: list.slice(0, list.length - onBar).join(' '), line2: list.slice(-onBar).join(' ') };
  } else if (kind === 'lowerthird') content = { name: all, role: '' };
  else if (kind === 'tag') content = { text: all };
  else if (kind === 'typed') content = { text: all };
  else content = { label: all };
  const span = Math.max(MIN_GRAPHIC_DURATION, end - start);
  const extra = kind === 'typed'
    ? { typeSpeed: clamp(all.length / Math.max(0.3, span * 0.75 - 0.6), 2, 80) }
    : {};
  return normalizeGraphicLayer({
    id: createClipId('gfx'), kind, start, end: start + span,
    transform: { x: clamp(x, 0, 100), y: clamp(y, 0, 100) },
    content: { ...GRAPHIC_TEMPLATES[kind].content, ...content },
    ...extra
  });
}

export const isGraphicLayerActive = (g, time) => !!g && g.enabled !== false && time >= g.start && time < g.end;

export function getGraphicLayerBoundaryTimes(list) {
  const times = [];
  (list || []).forEach((g) => { if (g.enabled !== false) times.push(g.start, g.end); });
  return times;
}

/** Its animation clock's origin (a split's later half keeps the original's, so its way in is not replayed). */
const originOf = (g) => (Number.isFinite(g.timeOrigin) ? g.timeOrigin : g.start);

/** Where it animates — what the exporter samples densely: its way in (and typing), way out, keyframes and fades. */
export function graphicLayerMotionSpans(g) {
  const half = (g.end - g.start) / 2;
  const spans = [];
  const inEnd = originOf(g) + Math.min(g.animIn, half) + (g.kind === 'typed' ? typingSeconds(g) : 0);
  if (inEnd > g.start) spans.push({ start: g.start, end: Math.min(g.end, inEnd) });
  if (g.animOut > 0) spans.push({ start: g.end - Math.min(g.animOut, half), end: g.end });
  // The typed card's cursor blinks the whole time it shows.
  if (g.kind === 'typed') spans.push({ start: g.start, end: g.end });
  if (g.motions) spans.push(...motionActiveSpans(g.motions, g));
  return [...spans, ...layerKeyframeSpans(g), ...fadeSpans(g.start, g.end, g.fadeIn, g.fadeOut).map(([start, end]) => ({ start, end }))];
}

const typingSeconds = (g) => (g.content.text || '').length / (g.typeSpeed || 18);

// --- Easing ------------------------------------------------------------------------
const easeOut = (p) => 1 - (1 - p) ** 3;
const backOut = (p) => { const c = 1.7; return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2; };
const step01 = (t, a, b) => clamp((t - a) / Math.max(1e-6, b - a), 0, 1);

/** How far in (0-1) and out (0-1) a graphic is at `time`, and its local time. */
function phases(g, time) {
  const half = (g.end - g.start) / 2;
  const tin = Math.min(g.animIn, half);
  const tout = Math.min(g.animOut, half);
  const local = time - originOf(g);
  return {
    local,
    pin: tin > 0 ? clamp(local / tin, 0, 1) : 1,
    pout: tout > 0 ? clamp((time - (g.end - tout)) / tout, 0, 1) : 0
  };
}

// --- Layout ------------------------------------------------------------------------
const fontOf = (g, weight, size) => `${weight} ${Math.max(1, size).toFixed(2)}px "${g.style.fontFamily || 'Poppins'}", "Poppins", sans-serif`;

function measureWith(ctx, font, str) {
  if (!ctx) return str.length * 0.56 * parseFloat(font.match(/([\d.]+)px/)[1]);
  ctx.font = font;
  return ctx.measureText(str).width;
}

/**
 * The graphic's box at rest, in canvas px, and the sizes its painter uses.
 * `measure` is any 2D context (for real text widths); without one the widths
 * are estimated.
 */
function layout(g, unit, measure) {
  return { ...layoutBox(g, unit, measure), unit };
}

function layoutBox(g, unit, measure) {
  const c = g.content;
  if (g.kind === 'highlight') {
    const s1 = 15 * unit; const s2 = 26 * unit; const pad = 8 * unit;
    const w1 = measureWith(measure, fontOf(g, 600, s1), c.line1);
    const w2 = measureWith(measure, fontOf(g, 800, s2), c.line2);
    const w = Math.max(w1, w2 + pad * 2) + 2 * unit;
    const line1H = c.line1 ? s1 * 1.3 : 0;
    return { w, h: line1H + s2 * 1.35 + pad * 0.6, s1, s2, pad, w1, w2, line1H };
  }
  if (g.kind === 'lowerthird') {
    const sN = 17 * unit; const sR = 11 * unit; const pad = 10 * unit; const bar = 5 * unit;
    const wN = measureWith(measure, fontOf(g, 700, sN), c.name);
    const wR = c.role ? measureWith(measure, fontOf(g, 500, sR), c.role) : 0;
    return { w: bar + pad * 2 + Math.max(wN, wR), h: pad * 1.6 + sN * 1.2 + (c.role ? sR * 1.3 : 0), sN, sR, pad, bar, wN, wR };
  }
  if (g.kind === 'tag') {
    const s = 13 * unit; const padX = 12 * unit; const hasIcon = !!c.icon; const icon = hasIcon ? s * 1.1 : 0;
    const wT = measureWith(measure, fontOf(g, 800, s), c.text);
    return { w: padX * 2 + wT + (hasIcon ? icon + 6 * unit : 0), h: s * 2.1, s, padX, icon, wT };
  }
  if (g.kind === 'typed') {
    const s = 15 * unit; const pad = 14 * unit; const maxW = 240 * unit;
    const lines = wrap(measure, fontOf(g, 600, s), c.text, maxW - pad * 2);
    const wText = Math.max(...lines.map((l) => measureWith(measure, fontOf(g, 600, s), l)), s);
    return { w: wText + pad * 2 + s * 0.6, h: lines.length * s * 1.35 + pad * 2, s, pad, lines };
  }
  // icontile
  const tile = 64 * unit; const sL = 12 * unit;
  const wL = c.label ? measureWith(measure, fontOf(g, 700, sL), c.label) : 0;
  return { w: Math.max(tile, wL), h: tile + (c.label ? sL * 2 : 0), tile, sL, wL };
}

function wrap(measure, font, str, maxW) {
  const words = String(str || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  words.forEach((w) => {
    const next = line ? `${line} ${w}` : w;
    if (line && measureWith(measure, font, next) > maxW) { lines.push(line); line = w; } else line = next;
  });
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

/** The graphic AT REST on a canvas of this size (also the box the selection handles wrap). */
export function resolveGraphicGeometry(g, canvasWidth, canvasHeight, measure = null) {
  const pxScale = canvasWidth / AUTHORED_FRAME_WIDTH;
  const unit = pxScale * g.transform.scale;
  const box = layout(g, unit, measure);
  return {
    centerX: canvasWidth * (g.transform.x / 100),
    centerY: canvasHeight * (g.transform.y / 100),
    width: box.w,
    height: box.h,
    rotationDeg: g.transform.rotation,
    pxScale
  };
}

// --- Painting ----------------------------------------------------------------------
function roundRect(o, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  o.beginPath();
  o.moveTo(x + rr, y);
  o.arcTo(x + w, y, x + w, y + h, rr);
  o.arcTo(x + w, y + h, x, y + h, rr);
  o.arcTo(x, y + h, x, y, rr);
  o.arcTo(x, y, x + w, y, rr);
  o.closePath();
}

function drawIcon(o, name, cx, cy, size, stroke) {
  if (!name || typeof globalThis.Path2D !== 'function') return;
  o.save();
  o.translate(cx, cy);
  o.scale(size / 24, size / 24);
  o.translate(-12, -12);
  o.strokeStyle = stroke; o.lineWidth = 2.2; o.lineCap = 'round'; o.lineJoin = 'round';
  keywordIconPaths(name).forEach((d) => o.stroke(new globalThis.Path2D(d)));
  o.restore();
}

/**
 * Paints the graphic's content, centred on (0,0), at its way-in progress
 * `pin` and local time.
 *
 * Every colour is drawn through its tone (shared/glass.js). Each piece has
 * ONE main surface — the highlight's bar, the lower-third's panel, the pill,
 * the typed card, the tile — and with glass on, that surface is the glass:
 * its colour a tint over the blurred video, with the glass's sheen and edge.
 * In `mask` mode only the glass surface is drawn, in white (the blur's mask).
 */
function paint(o, g, box, pin, local, mask = false) {
  const c = g.content;
  const unit = box.unit;
  const glass = hasGlass(g);
  const col = (key) => toneColour(g.style[key], g.tones?.[key]);
  // A surface whose path is the current path: in mask mode white if it is the
  // glass, nothing if not; otherwise its colour, and the glass's light on it.
  const surface = (key, bounds, isGlass) => {
    if (mask) {
      if (isGlass) { o.fillStyle = '#FFFFFF'; o.fill(); }
      return;
    }
    o.fillStyle = col(key);
    o.fill();
    if (isGlass && glass) finishGlass(o, bounds, unit);
  };
  const rectPath = (x, y, w, h) => { o.beginPath(); o.rect(x, y, w, h); };
  o.textBaseline = 'middle';
  if (g.kind === 'highlight') {
    const top = -box.h / 2;
    // Line 1 rises and fades in; then the bar wipes across; then line 2 shows.
    const p1 = easeOut(step01(pin, 0, 0.55));
    if (!mask && c.line1) {
      o.save();
      o.globalAlpha *= p1;
      o.fillStyle = col('textColor');
      o.font = fontOf(g, 600, box.s1);
      o.textAlign = 'left';
      o.fillText(c.line1, -box.w / 2, top + box.s1 * 0.65 + (1 - p1) * box.s1 * 0.6);
      o.restore();
    }
    const barW = box.w2 + box.pad * 2;
    const barH = box.s2 * 1.35;
    const barY = top + box.line1H;
    const pb = easeOut(step01(pin, 0.25, 0.8));
    if (pb > 0) {
      rectPath(-box.w / 2, barY, barW * pb, barH);
      surface('accent', { y: barY, h: barH }, true);
    }
    const p2 = step01(pin, 0.55, 1);
    if (!mask && p2 > 0) {
      o.save();
      o.globalAlpha *= p2;
      o.beginPath(); o.rect(-box.w / 2, barY, barW * pb, barH); o.clip();
      o.fillStyle = col('accentText');
      o.font = fontOf(g, 800, box.s2);
      o.fillText(c.line2, -box.w / 2 + box.pad, barY + barH / 2);
      o.restore();
    }
    return;
  }
  if (g.kind === 'lowerthird') {
    // The accent bar drops in; the panel wipes out from it; name, then role.
    const left = -box.w / 2;
    const top = -box.h / 2;
    const pBar = easeOut(step01(pin, 0, 0.35));
    const pPanel = easeOut(step01(pin, 0.2, 0.75));
    o.save();
    // The panel is a touch see-through as made; glass sets its own tint.
    if (!glass) o.globalAlpha *= 0.92;
    rectPath(left + box.bar, top, (box.w - box.bar) * pPanel, box.h);
    surface('panel', { y: top, h: box.h }, true);
    o.restore();
    if (!mask) {
      rectPath(left, top + box.h * (1 - pBar) / 2, box.bar, box.h * pBar);
      surface('accent', null, false);
    }
    if (mask) return;
    o.save();
    o.beginPath(); o.rect(left + box.bar, top, (box.w - box.bar) * pPanel, box.h); o.clip();
    o.textAlign = 'left';
    // The name slides in...
    const pN = easeOut(step01(pin, 0.45, 0.85));
    o.save();
    o.globalAlpha *= pN;
    o.fillStyle = col('textColor');
    o.font = fontOf(g, 700, box.sN);
    o.fillText(c.name, left + box.bar + box.pad - (1 - pN) * box.pad * 2, top + box.pad * 0.8 + box.sN * 0.6);
    o.restore();
    // ...then the role fades in under it, in the accent colour.
    if (c.role) {
      o.globalAlpha *= step01(pin, 0.6, 1);
      o.fillStyle = col('accent');
      o.font = fontOf(g, 500, box.sR);
      o.fillText(c.role, left + box.bar + box.pad, top + box.pad * 0.8 + box.sN * 1.2 + box.sR * 0.65);
    }
    o.restore();
    return;
  }
  if (g.kind === 'tag') {
    // Pops in with a little overshoot.
    const k = Math.max(0, backOut(step01(pin, 0, 1)));
    o.scale(k, k);
    roundRect(o, -box.w / 2, -box.h / 2, box.w, box.h, box.h / 2);
    surface('accent', { y: -box.h / 2, h: box.h }, true);
    if (mask) return;
    o.fillStyle = col('accentText');
    o.font = fontOf(g, 800, box.s);
    o.textAlign = 'left';
    let x = -box.w / 2 + box.padX;
    if (box.icon) { drawIcon(o, c.icon, x + box.icon / 2, 0, box.icon, col('accentText')); x += box.icon + box.s * 0.45; }
    o.fillText(c.text, x, box.s * 0.04);
    return;
  }
  if (g.kind === 'typed') {
    // The card settles in; then its text types itself, a cursor at its end.
    const pc = easeOut(step01(pin, 0, 1));
    o.globalAlpha *= pc;
    o.translate(0, (1 - pc) * box.s);
    roundRect(o, -box.w / 2, -box.h / 2, box.w, box.h, box.s * 0.7);
    surface('panel', { y: -box.h / 2, h: box.h }, true);
    if (mask) return;
    const typingFrom = Math.min(g.animIn, (g.end - g.start) / 2);
    const shown = Math.max(0, Math.floor((local - typingFrom) * (g.typeSpeed || 18)));
    o.fillStyle = col('textColor');
    o.font = fontOf(g, 600, box.s);
    o.textAlign = 'left';
    // Characters shown so far, line by line; the cursor follows the last one.
    let remaining = shown;
    let cursorAt = null;
    box.lines.forEach((line, i) => {
      const part = line.slice(0, Math.max(0, remaining));
      const y = -box.h / 2 + box.pad + box.s * 0.68 + i * box.s * 1.35;
      o.fillText(part, -box.w / 2 + box.pad, y);
      if (!cursorAt && (remaining <= line.length || i === box.lines.length - 1)) cursorAt = { x: -box.w / 2 + box.pad + o.measureText(part).width, y };
      remaining -= line.length + 1;
    });
    // The cursor blinks twice a second.
    if (cursorAt && Math.floor(local * 2) % 2 === 0) {
      o.fillStyle = col('accent');
      o.fillRect(cursorAt.x + box.s * 0.08, cursorAt.y - box.s * 0.55, box.s * 0.09, box.s * 1.1);
    }
    return;
  }
  // icontile: the tile pops in turning a little; the icon grows in; the label fades up.
  const pt = step01(pin, 0, 0.7);
  const k = Math.max(0, backOut(pt));
  const top = -box.h / 2;
  o.save();
  o.translate(0, top + box.tile / 2);
  o.rotate((1 - easeOut(pt)) * -0.25);
  o.scale(k, k);
  roundRect(o, -box.tile / 2, -box.tile / 2, box.tile, box.tile, box.tile * 0.26);
  surface('accent', { y: -box.tile / 2, h: box.tile }, true);
  const pi = easeOut(step01(pin, 0.3, 1));
  if (!mask && c.icon) drawIcon(o, c.icon, 0, 0, box.tile * 0.5 * pi, col('accentText'));
  o.restore();
  if (!mask && c.label) {
    const pl = easeOut(step01(pin, 0.5, 1));
    o.globalAlpha *= pl;
    o.fillStyle = col('textColor');
    o.font = fontOf(g, 700, box.sL);
    o.textAlign = 'center';
    o.fillText(c.label, 0, top + box.tile + box.sL * 1.05 + (1 - pl) * box.sL * 0.6);
  }
}

/**
 * Draws a graphic at `time` — its keyframes (shared/layerKeyframes.js), way
 * in, way out, fades and opacity — onto `ctx`. Returns its resting geometry
 * (for the editor's selection box). With `mask`, draws only its glass
 * surface in white: the blur's mask (shared/glass.js).
 */
export function drawGraphicLayer(ctx, keyframed, { canvasWidth, canvasHeight, time, mask = false }) {
  const g = layerAtTime(keyframed, time);
  const geo = resolveGraphicGeometry(g, canvasWidth, canvasHeight, ctx);
  if (!isGraphicLayerActive(g, time)) return geo;
  const { local, pin, pout } = phases(g, time);
  // Its way out: it fades and drops a little.
  const outAlpha = 1 - easeOut(pout);
  // Its motions (shared/motion), on top of its own way in and out.
  const motion = evaluateMotions(g.motions, time, g);
  const alpha = (g.transform.opacity / 100) * outAlpha * motion.opacity * fadeFactor(time, g.start, g.end, g.fadeIn, g.fadeOut);
  if (alpha <= 0.001) return geo;
  const unit = geo.pxScale * g.transform.scale;
  const box = layout(g, unit, ctx);
  const motionUnit = Math.max(Math.min(geo.width, geo.height), canvasWidth / 40) * GRAPHIC_MOTION_UNIT;
  ctx.save();
  ctx.translate(geo.centerX, geo.centerY + easeOut(pout) * 10 * unit);
  applyMotionToCanvas(ctx, motion, { unitPx: motionUnit, baseRotation: geo.rotationDeg });
  if (motion.blur > 0) ctx.filter = `blur(${(motion.blur * motionUnit).toFixed(2)}px)`;
  ctx.globalAlpha *= Math.min(1, alpha);
  paint(ctx, g, box, pin, local, mask);
  ctx.restore();
  return geo;
}
