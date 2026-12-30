/**
 * EXPLAINER SCENES (V2.9.122) — the paper cut-out look that history and news
 * explainers are told in: grainy paper, black and white cut-outs with a white
 * paper edge on one flat colour, a highlighter, pen marks that draw
 * themselves, a map, a simple chart.
 *
 * They share one paper, one ink and one colour, so scenes made with the same
 * three belong together. Everything on them moves a dozen pictures a second
 * and is never quite still (scene.handmade, ./handmade.js), as if each
 * picture had been laid out by hand. All of it is ordinary parts.
 */
import { keys } from './props.js';
import { mixColours } from '../keyframes.js';
import { landPath, flat, placesIn } from './worldMap.js';
import { pathLength } from './scene.js';
import { cue, timesFor, filledTimes, numberCue } from './voice.js';
import { torn } from './storyScenes.js';
import { fit, widthOf, shape, rect, circle, cover, frame, inkOn, say_, col, OUT } from './fullScenes.js';

const HEAD = { font: 'Instrument Sans Narrow', weight: 700, track: -0.025 };
const PEN = { font: 'Caveat', weight: 700, track: 0 };
const BIG = { font: 'PP Editorial New', weight: 800, track: -0.03 };
const FONTS = [{ font: HEAD.font, weight: HEAD.weight, face: 'bold' }, { font: PEN.font, weight: PEN.weight, face: 'bold' }, { font: BIG.font, weight: BIG.weight, face: 'bold' }];
const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;
const svg = (d) => ({ type: 'svg', d });
const BACK = 'back-out';

/** Numbers that look random and never change. */
function dice(seed) {
  let a = seed * 0x9E3779B1 >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** The sheet everything lies on: its colour, fibres and specks, a fold, and darker edges. */
function sheet(width, height, color) {
  const u = Math.min(width, height); const ink = inkOn(color); const area = Math.round((width * height) / (u * u) * 620);
  const marks = (count, size, seed) => { const roll = dice(seed); let d = ''; for (let i = 0; i < count; i++) { const x = roll() * width; const y = roll() * height; const s = size * (0.15 + roll() ** 3 * 1.1); const turn = roll() * 6.3; const q = (k, far) => `${r1(x + Math.cos(turn + k) * s * far)},${r1(y + Math.sin(turn + k) * s * far)}`; d += `M${q(0, 1)}L${q(1.7, 0.5 + roll() * 0.5)}L${q(3.1, 0.6)}L${q(4.6, 0.3 + roll() * 0.6)}Z`; } return d; };
  const roll = dice(9); let fibres = ''; for (let i = 0; i < area / 9; i++) { const x = roll() * width; const y = roll() * height; const a = roll() * 6.3; const l = u * (0.012 + roll() * 0.03); fibres += `M${r1(x)},${r1(y)}q${r1(Math.cos(a) * l * 0.5 + (roll() - 0.5) * l * 0.5)},${r1(Math.sin(a) * l * 0.5)} ${r1(Math.cos(a) * l)},${r1(Math.sin(a) * l)}`; }
  const fold = height * 0.52;
  const parts = [
    shape('paper-light', 'Light on the paper', cover(width, height), width / 2, height / 2, { gradient: { type: 'radial', cx: 0.46, cy: 0.4, radius: 0.85, colors: [mixColours(color, '#FFFFFF', 0.22), color, mixColours(color, '#3A2A12', 0.2)] } }),
    { ...shape('paper-fibres', 'Fibres', svg(fibres), 0, 0, null, { transform: { opacity: 0.24 } }), stroke: { color: ink, width: Math.max(1, u * 0.0011) } },
    shape('paper-dark', 'Dark specks', svg(marks(area, u * 0.0042, 3)), 0, 0, ink, { transform: { opacity: 0.32 } }),
    shape('paper-pale', 'Pale specks', svg(marks(area, u * 0.005, 5)), 0, 0, '#FFFFFF', { transform: { opacity: 0.38 } }),
    shape('paper-fold', 'Fold', rect(width + 4, u * 0.035), width / 2, fold, { gradient: { type: 'linear', angle: 90, colors: [color, mixColours(color, '#3A2A12', 0.3), color] } }, { blend: 'multiply', transform: { opacity: 0.2 } })
  ];
  return parts.map((p) => ({ ...p, still: true }));
}
/** Film grain over everything: noise on a middle grey, which this blend leaves unseen but for the noise. */
const GRAINS = { off: 0, fine: 0.2, strong: 0.38 };
const filmGrain = (width, height, grain) => (GRAINS[grain] ? [{ ...shape('film-grain', 'Film grain', cover(width, height), width / 2, height / 2, '#808080', { blend: 'hard-light', looks: { grain: GRAINS[grain] } }), still: true }] : []);
const sceneOf = (width, height, paper, grain, nodes) => ({ width, height, background: { color: paper, opacity: 1 }, handmade: { fps: 12, wobble: 1 }, nodes: [...sheet(width, height, paper), ...nodes, ...filmGrain(width, height, grain)] });
const under = (u, k = 1) => ({ shadowColor: '#000000', shadowOpacity: 0.32, shadowBlur: Math.round(u * 0.016 * k), shadowX: Math.round(u * 0.007 * k), shadowY: Math.round(u * 0.013 * k) });

const wide = (glyphs, s, face) => widthOf(glyphs, s, face.track, face.font, face.weight);
/** Words in one of the two faces, their middle at (x, y). */
const set = (id, name, face, t, x, y, color, { anim, transform = {}, align = 'center', ...rest } = {}) => ({
  id, name, kind: 'text', ...rest, transform: { x, y: y + t.size * 0.34, ...transform },
  text: { content: t.content, font: face.font, size: t.size, weight: face.weight, ...(face === BIG ? { italic: false } : {}), color, align, tracking: face.track, lineHeight: 1 },
  ...(anim ? { textAnim: { in: { style: 'pop', by: 'word', order: 'start', each: 0.2, gap: 0.09, ...anim } } } : {})
});
/** The part of each line that belongs to the marked words: a phrase broken over two lines is marked line by line, in one stroke each. */
function markedLines(content, mark) {
  const plain = (w) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); const want = mark.trim().split(/\s+/).map(plain).filter(Boolean);
  const all = content.split('\n').flatMap((l, line) => l.split(' ').map((w) => ({ w, line }))); if (!want.length) return [];
  // The last place it is said: that is where a line lands.
  let at = -1; for (let i = 0; i + want.length <= all.length; i++) if (want.every((w, j) => plain(all[i + j].w) === w)) at = i;
  if (at < 0) return [];
  const out = []; for (let i = at; i < at + want.length; i++) { const last = out[out.length - 1]; if (last && last.line === all[i].line) last.list.push(all[i].w); else out.push({ line: all[i].line, from: i, list: [all[i].w] }); }
  return out.map(({ list, from }) => { const words = list.join(' ').replace(/[^\p{L}\p{N}]+$/u, ''); const size = list.length; let nth = 0; for (let i = 0; i <= from; i++) if (all.slice(i, i + size).map((x) => plain(x.w)).join(' ') === list.map(plain).join(' ')) nth += 1; return { words, nth }; });
}
/** The big line, with the highlighter drawn through the words that matter once they are there. */
/** When the marked words have been said (the pen goes over them then), and when the whole line has: else what the scene had planned. */
function penCue(content, mark, heard, marked, end) {
  const at = heard?.length ? timesFor(content, heard) : null; if (!at || at.every((t) => t == null)) return { marked, end };
  const times = filledTimes(at); const plain = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); const all = content.split(/\s+/).filter(Boolean).map(plain); const want = mark.trim().split(/\s+/).map(plain).filter(Boolean);
  let last = -1; if (want.length) for (let i = 0; i + want.length <= all.length; i++) if (want.every((w, j) => all[i + j] === w)) last = i + want.length - 1;
  return { marked: last < 0 ? marked : times[last] + 0.05, end: Math.max(end, times.at(-1) + 0.3) };
}
function headline(id, glyphs, line, mark, x, y, w, max, { at = 0.2, color, pop, heard, lines = 3, maxH }) {
  const t = fit(glyphs, line.trim() || ' ', w, max, { ...HEAD, lines, maxH }); const count = line.trim().split(/\s+/).length; const start = cue(line, heard, at); if (!line.trim()) return { t, end: start, node: null };
  const parts = markedLines(t.content, mark); const said = penCue(line, mark || '', heard, start + count * 0.09 + 0.15, start + count * 0.09 + 0.2);
  return { t, end: said.end, node: { ...set(id, 'Line', HEAD, t, x, y, color, { anim: { start } }),
    ...(parts.length ? { wordStyles: parts.map((p, i) => ({ ...p, color: inkOn(pop), marker: { color: pop, kind: 'highlight', start: said.marked + i * 0.12, each: 0.4 } })) } : {}) } };
}

/** A pen line that draws itself. */
const pen = (id, name, d, color, width, at, each, rest = {}) => ({ ...shape(id, name, svg(d), 0, 0, null, rest), boil: r1(Math.max(1.2, width * 0.28)), in: at, stroke: { color, width: Math.max(2, r1(width)), cap: 'round', join: 'round', trimStart: 0, trimEnd: keys([[at, 0], [at + each, 1, 'sine-in-out']]) } });
/** An arrow drawn by hand from one point to another: a bowed line, then its head. */
export function handArrow(id, [x0, y0], [x1, y1], bow, color, width, at, rest) {
  const [dx, dy] = [x1 - x0, y1 - y0]; const long = Math.hypot(dx, dy) || 1; const [nx, ny] = [-dy / long, dx / long];
  const [mx, my] = [(x0 + x1) / 2 + nx * long * bow, (y0 + y1) / 2 + ny * long * bow]; const a = Math.atan2(y1 - my, x1 - mx); const h = Math.max(width * 5, Math.min(long * 0.3, width * 7));
  const tip = (by) => `${r1(x1 - Math.cos(a + by) * h)},${r1(y1 - Math.sin(a + by) * h)}`;
  return [pen(`${id}-line`, 'Arrow', `M${r1(x0)},${r1(y0)}Q${r1(mx)},${r1(my)} ${r1(x1)},${r1(y1)}`, color, width, at, 0.4, rest), pen(`${id}-head`, 'Arrow head', `M${tip(0.55)}L${r1(x1)},${r1(y1)}L${tip(-0.5)}`, color, width, at + 0.38, 0.17, rest)];
}
/** A ring drawn round something, going past where it began. */
export const handRing = (rx, ry) => `M${r1(-rx * 0.72)},${r1(-ry * 0.8)}C${r1(-rx * 0.1)},${r1(-ry * 1.32)} ${r1(rx)},${r1(-ry * 1.1)} ${r1(rx)},${r1(-ry * 0.02)}C${r1(rx)},${r1(ry * 1.15)} ${r1(-rx * 0.35)},${r1(ry * 1.25)} ${r1(-rx * 0.86)},${r1(ry * 0.62)}C${r1(-rx * 1.18)},${r1(ry * 0.1)} ${r1(-rx * 0.8)},${r1(-ry * 0.95)} ${r1(-rx * 0.12)},${r1(-ry * 1.08)}`;

/** A shape cut with scissors: straight-ish cuts, none of them quite true. */
function cutOut(w, h, seed, rough = 0.02) {
  const roll = dice(seed); const j = () => (roll() - 0.5) * Math.min(w, h) * rough * 2; const [a, b] = [w / 2, h / 2]; const pts = [];
  [[-a, -b, a, -b], [a, -b, a, b], [a, b, -a, b], [-a, b, -a, -b]].forEach(([x0, y0, x1, y1]) => { for (let i = 0; i < 3; i++) pts.push([x0 + ((x1 - x0) * i) / 3 + j(), y0 + ((y1 - y0) * i) / 3 + j()]); });
  return svg(`M${pts.map(([x, y]) => `${r1(x)},${r1(y)}`).join('L')}Z`);
}
/** A round cut with scissors: many short cuts. */
export function cutRound(d, seed) {
  const roll = dice(seed); const n = 26; let out = '';
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; const r = (d / 2) * (0.975 + roll() * 0.05); out += `${i ? 'L' : 'M'}${r1(Math.cos(a) * r)},${r1(Math.sin(a) * r)}`; }
  return svg(`${out}Z`);
}
/** Black and white, printed: with a white paper edge when it is a cut-out. */
const printed = (u, edge) => ({ duotone: 1, duoDark: '#141210', duoLight: '#F6F1E6', ...(edge ? { outline: Math.round(u * 0.011), outlineColor: '#FFFFFF' } : {}) });
/** A picture w × h, or a figure standing in for it until one is picked. */
function photo(id, source, w, h, x, y, edge, u, rest = {}) {
  const { transform = {}, ...more } = rest;
  if (source) return [{ id, name: 'Picture', kind: 'media', ...more, transform: { x, y, ...transform }, media: { source, w: Math.round(w), h: Math.round(h), fit: 'cover' }, looks: printed(u, edge) }];
  const s = Math.min(w, h);
  return [{ id, name: 'Picture (pick one)', kind: 'group', ...more, transform: { x, y, ...transform } },
    ...(edge ? [] : [shape(`${id}-back`, 'Print', rect(w, h), 0, 0, '#A9A49A', { parent: id })]),
    shape(`${id}-body`, 'Shoulders', svg(`M${r1(-s * 0.46)},${r1(h / 2)}C${r1(-s * 0.46)},${r1(h / 2 - s * 0.55)} ${r1(s * 0.46)},${r1(h / 2 - s * 0.55)} ${r1(s * 0.46)},${r1(h / 2)}Z`), 0, 0, '#3A3732', { parent: id }),
    shape(`${id}-head`, 'Head', circle(s * 0.42), 0, h / 2 - s * 0.62, '#4A463F', { parent: id })];
}
/** Something slapped down: bigger, turned, then flat on the paper. */
// Put down by hand: seen above the paper, lowered in half a second, slowing all the way.
const slap = (at, turn, rest = 0) => ({ opacity: keys([[at, 0], [at + 0.12, 1, 'linear']]), scale: keys([[at, 1.2], [at + 0.52, 1, OUT]]), rotation: keys([[at, rest + turn * 0.7], [at + 0.56, rest, OUT]]) });
/** The shadow of something being put down: wide and far while it is held up, close once it lies there. */
const lowered = (u, k, at) => { const f = under(u, k); const down = (v, up) => keys([[at, Math.round(v * up)], [at + 0.52, v, OUT]]); return { ...f, shadowBlur: down(f.shadowBlur, 2.4), shadowX: down(f.shadowX, 3), shadowY: down(f.shadowY, 3.4) }; };

// --- The scenes ---------------------------------------------------------------------------------

/** A cut-out person on a round of colour, a line over them, and a name with an arrow. */
export function paperPerson({ width, height, glyphs, seconds = 4, heard, line, mark, name, picture, pictureRatio, paper, ink, pop, grain }) {
  const { u, cx, tall } = frame(width, height); const ratio = picture && pictureRatio > 0 ? pictureRatio : 0.8; const D = seconds;
  const px = tall ? cx : width * 0.7; let h = Math.min(height * (tall ? 0.6 : 0.88), (width * (tall ? 0.92 : 0.5)) / ratio); const w = h * ratio; const top = height - h;
  const round = Math.min(tall ? width * 0.86 : width * 0.44, h * 0.95); const lw = tall ? width * 0.86 : width * 0.44; const area = tall ? top - height * 0.1 : height * 0.5;
  const head = headline('line', glyphs, line, mark, tall ? cx : width * 0.27, tall ? height * 0.085 + area * 0.5 : height * 0.42, lw, u * 0.16, { at: 0.55, color: ink, pop, heard, lines: tall ? 3 : 4, maxH: area });
  const at = Math.min(D * 0.6, Math.max(head.end, 1.5)); let n = fit(glyphs, name || ' ', u * 0.42, u * 0.095, { ...PEN, lines: 1 }); let nw = wide(glyphs, name || ' ', PEN) * n.size;
  // Beside someone narrow there is room for a name: a long one goes on two lines, never behind them.
  const free = px - w * 0.42 - width * 0.07; if (tall && w < width * 0.6 && nw > free && free > width * 0.12) { n = fit(glyphs, name, free, u * 0.085, { ...PEN, lines: 2 }); nw = Math.max(...n.content.split('\n').map((l) => wide(glyphs, l, PEN))) * n.size; }
  const from = tall ? [Math.max(width * 0.07 + nw / 2, Math.min(width * 0.2, width * 0.07 + Math.max(nw, free) / 2)), top + h * 0.1] : [width * 0.27, height * 0.82];
  return sceneOf(width, height, paper, grain, [
    shape('round', 'Round of colour', cutRound(round, 12), px, height - h * 0.52, pop, { in: 0.05, transform: { x: px, y: height - h * 0.52, scale: keys([[0.05, 0], [0.4, 1, BACK]]) }, effects: under(u, 0.6) }),
    ...photo('picture', picture, w, h, px, height - h / 2 + u * 0.02, true, u, { in: 0.2, effects: under(u, 1.4), transform: { y: keys([[0.2, height + h * 0.55], [0.62, height - h / 2 + u * 0.005, OUT], [0.74, height - h / 2 + u * 0.02], [D, height - h / 2 + u * 0.02 - h * 0.008, 'linear']]), scale: keys([[0.6, 1], [D, 1.035, 'linear']]) } }),
    ...(head.node ? [head.node] : []),
    ...(name.trim() ? [set('name', 'Name', PEN, n, from[0], from[1], ink, { in: at, anim: { style: 'type', by: 'letter', start: at, gap: 0.035, each: 0.05 }, transform: { rotation: -5 } }),
      ...handArrow('arrow', [from[0] + (tall ? nw * 0.1 : nw * 0.62), from[1] + (tall ? n.size * (0.6 + 1.0 * ((n.lines || 1) - 1)) : 0)], tall ? [px - w * 0.2, top + h * 0.34] : [px - w * 0.3, height * 0.7], tall ? 0.28 : 0.2, ink, u * 0.0085, at + 0.35)] : [])
  ]);
}

/** A printed photo slapped onto the paper, something in it ringed in pen, a date on a tab. */
export function paperPhoto({ width, height, glyphs, seconds = 4, heard, line, mark, date, note, picture, pictureRatio, ring, paper, ink, pop, grain }) {
  const { u, cx, tall } = frame(width, height); const D = seconds; const ratio = Math.max(0.7, Math.min(1.6, picture && pictureRatio > 0 ? pictureRatio : 1.3));
  const w = Math.min(width * (tall ? 0.88 : 0.5), height * (tall ? 0.5 : 0.7) * ratio); const h = w / ratio; const px = tall ? cx : width * 0.7; const py = tall ? height * 0.66 : height * 0.5; const b = u * 0.022;
  const dt = fit(glyphs, date || ' ', u * 0.7, u * 0.06, { ...HEAD, lines: 1 }); const dw = wide(glyphs, date || ' ', HEAD) * dt.size + dt.size * 1.1;
  const room = tall ? py - h / 2 - height * 0.2 : height * 0.5;
  const head = headline('line', glyphs, line, mark, tall ? cx : width * 0.25, tall ? height * 0.12 + room * 0.5 : height * 0.5, tall ? width * 0.86 : width * 0.4, u * 0.15, { at: 0.15, color: ink, pop, heard, lines: tall ? 3 : 5, maxH: room });
  const at = Math.min(D * 0.6, Math.max(head.end + 0.3, 1.5));
  return sceneOf(width, height, paper, grain, [
    shape('block', 'Block of colour', cutOut(w * 0.96, h * 0.98, 21), px + u * 0.05, py + u * 0.06, pop, { transform: { x: px + u * 0.05, y: py + u * 0.06, ...slap(0, -10, 4) }, effects: under(u, 0.6) }),
    { id: 'print', name: 'Print', kind: 'group', smooth: true, transform: { x: px, y: py, ...slap(0, 9, -2.5) } },
    shape('print-card', 'White edge', cutOut(w + b * 2, h + b * 2, 33, 0.006), 0, 0, '#FBF8F1', { parent: 'print', effects: under(u, 1.3) }),
    ...photo('picture', picture, w, h, 0, 0, false, u, { parent: 'print' }),
    ...(ring === 'on' ? [pen('ring', 'Drawn round it', handRing(w * 0.2, h * 0.24), pop, u * 0.011, at, 0.55, { parent: 'print', transform: { x: w * 0.12, y: h * 0.02 } })] : []),
    ...(head.node ? [head.node] : []),
    ...(note.trim() && tall ? (() => { const t = fit(glyphs, note, width * 0.6, u * 0.1, { ...PEN, lines: 1 }); const y = Math.min(height * 0.9, py + h / 2 + u * 0.25); const x = width * 0.56; return [set('note', 'Note', PEN, t, x, y, ink, { in: at, anim: { style: 'type', by: 'letter', start: at, gap: 0.03, each: 0.05 }, transform: { rotation: -3 } }), ...handArrow('arrow', [x + u * 0.12, y - t.size * 0.65], [px + w * 0.1, py + h * 0.24], 0.25, pop, u * 0.011, at + 0.55)]; })() : []),
    ...(date.trim() ? [{ id: 'date', name: 'Date', kind: 'group', smooth: true, in: 0.5, transform: { x: px - w / 2 + dw * 0.42, y: py + h / 2 + b, ...slap(0.5, -14, -4) } },
      shape('date-tab', 'Tab', cutOut(dw, dt.size * 1.55, 41, 0.05), 0, 0, ink, { parent: 'date', effects: under(u, 0.7) }), set('date-words', 'Date', HEAD, dt, 0, 0, paper, { parent: 'date' })] : [])
  ]);
}

/** People seen from behind, cut out of paper, coming up along the bottom in two rows. */
function watchers(width, height, u, ink, paper, top) {
  const roll = dice(23); const nodes = [];
  [[0.62, mixColours(ink, paper, 0.42), 0.35], [1, ink, 0.75]].forEach(([, colour, from], row) => {
    const s = u * (row ? 0.27 : 0.2); const n = Math.ceil(width / (s * 0.98)) + 1; const y = row ? Math.max(top + u * 0.36, height - s * 0.55) : Math.max(top + u * 0.1, height - s * 1.6);
    for (let i = 0; i < n; i++) {
      const k = s * (0.88 + roll() * 0.24); const x = (i + 0.5 - (row ? 0.5 : 0)) * (width / (n - 1)) - width / (n - 1) / 2 + (roll() - 0.5) * s * 0.25; const Y = y + (roll() - 0.5) * s * 0.35; const at = from + roll() * 0.55; const hat = roll();
      const head = `M${r1(-k * 0.19)},${r1(-k * 0.5)}a${r1(k * 0.19)},${r1(k * 0.23)} 0 1,1 ${r1(k * 0.38)},0a${r1(k * 0.19)},${r1(k * 0.23)} 0 1,1 ${r1(-k * 0.38)},0Z`;
      const body = `M${r1(-k * 0.52)},${r1(height)}L${r1(-k * 0.5)},${r1(k * 0.1)}Q${r1(-k * 0.46)},${r1(-k * 0.22)} ${r1(-k * 0.1)},${r1(-k * 0.3)}L${r1(k * 0.1)},${r1(-k * 0.3)}Q${r1(k * 0.46)},${r1(-k * 0.22)} ${r1(k * 0.5)},${r1(k * 0.1)}L${r1(k * 0.52)},${r1(height)}Z`;
      const q = (x, y) => `${r1(x * k)},${r1(y * k)}`;
      // Each drawn the same way round as the head, so where they overlap stays filled.
      const top_ = hat < 0.4 ? `M${q(-0.3, -0.6)}L${q(-0.3, -0.66)}L${q(-0.19, -0.66)}L${q(-0.18, -0.92)}L${q(0.18, -0.92)}L${q(0.19, -0.66)}L${q(0.3, -0.66)}L${q(0.3, -0.6)}Z` : hat < 0.7 ? `M${q(-0.31, -0.6)}Q${q(-0.3, -0.66)} ${q(-0.2, -0.65)}Q${q(-0.2, -0.86)} ${q(0, -0.86)}Q${q(0.2, -0.86)} ${q(0.2, -0.65)}Q${q(0.3, -0.66)} ${q(0.31, -0.6)}Z` : '';
      nodes.push(shape(`person-${row + 1}-${i + 1}`, 'Someone watching', svg(body + head + top_), x, Y, colour, { in: at, effects: under(u, 0.8), transform: { x: r1(x), y: keys([[at, r1(Y + s * 1.6)], [at + 0.3, r1(Y - s * 0.05), OUT], [at + 0.4, r1(Y)]]) } }));
    }
  });
  return nodes;
}

/** A picture in a frame on the wall; then it is gone, and only where it hung is left. */
export function emptyFrame({ width, height, glyphs, seconds = 4, heard, line, mark, name, picture, pictureRatio, crowd, paper, ink, pop, grain }) {
  const { u, cx, tall } = frame(width, height); const D = seconds; const people = crowd === 'on'; const ratio = Math.max(0.6, Math.min(1.5, picture && pictureRatio > 0 ? pictureRatio : 0.7));
  const h = Math.min(height * (tall ? 0.42 : 0.7), (width * (tall ? 0.7 : 0.4)) / ratio); const w = h * ratio; const px = tall ? cx : width * 0.7; const py = tall ? height * 0.67 : height * 0.5; const b = u * 0.05; const off = people ? 0 : Math.min(1, D * 0.25);
  const room = tall ? py - h / 2 - b - height * 0.17 : height * 0.5; const head = headline('line', glyphs, line, mark, tall ? cx : width * 0.25, tall ? height * 0.1 + room * 0.5 : height * 0.5, tall ? width * 0.86 : width * 0.4, u * 0.15, { at: off + 0.35, color: ink, pop, heard, lines: tall ? 3 : 5, maxH: room });
  const at = Math.min(D * 0.62, head.end + 0.1); const W = w + b * 2; const H = h + b * 2; const n = fit(glyphs, name || ' ', w * 0.8, u * 0.11, { ...PEN, lines: 1 });
  const dash = []; const step = u * 0.036; const side = (x0, y0, x1, y1) => { const l = Math.hypot(x1 - x0, y1 - y0); const k = Math.max(2, Math.round(l / step)); for (let i = 0; i < k; i++) { const p = i / k; const q = p + 0.55 / k; dash.push(`M${r1(x0 + (x1 - x0) * p)},${r1(y0 + (y1 - y0) * p)}L${r1(x0 + (x1 - x0) * q)},${r1(y0 + (y1 - y0) * q)}`); } };
  side(-W / 2, -H / 2, W / 2, -H / 2); side(W / 2, -H / 2, W / 2, H / 2); side(W / 2, H / 2, -W / 2, H / 2); side(-W / 2, H / 2, -W / 2, -H / 2);
  return sceneOf(width, height, paper, grain, [
    { id: 'wall', name: 'Where it hung', kind: 'group', transform: { x: px, y: py } },
    shape('wall-round', 'Patch of colour', cutOut(W * 1.16, H * 1.1, 52), 0, 0, pop, { parent: 'wall', in: 0.04, transform: { ...slap(0.04, 8, -2) }, effects: under(u, 0.6) }),
    shape('wall-pale', 'Pale patch', rect(W, H), 0, 0, mixColours(pop, '#FFFFFF', 0.45), { parent: 'wall', in: 0.3 }),
    { ...shape('wall-line', 'Its outline', svg(dash.join('')), 0, 0, null, { parent: 'wall', in: 0.3 }), stroke: { color: ink, width: Math.max(2, u * 0.006), cap: 'round' } },
    shape('nail', 'Nail', circle(u * 0.022), 0, -H * 0.4, ink, { parent: 'wall', in: 0.3 }),
    ...(name.trim() ? [set('name', 'Written where it was', PEN, n, 0, 0, ink, { parent: 'wall', in: at, anim: { style: 'type', by: 'letter', start: at, gap: 0.05, each: 0.05 }, transform: { rotation: -6 } })] : []),
    ...(people ? watchers(width, height, u, ink, paper, py + H * 0.36) : [{ id: 'hung', name: 'The picture', kind: 'group', in: 0.18, out: off + 0.6, transform: { x: keys([[off, px], [off + 0.12, px - u * 0.03], [off + 0.55, px + width * 0.95, 'cubic-in']]), y: keys([[off, py], [off + 0.55, py - height * 0.12, 'cubic-in']]), scale: keys([[0.18, 1.3], [0.45, 1, OUT]]), rotation: keys([[0.18, -7], [0.45, 0, OUT], [off, 0], [off + 0.12, -4], [off + 0.55, 24, 'cubic-in']]) } },
    shape('hung-frame', 'Frame', cutOut(W, H, 61, 0.006), 0, 0, ink, { parent: 'hung', effects: under(u, 1.5) }),
    shape('hung-inner', 'Inner edge', rect(w + b * 0.7, h + b * 0.7), 0, 0, '#FBF8F1', { parent: 'hung' }),
    ...photo('picture', picture, w, h, 0, 0, false, u, { parent: 'hung' })]),
    ...(head.node ? [head.node] : [])
  ]);
}

/** A paper map: the way between places drawn in dashes, each place on a tab. */
export function paperMap({ width, height, glyphs, seconds = 4, heard, places, line, mark, note, paper, ink, pop, grain }) {
  const { u, cx, tall } = frame(width, height); const D = seconds; const { known } = placesIn(places);
  let lon = null; const raw = known.map((p) => { let x = p.lon; if (lon != null) { while (x - lon > 180) x -= 360; while (x - lon < -180) x += 360; } lon = x; const [mx, my] = flat(x, p.lat); return { name: p.name, x: mx, y: my }; });
  if (!raw.length) raw.push({ name: '', x: 0, y: -30 });
  const xs = raw.map((s) => s.x); const ys = raw.map((s) => s.y); const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // Close enough that the way crosses most of the frame, never closer than the coast is drawn for.
  const k = Math.min(width * 0.52 / Math.max(1, x1 - x0), height * (tall ? 0.3 : 0.42) / Math.max(1, y1 - y0), u / 24); const midY = tall ? height * 0.6 : height * 0.56;
  const stops = raw.map((s) => ({ ...s, x: r1((s.x - (x0 + x1) / 2) * k), y: r1((s.y - (y0 + y1) / 2) * k) }));
  const copies = [-1, 0, 1].filter((m) => m * 360 + 180 > x0 - width / k && m * 360 - 180 < x1 + width / k); const shift = { x: r1(-((x0 + x1) / 2) * k), y: r1(-((y0 + y1) / 2) * k) };
  const head = headline('line', glyphs, line, mark, cx, tall ? height * 0.19 : height * 0.12, width * 0.86, u * (tall ? 0.15 : 0.1), { at: 0.4, color: ink, pop, heard, lines: tall ? 3 : 1, maxH: height * (tall ? 0.2 : 0.14) });
  const n = stops.length; const at = stops.map((s, i) => (i ? cue(s.name, heard, 0.7 + (i * (D * 0.55 - 0.4)) / Math.max(1, n - 1)) : 0.45)); for (let i = 1; i < n; i++) at[i] = Math.max(at[i], at[i - 1] + 0.3);
  let d = `M${stops[0].x},${stops[0].y}`; let run = 0; const legs = [0];
  for (let i = 1; i < n; i++) { const [a, b] = [stops[i - 1], stops[i]]; const long = Math.hypot(b.x - a.x, b.y - a.y); const q = `Q${r1((a.x + b.x) / 2 + (b.y - a.y) * 0.22)},${r1((a.y + b.y) / 2 - Math.max(long * 0.12, (b.x - a.x) * 0.22))} ${b.x},${b.y}`; run += pathLength(`M${a.x},${a.y}${q}`); d += q; legs.push(run); }
  const trim = keys(n > 1 ? stops.map((_, i) => (i ? [at[i], r3(legs[i] / run), 'sine-in-out'] : [at[0] + 0.25, 0])) : [[0, 1]]);
  const land = landPath(r3(k), copies); const roomy = { x: cx, y: midY };
  return sceneOf(width, height, paper, grain, [
    { id: 'map', name: 'Map', kind: 'group', transform: { ...roomy, scale: keys([[0, 1.12], [0.5, 1, OUT], [D, 1.05, 'linear']]), rotation: keys([[0, -2.5], [D, -0.5, 'linear']]) } },
    shape('land-edge', 'Paper edge of the land', svg(land), shift.x, shift.y, '#FBF8F1', { parent: 'map', still: true, effects: under(u, 1.2) }),
    { ...shape('land', 'Land', svg(land), shift.x, shift.y, mixColours(ink, paper, 0.72), { parent: 'map', still: true }), stroke: { color: '#FBF8F1', width: Math.max(2, u * 0.007) } },
    ...(n > 1 ? [{ ...shape('way', 'The way', svg(d), 0, 0, null, { parent: 'map', still: true }), stroke: { color: ink, width: u * 0.021, cap: 'round', trimStart: 0, trimEnd: trim } }, { ...shape('way-colour', 'The way', svg(d), 0, 0, null, { parent: 'map', still: true }), stroke: { color: pop, width: u * 0.012, cap: 'round', trimStart: 0, trimEnd: trim } }] : []),
    ...stops.flatMap((s, i) => {
      if (!s.name) return []; const size = Math.min(u * 0.085, (width * 0.42) / Math.max(1, wide(glyphs, s.name, HEAD))); const w = wide(glyphs, s.name, HEAD) * size + size * 0.9; const last = i === n - 1 && n > 1;
      // A name never leaves the frame, and goes under its place when the way arrives from above.
      const X = Math.max(-cx + w / 2 + u * 0.05, Math.min(width - cx - w / 2 - u * 0.05, s.x)); const below = n > 1 && s.y > 0 ? 1 : -1;
      return [shape(`pin-${i + 1}`, 'Pin', circle(u * 0.046), s.x, s.y, ink, { parent: 'map', in: at[i], transform: { scale: keys([[at[i], 0], [at[i] + 0.25, 1, BACK]]) } }), shape(`pin-in-${i + 1}`, 'Pin middle', circle(u * 0.024), s.x, s.y, last ? pop : '#FBF8F1', { parent: 'map', in: at[i], transform: { scale: keys([[at[i], 0], [at[i] + 0.25, 1, BACK]]) } }),
        { id: `stop-${i + 1}`, name: s.name, kind: 'group', smooth: true, parent: 'map', in: at[i], transform: { x: r1(X), y: r1(s.y + below * u * 0.105), ...slap(at[i], i % 2 ? 12 : -12, i % 2 ? 2.5 : -3) } },
        shape(`tab-${i + 1}`, 'Tab', cutOut(w, size * 1.45, 70 + i, 0.05), 0, 0, last ? pop : ink, { parent: `stop-${i + 1}`, effects: under(u, 0.7) }), set(`place-${i + 1}`, 'Place', HEAD, { content: s.name, size, lines: 1 }, 0, 0, last ? inkOn(pop) : paper, { parent: `stop-${i + 1}` })];
    }),
    ...(head.node ? [shape('strip', 'Strip under the line', cutOut(Math.max(...head.t.content.split('\n').map((l) => wide(glyphs, l, HEAD))) * head.t.size + u * 0.11, head.t.size * head.t.lines + u * 0.085, 91, 0.03), cx, tall ? height * 0.19 : height * 0.12, '#FBF8F1', { in: 0.15, effects: under(u), transform: { x: cx, y: tall ? height * 0.19 : height * 0.12, ...slap(0.15, -6, -1) } }), head.node] : []),
    ...(note.trim() ? (() => { const t = fit(glyphs, note, width * 0.6, u * 0.1, { ...PEN, lines: 1 }); const s = stops[n - 1]; const a = Math.min(D * 0.75, at[n - 1] + 0.45); const y = Math.min(height * 0.9, midY + s.y + u * 0.33); const X = Math.max(width * 0.32, Math.min(width * 0.68, cx + s.x - u * 0.24)); return [set('note', 'Note', PEN, t, X, y, ink, { in: a, anim: { style: 'type', by: 'letter', start: a, gap: 0.035, each: 0.05 }, transform: { rotation: -4 } })]; })() : [])
  ]);
}

/** The wall behind a collage: old newsprint, set at a slant, too faint to read for long. */
function newsprint(width, height, glyphs, wall, words, parent) {
  const u = Math.min(width, height); const ink = inkOn(wall); const W = Math.hypot(width, height) * 1.25; const roll = dice(17); const nodes = []; let y = -W / 2; const say = (words.trim() || 'The whole story').toUpperCase();
  let row = 0; const columns = Math.round(W / (u * 0.36)); const each = W / columns; let columnsD = '';
  while (y < W / 2) {
    const size = u * [0.085, 0.05][row % 2]; const long = Math.max(1, widthOf(glyphs, `${say}  `, 0, BIG.font, BIG.weight) * size); const n = Math.min(14, Math.ceil((W * 1.2) / long));
    nodes.push({ id: `news-${row}`, name: 'Headline', kind: 'text', parent, still: true, transform: { x: -W / 2 - roll() * long * 0.8, y: y + size, opacity: 0.13 }, text: { content: Array(n).fill(say).join('   '), font: BIG.font, italic: false, size: r1(size), weight: BIG.weight, color: ink, align: 'left', tracking: 0, lineHeight: 1 } });
    y += size * 1.35;
    if (row % 2) { const rows = 9; const step = u * 0.0165; for (let c = 0; c < columns; c++) for (let i = 0; i < rows; i++) { let x = -W / 2 + c * each + u * 0.012; const end = x + each - u * 0.024 - (i === rows - 1 ? each * roll() * 0.6 : 0); while (x < end) { const w = Math.min(end - x, u * (0.008 + roll() * 0.03)); columnsD += `M${r1(x)},${r1(y + u * 0.02 + i * step)}h${r1(w)}`; x += w + u * 0.007; } } y += u * 0.02 + rows * step + u * 0.02; }
    row += 1;
  }
  nodes.push({ ...shape('news-lines', 'Small print', svg(columnsD), 0, 0, null, { parent, still: true, transform: { opacity: 0.12 } }), stroke: { color: ink, width: r1(u * 0.005) } });
  return nodes;
}
/** One huge word on a wall of newsprint, a torn strip of colour under it, and a cut-out standing in front. The camera never stops. */
export function paperCollage({ width, height, glyphs, seconds = 4, heard, title, line, mark, picture, pictureRatio, back, backRatio, behind, colours, wallWords, pop, titleColor, paper: wall, ink: slip, grain }) {
  const { u, cx, tall } = frame(width, height); const cy = height / 2; const D = seconds; const ratio = picture && pictureRatio > 0 ? pictureRatio : 0.8; const full = colours !== 'print';
  const layer = (id, name, from, to, more = {}) => ({ id, name, kind: 'group', smooth: true, transform: { x: cx, y: cy, anchorX: cx, anchorY: cy, scale: keys([[0, from], [D, to, 'sine-out']]), ...more } });
  const px = tall ? cx : width * 0.69; let h = Math.min(height * (tall ? 0.66 : 0.94), (width * (tall ? 1.02 : 0.52)) / ratio); const w = h * ratio; const top = height - h;
  // The title is as wide as the frame allows, and the head comes up into it.
  const t = fit(glyphs, title.trim() || ' ', tall ? width * 0.94 : width * 0.62, u * (tall ? 0.62 : 0.46), { ...BIG, lines: tall ? 2 : 1, maxH: height * (tall ? 0.3 : 0.44) }); const deep = t.size * (0.74 + 1 * ((t.lines || 1) - 1));
  const ty = tall ? Math.max(height * 0.1 + deep / 2, Math.min(height * 0.42, top - deep * 0.12)) : height * 0.3; const tx = tall ? cx : width * 0.36; const lean = -7;
  const tw = Math.max(...t.content.split('\n').map((l) => wide(glyphs, l, BIG))) * t.size; const wipe = Math.min(0.55, D * 0.16);
  const sw = Math.hypot(width, height) * 1.12; const sh = height * (tall ? 0.27 : 0.5); const sy = tall ? ty + deep / 2 + sh * 0.44 : height * 0.62; const rough = u * 0.013; const flying = 0.08;
  const strip = behind === 'round' ? [
    shape('round', 'Round of colour', cutRound(u * (tall ? 0.98 : 0.86), 12), px, tall ? top + h * 0.42 : height * 0.56, pop, { parent: 'cam-mid', in: flying, transform: { x: px, y: tall ? top + h * 0.42 : height * 0.56, scale: keys([[flying, 0], [flying + 0.38, 1, BACK]]) }, effects: under(u, 1.4) })
  ] : behind === 'strip' ? [
    { id: 'strip', name: 'Torn strip', kind: 'group', parent: 'cam-mid', still: true, smooth: true, transform: { x: keys([[flying, cx - sw * 1.05], [flying + 0.6, cx, OUT], [D, cx + u * 0.012, 'linear']]), y: sy, rotation: lean } },
    shape('strip-edge', 'Torn edge', torn(sw, sh + rough * 3, rough, 41, 'tbr'), 0, 0, '#F7F2E8', { parent: 'strip', effects: under(u, 2.2) }),
    { ...shape('strip-sheet', 'Paper', torn(sw - rough * 2, sh, rough, 57, 'tbr'), 0, 0, pop, { parent: 'strip' }), mask: true },
    ...(back ? [{ id: 'strip-picture', name: 'Picture on it', kind: 'media', parent: 'strip-sheet', transform: { x: keys([[0, -u * 0.05], [D, u * 0.05, 'linear']]), y: 0, rotation: -lean }, media: { source: back, w: Math.round(Math.max(sw, (sh + sw * 0.13) * (backRatio || 1.5))), h: Math.round(Math.max(sw / (backRatio || 1.5), sh + sw * 0.13)), fit: 'cover' }, looks: { duotone: 1, duoDark: mixColours(pop, '#2A0E00', 0.62), duoLight: mixColours(pop, '#FFFFFF', 0.42) } }] : [])
  ] : [];
  const at = flying + 0.25; const land = at + 0.62; const down = height - h / 2 + u * 0.03;
  // The line comes on a slip of paper once the picture is standing.
  const said = line.trim(); const lt = fit(glyphs, said || ' ', tall ? width * 0.76 : width * 0.36, u * 0.092, { ...HEAD, lines: tall ? 2 : 3 }); const lw = Math.max(...lt.content.split('\n').map((l) => wide(glyphs, l, HEAD))) * lt.size; const lx = tall ? cx : width * 0.25; const ly = tall ? height * 0.755 : height * 0.72; const la = Math.min(D * 0.55, Math.max(land - 0.2, cue(said || ' ', heard, land + 0.05)));
  const parts = said ? markedLines(lt.content, mark) : []; const count = said.split(/\s+/).length; const drawn = penCue(said, mark || '', heard, la + 0.2 + count * 0.07, 0).marked; const sheetH = lt.size * (1.02 * (lt.lines || 1) + 0.75);
  return { width, height, background: { color: wall, opacity: 1 }, handmade: { fps: 12, wobble: 1 }, nodes: [
    layer('cam-far', 'Camera: far', 1.07, 1.03), layer('cam-mid', 'Camera: middle', 1.09, 1.02), layer('cam-near', 'Camera: near', 1.13, 1.0),
    { id: 'news', name: 'Newsprint', kind: 'group', parent: 'cam-far', transform: { x: cx, y: cy, rotation: lean + 1 } }, ...newsprint(width, height, glyphs, wall, wallWords, 'news'),
    ...strip,
    ...(title.trim() ? [{ ...set('title', 'Title', BIG, t, tx, ty, titleColor, { parent: 'cam-mid', matte: 'title-wipe', transform: { rotation: lean }, effects: under(u, 1) }) },
      { ...shape('title-wipe', 'Wipes the title on', torn(tw * 1.3, deep * 2.6, u * 0.02, 71, 'r'), 0, 0, '#FFFFFF', { parent: 'cam-mid', still: true, transform: { rotation: lean, x: keys([[flying + 0.18, tx - tw * 1.36], [flying + 0.18 + wipe, tx, 'sine-in-out']]), y: ty } }), visible: false }] : []),
    ...(picture ? [{ id: 'picture', name: 'Picture', kind: 'media', parent: 'cam-near', in: at, media: { source: picture, w: Math.round(w), h: Math.round(h), fit: 'cover' }, looks: full ? { outline: Math.round(u * 0.012), outlineColor: '#FBF7EE' } : { ...printed(u, true) } }] : photo('picture', '', w, h, px, down, true, u, { parent: 'cam-near', in: at }))
      .map((n) => (n.id === 'picture' ? { ...n, smooth: true, effects: under(u, 2.6), transform: { x: px, y: keys([[at, height + h * 0.6], [land, down, OUT]]), rotation: keys([[at, 4], [land + 0.1, 0, OUT]]) } } : n)),
    ...(said ? [{ id: 'slip', name: 'Slip of paper', kind: 'group', smooth: true, parent: 'cam-near', in: la, transform: { x: lx, y: ly, ...slap(la, -8, -1.6) } },
      shape('slip-edge', 'Torn edge', torn(lw + lt.size * 1.25, sheetH + rough, rough * 0.7, 91), 0, 0, mixColours(slip, inkOn(slip) === '#FFFFFF' ? '#FFFFFF' : '#8A7B5C', 0.35), { parent: 'slip', effects: under(u, 1.6) }), shape('slip-sheet', 'Paper', torn(lw + lt.size * 1.1, sheetH, rough * 0.7, 97), 0, 0, slip, { parent: 'slip' }),
      { ...set('line', 'Line', HEAD, lt, 0, 0, inkOn(slip), { parent: 'slip', anim: { style: 'fade', start: la + 0.12, gap: 0.07, each: 0.08 } }), ...(parts.length ? { wordStyles: parts.map((p, i) => ({ ...p, color: inkOn(pop), marker: { color: pop, kind: 'highlight', start: drawn + i * 0.12, each: 0.35 } })) } : {}) }] : []),
    ...filmGrain(width, height, grain)
  ] };
}

/** A camera on a flat scene: everything in the group is looked at from [x, y] at a zoom, gliding from stop to stop. Never past the edges. */
function lens(id, name, width, height, stops) {
  const inside = ([t, x, y, z, e]) => { const [a, b] = [width / 2 / z, height / 2 / z]; return [t, Math.max(a, Math.min(width - a, x)), Math.max(b, Math.min(height - b, y)), z, e]; };
  const at = stops.map(inside); const of = (i) => keys(at.map((s) => [r3(s[0]), r3(s[i]), ...(s[4] ? [s[4]] : [])]));
  return { id, name, kind: 'group', smooth: true, transform: { x: width / 2, y: height / 2, anchorX: of(1), anchorY: of(2), scale: of(3) } };
}
/** Light falling on the paper: through a window, or one beam from a corner. A dark sheet with the light cut out of it, soft at the edges, drifting. */
function lightOn(kind, width, height, seconds) {
  if (kind !== 'window' && kind !== 'beam') return [];
  const u = Math.min(width, height); const [W, H] = [width * 1.7, height * 1.5]; let d = `M${r1(-W / 2)},${r1(-H / 2)}H${r1(W / 2)}V${r1(H / 2)}H${r1(-W / 2)}Z`;
  const hole = (pts) => { d += `M${pts.map(([x, y]) => `${r1(x)},${r1(y)}`).join('L')}Z`; };
  // The holes run the other way round, so they are holes.
  if (kind === 'beam') hole([[width * 0.42, -H / 2], [-width * 0.62, H / 2], [width * 0.5, H / 2], [width * 0.78, -H / 2]]);
  else { const [pw, ph, gap, slant] = [width * 0.42, height * 0.27, u * 0.05, 0.34]; for (let c = -1; c < 2; c++) for (let r = -1; r < 2; r++) { const x = c * (pw + gap); const y = r * (ph + gap) + x * slant; hole([[x - pw / 2, y - ph / 2 - (pw / 2) * slant], [x - pw / 2, y + ph / 2 - (pw / 2) * slant], [x + pw / 2, y + ph / 2 + (pw / 2) * slant], [x + pw / 2, y - ph / 2 + (pw / 2) * slant]]); } }
  return [{ ...shape('light', kind === 'beam' ? 'Beam of light' : 'Window light', svg(d), width / 2, height / 2, '#14161C', { blend: 'multiply', effects: { blur: Math.round(u * 0.024) }, transform: { x: keys([[0, width * 0.44], [seconds, width * 0.55, 'linear']]), y: height / 2, opacity: 0.5 } }), still: true, smooth: true }];
}
/** A slip of torn paper with words on it, slapped down at [x, y]. */
function slipOf(id, glyphs, said, mark, x, y, w, max, { at, from = 0, heard, sheet: color, pop, u, turn = -1.6, lines = 2, parent }) {
  if (!said.trim()) return { nodes: [], end: at, h: 0 };
  const t = fit(glyphs, said.trim(), w, max, { ...HEAD, lines }); const tw = Math.max(...t.content.split('\n').map((l) => wide(glyphs, l, HEAD))) * t.size; const h = t.size * (1.02 * (t.lines || 1) + 0.75); const rough = u * 0.009; const start = Math.max(from, cue(said, heard, at)); const count = said.trim().split(/\s+/).length; const parts = markedLines(t.content, mark || ''); const drawn = penCue(said, mark || '', heard, start + 0.2 + count * 0.07, start + 0.3 + count * 0.07);
  return { h, end: drawn.end, nodes: [{ id, name: 'Slip of paper', kind: 'group', smooth: true, ...(parent ? { parent } : {}), in: start, transform: { x, y, ...slap(start, turn * 5, turn) } },
    shape(`${id}-edge`, 'Torn edge', torn(tw + t.size * 1.25, h + rough * 1.4, rough, 91), 0, 0, mixColours(color, inkOn(color) === '#FFFFFF' ? '#FFFFFF' : '#8A7B5C', 0.35), { parent: id, effects: under(u, 1.6) }), shape(`${id}-sheet`, 'Paper', torn(tw + t.size * 1.1, h, rough, 97), 0, 0, color, { parent: id }),
    { ...set(`${id}-words`, 'Line', HEAD, t, 0, 0, inkOn(color), { parent: id, anim: { style: 'fade', start: start + 0.12, gap: 0.07, each: 0.08 } }), ...(parts.length ? { wordStyles: parts.map((q, i) => ({ ...q, color: inkOn(pop), marker: { color: pop, kind: 'highlight', start: Math.max(start + 0.25, drawn.marked) + i * 0.12, each: 0.35 } })) } : {}) }] };
}

/** Photos taped to a wall, pinned together with string, the one it is about in the middle. */
export function pinBoard({ width, height, glyphs, seconds = 4, heard, line, mark, name, label, picture, pictureRatio, pictures, ring, thread, paper, ink, pop, grain }) {
  const { u, cx, tall } = frame(width, height); const D = seconds; const ratio = Math.max(0.68, Math.min(1.35, picture && pictureRatio > 0 ? pictureRatio : 0.8)); const midY = tall ? height * 0.55 : height * 0.56; const mx = tall ? cx : width * 0.5;
  const h = Math.min(height * (tall ? 0.33 : 0.58), (width * (tall ? 0.47 : 0.3)) / ratio); const w = h * ratio; const b = u * 0.024; const foot = name.trim() ? u * 0.1 : b; const list = pictures?.length ? pictures : ['', '', '', ''];
  const places = tall ? [[0.17, 0.35, -5], [0.84, 0.34, 4], [0.16, 0.81, 4], [0.85, 0.82, -5], [0.5, 0.88, 2], [0.5, 0.3, -2]] : [[0.15, 0.34, -5], [0.85, 0.32, 5], [0.15, 0.8, 4], [0.85, 0.8, -4], [0.32, 0.86, 2], [0.68, 0.86, -3]];
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [0, -1]]; const cw = tall ? width * 0.4 : width * 0.21; const ch = cw * 0.76; const nodes = []; const string = []; const pins = []; const ends = []; const start = 0.4; const strung = Math.min(D * 0.42, start + 0.6);
  const pinAt = (id, x, y, at) => pins.push({ id, name: 'Pin', kind: 'group', parent: 'wall', in: at, transform: { x, y, scale: keys([[at, 1.9], [at + 0.17, 1, OUT]]) } }, shape(`${id}-head`, 'Head', circle(u * 0.03), 0, 0, { gradient: { type: 'radial', cx: 0.36, cy: 0.32, radius: 0.75, colors: [mixColours(thread, '#FFFFFF', 0.55), thread, mixColours(thread, '#000000', 0.35)] } }, { parent: id, effects: { ...under(u, 0.8), shadowOpacity: 0.5 } }));
  list.slice(0, 6).forEach((src, i) => {
    const [px, py, turn] = places[i]; const x = px * width; const y = py * height; const id = `photo-${i + 1}`; const at = 0.05 + i * 0.12;
    nodes.push({ id, name: `Photo ${i + 1}`, kind: 'group', smooth: true, parent: 'wall', in: at, transform: { x, y, ...slap(at, i % 2 ? 7 : -7, turn) } }, shape(`${id}-card`, 'White edge', cutOut(cw + b, ch + b, 50 + i, 0.006), 0, 0, '#F3EFE6', { parent: id, effects: lowered(u, 1.2, at) }), ...photo(`${id}-picture`, src, cw, ch, 0, 0, false, u, { parent: id }),
      shape(`${id}-tape`, 'Tape', cutOut(cw * 0.34, u * 0.045, 70 + i, 0.05), 0, -ch / 2, '#E9DFBE', { parent: id, transform: { x: 0, y: -ch / 2 - b * 0.2, rotation: i % 2 ? 5 : -4, opacity: 0.82 } }));
    const [sx, sy] = corners[i]; const from = [mx + sx * (w / 2 + b * 0.4), midY + (sy < 0 ? -h / 2 - b * 0.2 : h / 2 + foot * 0.55)]; const to = [x + Math.sign(px - 0.5) * cw * 0.04, y + (py > 0.55 ? 1 : -1) * ch * 0.12]; ends.push(to); const s = strung + i * 0.13; const d = `M${r1(from[0])},${r1(from[1])}Q${r1((from[0] + to[0]) / 2)},${r1((from[1] + to[1]) / 2 + u * 0.022)} ${r1(to[0])},${r1(to[1])}`;
    string.push({ ...pen(`string-${i + 1}`, 'String', d, thread, u * 0.0075, s, 0.3, { parent: 'wall', effects: { ...under(u, 0.6), shadowOpacity: 0.45 } }), boil: undefined, still: true }); pinAt(`pin-a${i + 1}`, from[0], from[1], s - 0.04); pinAt(`pin-b${i + 1}`, to[0], to[1], s + 0.27);
  });
  // And round the outside, from one photo to the next.
  [[0, 1], [1, 3], [3, 2], [2, 0]].forEach(([a, z], i) => { if (!ends[a] || !ends[z] || Math.max(a, z) > 3) return; const [p, q] = [ends[a], ends[z]]; string.push({ ...pen(`round-${i + 1}`, 'String', `M${r1(p[0])},${r1(p[1])}Q${r1((p[0] + q[0]) / 2)},${r1((p[1] + q[1]) / 2 + (i % 2 ? 0 : u * 0.03))} ${r1(q[0])},${r1(q[1])}`, thread, u * 0.0075, strung + 0.5 + i * 0.12, 0.35, { parent: 'wall', effects: { ...under(u, 0.6), shadowOpacity: 0.45 } }), boil: undefined, still: true }); });
  const n = fit(glyphs, name || ' ', w * 0.94, foot * 0.72, { ...PEN, lines: 1 }); const tab = label.trim() ? fit(glyphs, label.trim(), w * 0.8, u * 0.066, { ...HEAD, lines: 1 }) : null; const tw = tab ? wide(glyphs, label.trim(), HEAD) * tab.size + tab.size * 0.9 : 0; const tabAt = strung + 0.35;
  const said = slipOf('slip', glyphs, line, mark, cx, tall ? height * 0.15 : height * 0.12, width * (tall ? 0.8 : 0.6), u * 0.1, { at: Math.min(D * 0.3, 0.75), heard, sheet: '#FBF7EE', pop, u, lines: tall ? 2 : 1 }); const circled = Math.min(D * 0.72, Math.max(said.end + 0.1, tabAt + 0.4));
  return sceneOf(width, height, paper, grain, [
    lens('wall', 'Camera', width, height, [[0, cx, midY, 1.16], [D * 0.48, cx, height / 2, 1.03, 'sine-in-out'], [D, cx, midY, 1.12, 'sine-in-out']]),
    ...nodes, ...string.filter((q) => q.id.startsWith('round')),
    { id: 'main', name: 'The one in the middle', kind: 'group', smooth: true, parent: 'wall', in: start, transform: { x: mx, y: midY, ...slap(start, 8, -1.2) } },
    shape('main-card', 'White edge', cutOut(w + b * 2, h + b + foot, 33, 0.005), 0, (foot - b) / 2, '#FBF8F1', { parent: 'main', effects: lowered(u, 1.8, start) }), ...photo('picture', picture, w, h, 0, 0, false, u, { parent: 'main' }),
    ...(name.trim() ? [set('name', 'Name', PEN, n, 0, h / 2 + foot * 0.46, ink, { parent: 'main', anim: { style: 'type', by: 'letter', start: start + 0.35, gap: 0.035, each: 0.05 } })] : []),
    ...string.filter((q) => !q.id.startsWith('round')), ...pins,
    ...(tab ? [{ id: 'tab', name: 'Label', kind: 'group', smooth: true, parent: 'wall', in: tabAt, transform: { x: mx + w * 0.34, y: midY + h * 0.36, ...slap(tabAt, 14, -7) } }, shape('tab-paper', 'Its paper', cutOut(tw, tab.size * 1.5, 88, 0.03), 0, 0, ink, { parent: 'tab', effects: under(u, 1.1) }), set('label', 'Its words', HEAD, tab, 0, 0, inkOn(ink), { parent: 'tab' })] : []),
    ...(ring === 'on' ? [pen('ring', 'Drawn round it', handRing(w * 0.36, h * 0.34), thread, u * 0.014, circled, 0.5, { parent: 'wall', transform: { x: mx, y: midY - h * 0.1 } })] : []),
    ...said.nodes
  ]);
}

/** A bar grows when its number is said, if its name follows it; else when its name is. */
function barCue({ label, shown }, heard, otherwise) {
  const named = cue(label || shown, heard, null); const said = numberCue(number(shown), heard, null);
  return said != null && (named == null || (named >= said && named - said < 3)) ? said : named ?? otherwise;
}
/** Where each cut-out ends up when the camera has pulled back: far ones first, the last one biggest and in front. Shares of the frame: middle x, foot y, the box it fits in. */
const LANDING = { tall: [[0.25, 0.5, 0.58, 0.3], [0.77, 0.52, 0.52, 0.34], [0.2, 0.73, 0.46, 0.25], [0.84, 0.76, 0.38, 0.3], [0.17, 0.97, 0.42, 0.24], [0.85, 0.99, 0.38, 0.26], [0.5, 0.5, 0.36, 0.22]], wide: [[0.3, 0.66, 0.3, 0.52], [0.72, 0.68, 0.3, 0.58], [0.1, 0.72, 0.24, 0.5], [0.91, 0.74, 0.22, 0.56], [0.22, 1, 0.24, 0.5], [0.8, 1, 0.24, 0.5], [0.5, 0.6, 0.2, 0.4]] };
/** Cut-outs drop onto old paper one by one with the camera close, then it pulls back and shows them all as one picture. */
export function piecesLand({ width, height, glyphs, seconds = 5, heard, title, line, notes, pictures, colours, pop, titleColor, paper: wall, grain }) {
  const { u, cx, tall } = frame(width, height); const cy = height / 2; const D = seconds; const list = pictures?.length ? pictures.slice(0, 8) : ['', '', '']; const n = list.length; const spots = [...LANDING[tall ? 'tall' : 'wide'].slice(0, n - 1), tall ? [0.5, 1.01, 0.94, 0.56] : [0.5, 1.02, 0.46, 0.8]];
  // Each lands on its word when there is a voice, else evenly; the last one as the camera pulls back.
  const names = String(line).split(/[,;\n]+/).map((q) => q.trim()); const times = []; const early = D * 0.44;
  for (let i = 0; i < n - 1; i++) { const plain = 0.05 + (i * (early - 0.05)) / Math.max(1, n - 1); times.push(Math.max(i ? times[i - 1] + 0.08 : 0.05, Math.min(D * 0.62, names[i] ? cue(names[i], heard, plain) : plain))); }
  const back = Math.min(D * 0.66, Math.max(D * 0.4, (times[n - 2] ?? 0) + 0.3)); const hero = back + Math.min(0.2, D * 0.04); times.push(names[n - 1] ? Math.max(hero, Math.min(D * 0.74, cue(names[n - 1], heard, hero))) : hero); const settle = Math.min(D * 0.92, back + Math.max(0.8, Math.min(1.6, D * 0.27)));
  // The camera frames two at a time, always drifting a little, and glides from one pair to the next: never a jerk, never a dead stop.
  const shots = []; for (let i = 0; i < n - 1; i += 2) { if (i === n - 2 && shots.length) shots.at(-1).push(i); else shots.push(i + 1 < n - 1 ? [i, i + 1] : [i]); } if (!shots.length) shots.push([0]);
  const close = tall ? 1.26 : 1.3; const eye = (q) => { const mid = (k) => { const all = q.map((i) => (k ? spots[i][1] - spots[i][3] * 0.5 : spots[i][0])); return ((Math.min(...all) + Math.max(...all)) / 2) * (k ? height : width); }; return [mid(0), mid(1)]; };
  const stops = [[0, eye(shots[0])[0] - width * 0.03, eye(shots[0])[1] - u * 0.04, close]];
  shots.forEach((q, i) => { const [x, y] = eye(q); const next = shots[i + 1]; const leave = next ? Math.max(times[q.at(-1)] + 0.2, times[next[0]] - 0.55) : back; const from = stops.at(-1);
    if (leave > from[0] + 0.05) stops.push([leave, x + width * 0.02, y + u * 0.03, close * (1 + 0.03 * (i % 2 ? -1 : 1)), i ? 'sine-out' : 'linear']);
    if (next) { const [nx, ny] = eye(next); const start = stops.at(-1)[0]; stops.push([Math.min(back, start + Math.max(0.55, Math.min(1.1, (times[next.at(-1)] - start) * 1.1))), nx - width * 0.02, ny, close, 'sine-in-out']); } });
  stops.push([Math.max(settle, stops.at(-1)[0] + 0.1), cx, cy, 1.025, 'sine-in-out']); if (D > stops.at(-1)[0] + 0.05) stops.push([D, cx, cy, 1, 'sine-out']);
  // The wall: torn sheets of old paper laid over each other.
  const roll = dice(29); const [cols, rows] = tall ? [3, 5] : [5, 3]; const tints = [wall, mixColours(wall, '#6B4A1E', 0.16), mixColours(wall, '#FFFFFF', 0.35), wall, mixColours(wall, '#6B4A1E', 0.26), pop, mixColours(wall, '#FFFFFF', 0.15)]; const wallNodes = []; const scraps = String(notes).split(/[;\n]/).map((q) => q.trim());
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c; const [pw, ph] = [(width / cols) * (1.25 + roll() * 0.35), (height / rows) * (1.2 + roll() * 0.4)]; const x = ((c + 0.5) / cols) * width + (roll() - 0.5) * u * 0.08; const y = ((r + 0.5) / rows) * height + (roll() - 0.5) * u * 0.08; const tint = tints[(i * 3 + r) % tints.length]; const id = `sheet-${i + 1}`; const rough = u * 0.012;
    let print = ''; const step = u * 0.019; for (let ly = -ph * 0.36; ly < ph * 0.36; ly += step) { let lx = -pw * 0.38; const end = pw * (0.3 + roll() * 0.08); while (lx < end) { const w = u * (0.01 + roll() * 0.035); print += `M${r1(lx)},${r1(ly)}h${r1(Math.min(w, end - lx))}`; lx += w + u * 0.009; } }
    wallNodes.push({ id, name: 'Old paper', kind: 'group', parent: 'world', transform: { x, y, rotation: r1((roll() - 0.5) * 9) } }, { ...shape(`${id}-edge`, 'Torn edge', torn(pw + rough * 1.6, ph + rough * 1.6, rough, 200 + i), 0, 0, '#F9F4E8', { parent: id, effects: under(u, 0.7) }), still: true }, { ...shape(`${id}-paper`, 'Paper', torn(pw, ph, rough, 230 + i), 0, 0, tint, { parent: id }), still: true },
      ...(i % 2 ? [] : [{ ...shape(`${id}-print`, 'Small print', svg(print), 0, 0, null, { parent: id, transform: { opacity: 0.22 } }), still: true, stroke: { color: inkOn(tint), width: r1(u * 0.0055) } }]));
  }
  const pieces = list.map((src, i) => {
    const [px, foot, bw, bh] = spots[i]; const [w, h] = [bw * width, bh * height]; const x = px * width; const y = foot * height; const t = times[i]; const side = i % 2 ? 1 : -1; const id = `piece-${i + 1}`; const lean = i === n - 1 ? 0 : side * 1.6;
    const up = i === n - 1; const each = up ? 0.75 : 0.6;
    const T = up ? { x, y: keys([[t, y + h * 0.75], [t + each, y, OUT]]), rotation: keys([[t, 3], [t + each, 0, OUT]]) } : { x, y: keys([[t, y - u * 0.09], [t + each, y, OUT]]), opacity: keys([[t, 0], [t + 0.12, 1, 'linear']]), scale: keys([[t, 1.16], [t + each, 1, OUT]]), rotation: keys([[t, lean + side * 5], [t + each, lean, OUT]]) };
    const inner = src ? [{ id: `${id}-picture`, name: 'Picture', kind: 'media', parent: id, transform: { y: r1(-h / 2) }, media: { source: src, w: Math.round(w), h: Math.round(h), fit: 'contain', align: 'bottom' }, looks: colours === 'print' ? printed(u, true) : { outline: Math.round(u * 0.01), outlineColor: '#FBF7EE' }, effects: up ? under(u, 2) : lowered(u, 1.6, t) }] : photo(`${id}-picture`, '', Math.min(w, h * 0.8), h, 0, -h / 2, true, u, { parent: id });
    return [{ id, name: `Piece ${i + 1}`, kind: 'group', smooth: true, parent: 'world', in: t, transform: T }, ...inner];
  });
  // A scrap names the picture it is on; the one on the biggest picture is a line of its own.
  const scrapOf = (q, i) => { const [px, foot, bw] = spots[i]; const last = i === n - 1; const id = `scrap-${i + 1}`; if (!q) return [];
    if (last) return slipOf(id, glyphs, q, '', cx, height * (tall ? 0.79 : 0.84), width * (tall ? 0.74 : 0.36), u * 0.085, { at: Math.min(D - 0.6, back + 0.75), from: Math.min(D - 0.6, back + (settle - back) * 0.55), heard, sheet: '#FBF7EE', pop, u, lines: 2, parent: 'world' }).nodes;
    const at = Math.min(D - 0.4, times[i] + 0.45); const t = fit(glyphs, q, width * Math.min(bw, tall ? 0.36 : 0.2), u * 0.05, { ...BIG, lines: 2 }); const w = Math.max(...t.content.split('\n').map((l) => wide(glyphs, l, BIG))) * t.size + t.size; const h = t.size * ((t.lines || 1) + 0.8); const turn = i % 2 ? 3 : -4;
    return [{ id, name: 'Scrap', kind: 'group', parent: 'world', in: at, transform: { x: Math.max(w * 0.55, Math.min(width - w * 0.55, px * width)), y: (foot - spots[i][3] * 0.26) * height, ...slap(at, turn * 2, turn) } }, shape(`${id}-paper`, 'Its paper', torn(w, h, u * 0.007, 300 + i), 0, 0, '#F6EFDC', { parent: id, effects: under(u, 1.1) }), set(`${id}-words`, 'Its words', BIG, t, 0, 0, '#1B1915', { parent: id })]; };
  const highest = Math.min(...spots.slice(0, n - 1).map((q) => q[1] - q[3]), 1) * height; const roof = height * (tall ? 0.082 : 0.05); // Over the pieces, but never out of the frame.
  const tt = fit(glyphs, title.trim() || ' ', width * (tall ? 0.92 : 0.8), Math.max(u * 0.25, Math.min(u * (tall ? 0.4 : 0.3), (highest - roof) / 0.8)), { ...BIG, lines: 1 }); const tw = wide(glyphs, title.trim() || ' ', BIG) * tt.size; const ty = Math.max(roof + tt.size * 0.4, Math.min(height * (tall ? 0.155 : 0.17), highest - tt.size * 0.42));
  const on = Math.min(D - 0.7, back + (settle - back) * 0.6);
  const words = title.trim() ? [{ ...set('title', 'Title', BIG, tt, cx, ty, titleColor, { parent: 'world', matte: 'title-wipe', effects: under(u, 0.8) }) }, { ...shape('title-wipe', 'Wipes the title on', torn(tw * 1.3, tt.size * 1.8, u * 0.02, 71, 'r'), 0, 0, '#FFFFFF', { parent: 'world', still: true, transform: { x: keys([[on, cx - tw * 1.36], [on + 0.65, cx, 'sine-in-out']]), y: ty } }), visible: false }] : [];
  // Behind the pieces, so that nothing it is about is written over.
  return { width, height, background: { color: wall, opacity: 1 }, handmade: { fps: 12, wobble: 1 }, nodes: [lens('world', 'Camera', width, height, stops), ...wallNodes, ...words, ...pieces.flatMap((q, i) => [...q, ...scrapOf(scraps[i], i)]), ...filmGrain(width, height, grain)] };
}

const number = (v) => { const m = String(v).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/); return m ? Number(m[0]) : 0; };
/** Two to five things side by side as cut-out bars, each to its true height, with the last in colour. */
export function paperBars({ width, height, glyphs, seconds = 4, heard, line, mark, bars, note, paper, ink, pop, grain }) {
  const { u, cx, tall } = frame(width, height); const D = seconds;
  const list = String(bars).split(/[\n;]+/).map((s) => s.trim()).filter(Boolean).slice(0, 5).map((s) => { const i = s.indexOf(':'); const [label, rest] = i < 0 ? ['', s] : [s.slice(0, i).trim(), s.slice(i + 1).trim()]; const [shown, real] = rest.split('=').map((x) => x.trim()); return { label, shown, value: Math.max(0, number(real ?? shown)) }; });
  if (!list.length) list.push({ label: '', shown: '1', value: 1 });
  const most = Math.max(...list.map((b) => b.value)) || 1; const n = list.length; const span = Math.min(width * 0.86, u * 0.44 * n); const each = span / n; const bw = each * 0.62; const floor = height * (tall ? 0.8 : 0.84);
  const head = headline('line', glyphs, line, mark, cx, tall ? height * 0.17 : height * 0.13, width * 0.86, u * (tall ? 0.15 : 0.1), { at: 0.2, color: ink, pop, heard, lines: tall ? 3 : 1, maxH: height * (tall ? 0.18 : 0.14) });
  const H = floor - height * (tall ? 0.41 : 0.36); const start = Math.min(D * 0.3, 0.85); const gap = Math.min(0.75, (D * 0.45) / n);
  const roll = dice(4); let base = `M${r1(cx - span / 2 - u * 0.02)},${r1(floor)}`; for (let i = 1; i <= 8; i++) base += `L${r1(cx - span / 2 - u * 0.02 + ((span + u * 0.04) * i) / 8)},${r1(floor + (roll() - 0.5) * u * 0.008)}`;
  const nodes = [pen('floor', 'Line under', base, ink, u * 0.008, start - 0.35, 0.35)]; let lastTop = null;
  list.forEach((b, i) => {
    const x = cx - span / 2 + each * (i + 0.5); const a = Math.max(0.3, Math.min(D - 0.8, barCue(b, heard, start + i * gap))); const h = Math.max(u * 0.006, (b.value / most) * H); const last = i === n - 1; const grow = 0.25 + 0.65 * (b.value / most);
    const t = fit(glyphs, b.shown, each * 0.95, u * 0.12, { ...HEAD, lines: 1 }); const l = fit(glyphs, b.label || ' ', each * 0.92, u * 0.078, { ...PEN, lines: 2 }); const up = a + grow;
    nodes.push({ ...shape(`bar-${i + 1}`, `Bar ${i + 1}`, h > u * 0.04 ? cutOut(bw, h, 80 + i, Math.min(0.014, 0.014 * (h / bw))) : rect(bw, h), x, floor - h / 2, last ? pop : ink, { in: a, transform: { x, y: floor, anchorY: r1(h / 2), scaleY: keys([[a, 0.02], [up, 1, OUT]]) } }), effects: under(u, 0.7) },
      set(`value-${i + 1}`, 'Number', HEAD, t, x, floor - h - t.size * 0.62, ink, { in: a, transform: { y: keys([[a, floor - t.size * 0.28], [up, floor - h - t.size * 0.28, OUT]]) } }),
      set(`label-${i + 1}`, 'Name', PEN, l, x, floor + u * 0.025 + l.size * (0.5 + 0.5 * ((l.lines || 1) - 1)), ink, { in: a, anim: { style: 'fade', start: a, gap: 0.06, each: 0.1 } }));
    if (last) lastTop = [x - bw * 0.62, floor - h * 0.62, up];
  });
  if (note.trim() && n > 1) { const t = fit(glyphs, note, span / n * 0.95, u * 0.09, { ...PEN, lines: 3 }); const x = cx - span / 2 + each * (n - 1.55); const y = floor - H * 0.55; const a = Math.min(D * 0.78, lastTop[2] + 0.1); nodes.push(set('note', 'Note', PEN, t, x, y, ink, { in: a, anim: { style: 'type', by: 'letter', start: a, gap: 0.03, each: 0.05 }, transform: { rotation: -5 } }), ...handArrow('arrow', [x + u * 0.02, y + t.size * (0.5 * t.lines + 0.35)], [lastTop[0], lastTop[1] + H * 0.32], -0.3, ink, u * 0.0085, a + 0.45)); }
  return sceneOf(width, height, paper, grain, [...nodes, ...(head.node ? [head.node] : [])]);
}

/** Where the look goes: thirds of the photo. */
const SPOTS = { tl: [0.24, 0.2], tc: [0.5, 0.2], tr: [0.76, 0.2], cl: [0.24, 0.5], cc: [0.5, 0.5], cr: [0.76, 0.5], bl: [0.24, 0.82], bc: [0.5, 0.82], br: [0.76, 0.82] };
/** A photo as big as the frame, someone standing in it. They go; the camera glides to one place, and a pen rings it. */
export function insidePhoto({ width, height, glyphs, seconds = 6, heard, line, mark, after, afterMark, name, picture, pictureRatio, people, peopleRatio, side, spot, paper, ink, pop, grain }) {
  const { u, cx, tall } = frame(width, height); const cy = height / 2; const D = seconds; const [kx, ky] = SPOTS[spot] || SPOTS.bl; const rx = width * (tall ? 0.27 : 0.15); const ry = height * (tall ? 0.115 : 0.2);
  // The whole ring stays in the picture.
  const [sx, sy] = [Math.max(rx * 1.2, Math.min(width - rx * 1.2, kx * width)), Math.max(ry * 1.35, Math.min(height - ry * 1.35, ky * height))];
  // The second line is the turn: everything leads up to it, and it leaves time to look.
  const turn = Math.max(D * 0.3, Math.min(D * 0.78, cue(after || ' ', heard, D * 0.58))); const gone = Math.max(D * 0.2, turn - 0.75); const there = Math.min(D - 0.35, turn + Math.min(1.3, D * 0.2)); const close = tall ? 1.42 : 1.5;
  const h = height * (tall ? 0.56 : 0.8); const ratio = people && peopleRatio > 0 ? peopleRatio : 0.6; const wide_ = Math.min(h * ratio, width * (tall ? 0.7 : 0.42)); const high = wide_ / ratio; const right = side !== 'left'; const px = right ? width - wide_ * 0.5 - width * 0.03 : wide_ * 0.5 + width * 0.03; const off = right ? width + wide_ * 0.75 : -wide_ * 0.75; const py = height - high / 2 + u * 0.02;
  const top = height * (tall ? 0.17 : 0.14); const first = slipOf('slip', glyphs, line, mark, cx, top, width * (tall ? 0.8 : 0.6), u * 0.1, { at: Math.min(D * 0.2, 0.6), heard, sheet: '#FBF7EE', pop, u, lines: tall ? 2 : 1 });
  const second = slipOf('slip-after', glyphs, after, afterMark, cx, ky < 0.35 ? height * 0.84 : top, width * (tall ? 0.8 : 0.6), u * 0.1, { at: turn, from: turn, heard, sheet: '#FBF7EE', pop, u, turn: 1.4, lines: tall ? 2 : 1 });
  const ringAt = Math.min(D - 0.6, turn + 0.55);
  const n = fit(glyphs, name.trim() || ' ', width * 0.3, u * 0.085, { ...PEN, lines: 1 }); const half = width / 2 / (close * 1.03); const seen = Math.max(half, Math.min(width - half, sx)); const room = half - (wide(glyphs, name.trim() || ' ', PEN) * n.size) / 2 - u * 0.04; const nx = Math.max(seen - room, Math.min(seen + room, sx + (kx > 0.5 ? -1 : 1) * width * (tall ? 0.3 : 0.24))); const ny = sy - (ky < 0.3 ? -1 : 1) * height * (tall ? 0.145 : 0.24); const said = Math.min(D - 0.4, ringAt + 0.45);
  const leave = after.trim() ? [{ t: gone, y: 0 }] : [];
  return { width, height, background: { color: ink, opacity: 1 }, handmade: { fps: 12, wobble: 1 }, nodes: [
    lens('room', 'Camera', width, height, [[0, cx, cy, 1.1], [turn, cx, cy, 1.03, 'sine-out'], [there, sx, sy, close, 'sine-in-out'], ...(D > there + 0.05 ? [[D, sx, sy, close * 1.03, 'sine-out']] : [])]),
    ...photo('picture', picture, width, height, cx, cy, false, u, { parent: 'room', still: true }),
    { ...shape('dim', 'Everything else goes dark', cover(width * 1.6, height * 1.6), sx, sy, { gradient: { type: 'radial', cx: 0.5, cy: 0.5, radius: 0.5, colors: ['#FFFFFF', '#F4EFE6', '#4A453E', '#2B2824'] } }, { parent: 'room', blend: 'multiply', transform: { x: sx, y: sy, opacity: keys([[turn, 0], [there, 1, 'sine-in-out']]) } }), still: true },
    ...photo('people', people, wide_, high, px, py, true, u, { parent: 'room', in: 0.1, ...(leave.length ? { out: Math.min(D, gone + 0.95) } : {}) }).map((q) => (q.id === 'people' ? { ...q, name: 'Standing in it', smooth: true, effects: under(u, 2.4), transform: { x: leave.length ? keys([[0.1, px], [gone, px], [gone + 0.95, off, 'sine-in']]) : px, y: keys([[0.1, height + high * 0.6], [0.8, py, OUT]]), rotation: keys([[0.1, right ? 4 : -4], [0.85, 0, OUT]]) } } : q)),
    pen('ring', 'Drawn round it', handRing(rx, ry), pop, u * 0.013, ringAt, 0.6, { parent: 'room', transform: { x: sx, y: sy } }),
    ...(name.trim() ? [set('name', 'Written by it', PEN, n, nx, ny, pop, { parent: 'room', in: said, anim: { style: 'type', by: 'letter', start: said, gap: 0.035, each: 0.05 }, transform: { rotation: -5 } })] : []),
    ...first.nodes.map((q) => (q.id === 'slip' && after.trim() ? { ...q, out: turn } : q)), ...second.nodes, ...filmGrain(width, height, grain)
  ] };
}

const pic = (label, hint) => ({ key: 'picture', label, type: 'picture', value: '', hint });
const GRAIN = { key: 'grain', label: 'Film grain', type: 'choice', value: 'fine', columns: 3, options: [['off', 'Off'], ['fine', 'Fine'], ['strong', 'Strong']] };
const COLOURS = [col('pop', 'Colour', '#FFC928'), col('paper', 'Paper', '#EFE6D3'), col('ink', 'Ink', '#1B1915'), GRAIN];
const maybe = (...a) => ({ ...say_(...a), optional: true });
const lined = (line, mark) => [maybe('line', 'Line', line), maybe('mark', 'Highlight these words', mark)];

/** What the gallery offers and the panel edits. */
export const EXPLAINER_SCENES = {
  paperCollage: { label: 'Paper collage', description: 'One huge word on old newsprint, a torn strip of colour, and your cut-out standing in front of it.', duration: 4, build: paperCollage,
    fields: [maybe('title', 'Big word', 'Gone'), maybe('line', 'Line', 'Nobody saw it happen'), maybe('mark', 'Highlight these words', 'Nobody'), { ...pic('Picture', 'A picture that is cut out looks best.') }, { ...pic('Picture on the strip', 'A place or a background. It takes the strip\'s colour.'), key: 'back' },
      { key: 'behind', label: 'Behind them', type: 'choice', value: 'strip', columns: 3, options: [['strip', 'Torn strip'], ['round', 'Round'], ['none', 'Nothing']] }, { key: 'colours', label: 'Picture', type: 'choice', value: 'full', columns: 2, options: [['full', 'Full colour'], ['print', 'Black and white']] },
      { key: 'wallWords', label: 'Words on the wall', type: 'text', value: 'The whole story' }, col('pop', 'Colour', '#FFC928'), col('titleColor', 'Big word colour', '#FBF1EA'), col('paper', 'Wall', '#1D1B1A'), col('ink', 'Slip of paper', '#FBF7EE'), GRAIN] },
  piecesLand: { label: 'Pieces land', description: 'Your cut-outs drop onto old paper one by one, then the camera pulls back and shows them all.', duration: 6, build: piecesLand,
    fields: [maybe('title', 'Big word', 'The whole story'), { key: 'pictures', label: 'Cut-outs, far to near', type: 'pictures', value: [], max: 8, hint: 'The last one is the biggest, in front.' }, { ...maybe('line', 'When each lands, with commas', ''), hint: 'A word from the voice for each picture.' }, { ...maybe('notes', 'A note on each picture', ''), hint: 'In the same order, a semicolon between them.', max: 200 },
      { key: 'colours', label: 'Pictures', type: 'choice', value: 'full', columns: 2, options: [['full', 'Full colour'], ['print', 'Black and white']] }, col('pop', 'Colour', '#D8432B'), col('titleColor', 'Big word colour', '#1B1915'), col('paper', 'Old paper', '#DCC79C'), GRAIN] },
  pinBoard: { label: 'Pin board', description: 'Photos taped to a wall and joined with red string, the one it is about in the middle.', duration: 5, build: pinBoard, light: 'window',
    fields: [...lined('Nobody knew where it was', 'Nobody'), maybe('name', 'Written under it', 'Last seen here'), maybe('label', 'Label', 'Missing'), pic('In the middle'), { key: 'pictures', label: 'Photos around it', type: 'pictures', value: [], max: 6 }, { key: 'ring', label: 'Pen ring', type: 'choice', value: 'on', columns: 2, options: [['off', 'Off'], ['on', 'On']] },
      col('thread', 'String', '#C8281E'), col('pop', 'Highlighter', '#FFC928'), col('paper', 'Wall', '#CFCAC0'), col('ink', 'Ink', '#1B1915'), GRAIN] },
  insidePhoto: { label: 'Inside a photo', description: 'Someone stands in a photo that fills the frame. They leave, the camera glides to one place, and a pen rings it.', duration: 7, build: insidePhoto,
    fields: [...lined('They looked around and left', 'left'), maybe('after', 'Second line', 'It was there all along'), maybe('afterMark', 'Highlight these words in it', 'all along'), maybe('name', 'Written by the ring', 'here'), pic('Photo', 'A room or a place. It fills the frame.'), { ...pic('Standing in it', 'Someone cut out looks best.'), key: 'people' },
      { key: 'side', label: 'They stand on the', type: 'choice', value: 'right', columns: 2, options: [['left', 'Left'], ['right', 'Right']] }, { key: 'spot', label: 'Where the camera goes', type: 'choice', value: 'bl', columns: 3, options: [['tl', 'Top left'], ['tc', 'Top'], ['tr', 'Top right'], ['cl', 'Left'], ['cc', 'Middle'], ['cr', 'Right'], ['bl', 'Bottom left'], ['bc', 'Bottom'], ['br', 'Bottom right']] }, ...COLOURS] },
  paperPerson: { label: 'Cut-out person', description: 'Someone cut out in black and white on a round of colour, named with a hand-drawn arrow.', duration: 4, build: paperPerson,
    fields: [...lined('Almost nobody knew her name', 'nobody'), maybe('name', 'Name', 'This is her'), pic('Picture', 'A picture that is cut out looks best.'), ...COLOURS] },
  paperPhoto: { label: 'Photo on paper', description: 'A black and white photo slapped down on paper, with a date and a pen ring.', duration: 4, build: paperPhoto,
    fields: [...lined('It all started here', 'here'), maybe('date', 'Date or place', '21 August 1911'), maybe('note', 'Note in pen', ''), pic('Photo'), { key: 'ring', label: 'Pen ring', type: 'choice', value: 'off', columns: 2, options: [['off', 'Off'], ['on', 'On']] }, ...COLOURS] },
  emptyFrame: { label: 'Gone from the wall', description: 'A framed picture is taken off the wall, and only its outline is left.', duration: 4, build: emptyFrame,
    fields: [...lined('Then one day it was gone', 'gone'), maybe('name', 'Written where it was', 'missing'), pic('Picture'), { key: 'crowd', label: 'People come to look', type: 'choice', value: 'off', columns: 2, options: [['off', 'Off'], ['on', 'On']], hint: 'On: the picture is already gone, and a crowd looks at the empty wall.' }, ...COLOURS] },
  paperMap: { label: 'Paper map', description: 'The way between places drawn on a paper map, each one on a tab.', duration: 5, build: paperMap,
    fields: [...lined('It travelled across Europe', 'across Europe'), { key: 'places', label: 'Places, in order', type: 'text', value: 'Paris, Florence', hint: 'Cities or countries, with commas between.' }, maybe('note', 'Note', ''), ...COLOURS] },
  paperBars: { label: 'Paper chart', description: 'Cut-out bars growing to their true heights, the last one in colour.', duration: 4, build: paperBars,
    fields: [...lined('See the difference', 'difference'), { key: 'bars', label: 'Bars', type: 'text', value: 'Before: 12; After: 48', hint: 'A name, a colon, a number. A semicolon between bars.' }, maybe('note', 'Note', ''), ...COLOURS] }
};
// Light over any of them: under the grain, over all the rest.
Object.values(EXPLAINER_SCENES).forEach((def) => {
  const { build, light = 'off' } = def; delete def.light;
  def.fields = [...def.fields.slice(0, -1), { key: 'light', label: 'Light', type: 'choice', value: light, columns: 3, options: [['off', 'Even'], ['window', 'Window'], ['beam', 'Beam']] }, def.fields.at(-1)];
  def.build = (o) => { const s = build(o); const over = lightOn(o.light, o.width, o.height, o.seconds || def.duration); if (!over.length) return s; const at = s.nodes.at(-1)?.id === 'film-grain' ? -1 : s.nodes.length; return { ...s, nodes: [...s.nodes.slice(0, at), ...over, ...s.nodes.slice(at)] }; };
});
export const EXPLAINER_FONT = { font: HEAD.font, weight: HEAD.weight, fonts: FONTS };
