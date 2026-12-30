/**
 * ON THE TABLE (V2.9.98) — real things lying on a table seen at an angle:
 * paper, handwriting, ink, pins and string. One camera looks down at it and
 * goes from thing to thing.
 *
 * Rules they keep:
 *   - it looks handmade: pen, stamp and paper, no glows and no poster letters;
 *   - the thing being looked at fills the middle of the frame, so its words
 *     stay inside what a phone or a TV leaves clear;
 *   - everything lies flat and the TABLE is tilted, so it shares one
 *     perspective, and is quick to draw (render.js: layFlat).
 *
 * Nearer parts are drawn on top, and lower on a tilted table is nearer. So each
 * thing sits in its own layer at the table's own point, a hair above the last.
 */
import { keys } from './props.js';
import { mixColours } from '../keyframes.js';
import { cue } from './voice.js';
import { fit, shape, rect, circle, sceneOf } from './fullScenes.js';

const TYPED = { font: 'Instrument Sans Narrow', weight: 700, track: -0.01 };
const HAND = { font: 'Kalam', weight: 400, track: -0.01 };
const PEN = '#1D2C55'; const RED = '#C4202A';
const LAND = 'cubic-bezier(0.12, 0.9, 0.24, 1)'; const FALL = 'cubic-bezier(0.5, 0, 0.9, 0.6)'; const TRAVEL = 'cubic-bezier(0.66, 0, 0.16, 1)';
const LENS = 58;
const r1 = (v) => Math.round(v * 10) / 10;
const svg = (d) => ({ type: 'svg', d });
const partsOf = (s, max) => String(s || '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean).slice(0, max);
/** The same "random" every time, so preview and export agree. */
const dice = (i, k = 1) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };

/**
 * A part of a sheet, kept at the sheet's own depth: its offset is put in its
 * anchor, so parts are drawn in the order they are listed, wherever they are.
 */
const flat = (node) => { const { x = 0, y = 0, ...rest } = node.transform || {}; return { ...node, transform: { ...rest, x: 0, y: 0, anchorX: -x, anchorY: -y } }; };

/** Where something that is keyed is at a moment, near enough to know what is in view. */
const at = (prop, t) => {
  const k = prop.k; if (t <= k[0].t) return k[0].v;
  for (let i = 1; i < k.length; i++) if (t <= k[i].t) { const q = (t - k[i - 1].t) / Math.max(1e-6, k[i].t - k[i - 1].t); return k[i - 1].v + (k[i].v - k[i - 1].v) * (q * q * (3 - 2 * q)); }
  return k[k.length - 1].v;
};

/**
 * The table and the camera over it. `path`: { x, y, turn, scale, tilt }, each
 * keyed; the point (x, y) of the table is held in the middle of the frame.
 */
function table(width, height, seconds, path, { surface, surfaceRatio, tableColor, jolt }) {
  const u = Math.min(width, height); const color = /^#[0-9a-f]{6}$/i.test(tableColor || '') ? tableColor : '#2A2F35'; const nodes = []; let n = 0;
  const layer = (id, name, more = {}) => { nodes.push({ id, name, kind: 'group', parent: 'table', ...more, transform: { z: -(n += 1) * u * 0.0005, ...(more.transform || {}) } }); return id; };
  const ground = [];
  if (surface) {
    // Your picture is the table top: laid edge to edge, each turned over from the last so the edges meet, and moved over so the joins fall between things.
    const T = Math.max(width, height) * 1.7; const H = T / Math.max(0.6, Math.min(2, surfaceRatio || 1.5)); const seen = new Map(); const off = width * 0.42;
    for (let t = 0; t <= seconds + 0.01; t += 0.08) {
      const s = at(path.scale, t); const x = at(path.x, t) - off; const y = at(path.y, t); const rx = (width * 0.78) / s; const ry = (height * 1.15) / s;
      for (let i = Math.floor((x - rx) / T + 0.5); i <= Math.floor((x + rx) / T + 0.5); i++) for (let j = Math.floor((y - ry) / H + 0.5); j <= Math.floor((y + ry) / H + 0.5); j++) {
        const id = `${i}|${j}`; const was = seen.get(id); if (was) was.to = t; else seen.set(id, { i, j, from: t, to: t });
      }
    }
    ground.push({ id: 'ground', name: 'Table top', kind: 'group', parent: 'table', transform: { z: u * 0.002 } });
    seen.forEach((g, id) => ground.push({ id: `ground-${id.replace('|', '_')}`, name: 'Table top', kind: 'media', parent: 'ground', in: Math.max(0, g.from - 0.2), out: Math.min(seconds, g.to + 0.2) + 0.01, transform: { x: g.i * T + off, y: g.j * H, scaleX: g.i % 2 ? -1 : 1, scaleY: g.j % 2 ? -1 : 1 }, media: { source: surface, w: r1(T * 1.006), h: r1(H * 1.006), fit: 'cover' } }));
  }
  const back = (prop) => ({ k: prop.k.map((e) => ({ ...e, v: -e.v })) });
  if (surface) ground.push({ id: 'dim', name: 'Table top, dimmed', kind: 'group', parent: 'table', transform: { anchorX: back(path.x), anchorY: back(path.y), z: u * 0.001 } }, shape('dim-face', 'Dimmed', rect(width * 3, height * 3), 0, 0, '#0B0D10', { parent: 'dim', transform: { opacity: 0.24 } }));
  const shade = (id, angle, w, h, x, y, a) => shape(id, 'Edge falls dark', rect(w, h), x, y, { gradient: { type: 'linear', angle, colors: [`#05070A${a}`, '#05070A00'] } }, { transform: { z: -2 } });
  return {
    layer, nodes, u,
    scene: () => sceneOf(width, height, color, [
      { id: 'camera', name: 'Camera', kind: 'camera', camera: { perspective: LENS }, transform: { x: width / 2, y: height / 2 } },
      { id: 'table', name: 'Table', kind: 'group', transform: { x: width / 2, y: jolt ? { k: jolt.k.map((e) => ({ ...e, v: height / 2 + e.v })) } : height / 2, anchorX: path.x, anchorY: path.y, rotation: path.turn, rotateX: path.tilt, scale: path.scale } },
      ...ground, ...nodes,
      shade('dark-top', 90, width + 4, height * 0.46, width / 2, height * 0.23, 'B8'),
      shade('dark-left', 0, width * 0.24, height + 4, width * 0.12, height / 2, '70'),
      shade('dark-right', 180, width * 0.24, height + 4, width * 0.88, height / 2, '70')
    ])
  };
}

/** A soft shadow under a sheet lying at (x, y). */
const under = (id, parent, w, h, u, k = 1) => flat(shape(`${id}-shade`, 'Shadow', rect(w, h, u * 0.01), u * 0.007 * k, u * 0.012 * k, '#000000', { parent, transform: { opacity: 0.5 }, effects: { blur: r1(u * 0.014 * k) } }));

/** Sheets of paper: each its own kind, with what is printed on it. */
const SHEETS = {
  lined: (id, w, h, u) => {
    const gap = u * 0.062; let d = ''; for (let y = -h / 2 + gap * 1.7; y < h / 2 - gap * 0.4; y += gap) d += `M${r1(-w / 2)},${r1(y)} H${r1(w / 2)} `;
    return [paper(id, w, h, u, '#FDFDFB', '#E9EAE7'), ruled(id, d, '#9DB6D3', u * 0.0016), ruled(`${id}-margin`, `M${r1(-w * 0.4)},${r1(-h / 2)} V${r1(h / 2)}`, '#D98A90', u * 0.002)];
  },
  squared: (id, w, h, u) => {
    const gap = u * 0.036; let d = ''; for (let x = -w / 2 + gap; x < w / 2; x += gap) d += `M${r1(x)},${r1(-h / 2)} V${r1(h / 2)} `; for (let y = -h / 2 + gap; y < h / 2; y += gap) d += `M${r1(-w / 2)},${r1(y)} H${r1(w / 2)} `;
    return [paper(id, w, h, u, '#F7F9F8', '#E3E8E6'), ruled(id, d, '#BCD3CB', u * 0.0013)];
  },
  yellow: (id, w, h, u) => {
    const gap = u * 0.062; let d = ''; for (let y = -h / 2 + gap * 1.9; y < h / 2 - gap * 0.3; y += gap) d += `M${r1(-w / 2)},${r1(y)} H${r1(w / 2)} `;
    return [paper(id, w, h, u, '#F6E27A', '#E8CF5C'), ruled(id, d, '#A9B7A0', u * 0.0015), flat(shape(`${id}-top`, 'Top of the pad', rect(w, h * 0.09), 0, -h * 0.455, '#A93A32'))];
  },
  /** Computer paper: pale bands, and the holes that fed it. */
  printout: (id, w, h, u) => {
    const band = u * 0.07; const out = [paper(id, w, h, u, '#FBFCFA', '#E8ECE8')]; let d = ''; let holes = ''; const r = u * 0.0085;
    for (let y = -h / 2; y < h / 2 - 1; y += band * 2) d += `M${r1(-w / 2)},${r1(y)} H${r1(w / 2)} V${r1(Math.min(h / 2, y + band))} H${r1(-w / 2)} Z `;
    for (let y = -h / 2 + band / 2; y < h / 2; y += band * 0.75) [-1, 1].forEach((s) => { const x = s * (w / 2 - u * 0.026); holes += `M${r1(x - r)},${r1(y)} a${r1(r)},${r1(r)} 0 1,0 ${r1(r * 2)},0 a${r1(r)},${r1(r)} 0 1,0 ${r1(-r * 2)},0 Z `; });
    out.push(shape(`${id}-bands`, 'Bands', svg(d), 0, 0, '#D5E8DB'), shape(`${id}-holes`, 'Holes', svg(holes), 0, 0, '#2B3036')); return out;
  }
};
const paper = (id, w, h, u, a, b) => shape(`${id}-paper`, 'Paper', rect(w, h, u * 0.004), 0, 0, { gradient: { type: 'linear', angle: 62, colors: [a, a, b] } });
const ruled = (id, d, color, width) => ({ ...shape(`${id}-lines`, 'Printed lines', svg(d), 0, 0, null), stroke: { color, width: r1(Math.max(0.6, width) * 10) / 10 } });

/** Words on a sheet: (0, y) is their middle. `write` seconds: when the pen starts; null when they are there already. */
function penned(id, face, set, y, color, write, x = 0) {
  return flat({ id, name: 'Words', kind: 'text', transform: { x, y: y + set.size * 0.34 },
    text: { content: set.content, font: face.font, size: set.size, weight: face.weight, color, align: 'center', tracking: face.track, lineHeight: 1.08 },
    ...(write === null ? {} : { textAnim: { in: { style: 'fade', by: 'letter', order: 'start', start: write, each: 0.05, gap: Math.min(0.045, 0.75 / Math.max(1, set.content.length)) } } }) });
}
/** A line drawn by hand, from `t`, over `d` seconds. */
const pen = (id, d, color, width, t, d2 = 0.4) => ({ ...shape(id, 'Pen line', svg(d), 0, 0, null), in: t, stroke: { color, width: r1(width), trimEnd: keys([[t, 0], [t + d2, 1, 'sine-in-out']]) } });
const underlined = (w, y, u) => `M${r1(-w / 2)},${r1(y)} C${r1(-w * 0.2)},${r1(y - u * 0.012)} ${r1(w * 0.15)},${r1(y + u * 0.014)} ${r1(w / 2)},${r1(y - u * 0.006)}`;
const ringed = (w, h) => `M${r1(-w * 0.1)},${r1(-h * 0.54)} C${r1(-w * 0.62)},${r1(-h * 0.5)} ${r1(-w * 0.62)},${r1(h * 0.52)} ${r1(-w * 0.02)},${r1(h * 0.54)} C${r1(w * 0.62)},${r1(h * 0.55)} ${r1(w * 0.6)},${r1(-h * 0.5)} ${r1(-w * 0.2)},${r1(-h * 0.6)}`;

/** A word stamped in ink: down hard, a little crooked, the ink not quite even. */
function stamped(id, glyphs, text, w, max, t, turn, color, seed = 1) {
  const set = fit(glyphs, String(text).toUpperCase(), w * 0.84, max, { ...TYPED, track: 0.03, lines: 1 }); const wide = Math.min(w, (glyphs?.advance(set.content, TYPED.font, 100, TYPED.weight) ?? set.content.length * 50) / 100 * set.size + set.content.length * 0.03 * set.size + set.size * 0.62); const tall = set.size * 1.22;
  let specks = ''; for (let i = 0; i < 70; i++) { const r = set.size * (0.004 + dice(i, seed) ** 3 * 0.016); specks += `M${r1((dice(i, seed + 2) - 0.5) * wide)},${r1((dice(i, seed + 5) - 0.5) * tall)} m${-r.toFixed(2)},0 a${r.toFixed(2)},${r.toFixed(2)} 0 1,0 ${(r * 2).toFixed(2)},0 a${r.toFixed(2)},${r.toFixed(2)} 0 1,0 ${(-r * 2).toFixed(2)},0 Z `; }
  const press = { in: t, transform: { rotation: turn, scale: keys([[t, 1.7], [t + 0.1, 1, FALL]]), opacity: keys([[t, 0.15], [t + 0.09, 0.93, FALL]]) } };
  return {
    w: wide, h: tall,
    nodes: (parent, x, y) => [
      { id, name: 'Stamp', kind: 'group', parent, ...press, transform: { ...press.transform, x, y } },
      { ...shape(`${id}-box`, 'Edge of the stamp', rect(wide, tall, set.size * 0.07), 0, 0, null, { parent: id }), stroke: { color, width: r1(set.size * 0.062) } },
      { id: `${id}-word`, name: 'Stamped word', kind: 'text', parent: id, transform: { y: set.size * 0.355 }, text: { content: set.content, font: TYPED.font, size: set.size, weight: TYPED.weight, color, align: 'center', tracking: 0.03, lineHeight: 1 } },
      shape(`${id}-specks`, 'Ink missed here', svg(specks), 0, 0, '#F4F6F4', { parent: id, transform: { opacity: 0.85 } })
    ]
  };
}

/** A pin with its small shadow, at (x, y). */
const pin = (id, parent, x, y, u) => [
  flat(shape(`${id}-shade`, 'Pin shadow', circle(u * 0.036), x + u * 0.01, y + u * 0.013, '#000000', { parent, transform: { opacity: 0.45 }, effects: { blur: r1(u * 0.006) } })),
  flat(shape(id, 'Pin', circle(u * 0.032), x, y, { gradient: { type: 'radial', cx: 0.36, cy: 0.3, radius: 0.7, colors: ['#FF9C98', '#D9262E', '#8E1219'] } }, { parent }))
];

/**
 * A trail of clues joined by red string. The camera follows the string from one
 * to the next as each is said: a photo is thrown down, words are written, a
 * number is stamped.
 */
export function trail({ width, height, glyphs, seconds, heard, stops, pictures, picturesRatio, surface, surfaceRatio, tableColor }) {
  const u = Math.min(width, height); const tall = height > width * 1.05; const said = partsOf(stops, 12); const list = said.length ? said : ['Here']; const n = list.length;
  // A "+" before a stop asks for the next picture; with none, they are shared out evenly.
  const marked = list.map((s) => /^\+/.test(s)); const names = list.map((s) => s.replace(/^\+\s*/, '')); const pics = pictures?.length ? pictures : []; const has = marked.map(() => '');
  if (marked.some(Boolean)) { let k = 0; marked.forEach((m, i) => { if (m) has[i] = pics[k++] || ''; }); } else pics.slice(0, n).forEach((p, k) => { has[Math.min(n - 1, Math.floor(((k + 0.5) * n) / Math.min(n, pics.length)))] = p; });
  const isPhoto = marked.map((m, i) => m || !!has[i]);
  // When the camera is at each: as it is said, never sooner than it can get there.
  const go = Math.min(0.85, (seconds / n) * 0.45); const times = []; let from = 0;
  names.forEach((s, i) => { const later = (heard || []).filter((h) => h.t >= from - 0.05); const even = (seconds * i) / n; const t = i ? Math.max(times[i - 1] + go + 0.25, cue(s, later, Math.max(even, times[i - 1] + (seconds - times[i - 1]) / (n - i + 1))) - 0.2) : 0; times.push(Math.min(t, seconds - 0.2)); from = Math.max(from, t); });
  const spot = names.map((_, i) => ({ x: (tall ? (i % 2 ? 0.36 : -0.36) : i * 0.86) * width, y: (tall ? i * 0.52 : (i % 2 ? 0.34 : -0.06) + (i % 4 === 2 ? -0.22 : 0)) * height, turn: [-6, 5, -3, 7, 4, -7][i % 6] }));
  const near = names.map((_, i) => (isPhoto[i] ? 1.02 : 1.1) * (tall ? 0.84 : 1)); const k = { x: [], y: [], turn: [], scale: [], tilt: [] };
  names.forEach((_, i) => {
    const t = times[i]; const end = i < n - 1 ? times[i + 1] - go : seconds; const p = spot[i]; const e = i ? TRAVEL : undefined; const look = -p.turn * 0.55;
    if (i) k.scale.push([t - go / 2, Math.min(near[i], near[i - 1]) * 0.8, 'sine-in-out']);
    k.x.push([t, p.x, e]); k.y.push([t, p.y, e]); k.turn.push([t, look, e]); k.scale.push([t, near[i], 'sine-in-out']); k.tilt.push([t, i ? 38 : 50, e]);
    // Never quite still while it looks: closer, and a little round.
    if (end > t + 0.05) { k.x.push([end, p.x + u * 0.012, 'linear']); k.y.push([end, p.y - u * 0.006, 'linear']); k.turn.push([end, look + (i % 2 ? 1.6 : -1.6), 'linear']); k.scale.push([end, near[i] * 1.06, 'linear']); k.tilt.push([end, 33, 'linear']); }
  });
  const path = Object.fromEntries(Object.entries(k).map(([key, list_]) => [key, keys(list_)]));
  const T = table(width, height, seconds, path, { surface, surfaceRatio, tableColor }); const { layer, nodes } = T; const kinds = ['lined', 'yellow', 'squared']; let kind = 0; const pins = [];
  const life = (i) => ({ in: Math.max(0, i ? times[i - 1] - 0.3 : 0), out: (i < n - 1 ? times[Math.min(n - 1, i + 1)] + 0.35 : seconds) + 0.01 });
  names.forEach((text, i) => {
    const p = spot[i]; const id = `clue-${i + 1}`; const t = times[i]; const span = life(i);
    if (i % 2 === 0) { const back = layer(`${id}-loose`, 'Loose page', span); nodes.push({ id: `${id}-page`, name: 'Loose page', kind: 'group', parent: back, transform: { x: p.x + u * 0.3 * (i % 4 ? -1 : 1), y: p.y + u * 0.1, rotation: p.turn * -3.2 } }, under(`${id}-page`, `${id}-page`, u * 0.62, u * 0.8, u), ...SHEETS[kinds[(i / 2 + 1) % 3]](`${id}-page`, u * 0.62, u * 0.8, u).map((q) => ({ ...q, parent: `${id}-page` }))); }
    const own = layer(`${id}-layer`, text, span); let top;
    if (isPhoto[i]) {
      const R = Math.max(0.7, Math.min(1.5, picturesRatio || 1)); const h = Math.min(u * 0.6, (u * 0.72) / R); const w = h * R; const rim = u * 0.026; const foot = text ? u * 0.115 : rim; const H = h + rim + foot; const W = w + rim * 2; const down = Math.max(0.12, t - 0.08); const start = down - 0.36;
      top = -H / 2; const set = text ? fit(glyphs, text, w * 0.96, u * 0.075, { ...HAND, lines: 1 }) : null;
      // First thing seen: it is there already. After that they are thrown down as the camera comes.
      const drop = i > 0; const thrown = drop ? { in: start, motionBlur: { shutter: 160, samples: 6 }, transform: { x: keys([[start, p.x + u * 0.5], [down + 0.2, p.x, LAND]]), y: keys([[start, p.y + u * 0.7], [down + 0.2, p.y, LAND]]), rotation: keys([[start, p.turn + 38], [down + 0.2, p.turn, LAND]]), z: keys([[start, -u * 0.45], [down, 0, FALL]]) } } : { transform: { x: p.x, y: p.y, rotation: p.turn } };
      nodes.push({ id: `${id}-cast`, name: 'Its shadow', kind: 'group', parent: own, ...(drop ? { in: start } : {}), transform: { x: p.x, y: p.y, rotation: p.turn, z: u * 0.0002, ...(drop ? { opacity: keys([[start, 0], [down, 1, FALL]]) } : {}) } }, under(id, `${id}-cast`, W, H, u, 1.2),
        { id, name: `Photo ${i + 1}`, kind: 'group', parent: own, ...thrown },
        shape(`${id}-edge`, 'White edge', rect(W, H, u * 0.004), 0, 0, { gradient: { type: 'linear', angle: 70, colors: ['#FDFDFC', '#ECEDEB'] } }, { parent: id }),
        has[i] ? flat({ id: `${id}-photo`, name: 'Photo', kind: 'media', parent: id, transform: { y: (rim - foot) / 2 }, media: { source: has[i], w: r1(w), h: r1(h), fit: 'cover' } }) : flat(shape(`${id}-photo`, 'Photo (pick one)', rect(w, h), 0, (rim - foot) / 2, { gradient: { type: 'linear', angle: 60, colors: ['#8B949C', '#59626B'] } }, { parent: id })),
        ...(set ? [{ ...penned(`${id}-words`, HAND, set, H / 2 - foot * 0.52, PEN, drop ? t + 0.15 : null), parent: id }] : []));
    } else {
      const digits = /^[\d][\d\s.:%/-]*$/.test(text); const w = u * (digits ? 1.0 : 0.94); const h = u * (digits ? 0.62 : 0.58); top = -h / 2; const sheet = digits ? 'printout' : kinds[kind++ % 3];
      nodes.push({ id, name: `Note ${i + 1}`, kind: 'group', parent: own, transform: { x: p.x, y: p.y, rotation: p.turn } }, under(id, id, w, h, u), ...SHEETS[sheet](id, w, h, u).map((q) => ({ ...q, parent: id })));
      if (digits) nodes.push(...stamped(`${id}-stamp`, glyphs, text, w * 0.72, u * 0.34, i ? t + 0.05 : Math.max(0.1, cue(text, heard, 0.3)), -7, RED, i + 1).nodes(id, 0, u * 0.01));
      else {
        const write = i ? t + 0.02 : cue(text, heard, 0.25); const set = fit(glyphs, text, w * 0.74, u * 0.16, { ...HAND, lines: 3, maxH: h * 0.7 }); const y = u * 0.012; const block = set.size * 1.08 * (set.lines - 1);
        const last = set.content.split('\n').pop(); const lw = Math.min(w * 0.76, ((glyphs?.advance(last, HAND.font, 100, HAND.weight) ?? last.length * 48) / 100) * set.size);
        nodes.push({ ...penned(`${id}-words`, HAND, set, y, PEN, write), parent: id }, { ...pen(`${id}-line`, underlined(lw, y + block / 2 + set.size * 0.52, u), RED, u * 0.0075, write + 0.8), parent: id });
      }
    }
    // The pin holds its top edge.
    const a = (p.turn * Math.PI) / 180; const py = top + u * (isPhoto[i] ? 0.012 : 0.03); pins.push({ x: p.x - Math.sin(a) * py, y: p.y + Math.cos(a) * py, i });
  });
  for (let i = 0; i < n - 1; i++) {
    const [a, b] = [pins[i], pins[i + 1]]; const sag = u * 0.05; const mx = (a.x + b.x) / 2; const my = (a.y + b.y) / 2;
    const own = layer(`string-${i + 1}`, 'String', { in: life(i).in, out: life(i + 1).out }); const t1 = Math.max(0.01, times[i + 1] - go); const draw = keys([[t1, 0], [times[i + 1] + 0.02, 1, TRAVEL]]); const local = `M${r1(a.x - mx)},${r1(a.y - my)} Q0,${r1(sag)} ${r1(b.x - mx)},${r1(b.y - my)}`;
    nodes.push({ ...flat(shape(`string-${i + 1}-shade`, 'String shadow', svg(local), mx + u * 0.006, my + u * 0.012, null, { parent: own, in: t1, transform: { opacity: 0.4 } })), stroke: { color: '#000000', width: r1(u * 0.007), trimEnd: draw } }, { ...flat(shape(`string-${i + 1}-red`, 'Red string', svg(local), mx, my, null, { parent: own, in: t1 })), stroke: { color: '#D3222C', width: r1(u * 0.0062), trimEnd: draw } });
  }
  pins.forEach((p) => { const own = layer(`pin-${p.i + 1}-layer`, 'Pin', { ...life(p.i), ...(isPhoto[p.i] && p.i ? { in: times[p.i] } : {}) }); nodes.push(...pin(`pin-${p.i + 1}`, own, p.x, p.y, u)); });
  return T.scene();
}

/** A page is stamped: one word, or several, each as it is said. The table jumps under each. */
export function stampIt({ width, height, glyphs, seconds, heard, words, ink, surface, surfaceRatio, tableColor }) {
  const u = Math.min(width, height); const tall = height > width * 1.05; const list = partsOf(words, 7); const n = Math.max(1, list.length); const color = /^#[0-9a-f]{6}$/i.test(ink || '') ? ink : RED;
  const w = tall ? u * 0.92 : u * 1.42; const h = tall ? u * 1.3 : u * 0.86; const times = []; const step = Math.min(0.62, (seconds * 0.72) / n); let from = 0;
  list.forEach((s, i) => { const t = cue(s, (heard || []).filter((x) => x.t >= from), i ? times[i - 1] + step : Math.min(0.3, seconds * 0.15)); times.push(Math.max(i ? times[i - 1] + 0.18 : 0.05, t)); from = times[i] + 0.1; });
  const SPOT = n === 1 ? [[0, 0.02, -8]] : n === 2 ? [[-0.12, -0.2, -6], [0.12, 0.2, 4]] : n === 3 ? [[-0.22, -0.26, -8], [0.2, -0.02, 6], [-0.12, 0.27, -4]] : [[-0.24, -0.28, -9], [0.23, -0.24, 6], [-0.02, 0.02, -3], [-0.24, 0.29, 8], [0.24, 0.27, -11], [-0.3, 0, 12], [0.32, 0.03, -5]];
  const size = n === 1 ? [0.66, 0.36] : n === 2 ? [0.66, 0.28] : n === 3 ? [0.5, 0.22] : [0.42, 0.17];
  const hits = times.flatMap((t) => [[t + 0.09, 0], [t + 0.13, u * 0.011, 'linear'], [t + 0.3, 0, 'sine-in-out']]).filter((e, i, all) => !i || e[0] > all[i - 1][0]);
  const path = { x: keys([[0, u * -0.02], [seconds, u * 0.02, 'linear']]), y: keys([[0, u * 0.02], [seconds, 0, 'linear']]), turn: keys([[0, 5], [seconds, 1.5, 'linear']]), tilt: keys([[0, 44], [seconds, 34, 'sine-in-out']]), scale: keys([[0, tall ? 0.82 : 1], [seconds, tall ? 0.88 : 1.1, 'linear']]) };
  const T = table(width, height, seconds, path, { surface, surfaceRatio, tableColor, jolt: keys([[0, 0], ...hits.filter((e) => e[0] > 0)]) }); const { layer, nodes } = T;
  const loose = layer('loose-layer', 'Page underneath'); nodes.push({ id: 'loose', name: 'Page underneath', kind: 'group', parent: loose, transform: { x: w * 0.12, y: -h * 0.05, rotation: 9 } }, under('loose', 'loose', w * 0.9, h, u), ...SHEETS.lined('loose', w * 0.9, h, u).map((q) => ({ ...q, parent: 'loose' })));
  const own = layer('page-layer', 'Page'); nodes.push({ id: 'page', name: 'Page', kind: 'group', parent: own, transform: { rotation: -3 } }, under('page', 'page', w, h, u), ...SHEETS.printout('page', w, h, u).map((q) => ({ ...q, parent: 'page' })));
  list.forEach((s, i) => { const [x, y, turn] = SPOT[i % SPOT.length]; const mine = layer(`stamp-${i + 1}-layer`, s, { transform: {} }); nodes.push(...stamped(`stamp-${i + 1}`, glyphs, s, w * (tall && n > 3 ? Math.max(0.42, size[0]) : size[0]), u * size[1], Math.max(0.02, times[i]), turn, color, i + 1).nodes(mine, x * w, y * h)); });
  return T.scene();
}

/** A desk covered in small things to do. They are swept off, and the one that matters is left and ringed. */
export function clearDesk({ width, height, glyphs, seconds, heard, line, others, surface, surfaceRatio, tableColor }) {
  const u = Math.min(width, height); const tall = height > width * 1.05; const small = partsOf(others, 16); const list = small.length ? small : ['small job']; const count = tall ? 20 : 24; const across = tall ? 4 : 6; const rows = Math.ceil(count / across);
  const go = Math.min(seconds * 0.45, cue(list[0], heard, Math.min(0.6, seconds * 0.22)) + 0.3); const ring = Math.max(go + 0.6, cue(line, (heard || []).filter((h) => h.t > go), go + 0.7) + 0.15);
  const path = { x: keys([[0, 0], [seconds, 0]]), y: keys([[0, u * 0.03], [seconds, 0, 'sine-in-out']]), turn: keys([[0, -4], [seconds, 2, 'sine-in-out']]), tilt: keys([[0, 46], [go, 44, 'linear'], [seconds, 34, 'sine-in-out']]), scale: keys([[0, 0.96], [go + 0.1, 0.98, 'linear'], [Math.min(seconds, go + 1.2), tall ? 0.86 : 1.12, TRAVEL], [Math.max(go + 1.3, seconds), tall ? 0.89 : 1.17, 'linear']]) };
  const T = table(width, height, seconds, path, { surface, surfaceRatio, tableColor }); const { layer, nodes } = T;
  const w = u * (tall ? 0.9 : 1.04); const h = u * 0.62; const own = layer('kept-layer', 'What is left'); const set = fit(glyphs, line, w * 0.7, u * 0.16, { ...HAND, lines: 3, maxH: h * 0.62 });
  nodes.push({ id: 'kept', name: 'What is left', kind: 'group', parent: own, transform: { rotation: 3 } }, under('kept', 'kept', w, h, u), ...SHEETS.lined('kept', w, h, u).map((q) => ({ ...q, parent: 'kept' })), { ...penned('kept-words', HAND, set, u * 0.012, PEN, null), parent: 'kept' }, { ...pen('kept-ring', ringed(Math.min(w * 0.97, Math.max(...set.content.split('\n').map((l) => ((glyphs?.advance(l, HAND.font, 100, HAND.weight) ?? l.length * 48) / 100) * set.size)) * 1.36), Math.min(h * 0.88, set.size * 1.08 * set.lines + u * 0.13)), RED, u * 0.0085, ring, 0.5), parent: 'kept' });
  const colours = ['#F6E27A', '#FBFBF9', '#A9D3E8', '#F6E27A', '#F3B7BE', '#FBFBF9', '#BFE0B4'];
  for (let i = 0; i < count; i++) {
    const q = i % across; const r = Math.floor(i / across); const s = u * (0.27 + dice(i, 3) * 0.05); const x = ((q + 0.5) / across - 0.5) * width * 1.16 + (dice(i, 4) - 0.5) * u * 0.1; const y = ((r + 0.5) / rows - 0.5) * height * 1.36 + (dice(i, 6) - 0.5) * u * 0.1; const turn = (dice(i, 8) - 0.5) * 34;
    // An arm goes across from the left: what is nearest to it goes first.
    const t = go + ((x + width * 0.6) / (width * 1.2)) * 0.34 + dice(i, 9) * 0.04; const end = t + 0.55; const id = `small-${i + 1}`; const text = list[i % list.length]; const mine = layer(`${id}-layer`, text, { out: end + 0.01 }); const c = colours[i % colours.length]; const words = fit(glyphs, text, s * 0.8, s * 0.26, { ...HAND, lines: 2 });
    nodes.push({ id, name: text, kind: 'group', parent: mine, motionBlur: { shutter: 170, samples: 6 }, transform: { x: keys([[t, x], [end, x + width * 1.7, 'cubic-bezier(0.45, 0, 0.75, 0.6)']]), y: keys([[t, y], [end, y - height * (0.05 + dice(i, 11) * 0.3), 'sine-in']]), rotation: keys([[t, turn], [end, turn + 60 + dice(i, 12) * 160, 'sine-in']]) } },
      under(id, id, s, s, u, 0.8), shape(`${id}-paper`, 'Note', rect(s, s, u * 0.003), 0, 0, { gradient: { type: 'linear', angle: 80, colors: [mixColours(c, '#FFFFFF', 0.12), c, mixColours(c, '#000000', 0.07)] } }, { parent: id }), { ...penned(`${id}-words`, HAND, words, 0, PEN, null), parent: id });
  }
  return T.scene();
}

const say = (key, label, value, max) => ({ key, label, type: 'text', value, ...(max ? { max } : {}) });
const TOP = [{ key: 'surface', label: 'Table top (optional)', type: 'picture', value: '', hint: 'Any picture: a map, wood, a photo. It covers the whole table.' }, { key: 'tableColor', label: 'Table colour', type: 'colour', value: '#2A2F35' }];

export const TABLE_SCENES = {
  trail: { label: 'Follow the string', description: 'The camera follows red string over a table, clue to clue.', duration: 9, build: trail,
    fields: [say('stops', 'The clues, with commas', '1202, Nobody knew what it meant, One man had a list, It was all there', 400), { key: 'pictures', label: 'Photos, in order', type: 'pictures', value: [], max: 12, hint: 'Put + before a clue to give it the next photo. A clue that is only a number is stamped.' }, ...TOP] },
  stampIt: { label: 'Stamped', description: 'Words are stamped in ink on a page.', duration: 3, build: stampIt,
    fields: [say('words', 'The words, with commas', 'Approved', 120), { key: 'ink', label: 'Ink', type: 'colour', value: RED }, ...TOP] },
  clearDesk: { label: 'Clear the desk', description: 'Small notes are swept away and one is left.', duration: 4, build: clearDesk,
    fields: [say('line', 'The one that is left', 'The one that matters'), say('others', 'The small ones, with commas', 'emails, small jobs, later, maybe, another call', 200), ...TOP] }
};
export const TABLE_SCENE_FONT = { font: HAND.font, weight: HAND.weight, fonts: [{ font: TYPED.font, weight: 700, face: 'bold' }, { font: HAND.font, weight: 400, face: 'regular' }] };
