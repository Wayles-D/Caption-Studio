/**
 * COLOUR GRADING (V2.9.33) — the video's whole look as ONE pure function,
 * baked into ONE 3D lookup table (a "LUT"), which is what every renderer
 * applies:
 *   the preview   a WebGL pass over the video (src/js/components/gradeRenderer.js);
 *   the export    FFmpeg's lut3d, from a .cube file written from this table
 *                 (backend/utils/videoGradeFilter.js);
 *   pixels        applyLutToPixels, wherever a frame is drawn by hand (an
 *                 object's blur, a scene's background) — browser and server.
 * So what you see is what exports.
 *
 * The grade, in the order it is applied (a colourist's order):
 *   0. an imported LUT set to go first (a camera's log LUT);
 *   1. white balance (temperature, tint) and exposure, in linear light;
 *   2. tone: blacks and whites (the ends), shadows and highlights, contrast —
 *      on brightness only, so colours keep their saturation;
 *   3. colour wheels: lift (darks), gamma (mids), gain (lights), each a push
 *      toward a colour and a brightness;
 *   4. curves: one for all channels, then red, green, blue;
 *   5. eight colours on their own (hue, saturation, brightness of the reds,
 *      the oranges ... the magentas);
 *   6. saturation and vibrance (vibrance lifts dull colours more than vivid ones);
 *   7. an imported LUT (a creative look), at its own strength;
 *   8. the whole grade's strength (100 = all of it, 0 = as shot).
 *
 * Built-in LOOKS are just starting values for all of the above; Auto works
 * them out from a frame of the video. Values are -100..100 unless noted.
 */

export const GRADE_LUT_SIZE = 33;

export const BASIC_FIELDS = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temperature', 'tint', 'saturation', 'vibrance'];
export const BASIC_LABELS = {
  exposure: 'Exposure', contrast: 'Contrast', highlights: 'Highlights', shadows: 'Shadows', whites: 'Whites', blacks: 'Blacks',
  temperature: 'Temperature', tint: 'Tint', saturation: 'Saturation', vibrance: 'Vibrance'
};
export const WHEELS = ['lift', 'gamma', 'gain'];
export const WHEEL_LABELS = { lift: 'Shadows (lift)', gamma: 'Midtones (gamma)', gain: 'Highlights (gain)' };
export const CURVE_CHANNELS = ['master', 'r', 'g', 'b'];
export const HSL_RANGES = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'];
export const HSL_LABELS = { red: 'Reds', orange: 'Oranges', yellow: 'Yellows', green: 'Greens', aqua: 'Aquas', blue: 'Blues', purple: 'Purples', magenta: 'Magentas' };
// Where each colour sits on the hue circle (degrees), and its swatch.
export const HSL_HUES = { red: 0, orange: 30, yellow: 60, green: 120, aqua: 180, blue: 225, purple: 275, magenta: 320 };
export const HSL_SWATCHES = { red: '#E5484D', orange: '#F76B15', yellow: '#FFC53D', green: '#46A758', aqua: '#12A594', blue: '#3E63DD', purple: '#8E4EC6', magenta: '#D6409F' };

const IDENTITY_CURVE = [[0, 0], [1, 1]];

export function defaultGrade() {
  return {
    amount: 100,
    look: null,
    basic: Object.fromEntries(BASIC_FIELDS.map((f) => [f, 0])),
    wheels: Object.fromEntries(WHEELS.map((w) => [w, { x: 0, y: 0, l: 0 }])),
    curves: Object.fromEntries(CURVE_CHANNELS.map((c) => [c, IDENTITY_CURVE.map((p) => p.slice())])),
    hsl: Object.fromEntries(HSL_RANGES.map((r) => [r, { h: 0, s: 0, l: 0 }])),
    lut: null
  };
}

const num = (v, lo, hi, fallback = 0) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : fallback);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** A curve: points inside 0..1, sorted by x, ends always present, at most 16 points. */
export function normalizeCurve(raw) {
  if (!Array.isArray(raw)) return IDENTITY_CURVE.map((p) => p.slice());
  const pts = raw
    .filter((p) => Array.isArray(p) && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])))
    .map((p) => [clamp01(Number(p[0])), clamp01(Number(p[1]))])
    .sort((a, b) => a[0] - b[0])
    .filter((p, i, all) => i === 0 || p[0] - all[i - 1][0] > 0.004)
    .slice(0, 16);
  if (!pts.length || pts[0][0] > 0) pts.unshift([0, pts.length ? Math.min(pts[0][1], 0) : 0]);
  if (pts[pts.length - 1][0] < 1) pts.push([1, pts.length > 1 ? Math.max(pts[pts.length - 1][1], 1) : 1]);
  return pts;
}

/** A complete, safe grade (anything missing is "as shot"). */
export function normalizeGrade(raw) {
  const g = defaultGrade();
  if (!raw || typeof raw !== 'object') return g;
  g.amount = num(raw.amount, 0, 100, 100);
  g.look = typeof raw.look === 'string' ? raw.look.slice(0, 60) : null;
  BASIC_FIELDS.forEach((f) => { g.basic[f] = num(raw.basic?.[f], -100, 100); });
  WHEELS.forEach((w) => {
    const v = raw.wheels?.[w] || {};
    let x = num(v.x, -1, 1); let y = num(v.y, -1, 1);
    const r = Math.hypot(x, y);
    if (r > 1) { x /= r; y /= r; }
    g.wheels[w] = { x, y, l: num(v.l, -100, 100) };
  });
  CURVE_CHANNELS.forEach((c) => { g.curves[c] = normalizeCurve(raw.curves?.[c]); });
  HSL_RANGES.forEach((r) => {
    const v = raw.hsl?.[r] || {};
    g.hsl[r] = { h: num(v.h, -100, 100), s: num(v.s, -100, 100), l: num(v.l, -100, 100) };
  });
  if (raw.lut && typeof raw.lut === 'object' && typeof raw.lut.data === 'string' && Number(raw.lut.size) >= 2) {
    g.lut = {
      id: String(raw.lut.id || '').slice(0, 80),
      name: String(raw.lut.name || 'LUT').slice(0, 120),
      size: Math.round(Number(raw.lut.size)),
      data: raw.lut.data,
      amount: num(raw.lut.amount, 0, 100, 100),
      first: !!raw.lut.first
    };
  }
  return g;
}

const isIdentityCurve = (c) => c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 1 && c[1][1] === 1;

/** True when the grade changes nothing (so nothing need be drawn differently). */
export function isNeutralGrade(raw) {
  if (!raw) return true;
  const g = normalizeGrade(raw);
  if (g.amount <= 0) return true;
  if (BASIC_FIELDS.some((f) => g.basic[f] !== 0)) return false;
  if (WHEELS.some((w) => g.wheels[w].x || g.wheels[w].y || g.wheels[w].l)) return false;
  if (CURVE_CHANNELS.some((c) => !isIdentityCurve(g.curves[c]))) return false;
  if (HSL_RANGES.some((r) => g.hsl[r].h || g.hsl[r].s || g.hsl[r].l)) return false;
  if (g.lut && g.lut.amount > 0) return false;
  return true;
}

// --- Curves: a smooth line through the points that never doubles back ----------------------

/**
 * A 1D table (n entries) of a monotone cubic through the points
 * (Fritsch–Carlson): smooth like a colourist's curve, and it never overshoots
 * between two points that are level.
 */
export function curveTable(points, n = 1024) {
  const p = normalizeCurve(points);
  const out = new Float32Array(n);
  if (isIdentityCurve(p)) { for (let i = 0; i < n; i++) out[i] = i / (n - 1); return out; }
  const k = p.length;
  const dx = []; const dy = []; const m = [];
  for (let i = 0; i < k - 1; i++) { dx.push(p[i + 1][0] - p[i][0]); dy.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0])); }
  m.push(dy[0]);
  for (let i = 1; i < k - 1; i++) m.push(dy[i - 1] * dy[i] <= 0 ? 0 : (dy[i - 1] + dy[i]) / 2);
  m.push(dy[k - 2]);
  for (let i = 0; i < k - 1; i++) {
    if (dy[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / dy[i]; const b = m[i + 1] / dy[i];
    const s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * dy[i]; m[i + 1] = t * b * dy[i]; }
  }
  let seg = 0;
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1);
    while (seg < k - 2 && x > p[seg + 1][0]) seg++;
    const h = dx[seg];
    const t = (x - p[seg][0]) / h;
    const t2 = t * t; const t3 = t2 * t;
    const y = (2 * t3 - 3 * t2 + 1) * p[seg][1] + (t3 - 2 * t2 + t) * h * m[seg] + (-2 * t3 + 3 * t2) * p[seg + 1][1] + (t3 - t2) * h * m[seg + 1];
    out[i] = clamp01(y);
  }
  return out;
}

const lookup1d = (table, v) => {
  const n = table.length - 1;
  const x = clamp01(v) * n;
  const i = Math.min(n - 1, Math.floor(x));
  const f = x - i;
  return table[i] + (table[i + 1] - table[i]) * f;
};

// --- LUT data: decode, sample, encode -------------------------------------------------------

const hasBuffer = typeof Buffer !== 'undefined' && typeof Buffer.from === 'function';

function bytesToBase64(bytes) {
  if (hasBuffer) return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function base64ToBytes(b64) {
  if (hasBuffer) { const buf = Buffer.from(b64, 'base64'); return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength); }
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** A table (Float32, size³ × 3, red fastest) packed as 16-bit values in base64 (for the project). */
export function encodeLutData(table) {
  const u16 = new Uint16Array(table.length);
  for (let i = 0; i < table.length; i++) u16[i] = Math.round(clamp01(table[i]) * 65535);
  return bytesToBase64(new Uint8Array(u16.buffer));
}

const decoded = new Map();
/** The table from encodeLutData (cached: the same string decodes once). */
export function decodeLutData(b64, size) {
  const key = `${size}:${b64.length}:${b64.slice(0, 64)}:${b64.slice(-64)}`;
  if (decoded.has(key)) return decoded.get(key);
  const bytes = base64ToBytes(b64);
  const aligned = new Uint8Array(bytes.length); aligned.set(bytes);
  const u16 = new Uint16Array(aligned.buffer, 0, Math.floor(aligned.length / 2));
  const want = size * size * size * 3;
  const out = new Float32Array(want);
  for (let i = 0; i < want; i++) out[i] = (u16[i] ?? 0) / 65535;
  if (decoded.size > 24) decoded.clear();
  decoded.set(key, out);
  return out;
}

/** A colour through a 3D table (trilinear), red fastest as in a .cube file. */
export function sampleLut(table, size, r, g, b, out = [0, 0, 0]) {
  const n = size - 1;
  const x = clamp01(r) * n; const y = clamp01(g) * n; const z = clamp01(b) * n;
  const x0 = Math.min(n - 1, Math.floor(x)); const y0 = Math.min(n - 1, Math.floor(y)); const z0 = Math.min(n - 1, Math.floor(z));
  const fx = x - x0; const fy = y - y0; const fz = z - z0;
  const s1 = size; const s2 = size * size;
  for (let c = 0; c < 3; c++) {
    const at = (i, j, k) => table[((k * s2) + (j * s1) + i) * 3 + c];
    const c00 = at(x0, y0, z0) * (1 - fx) + at(x0 + 1, y0, z0) * fx;
    const c10 = at(x0, y0 + 1, z0) * (1 - fx) + at(x0 + 1, y0 + 1, z0) * fx;
    const c01 = at(x0, y0, z0 + 1) * (1 - fx) + at(x0 + 1, y0, z0 + 1) * fx;
    const c11 = at(x0, y0 + 1, z0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1, z0 + 1) * fx;
    out[c] = (c00 * (1 - fy) + c10 * fy) * (1 - fz) + (c01 * (1 - fy) + c11 * fy) * fz;
  }
  return out;
}

/** A table resampled to another size (an imported 65-point LUT kept at 33 points). */
export function resampleLut(table, size, to = GRADE_LUT_SIZE) {
  if (size === to) return table;
  const out = new Float32Array(to * to * to * 3);
  const px = [0, 0, 0];
  let o = 0;
  for (let b = 0; b < to; b++) for (let g = 0; g < to; g++) for (let r = 0; r < to; r++) {
    sampleLut(table, size, r / (to - 1), g / (to - 1), b / (to - 1), px);
    out[o++] = px[0]; out[o++] = px[1]; out[o++] = px[2];
  }
  return out;
}

// --- .cube files (the format every grading tool reads and writes) ---------------------------

/**
 * Reads a .cube file (3D, or 1D which becomes 3D). Returns
 * { title, size, table } or { error } in plain words.
 */
export function parseCube(text) {
  if (typeof text !== 'string' || !text.trim()) return { error: 'That file is empty.' };
  let title = ''; let size3 = 0; let size1 = 0;
  let min = [0, 0, 0]; let max = [1, 1, 1];
  const values = [];
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const key = parts[0].toUpperCase();
    if (key === 'TITLE') { title = line.slice(5).trim().replace(/^"|"$/g, ''); continue; }
    if (key === 'LUT_3D_SIZE') { size3 = parseInt(parts[1], 10); continue; }
    if (key === 'LUT_1D_SIZE') { size1 = parseInt(parts[1], 10); continue; }
    if (key === 'DOMAIN_MIN') { min = parts.slice(1, 4).map(Number); continue; }
    if (key === 'DOMAIN_MAX') { max = parts.slice(1, 4).map(Number); continue; }
    if (key === 'LUT_3D_INPUT_RANGE' || key === 'LUT_1D_INPUT_RANGE') { const a = Number(parts[1]); const b = Number(parts[2]); min = [a, a, a]; max = [b, b, b]; continue; }
    if (/^[A-Z_]+$/.test(key)) continue; // another keyword we do not need
    if (parts.length < 3) return { error: 'That file has a line that is not a colour. Is it a .cube LUT?' };
    const rgb = parts.slice(0, 3).map(Number);
    if (rgb.some((v) => !Number.isFinite(v))) return { error: 'That file has a line that is not a colour. Is it a .cube LUT?' };
    values.push(rgb);
  }
  if (min.some((v) => !Number.isFinite(v)) || max.some((v, i) => !Number.isFinite(v) || v <= min[i])) return { error: 'That LUT has a range we cannot read.' };
  const norm = (rgb) => rgb.map((v, i) => (v - min[i]) / (max[i] - min[i]));
  if (size3) {
    if (size3 < 2 || size3 > 129) return { error: 'That LUT is a size we cannot use (2 to 129 points).' };
    if (values.length !== size3 ** 3) return { error: `That LUT should have ${size3 ** 3} colours but has ${values.length}. It may be cut short.` };
    const table = new Float32Array(values.length * 3);
    values.forEach((rgb, i) => { const v = norm(rgb); table[i * 3] = v[0]; table[i * 3 + 1] = v[1]; table[i * 3 + 2] = v[2]; });
    return { title, size: size3, table };
  }
  if (size1) {
    if (size1 < 2 || size1 > 65536 || values.length !== size1) return { error: 'That 1D LUT is cut short or a size we cannot use.' };
    const channels = values.map(norm);
    const at = (c, v) => { const x = clamp01(v) * (size1 - 1); const i = Math.min(size1 - 2, Math.floor(x)); const f = x - i; return channels[i][c] * (1 - f) + channels[i + 1][c] * f; };
    const s = GRADE_LUT_SIZE; const table = new Float32Array(s ** 3 * 3); let o = 0;
    for (let b = 0; b < s; b++) for (let g = 0; g < s; g++) for (let r = 0; r < s; r++) {
      table[o++] = at(0, r / (s - 1)); table[o++] = at(1, g / (s - 1)); table[o++] = at(2, b / (s - 1));
    }
    return { title, size: s, table };
  }
  return { error: 'That file is not a .cube LUT (no LUT_3D_SIZE line).' };
}

/** A table as a .cube file's text (FFmpeg's lut3d and every grading tool read it). */
export function cubeText(table, size, title = 'BHYND grade') {
  const lines = [`TITLE "${String(title).replace(/"/g, "'")}"`, '# Made with BHYND', `LUT_3D_SIZE ${size}`, 'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0'];
  for (let i = 0; i < table.length; i += 3) lines.push(`${table[i].toFixed(6)} ${table[i + 1].toFixed(6)} ${table[i + 2].toFixed(6)}`);
  return `${lines.join('\n')}\n`;
}

/** An imported LUT, ready to be put on a grade (kept at 33 points, 16-bit). */
export function lutFromCube(text, name = 'LUT') {
  const parsed = parseCube(text);
  if (parsed.error) return parsed;
  const table = resampleLut(parsed.table, parsed.size, GRADE_LUT_SIZE);
  return { lut: { name: (parsed.title || name).slice(0, 120), size: GRADE_LUT_SIZE, data: encodeLutData(table), amount: 100, first: false } };
}

// --- The grade, colour by colour ------------------------------------------------------------

const srgbToLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const linearToSrgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * (v > 0 ? v ** (1 / 2.4) : 0) - 0.055);
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** A wheel's push as an RGB offset (its colour, centred on grey, plus its brightness). */
function wheelVector(w, colourScale, lumaScale) {
  const amt = Math.hypot(w.x, w.y);
  const hue = Math.atan2(w.y, w.x);
  const v = [Math.cos(hue), Math.cos(hue - (2 * Math.PI) / 3), Math.cos(hue + (2 * Math.PI) / 3)].map((c) => c * amt * colourScale * (2 / 3));
  const l = (w.l / 100) * lumaScale;
  return v.map((c) => c + l);
}

/** How much each of the eight colours (hue in degrees) a hue belongs to: they always add up to one. */
function hueWeights(hue) {
  const w = {};
  const order = HSL_RANGES;
  for (let i = 0; i < order.length; i++) {
    const a = HSL_HUES[order[i]];
    const b = i + 1 < order.length ? HSL_HUES[order[i + 1]] : HSL_HUES[order[0]] + 360;
    let h = hue; if (h < a) h += 360;
    if (h >= a && h < b) {
      const f = (h - a) / (b - a);
      w[order[i]] = (w[order[i]] || 0) + (1 - f);
      const next = order[(i + 1) % order.length];
      w[next] = (w[next] || 0) + f;
      return w;
    }
  }
  w.red = 1;
  return w;
}

function rgbToHsv(r, g, b) {
  const max = Math.max(r, g, b); const min = Math.min(r, g, b); const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return [h, max > 0 ? d / max : 0, max];
}
function hsvToRgb(h, s, v) {
  const c = v * s; const x = c * (1 - Math.abs(((h / 60) % 2) - 1)); const m = v - c;
  let rgb;
  if (h < 60) rgb = [c, x, 0]; else if (h < 120) rgb = [x, c, 0]; else if (h < 180) rgb = [0, c, x];
  else if (h < 240) rgb = [0, x, c]; else if (h < 300) rgb = [x, 0, c]; else rgb = [c, 0, x];
  return [rgb[0] + m, rgb[1] + m, rgb[2] + m];
}

/**
 * The grade as a function of one colour: prepare once, call per colour.
 * Returns (r, g, b, out) → out, everything 0..1.
 */
export function prepareGrade(raw) {
  const g = normalizeGrade(raw);
  const B = Object.fromEntries(BASIC_FIELDS.map((f) => [f, g.basic[f] / 100]));
  const exposureGain = 2 ** (B.exposure * 2);
  const temp = B.temperature; const tint = B.tint;
  const wb = [1 + 0.22 * temp, 1 - 0.18 * tint, 1 - 0.22 * temp];
  const wbNorm = 1 / luma(wb[0], wb[1], wb[2]);
  const bp = -B.blacks * 0.12; const wp = 1 - B.whites * 0.15;
  const lift = wheelVector(g.wheels.lift, 0.22, 0.25);
  const gamma = wheelVector(g.wheels.gamma, 0.5, 0.6);
  const gain = wheelVector(g.wheels.gain, 0.45, 0.5);
  const curves = CURVE_CHANNELS.map((c) => (isIdentityCurve(g.curves[c]) ? null : curveTable(g.curves[c])));
  const hslOn = HSL_RANGES.some((r) => g.hsl[r].h || g.hsl[r].s || g.hsl[r].l);
  const lut = g.lut && g.lut.amount > 0 ? { table: decodeLutData(g.lut.data, g.lut.size), size: g.lut.size, amount: g.lut.amount / 100, first: g.lut.first } : null;
  const amount = g.amount / 100;
  const tmp = [0, 0, 0];
  const applyLut = (c) => {
    sampleLut(lut.table, lut.size, c[0], c[1], c[2], tmp);
    for (let i = 0; i < 3; i++) c[i] += (tmp[i] - c[i]) * lut.amount;
  };

  return function grade(r0, g0, b0, out = [0, 0, 0]) {
    const c = [r0, g0, b0];
    if (lut?.first) applyLut(c);
    // 1. White balance and exposure, in linear light.
    if (temp || tint || B.exposure) {
      for (let i = 0; i < 3; i++) c[i] = linearToSrgb(Math.max(0, srgbToLinear(c[i]) * wb[i] * wbNorm * exposureGain));
    }
    // 2. Tone, on brightness only.
    if (B.blacks || B.whites || B.shadows || B.highlights || B.contrast) {
      const y0 = luma(c[0], c[1], c[2]);
      let y = (y0 - bp) / (wp - bp);
      const yc = clamp01(y);
      y += 0.25 * (B.shadows * yc * (1 - yc) * (1 - yc) * 6.75 + B.highlights * yc * yc * (1 - yc) * 6.75);
      const yy = clamp01(y);
      const s = yy < 0.5 ? 2 * yy * yy : 1 - 2 * (1 - yy) * (1 - yy);
      y += B.contrast * (s - yy) * 1.1;
      if (y0 > 1e-4) { const k = Math.max(0, y) / y0; for (let i = 0; i < 3; i++) c[i] *= k; } else for (let i = 0; i < 3; i++) c[i] += Math.max(0, y) - y0;
    }
    // 3. Colour wheels.
    for (let i = 0; i < 3; i++) {
      let v = c[i];
      v += lift[i] * (1 - clamp01(v));
      v *= 1 + gain[i];
      v = v > 0 ? v ** (1 / Math.max(0.2, 1 + gamma[i])) : v;
      c[i] = v;
    }
    // 4. Curves.
    if (curves[0]) for (let i = 0; i < 3; i++) c[i] = lookup1d(curves[0], c[i]);
    for (let i = 0; i < 3; i++) if (curves[i + 1]) c[i] = lookup1d(curves[i + 1], c[i]);
    // 5. Eight colours on their own.
    if (hslOn) {
      const [h, s, v] = rgbToHsv(clamp01(c[0]), clamp01(c[1]), clamp01(c[2]));
      if (s > 1e-4) {
        const w = hueWeights(h);
        let dh = 0; let ds = 0; let dl = 0;
        Object.entries(w).forEach(([range, weight]) => { const a = g.hsl[range]; dh += weight * a.h; ds += weight * a.s; dl += weight * a.l; });
        const greyGuard = smooth(0.02, 0.25, s);
        const nh = (h + (dh / 100) * 30 * greyGuard + 360) % 360;
        const ns = clamp01(s * (1 + ds / 100));
        const nv = Math.max(0, v * (1 + (dl / 100) * 0.5 * greyGuard));
        const rgb = hsvToRgb(nh, ns, nv);
        c[0] = rgb[0]; c[1] = rgb[1]; c[2] = rgb[2];
      }
    }
    // 6. Saturation and vibrance.
    if (B.saturation || B.vibrance) {
      const y = luma(c[0], c[1], c[2]);
      const mx = Math.max(c[0], c[1], c[2]); const mn = Math.min(c[0], c[1], c[2]);
      const sat = mx > 1e-4 ? (mx - mn) / mx : 0;
      const k = Math.max(0, (1 + B.saturation) * (1 + B.vibrance * (1 - sat) * (B.vibrance > 0 ? 1 : 0.6)));
      for (let i = 0; i < 3; i++) c[i] = y + (c[i] - y) * k;
    }
    for (let i = 0; i < 3; i++) c[i] = clamp01(c[i]);
    // 7. A creative LUT.
    if (lut && !lut.first) applyLut(c);
    // 8. The whole grade's strength.
    out[0] = clamp01(r0 + (c[0] - r0) * amount);
    out[1] = clamp01(g0 + (c[1] - g0) * amount);
    out[2] = clamp01(b0 + (c[2] - b0) * amount);
    return out;
  };
}

const baked = new Map();
/** The grade baked into a 3D table (size³ × 3, red fastest) — cached per grade. */
export function bakeGradeLut(raw, size = GRADE_LUT_SIZE) {
  const key = `${size}|${JSON.stringify(normalizeGrade(raw))}`;
  if (baked.has(key)) return baked.get(key);
  const fn = prepareGrade(raw);
  const table = new Float32Array(size * size * size * 3);
  const px = [0, 0, 0];
  let o = 0;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    fn(r / (size - 1), g / (size - 1), b / (size - 1), px);
    table[o++] = px[0]; table[o++] = px[1]; table[o++] = px[2];
  }
  if (baked.size > 40) baked.clear();
  baked.set(key, table);
  return table;
}

/** Applies a baked table to RGBA pixels in place (the same table the preview and FFmpeg use). */
export function applyLutToPixels(data, table, size = GRADE_LUT_SIZE) {
  const px = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) {
    sampleLut(table, size, data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, px);
    data[i] = Math.round(px[0] * 255); data[i + 1] = Math.round(px[1] * 255); data[i + 2] = Math.round(px[2] * 255);
  }
  return data;
}

/** The grade on RGBA pixels (nothing done when it is neutral). */
export function applyGradeToPixels(data, raw) {
  if (isNeutralGrade(raw)) return data;
  return applyLutToPixels(data, bakeGradeLut(raw));
}

// --- Auto: a starting grade worked out from a frame -----------------------------------------

/**
 * A correction from a frame's pixels (RGBA): neutral greys (grey-world white
 * balance, held back so a sunset stays warm), a middle exposure, and the
 * darkest and brightest parts brought to black and white.
 */
export function autoGrade(data) {
  let n = 0; let sr = 0; let sg = 0; let sb = 0;
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 16) {
    const r = data[i]; const g = data[i + 1]; const b = data[i + 2];
    const y = Math.round(luma(r, g, b));
    hist[Math.max(0, Math.min(255, y))]++;
    if (y > 20 && y < 235) { sr += srgbToLinear(r / 255); sg += srgbToLinear(g / 255); sb += srgbToLinear(b / 255); n++; }
  }
  const total = hist.reduce((a, b) => a + b, 0) || 1;
  const pct = (p) => { let acc = 0; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= total * p) return i / 255; } return 1; };
  const lo = pct(0.005); const hi = pct(0.995); const mid = pct(0.5);
  const g = defaultGrade();
  if (n > 0) {
    const r = sr / n; const gg = sg / n; const b = sb / n;
    const warm = Math.log2((b + 1e-4) / (r + 1e-4));
    const green = Math.log2(gg / Math.sqrt((r + 1e-4) * (b + 1e-4)));
    g.basic.temperature = Math.round(Math.max(-60, Math.min(60, warm * 90 * 0.6)));
    g.basic.tint = Math.round(Math.max(-50, Math.min(50, green * 120 * 0.6)));
  }
  g.basic.exposure = Math.round(Math.max(-60, Math.min(60, Math.log2(0.42 / Math.max(0.03, mid)) * 50 * 0.7)));
  g.basic.blacks = Math.round(Math.max(-60, Math.min(40, -lo * 400)));
  g.basic.whites = Math.round(Math.max(-40, Math.min(60, (1 - hi) * 300)));
  g.basic.contrast = 10;
  g.basic.vibrance = 15;
  g.look = 'auto';
  return g;
}

// --- Built-in looks: starting values a person can keep changing -----------------------------

const look = (id, label, parts) => ({ id, label, grade: { ...defaultGrade(), look: id, ...parts, basic: { ...defaultGrade().basic, ...(parts.basic || {}) }, wheels: { ...defaultGrade().wheels, ...(parts.wheels || {}) }, hsl: { ...defaultGrade().hsl, ...(parts.hsl || {}) }, curves: { ...defaultGrade().curves, ...(parts.curves || {}) } } });

export const GRADE_LOOKS = [
  look('natural', 'Natural pop', { basic: { contrast: 12, vibrance: 28, highlights: -15, shadows: 12 } }),
  look('bright', 'Clean and bright', { basic: { exposure: 15, contrast: 8, shadows: 25, highlights: -20, vibrance: 15, temperature: 4 } }),
  look('warm', 'Warm', { basic: { temperature: 32, tint: 4, vibrance: 10, contrast: 6 } }),
  look('golden', 'Golden hour', { basic: { temperature: 45, tint: 8, highlights: -18, contrast: 10, vibrance: 12 }, wheels: { gain: { x: 0.25, y: 0.3, l: 4 } }, hsl: { orange: { h: 0, s: 18, l: 6 } } }),
  look('cool', 'Cool', { basic: { temperature: -30, contrast: 8, vibrance: 6 } }),
  look('teal-orange', 'Teal and orange', { basic: { contrast: 18, vibrance: 10 }, wheels: { lift: { x: -0.5, y: -0.3, l: 0 }, gain: { x: 0.35, y: 0.22, l: 0 } }, hsl: { orange: { h: -6, s: 20, l: 4 }, blue: { h: -10, s: 15, l: -10 }, aqua: { h: 10, s: 10, l: -6 }, green: { h: 20, s: -25, l: 0 } } }),
  look('cinematic', 'Cinematic', { basic: { contrast: 18, highlights: -18, shadows: 4, saturation: -12 }, wheels: { lift: { x: -0.35, y: -0.45, l: -6 }, gain: { x: 0.25, y: 0.3, l: 0 } }, curves: { master: [[0, 0.04], [0.25, 0.21], [0.75, 0.8], [1, 0.96]] } }),
  look('moody', 'Moody', { basic: { exposure: -10, contrast: 25, highlights: -30, saturation: -25, temperature: -10 }, wheels: { lift: { x: -0.2, y: -0.5, l: -8 } } }),
  look('film-fade', 'Faded film', { basic: { contrast: -10, saturation: -15 }, curves: { master: [[0, 0.1], [0.5, 0.52], [1, 0.92]] }, wheels: { lift: { x: 0.2, y: 0.25, l: 0 } } }),
  look('vintage', 'Vintage', { basic: { temperature: 20, saturation: -25, contrast: 8 }, curves: { master: [[0, 0.08], [0.5, 0.5], [1, 0.9]], b: [[0, 0.12], [1, 0.86]] }, hsl: { green: { h: -15, s: -20, l: 0 } } }),
  look('pastel', 'Soft pastel', { basic: { exposure: 12, contrast: -20, highlights: -10, shadows: 20, saturation: -10, vibrance: 15 }, curves: { master: [[0, 0.08], [1, 0.97]] } }),
  look('vivid', 'Vivid', { basic: { contrast: 15, saturation: 25, vibrance: 25 } }),
  look('night', 'Night', { basic: { exposure: -25, temperature: -40, saturation: -30, contrast: 15 }, wheels: { lift: { x: -0.3, y: -0.6, l: 0 } } }),
  look('bleach', 'Bleach bypass', { basic: { contrast: 35, saturation: -55, highlights: -10 } }),
  look('mono', 'Black and white', { basic: { saturation: -100, contrast: 12 } }),
  look('mono-hi', 'Noir', { basic: { saturation: -100, contrast: 45, blacks: -15, whites: 15 } })
];

export const lookById = (id) => GRADE_LOOKS.find((l) => l.id === id) || null;
