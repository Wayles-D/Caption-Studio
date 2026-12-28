/**
 * MOVING COLLAGE (V2.9.92): flat, bold scenes of cut-out pictures, big words
 * and blocks of colour. What makes them a set is that no two move alike: one
 * dives through its own letters, one turns the page on its side, one rolls,
 * one whips from detail to detail, one crosses a map. And each can take over
 * from the scene before it in its own way (`arrive`): pushed in from a side,
 * torn across, opened from a circle, swung in on a corner.
 *
 * Made of ordinary parts (./scene.js), laid out for any frame, timed by the
 * voice when it is known (`heard`, ./voice.js). Like spaceScenes.js they fit
 * the clip's length: `seconds`.
 */
import { keys } from './props.js';
import { cue, numberCue } from './voice.js';
import { mixColours } from '../keyframes.js';
import { absolutePath } from './paths.js';
import { pathLength } from './scene.js';
import { fit, widthOf, shape, rect, circle, cover, frame, sceneOf, inkOn } from './fullScenes.js';
import { landPath, flat, placesIn } from './worldMap.js';

const BIG = { font: 'Anton', weight: 400, track: 0.004 };
const LINE = { font: 'Instrument Sans Narrow', weight: 700, track: -0.018 };
const LAND_ = 'cubic-bezier(0.12, 0.9, 0.24, 1)';
const WHIP = 'cubic-bezier(0.7, 0, 0.15, 1)';
const r1 = (v) => Math.round(v * 10) / 10; const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Colours: what it stands on, what is written on it, and the one that shouts. */
export const COLLAGE_COLOURS = {
  yellow: { label: 'Yellow', bg: '#FFD21F', ink: '#0B0C0F', pop: '#1F43FF', quiet: '#EBBE0A' },
  black: { label: 'Black', bg: '#0B0C0F', ink: '#FFFFFF', pop: '#FFD21F', quiet: '#1B1E24' },
  white: { label: 'White', bg: '#EDF0F3', ink: '#0B0C0F', pop: '#1F43FF', quiet: '#DADFE5' },
  blue: { label: 'Blue', bg: '#1F43FF', ink: '#FFFFFF', pop: '#FFD21F', quiet: '#1838DB' }
};
const colours = (id) => COLLAGE_COLOURS[id] || COLLAGE_COLOURS.yellow;
/** How a scene takes over from the one before. */
export const ARRIVALS = [['cut', 'Straight cut'], ['left', 'From the left'], ['right', 'From the right'], ['up', 'From below'], ['down', 'From above'], ['tear', 'Torn across'], ['circle', 'Opens as a circle'], ['swing', 'Swings in']];
/** Seconds a scene takes to cover the one before it (which should still be there under it). */
export const ARRIVE = 0.5;

function dice(seed) {
  let a = (seed * 0x9E3779B1) >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// All capitals, except a name written its own way, small letter first (bhYnd, iPhone, V2.9.94).
const OWN_CAPITALS = /^[^\p{L}]*\p{Ll}+\p{Lu}/u;
const upper = (s) => String(s || '').replace(/\S+/g, (w) => (OWN_CAPITALS.test(w) ? w : w.toUpperCase()));
/** A list typed with commas (or full stops) between. */
const partsOf = (s, max) => String(s || '').split(/[,;.\n]+/).map((x) => x.trim()).filter(Boolean).slice(0, max);

/** The whole scene, arriving. Its colour is a part of it, so the scene before shows until it is covered. */
export function stage(width, height, color, arrive, nodes) {
  const { cx, cy } = frame(width, height); const inside = nodes.map((n) => (n.parent ? n : { ...n, parent: 'scene' }));
  const base = shape('backdrop', 'Backdrop', cover(width, height), cx, cy, color, { parent: 'scene' });
  if (!arrive || arrive === 'cut') return sceneOf(width, height, color, [{ id: 'scene', name: 'Scene', kind: 'group', transform: {} }, base, ...inside]);
  const A = ARRIVE; let transform = {}; const extra = []; const more = {};
  const slide = { left: ['x', -width], right: ['x', width], up: ['y', height], down: ['y', -height] }[arrive];
  if (slide) transform = { [slide[0]]: keys([[0, slide[1]], [A, 0, LAND_]]) };
  if (arrive === 'swing') transform = { x: 0, y: height, anchorX: 0, anchorY: height, rotation: keys([[0, 92], [A, 0, LAND_]]) };
  if (arrive === 'circle') {
    extra.push({ ...shape('door', 'Opening', circle(Math.hypot(width, height) * 1.04), cx, cy, null, { transform: { scale: keys([[0, 0], [A, 1, 'cubic-in-out']]) } }), visible: false });
    more.matte = 'door';
  }
  if (arrive === 'tear') {
    // A ragged edge crossing the frame, with the white of the paper showing along it.
    const roll = dice(17); const W = width * 1.5; const h = height * 1.1; const n = 26; const edge = [];
    let slow = 0; for (let i = 0; i <= n; i++) { slow = slow * 0.6 + (roll() - 0.5) * width * 0.035; edge.push([slow + (roll() - 0.5) * width * 0.012 - (i / n) * width * 0.12, -h / 2 + (h * i) / n]); }
    const d = `M${edge.map(([x, y]) => `${r1(x)},${r1(y)}`).join(' L')} L${r1(W)},${r1(h / 2)} L${r1(W)},${r1(-h / 2)} Z`;
    const x = (by) => keys([[0, width * 1.14 + by], [A, -width * 0.06 + by, 'cubic-in-out']]);
    extra.push(shape('tear-edge', 'Torn edge', { type: 'svg', d }, 0, cy, '#FFFFFF', { transform: { x: x(-width * 0.014), y: cy }, out: A, effects: { shadowOpacity: 0.4, shadowBlur: Math.round(width * 0.02), shadowX: -Math.round(width * 0.006), shadowY: 0 } }),
      { ...shape('door', 'Opening', { type: 'svg', d }, 0, cy, null, { transform: { x: x(0), y: cy } }), visible: false });
    more.matte = 'door';
  }
  return { width, height, nodes: [...extra, { id: 'scene', name: 'Scene', kind: 'group', ...more, transform }, base, ...inside] };
}

/** Words in one of the two faces, their middle at (x, y). */
const set = (id, name, face, s, x, y, color, { anim, transform = {}, align = 'center', ...rest } = {}) => ({
  id, name, kind: 'text', ...rest, transform: { x, y: y + s.size * (face === BIG ? 0.42 : 0.35), ...transform },
  text: { content: s.content, font: face.font, size: s.size, weight: face.weight, color, align, tracking: face.track, lineHeight: face === BIG ? 1.1 : 1 },
  ...(anim ? { textAnim: { in: { style: 'rise', by: 'word', order: 'start', each: 0.35, gap: 0.09, ...anim } } } : {})
});
const wide = (glyphs, s, face) => widthOf(glyphs, s, face.track, face.font, face.weight);

/** A line on a block of colour that opens from its left edge. (x, y): the block's left edge and middle. */
function tag(id, glyphs, text, x, y, size, at, bg, ink, { parent, rotation = -2, from = 'left', out } = {}) {
  const w = wide(glyphs, text, LINE) * size + size * 0.9; const h = size * 1.5; const more = { ...(parent ? { parent } : {}), in: at, ...(out != null ? { out } : {}) };
  return [
    { id, name: 'Label', kind: 'group', ...more, transform: { x, y, rotation, scaleX: keys([[at, 0], [at + 0.28, 1, LAND_]]) } },
    shape(`${id}-block`, 'Block', rect(w, h), from === 'right' ? -w / 2 : from === 'middle' ? 0 : w / 2, 0, bg, { parent: id }),
    set(`${id}-words`, 'Words', LINE, { content: text, size, lines: 1 }, from === 'right' ? -w / 2 : from === 'middle' ? 0 : w / 2, 0, ink, { parent: id })
  ];
}
/** The width a tag takes. */
const tagWidth = (glyphs, text, size) => wide(glyphs, text, LINE) * size + size * 0.9;

/** Printed dots, big to small down one corner: paper, not screen. */
function dots(id, w, h, step, color, parent, transform = {}) {
  let d = ''; for (let y = 0, j = 0; y < h; y += step * 0.866, j++) for (let x = j % 2 ? step / 2 : 0; x < w; x += step) { const r = step * 0.46 * (1 - (x / w) * 0.62 - (y / h) * 0.38); if (r > step * 0.06) d += `M${r1(x - r)},${r1(y)}a${r1(r)},${r1(r)} 0 1,0 ${r1(r * 2)},0a${r1(r)},${r1(r)} 0 1,0 ${r1(-r * 2)},0`; }
  return shape(id, 'Dots', { type: 'svg', d }, 0, 0, color, { ...(parent ? { parent } : {}), transform });
}

/** A picture filling w × h, showing its top, middle or bottom, moved with (dx, dy) inside; or a stand-in until one is picked. */
function filled(id, source, ratio, w, h, focus, rest = {}) {
  const R = source && ratio > 0 ? ratio : w / h; const pw = Math.max(w, h * R); const ph = pw / R; const spare = (ph - h) / 2; const side = (pw - w) / 2;
  const y = focus === 'top' ? spare : focus === 'bottom' ? -spare : focus === 'upper' ? spare * 0.42 : 0; const { transform = {}, ...more } = rest;
  const at = { ...transform, x: transform.x ?? 0, y: typeof transform.y === 'object' ? transform.y : (transform.y || 0) + y };
  if (source) return { id, name: 'Picture', kind: 'media', ...more, transform: at, media: { source, w: Math.round(pw), h: Math.round(ph), fit: 'cover' }, spare, side };
  return shape(id, 'Picture (pick one)', rect(pw, ph), at.x, at.y, { gradient: { type: 'linear', angle: 70, colors: ['#C6CCD4', '#7F8894', '#3C434E'] } }, { ...more, transform: at });
}
const clean = ({ spare, side, ...n }) => n;
/** Black and white: takes the colour out of what its parent (a clip, or a whole-frame picture) shows. */
const drain = (id, tone, w, h, parent) => (tone === 'grey' ? [shape(id, 'Black and white', rect(w + 2, h + 2), 0, 0, '#808080', { parent, blend: 'saturation' })] : []);
/** A whole picture, at most w × h, as a print: its size and node. */
const within = (ratio, w, h) => { const R = ratio > 0 ? ratio : 1.2; const pw = Math.min(w, h * R); return { w: pw, h: pw / R }; };
const drop = (u, k = 1) => ({ shadowColor: '#000000', shadowOpacity: 0.34, shadowBlur: Math.round(u * 0.04 * k), shadowX: Math.round(u * 0.01 * k), shadowY: Math.round(u * 0.022 * k) });

// --- The scenes -----------------------------------------------------------------------------------

/** An outline as rings of points, its curves cut into short lines. */
function ringsOf(d) {
  const rings = []; let ring = null; let at = [0, 0];
  (absolutePath(d).match(/[MLHVCQZ][^MLHVCQZ]*/g) || []).forEach((cmd) => {
    const v = (cmd.slice(1).match(/-?\d*\.?\d+(?:e-?\d+)?/g) || []).map(Number); const kind = cmd[0];
    if (kind === 'M') { ring = [[v[0], v[1]]]; rings.push(ring); at = [v[0], v[1]]; return; }
    if (kind === 'Z' || !ring) return;
    if (kind === 'H' || kind === 'V') { at = kind === 'H' ? [v[0], at[1]] : [at[0], v[0]]; ring.push(at); return; }
    const size = { L: 2, Q: 4, C: 6 }[kind];
    for (let i = 0; i + size <= v.length; i += size) {
      const p = [at]; for (let j = 0; j < size; j += 2) p.push([v[i + j], v[i + j + 1]]);
      if (size === 2) ring.push(p[1]);
      else for (let s = 1; s <= 6; s++) { let q = p; const t = s / 6; while (q.length > 1) q = q.slice(1).map((b, k) => [q[k][0] + (b[0] - q[k][0]) * t, q[k][1] + (b[1] - q[k][1]) * t]); ring.push(q[0]); }
      at = p[p.length - 1];
    }
  });
  return rings.filter((r) => r.length > 2);
}
/** Where a word's letters are thickest: { x, y, r }, the middle and radius of the largest circle inside one of them. */
function thickest(letters, near) {
  let best = { x: 0, y: 0, r: 0, score: -1 };
  letters.forEach((l) => {
    const rings = ringsOf(l.d); if (!rings.length) return;
    const inside = (x, y) => { let c = false; rings.forEach((ring) => { for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i]; const [xj, yj] = ring[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } }); return c; };
    const gap = (x, y) => { let m = Infinity; rings.forEach((ring) => { for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, ay] = ring[j]; const [bx, by] = ring[i]; const L = (bx - ax) ** 2 + (by - ay) ** 2 || 1; const t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L, 0, 1); m = Math.min(m, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay))); } }); return m; };
    for (let i = 1; i < 14; i++) for (let j = 1; j < 14; j++) {
      const x = -l.w / 2 + (l.w * i) / 14; const y = -l.h / 2 + (l.h * j) / 14; if (!inside(x, y)) continue;
      const r = gap(x, y); const score = r * (1 - 0.25 * Math.min(1, Math.abs(l.x + x) / near));
      if (score > best.score) best = { x: l.x + x, y: l.y + y, r, score };
    }
  });
  return best;
}

/** One word with a picture inside its letters; the camera dives through a letter and into the picture. */
export function throughWord({ width, height, glyphs, seconds = 4.5, heard, word, line, picture, pictureRatio, focus, tone, look, arrive }) {
  const { u, cx, cy, tall } = frame(width, height); const c = colours(look); const D = seconds; const content = upper(word).trim();
  const s = fit(glyphs, content, width * 0.9, height * (tall ? 0.4 : 0.86), BIG); const size = s.size; const all = [...s.content]; const total = wide(glyphs, s.content, BIG) * size;
  let pen = -total / 2; const letters = [];
  all.forEach((ch) => { const g = glyphs?.glyph(ch, BIG.font, size, BIG.weight); const adv = wide(glyphs, ch, BIG) * size + BIG.track * size; if (g && g.d) letters.push({ d: g.d, w: g.w, h: g.h, x: pen + g.cx, y: g.cy }); pen += adv; });
  if (letters.length) { const top = Math.min(...letters.map((l) => l.y - l.h / 2)); const foot = Math.max(...letters.map((l) => l.y + l.h / 2)); letters.forEach((l) => { l.y -= (top + foot) / 2; }); }
  const spot = thickest(letters, width / 2); const far = Math.hypot(width, height) / 2; const S = spot.r > 0 ? (far / spot.r) * 1.5 : 30;
  const said = cue(word, heard, 0.25); const go = clamp(Math.max(said + 0.75, D * 0.36), 0.9, Math.max(1, D - 1.7)); const there = Math.min(D - 0.3, go + 0.95);
  // The picture stays still in the frame while the letters grow past it, then settles.
  const zoom = keys([[0, 1.3], [go, 1.22, 'linear'], [there, 1.08, 'cubic-out'], [Math.max(there + 0.1, D), 1, 'linear']]);
  const nodes = [{ id: 'dive', name: 'Dive', kind: 'group', transform: { x: keys([[0, cx + spot.x], [go, cx + spot.x], [there, cx, 'cubic-in-out']]), y: keys([[0, cy + spot.y], [go, cy + spot.y], [there, cy, 'cubic-in-out']]), anchorX: spot.x, anchorY: spot.y, scale: keys([[0, 1], [go, 1.05, 'linear'], [there, r1(S), 'expo-in']]) } }];
  letters.forEach((l, i) => {
    const at = Math.max(0, said - 0.12) + i * 0.05; const from = (i % 2 ? 1 : -1) * height * 1.05;
    nodes.push({ ...shape(`letter-${i + 1}`, `Letter ${i + 1}`, { type: 'svg', d: l.d }, l.x, l.y, null, { parent: 'dive', transform: { x: l.x, y: keys([[at, l.y + from], [at + 0.5, l.y, LAND_]]) } }), visible: false },
      { id: `window-${i + 1}`, name: `Picture in letter ${i + 1}`, kind: 'group', matte: `letter-${i + 1}`, out: there, transform: { x: cx, y: cy, scale: zoom } }, clean(filled(`in-${i + 1}`, picture, pictureRatio, width, height, focus, { parent: `window-${i + 1}` })), ...drain(`grey-${i + 1}`, tone, width, height, `window-${i + 1}`));
  });
  nodes.push({ id: 'full', name: 'The picture', kind: 'group', in: there, transform: { x: cx, y: cy, scale: zoom } }, clean(filled('whole', picture, pictureRatio, width, height, focus, { parent: 'full' })), ...drain('grey', tone, width, height, 'full'));
  if (line) { const z = fit(glyphs, line, width * 0.8, u * 0.085, LINE); nodes.push(...tag('label', glyphs, z.content, width * 0.06, height * 0.86, z.size, clamp(cue(line, heard, there + 0.15), there + 0.05, D - 0.4), c.pop, inkOn(c.pop))); }
  return stage(width, height, c.bg, arrive, nodes);
}

/** A huge number rolling to where it is going, like the drums of an old counter. */
export function countRoll({ width, height, glyphs, seconds = 4, heard, from, to, line, look, arrive }) {
  const { u, cx, cy, tall } = frame(width, height); const c = colours(look); const D = seconds; const num = (v) => clamp(Math.round(Number(String(v).replace(/[^\d.-]/g, '')) || 0), 0, 999999);
  const [a, b] = [num(from), num(to)]; const places = String(Math.max(a, b)).length; const words = line.trim();
  const cell = Math.max(...[...'0123456789'].map((d) => wide(glyphs, d, BIG)));
  const room = words && !tall ? width * 0.56 : width * 0.86; const size = Math.min(height * (tall ? 0.4 : 0.7), room / (cell * places)); const step = size * 1.24; const w = cell * size;
  const nx = words && !tall ? width * 0.05 + (w * places) / 2 : cx; const ny = tall ? height * (words ? 0.42 : 0.5) : height * 0.47; const land = clamp(numberCue(b, heard, cue(words, heard, D * 0.5) + 0.2), 1, Math.max(1, D - 0.6)); const go = Math.min(0.25, land * 0.25);
  const nodes = [
    // A block of colour that rises behind the words when the number stops.
    shape('block', 'Block', rect(width * 1.04, height * 1.04), 0, 0, c.pop, { transform: { x: cx, y: keys([[land - 0.1, height * 1.55], [land + 0.35, height * 1.42, LAND_]]), rotation: -3 } }),
    { id: 'number', name: 'Number', kind: 'group', transform: { x: nx, y: ny, scale: keys([[0, 0.94], [land, 1, 'linear'], [land + 0.09, 1.07, 'cubic-out'], [land + 0.4, 1, 'cubic-out'], [Math.max(land + 0.5, D), 1.03, 'linear']]) } }
  ];
  for (let p = 0; p < places; p++) {
    const unit = 10 ** (places - 1 - p); const [x, y] = [Math.floor(a / unit), Math.floor(b / unit)]; const way = y >= x ? 1 : -1; const n = Math.abs(y - x); const some = Math.min(n, 26);
    const drum = Array.from({ length: some + 1 }, (_, i) => ((x + way * (i === some ? n : Math.round((i * n) / (some || 1)))) % 10)); const lead = String(b).length < places && p < places - String(b).length;
    const text = drum.map((d, i) => (lead && i === some && d === 0 ? ' ' : d)); const list = way > 0 ? text : [...text].reverse(); const start = way > 0 ? 0 : some; const stop = way > 0 ? some : 0;
    const y0 = -start * step; const y1 = -stop * step;
    nodes.push({ ...shape(`drum-${p + 1}`, `Drum ${p + 1}`, rect(w, size * 1.16), (p - (places - 1) / 2) * w, 0, null, { parent: 'number' }), mask: true },
      { id: `strip-${p + 1}`, name: 'Digits', kind: 'group', parent: `drum-${p + 1}`, transform: { x: 0, y: some ? keys([[go + p * 0.05, y0], [land, y1, 'cubic-bezier(0.3, 0, 0.12, 1)']]) : y1 } },
      ...list.map((d, i) => (d === ' ' ? null : set(`digit-${p + 1}-${i}`, String(d), BIG, { content: String(d), size, lines: 1 }, 0, i * step, c.ink, { parent: `strip-${p + 1}` }))).filter(Boolean));
  }
  if (words) {
    const left = tall ? width * 0.07 : nx + (w * places) / 2 + width * 0.035; const z = fit(glyphs, words, tall ? width * 0.86 : width * 0.95 - left, u * 0.16, { ...LINE, lines: 3, maxH: height * 0.5 });
    nodes.push(set('line', 'Line', LINE, z, left, tall ? height * 0.73 : ny, c.ink, { align: 'left', anim: { style: 'slide', start: Math.max(0.2, land - 0.5) } }));
  }
  return stage(width, height, c.bg, arrive, nodes);
}

/** The words of a line in pieces of one to three words, as even as they go. */
function piecesOf(line, strong = '') {
  // The coloured words are a piece of their own.
  const found = strong ? line.search(new RegExp(`(^|\\s)${strong.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^\\p{L}\\p{N}])`, 'u')) : -1;
  if (found >= 0) { const start = line[found] === ' ' ? found + 1 : found; let end = start + strong.length; while (/[^\s]/.test(line[end] || ' ')) end++; return [line.slice(0, start), line.slice(end)].map((x) => (x.trim() ? piecesOf(x) : [])).reduce((a, b) => [...a, line.slice(start, end).trim(), ...b]); }
  const words = String(line).trim().split(/\s+/).slice(0, 18); const n = words.length <= 2 ? words.length : clamp(Math.round(words.length / 2.1), 2, 6); const out = []; const want = words.join(' ').length / n;
  let open = []; words.forEach((w, i) => { open.push(w); const left = words.length - i - 1; if ((open.join(' ').length >= want * 0.8 || /[,.;:!?—]$/.test(w)) && out.length < n - 1 && left >= 1) { out.push(open); open = []; } });
  if (open.length) out.push(open); return out.map((p) => p.join(' '));
}
/** Words laid end to end, some of them on their side: the camera turns to read each one as it is said. */
export function turnWords({ width, height, glyphs, seconds = 4.5, heard, line, strong, look, arrive }) {
  const { u, cx, cy } = frame(width, height); const c = colours(look); const D = seconds; const hot = upper(strong).replace(/[^\p{L}\p{N} ]/gu, '').trim(); const pieces = piecesOf(upper(line), upper(strong).trim()); const gap = u * 0.06;
  const put = pieces.map((p) => { const s = fit(glyphs, p, width * 0.8, Math.min(height * 0.52, u * 0.62), BIG); return { ...s, w: wide(glyphs, s.content, BIG) * s.size, h: s.size * 0.92, hot: !!hot && ` ${p.replace(/[^\p{L}\p{N} ]/gu, '')} `.includes(` ${hot} `) }; });
  // Each piece starts where the last one ended, turned a quarter: across, up, across, down.
  put.forEach((p, i) => {
    const turn = [0, -90, 0, 90][i % 4]; p.turn = turn; if (!i) { p.x = 0; p.y = 0; return; } const q = put[i - 1];
    if (i % 4 === 1) { p.x = q.x + q.w / 2 + gap + p.h / 2; p.y = q.y + q.h / 2 - p.w / 2; } else if (i % 4 === 2) { p.x = q.x - q.h / 2 + p.w / 2; p.y = q.y - q.w / 2 - gap - p.h / 2; } else if (i % 4 === 3) { p.x = q.x + q.w / 2 + gap + p.h / 2; p.y = q.y - q.h / 2 + p.w / 2; } else { p.x = q.x - q.h / 2 + p.w / 2; p.y = q.y + q.w / 2 + gap + p.h / 2; }
  });
  let last = 0; const rest = heard?.length ? null : (D * 0.72) / put.length;
  const at = put.map((p, i) => { const t = cue(heard?.length ? pieces.slice(i).join(' ') : '', heard, rest != null ? 0.15 + i * rest : last + 0.45); last = i ? Math.max(last + 0.22, t) : Math.max(0.05, t); return last; });
  // It steps back to show the whole thing if there is time.
  const box = [Infinity, Infinity, -Infinity, -Infinity]; put.forEach((p) => { const [w, h] = p.turn ? [p.h, p.w] : [p.w, p.h]; box[0] = Math.min(box[0], p.x - w / 2); box[1] = Math.min(box[1], p.y - h / 2); box[2] = Math.max(box[2], p.x + w / 2); box[3] = Math.max(box[3], p.y + h / 2); });
  const end = at[at.length - 1]; const back = put.length > 2 && D - end > 1.25; const all = Math.min((width * 0.86) / (box[2] - box[0]), (height * 0.84) / (box[3] - box[1]));
  const cam = (get, whole) => { const out = []; put.forEach((p, i) => { if (!i) { out.push([0, get(p)]); return; } const long = Math.min(0.42, (at[i] - at[i - 1]) * 0.85); const t = at[i] - long * 0.62; out.push([Math.max(out[out.length - 1][0] + 0.01, t), get(put[i - 1])], [t + long, get(p), WHIP]); }); if (back) out.push([Math.max(end + 0.62, D - 1.1), get(put[put.length - 1])], [D - 0.35, whole, WHIP]); return keys(out); };
  const nodes = [{ id: 'page', name: 'Camera', kind: 'group', motionBlur: { shutter: 160, samples: 6 }, transform: { x: cx, y: cy, anchorX: cam((p) => p.x, (box[0] + box[2]) / 2), anchorY: cam((p) => p.y, (box[1] + box[3]) / 2), rotation: cam((p) => -p.turn, 0), scale: cam(() => 1, all) } }];
  put.forEach((p, i) => {
    const id = `piece-${i + 1}`; nodes.push({ id, name: p.content, kind: 'group', parent: 'page', transform: { x: p.x, y: p.y, rotation: p.turn } });
    const t = Math.max(0, at[i] - 0.08);
    if (p.hot) nodes.push(shape(`${id}-block`, 'Block', rect(p.w + p.size * 0.16, p.size * 1.12), 0, 0, c.pop, { parent: id, in: t, transform: { anchorX: -(p.w + p.size * 0.16) / 2, x: -(p.w + p.size * 0.16) / 2, scaleX: keys([[t, 0], [t + 0.26, 1, LAND_]]) } }));
    nodes.push(set(`${id}-words`, 'Words', BIG, p, 0, 0, p.hot ? inkOn(c.pop) : c.ink, { parent: id, anim: { style: 'pop', start: i ? t : Math.max(0, at[0] - 0.05), each: 0.28, gap: 0.12 } }));
  });
  return stage(width, height, c.bg, arrive, nodes);
}

/** A sentence as rows of a poster: broken where you would pause, then into short rows; the coloured phrase is a row of its own. */
function rowsOf(line, hot, most) {
  const key = (t) => t.replace(/[^\p{L}\p{N} ]/gu, '').replace(/ +/g, ' ').trim(); const out = [];
  upper(line).split(/(?<=[,.;:!?…])\s+/).forEach((part) => {
    const words = part.split(/\s+/).filter(Boolean); const find = hot ? hot.split(' ') : []; let at = -1; if (find.length) for (let i = 0; i + find.length <= words.length; i++) if (find.every((w, j) => key(words[i + j]) === w)) { at = i; break; }
    const runs = at < 0 ? [words] : [words.slice(0, at), words.slice(at, at + find.length), words.slice(at + find.length)];
    runs.filter((r) => r.length).forEach((run) => { const total = run.join(' ').length; const rows = Math.ceil(total / most); const aim = total / rows; let row = ''; run.forEach((w) => { if (row && row.length + 1 + w.length > Math.max(aim + 2, 4) && out.length < 40) { out.push(row); row = w; } else row = row ? `${row} ${w}` : w; }); if (row) out.push(row); });
  });
  // More than a frame can hold: neighbours share a row.
  while (out.length > 6) { let k = 0; for (let i = 1; i + 1 < out.length; i++) if (out[i].length + out[i + 1].length < out[k].length + out[k + 1].length) k = i; out.splice(k, 2, `${out[k]} ${out[k + 1]}`); }
  return { rows: out.length ? out : [' '], isHot: (row) => !!hot && key(row) === hot };
}

/** A sentence built up like a poster: each row slams across on its own band and takes its share of the frame, squeezing up the ones before. */
export function stackWords({ width, height, glyphs, seconds = 4, heard, line, strong, look, arrive }) {
  const { cx, cy } = frame(width, height); const c = colours(look); const D = seconds; const { rows, isHot } = rowsOf(line, upper(strong).replace(/[^\p{L}\p{N} ]/gu, '').replace(/ +/g, ' ').trim(), height > width ? 11 : 17); const n = rows.length;
  // When each row lands.
  const at = []; const rest = heard?.length ? null : (D * 0.62) / n;
  rows.forEach((_, i) => { const said = cue(heard?.length ? rows.slice(i).join(' ') : '', heard, rest != null ? 0.12 + i * rest : (at[i - 1] ?? -0.4) + 0.52); at.push(Math.max(i ? at[i - 1] + 0.2 : 0, said - 0.12)); });
  // The first and last bands go on past the frame, so the slow turn never shows an end.
  const spare = height * 0.06; const all = height + spare * 2; const move = 0.32; const nodes = [{ id: 'poster', name: 'Poster', kind: 'group', transform: { x: cx, y: cy, rotation: keys([[0, 0], [D, -1.2, 'linear']]) } }];
  const plain = [[c.bg, c.ink], [c.ink, c.bg], [c.quiet, c.ink]]; let next = 0;
  // Row i among k rows: where, how tall, and how big its words are.
  const size = rows.map((row) => fit(glyphs, row, width * 0.88, height * 0.8, { ...BIG, lines: 1 })); const place = (i, k) => { const h = height / k; const up = i ? 0 : spare; const down = i === k - 1 ? spare : 0; return { y: -height / 2 + h * (i + 0.5), band: h + up + down, off: (down - up) / 2, words: Math.min(1, (h * 0.76) / (size[i].size * 0.92)) }; };
  rows.forEach((row, i) => {
    const t = at[i]; const way = i % 2 ? 1 : -1; const id = `row-${i + 1}`; const hot = isHot(row); const [band, ink] = hot ? [c.pop, inkOn(c.pop)] : plain[next++ % 3];
    const steps = (get) => { const out = [[t, get(place(i, i + 1))]]; for (let k = i + 1; k < n; k++) { const last = out[out.length - 1]; const from = Math.max(at[k], last[0] + 0.01); if (from > last[0]) out.push([from, last[1]]); out.push([from + Math.min(move, (at[k + 1] ?? D + 9) - at[k] - 0.02), get(place(i, k + 1)), LAND_]); } return out.length > 1 ? keys(out) : out[0][1]; };
    nodes.push({ id, name: row, kind: 'group', parent: 'poster', in: t, transform: { y: steps((p) => r1(p.y)) } },
      { ...shape(`${id}-band`, 'Band', rect(width * 1.14, all), 0, 0, band, { parent: id }), motionBlur: { shutter: 180, samples: 6 }, transform: { x: i ? keys([[t, way * width * 1.14], [t + move, 0, LAND_]]) : 0, y: steps((p) => r1(p.off)), scaleY: steps((p) => r3((p.band + height * 0.006) / all)) } },
      { ...set(`${id}-words`, row, BIG, size[i], 0, 0, ink, { parent: id }), motionBlur: { shutter: 180, samples: 6 }, transform: { x: keys([[t, way * width * 1.14], [t + move + 0.1, 0, LAND_]]), y: steps((p) => r1(p.words * size[i].size * 0.42)), scale: steps((p) => r3(p.words)) } });
  });
  return stage(width, height, c.bg, arrive, nodes);
}

/** Someone cut out of their picture, on a slab of colour, with big words slamming in beside them; they jump at every word. */
export function cutPop({ width, height, glyphs, seconds = 4, heard, line, front, frontRatio, crop, side, look, arrive }) {
  const { u, cx, cy, tall } = frame(width, height); const c = colours(look); const D = seconds; const R = front && frontRatio > 0 ? frontRatio : 0.62; const right = side !== 'left';
  const words = String(line).trim(); const px = tall ? cx : width * (right ? 0.77 : 0.23);
  // Whole, standing in the frame; or from the waist up, larger than it.
  const near = crop === 'half'; const h = height * (tall ? (near ? 1.0 : 0.6) : (near ? 1.75 : 0.98)); const w = Math.min(h * R, width * (tall ? 1.1 : near ? 0.75 : 0.46)); const ph = w / R; const top = tall ? height * 0.4 : near ? height * 0.09 : height * 1.02 - ph;
  const room = tall ? width * 0.86 : width * 0.47; const tallest = height * (tall ? 0.3 : 0.78); let z = fit(glyphs, upper(words), room, u * 0.34, { ...BIG, lines: 4, maxH: tallest });
  // A row never runs on into the next phrase ("BY SHIP. BY") when each phrase can have its own.
  const phrases = upper(words).split(/(?<=[,.;:!?…])\s+/); if (phrases.length > 1 && phrases.length <= 4 && /[,.;:!?…] /.test(z.content)) { const size = Math.floor(Math.min(u * 0.34, room / Math.max(...phrases.map((r) => wide(glyphs, r, BIG))), tallest / (1 + (phrases.length - 1) * 1.08))); if (size > z.size * 0.55) z = { content: phrases.join('\n'), size, lines: phrases.length }; }
  const rows = z.content.split('\n'); const lead = z.size * 1.12;
  const tx = tall ? width * 0.07 : width * (right ? 0.05 : 0.48); const ty = tall ? height * 0.2 : cy; let count = 0; const list = words.split(/\s+/); const heardAt = list.map((_, i) => cue(list.slice(i, i + 3).join(' '), heard, null));
  const times = []; list.forEach((_, i) => { times.push(Math.max(i ? times[i - 1] + 0.08 : 0.2, heardAt[i] ?? (i ? times[i - 1] + 0.24 : 0.3))); });
  const nodes = [
    dots('dots', width * 0.5, height * 0.9, u * 0.034, c.quiet, null, { x: right ? width * 0.0 : width, y: 0, scaleX: right ? 1 : -1 }),
    shape('slab', 'Slab', { type: 'svg', d: `M${r1(-width * 0.15)},${r1(-height * 0.7)} L${r1(width * 0.2)},${r1(-height * 0.7)} L${r1(width * 0.13)},${r1(height * 0.7)} L${r1(-width * 0.22)},${r1(height * 0.7)} Z` }, 0, 0, c.pop, { transform: { x: tall ? cx : px, y: keys([[0.08, -height * 0.9], [0.55, tall ? height * 1.06 : cy, LAND_]]), scaleX: tall ? 1.7 : right ? 1 : -1 } })
  ];
  // Stop-motion: held poses, a new one on each word.
  const poses = [[0, 0, 1], ...times.map((t, i) => [t, (i % 2 ? 1 : -1) * (1.6 + (i % 3) * 0.6), 1 + 0.018 * Math.min(4, i + 1)])]; const hold = (k) => keys(poses.flatMap((p, i) => (i ? [[p[0], poses[i - 1][k]], [p[0] + 0.05, p[k], 'linear']] : [[0, p[k]]])));
  const cut = { id: 'jump', name: 'Cut-out', kind: 'group', transform: { x: px, y: keys([[0.15, height * 1.1], [0.62, top + ph, 'back-out']]), rotation: hold(1), scale: hold(2) } };
  nodes.push(cut);
  if (front) nodes.push({ id: 'front', name: 'Cut-out picture', kind: 'media', parent: 'jump', transform: { x: 0, y: -ph / 2 }, looks: { outline: Math.max(3, Math.round(u * 0.011)), outlineColor: '#FFFFFF' }, effects: drop(u), media: { source: front, w: Math.round(w), h: Math.round(ph), fit: 'contain' } });
  else nodes.push(shape('front', 'Body (pick a cut-out)', { type: 'svg', d: `M${r1(-w * 0.4)},0 C${r1(-w * 0.42)},${r1(-ph * 0.62)} ${r1(-w * 0.2)},${r1(-ph * 0.66)} 0,${r1(-ph * 0.66)} C${r1(w * 0.2)},${r1(-ph * 0.66)} ${r1(w * 0.42)},${r1(-ph * 0.62)} ${r1(w * 0.4)},0 Z` }, 0, 0, '#2A2E36', { parent: 'jump' }), shape('front-head', 'Head', circle(w * 0.42), 0, -ph * 0.8, '#2A2E36', { parent: 'jump' }));
  rows.forEach((row, i) => {
    const y = ty + (i - (rows.length - 1) / 2) * lead; let x = tx; const ways = [[-1, 0], [0, -1], [0, 1], [-1, 0]];
    row.split(' ').forEach((word) => {
      const wn = count++; const ww = wide(glyphs, word, BIG) * z.size; const t = Math.max(0, times[wn] - 0.08); const [dx, dy] = ways[wn % 4];
      nodes.push(set(`word-${wn + 1}`, word, BIG, { content: word, size: z.size, lines: 1 }, 0, 0, c.ink, { in: t, motionBlur: { shutter: 180, samples: 5 }, transform: { x: dx ? keys([[t, x + ww / 2 + dx * width * 0.5], [t + 0.2, x + ww / 2, LAND_]]) : x + ww / 2, y: dy ? keys([[t, y + dy * height * 0.6 + z.size * 0.42], [t + 0.2, y + z.size * 0.42, LAND_]]) : y + z.size * 0.42 } }));
      x += ww + wide(glyphs, ' ', BIG) * z.size + BIG.track * z.size;
    });
  });
  return stage(width, height, c.bg, arrive, nodes);
}

/** A picture that puts itself together out of strips, or comes spinning in like an old newspaper. */
export function pictureArrives({ width, height, glyphs, seconds = 4, heard, line, picture, pictureRatio, how, focus, tone, look, arrive }) {
  const { u, cx, cy, tall } = frame(width, height); const c = colours(look); const D = seconds; const nodes = []; const words = line.trim();
  const said = cue(words, heard, Math.min(1.1, D * 0.35)); const z = words ? fit(glyphs, words, width * 0.8, u * 0.1, { ...LINE, lines: 1 }) : null;
  if (how === 'spin') {
    const p = within(picture ? pictureRatio : 0.8, width * (tall ? 0.86 : 0.8), height * (tall ? 0.6 : 0.84)); const at = 0.85;
    nodes.push(dots('dots', width, height, u * 0.05, c.quiet, null, {}),
      { id: 'print', name: 'Spinning in', kind: 'group', motionBlur: { shutter: 180, samples: 8 }, transform: { x: cx, y: keys([[0, cy], [at, cy], [D, cy + p.h * 0.03, 'linear']]), scale: keys([[0, 0.02], [at, 1, 'cubic-out'], [at + 0.12, 0.97, 'cubic-out'], [D, 1.16, 'sine-in-out']]), rotation: keys([[0, -900], [at, -4, 'cubic-out'], [D, 1.5, 'sine-in-out']]) } },
      shape('paper', 'Paper', rect(p.w * 1.02, p.h * 1.02), 0, 0, '#FFFFFF', { parent: 'print', effects: drop(u, 1.4) }), clean(filled('picture', picture, pictureRatio, p.w, p.h, 'middle', { parent: 'print' })), ...drain('grey', tone, p.w, p.h, 'print'));
  } else {
    const n = tall ? 5 : 7; const sw = width / n; const from = (i) => (i % 2 ? 1 : -1) * height * 1.02;
    for (let i = 0; i < n; i++) {
      const x = sw * (i + 0.5); const t = 0.1 + Math.abs(i - (n - 1) / 2) * 0.07;
      nodes.push({ ...shape(`strip-${i + 1}`, `Strip ${i + 1}`, rect(sw + 1.5, height + 4), x, cy, null, { transform: { x, y: keys([[t, cy + from(i)], [t + 0.6, cy, LAND_]]) } }), mask: true, out: 1.15 },
        clean(filled(`part-${i + 1}`, picture, pictureRatio, width, height, focus, { parent: `strip-${i + 1}`, transform: { x: cx - x } })), ...drain(`grey-${i + 1}`, tone, sw, height, `strip-${i + 1}`));
    }
    // Whole again, it leans in.
    nodes.push({ id: 'whole', name: 'The picture', kind: 'group', in: 1.15, transform: { x: cx, y: cy, scale: keys([[1.15, 1], [Math.max(1.3, D), 1.1, 'sine-in-out']]) } }, clean(filled('picture', picture, pictureRatio, width, height, focus, { parent: 'whole' })), ...drain('grey', tone, width, height, 'whole'));
  }
  if (z) nodes.push(...tag('label', glyphs, z.content, width * 0.055, height * (tall ? 0.8 : 0.87), z.size, clamp(said, 0.5, D - 0.5), c.pop, inkOn(c.pop)));
  return stage(width, height, c.bg, arrive, nodes);
}

/** One picture, looked at part by part: the camera whips to each thing as it is named. */
export function pointOut({ width, height, glyphs, seconds = 4.5, heard, line, picture, pictureRatio, spots, look, arrive }) {
  const { u, cx, cy, tall } = frame(width, height); const c = colours(look); const D = seconds; const names = partsOf(line, 5); const R = picture && pictureRatio > 0 ? pictureRatio : 0.6;
  const h = height * (tall ? 0.7 : 0.94); const w = Math.min(h * R, width * 0.8); const ph = w / R; const px = tall ? cx : width * 0.5; const zoomTo = clamp((height * 1.05) / (ph * 0.4), 1.7, 3);
  const at = []; names.forEach((n, i) => at.push(Math.max(i ? at[i - 1] + 0.4 : 0.55, cue(n, heard, heard?.length ? null : 0.8 + i * ((D - 1) / names.length)) ?? (i ? at[i - 1] + 0.8 : 0.6))));
  const list = names.map((n, i) => { const [sx, sy] = spots?.[i] || [0.5, names.length > 1 ? 0.2 + (0.6 * i) / (names.length - 1) : 0.4]; return { x: (sx - 0.5) * w, y: (sy - 0.5) * ph }; });
  const side = (i) => (i % 2 ? -1 : 1);
  // The part looked at sits to one side; its name has the other.
  const spotX = (i) => cx + (tall ? 0 : side(i) * width * 0.22); const spotY = tall ? height * 0.38 : cy;
  const move = (first, get) => { const out = [[0, first]]; list.forEach((p, i) => { const t = Math.max(out[out.length - 1][0] + 0.02, at[i] - 0.24); out.push([t, i ? get(i - 1) : first], [t + 0.34, get(i), WHIP]); }); return keys(out); };
  const nodes = [dots('dots', width * 0.6, height, u * 0.034, c.quiet, null, {}),
    { id: 'look', name: 'Camera', kind: 'group', motionBlur: { shutter: 180, samples: 7 }, transform: { x: move(px, spotX), y: move(cy, () => spotY), anchorX: move(0, (i) => r1(list[i].x)), anchorY: move(0, (i) => r1(list[i].y)), scale: move(1, () => zoomTo), rotation: move(0, (i) => side(i) * -4) } }];
  nodes.push(picture ? { id: 'picture', name: 'Picture', kind: 'media', parent: 'look', transform: { y: keys([[0.05, height * 1.05], [0.5, 0, 'back-out']]) }, effects: drop(u, 0.6), media: { source: picture, w: Math.round(w), h: Math.round(ph), fit: 'contain' } } : shape('picture', 'Picture (pick one)', rect(w, ph), 0, 0, '#8B929C', { parent: 'look' }));
  names.forEach((name, i) => {
    const t = at[i]; const out = i < names.length - 1 ? at[i + 1] - 0.12 : undefined; const p = list[i]; const r = (u * 0.2) / zoomTo;
    // Circled by hand, once round and a little more.
    nodes.push({ ...shape(`ring-${i + 1}`, 'Ring', { type: 'svg', d: `M${r1(-r * 0.75)},${r1(-r * 0.75)} C${r1(-r * 0.1)},${r1(-r * 1.35)} ${r1(r * 1.1)},${r1(-r * 1.05)} ${r1(r * 1.08)},0 C${r1(r * 1.05)},${r1(r * 1.2)} ${r1(-r * 0.7)},${r1(r * 1.25)} ${r1(-r * 1.1)},${r1(r * 0.35)} C${r1(-r * 1.3)},${r1(-r * 0.4)} ${r1(-r * 0.5)},${r1(-r * 1.15)} ${r1(r * 0.1)},${r1(-r * 1.2)}` }, r1(p.x), r1(p.y), null, { parent: 'look', in: t, ...(out ? { out } : {}) }), stroke: { color: c.pop, width: r1((u * 0.014) / zoomTo), cap: 'round', trimStart: 0, trimEnd: keys([[t + 0.05, 0], [t + 0.4, 1, 'cubic-out']]) } });
    const words = upper(name); const z = fit(glyphs, words, width * (tall ? 0.8 : 0.36), u * 0.27, { ...BIG, lines: 3, maxH: height * (tall ? 0.24 : 0.62) }); const tx = tall ? cx : cx - side(i) * width * 0.27; const ty = tall ? height * 0.82 : cy;
    const [bw, bh] = [Math.max(...z.content.split('\n').map((r) => wide(glyphs, r, BIG))) * z.size + z.size * 0.44, z.size * (1.1 * z.lines + 0.24)]; const id = `name-${i + 1}`; const show = { in: t - 0.05, ...(out ? { out } : {}) };
    nodes.push({ id, name: 'Label', kind: 'group', ...show, transform: { x: tx, y: keys([[t - 0.05, ty + side(i) * height * 0.9], [t + 0.24, ty, LAND_]]), rotation: side(i) * -3 } }, shape(`${id}-block`, 'Block', rect(bw, bh), 0, 0, c.pop, { parent: id }),
      set(`${id}-words`, name, BIG, z, 0, 0, inkOn(c.pop), { parent: id }));
  });
  return stage(width, height, c.bg, arrive, nodes);
}

/** A journey: the map moves under a line that draws itself from place to place, each named as it is reached. */
export function travelMap({ width, height, glyphs, seconds = 6, heard, places, line, look, arrive }) {
  const { u, cx, cy, tall } = frame(width, height); const c = colours(look); const D = seconds; const { known } = placesIn(places); const k = 6;
  const sea = c.bg; const land = look === 'black' ? '#2B3038' : look === 'white' ? '#FFFFFF' : look === 'blue' ? '#FFFFFF' : '#0B0C0F'; const route = look === 'blue' || look === 'yellow' ? (look === 'yellow' ? '#1F43FF' : '#0B0C0F') : c.pop; const pin = look === 'blue' ? '#0B0C0F' : c.pop;
  // The way round: each place the shorter way from the last, so a route can leave one edge and go on.
  let lon = null; const stops = known.map((p) => { let x = p.lon; if (lon != null) { while (x - lon > 180) x -= 360; while (x - lon < -180) x += 360; } lon = x; const [mx, my] = flat(x, p.lat); return { name: p.name, x: mx * k, y: my * k }; });
  const nodes = [];
  if (!stops.length) stops.push({ name: '', x: 0, y: -20 * k });
  const n = stops.length; const at = [0.15]; const gap = (D - 1) / Math.max(1, n - 1);
  for (let i = 1; i < n; i++) at.push(Math.max(at[i - 1] + 0.3, cue(stops[i].name, heard, heard?.length ? at[i - 1] + 0.7 : 0.4 + i * gap)));
  if (n > 1) at[0] = clamp(cue(stops[0].name, heard, 0.15), 0.05, Math.max(0.05, at[1] - 0.35));
  const legs = []; let d = `M${r1(stops[0].x)},${r1(stops[0].y)}`; let run = 0;
  for (let i = 1; i < n; i++) { const [a, b] = [stops[i - 1], stops[i]]; const long = Math.hypot(b.x - a.x, b.y - a.y); const q = ` Q${r1((a.x + b.x) / 2)},${r1((a.y + b.y) / 2 - long * 0.16)} ${r1(b.x)},${r1(b.y)}`; d += q; run += pathLength(`M${r1(a.x)},${r1(a.y)}${q}`); legs.push(run); }
  // Close enough to see the leg being travelled, never so close that the coast is only a corner.
  const leg = (i) => (i > 0 && i < n ? Math.hypot(stops[i].x - stops[i - 1].x, stops[i].y - stops[i - 1].y) : 0); const zoom = stops.map((_, i) => clamp((width * 0.52) / Math.max(1, leg(i), leg(i + 1) * 0.8), 0.72, 4.2)); if (n > 1) zoom[0] = Math.min(zoom[0] * 1.35, 4.6);
  const track = (get, ease = 'sine-in-out') => { const out = [[0, get(0)]]; for (let i = 1; i < n; i++) { const go = Math.max(out[out.length - 1][0] + 0.01, at[i - 1] + Math.min(0.2, (at[i] - at[i - 1]) * 0.15)); out.push([go, get(i - 1)], [Math.max(go + 0.05, at[i]), get(i), ease]); } return out; };
  const xs = stops.map((s) => s.x / k); const [lo, hi] = [Math.min(...xs) - 110, Math.max(...xs) + 110]; const copies = [-1, 0, 1].filter((m) => m * 360 + 180 > lo && m * 360 - 180 < hi);
  const drift = tall ? 0 : height * 0.06; const map = { x: cx, y: cy + drift, anchorX: keys(track((i) => r1(stops[i].x))), anchorY: keys(track((i) => r1(stops[i].y))), scale: keys([...track((i) => r3(zoom[i])), ...(D > at[n - 1] + 0.4 ? [[D, r3(zoom[n - 1] * 1.12), 'linear']] : [])]), rotation: keys([[0, -5], [D, 3, 'linear']]) };
  nodes.push({ id: 'map', name: 'Camera over the map', kind: 'group', transform: map });
  let grid = ''; for (let g = Math.floor(lo / 20) * 20 - 40; g <= hi + 40; g += 20) grid += `M${g * k},${-150 * k}V${150 * k}`; for (let l = -60; l <= 80; l += 20) { const y = r1(flat(0, l)[1] * k); grid += `M${(lo - 80) * k},${y}H${(hi + 80) * k}`; }
  nodes.push({ ...shape('grid', 'Lines on the sea', { type: 'svg', d: grid }, 0, 0, null, { parent: 'map', transform: { opacity: 0.22 } }), stroke: { color: c.ink, width: 0.9 } });
  const coast = landPath(k, copies); nodes.push(shape('land-shadow', 'Shadow of the land', { type: 'svg', d: coast }, 5, 8, '#000000', { parent: 'map', transform: { opacity: 0.22 } }), shape('land', 'Land', { type: 'svg', d: coast }, 0, 0, land, { parent: 'map' }));
  const thin = (px) => keys(track((i) => r1(px / zoom[i])));
  if (n > 1) nodes.push({ ...shape('route', 'Route', { type: 'svg', d }, 0, 0, null, { parent: 'map' }), stroke: { color: route, width: thin(u * 0.013), cap: 'round', trimStart: 0, trimEnd: keys(track((i) => (i ? r3(legs[i - 1] / run) : 0))) } });
  stops.forEach((s, i) => {
    if (!s.name) return; const t = Math.max(0, at[i] - 0.1); const inv = keys(track((j) => r3(1 / zoom[j])).filter(([time], j, all) => j === 0 || time > all[j - 1][0])); const near = i + 1 < n && Math.hypot(stops[i + 1].x - s.x, stops[i + 1].y - s.y) * zoom[i + 1] < u * 0.42; const gone = near ? at[i + 1] - 0.1 : i + 2 < n ? at[i + 2] : undefined;
    nodes.push({ id: `stop-${i + 1}`, name: s.name, kind: 'group', parent: 'map', in: t, transform: { x: r1(s.x), y: r1(s.y), scale: inv } },
      shape(`pin-${i + 1}`, 'Pin', circle(u * 0.045), 0, 0, pin, { parent: `stop-${i + 1}`, transform: { scale: keys([[t, 0], [t + 0.3, 1, 'back-out']]) } }), shape(`pin-dot-${i + 1}`, 'Pin middle', circle(u * 0.017), 0, 0, look === 'blue' ? c.pop : inkOn(pin), { parent: `stop-${i + 1}`, transform: { scale: keys([[t, 0], [t + 0.3, 1, 'back-out']]) } }));
    const size = Math.min(u * 0.105, (width * 0.6) / Math.max(1, wide(glyphs, s.name, LINE)));
    nodes.push(...tag(`name-${i + 1}`, glyphs, s.name, 0, -u * 0.115, size, t, c.pop, inkOn(c.pop), { parent: `stop-${i + 1}`, from: 'middle', rotation: i % 2 ? 2.5 : -2.5, out: gone }));
  });
  if (line.trim()) { const z = fit(glyphs, line, width * 0.8, u * 0.075, { ...LINE, lines: 1 }); nodes.push(...tag('line', glyphs, z.content, width * 0.05, height * 0.91, z.size, clamp(cue(line, heard, 0.4), 0.3, D - 0.4), c.pop, inkOn(c.pop), { rotation: -1.5 })); }
  return stage(width, height, sea, arrive, nodes);
}

/** Pictures thrown onto a pile from every side, each with its word. */
export function photoToss({ width, height, glyphs, seconds = 4.5, heard, line, pictures, picturesRatio, tone, look, arrive }) {
  const { u, cx, cy, tall } = frame(width, height); const c = colours(look); const D = seconds; const words = partsOf(line, 6); const list = pictures?.length ? pictures.slice(0, 6) : [null, null, null]; const each = words.length === list.length; const roll = dice(list.length + 5);
  const at = []; list.forEach((_, i) => at.push(Math.max(i ? at[i - 1] + 0.3 : 0.2, (each ? cue(words[i], heard, null) : null) ?? 0.25 + (i * (D - 1.4)) / list.length) - (i ? 0 : 0)));
  const ways = [[-1.1, 0.35, -38], [1.1, -0.3, 34], [0.25, 1.25, 26], [-0.4, -1.25, -30], [1.1, 0.5, 40], [-1.1, -0.4, -36]]; const p = within(picturesRatio || 1.45, width * (tall ? 0.78 : 0.62), height * (tall ? 0.42 : 0.74));
  const nodes = [dots('dots', width, height, u * 0.05, c.quiet, null, {}), { id: 'pile', name: 'Camera', kind: 'group', transform: { x: cx, y: cy, rotation: keys([[0, 3], [D, -4, 'linear']]), scale: keys([[0, 1.08], [D, 0.96, 'linear']]) } }];
  list.forEach((src, i) => {
    const t = Math.max(0, at[i] - 0.22); const [wx, wy, spin] = ways[i % 6]; const x = (roll() - 0.5) * width * (tall ? 0.08 : 0.16); const y = (roll() - 0.5) * height * 0.08 - (each ? height * 0.02 : 0); const lean = (i % 2 ? 1 : -1) * (3 + roll() * 5); const id = `print-${i + 1}`;
    nodes.push({ id, name: `Picture ${i + 1}`, kind: 'group', parent: 'pile', in: t, motionBlur: { shutter: 180, samples: 7 }, transform: { x: keys([[t, wx * width], [t + 0.42, r1(x), LAND_]]), y: keys([[t, wy * height], [t + 0.42, r1(y), LAND_]]), rotation: keys([[t, spin * 1.6], [t + 0.5, r1(lean), LAND_]]), scale: keys([[t, 1.35], [t + 0.42, 1, LAND_]]) } },
      shape(`${id}-card`, 'White edge', rect(p.w + u * 0.036, p.h + u * 0.036), 0, 0, '#FFFFFF', { parent: id, effects: drop(u) }), { ...shape(`${id}-frame`, 'Frame', rect(p.w, p.h), 0, 0, '#C6CCD4', { parent: id }), mask: true }, clean(filled(`${id}-picture`, src, picturesRatio, p.w, p.h, 'middle', { parent: `${id}-frame` })), ...drain(`${id}-grey`, tone, p.w, p.h, `${id}-frame`));
    if (each) { const size = Math.min(u * 0.15, (p.w * 0.8) / wide(glyphs, words[i], LINE)); nodes.push(...tag(`${id}-name`, glyphs, words[i], -p.w / 2 - u * 0.03, p.h / 2 - size * 0.5, size, t + 0.2, i % 2 ? c.ink : c.pop, i % 2 ? c.bg : inkOn(c.pop), { parent: id })); }
  });
  if (!each && line.trim()) { const z = fit(glyphs, line, width * 0.86, u * 0.1, { ...LINE, lines: 1 }); nodes.push(...tag('line', glyphs, z.content, width * 0.055, height * 0.88, z.size, clamp(cue(line, heard, 0.6), 0.3, D - 0.4), c.pop, inkOn(c.pop))); }
  return stage(width, height, c.bg, arrive, nodes);
}

/** The end: a circle of colour closes down until it is the full stop after your line. */
export function fullStop({ width, height, glyphs, seconds = 3.2, line, picture, pictureRatio, look, arrive }) {
  const { u, cx, cy } = frame(width, height); const c = colours(look); const D = seconds; const logo = picture ? within(pictureRatio, width * 0.4, height * 0.38) : null; const said = line.trim().replace(/[.\s]+$/, '');
  const z = fit(glyphs, said || ' ', width * 0.78, u * (logo ? 0.085 : 0.15), LINE); const w = wide(glyphs, z.content, LINE) * z.size; const y = cy + (logo ? logo.h * 0.5 + z.size * 0.55 : 0); const dot = z.size * 0.2; const at = Math.min(0.85, D * 0.35);
  const nodes = [shape('stop', 'Full stop', circle(dot), 0, 0, c.pop, { transform: { x: keys([[0.1, cx], [at, cx + w / 2 + dot * 0.55, 'cubic-in-out']]), y: keys([[0.1, cy], [at, y + z.size * 0.35 - dot * 0.5, 'cubic-in-out']]), scale: keys([[0, (Math.hypot(width, height) * 1.05) / dot], [at, said ? 1 : 0, 'cubic-bezier(0.6, 0, 0.1, 1)'], [at + 0.12, said ? 1.7 : 0, 'cubic-out'], [at + 0.35, said ? 1 : 0, 'cubic-out']]) } })];
  if (logo) nodes.push({ id: 'logo', name: 'Logo', kind: 'media', in: at * 0.55, transform: { x: cx, y: y - z.size * 0.9 - logo.h * 0.5, scale: keys([[at * 0.55, 0.7], [at + 0.1, 1, LAND_]]), opacity: keys([[at * 0.55, 0], [at * 0.55 + 0.2, 1]]) }, media: { source: picture, w: Math.round(logo.w), h: Math.round(logo.h), fit: 'contain' } });
  if (said) nodes.push(set('line', 'Line', LINE, z, cx, y, c.ink, { anim: { start: at * 0.7, gap: 0.07 } }));
  return stage(width, height, c.bg, arrive, nodes);
}

// --- What the gallery offers ------------------------------------------------------------------------

const say = (key, label, value, more = {}) => ({ key, label, type: 'text', value, ...more });
const maybe = (key, label, value = '') => ({ key, label, type: 'text', value, optional: true });
const pic = (key, label, hint) => ({ key, label, type: 'picture', value: '', hint });
const LOOK = (value) => ({ key: 'look', label: 'Colour', type: 'choice', value, columns: 2, options: Object.entries(COLLAGE_COLOURS).map(([id, c]) => [id, c.label]) });
const COMES = { key: 'arrive', label: 'How it takes over', type: 'choice', value: 'cut', columns: 2, options: ARRIVALS };
const FOCUS = { key: 'focus', label: 'Show the picture’s', type: 'choice', value: 'middle', columns: 2, options: [['top', 'Top'], ['upper', 'Upper part'], ['middle', 'Middle'], ['bottom', 'Bottom']] };
const TONE = { key: 'tone', label: 'Picture in', type: 'choice', value: 'colour', options: [['colour', 'Its own colours'], ['grey', 'Black and white']] };

export const COLLAGE_SCENES = {
  throughWord: { label: 'Dive through a word', description: 'Your picture shows inside one big word, then the camera goes through a letter and into it.', duration: 4.5, build: throughWord,
    fields: [say('word', 'The word', 'Hello'), maybe('line', 'Small line (optional)'), pic('picture', 'Picture'), FOCUS, TONE, LOOK('yellow'), COMES] },
  travelMap: { label: 'Travel map', description: 'A line crosses the map from place to place, naming each one as it gets there.', duration: 6, build: travelMap,
    fields: [say('places', 'Places, with a comma between each', 'Lagos, London, New York', { max: 200, check: (v) => { const { known, unknown } = placesIn(v); return unknown.length ? `Not on the map: ${unknown.join(', ')}. Try the nearest big city or the country.` : known.length < 2 ? 'Two places or more make a journey.' : null; } }), maybe('line', 'Small line (optional)'), LOOK('blue'), COMES] },
  turnWords: { label: 'Turning words', description: 'Your sentence is laid out like a path, and the camera turns to read each part of it.', duration: 4.5, build: turnWords,
    fields: [say('line', 'Your sentence', 'Say it like you mean it'), maybe('strong', 'Word to colour (optional)', 'mean'), LOOK('black'), COMES] },
  stackWords: { label: 'Stacking words', description: 'Your sentence builds up like a poster, each line slamming across on its own band of colour.', duration: 4, build: stackWords,
    fields: [say('line', 'Your sentence', 'This changes everything'), maybe('strong', 'Word to colour (optional)', 'everything'), LOOK('white'), COMES] },
  cutPop: { label: 'Cut-out and slamming words', description: 'Someone cut out of their picture jumps at every word that slams in beside them.', duration: 4, build: cutPop,
    fields: [say('line', 'Line', 'Look who is here'), pic('front', 'Cut-out picture', 'Pick a picture, then press "Cut out its background".'), { key: 'crop', label: 'Show', type: 'choice', value: 'full', options: [['full', 'All of them'], ['half', 'Closer']] }, { key: 'side', label: 'Cut-out on the', type: 'choice', value: 'right', options: [['left', 'Left'], ['right', 'Right']] }, LOOK('yellow'), COMES] },
  pointOut: { label: 'Point things out', description: 'The camera jumps to one part of a picture after another and circles it.', duration: 4.5, build: pointOut,
    fields: [say('line', 'What to point at, with a comma between each', 'First this, then this'), pic('picture', 'Picture'), { key: 'spots', label: 'Where each one is', type: 'spots', of: 'line', picture: 'picture', value: [], max: 5 }, LOOK('white'), COMES] },
  countRoll: { label: 'Rolling number', description: 'A huge number rolls up or down and stops where you say.', duration: 4, build: countRoll,
    fields: [say('from', 'Starts at', '0', { max: 9 }), say('to', 'Stops at', '100', { max: 9 }), maybe('line', 'Line (optional)', 'days'), LOOK('blue'), COMES] },
  photoToss: { label: 'Pictures thrown in', description: 'Pictures land on a pile from every side, each with its own word.', duration: 4.5, build: photoToss,
    fields: [say('line', 'A word for each picture, with a comma between', 'One, two, three'), { key: 'pictures', label: 'Pictures, in order', type: 'pictures', value: [], max: 6, hint: 'As many words as pictures puts one word on each.' }, TONE, LOOK('black'), COMES] },
  pictureArrives: { label: 'Picture makes an entrance', description: 'A picture slides together out of strips, or spins in like an old newspaper.', duration: 4, build: pictureArrives,
    fields: [maybe('line', 'Line (optional)', 'And then this happened'), pic('picture', 'Picture'), { key: 'how', label: 'It comes in', type: 'choice', value: 'strips', options: [['strips', 'In strips'], ['spin', 'Spinning']] }, FOCUS, TONE, LOOK('yellow'), COMES] },
  fullStop: { label: 'Full stop', description: 'A circle of colour closes down into the full stop after your last line.', duration: 3.2, build: fullStop,
    fields: [say('line', 'Line', 'The end'), pic('picture', 'Logo (optional)'), LOOK('black'), COMES] }
};
export const COLLAGE_FONT = { font: BIG.font, weight: BIG.weight, fonts: [{ font: BIG.font, weight: BIG.weight, face: 'regular' }, { font: LINE.font, weight: LINE.weight, face: 'bold' }] };
