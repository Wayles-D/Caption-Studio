/**
 * IDEAS, SHOWN (V2.9.133): six ways to show what is being said when there is
 * no footage of it. A list becomes blocks that stack up, things that belong
 * together are joined by lines, pictures spin round a word, a shape sends its
 * own outline outwards, points turn over in a window, a photo grows into a
 * collage. Each part of them lands on its own words when there is a voice.
 *
 * All of it is ordinary parts (the blocks are flat faces placed in depth, so
 * they need no graphics chip), and one colour family runs through each.
 */
import { keys } from './props.js';
import { mixColours } from '../keyframes.js';
import { cue, timesFor, filledTimes, plainWord } from './voice.js';
import { torn } from './storyScenes.js';
import { cutRound } from './explainerScenes.js';
import { fit, widthOf, shape, rect, circle, cover, light, frame, inkOn, say_, col, OUT } from './fullScenes.js';

const HEAD = { font: 'Instrument Sans Narrow', weight: 700, track: -0.02 };
const BIG = { font: 'Newsreader', weight: 800, track: -0.03 };
const FONTS = [{ font: HEAD.font, weight: HEAD.weight, face: 'bold' }, { font: BIG.font, weight: BIG.weight, face: 'bold' }];
const SETTLE = 'cubic-bezier(0.2, 1.25, 0.35, 1)';
const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;
const svg = (d) => ({ type: 'svg', d });
const maybe = (...a) => ({ ...say_(...a), optional: true });
const wide = (glyphs, s, face) => widthOf(glyphs, s, face.track, face.font, face.weight);

/** What was typed as a list: one thing between semicolons (or commas, when there are none). */
export function listOf(text, max) {
  const s = String(text ?? ''); return s.split(/[;\n]/.test(s) ? /[;\n]+/ : /,+/).map((q) => q.trim()).filter(Boolean).slice(0, max);
}
/** When each of them comes: as it is said, else evenly; never out of order, all in with time to be seen. */
export function arrivals(list, heard, seconds, { from = 0.15, share = 0.62, rest = 0.7 } = {}) {
  const last = Math.max(from, Math.min(seconds * share, seconds - rest)); const limit = Math.max(from, seconds - Math.min(rest, seconds * 0.3)); const out = [];
  // Each is looked for after the one before it, so "Body" said twice is two places.
  let after = 0;
  list.forEach((words, i) => {
    const plain = from + ((last - from) * i) / Math.max(1, list.length - 1 || 1); const rest_ = (heard || []).filter((h) => h.t >= after); const at = cue(words, rest_, null);
    if (at !== null) after = at + 0.2;
    const next = Math.max(i ? out[i - 1] + 0.08 : 0, at ?? (heard?.length && i ? Math.max(plain, out[i - 1] + 0.3) : plain)); out.push(r3(Math.min(limit, next)));
  });
  return out;
}
/** Words in one of the two faces, their middle at (x, y). */
const words = (id, name, face, t, x, y, color, { anim, transform = {}, align = 'center', ...rest } = {}) => ({
  id, name, kind: 'text', ...rest, transform: { x: r1(x), y: r1(y + t.size * 0.34), ...transform },
  text: { content: t.content, font: face.font, size: t.size, weight: face.weight, ...(face === BIG ? { italic: false } : {}), color, align, tracking: face.track, lineHeight: 1.04 }, ...(anim ? { textAnim: { in: anim } } : {})
});
const rise = (start, by = 'word') => ({ style: 'rise', by, order: 'start', start: r3(start), each: 0.45, gap: by === 'word' ? 0.09 : 0.03 });
const under = (u, k = 1) => ({ shadowColor: '#000000', shadowOpacity: 0.3, shadowBlur: Math.round(u * 0.03 * k), shadowX: 0, shadowY: Math.round(u * 0.016 * k) });
const media = (id, name, source, w, h, rest = {}, fits = 'cover') => ({ id, name, kind: 'media', ...rest, media: { source, w: Math.round(w), h: Math.round(h), fit: fits, ...(rest.align ? { align: rest.align } : {}) } });
/** A picture, or a quiet card where one goes. */
const picture = (id, name, source, w, h, tone, rest = {}) => (source ? media(id, name, source, w, h, rest) : shape(id, name, rect(w, h, Math.min(w, h) * 0.06), 0, 0, tone, rest));

// --- Blocks that stack up ---------------------------------------------------------------------------

export function stackUp({ width, height, glyphs, seconds = 6, heard, items, top, title, back, c1, c2, c3, c4 }) {
  const f = frame(width, height); const { u, tall } = f; const list = listOf(items, 8); const all = list.length ? list : ['One']; const n = all.length; const times = arrivals(all, heard, seconds);
  const head = top === 'words' ? !!title.trim() : top === 'each'; const room = height * (tall ? 0.62 : head ? 0.62 : 0.8); const cx = !tall && head ? width * 0.67 : f.cx; const cy = head ? height * (tall ? 0.57 : 0.5) : f.cy;
  const W = tall ? width * 0.74 : Math.min(width * (head ? 0.42 : 0.56), height * 0.95); const h = Math.min(u * 0.16, W * 0.2, room / (Math.max(n, 3) + 0.6)); const d = W * 0.42; const step = h * 1.03;
  const palette = [c1, c2, c3, c4]; const colourOf = (i) => (i === n - 1 && n > 2 ? c1 : i === 0 ? c1 : i === 1 ? c2 : palette[2 + (i % 2)]);
  const size = Math.min(h * 0.5, ...all.map((q) => (W * 0.72) / Math.max(1, wide(glyphs, q, HEAD)))); const nodes = [];
  // The pile grows downwards and slides up as it does, so its middle stays in the middle.
  const slide = [[0, 0]]; for (let i = 1; i < n; i++) { const y = -(i * step) / 2; const from = Math.max(times[i], slide.at(-1)[0] + 0.01); slide.push([from, slide.at(-1)[1], 'linear'], [r3(from + 0.45), r1(y), OUT]); }
  const drift = keys([[0, -30], [Math.max(1, seconds), -17, 'sine-in-out']]);
  nodes.push({ id: 'pile', name: 'The pile', kind: 'group', transform: { x: r1(cx), y: r1(cy), rotateX: -15, rotateY: drift } }, { id: 'pile-slide', name: 'Making room', kind: 'group', parent: 'pile', transform: { y: keys(slide.map(([t, y, e]) => [r3(t), y, ...(e ? [e] : [])])) } });
  all.forEach((label, i) => {
    const id = `block-${i + 1}`; const t = times[i]; const land = r3(t + 0.5); const color = colourOf(i); const ink = inkOn(color); const side = i % 2 ? 1 : -1; const y = i * step; const bump = times[i + 1]; const front = `${id}-front`; // What is written on the front is part of it, so it is always over it.
    const face = (name, w, hh, x, yy, z, rx, ry, k, more = {}) => shape(`${id}-${name}`, `Its ${name}`, rect(w + 1, hh + 1), 0, 0, k, { parent: id, transform: { x: r1(x), y: r1(yy), z: r1(z), ...(rx ? { rotateX: rx } : {}), ...(ry ? { rotateY: ry } : {}) }, ...more });
    nodes.push({ id, name: `Block ${i + 1}`, kind: 'group', parent: 'pile-slide', in: t, transform: {
      x: keys([[t, r1(side * width * 0.62)], [land, 0, OUT]]), y: keys([[t, r1(y + h * 2.6)], [land, y, SETTLE], ...(bump !== undefined && bump + 0.36 > land ? [[r3(Math.max(land, bump + 0.36)), y, 'linear'], [r3(Math.max(land, bump + 0.36) + 0.08), r1(y - h * 0.05), OUT], [r3(Math.max(land, bump + 0.36) + 0.3), y, 'sine-in-out']] : [])]),
      rotateX: keys([[t, 26], [land, 0, OUT]]), rotateY: keys([[t, side * 34], [land, 0, OUT]]), rotation: keys([[t, side * -14], [land, 0, OUT]])
    } },
    face('left side', d, h, -W / 2, 0, 0, 0, 90, mixColours(color, '#000000', 0.35), { out: land }), face('underside', W, d, 0, h / 2, 0, 89, 0, mixColours(color, '#000000', 0.45), { out: land }),
    face('top', W, d, 0, -h / 2, 0, 89, 0, mixColours(color, '#FFFFFF', 0.22)), face('side', d, h, W / 2, 0, 0, 0, 90, mixColours(color, '#000000', 0.32)),
    face('front', W, h, 0, 0, -d / 2, 0, 0, color), face('edge', W, Math.max(2, h * 0.03), 0, -h / 2 + h * 0.015, -0.5, 0, 0, mixColours(color, '#FFFFFF', 0.5), { parent: front }),
    words(`${id}-number`, 'Its number', HEAD, { content: String(i + 1).padStart(2, '0'), size: Math.round(h * 0.26) }, -W / 2 + h * 0.46, 0, ink, { parent: front, transform: { z: -1, opacity: 0.6 } }),
    words(`${id}-words`, 'Its words', HEAD, { content: label, size: Math.floor(size) }, -W / 2 + h * 0.92, 0, ink, { parent: front, align: 'left', transform: { z: -1 } }));
  });
  const bg = [shape('glow', 'Glow', circle(Math.max(width, height) * 1.25), cx, cy, light(mixColours(back, c1, 0.42)), { transform: { opacity: 0.9 } })]; const over = []; const ink = inkOn(back);
  if (head) {
    const [hx, hy] = tall ? [f.cx, height * 0.15] : [width * 0.2, f.cy]; const maxW = tall ? width * 0.84 : width * 0.29;
    if (top === 'words') over.push(words('title', 'Title', BIG, fit(glyphs, title, maxW, u * 0.17, { ...BIG, lines: tall ? 2 : 4, maxH: height * (tall ? 0.18 : 0.6) }), hx, hy - (tall ? u * 0.05 : 0), ink, { anim: rise(0.05) }));
    else {
      // One size for all of them, so that only the words change.
      const one = Math.min(u * 0.2, ...all.map((q) => fit(glyphs, q, maxW, u * 0.2, { ...BIG, lines: 1 }).size));
      all.forEach((label, i) => { const end = i < n - 1 ? times[i + 1] : undefined; const more = { in: times[i], ...(end !== undefined ? { out: end } : {}) };
        over.push(words(`title-${i + 1}`, `Title ${i + 1}`, BIG, { content: label, size: one }, hx, hy, ink, { ...more, anim: rise(times[i], 'letter') }), words(`count-${i + 1}`, `Count ${i + 1}`, HEAD, { content: `${String(i + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}`, size: Math.round(u * 0.03) }, hx, hy - one * 0.78, mixColours(back, ink, 0.6), more)); });
    }
  }
  return { width, height, background: { color: back, opacity: 1 }, nodes: [...bg, ...nodes, ...over] };
}

// --- Things joined by lines -------------------------------------------------------------------------

/** Where up to eight labels go, in shares of the frame; and which one each is joined to. */
const WEB = {
  tall: [[0.29, 0.22], [0.6, 0.37], [0.72, 0.17], [0.28, 0.52], [0.72, 0.56], [0.3, 0.7], [0.7, 0.75], [0.33, 0.85]],
  wide: [[0.2, 0.28], [0.44, 0.48], [0.66, 0.24], [0.2, 0.72], [0.74, 0.62], [0.52, 0.82], [0.86, 0.4], [0.84, 0.86]],
  from: [-1, 0, 1, 1, 1, 4, 4, 5]
};
/** Round a middle in a tall frame: above and below it, never beside it, where there is no room. */
const HUB = (() => { const [tl, tr, bl, br, t, b] = [[0.27, 0.32], [0.73, 0.3], [0.27, 0.68], [0.73, 0.7], [0.5, 0.17], [0.5, 0.83]]; return [[], [t], [t, b], [tl, tr, b], [tl, tr, br, bl], [t, tr, br, bl, tl], [t, tr, br, b, bl, tl], [[0.72, 0.15], [0.74, 0.34], br, b, bl, [0.26, 0.34], [0.28, 0.15]]]; })();
export function ideaWeb({ width, height, glyphs, seconds = 6, heard, middle, items, back, pop, line }) {
  const { u, tall, cx, cy } = frame(width, height); const hub = middle.trim(); const list = listOf(items, hub ? 7 : 8); const all = [...(hub ? [hub] : []), ...(list.length ? list : ['One'])]; const n = all.length; const nodes = []; const labels = [];
  const times = arrivals(all, heard, seconds); const ring = n - 1; const round = HUB[Math.min(ring, 7)]; const at = all.map((_, i) => {
    if (!hub) return WEB[tall ? 'tall' : 'wide'][i].map((v, k) => v * (k ? height : width));
    if (!i) return [cx, cy]; if (tall) return [round[i - 1][0] * width, round[i - 1][1] * height]; const a = -Math.PI / 2 + ((i - 1) / ring) * Math.PI * 2 + (ring % 2 ? 0 : Math.PI / ring); return [cx + Math.cos(a) * width * 0.35, cy + Math.sin(a) * height * 0.35];
  });
  const maxW = width * (tall ? 0.4 : 0.24); const size = Math.min(u * 0.07, ...all.slice(hub ? 1 : 0).map((q) => fit(glyphs, q, maxW * 0.8, u * 0.07, { ...HEAD, lines: 2 }).size)); const ink = inkOn(pop);
  // It is seen from close by while there is little of it, and from farther off as it fills up, a moment before there is more; never quite still.
  const eye = (k) => { const q = at.slice(0, k + 1); const mid = (j) => (Math.min(...q.map((p) => p[j])) + Math.max(...q.map((p) => p[j]))) / 2; const far = Math.max((Math.max(...q.map((p) => p[0])) - Math.min(...q.map((p) => p[0])) + maxW * 1.15) / width, (Math.max(...q.map((p) => p[1])) - Math.min(...q.map((p) => p[1])) + u * 0.4) / height); return [mid(0), mid(1), Math.max(1, Math.min(1.5, 0.94 / far))]; };
  const stops = [[0, ...eye(0)]]; for (let i = 1; i < n; i++) { const p = eye(i); const start = Math.max(times[i] - 0.5, stops.at(-1)[0]); stops.push([start, ...stops.at(-1).slice(1, 4), 'linear'], [Math.max(start + 0.2, times[i] + 0.08), ...p, 'sine-in-out']); }
  { const [x, y, z] = eye(n - 1); stops.push([Math.max(seconds, stops.at(-1)[0] + 0.1), x, y, z * 0.97, 'sine-in-out']); } const of = (k) => keys(stops.map((s) => [r3(s[0]), r3(s[k]), ...(s[4] ? [s[4]] : [])]));
  nodes.push({ id: 'web', name: 'Camera', kind: 'group', transform: { x: cx, y: cy, anchorX: of(1), anchorY: of(2), scale: of(3) } });
  all.forEach((label, i) => {
    const t = times[i]; const from = hub ? (i ? 0 : -1) : WEB.from[i]; const [x, y] = at[i]; const main = hub && !i;
    if (from >= 0) {
      // The line sets out just before the words are said and brings them.
      const start = Math.max(times[from] + 0.05, t - 0.28); const [ax, ay] = at[from];
      nodes.push({ ...shape(`line-${i}`, `Line ${i}`, svg(`M${r1(ax)},${r1(ay)}L${r1(x)},${r1(y)}`), 0, 0, null, { parent: 'web', in: r3(start) }), stroke: { color: line, width: Math.max(2, r1(u * 0.0045)), trimStart: 0, trimEnd: keys([[r3(start), 0], [r3(start + 0.4), 1, OUT]]) } });
    }
    const s = main ? fit(glyphs, label, width * (tall ? 0.36 : 0.24), u * 0.09, { ...BIG, lines: 2, ...(tall ? {} : { maxH: u * 0.125 }) }) : fit(glyphs, label, maxW * 0.8, size, { ...HEAD, lines: 2 }); const face = main ? BIG : HEAD; const rows = s.lines || 1;
    const w = Math.max(...s.content.split('\n').map((q) => wide(glyphs, q, face))) * s.size; const pad = s.size * (main ? 0.9 : 0.75); const bw = w + pad * 2; const bh = s.size * (rows * 1.04 + (main ? 1.1 : 0.95)); const id = `label-${i + 1}`; const on = i ? r3(t + 0.08) : t;
    labels.push({ id, name: label, kind: 'group', parent: 'web', in: on, transform: { x: r1(x), y: r1(y), scaleX: keys([[on, 0.2], [r3(on + 0.4), 1, OUT]]), scaleY: keys([[on, 0.7], [r3(on + 0.35), 1, OUT]]) } },
      shape(`${id}-box`, 'Its box', rect(bw, bh, main ? bh / 2 : 0), 0, 0, main ? inkOn(back) : pop, { parent: id }), words(`${id}-words`, 'Its words', face, { ...s, size: s.size }, 0, 0, main ? inkOn(inkOn(back)) : ink, { parent: id, transform: { opacity: keys([[on, 0], [r3(on + 0.18), 1, 'linear']]) } }));
  });
  return { width, height, background: { color: back, opacity: 1 }, nodes: [...nodes, ...labels] };
}

// --- Pictures spinning round a word -----------------------------------------------------------------

export function spinRing({ width, height, glyphs, seconds = 5, heard, line, word, pictures, back, ink, colours }) {
  const { u, tall, cx, cy } = frame(width, height); const far = Math.hypot(width, height) / 2; const list = pictures?.length ? pictures : ['', '', '', '']; const D = seconds; const nodes = []; const tone = mixColours(back, ink, 0.14);
  const hole = u * (tall ? 0.36 : 0.27); const turnAt = word.trim() ? Math.min(D * 0.8, Math.max(0.5, cue(word, heard, D * 0.55))) : null; let r = hole; let k = 0;
  for (let ring = 0; ring < 4 && r < far * 1.02; ring++) {
    const size = u * (0.12 + ring * 0.05); const mid = r + size * 0.62; const count = Math.max(6, Math.round((Math.PI * 2 * mid) / (size * 1.55))); const way = ring % 2 ? -1 : 1; const id = `ring-${ring + 1}`; const start = ring * 0.12;
    // A quick turn as they arrive, then an even drift.
    nodes.push({ id, name: `Ring ${ring + 1}`, kind: 'group', in: start, transform: { x: cx, y: cy, rotation: keys([[start, way * -95], [start + 1.1, 0, OUT], [Math.max(D, start + 1.2), r1(way * Math.max(3, D * 4.5)), 'linear']]), scale: keys([[start, 0.55], [start + 1.1, 1, OUT]]), opacity: keys([[start, 0], [start + 0.3, colours === 'soft' ? 0.55 : 1, 'linear']]) } });
    for (let i = 0; i < count; i++) { const a = (i / count) * 360; const rad = (a * Math.PI) / 180; const w = size * (i % 3 === 1 ? 0.78 : 1.16); nodes.push(picture(`${id}-${i + 1}`, `Picture ${i + 1}`, list[(k + i) % list.length], w, size * 0.84, tone, { parent: id, transform: { x: r1(Math.sin(rad) * mid), y: r1(-Math.cos(rad) * mid), rotation: r1(a) } })); }
    k += count + 1; r = mid + size * 0.62;
  }
  const room = hole * 1.66; const flat = (id, name, color, more) => shape(id, name, cover(width, height), cx, cy, color, more); const over = [];
  if (line.trim()) over.push(words('line', 'Line', HEAD, fit(glyphs, line, room, u * 0.12, { ...HEAD, lines: 3, maxH: hole * 1.1 }), cx, cy, ink, { ...(turnAt ? { out: turnAt } : {}), anim: rise(0.35) }));
  // The word turns the light off behind it.
  if (turnAt) { over.unshift(flat('dark', 'The light goes out', ink, { in: turnAt, transform: { opacity: colours === 'soft' ? 0.85 : 0.72 } }), shape('dark-middle', 'Dark round the word', circle(hole * 2.3), cx, cy, light(ink), { in: turnAt })); const s = fit(glyphs, word, room, u * 0.24, { ...BIG, lines: 2, maxH: hole * 1.3 }); over.push(words('word', 'The word', BIG, s, cx, cy, back, { in: turnAt, transform: { scale: keys([[turnAt, 0.8], [r3(turnAt + 0.4), 1, OUT], [Math.max(D, turnAt + 0.5), 1.05, 'linear']]) } })); }
  return { width, height, background: { color: back, opacity: 1 }, nodes: [...nodes, ...over] };
}

// --- A shape's own outline, travelling outwards ------------------------------------------------------

export function echoShape({ width, height, glyphs, seconds = 4, heard, line, picture: src, pictureRatio, back, c1, c2 }) {
  const { u, tall, cx } = frame(width, height); const said = line.trim(); const cy = height * (said ? (tall ? 0.43 : 0.42) : 0.5); const R = pictureRatio > 0 ? pictureRatio : 1; const h = Math.min(height * (said ? 0.4 : 0.46), (width * 0.62) / R); const w = h * R; const far = Math.hypot(width, height);
  const looks = { echo: keys([[0, 0], [Math.min(1.1, seconds * 0.4), Math.round(far), 'cubic-bezier(0.3, 0, 0.3, 1)']]), echoGap: Math.round(u * 0.055), echoFlow: 0.6, echoColor: c1, echoColor2: c2 }; const nodes = [];
  const T = { x: cx, y: cy, scale: keys([[0, 0.7], [0.6, 1, SETTLE], [Math.max(seconds, 0.7), 1.06, 'linear']]) };
  // The one that echoes lies under a clean copy, so that its shadow falls on the first band.
  if (src) nodes.push(media('echo', 'What travels outwards', src, w, h, { transform: T, looks }, 'contain'), media('picture', 'Picture', src, w, h, { transform: T, effects: under(u, 1.4) }, 'contain'));
  else { const star = { type: 'star', points: 5, w: Math.round(h * 0.9), h: Math.round(h * 0.9), inner: 0.55 }; nodes.push(shape('echo', 'What travels outwards', star, cx, cy, c1, { transform: T, looks }), shape('picture', 'Shape', star, cx, cy, back, { transform: T, effects: under(u, 1.4) })); }
  if (said) { const s = fit(glyphs, said, width * 0.8, u * 0.15, { ...BIG, lines: tall ? 3 : 1, maxH: height * 0.24 }); const rows = s.lines || 1; const y = height * (tall ? 0.8 : 0.84); const at = cue(said, heard, Math.min(0.5, seconds * 0.2)); const bw = Math.max(...s.content.split('\n').map((q) => wide(glyphs, q, BIG))) * s.size + s.size * 1.1; const bh = s.size * (rows * 1.04 + 0.7);
    nodes.push({ id: 'said', name: 'Words', kind: 'group', in: at, transform: { x: cx, y: r1(y), scale: keys([[at, 0.86], [r3(at + 0.4), 1, OUT]]) } }, shape('said-box', 'Behind the words', rect(bw, bh, s.size * 0.24), 0, 0, back, { parent: 'said' }), words('line', 'Line', BIG, s, 0, 0, inkOn(back), { parent: 'said', anim: rise(at) })); }
  return { width, height, background: { color: back, opacity: 1 }, nodes };
}

// --- Points turning over in a window -----------------------------------------------------------------

export function numberedPages({ width, height, glyphs, seconds = 6, heard, items, title, pictures, back, bar, page }) {
  const { u, tall, cx, cy } = frame(width, height); const list = listOf(items, 12); const all = list.length ? list : ['One']; const n = all.length; const times = arrivals(all, heard, seconds, { from: 0.1, share: 0.8, rest: 0.8 }); times[0] = Math.min(times[0], 0.35);
  const W = width * (tall ? 0.86 : 0.66); const H = Math.min(height * 0.74, tall ? W * 1.16 : W * 0.64); const b = u * 0.068; const edge = Math.max(3, u * 0.006); const ink = inkOn(page); const paleBar = inkOn(bar); const nodes = []; const inW = W - edge * 4; const inH = H - b - edge * 4; const py = b / 2 + edge;
  const grey = '#C9C6BD'; const hi = '#F7F5EF'; const lo = '#6E6B63';
  // Its frame is raised the way windows were then: light on the top left, dark on the bottom right.
  const ground = height * 0.72; const hill = (y, h1, h2) => svg(`M-20,${r1(y)}C${r1(width * 0.25)},${r1(y - h1)} ${r1(width * 0.55)},${r1(y + h2)} ${r1(width + 20)},${r1(y - h1 * 0.5)}L${r1(width + 20)},${height + 20}L-20,${height + 20}Z`);
  nodes.push(shape('sky', 'Sky', cover(width, height), cx, cy, { gradient: { type: 'linear', angle: 90, colors: [back, mixColours(back, '#FFFFFF', 0.62)] } }), shape('hill-far', 'Far hill', hill(ground, u * 0.24, u * 0.1), 0, 0, mixColours(back, '#2F6B3A', 0.62)), shape('hill', 'Hill', hill(ground + u * 0.13, -u * 0.12, -u * 0.16), 0, 0, mixColours(back, '#3F8F3F', 0.82)));
  nodes.push({ id: 'window', name: 'Window', kind: 'group', transform: { x: cx, y: cy, scale: keys([[0, 0.9], [0.4, 1, OUT], [Math.max(seconds, 0.5), 1.05, 'linear']]) } },
    shape('window-dark', 'Dark edge', rect(W + edge * 2, H + edge * 2), edge * 0.6, edge * 0.6, lo, { parent: 'window', effects: under(u, 1.8) }), shape('window-light', 'Light edge', rect(W + edge, H + edge), -edge * 0.5, -edge * 0.5, hi, { parent: 'window' }), shape('window-body', 'Frame', rect(W, H), 0, 0, grey, { parent: 'window' }),
    shape('window-bar', 'Title bar', rect(W - edge * 2, b), 0, r1(-H / 2 + b / 2 + edge), { gradient: { type: 'linear', angle: 0, colors: [bar, mixColours(bar, '#FFFFFF', 0.35)] } }, { parent: 'window' }));
  const name = title.trim(); if (name) nodes.push(words('window-name', 'Its name', HEAD, { content: name, size: Math.min(Math.round(b * 0.5), fit(glyphs, name, W * 0.62, b * 0.5, HEAD).size) }, -W / 2 + b * 0.5, -H / 2 + b / 2 + edge, paleBar, { parent: 'window', align: 'left' }));
  ['close', 'big', 'small'].forEach((id, i) => { const x = W / 2 - edge * 2 - b * 0.42 - i * b * 0.78; const y = -H / 2 + b / 2 + edge; const s = b * 0.64; const m = s * 0.24; const d = id === 'close' ? `M${-m},${-m}L${m},${m}M${m},${-m}L${-m},${m}` : id === 'big' ? `M${-m},${-m}H${m}V${m}H${-m}Z` : `M${-m},${m}H${m * 0.6}`;
    nodes.push(shape(`button-${id}`, 'Button', rect(s, s), r1(x), r1(y), grey, { parent: 'window', effects: { shadowColor: lo, shadowOpacity: 1, shadowBlur: 0, shadowX: Math.round(edge * 0.5), shadowY: Math.round(edge * 0.5) } }), { ...shape(`button-${id}-mark`, 'Its mark', svg(d), r1(x), r1(y), null, { parent: 'window' }), stroke: { color: '#22211F', width: Math.max(2, r1(b * 0.06)) } }); });
  nodes.push(shape('page', 'Page', rect(inW, inH), 0, r1(py), page, { parent: 'window' }), shape('page-shape', 'The page\'s edge', rect(inW, inH), 0, r1(py), '#FFFFFF', { parent: 'window', visible: false }), { id: 'pages', name: 'Pages', kind: 'group', parent: 'window', matte: 'page-shape', transform: {} });
  const go = Math.min(0.42, Math.max(0.16, ...[seconds / n / 2.4])); const big = Math.min(inH * 0.24, u * 0.16);
  all.forEach((label, i) => {
    const id = `page-${i + 1}`; const t = i ? times[i] : 0; const next = times[i + 1]; const src = pictures?.[i]; const end = next === undefined ? null : next + go * 0.5;
    // Into the page and through it: the old one rushes past, the new one comes up from inside.
    const scale = [...(i ? [[t, 0.24], [r3(t + go), 1, OUT]] : [[0, 1]])]; const still = scale.at(-1)[0]; if (next !== undefined) { const leave = Math.max(still + 0.02, next); scale.push([r3(leave), 1.04, 'linear'], [r3(leave + go * 0.5), 3.4, 'cubic-in']); } else scale.push([Math.max(seconds, still + 0.05), 1.05, 'linear']);
    const fade = [...(i ? [[t, 0], [r3(t + go * 0.55), 1, 'linear']] : [[0, 1]])]; if (next !== undefined) { const leave = Math.max(fade.at(-1)[0] + 0.01, next + go * 0.12); fade.push([r3(leave), 1, 'linear'], [r3(leave + go * 0.36), 0, 'linear']); }
    const s = fit(glyphs, label, inW * 0.84, src ? big * 0.72 : big, { ...BIG, lines: 2, maxH: inH * 0.42 }); const wy = src ? inH * 0.33 : 0; const num = Math.round(u * 0.055);
    nodes.push({ id, name: `Page ${i + 1}`, kind: 'group', parent: 'pages', in: t, ...(end !== null ? { out: r3(Math.max(end, still + 0.03 + go * 0.5)) } : {}), motionBlur: { shutter: 360, samples: 12 }, transform: { y: r1(py), scale: keys(scale), opacity: keys(fade) } },
      ...(src ? [media(`${id}-picture`, 'Its picture', src, inW * 0.8, inH * 0.56, { parent: id, transform: { y: r1(-inH * 0.1) } }, 'contain')] : []),
      words(`${id}-number`, 'Its number', HEAD, { content: `${i + 1}`, size: num }, -inW / 2 + num * 1.1, -inH / 2 + num * 1.2, mixColours(page, ink, 0.55), { parent: id, align: 'left' }),
      words(`${id}-words`, 'Its words', BIG, s, 0, wy, ink, { parent: id }));
  });
  return { width, height, background: { color: back, opacity: 1 }, nodes };
}

// --- A photo that grows into a collage ----------------------------------------------------------------

export function photoGrows({ width, height, glyphs, seconds = 5, heard, line, when, picture: photo, pictureRatio, cut, cutRatio, pictures, pop, colours, paper }) {
  const { u, tall, cx, cy } = frame(width, height); const D = seconds; const list = (pictures || []).slice(0, 6); const names = listOf(when, 6); const nodes = []; const grey = colours === 'print'; const disc = u * (tall ? 0.86 : 0.78);
  const lineAt = Math.min(D * 0.3, 0.45); const round = lineAt + Math.min(0.35, D * 0.08); const plain = arrivals(list.map((_, i) => names[i] || ' '), names.length ? heard : null, D, { from: round + 0.25, share: 0.62, rest: 0.8 });
  // The photo and the one cut out of it lie exactly over each other when they are the same picture.
  const same = cut && Math.abs(Math.log((pictureRatio || 1) / (cutRatio || 1))) < 0.03; const cw = same ? width : Math.min(width * 0.9, height * 0.82 * (cutRatio || 0.7)); const ch = same ? height : cw / (cutRatio || 0.7); const foot = same ? cy : height - ch / 2 + 2;
  const edge = Math.round(u * 0.011); const push = { x: cx, y: cy, anchorX: cx, anchorY: cy, scale: keys([[0, 1.02], [D, 1.09, 'sine-in-out']]) };
  nodes.push({ id: 'all', name: 'Camera', kind: 'group', smooth: true, transform: push });
  nodes.push(photo ? media('photo', 'Photo', photo, width, height, { parent: 'all', still: true, transform: { x: cx, y: cy }, looks: grey ? { duotone: 1, duoDark: '#15130F', duoLight: '#F3ECDD' } : undefined }) : shape('photo', 'Photo', cover(width, height), cx, cy, { gradient: { type: 'linear', angle: 90, colors: [mixColours(paper, '#000000', 0.35), mixColours(paper, '#000000', 0.62)] } }, { parent: 'all', still: true }));
  // What is behind them quietens, and one round of colour comes up in its place.
  nodes.push(shape('quiet', 'Quiet behind', cover(width * 1.1, height * 1.1), cx, cy, '#14110C', { parent: 'all', still: true, transform: { opacity: keys([[lineAt, 0], [round + 0.4, 0.42, 'sine-in-out']]) } }));
  const rx = width * (tall ? 0.42 : 0.44); const ry = height * (tall ? 0.33 : 0.42); nodes.push(shape('round', 'Round of colour', cutRound(disc, 41), rx, ry, pop, { parent: 'all', in: round, transform: { scale: keys([[round, 0.1], [r3(round + 0.5), 1, SETTLE]]), rotation: keys([[round, -30], [r3(round + 0.5), -7, OUT]]) } }));
  const places = tall ? [[0.2, 0.2, 0.4, 0.26, -7], [0.82, 0.24, 0.36, 0.24, 6], [0.15, 0.74, 0.34, 0.2, 5], [0.85, 0.7, 0.34, 0.22, -6], [0.5, 0.11, 0.34, 0.17, 3], [0.55, 0.92, 0.5, 0.14, -3]] : [[0.16, 0.3, 0.24, 0.46, -6], [0.84, 0.3, 0.24, 0.44, 5], [0.16, 0.8, 0.24, 0.34, 4], [0.86, 0.8, 0.24, 0.34, -5], [0.34, 0.16, 0.18, 0.28, 3], [0.68, 0.15, 0.18, 0.26, -4]];
  const pieceOf = (src, i) => { const [px, py, pw, ph, lean] = places[i]; const t = plain[i]; const id = `piece-${i + 1}`; const side = px < 0.5 ? -1 : 1; return media(id, `Piece ${i + 1}`, src, pw * width, ph * height, { parent: 'all', in: t, transform: { x: keys([[t, r1((px + side * 0.24) * width)], [r3(t + 0.5), r1(px * width), OUT]]), y: keys([[t, r1((py + 0.05) * height)], [r3(t + 0.5), r1(py * height), OUT]]), rotation: keys([[t, lean + side * 16], [r3(t + 0.5), lean, SETTLE]]) }, looks: { outline: edge, outlineColor: '#FBF7EE', ...(grey ? { duotone: 1, duoDark: '#15130F', duoLight: '#F3ECDD' } : {}) }, effects: under(u, 0.8) }, 'contain'); };
  const behind = list.map((src, i) => [src, i]).filter(([, i]) => i < 2 || i === 4); const front = list.map((src, i) => [src, i]).filter(([, i]) => i === 2 || i === 3 || i === 5);
  nodes.push(...behind.map(([src, i]) => pieceOf(src, i)));
  const who = { parent: 'all', still: true, transform: { x: cx, y: r1(foot) } }; const cutLooks = { outline: keys([[lineAt, 0], [r3(lineAt + 0.3), edge, OUT]]), outlineColor: pop, ...(grey ? { duotone: 1, duoDark: '#15130F', duoLight: '#F3ECDD' } : {}) };
  if (cut) nodes.push(media('person', 'Cut out of it', cut, cw, ch, { ...who, ...(same ? {} : { in: lineAt, transform: { x: cx, y: keys([[lineAt, r1(foot + ch * 0.5)], [r3(lineAt + 0.6), r1(foot), OUT]]) } }), looks: cutLooks }, same ? 'cover' : 'contain'));
  else if (!photo) {
    // Before a picture is chosen: a plain figure and two cards, so that it can be seen what goes where.
    const s = u * (tall ? 0.9 : 0.6); const figure = svg(`M${r1(-s * 0.62)},0C${r1(-s * 0.6)},${r1(-s * 0.5)} ${r1(-s * 0.3)},${r1(-s * 0.56)} ${r1(-s * 0.13)},${r1(-s * 0.62)}C${r1(-s * 0.36)},${r1(-s * 0.86)} ${r1(-s * 0.26)},${r1(-s * 1.25)} 0,${r1(-s * 1.25)}C${r1(s * 0.26)},${r1(-s * 1.25)} ${r1(s * 0.36)},${r1(-s * 0.86)} ${r1(s * 0.13)},${r1(-s * 0.62)}C${r1(s * 0.3)},${r1(-s * 0.56)} ${r1(s * 0.6)},${r1(-s * 0.5)} ${r1(s * 0.62)},0Z`);
    if (!list.length) nodes.push(...[0, 1].map((i) => { const [px, py, pw, ph, lean] = places[i]; const t = plain[i] ?? r3(round + 0.3 + i * Math.min(0.6, D * 0.12)); return shape(`card-${i + 1}`, 'A picture goes here', rect(pw * width * 0.8, ph * height * 0.7), 0, 0, mixColours(paper, pop, i * 0.25), { parent: 'all', in: t, transform: { x: r1(px * width), y: r1(py * height), rotation: keys([[t, lean * 3], [r3(t + 0.5), lean, SETTLE]]) }, effects: under(u, 0.8) }); }));
    nodes.push(shape('person', 'Someone goes here', figure, cx, height + 2, mixColours(paper, '#000000', 0.22), { parent: 'all', still: true, looks: { outline: cutLooks.outline, outlineColor: pop } }));
  }
  nodes.push(...front.map(([src, i]) => pieceOf(src, i)));
  if (line.trim()) { const at = Math.min(D - 0.6, cue(line, heard, round + 0.3)); const s = fit(glyphs, line, width * (tall ? 0.8 : 0.5), u * 0.11, { ...BIG, lines: 2 }); const rows = s.lines || 1; const bw = Math.max(...s.content.split('\n').map((q) => wide(glyphs, q, BIG))) * s.size + s.size * 1.2; const bh = s.size * (rows * 1.04 + 0.8); const y = height * (tall ? 0.8 : 0.86);
    nodes.push({ id: 'slip', name: 'Slip of paper', kind: 'group', in: at, transform: { x: cx, y: r1(y), rotation: keys([[at, -7], [r3(at + 0.4), -1.5, OUT]]), scale: keys([[at, 1.2], [r3(at + 0.4), 1, OUT]]), opacity: keys([[at, 0], [r3(at + 0.1), 1, 'linear']]) } }, shape('slip-paper', 'Its paper', torn(bw, bh, u * 0.008, 52), 0, 0, paper, { parent: 'slip', effects: under(u) }), words('line', 'Line', BIG, s, 0, 0, inkOn(paper), { parent: 'slip' })); }
  return { width, height, background: { color: '#14110C', opacity: 1 }, handmade: { fps: 12, wobble: 1 }, nodes };
}

// --- Words with pills and pictures among them -----------------------------------------------------------

export function wordsAndPictures({ width, height, glyphs, seconds = 4, heard, line, pills, before, pictures, back, ink, pop }) {
  const { u, tall, cx, cy } = frame(width, height); const said = (line.trim() || ' ').split(/\s+/).slice(0, 24); const list = pictures || []; const places = listOf(before, 6).map(plainWord);
  // Several words can share a pill: each run of them is found once.
  const plain = said.map(plainWord); const pillOf = plain.map(() => -1); listOf(pills, 6).forEach((p, k) => { const want = p.split(/\s+/).map(plainWord).filter(Boolean); const at = want.length ? plain.findIndex((_, i) => want.every((w, j) => plain[i + j] === w && pillOf[i + j] < 0)) : -1; if (at >= 0) want.forEach((_, j) => { pillOf[at + j] = k; }); });
  const found = heard?.length ? timesFor(said.join(' '), heard) : null; const each = Math.min(0.22, (seconds * 0.5) / said.length); const times = found ? filledTimes(found).map((t) => Math.max(0, Math.min(seconds - 0.4, t - 0.1))) : said.map((_, i) => 0.1 + i * each);
  const tokens = []; const taken = new Set();
  said.forEach((w, i) => {
    const pic = places.findIndex((p, k) => !taken.has(k) && p === plain[i]); if (pic >= 0) { taken.add(pic); tokens.push({ kind: 'picture', src: list[pic], n: pic + 1, t: times[i], w: () => 1.3 }); }
    const last = tokens.at(-1); if (pillOf[i] >= 0 && last?.pill === pillOf[i]) last.content += ` ${w}`; else tokens.push({ kind: 'word', content: w, pill: pillOf[i], t: times[i], w() { return wide(glyphs, this.content, HEAD) + (this.pill >= 0 ? 0.7 : 0); } });
  });
  const space = 0.26; const row = 1.24; const maxW = width * 0.86; const maxH = height * (tall ? 0.6 : 0.7);
  const setAt = (size) => { const rows = [[]]; let x = 0; tokens.forEach((k) => { const w = k.w() * size; if (x && x + w > maxW) { rows.push([]); x = 0; } rows.at(-1).push([k, w]); x += w + space * size; }); return rows; };
  let size = u * 0.17; while (size > 12 && (setAt(size).length * row * size > maxH || tokens.some((k) => k.w() * size > maxW))) size *= 0.95;
  size = Math.round(size); const rows = setAt(size); const nodes = [];
  rows.forEach((r, q) => { let x = cx - (r.reduce((a, [, w]) => a + w, 0) + (r.length - 1) * space * size) / 2; const y = cy + (q - (rows.length - 1) / 2) * row * size;
    r.forEach(([k, w]) => { const id = `part-${nodes.length + 1}`; const t = r3(k.t); const mid = x + w / 2; x += w + space * size; const box = k.kind === 'picture' || k.pill >= 0;
      nodes.push({ id, name: k.kind === 'picture' ? `Picture ${k.n}` : k.content, kind: 'group', in: t, transform: { x: r1(mid), y: keys([[t, r1(y + size * (box ? 0 : 0.35))], [r3(t + 0.4), r1(y), OUT]]), ...(box ? { scale: keys([[t, 0.3], [r3(t + 0.4), 1, SETTLE]]) } : {}), opacity: keys([[t, 0], [r3(t + 0.18), 1, 'linear']]) } });
      if (k.kind === 'picture') nodes.push(shape(`${id}-picture`, 'Its picture', rect(w, size * 0.94, size * 0.24), 0, 0, k.src ? { media: k.src, fit: 'cover' } : mixColours(back, pop, 0.4), { parent: id }));
      else { if (k.pill >= 0) nodes.push(shape(`${id}-pill`, 'Its pill', rect(w, size * 1.08, size * 0.54), 0, 0, pop, { parent: id })); nodes.push(words(`${id}-words`, 'Its words', HEAD, { content: k.content, size }, 0, 0, k.pill >= 0 ? inkOn(pop) : ink, { parent: id })); }
    }); });
  return { width, height, background: { color: back, opacity: 1 }, nodes };
}

// --- A logo that draws itself ------------------------------------------------------------------------------

export function logoDraws({ width, height, glyphs, seconds = 4, heard, picture: src, pictureRatio, word, back, line, ink }) {
  const { u, cx, tall } = frame(width, height); const said = word.trim(); const R = pictureRatio > 0 ? pictureRatio : 1; const h = Math.min(u * 0.46, (width * 0.7) / R); const w = h * R; const cy = height * (said ? (tall ? 0.45 : 0.42) : 0.5);
  const drawn = Math.min(1.3, seconds * 0.4); const filled = drawn + Math.min(0.7, seconds * 0.2); const T = { x: cx, y: r1(cy) }; const nodes = [];
  const it = (id, name, more) => (src ? media(id, name, src, w, h, more, 'contain') : shape(id, name, { type: 'star', points: 5, w: Math.round(h * 0.9), h: Math.round(h * 0.9), inner: 0.55 }, cx, cy, line, more));
  // First only its edge (the logo itself hidden in the colour of the ground), then the real one comes up from its foot.
  nodes.push(it('edge', 'Its edge', { transform: T, out: r3(filled + 0.35), looks: { duotone: 1, duoDark: back, duoLight: back, trace: keys([[0, 0], [drawn, 1, 'sine-in-out']]), traceWidth: Math.max(2, r1(u * 0.005)), traceColor: line } }));
  nodes.push({ ...it('logo', 'Logo', { in: r3(drawn), matte: 'rising', transform: { ...T, scale: keys([[drawn, 1], [filled, 1.04, 'sine-out'], [r3(filled + 0.3), 1, 'sine-in-out']]) } }) }, { ...shape('rising', 'Fills it up', rect(w * 1.3, h * 1.3), cx, cy, '#FFFFFF', { transform: { x: cx, y: keys([[drawn, r1(cy + h * 1.3)], [filled, r1(cy), 'sine-in-out']]) } }), visible: false });
  if (said) { const s = fit(glyphs, said, width * 0.8, u * 0.13, { ...BIG, lines: 2 }); const at = Math.min(seconds - 0.4, cue(said, heard, filled)); nodes.push(words('name', 'Name', BIG, s, cx, cy + h / 2 + s.size * (s.lines > 1 ? 1.6 : 1.1), ink, { anim: rise(Math.max(0, at), 'letter') })); }
  return { width, height, background: { color: back, opacity: 1 }, nodes };
}

// --- Things that melt into one ------------------------------------------------------------------------------

export function meltIntoOne({ width, height, glyphs, seconds = 5, heard, items, one, back, color }) {
  const { u, cx, cy, tall } = frame(width, height); const list = listOf(items, 8); const all = list.length ? list : ['One']; const n = all.length; const times = arrivals(all, heard, seconds, { from: 0.1, share: 0.4, rest: 2 }); const said = one.trim(); const nodes = [];
  const last = times.at(-1) + 0.45; const go = Math.min(seconds - 0.9, Math.max(last, said ? cue(said, heard, seconds * 0.6) - 0.5 : seconds * 0.55)); const met = Math.min(seconds - 0.3, go + 0.75); const d = u * (n > 6 ? 0.25 : n > 4 ? 0.28 : 0.31); const ink = inkOn(color); const size = Math.min(d * 0.24, ...all.map((q) => fit(glyphs, q, d * 0.78, d * 0.24, { ...HEAD, lines: 2 }).size));
  const [rx, ry] = tall ? [width * 0.33, height * 0.25] : [width * 0.3, height * 0.34]; const big = u * 0.62;
  nodes.push({ id: 'drops', name: 'Drops', kind: 'group', transform: {}, looks: { melt: Math.max(4, Math.min(120, Math.round(u * 0.035))) } });
  nodes.push(shape('one', 'All of them', circle(big), cx, cy, color, { parent: 'drops', in: r3(go), transform: { scale: keys([[go, 0.05], [met, 0.94, 'sine-in-out'], [r3(met + 0.25), 1.05, 'sine-out'], [r3(met + 0.55), 1, 'sine-in-out']]) } }));
  const labels = [];
  all.forEach((label, i) => { const a = -Math.PI / 2 + (i / n) * Math.PI * 2; const [x, y] = n === 1 ? [cx, cy] : [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; const t = times[i]; const id = `drop-${i + 1}`; const start = Math.max(r3(t + 0.45), go);
    // Each is drawn in, the ones drawn in last setting out a little later.
    const from = r3(start + (i % 3) * 0.05); const way = (p, c) => keys([[from, r1(p)], [Math.max(from + 0.1, met), r1(c), 'cubic-in']]);
    nodes.push(shape(id, `Drop ${i + 1}`, circle(d), x, y, color, { parent: 'drops', in: t, transform: { x: way(x, cx), y: way(y, cy), scale: keys([[t, 0.05], [r3(t + 0.4), 1, SETTLE]]) } }));
    labels.push(words(`${id}-words`, 'Its words', HEAD, fit(glyphs, label, d * 0.78, size, { ...HEAD, lines: 2 }), 0, 0, ink, { in: r3(t + 0.1), out: r3(from + 0.35), transform: { x: way(x, cx), y: keys([[from, r1(y + size * 0.34)], [Math.max(from + 0.1, met), r1(cy + size * 0.34), 'cubic-in']]), opacity: keys([[r3(t + 0.1), 0], [r3(t + 0.3), 1, 'linear'], [from, 1, 'linear'], [r3(from + 0.3), 0, 'linear']]) } })); });
  nodes.push(...labels); if (said) nodes.push(words('one-words', 'What they make', BIG, fit(glyphs, said, big * 0.78, u * 0.14, { ...BIG, lines: 3, maxH: big * 0.6 }), cx, cy, ink, { in: r3(met - 0.15), anim: rise(met - 0.1) }));
  return { width, height, background: { color: back, opacity: 1 }, nodes };
}

const text = (key, label, value, hint, more = {}) => ({ key, label, type: 'text', value, hint, max: 260, ...more });
const pic = (key, label, hint, more = {}) => ({ key, label, type: 'picture', value: '', hint, ...more });
const some = (label, max, hint) => ({ key: 'pictures', label, type: 'pictures', value: [], max, hint });

/** What the gallery offers and the panel edits. */
export const IDEA_SCENES = {
  stackUp: { label: 'Blocks stack up', description: 'A list as solid blocks that fly in and stack, one for each thing you say.', duration: 6, build: stackUp,
    fields: [text('items', 'One on each block', 'Hook; Story; Proof; The ask', 'Up to eight, a semicolon between them.'), { key: 'top', label: 'At the top', type: 'choice', value: 'each', columns: 3, options: [['each', 'Each one, big'], ['words', 'Your words'], ['none', 'Nothing']] }, { ...maybe('title', 'Your words', 'How it is built'), hint: 'Shown when "Your words" is picked.' }, col('back', 'Behind it', '#101A3A'), col('c1', 'First and last', '#4C7DFF'), col('c2', 'Second', '#9FC0FF'), col('c3', 'Light ones', '#EEF2FB'), col('c4', 'Dark ones', '#25356B')] },
  ideaWeb: { label: 'Ideas joined up', description: 'Labels joined by lines that draw themselves, each arriving as it is said.', duration: 6, build: ideaWeb,
    fields: [text('items', 'The labels', 'The cuts; The colours; The sound; The words; The pace', 'Up to eight, a semicolon between them.'), { ...maybe('middle', 'In the middle', ''), hint: 'Fill this in and all the others are joined to it.' }, col('back', 'Behind it', '#F4F3F0'), col('pop', 'Labels', '#E4421E'), col('line', 'Lines', '#8C8881')] },
  spinRing: { label: 'Pictures spin round', description: 'Your pictures turn in rings round your words, then the light goes out on the word that matters.', duration: 5, build: spinRing,
    fields: [maybe('line', 'The words', 'Some people wait'), maybe('word', 'Then this word', 'years'), some('Pictures', 24, 'Six or more look best; fewer are used again.'), { key: 'colours', label: 'Pictures', type: 'choice', value: 'soft', columns: 2, options: [['soft', 'Soft'], ['full', 'Full colour']] }, col('back', 'Light', '#F7F6F3'), col('ink', 'Dark', '#0B0C0F')] },
  echoShape: { label: 'Outlines spread out', description: 'Bands in the shape of your cut-out travel outwards until they fill the frame.', duration: 4, build: echoShape,
    fields: [pic('picture', 'Picture', 'A picture that is cut out: the bands follow its edge.'), maybe('line', 'Words', ''), col('c1', 'First band', '#2457F5'), col('c2', 'Second band', '#BFD0FF'), col('back', 'Behind it', '#F7F6F3')] },
  numberedPages: { label: 'Points in a window', description: 'An old computer window that dives from one numbered point into the next.', duration: 8, build: numberedPages,
    fields: [text('items', 'The points', 'Contrast; Balance; Rhythm; Space', 'Up to twelve, a semicolon between them.'), maybe('title', 'Name of the window', 'What good design does'), some('A picture for each point', 12, 'In the same order. Leave it empty for words only.'), col('back', 'Sky', '#4E8FD0'), col('bar', 'Title bar', '#1B2A8C'), col('page', 'Page', '#FFFFFF')] },
  wordsAndPictures: { label: 'Words and pictures', description: 'A line of words where some sit in a pill and small pictures stand between them.', duration: 4, build: wordsAndPictures,
    fields: [text('line', 'The line', 'Turn one idea into a video people finish'), { ...maybe('pills', 'In a pill', 'one idea; finish'), hint: 'Words from the line, a semicolon between them.' }, { ...maybe('before', 'A picture before', 'video'), hint: 'A word from the line for each picture.' }, some('The pictures', 6, 'In the same order.'), col('back', 'Behind it', '#F4F5F7'), col('ink', 'Words', '#101318'), col('pop', 'Pills', '#2457F5')] },
  logoDraws: { label: 'Logo draws itself', description: 'A line runs round your logo, then it fills with its own colours.', duration: 4, build: logoDraws,
    fields: [pic('picture', 'Your logo', 'One with a see-through background: the line follows its edge.'), maybe('word', 'Name', ''), col('back', 'Behind it', '#101318'), col('line', 'Line', '#8FB2FF'), col('ink', 'Name colour', '#FFFFFF')] },
  meltIntoOne: { label: 'Melt into one', description: 'Drops with a word on each run together and become one thing.', duration: 5, build: meltIntoOne,
    fields: [text('items', 'On the drops', 'Captions; Cuts; Sound; Motion; Voice', 'Up to eight, a semicolon between them.'), maybe('one', 'What they become', 'One video'), col('back', 'Behind it', '#F2EFE8'), col('color', 'Drops', '#14342B')] },
  photoGrows: { label: 'Photo grows', description: 'A photo gets a drawn edge round the person in it, a round of colour behind, then pieces arrive about them.', duration: 5, build: photoGrows,
    fields: [pic('picture', 'Photo', 'It fills the frame.'), pic('cut', 'The same photo, cut out', 'Pick the photo here, then press "Cut out its background": it stays exactly in place.', { whole: true }), some('Pieces that arrive', 6, 'Things that belong to the story. Cut out looks best.'), { ...maybe('when', 'When each piece arrives', ''), hint: 'A word from the voice for each, a semicolon between them.', max: 200 }, maybe('line', 'Words', ''), { key: 'colours', label: 'Pictures', type: 'choice', value: 'full', columns: 2, options: [['full', 'Full colour'], ['print', 'Black and white']] }, col('pop', 'Colour', '#F2B705'), col('paper', 'Paper', '#FBF7EE')] }
};
export const IDEA_FONT = { font: HEAD.font, weight: HEAD.weight, fonts: FONTS };
