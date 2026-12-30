/**
 * SPECIAL EFFECTS (V2.9.85) — looks any part can wear, as many at once as
 * you like, each strength animatable: `node.looks = { glitch: 0.5, … }`.
 * 0 (or missing) is off.
 *
 * The part (a whole group too) is drawn on its own, worked on, and laid back
 * on the frame. Everything is plain arithmetic on its pixels or ordinary
 * canvas drawing, with chance taken from the time (../motion/noise.js), so a
 * frame looks the same in the preview and the export.
 */
import { random01 } from '../motion/noise.js';

/**
 * `unit` '%' : 0..1; 'px': scene pixels up to `max`. `start`: the strength it
 * is switched on with. `more`: its other settings. `live`: it moves on its own.
 */
export const LOOKS = [
  { id: 'white', label: 'Turn white', unit: '%', start: 1, hint: 'Only its shape, in white. Bring it back to 0 and people look at it.' },
  { id: 'duotone', label: 'Two colours', unit: '%', start: 1, hint: 'Its dark parts in one colour and its light parts in another.', more: [{ key: 'duoDark', label: 'Dark parts', colour: true }, { key: 'duoLight', label: 'Light parts', colour: true }] },
  { id: 'sketch', label: 'Line drawing', unit: '%', start: 1, hint: 'Only its edges, drawn in one colour on another, like a blueprint.', more: [{ key: 'sketchLine', label: 'Lines', colour: true }, { key: 'sketchPaper', label: 'Paper', colour: true }] },
  { id: 'glitch', label: 'Glitch', unit: '%', start: 0.5, live: true, hint: 'Slices jump and the colours come apart.' },
  { id: 'split', label: 'Colour split', unit: 'px', max: 200, start: 14, hint: 'Red and blue pulled to the sides.' },
  { id: 'liquid', label: 'Liquid', unit: '%', start: 0.4, live: true, hint: 'It flows like it is under water.' },
  { id: 'ripple', label: 'Ripple', unit: '%', start: 0.4, live: true, hint: 'Waves run through it.', more: [{ key: 'rippleSize', label: 'Wave length', unit: 'px', min: 10, max: 2000 }] },
  { id: 'flutter', label: 'Flutter', unit: '%', start: 0.6, live: true, hint: 'It bends and waves like a sheet of paper in the wind.' },
  { id: 'pixels', label: 'Pixels', unit: 'px', max: 300, start: 24, hint: 'Big blocks, like an old game.' },
  { id: 'dots', label: 'Print dots', unit: 'px', max: 200, start: 16, hint: 'Made of dots, like a comic.' },
  { id: 'outline', label: 'Sticker edge', unit: 'px', max: 120, start: 14, hint: 'A solid edge all the way round.', more: [{ key: 'outlineColor', label: 'Edge colour', colour: true }] },
  { id: 'echo', label: 'Echo rings', unit: 'px', max: 4000, start: 400, live: true, hint: 'Bands in its own shape travel outwards from it.', more: [{ key: 'echoGap', label: 'Band width', unit: 'px', min: 4, max: 600 }, { key: 'echoFlow', label: 'Bands a second', min: 0, max: 6, digits: 1 }, { key: 'echoColor', label: 'First band', colour: true }, { key: 'echoColor2', label: 'Second band', colour: true }] },
  { id: 'trace', label: 'Draw its edge', unit: '%', start: 1, hint: 'A line runs round its shape. Bring it from 0 to 100% and it draws itself.', more: [{ key: 'traceWidth', label: 'Line width', unit: 'px', min: 1, max: 60 }, { key: 'traceColor', label: 'Line colour', colour: true }] },
  { id: 'melt', label: 'Melt together', unit: 'px', max: 120, start: 24, hint: 'On a group: things inside it that come close run into each other like drops.' },
  { id: 'neon', label: 'Neon', unit: '%', start: 1, hint: 'It turns into a glowing tube.', more: [{ key: 'neonColor', label: 'Neon colour', colour: true }] },
  { id: 'rays', label: 'Light rays', unit: '%', start: 0.6, hint: 'Light streams out from it.' },
  { id: 'grain', label: 'Film grain', unit: '%', start: 0.4, live: true, hint: 'The fine noise of old film.' },
  { id: 'lines', label: 'TV lines', unit: '%', start: 0.5, hint: 'The lines of an old screen.' },
  { id: 'dissolve', label: 'Burn away', unit: '%', start: 0.4, hint: 'Eaten away with a glowing edge. 100% is gone.', more: [{ key: 'dissolveColor', label: 'Edge glow', colour: true }] }
];
export const LOOK_DEFAULTS = {
  ...Object.fromEntries(LOOKS.map((l) => [l.id, 0])),
  rippleSize: 160, outlineColor: '#FFFFFF', neonColor: '#FF2FD0', dissolveColor: '#FF8A1E', duoDark: '#1B0B5E', duoLight: '#FF7A59',
  echoGap: 60, echoFlow: 0.6, echoColor: '#2457F5', echoColor2: '#BFD0FF', sketchLine: '#EAF1FF', sketchPaper: '#1B45A8', traceWidth: 6, traceColor: '#FFFFFF'
};
const LOOK_COLOURS = Object.keys(LOOK_DEFAULTS).filter((key) => typeof LOOK_DEFAULTS[key] === 'string');

const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

/** The looks at one moment, safe; null when none is on. */
export function looksAt(raw) {
  if (!raw) return null;
  const out = {}; let on = false;
  LOOKS.forEach((l) => { out[l.id] = clamp(Number(raw[l.id]) || 0, 0, l.max || 1); if (out[l.id] > 0) on = true; });
  if (!on) return null;
  out.rippleSize = clamp(Number(raw.rippleSize) || LOOK_DEFAULTS.rippleSize, 10, 2000);
  out.echoGap = clamp(Number(raw.echoGap) || LOOK_DEFAULTS.echoGap, 4, 600); out.echoFlow = clamp(Number(raw.echoFlow ?? LOOK_DEFAULTS.echoFlow) || 0, 0, 6);
  out.traceWidth = clamp(Number(raw.traceWidth) || LOOK_DEFAULTS.traceWidth, 1, 60);
  LOOK_COLOURS.forEach((key) => { out[key] = HEX.test(raw[key]) ? raw[key] : LOOK_DEFAULTS[key]; });
  return out;
}
/** Whether a part's looks move on their own (they need every frame, keys or not). */
export const looksMove = (raw) => !!raw && LOOKS.some((l) => l.live && raw[l.id] !== undefined && raw[l.id] !== 0);

/** How far outside the part its looks can paint, in scene pixels (rays: a share of its size instead). */
export function looksReach(l) {
  return l.glitch * 150 + l.split * 1.1 + l.liquid * 60 + l.ripple * 50 + l.flutter * 150 + l.pixels + l.dots + l.outline + l.echo + (l.trace > 0 ? l.traceWidth : 0) + l.melt + (l.neon > 0 ? 110 : 0) + 2;
}
export const raysReach = (l) => l.rays * 0.8;

const usesPixels = (l) => l.melt > 0 || l.duotone > 0 || l.sketch > 0 || l.glitch > 0 || l.split > 0 || l.liquid > 0 || l.ripple > 0 || l.pixels > 0 || l.dots > 0 || l.grain > 0 || l.lines > 0 || l.dissolve > 0;

/**
 * Works the looks into `canvas` (its top-left w × h px). `k`: its pixels per
 * scene pixel; `middle`, `span`: the part's own middle in it and how wide it is; `scratch(slot)`: another
 * canvas at least as big; `t`: scene time.
 */
export function applyLooks(canvas, w, h, l, { k, t, middle, span = w, scratch }) {
  const ctx = canvas.getContext('2d');
  const plain = (c) => { c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.filter = 'none'; };
  const empty = (slot) => { const cv = scratch(slot); const c = cv.getContext('2d'); plain(c); c.clearRect(0, 0, w, h); return [cv, c]; };
  ctx.save(); plain(ctx);

  if (usesPixels(l)) {
    const img = ctx.getImageData(0, 0, w, h);
    let px = img.data;
    if (l.melt > 0) melt(px, w, h, l.melt * k);
    if (l.liquid > 0 || l.ripple > 0) px = bend(px, w, h, l, k, t);
    if (l.duotone > 0) duotone(px, l.duotone, rgb(l.duoDark), rgb(l.duoLight));
    if (l.sketch > 0) sketch(px, w, h, l.sketch, k, rgb(l.sketchLine), rgb(l.sketchPaper));
    if (l.glitch > 0) px = glitch(px, w, h, l.glitch, k, t);
    if (l.pixels > 0) blocks(px, w, h, l.pixels * k);
    if (l.dots > 0) dots(px, w, h, Math.max(3, l.dots * k));
    if (l.split > 0) px = split(px, w, h, l.split * k);
    if (l.dissolve > 0) dissolve(px, w, h, l.dissolve, k, rgb(l.dissolveColor));
    if (l.lines > 0) tvLines(px, w, h, l.lines, k);
    if (l.grain > 0) grain(px, w, h, l.grain, k, t);
    if (px !== img.data) img.data.set(px);
    ctx.putImageData(img, 0, 0);
  }

  if (l.outline > 0 || l.neon > 0) {
    const img = ctx.getImageData(0, 0, w, h); const px = img.data;
    const { far, most } = distances(px, w, h);
    // A picture in one colour, as solid at each pixel as `cover(distance, alpha)` says.
    const tinted = (slot, colour, cover) => {
      const [cv, c] = empty(slot); const out = c.createImageData(w, h); const o = out.data; const [r, g, b] = rgb(colour);
      for (let i = 0, j = 0; i < far.length; i++, j += 4) { const m = cover(far[i], px[j + 3] / 255); if (m > 0) { o[j] = r; o[j + 1] = g; o[j + 2] = b; o[j + 3] = m * most; } }
      c.putImageData(out, 0, 0);
      return cv;
    };
    if (l.neon > 0) {
      const r = Math.max(1.5, 7.5 * k);
      // The tube: a line round the part, white-hot in its middle, its light spilling round it.
      const tube = tinted('a', l.neonColor, (d, a) => clamp(r - d + 0.5, 0, 1) * (1 - a));
      const core = tinted('b', '#FFFFFF', (d) => clamp(r * 0.22 - Math.abs(d - r * 0.5) + 0.5, 0, 1));
      // What it was fades as the neon comes up.
      if (l.neon < 1) for (let j = 3; j < px.length; j += 4) px[j] *= 1 - l.neon;
      ctx.clearRect(0, 0, w, h);
      if (l.neon < 1) ctx.putImageData(img, 0, 0);
      for (const [blur, times] of [[34, 2], [12, 2]]) { ctx.globalAlpha = l.neon; softly(ctx, tube, w, h, blur * k, times, empty); }
      ctx.drawImage(tube, 0, 0, w, h, 0, 0, w, h);
      ctx.globalAlpha = l.neon * 0.9; ctx.drawImage(core, 0, 0, w, h, 0, 0, w, h);
      plain(ctx);
    }
    // Round what it was, or round the neon in its place.
    if (l.outline > 0) {
      const edge = tinted('a', l.outlineColor, (d) => clamp(l.outline * k - d + 0.5, 0, 1));
      ctx.globalCompositeOperation = 'destination-over'; ctx.drawImage(edge, 0, 0, w, h, 0, 0, w, h); plain(ctx);
    }
  }

  // A line just outside its shape, as far round as it has got, from the top.
  if (l.trace > 0) {
    const [cv, c] = empty('a'); const out = c.createImageData(w, h); const o = out.data; const { far, most } = distances(ctx.getImageData(0, 0, w, h).data, w, h); const [r, g, b] = rgb(l.traceColor); const width = l.traceWidth * k; const reach = l.trace * Math.PI * 2;
    for (let i = 0, j = 0; i < far.length; i++, j += 4) { const d = far[i]; if (d <= 0 || d > width + 0.5) continue; const x = (i % w) - middle[0]; const y = Math.floor(i / w) - middle[1]; let a = Math.atan2(x, -y); if (a < 0) a += Math.PI * 2;
      const m = clamp(width - d + 0.5, 0, 1) * (l.trace >= 1 ? 1 : clamp((reach - a) * Math.hypot(x, y) + 0.5, 0, 1)); if (m > 0) { o[j] = r; o[j + 1] = g; o[j + 2] = b; o[j + 3] = m * most; } }
    c.putImageData(out, 0, 0); ctx.globalCompositeOperation = 'destination-over'; ctx.drawImage(cv, 0, 0, w, h, 0, 0, w, h); plain(ctx);
  }

  // Bands in its own shape, all round what it is wearing by now, on their way outwards.
  if (l.echo > 0) {
    const [cv, c] = empty('a'); const out = c.createImageData(w, h); echo(out.data, ctx.getImageData(0, 0, w, h).data, w, h, l, k, t); c.putImageData(out, 0, 0);
    ctx.globalCompositeOperation = 'destination-over'; ctx.drawImage(cv, 0, 0, w, h, 0, 0, w, h); plain(ctx);
  }

  if (l.flutter > 0) sheet(ctx, canvas, w, h, l.flutter, k, t, middle[0], span, empty);

  // Turned white: its shape and nothing else.
  if (l.white > 0) { ctx.globalCompositeOperation = 'source-atop'; ctx.globalAlpha = l.white; ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, w, h); plain(ctx); }

  if (l.rays > 0) {
    // A blur that runs straight out from the middle: each pass doubles how smooth it is.
    // The farther copy counts for less than half, so the light dies away with distance.
    let [from, fc] = empty('a'); let [to, oc] = empty('b');
    fc.drawImage(canvas, 0, 0, w, h, 0, 0, w, h);
    const [mx, my] = middle;
    for (let p = l.rays * 0.8; p > 0.004; p /= 2) {
      oc.clearRect(0, 0, w, h);
      oc.globalAlpha = 1; oc.drawImage(from, 0, 0, w, h, 0, 0, w, h);
      oc.globalAlpha = 0.4; oc.setTransform(1 + p, 0, 0, 1 + p, -mx * p, -my * p); oc.drawImage(from, 0, 0, w, h, 0, 0, w, h);
      plain(oc);
      [from, fc, to, oc] = [to, oc, from, fc];
    }
    ctx.globalCompositeOperation = 'destination-over';
    ctx.globalAlpha = Math.min(1, 0.35 + l.rays * 0.65);
    ctx.drawImage(from, 0, 0, w, h, 0, 0, w, h);
  }
  ctx.restore();
}

/**
 * A sheet in the wind: a long wave runs along it and a shorter one across that,
 * so it rises and falls, gets narrower where it turns away, and catches the
 * light on one side of every fold. Drawn a thin slice at a time.
 */
function sheet(ctx, canvas, w, h, amount, k, t, mid, span, empty) {
  const [copy, cc] = empty('a'); cc.clearRect(0, 0, copy.width, copy.height); cc.drawImage(canvas, 0, 0, w, h, 0, 0, w, h);
  // Measured from the part's own middle, so it is the same wave wherever the part is, half out of the frame too.
  const step = Math.max(2, Math.round(3 * k)); const turn = (Math.PI * 2) / Math.max(span * 0.8, 120 * k); const high = Math.min(70 * k, span * 0.09) * amount;
  const rise = (x) => high * (Math.sin(x * turn - t * 7.5) + 0.34 * Math.sin(x * turn * 2.3 - t * 11 + 1.3)); const slope = (x) => (Math.cos(x * turn - t * 7.5) + 0.5 * Math.cos(x * turn * 2.3 - t * 11 + 1.3)) / 1.5;
  ctx.clearRect(0, 0, w, h);
  // Folds take up length: the slices sit closer where it is steep.
  const from = Math.max(0, Math.floor((mid - span / 2) / step) - 2); const to = Math.min(Math.ceil(w / step), Math.ceil((mid + span / 2) / step) + 2); const c = clamp(Math.round(mid / step), from, Math.max(from, to));
  const wide = (i) => step * (1 - amount * 0.3 * slope(i * step - mid) ** 2); const at = new Map([[c, c * step]]); for (let i = c; i < to; i++) at.set(i + 1, at.get(i) + wide(i)); for (let i = c - 1; i >= from; i--) at.set(i, at.get(i + 1) - wide(i));
  for (let i = from; i < to; i++) { const s = Math.min(step, w - i * step); if (s > 0) ctx.drawImage(copy, i * step, 0, s, h, at.get(i), rise(i * step - mid), ((at.get(i + 1) - at.get(i)) * s) / step + 0.7, h); }
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = from; i < to; i++) { const s = slope(i * step - mid); ctx.globalAlpha = Math.min(0.5, Math.abs(s) * amount * (s > 0 ? 0.42 : 0.2)); ctx.fillStyle = s > 0 ? '#000000' : '#FFFFFF'; ctx.fillRect(at.get(i), 0, at.get(i + 1) - at.get(i), h); }
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
}

/** Lays `img` on ctx blurred by `blur` px, `times` over. A wide blur is worked out small: nobody can see the difference, and it is many times quicker. */
function softly(ctx, img, w, h, blur, times, empty) {
  const small = blur > 6 ? Math.min(8, Math.floor(blur / 3)) : 1;
  const sw = Math.ceil(w / small); const sh = Math.ceil(h / small);
  const [half, hc] = empty('c');
  hc.drawImage(img, 0, 0, w, h, 0, 0, w / small, h / small);
  const [soft, sc] = empty('d');
  sc.filter = `blur(${(blur / small).toFixed(2)}px)`; sc.drawImage(half, 0, 0, sw, sh, 0, 0, sw, sh); sc.filter = 'none';
  for (let i = 0; i < times; i++) ctx.drawImage(soft, 0, 0, sw, sh, 0, 0, sw * small, sh * small);
}

/** Softened, then made solid again where enough of it is left: gaps between near things fill in. */
function melt(px, w, h, by) {
  const r = Math.max(1, Math.round(by / 1.7)); const n = w * h; const side = 1 / (2 * r + 1); const planes = [0, 1, 2, 3].map(() => new Float32Array(n)); let spare = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) { const a = px[j + 3] / 255; planes[0][i] = px[j] * a; planes[1][i] = px[j + 1] * a; planes[2][i] = px[j + 2] * a; planes[3][i] = px[j + 3]; }
  // Nothing is beyond the edge of the canvas.
  const run = (from, to, count, rows, step, next) => { for (let y = 0; y < rows; y++) { const at = y * next; let sum = 0; for (let q = 0; q <= Math.min(r, count - 1); q++) sum += from[at + q * step]; for (let x = 0; x < count; x++) { to[at + x * step] = sum * side; if (x + r + 1 < count) sum += from[at + (x + r + 1) * step]; if (x - r >= 0) sum -= from[at + (x - r) * step]; } } };
  for (let c = 0; c < 4; c++) for (let pass = 0; pass < 2; pass++) { run(planes[c], spare, w, h, 1, w); [planes[c], spare] = [spare, planes[c]]; run(planes[c], spare, h, w, w, 1); [planes[c], spare] = [spare, planes[c]]; }
  // The step from nothing to solid is kept about a pixel wide, whatever the softness was.
  for (let i = 0, j = 0; i < n; i++, j += 4) { const a = planes[3][i]; if (!(a > 0.5)) { px[j + 3] = 0; continue; } for (let c = 0; c < 3; c++) px[j + c] = (planes[c][i] * 255) / a; px[j + 3] = clamp((a / 255 - 0.5) * r * 1.6 + 0.5, 0, 1) * 255; }
}

/** Bands of two colours at even distances from its edge, drawn into `o`. */
function echo(o, px, w, h, l, k, t) {
  const { far, most } = distances(px, w, h); if (!most) return;
  const a = rgb(l.echoColor); const b = rgb(l.echoColor2); const gap = Math.max(1, l.echoGap * k); const reach = l.echo * k; const at = t * l.echoFlow * gap;
  for (let i = 0, j = 0; i < far.length; i++, j += 4) {
    const d = far[i]; const seen = clamp(reach - d + 0.5, 0, 1); if (!(seen > 0)) continue;
    // Which band this is, and how far across its soft one-pixel edge.
    const p = ((((d - at) / gap) % 2) + 2) % 2; const m = p < 1 ? clamp(p * gap + 0.5, 0, 1) * clamp((1 - p) * gap + 0.5, 0, 1) : 1 - clamp((p - 1) * gap + 0.5, 0, 1) * clamp((2 - p) * gap + 0.5, 0, 1);
    for (let c = 0; c < 3; c++) o[j + c] = b[c] + (a[c] - b[c]) * m;
    o[j + 3] = seen * most;
  }
}

/** Its edges as lines on a plain sheet: where light turns to dark, after the grain has been smoothed away. */
function sketch(px, w, h, amount, k, line, paper) {
  const n = w * h; let g = new Float32Array(n); let s = new Float32Array(n); const r = Math.max(1, Math.round(1.6 * k));
  for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = ((px[j] * 0.299 + px[j + 1] * 0.587 + px[j + 2] * 0.114) * px[j + 3]) / 255;
  const smooth = (count, rows, step, next) => { const side = 1 / (2 * r + 1); for (let y = 0; y < rows; y++) { const at = y * next; let sum = 0; for (let q = -r; q <= r; q++) sum += g[at + clamp(q, 0, count - 1) * step]; for (let x = 0; x < count; x++) { s[at + x * step] = sum * side; sum += g[at + Math.min(count - 1, x + r + 1) * step] - g[at + Math.max(0, x - r) * step]; } } [g, s] = [s, g]; };
  for (let pass = 0; pass < 2; pass++) { smooth(w, h, 1, w); smooth(h, w, w, 1); }
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const j = i * 4; if (!px[j + 3]) continue;
    const x0 = x ? i - 1 : i; const x1 = x < w - 1 ? i + 1 : i; const y0 = y ? i - w : i; const y1 = y < h - 1 ? i + w : i;
    const slope = Math.hypot(g[x1] - g[x0], g[y1] - g[y0]) * r; const m = clamp((slope - 5) / 22, 0, 1);
    for (let c = 0; c < 3; c++) px[j + c] += (paper[c] + (line[c] - paper[c]) * m - px[j + c]) * amount;
  }
}

/**
 * How far every pixel is from the part, in pixels (0 inside it), worked out
 * exactly in two sweeps (Felzenszwalb and Huttenlocher), and how solid the
 * part is at its most solid. A faded part keeps its shape.
 */
function distances(px, w, h) {
  let most = 0;
  for (let j = 3; j < px.length; j += 4) if (px[j] > most) most = px[j];
  const cut = most / 2; const BIG = 1e12;
  const far = new Float32Array(w * h); const len = Math.max(w, h);
  const f = new Float64Array(len); const z = new Float64Array(len + 1); const v = new Int32Array(len);
  const line = (n, at, step) => {
    let any = false;
    for (let i = 0; i < n; i++) { f[i] = far[at + i * step]; if (f[i] < BIG) any = true; }
    if (!any) return;
    let k = -1;
    for (let q = 0; q < n; q++) {
      if (f[q] >= BIG) continue;
      let s = -Infinity;
      while (k >= 0) { s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * (q - v[k])); if (s > z[k]) break; k--; }
      if (k < 0) s = -Infinity;
      k++; v[k] = q; z[k] = s;
    }
    z[k + 1] = Infinity;
    for (let q = 0, i = 0; q < n; q++) { while (z[i + 1] < q) i++; const d = q - v[i]; far[at + q * step] = d * d + f[v[i]]; }
  };
  for (let i = 0; i < far.length; i++) far[i] = most > 0 && px[i * 4 + 3] > cut ? 0 : BIG;
  for (let x = 0; x < w; x++) line(h, x, w);
  for (let y = 0; y < h; y++) line(w, y * w, 1);
  for (let i = 0; i < far.length; i++) far[i] = Math.sqrt(far[i]);
  return { far, most };
}

// --- On the pixels ----------------------------------------------------------------------------

/** Every pixel's lightness, laid between two colours. */
function duotone(px, amount, dark, light) {
  for (let j = 0; j < px.length; j += 4) {
    if (!px[j + 3]) continue;
    const p = (px[j] * 0.299 + px[j + 1] * 0.587 + px[j + 2] * 0.114) / 255;
    for (let c = 0; c < 3; c++) px[j + c] += (dark[c] + (light[c] - dark[c]) * p - px[j + c]) * amount;
  }
}

/** Liquid and ripple: every pixel read from a little way off, smoothly. */
function bend(src, w, h, l, k, t) {
  const out = new Uint8ClampedArray(src.length);
  const step = 8; const gw = Math.ceil(w / step) + 2; const gh = Math.ceil(h / step) + 2;
  const fx = new Float32Array(gw * gh); const fy = new Float32Array(gw * gh);
  const la = l.liquid * 55 * k; const ra = l.ripple * 34 * k; const wave = (Math.PI * 2) / (l.rippleSize * k); const f = (Math.PI * 2) / (420 * k);
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const x = i * step; const y = j * step; let dx = 0; let dy = 0;
      if (la) {
        dx += la * (Math.sin(y * f + t * 1.7 + Math.sin(x * f * 0.8 + t * 0.9) * 1.3) * 0.65 + Math.sin(y * f * 2.3 - t * 2.1 + x * f) * 0.35);
        dy += la * (Math.sin(x * f * 1.1 - t * 1.4 + Math.sin(y * f * 0.9 - t * 0.7) * 1.3) * 0.65 + Math.sin(x * f * 2.1 + t * 1.9 - y * f) * 0.35);
      }
      if (ra) { dx += ra * Math.sin(y * wave + t * 5); dy += ra * 0.35 * Math.sin(x * wave * 0.8 + t * 4); }
      fx[j * gw + i] = dx; fy[j * gw + i] = dy;
    }
  }
  for (let y = 0; y < h; y++) {
    const gj = Math.floor(y / step); const v = y / step - gj;
    for (let x = 0; x < w; x++) {
      const gi = Math.floor(x / step); const u = x / step - gi; const g = gj * gw + gi;
      const mix = (a) => (a[g] * (1 - u) + a[g + 1] * u) * (1 - v) + (a[g + gw] * (1 - u) + a[g + gw + 1] * u) * v;
      const sx = x + mix(fx); const sy = y + mix(fy);
      const ix = Math.floor(sx); const iy = Math.floor(sy);
      if (ix < -1 || iy < -1 || ix >= w || iy >= h) continue;
      const p = sx - ix; const q = sy - iy;
      let r = 0; let gr = 0; let b = 0; let a = 0;
      for (let c = 0; c < 4; c++) {
        const cx = ix + (c & 1); const cy = iy + (c >> 1);
        if (cx < 0 || cy < 0 || cx >= w || cy >= h) continue;
        const s = (cy * w + cx) * 4; const m = (c & 1 ? p : 1 - p) * (c >> 1 ? q : 1 - q) * src[s + 3];
        r += src[s] * m; gr += src[s + 1] * m; b += src[s + 2] * m; a += m;
      }
      if (a <= 0) continue;
      const o = (y * w + x) * 4;
      out[o] = r / a; out[o + 1] = gr / a; out[o + 2] = b / a; out[o + 3] = a;
    }
  }
  return out;
}

/** Red read from one side and blue from the other. `rows(y)` moves a whole row as well. */
function split(src, w, h, d, rows = null) {
  const out = new Uint8ClampedArray(src.length);
  const s = Math.round(d);
  for (let y = 0; y < h; y++) {
    const [move, extra] = rows ? rows(y) : [0, 0]; const e = s + extra;
    for (let x = 0; x < w; x++) {
      const at = (o) => { const cx = x - move + o; return cx < 0 || cx >= w ? -1 : (y * w + cx) * 4; };
      const r = at(-e); const g = at(0); const b = at(e);
      const ar = r < 0 ? 0 : src[r + 3]; const ag = g < 0 ? 0 : src[g + 3]; const ab = b < 0 ? 0 : src[b + 3];
      const a = Math.max(ar, ag, ab);
      if (!a) continue;
      const o = (y * w + x) * 4;
      out[o] = ar ? (src[r] * ar) / a : 0; out[o + 1] = ag ? (src[g + 1] * ag) / a : 0; out[o + 2] = ab ? (src[b + 2] * ab) / a : 0; out[o + 3] = a;
    }
  }
  return out;
}

/** A new set of jumps twelve times a second; some of them quiet, as a real fault is. */
function glitch(src, w, h, amount, k, t) {
  const tick = Math.floor(t * 12 + 1e-6);
  const rnd = (i) => random01(tick * 64 + i, 4177);
  const strong = rnd(0) < 0.3 + amount * 0.6 ? 1 : 0.18;
  const bands = [];
  const many = 2 + Math.floor(rnd(1) * (3 + amount * 8));
  for (let i = 0; i < many; i++) { const top = rnd(2 + i * 3) * h; bands.push([top, top + (0.02 + rnd(3 + i * 3) * 0.14) * h, Math.round((rnd(4 + i * 3) - 0.5) * 2 * 140 * k * amount * strong)]); }
  const apart = Math.round(amount * strong * (4 + rnd(50) * 14) * k);
  return split(src, w, h, apart, (y) => { for (const [a, b, m] of bands) if (y >= a && y < b) return [m, Math.round(Math.abs(m) * 0.12)]; return [0, 0]; });
}

/** The average colour of a box of pixels, by how solid each is, and the most solid one: [r, g, b, a, most]. */
function average(px, w, x0, y0, x1, y1) {
  let r = 0; let g = 0; let b = 0; let a = 0; let most = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const o = (y * w + x) * 4; const m = px[o + 3]; if (m > most) most = m; r += px[o] * m; g += px[o + 1] * m; b += px[o + 2] * m; a += m; }
  return a ? [r / a, g / a, b / a, a / ((x1 - x0) * (y1 - y0)), most] : [0, 0, 0, 0, 0];
}
/** Runs over a w × h picture in cells of `size`, laid out from its middle so they grow evenly. */
function cells(w, h, size, fn) {
  const c = Math.max(1, size);
  const edges = (len) => { const out = [0]; let at = (len / 2) % c; if (at <= 0) at += c; for (; at < len - 0.5; at += c) out.push(Math.round(at)); out.push(len); return out.filter((v, i) => i === 0 || v > out[i - 1]); };
  const xs = edges(w); const ys = edges(h);
  for (let j = 0; j < ys.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) fn(xs[i], ys[j], xs[i + 1], ys[j + 1]);
}
function blocks(px, w, h, size) {
  if (size < 1.5) return;
  cells(w, h, size, (x0, y0, x1, y1) => {
    const [r, g, b, a, most] = average(px, w, x0, y0, x1, y1);
    // A block is there or not: a half-covered one is not left see-through.
    const solid = a * 2 >= most ? most : 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const o = (y * w + x) * 4; px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = solid; }
  });
}
function dots(px, w, h, size) {
  cells(w, h, size, (x0, y0, x1, y1) => {
    const [r, g, b, a] = average(px, w, x0, y0, x1, y1);
    if (!a) return;
    const light = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const rad = size * (0.26 + 0.3 * Math.sqrt(light)); const cx = (x0 + x1 - 1) / 2; const cy = (y0 + y1 - 1) / 2;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const m = 0.16 + 0.84 * clamp(rad - Math.hypot(x - cx, y - cy) + 0.5, 0, 1); const o = (y * w + x) * 4;
      px[o] = r * m; px[o + 1] = g * m; px[o + 2] = b * m;
    }
  });
}

function tvLines(px, w, h, amount, k) {
  const gap = Math.max(3, 7 * k);
  for (let y = 0; y < h; y++) {
    const m = 1 - amount * 0.75 * (0.5 - 0.5 * Math.cos((y / gap) * Math.PI * 2));
    for (let o = y * w * 4, end = o + w * 4; o < end; o += 4) { px[o] *= m; px[o + 1] *= m; px[o + 2] *= m; }
  }
}

function grain(px, w, h, amount, k, t) {
  // A new pattern 24 times a second, as film has.
  let state = (Math.floor(t * 24 + 1e-6) * 2654435761 + 12345) >>> 0 || 1;
  const size = Math.max(1, Math.round(1.6 * k)); const cols = Math.ceil(w / size); const row = new Float32Array(cols);
  for (let y = 0; y < h; y++) {
    if (y % size === 0) for (let i = 0; i < cols; i++) { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; row[i] = (((state >>> 0) / 4294967296) - 0.5) * amount * 150; }
    for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; if (!px[o + 3]) continue; const g = row[(x / size) | 0]; px[o] += g; px[o + 1] += g; px[o + 2] += g; }
  }
}

/** Smooth 2D chance, 0..1, at (x, y). */
function field(x, y, seed) {
  const ix = Math.floor(x); const iy = Math.floor(y); const f = (v) => v * v * (3 - 2 * v); const u = f(x - ix); const v = f(y - iy);
  const at = (i, j) => random01(i * 7919 + j * 104729, seed);
  return (at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - v) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * v;
}
function dissolve(px, w, h, amount, k, edge) {
  if (amount >= 1) { px.fill(0); return; }
  const step = Math.max(1, Math.round(3 * k)); const gw = Math.ceil(w / step) + 2; const gh = Math.ceil(h / step) + 2; const g = new Float32Array(gw * gh);
  const s = step / k;
  // Smooth chance gathers round its middle: spread evenly over 0..1, so half the way is half gone.
  const even = (v) => 1 / (1 + Math.exp(-12.3 * (v - 0.5)));
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) g[j * gw + i] = even(field((i * s) / 90, (j * s) / 90, 71) * 0.55 + field((i * s) / 34, (j * s) / 34, 72) * 0.3 + field((i * s) / 11, (j * s) / 11, 73) * 0.15);
  const line = amount * 1.02 - 0.01; const glow = 0.13 * Math.min(1, amount * 8);
  for (let y = 0; y < h; y++) {
    const gj = Math.floor(y / step); const v = y / step - gj;
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4; if (!px[o + 3]) continue;
      const gi = Math.floor(x / step); const u = x / step - gi; const at = gj * gw + gi;
      const n = (g[at] * (1 - u) + g[at + 1] * u) * (1 - v) + (g[at + gw] * (1 - u) + g[at + gw + 1] * u) * v;
      if (n < line) { px[o + 3] *= clamp(1 - (line - n) * 32, 0, 1); }
      if (glow > 0 && n < line + glow) {
        const m = clamp(1 - (n - line) / glow, 0, 1); const hot = m * m;
        for (let c = 0; c < 3; c++) px[o + c] = px[o + c] * (1 - m) + (edge[c] + (255 - edge[c]) * hot * 0.5) * m;
      }
    }
  }
}
