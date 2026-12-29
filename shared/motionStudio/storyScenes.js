/**
 * STORY SCENES (V2.9.87) — the moments documentary-style edits are told with:
 * a date and a photo on a desk, a headline being highlighted, a step into a
 * picture, words floating in the dark, a word on torn paper, the video on an
 * old TV (docs/reference-edits.md, "Story edits").
 *
 * What they share is what makes them feel filmed: things sit at different
 * depths and move by different amounts, paper has torn edges and shadows,
 * light falls across the desk, the edges are darker, and dust flickers past.
 * All of it is ordinary parts (shapes, gradients, blurs, blends), so a scene
 * opened as parts has nothing locked in it. Everything random is seeded: the
 * same words always give the same scene, in the preview and the export.
 */
import { keys } from './props.js';
import { mixColours } from '../keyframes.js';
import { fit, widthOf, shape, rect, circle, linear, light, cover, sceneOf, frame, inkOn, say_, col, OUT } from './fullScenes.js';

const SERIF = { font: 'PP Editorial New', weight: 700, track: -0.02 };
const TALL = { font: 'Anton', weight: 400, track: 0 };
/** Every face these scenes are set in: loaded before they are laid out or drawn. */
const FONTS = [{ font: SERIF.font, weight: SERIF.weight, face: 'italic' }, { font: SERIF.font, weight: SERIF.weight, face: 'bold' }, { font: TALL.font, weight: TALL.weight, face: 'regular' }];
const r1 = (v) => Math.round(v * 10) / 10;

/** Numbers that look random and never change. */
function dice(seed) {
  let a = seed * 0x9E3779B1 >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// --- Parts these scenes are made of ---------------------------------------------------------

/** Words in one of the faces above, their middle at (x, y). */
const set = (id, name, face, italic, t, x, y, color, { anim, transform = {}, ...rest } = {}) => ({
  id, name, kind: 'text', ...rest,
  transform: { x, y: y + t.size * 0.35, ...transform },
  text: { content: t.content, font: face.font, size: t.size, weight: face.weight, italic, color, align: 'center', tracking: face.track, lineHeight: 1.08 },
  ...(anim ? { textAnim: { in: { style: 'rise', by: 'word', order: 'start', each: 0.5, gap: 0.1, ...anim } } } : {})
});
const shadow = (u, k = 1) => ({ shadowColor: '#000000', shadowOpacity: 0.45, shadowBlur: Math.round(u * 0.035 * k), shadowX: Math.round(u * 0.008 * k), shadowY: Math.round(u * 0.022 * k) });

/** A sheet's outline torn by hand: long slow wobble, short sharp bites. `sides` that are torn: 'trbl'. */
export function torn(w, h, rough, seed, sides = 'trbl') {
  const roll = dice(seed); const pts = [];
  const edge = (x0, y0, x1, y1, nx, ny, on) => {
    const n = on ? Math.max(6, Math.round(Math.hypot(x1 - x0, y1 - y0) / (rough * 1.5))) : 1;
    let slow = 0;
    for (let i = 0; i < n; i++) {
      slow = slow * 0.7 + (roll() - 0.5) * rough;
      const off = on && i > 0 ? slow + (roll() - 0.5) * rough * 0.8 : 0;
      const at = (i + (on && i > 0 ? (roll() - 0.5) * 0.6 : 0)) / n;
      pts.push([x0 + (x1 - x0) * at + nx * off, y0 + (y1 - y0) * at + ny * off]);
    }
  };
  const [a, b] = [w / 2, h / 2];
  edge(-a, -b, a, -b, 0, 1, sides.includes('t')); edge(a, -b, a, b, 1, 0, sides.includes('r'));
  edge(a, b, -a, b, 0, 1, sides.includes('b')); edge(-a, b, -a, -b, 1, 0, sides.includes('l'));
  return { type: 'svg', d: `M${pts.map(([x, y]) => `${r1(x)},${r1(y)}`).join(' L')} Z` };
}

/** Torn paper: the pale fibre that shows at a tear, and the sheet itself. The group carries the shadow. */
function paper(id, name, w, h, color, u, seed, { transform = {}, sides, ...rest } = {}) {
  const rough = u * 0.012;
  const pale = mixColours(color, '#FFFFFF', 0.55);
  return [
    { id, name, kind: 'group', ...rest, transform },
    shape(`${id}-edge`, 'Torn edge', torn(w + rough * 1.5, h + rough * 1.5, rough, seed, sides), 0, 0, pale, { parent: id, effects: shadow(u) }),
    shape(`${id}-sheet`, 'Paper', torn(w, h, rough, seed + 7, sides), 0, 0, linear(70, mixColours(color, '#FFFFFF', 0.1), color, mixColours(color, '#3A2A12', 0.12)), { parent: id })
  ];
}

const linesPath = (w, h, step) => {
  const out = [];
  for (let x = -Math.floor(w / 2 / step) * step; x <= w / 2; x += step) out.push(`M${r1(x)},${r1(-h / 2)} V${r1(h / 2)}`);
  for (let y = -Math.floor(h / 2 / step) * step; y <= h / 2; y += step) out.push(`M${r1(-w / 2)},${r1(y)} H${r1(w / 2)}`);
  return out.join(' ');
};
const specks = (w, h, count, size, seed) => {
  const roll = dice(seed); const out = [];
  for (let i = 0; i < count; i++) {
    const x = (roll() - 0.5) * w; const y = (roll() - 0.5) * h; const s = size * (0.4 + roll());
    out.push(`M${r1(x)},${r1(y)} l${r1(s)},${r1(s * (roll() - 0.3))} l${r1(-s * 0.5)},${r1(s * 0.9)} Z`);
  }
  return out.join(' ');
};
const svg = (d) => ({ type: 'svg', d });

/** The surface everything lies on, bigger than the frame so it can turn and shrink. Middle at (0, 0), inside `parent`. */
function desk(width, height, color, kind, parent) {
  const w = width * 1.7; const h = height * 1.5; const u = Math.min(width, height);
  const dark = mixColours(color, '#000000', 0.28); const pale = mixColours(color, '#FFFFFF', 0.16);
  const ink = mixColours(color, inkOn(color), 0.3);
  const nodes = [shape('desk', 'Desk', rect(w, h), 0, 0, { gradient: { type: 'radial', cx: 0.42, cy: 0.36, radius: 0.72, colors: [pale, color, dark] } }, { parent })];
  if (kind === 'grid') nodes.push({ ...shape('desk-lines', 'Grid lines', svg(linesPath(w, h, u * 0.075)), 0, 0, null, { parent, transform: { opacity: 0.34 } }), stroke: { color: ink, width: Math.max(1, u * 0.0016) } });
  if (kind === 'wood') {
    const roll = dice(11); const plank = u * 0.3; const grain = [];
    for (let y = -h / 2; y < h / 2; y += plank / 9) { const a = (roll() - 0.5) * plank * 0.1; grain.push(`M${r1(-w / 2)},${r1(y)} C${r1(-w / 6)},${r1(y + a)} ${r1(w / 6)},${r1(y - a)} ${r1(w / 2)},${r1(y + a / 2)}`); }
    const gaps = []; for (let y = -h / 2; y < h / 2; y += plank) gaps.push(`M${r1(-w / 2)},${r1(y)} H${r1(w / 2)}`);
    nodes.push({ ...shape('desk-grain', 'Wood grain', svg(grain.join(' ')), 0, 0, null, { parent, transform: { opacity: 0.35 } }), stroke: { color: dark, width: u * 0.003 } },
      { ...shape('desk-gaps', 'Planks', svg(gaps.join(' ')), 0, 0, null, { parent, transform: { opacity: 0.8 } }), stroke: { color: mixColours(color, '#000000', 0.55), width: u * 0.005 } });
  }
  nodes.push(shape('desk-specks', 'Specks', svg(specks(w, h, 160, u * 0.005, 5)), 0, 0, ink, { parent, transform: { opacity: 0.4 } }));
  return nodes;
}
const DESKS = [['plain', 'Plain'], ['grid', 'Grid'], ['wood', 'Wood']];

/** Sun through a window: soft bars of light that slide slowly across everything. */
function windowLight(width, height, seconds) {
  const D = Math.max(width, height);
  return [
    { id: 'sun', name: 'Window light', kind: 'group', blend: 'soft-light', effects: { blur: Math.round(D * 0.014) }, transform: { x: keys([[0, width * 0.34], [seconds, width * 0.58, 'linear']]), y: height / 2, rotation: 58, opacity: 0.75 } },
    ...[-0.3, 0, 0.3].map((at, i) => shape(`sun-${i + 1}`, `Light ${i + 1}`, rect(D * 0.17, D * 1.9), D * at, 0, '#FFF1CF', { parent: 'sun', blend: 'soft-light' }))
  ];
}

/** Over everything: darker edges, and the specks old film leaves behind. */
function film(width, height, seconds, { dark = 0.62 } = {}) {
  const u = Math.min(width, height); const nodes = [
    shape('edges', 'Dark edges', cover(width, height), width / 2, height / 2, { gradient: { type: 'radial', cx: 0.5, cy: 0.5, radius: 0.72, colors: ['#FFFFFF', '#FFFFFF', '#D2D2D2', mixColours('#FFFFFF', '#000000', dark)] } }, { blend: 'multiply' })
  ];
  for (let i = 0; i * 0.42 < seconds; i++) {
    const at = 0.2 + i * 0.42;
    nodes.push(shape(`dust-${i + 1}`, `Dust ${i + 1}`, svg(specks(width, height, 5, u * 0.008, 40 + i)), width / 2, height / 2, '#FFFFFF', { in: at, out: at + 0.1, transform: { opacity: 0.55 } }));
  }
  return nodes;
}

/** The whole set, coming to rest as if a camera had just swung onto it, then never quite still. */
const stage = (id, cx, cy, seconds, { from = 1.35, turn = 7, settle = 0.7, drift = 1.05, lean = -1.2, blur = 16, name = 'Camera move' } = {}) => ({
  id, name, kind: 'group',
  transform: {
    x: cx, y: cy,
    scale: keys([[0, from], [settle, 1, OUT], [seconds, drift, 'linear']]),
    rotation: keys([[0, turn], [settle, 0, OUT], [seconds, lean, 'linear']])
  },
  effects: { blur: keys([[0, blur], [settle * 0.7, 0, 'cubic-out']]) }
});

/** A picture, or something standing in for it until one is picked. */
function photo(id, source, w, h, parent, rest = {}) {
  if (source) return [{ id, name: 'Picture', kind: 'media', parent, ...rest, transform: { ...(rest.transform || {}) }, media: { source, w: Math.round(w), h: Math.round(h), fit: 'cover' } }];
  const { transform = {}, ...more } = rest; const s = Math.min(w, h);
  return [
    { ...shape(id, 'Picture (pick one)', rect(w, h), transform.x || 0, transform.y || 0, linear(80, '#C9CDD3', '#8B929C', '#565D68'), { parent, ...more }), mask: true },
    shape(`${id}-body`, 'Shoulders', circle(s * 0.95), 0, h / 2 + s * 0.12, '#30353E', { parent: id }),
    shape(`${id}-head`, 'Head', circle(s * 0.36), 0, h / 2 - s * 0.52, '#3B414B', { parent: id })
  ];
}
/** A picture's shape, kept to something a print could be. */
const printRatio = (source, ratio, lo = 0.75, hi = 1.35) => (source && ratio > 0 ? Math.max(lo, Math.min(hi, ratio)) : 0.86);

// --- The scenes -----------------------------------------------------------------------------

/** A date on a desk, then a photo with a name lands on it. */
export function photoDesk({ width, height, glyphs, date, name, picture, pictureRatio, color, surface, deskColor }) {
  const { u, cx, cy, tall } = frame(width, height); const total = 5;
  const d = fit(glyphs, date, width * (tall ? 0.72 : 0.4), u * 0.24, TALL);
  const ratio = printRatio(picture, pictureRatio);
  const side = u * 0.045; const maxH = height * (tall ? 0.44 : 0.62);
  const h = Math.min(maxH, (width * 0.62) / ratio); const w = h * ratio;
  const n = fit(glyphs, name, w, u * 0.075, { ...TALL, lines: 1 });
  const foot = Math.max(side * 1.6, n.size * 1.55);
  const card = { w: w + side * 2, h: h + side + foot }; const at = 1.35;
  // On a tall frame the date looks out over the photo; on a wide one it steps to its left.
  const [dx, dy, px] = tall ? [0, -card.h * 0.5, 0] : [-width * 0.21, 0, width * 0.2];
  return sceneOf(width, height, deskColor, [
    stage('stage', cx, cy, total),
    ...desk(width, height, deskColor, surface, 'stage'),
    set('date', 'Date', TALL, false, d, 0, 0, color, { parent: 'stage', anim: { by: 'letter', start: 0.25, gap: 0.05 }, transform: { x: keys([[at, 0], [at + 0.6, dx, OUT]]), y: keys([[at, d.size * 0.35], [at + 0.6, d.size * 0.35 + dy, OUT]]) }, effects: { shadowOpacity: 0.3, shadowBlur: Math.round(u * 0.015), shadowY: Math.round(u * 0.008) } }),
    { id: 'print', name: 'Photo', kind: 'group', parent: 'stage', in: at, motionBlur: { shutter: 200, samples: 8 }, transform: {
      x: keys([[at, width * 0.75], [at + 0.6, px, OUT]]), y: keys([[at, height * 0.6], [at + 0.6, tall ? d.size * 0.35 : 0, OUT]]),
      rotation: keys([[at, 42], [at + 0.75, -4, 'back-out'], [total, -2, 'linear']])
    } },
    shape('print-card', 'White border', rect(card.w, card.h, u * 0.008), 0, 0, linear(70, '#FFFFFF', '#F1EFEA'), { parent: 'print', effects: shadow(u, 1.3) }),
    ...photo('picture', picture, w, h, 'print', { transform: { y: (side - foot) / 2 } }),
    set('name', 'Name', TALL, false, n, 0, card.h / 2 - foot / 2, '#141416', { parent: 'print' }),
    ...windowLight(width, height, total), ...film(width, height, total)
  ]);
}

/** A newspaper lands on the table and its headline is highlighted, line after line. */
export function newsHeadline({ width, height, glyphs, paper: title, headline, picture, highlight, deskColor }) {
  const { u, cx, cy, tall } = frame(width, height); const total = 5;
  const W = Math.min(width * (tall ? 0.78 : 0.5), height * 0.6); const H = W * 1.36; const pad = W * 0.07; const inner = W - pad * 2;
  const top = -H / 2; const ink = '#1B1814'; const sheet = '#EBDDBE';
  const m = fit(glyphs, title, inner, W * 0.1, { ...SERIF, lines: 1 });
  const t = fit(glyphs, headline, inner * 0.97, W * 0.135, { ...SERIF, lines: 4, maxH: H * 0.27 });
  const step = t.size * 1.14; let y = top + pad + m.size * 0.6;
  const nodes = [];
  const rule = (id, at, thick) => nodes.push(shape(id, 'Rule', rect(inner, Math.max(1, thick)), 0, at, ink, { parent: 'page', transform: { opacity: 0.7 } }));
  nodes.push(set('masthead', 'Paper name', SERIF, false, m, 0, y, ink, { parent: 'page' }));
  y += m.size * 0.75; rule('rule-1', y, W * 0.004); rule('rule-2', y + W * 0.012, W * 0.002);
  y += W * 0.035 + step / 2;
  // The pen: it starts once the page is still, each line taking as long as it is wide.
  let at = 1; const said = t.content.split('\n');
  said.forEach((line, i) => {
    const lw = widthOf(glyphs, line, SERIF.track, SERIF.font, SERIF.weight) * t.size * 1.03 + t.size * 0.3; const long = 0.25 + (lw / inner) * 0.5;
    const ly = y + i * step;
    nodes.push(shape(`mark-${i + 1}`, `Highlight ${i + 1}`, torn(lw, step * 0.92, t.size * 0.045, 60 + i, 'rl'), 0, ly, highlight, { parent: 'page', transform: { x: -lw / 2, anchorX: -lw / 2, scaleX: keys([[at, 0], [at + long, 1, 'sine-in-out']]), rotation: i % 2 ? 0.5 : -0.4 } }),
      set(`headline-${i + 1}`, `Headline ${i + 1}`, SERIF, false, { content: line, size: t.size }, 0, ly, ink, { parent: 'page' }));
    at += long + 0.08;
  });
  y += (said.length - 0.5) * step + W * 0.03;
  const roll = dice(23);
  const bars = (id, x, from, to, w) => {
    const d = [];
    for (let v = from; v < to - W * 0.01; v += W * 0.026) d.push(`M${r1(x)},${r1(v)} H${r1(x + w * (roll() > 0.82 ? 0.35 + roll() * 0.4 : 0.97))}`);
    if (d.length) nodes.push({ ...shape(id, 'Small print', svg(d.join(' ')), 0, 0, null, { parent: 'page', transform: { opacity: 0.42 } }), stroke: { color: ink, width: W * 0.008, cap: 'butt' } });
  };
  const end = H / 2 - pad; const pw = inner * 0.62; const ph = Math.min(pw * 0.78, (end - y) * 0.66);
  if (ph > W * 0.12) {
    // Printed in ink: its light and dark only, on the colour of the paper.
    nodes.push(...photo('picture', picture, pw, ph, 'page', { transform: { x: -inner / 2 + pw / 2, y: y + ph / 2 }, ...(picture ? { blend: 'luminosity' } : {}) }));
    bars('print-1', -inner / 2 + pw + inner * 0.05, y + W * 0.01, end, inner * 0.33); bars('print-2', -inner / 2, y + ph + W * 0.035, end, pw * 0.47); bars('print-3', -inner / 2 + pw * 0.52, y + ph + W * 0.035, end, pw * 0.47);
  }
  return sceneOf(width, height, deskColor, [
    stage('stage', cx, cy, total, { from: 1.12, turn: 3, settle: 0.6, drift: 1.1, lean: 1.5 }),
    ...desk(width, height, deskColor, 'plain', 'stage'),
    { id: 'page', name: 'Newspaper', kind: 'group', parent: 'stage', motionBlur: { shutter: 200, samples: 8 }, transform: {
      x: keys([[0.1, width * 0.9], [0.75, 0, OUT]]), y: keys([[0.1, height * 0.5], [0.75, 0, OUT]]), rotation: keys([[0.1, 38], [0.85, -3, 'back-out']]) } },
    ...[2, 1].map((i) => shape(`page-under-${i}`, 'Page underneath', torn(W, H, W * 0.006, 70 + i), W * 0.012 * i, W * 0.01 * i, mixColours(sheet, '#5A4320', 0.1 * i), { parent: 'page', effects: i === 2 ? shadow(u, 1.4) : undefined, transform: { rotation: i * 0.9 } })),
    shape('page-sheet', 'Front page', torn(W, H, W * 0.006, 73), 0, 0, linear(70, '#F6ECD3', sheet, '#D9C59B'), { parent: 'page' }),
    ...nodes, ...film(width, height, total)
  ]);
}

/** A picture with room in it: the front stands off the back, words between them, and the camera goes in. */
export function intoPicture({ width, height, glyphs, line, word, back, backRatio, front, frontRatio, ending, color }) {
  const { u, cx, cy, tall } = frame(width, height); const total = 5;
  const w = fit(glyphs, word, width * 0.78, u * 0.36, { ...TALL, maxH: height * 0.3 }); const l = fit(glyphs, line, width * 0.8, Math.min(u * 0.09, w.size * 0.6), { ...SERIF, lines: 2 });
  const wy = height * (tall ? 0.27 : 0.32); const grey = 3; const nodes = [];
  // The far picture: over the edges by enough for the camera to move.
  const R = back && backRatio > 0 ? backRatio : width / height;
  const bh = Math.max(height, width / R) * 1.12; const bw = bh * R;
  const far = { x: cx, y: cy, scale: keys([[0, 1.22], [0.9, 1.04, OUT], [total, 1.12, 'linear']]) };
  const focus = { blur: keys([[0, 20], [0.7, 0, 'cubic-out'], [1.1, 0], [1.7, Math.round(u * 0.006), 'sine-in-out']]) };
  if (back) nodes.push({ id: 'back', name: 'Back picture', kind: 'media', transform: far, effects: focus, media: { source: back, w: Math.round(bw), h: Math.round(bh), fit: 'cover' } });
  else {
    const [a, b] = [width * 1.3, height * 1.3];
    nodes.push({ id: 'back', name: 'Back (pick a picture)', kind: 'group', transform: far },
      shape('sky', 'Sky', rect(a, b), 0, 0, linear(90, '#1C3F7C', '#4F86C6', '#F3B98A', '#E57F5B'), { parent: 'back' }),
      shape('sun', 'Sun', circle(u * 0.9), width * 0.2, height * 0.08, light('#FFE9BF'), { parent: 'back' }),
      shape('hills', 'Hills', svg(`M${-a / 2},${b * 0.16} C${-a * 0.3},${b * 0.02} ${-a * 0.15},${b * 0.2} 0,${b * 0.1} C${a * 0.16},${b * 0.01} ${a * 0.3},${b * 0.19} ${a / 2},${b * 0.06} V${b / 2} H${-a / 2} Z`), 0, 0, linear(90, '#5A4A78', '#2B2A4C'), { parent: 'back' }));
  }
  if (ending === 'grey') nodes.push(shape('grey', 'Colour drains away', cover(width, height), cx, cy, '#6E6E6E', { blend: 'saturation', transform: { opacity: keys([[grey, 0], [grey + 0.35, 1, 'cubic-out']]) } }),
    shape('dim', 'Back goes darker', cover(width, height), cx, cy, '#000000', { transform: { opacity: keys([[grey, 0], [grey + 0.35, 0.35, 'cubic-out']]) } }));
  const lh = l.size * l.lines * 1.05;
  nodes.push({ id: 'words', name: 'Words', kind: 'group', transform: { x: cx, y: keys([[0.6, wy + height * 0.05], [1.4, wy, OUT]]), scale: keys([[0.6, 1.1], [1.4, 1, OUT], [total, 1.13, 'linear']]) } },
    set('line', 'Line', SERIF, true, l, 0, -w.size * w.lines * 0.54 - lh * 0.55, color, { parent: 'words', anim: { start: 0.55, gap: 0.09 }, effects: { shadowOpacity: 0.45, shadowBlur: Math.round(u * 0.02), shadowY: Math.round(u * 0.006) } }),
    set('word', 'Word', TALL, false, w, 0, 0, color, { parent: 'words', anim: { by: 'letter', start: 0.85, gap: 0.045 }, effects: { shadowOpacity: 0.45, shadowBlur: Math.round(u * 0.03), shadowY: Math.round(u * 0.01) } }));
  // The front: nearer, so it moves the most.
  const near = (h) => ({ x: keys([[0, cx + width * 0.16], [1, cx, OUT], [total, cx - width * 0.02, 'linear']]), y: keys([[0, height + h * 0.35], [1, height + u * 0.02, OUT]]), scale: keys([[0, 1.4], [1, 1, OUT], [total, 1.24, 'linear']]) });
  const soft = { ...shadow(u, 2), shadowOpacity: 0.35, blur: keys([[0, 26], [0.9, 0, 'cubic-out']]) };
  if (front) {
    const fr = frontRatio > 0 ? frontRatio : 1; const h = Math.min(height * (tall ? 0.62 : 0.78), (width * 1.15) / fr);
    nodes.push({ id: 'front', name: 'Front picture', kind: 'media', transform: { ...near(h), anchorY: h / 2 }, effects: soft, media: { source: front, w: Math.round(h * fr), h: Math.round(h), fit: 'contain' } });
  } else {
    const s = Math.min(height * 0.62, width);
    nodes.push({ id: 'front', name: 'Front (pick a cut-out)', kind: 'group', transform: near(s), effects: soft },
      shape('shoulders', 'Shoulders', svg(`M${-s * 0.42},${s * 0.12} C${-s * 0.42},${-s * 0.4} ${-s * 0.2},${-s * 0.46} 0,${-s * 0.46} C${s * 0.2},${-s * 0.46} ${s * 0.42},${-s * 0.4} ${s * 0.42},${s * 0.12} Z`), 0, 0, linear(90, '#2E2438', '#110D18'), { parent: 'front' }),
      shape('head', 'Head', circle(s * 0.36), 0, -s * 0.6, linear(90, '#44354F', '#2E2438'), { parent: 'front' }));
  }
  return sceneOf(width, height, '#0B0B0E', [...nodes, ...film(width, height, total)]);
}

/** A sentence said one word at a time, the words left hanging at different depths as the camera backs away. */
export function floatingWords({ width, height, glyphs, line, color, background }) {
  const { u, cx, cy, tall } = frame(width, height);
  const all = String(line).trim().split(/\s+/).slice(0, 12); const n = all.length; const gap = Math.min(0.32, 2.6 / n); const total = 4.5;
  const across = n < 3 ? 1 : tall ? 2 : 3; const rows = Math.ceil(n / across); const roll = dice(n + 3);
  const colW = (width * 0.84) / across; const rowH = Math.min(height * 0.17, (height * 0.62) / rows);
  const size = fit(glyphs, all.reduce((a, b) => (widthOf(glyphs, b, SERIF.track, SERIF.font, SERIF.weight) > widthOf(glyphs, a, SERIF.track, SERIF.font, SERIF.weight) ? b : a)), colW * 0.94, Math.min(u * 0.15, rowH * 0.8), { ...SERIF, lines: 1 }).size;
  const last = 0.15 + n * gap;
  const places = all.map((_, i) => {
    const row = Math.floor(i / across); const inRow = row === rows - 1 ? n - row * across : across;
    return [((i % across) - (inRow - 1) / 2) * colW + (roll() - 0.5) * colW * 0.18 + (across > 1 && inRow === 1 ? (row % 2 ? -1 : 1) * colW * 0.2 : 0), (row - (rows - 1) / 2) * rowH + (roll() - 0.5) * rowH * (rows > 2 && tall ? 0.45 : 0.2)];
  });
  // The camera: at each word, as close as it can be with every word so far in the frame.
  const views = places.map((_, i) => {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    places.slice(0, i + 1).forEach(([x, y], j) => { const hw = widthOf(glyphs, all[j], SERIF.track, SERIF.font, SERIF.weight) * size * 0.6; box[0] = Math.min(box[0], x - hw); box[2] = Math.max(box[2], x + hw); box[1] = Math.min(box[1], y - size); box[3] = Math.max(box[3], y + size); });
    const s = Math.min(1.9, (width * 0.86) / (box[2] - box[0]), (height * 0.7) / (box[3] - box[1]));
    return { t: 0.1 + i * gap, s, x: cx - ((box[0] + box[2]) / 2) * s, y: cy - ((box[1] + box[3]) / 2) * s };
  });
  const end = views[n - 1];
  const camera = (key, after) => keys([...views.map((v, i) => [i ? v.t : 0, v[key], 'sine-in-out']), [total, after, 'linear']]);
  const stripes = []; for (let x = -width; x <= width; x += u * 0.022) stripes.push(`M${r1(x)},${-height} V${height}`);
  return sceneOf(width, height, background, [
    shape('wall', 'Wall', cover(width, height), cx, cy, { gradient: { type: 'radial', cx: 0.5, cy: 0.3, radius: 0.8, colors: [mixColours(background, '#FFFFFF', 0.22), background, mixColours(background, '#000000', 0.45)] } }),
    { ...shape('wall-lines', 'Wall texture', svg(stripes.join(' ')), cx, cy, null, { transform: { opacity: 0.12 } }), stroke: { color: inkOn(background), width: Math.max(1, u * 0.0018) } },
    // It starts close on the first word and backs away until the whole sentence is in.
    { id: 'words', name: 'Camera move', kind: 'group', transform: { x: camera('x', cx + (end.x - cx) * 0.93), y: camera('y', cy + (end.y - cy) * 0.93), scale: camera('s', end.s * 0.93), rotation: keys([[0, -5], [last, 0, 'sine-in-out'], [total, 2, 'linear']]) } },
    ...all.map((w, i) => {
      const at = 0.1 + i * gap; const [x, y] = places[i]; const depth = 0.86 + roll() * 0.28; const s = Math.round(size * depth);
      return set(`word-${i + 1}`, w, SERIF, true, { content: w, size: s }, x, 0, color, { parent: 'words', in: at, transform: {
        y: keys([[at, y + s * 0.35 + u * 0.03], [at + 0.45, y + s * 0.35, OUT], [total, y + s * 0.35 - u * 0.03 * (depth - 0.7), 'linear']]), opacity: keys([[at, 0], [at + 0.2, 1]]), scale: keys([[at, 1.35], [at + 0.45, 1, OUT]]), rotation: r1((roll() - 0.5) * 9) },
      effects: { blur: keys([[at, 14], [at + 0.35, 0, 'cubic-out']]), shadowOpacity: 0.5, shadowBlur: Math.round(u * 0.025), shadowY: Math.round(u * 0.04 * depth) } });
    }),
    ...film(width, height, total)
  ]);
}

/** A picture on old paper, a torn strip slapped over it with one word, circled by hand. */
export function tornWord({ width, height, glyphs, word, picture, pictureRatio, color, paperColor, penColor, deskColor, surface }) {
  const { u, cx, cy, tall } = frame(width, height); const total = 4;
  const ratio = printRatio(picture, pictureRatio, 0.7, 1.5); const h = Math.min(height * (tall ? 0.44 : 0.6), (width * 0.68) / ratio); const w = h * ratio;
  const t = fit(glyphs, word, width * 0.72, u * 0.17, { ...SERIF, lines: 2 });
  const tw = Math.max(...t.content.split('\n').map((s) => widthOf(glyphs, s, SERIF.track, SERIF.font, SERIF.weight))) * t.size; const th = t.size * t.lines;
  const sw = Math.min(width * 0.94, tw + t.size * 0.9); const sh = th + t.size * 0.55; const at = 0.95;
  const old = mixColours(paperColor, '#8E7A55', 0.3); const [rx, ry] = [Math.min(width * 0.485, tw / 2 + t.size * 0.35), th / 2 + t.size * 0.26];
  // Once round and a little further, never closing where it began.
  const loop = `M${r1(-rx * 0.72)},${r1(-ry * 0.8)} C${r1(-rx * 0.1)},${r1(-ry * 1.32)} ${r1(rx)},${r1(-ry * 1.1)} ${r1(rx)},${r1(-ry * 0.02)} C${r1(rx)},${r1(ry * 1.15)} ${r1(-rx * 0.35)},${r1(ry * 1.25)} ${r1(-rx * 0.86)},${r1(ry * 0.62)} C${r1(-rx * 1.18)},${r1(ry * 0.1)} ${r1(-rx * 0.8)},${r1(-ry * 0.95)} ${r1(-rx * 0.12)},${r1(-ry * 1.08)}`;
  return sceneOf(width, height, deskColor, [
    stage('stage', cx, cy, total, { from: 1.28, turn: -6, drift: 1.07, lean: 1.4 }),
    ...desk(width, height, deskColor, surface, 'stage'),
    ...paper('scrap', 'Old paper', w * 1.16, h * 1.12, old, u, 31, { parent: 'stage', transform: { rotation: 3.5, y: -sh * 0.2 } }),
    { id: 'scene', name: 'Picture', kind: 'group', parent: 'stage', transform: { y: -sh * 0.2, scale: keys([[0.15, 1.18], [0.7, 1, OUT]]), rotation: -1.5 } },
    ...photo('picture', picture, w, h, 'scene', { effects: shadow(u, 0.8) }),
    ...paper('strip', 'Torn strip', sw, sh, paperColor, u, 47, { parent: 'stage', in: at, transform: { y: keys([[at, h * 0.38 + u * 0.12], [at + 0.4, h * 0.38, OUT]]), scale: keys([[at, 1.5], [at + 0.35, 1, 'back-out']]), rotation: keys([[at, 9], [at + 0.45, -2.5, OUT]]), opacity: keys([[at, 0], [at + 0.1, 1]]) } }),
    set('word', 'Word', SERIF, true, t, 0, 0, color, { parent: 'strip' }),
    { ...shape('pen', 'Drawn round it', svg(loop), 0, 0, null, { parent: 'strip' }), stroke: { color: penColor, width: Math.max(2, u * 0.0065), trimStart: 0, trimEnd: keys([[at + 0.55, 0], [at + 1.25, 1, 'sine-in-out']]) } },
    ...film(width, height, total)
  ]);
}

/** The video plays on an old television while a line is written over it. */
export function oldTv({ width, height, glyphs, line, color, wallColor, bodyColor }) {
  const { u, cx, tall } = frame(width, height); const total = 5;
  const W = tall ? width * 0.86 : Math.min(width * 0.56, height * 0.86); const H = W * 0.72; const table = height * (tall ? 0.76 : 0.88); const cy = table - H / 2 - W * 0.03;
  const sw = W * 0.72; const sh = H * 0.8; const sx = -W * 0.1; const room = cy - H / 2 - (tall ? W * 0.3 : 0);
  const t = fit(glyphs, line, width * 0.84, u * (tall ? 0.12 : 0.085), { ...SERIF, lines: tall ? 3 : 1, maxH: Math.max(u * 0.1, room * 0.75) });
  const dark = mixColours(bodyColor, '#000000', 0.45); const wave = []; const cell = u * 0.17;
  for (let y = -height; y < height; y += cell) { let d = `M${r1(-width)},${r1(y)}`; for (let x = -width, i = 0; x < width; x += cell / 2, i++) d += ` L${r1(x + cell / 2)},${r1(y + (i % 2 ? 0 : cell / 2))}`; wave.push(d); }
  const knob = (id, y, d) => [shape(id, 'Knob', circle(d), W * 0.375, y, { gradient: { type: 'radial', cx: 0.35, cy: 0.3, radius: 0.75, colors: ['#F3E7CC', '#B29A6B', '#4A3A22'] } }, { parent: 'tv' }), shape(`${id}-mark`, 'Mark', rect(d * 0.08, d * 0.42, d * 0.04), W * 0.375, y - d * 0.2, '#2A2014', { parent: 'tv' })];
  const vents = Array.from({ length: 6 }, (_, i) => `M${r1(W * 0.33)},${r1(H * (0.2 + i * 0.035))} H${r1(W * 0.42)}`).join(' ');
  return sceneOf(width, height, wallColor, [
    stage('room', cx, height / 2, total, { from: 1.5, turn: -5, settle: 0.9, drift: 1.1, lean: 0 }),
    shape('wall', 'Wall', rect(width * 1.8, height * 1.8), 0, 0, { gradient: { type: 'radial', cx: 0.5, cy: 0.42, radius: 0.6, colors: [mixColours(wallColor, '#FFFFFF', 0.12), wallColor, mixColours(wallColor, '#000000', 0.5)] } }, { parent: 'room' }),
    { ...shape('pattern', 'Wallpaper', svg(wave.join(' ')), 0, 0, null, { parent: 'room', transform: { opacity: 0.35 } }), stroke: { color: mixColours(wallColor, '#000000', 0.45), width: cell * 0.24 } },
    shape('table', 'Table', rect(width * 1.8, height), 0, table - height / 2 + height / 2, linear(90, mixColours(bodyColor, '#FFFFFF', 0.12), dark, '#0A0705'), { parent: 'room' }),
    { id: 'tv', name: 'Television', kind: 'group', parent: 'room', transform: { y: cy - height / 2 } },
    ...(tall ? [['l', -1], ['r', 1]].map(([k, s]) => ({ ...shape(`aerial-${k}`, 'Aerial', svg(`M0,${r1(-H / 2)} L${r1(s * W * 0.26)},${r1(-H / 2 - W * 0.27)}`), 0, 0, null, { parent: 'tv' }), stroke: { color: '#B9B4A6', width: W * 0.007 } })) : []),
    ...[-1, 1].map((s) => shape(`foot-${s < 0 ? 'l' : 'r'}`, 'Foot', rect(W * 0.09, W * 0.06, W * 0.01), s * W * 0.36, H / 2 + W * 0.01, '#140D08', { parent: 'tv' })),
    shape('case', 'Case', rect(W, H, W * 0.05), 0, 0, linear(80, mixColours(bodyColor, '#FFFFFF', 0.25), bodyColor, dark), { parent: 'tv', effects: shadow(u, 2) }),
    shape('bezel', 'Frame', rect(sw * 1.07, sh * 1.09, W * 0.075), sx, 0, linear(80, '#1A1713', '#3B352C'), { parent: 'tv' }),
    shape('screen', 'The video', rect(sw, sh, W * 0.065), sx, 0, { color: '#101418', media: 'video', fit: 'cover' }, { parent: 'tv' }),
    shape('screen-edge', 'Curved glass', rect(sw, sh, W * 0.065), sx, 0, { gradient: { type: 'radial', cx: 0.5, cy: 0.5, radius: 0.66, colors: ['#FFFFFF', '#FFFFFF', '#8A8A8A'] } }, { parent: 'tv', blend: 'multiply' }),
    shape('shine', 'Shine', circle(sw * 0.8), sx - sw * 0.2, -sh * 0.2, light('#FFFFFF'), { parent: 'tv', blend: 'soft-light', transform: { opacity: 0.6 } }),
    ...knob('knob-1', -H * 0.27, W * 0.115), ...knob('knob-2', -H * 0.02, W * 0.085),
    { ...shape('vents', 'Speaker', svg(vents), 0, 0, null, { parent: 'tv' }), stroke: { color: '#1A130C', width: W * 0.008 } },
    set('line', 'Line', SERIF, true, t, cx, tall ? room * 0.56 : Math.max(t.size * 0.8, room * 0.5), color, { anim: { start: 0.8, gap: 0.12 }, effects: { shadowOpacity: 0.5, shadowBlur: Math.round(u * 0.02), shadowY: Math.round(u * 0.008) } }),
    ...film(width, height, total)
  ]);
}

const pic = (key, label, hint) => ({ key, label, type: 'picture', value: '', hint });
const on = (value) => ({ key: 'surface', label: 'Desk', type: 'choice', value, columns: 3, options: DESKS });

/** What the gallery offers and the panel edits: each field carries its own starting value. */
export const STORY_SCENES = {
  photoDesk: { label: 'Date and photo', description: 'A date on a desk, then a photo with a name lands on it, in window light.', duration: 5, build: photoDesk,
    fields: [say_('date', 'Date or place', '1872'), say_('name', 'Name under the photo', 'Their name'), pic('picture', 'Photo'), on('grid'), col('deskColor', 'Desk colour', '#C27A34'), col('color', 'Date colour', '#FFFFFF')] },
  newsHeadline: { label: 'Newspaper headline', description: 'A newspaper lands and its headline is highlighted line by line.', duration: 5, build: newsHeadline,
    fields: [say_('headline', 'Headline', 'Nobody saw this coming, and nobody could explain it'), say_('paper', 'Paper name', 'The Daily Story'), pic('picture', 'Photo in the paper', 'It is printed in black and white for you.'), col('highlight', 'Highlighter', '#F7C325'), col('deskColor', 'Table colour', '#9E1B2B')] },
  intoPicture: { label: 'Step into a picture', description: 'Words stand between a back picture and a cut-out in front as the camera moves in.', duration: 5, build: intoPicture,
    fields: [say_('line', 'Small line', 'This is where'), say_('word', 'Big word', 'IT BEGAN'), pic('back', 'Back picture', 'A place: a street, a room, the sea.'), pic('front', 'Front picture', 'A person or thing with its background already removed (a PNG with a see-through background).'),
      { key: 'ending', label: 'Near the end', type: 'choice', value: 'grey', options: [['grey', 'Back turns grey'], ['colour', 'Stay in colour']] }, col('color', 'Text colour', '#FFFFFF')] },
  floatingWords: { label: 'Floating words', description: 'Each word is left hanging in space as the camera backs away.', duration: 4.5, build: floatingWords,
    fields: [say_('line', 'Your sentence', 'No one ever discovered what truly happened.'), col('color', 'Text colour', '#FFFFFF'), col('background', 'Background', '#2E5E9E')] },
  tornWord: { label: 'Torn paper word', description: 'A picture on old paper, then a torn strip with one word, circled by hand.', duration: 4, build: tornWord,
    fields: [say_('word', 'The word', 'Clues'), pic('picture', 'Picture'), on('plain'), col('color', 'Text colour', '#17130E'), col('paperColor', 'Paper colour', '#E3C48F'), col('penColor', 'Pen colour', '#C8860D'), col('deskColor', 'Desk colour', '#7C5F4E')] },
  oldTv: { label: 'Old TV', description: 'Your video plays on an old television under a line of words.', duration: 5, build: oldTv, showsVideo: true,
    fields: [say_('line', 'Line', 'For years, nobody believed it.'), col('color', 'Text colour', '#FFFFFF'), col('wallColor', 'Wall colour', '#8E1720'), col('bodyColor', 'TV colour', '#6B3F22')] }
};
export const STORY_SCENE_FONT = { font: SERIF.font, weight: SERIF.weight, fonts: FONTS };
