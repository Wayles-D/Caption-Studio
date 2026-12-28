/**
 * MADE ON FILM (V2.9.100) — scenes in the language of cinema: something is
 * swapped for something else in one cut, film runs through a gate and jams,
 * your video turns out to be on a phone, the camera travels over a recording
 * of your screen.
 *
 * Rules they keep: the picture always fills the frame; words stand IN the
 * picture, behind who is in it, never over a face; one move leads to the next.
 */
import { keys } from './props.js';
import { cue, timesFor, filledTimes, LEAD } from './voice.js';
import { fit, widthOf, shape, rect, circle, cover, sceneOf } from './fullScenes.js';

const TALL = { font: 'Anton', weight: 400, track: 0.004 };
const PLAIN = { font: 'Instrument Sans Narrow', weight: 700, track: -0.01 };
const LAND = 'cubic-bezier(0.12, 0.9, 0.24, 1)'; const GLIDE = 'cubic-bezier(0.62, 0, 0.18, 1)';
const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const svg = (d) => ({ type: 'svg', d });
const partsOf = (s, max) => String(s || '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean).slice(0, max);
const dice = (i, k = 1) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
const text = (id, name, face, set, x, y, color, rest = {}) => ({ id, name, kind: 'text', ...rest, transform: { x, y: y + set.size * 0.36, ...(rest.transform || {}) }, text: { content: set.content, font: face.font, size: set.size, weight: face.weight, color, align: 'center', tracking: face.track, lineHeight: 1.02 } });
/** A value that jumps, never slides: [[time, value], …]. */
function jumps(list) {
  const e = [];
  list.forEach(([t0, v]) => { const last = e[e.length - 1]; const t = last ? Math.max(last[0] + 0.004, t0) : t0; if (last) e.push([t - 0.002, last[1], 'linear']); e.push([t, v, 'linear']); });
  return keys(e);
}
const FRAME = 1 / 30;
/** A lamp that catches: on, off, half, off, on. `long`: how many times it tries. No two are alike, and it is always the same for one `seed`. */
function catches(t, seed = 1, long = 1) {
  const out = [[0, 0]]; let at = Math.max(0.01, t);
  for (let i = 0; i < long; i++) { out.push([at, 0.55 + 0.45 * dice(seed, i + 1)]); at += FRAME * (1 + Math.round(dice(seed, i + 11))); out.push([at, 0.06 * i]); at += FRAME * (1 + Math.round(dice(seed, i + 21) * 1.6)); }
  out.push([at, 1], [at + FRAME * 2, 0.5], [at + FRAME * 3, 1]);
  return out;
}
/** When it has caught for good. */
const caught = (list) => list[list.length - 1][0];
/** When each phrase is said, in order; without a voice, spread over the scene. */
function moments(list, heard, seconds, first = 0) {
  const out = []; let from = 0;
  list.forEach((s, i) => { const even = i ? Math.max(out[i - 1] + 0.5, first + ((seconds - first) * i) / list.length) : first; const t = cue(s, (heard || []).filter((h) => h.t >= from - 0.05), even); out.push(i ? Math.max(out[i - 1] + 0.3, Math.min(t, seconds - 0.2)) : Math.max(0, t)); from = out[i] + 0.2; });
  return out;
}

/**
 * The stop trick: one thing stands in the picture; as the next is said, it IS
 * the next, in the same spot. A cut nobody can hide from: one white frame, the
 * film jumps, and (when asked) the colour goes.
 */
export function swapTrick({ width, height, glyphs, seconds, heard, line, word, back, backRatio, pictures, picturesRatio, color, enters, place, ending, floor, parts }) {
  const u = Math.min(width, height); const tall = height > width * 1.05; const cx = width / 2; const cy = height / 2; const list = pictures?.length ? pictures : word && back ? [] : ['', ''];
  // To one side (on a wide frame), the word has the other and nobody stands before it.
  const off = tall ? 0 : ({ left: -1, right: 1 }[place] || 0); const sx = cx + off * width * 0.27; const wx = cx - off * width * 0.15; const said = partsOf(line, Math.max(1, list.length)).slice(0, list.length); while (said.length < list.length) said.push('');
  const flicker = enters === 'flicker'; const lift = floor === 'high' ? height * 0.06 : 0; const at = moments(said, heard, seconds, 0); const swaps = list.map((_, i) => (i ? at[i] : 0)); const R = back && backRatio > 0 ? backRatio : width / height; const bh = Math.max(height, width / R) * 1.16; const bw = bh * R; const ground = height * ({ high: 0.8, low: 1.0 }[floor] || 0.94);
  // The camera pushes in all the while; each swap knocks it a little.
  const knock = (base, amount) => { const e = [[0, base[0]]]; swaps.slice(1).forEach((t, i) => { const v = base[0] + ((base[1] - base[0]) * t) / seconds; e.push([Math.max(e[e.length - 1][0] + 0.01, t - 0.01), v, 'linear'], [t + 0.03, v + amount * (i % 2 ? -1 : 1), 'linear'], [t + 0.09, v - amount * 0.5 * (i % 2 ? -1 : 1), 'linear'], [t + 0.2, v, 'sine-in-out']); }); if (seconds > e[e.length - 1][0] + 0.02) e.push([seconds, base[1], 'linear']); return keys(e); };
  const far = { x: cx, y: knock([cy, cy - u * 0.008], u * 0.014), scale: keys([[0, 1], [seconds, 1.07, 'linear']]) }; const nodes = [];
  nodes.push(back ? { id: 'back', name: 'Back picture', kind: 'media', transform: far, media: { source: back, w: Math.round(bw), h: Math.round(bh), fit: 'cover' } } : shape('back', 'Back (pick a picture)', cover(width * 1.2, height * 1.2), 0, 0, { gradient: { type: 'linear', angle: 90, colors: ['#7FA6C9', '#D9C9A6', '#6D5D4A'] } }, { transform: far }));
  if (word) {
    const s = fit(glyphs, String(word).toUpperCase(), width * (off ? 0.6 : 0.86), u * (tall ? 0.42 : 0.56), { ...TALL, lines: tall ? 2 : 1 }); const t = cue(word, heard, 0.05);
    nodes.push({ id: 'behind', name: 'Word, behind', kind: 'group', transform: { x: wx, y: keys([[Math.max(0, t - 0.1), height * (flicker ? (tall ? 0.335 : 0.39) : tall ? 0.42 : 0.56) - lift], [Math.max(0, t - 0.1) + 0.55, height * (tall ? 0.33 : 0.385) - lift, LAND], [Math.max(t + 0.6, seconds), height * (tall ? 0.325 : 0.375) - lift, 'linear']]), scale: keys([[0, 1], [seconds, 1.1, 'linear']]), opacity: flicker ? jumps(catches(Math.max(0, t - 0.1), 5, 2)) : keys([[Math.max(0, t - 0.1), 0], [Math.max(0, t - 0.1) + 0.12, 1]]) } }, { ...text('behind-word', 'Word', TALL, s, 0, 0, /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#FFFFFF', { parent: 'behind' }), effects: { shadowOpacity: 0.35, shadowBlur: r1(u * 0.03), shadowY: r1(u * 0.006) } });
  }
  // The street in front goes darker, so who stands there is part of it.
  nodes.push(shape('ground', 'Ground shade', rect(width * 1.1, height * 0.36), cx, height * 0.84, { gradient: { type: 'linear', angle: 270, colors: ['#0A0C10B0', '#0A0C1000'] } }));
  const PR = clamp(picturesRatio || 1.4, 0.4, 2.4); const h = Math.min(height * (tall ? 0.42 : floor === 'high' ? 0.5 : 0.62), (width * (tall ? 0.96 : 0.74)) / PR); const w = h * PR; const side = enters === 'right' ? 1 : -1; const come = enters === 'there' || flicker ? 0 : Math.min(1.15, Math.max(0.45, (swaps[1] ?? seconds) * 0.8));
  if (list.length) nodes.push({ id: 'who', name: 'What is swapped', kind: 'group', ...(come ? { motionBlur: { shutter: 170, samples: 6 } } : {}), transform: { x: come ? keys([[0, cx + side * (width * 0.5 + w * 0.6)], [come, sx, 'cubic-bezier(0.16, 0.7, 0.3, 1)'], [seconds, sx - side * u * 0.03, 'linear']]) : keys([[0, sx - u * 0.015], [seconds, sx + u * 0.015, 'linear']]), y: knock([ground, ground + u * 0.03], u * 0.012), scale: keys([[0, 1], [seconds, 1.13, 'linear']]) } });
  // Flickering: the first comes on piece by piece (each person, each thing in it, on its own), and what
  // it will turn into is glimpsed in its place before it does.
  const peeks = (i) => (flicker && i ? [0.62, 0.36, 0.2, 0.09].map((d, k) => [swaps[i] - d, k === 3 ? 0.045 : 0.05]).filter(([t]) => t > (swaps[i - 1] || 0) + 0.25) : []);
  const seen = (i) => { const l = [[0, i ? 0 : 1]]; if (i) { peeks(i).forEach(([t, d]) => l.push([t, 1], [t + d, 0])); l.push([swaps[i], 1]); } if (i < list.length - 1) { peeks(i + 1).forEach(([t, d]) => l.push([t, 0], [t + d, 1])); l.push([swaps[i + 1], 0]); } return l; };
  const cuts = [0, ...String(parts || '').split(/[\s,;]+/).map(Number).filter((n) => n > 0 && n < 100).sort((p, q) => p - q).slice(0, 7), 100]; const pieces = cuts.length > 2 ? cuts.slice(1).map((c, k) => [cuts[k] / 100, c / 100]) : [0, 1, 2, 3].map((k) => [k / 4, (k + 1) / 4]);
  const settle = Math.min(1.1, (swaps[1] ?? seconds) * 0.6); const order = pieces.map((_, k) => k).sort((p, q) => dice(p, 7) - dice(q, 7));
  list.forEach((source, i) => {
    const steady = flicker ? seen(i) : null; const life = flicker ? {} : { in: swaps[i], ...(i < list.length - 1 ? { out: swaps[i + 1] } : {}) }; const id = `thing-${i + 1}`; const whole = flicker && steady.length > 1 ? jumps(steady) : 1;
    const picture = (nid, rest = {}, x = 0) => (source ? { id: nid, name: `Thing ${i + 1}`, kind: 'media', parent: 'who', ...life, ...rest, transform: { x, y: rest.parent ? 0 : -h / 2, ...(rest.transform || {}) }, media: { source, w: r1(w), h: r1(h), fit: 'contain', align: 'bottom' } } : shape(nid, `Thing ${i + 1} (pick a cut-out)`, i % 2 ? circle(h * 0.7) : rect(h * 0.7, h * 0.7, h * 0.05), x, rest.parent ? h * 0.15 : -h * 0.35, i % 2 ? '#20242B' : '#C9442E', { parent: 'who', ...life, ...rest }));
    nodes.push(shape(`${id}-shade`, 'Its shadow', { type: 'ellipse', w: r1(w * 0.9), h: r1(h * 0.09) }, 0, -h * 0.012, '#000000', { parent: 'who', ...life, transform: { opacity: flicker ? (i ? jumps(steady.map(([t, v]) => [t, v * 0.55])) : jumps([[0, 0], [settle * 0.7, 0.3], [settle, 0.55], ...steady.slice(1).map(([t, v]) => [t, v * 0.55])])) : 0.55 }, effects: { blur: r1(u * 0.014) } }));
    if (!flicker || i) { nodes.push(picture(id, flicker ? { transform: { opacity: whole } } : {})); return; }
    const last = settle + 0.45;
    pieces.forEach(([a, b], k) => {
      const t = 0.04 + (settle * order.indexOf(k)) / pieces.length; const m = (a + b) / 2; const lit = catches(t, k + 3, 3 + (k % 2));
      nodes.push(shape(`${id}-part-${k + 1}`, `Part ${k + 1}`, rect(w * (b - a) + 1, h * 1.02), (m - 0.5) * w, -h / 2, null, { parent: 'who', mask: true, out: last }), picture(`${id}-piece-${k + 1}`, { parent: `${id}-part-${k + 1}`, out: last, transform: { opacity: jumps(lit) } }, -(m - 0.5) * w));
    });
    nodes.push(picture(id, { in: last, ...(whole === 1 ? {} : { transform: { opacity: whole } }) }));
  });
  if (ending === 'grey' && swaps.length) {
    const n = swaps.length - 1; const flash = peeks(n); const on = (v) => jumps([[0, n ? 0 : v], ...flash.flatMap(([t, d]) => [[t, v], [t + d, 0]]), ...(n ? [[swaps[n], v]] : [])]);
    nodes.push(shape('grey', 'Colour goes', cover(width, height), cx, cy, '#7A7A7A', { blend: 'saturation', ...(flicker ? { transform: { opacity: on(1) } } : { in: swaps[n] }) }), shape('dim', 'Darker', cover(width, height), cx, cy, '#000000', flicker ? { transform: { opacity: on(0.16) } } : { in: swaps[n], transform: { opacity: 0.16 } }));
  }
  swaps.slice(1).forEach((t, i) => nodes.push(shape(`flash-${i + 1}`, 'One white frame', cover(width, height), cx, cy, '#FFFFFF', { in: Math.max(0, t - 0.02), out: t + 0.16, transform: { opacity: keys([[Math.max(0, t - 0.02), flicker ? 0.6 : 0.95], [t + 0.05, flicker ? 0.3 : 0.6, 'linear'], [t + 0.15, 0, 'linear']]) } })));
  return sceneOf(width, height, '#0B0D10', nodes);
}

/** One strip of film: its frames top to bottom, holes down both sides. Drawn round (0, 0) = the middle of frame 0. */
function strip(id, parent, W, H, step, from, to, source, more = {}) {
  const side = W * 0.082; const full = W + side * 2; const y0 = from * step - step / 2; const y1 = to * step + step / 2; const nodes = [shape(`${id}-film`, 'Film', rect(full, y1 - y0), 0, (y0 + y1) / 2, '#0C0D10', { parent, ...more })]; let holes = ''; const hw = side * 0.46; const hh = step / 11; const r = hw * 0.24;
  for (let y = y0 + step / 8; y < y1; y += step / 4) [-1, 1].forEach((s) => { const x = s * (W / 2 + side / 2) - hw / 2; const t = y - hh / 2; holes += `M${r1(x + r)},${r1(t)} h${r1(hw - 2 * r)} q${r1(r)},0 ${r1(r)},${r1(r)} v${r1(hh - 2 * r)} q0,${r1(r)} ${r1(-r)},${r1(r)} h${r1(-hw + 2 * r)} q${r1(-r)},0 ${r1(-r)},${r1(-r)} v${r1(-hh + 2 * r)} q0,${r1(-r)} ${r1(r)},${r1(-r)} Z `; });
  nodes.push(shape(`${id}-holes`, 'Holes', svg(holes), 0, 0, '#E9E4D8', { parent, ...more }));
  for (let i = from; i <= to; i++) { const s = source(i); const f = `${id}-${i < 0 ? `m${-i}` : i}`; nodes.push(s === 'video' || !s ? shape(f, 'Frame', rect(W, H, W * 0.012), 0, i * step, s ? { color: '#17191E', media: 'video', fit: 'cover' } : ['#6D747C', '#8B8479', '#59626B'][((i % 3) + 3) % 3], { parent, ...more }) : { id: f, name: 'Frame', kind: 'media', parent, ...more, transform: { y: i * step }, media: { source: s, w: r1(W), h: r1(H), fit: 'cover' } }); }
  return nodes;
}

/**
 * Film running through the gate. "jam": it stops dead, crooked, each time one
 * of your words is said, and pulls itself straight again after. "slide": it is drawn slowly from
 * one frame to the next as each is named. "many": strips and strips of it, for
 * how much there is.
 */
export function filmStrip({ width, height, glyphs, seconds, heard, how, line, word, shows, pictures, tint }) {
  const u = Math.min(width, height); const tall = height > width * 1.05; const cx = width / 2; const cy = height / 2; const pics = pictures?.length ? pictures : []; const video = shows === 'video'; const said = partsOf(line, 6); const nodes = [];
  if (how === 'many') {
    const across = tall ? 3 : 5; const W = (width * (tall ? 0.42 : 0.265)); const H = W * 0.72; const step = H * 1.06; const pitch = W * 1.21; const rows = Math.ceil((height * 1.6) / step / 2) + 1;
    nodes.push({ id: 'wall', name: 'All the film', kind: 'group', transform: { x: cx, y: cy, rotation: keys([[0, -13], [seconds, -9, 'linear']]), scale: keys([[0, 2.5], [Math.min(1.5, seconds * 0.45), 1.12, LAND], [seconds, 1.0, 'linear']]) } });
    for (let c = 0; c < across; c++) { const id = `strip-${c + 1}`; const way = c % 2 ? 1 : -1; const run = 4; nodes.push({ id, name: `Film ${c + 1}`, kind: 'group', parent: 'wall', motionBlur: { shutter: 180, samples: 5 }, transform: { x: (c - (across - 1) / 2) * pitch, y: keys([[0, -way * run * step], [Math.min(1.6, seconds * 0.5), -way * step * 0.8, 'cubic-bezier(0.2, 0.7, 0.3, 1)'], [seconds, way * step * 0.5, 'linear']]) } }, ...strip(id + 'f', id, W, H, step, -rows - run, rows + run, (i) => (pics.length ? pics[(((i + c * 2) % pics.length) + pics.length) % pics.length] : video ? 'video' : null))); }
    if (word) { const s = fit(glyphs, String(word).toUpperCase(), width * 0.84, u * (tall ? 0.4 : 0.62), { ...TALL, lines: tall ? 2 : 1 }); const t = cue(word, heard, 0.5); nodes.push(shape('shade', 'Darker for the words', cover(width, height), cx, cy, '#06070A', { transform: { opacity: keys([[Math.max(0, t - 0.15), 0], [t + 0.15, 0.62, 'sine-in-out']]) } }), { id: 'word-way', name: 'Word', kind: 'group', in: Math.max(0, t - 0.06), transform: { x: cx, y: cy, scale: keys([[Math.max(0, t - 0.06), 1.5], [t + 0.22, 1, LAND], [Math.max(t + 0.3, seconds), 1.06, 'linear']]), opacity: keys([[Math.max(0, t - 0.06), 0], [t + 0.06, 1]]) } }, text('word', 'Big word', TALL, s, 0, 0, '#FFFFFF', { parent: 'word-way' })); }
    return sceneOf(width, height, '#1A1C21', nodes);
  }
  const W = tall ? width * 0.8 : Math.min(width * 0.8, height * 1.18); const H = tall ? W * 0.75 : W * 0.72; const step = H * 1.045; const at = moments(said, heard, seconds, how === 'slide' ? 0 : Math.min(1, seconds * 0.4)); const y = []; const turn = []; const x = []; const light = [];
  if (how === 'slide') {
    // From one named frame to the next, and it rests on each.
    at.forEach((t, i) => { if (!i) { y.push([0, step * 0.35], [Math.min(0.9, seconds * 0.3), 0, LAND]); return; } const s = Math.max(y[y.length - 1][0] + 0.02, t - 0.55); y.push([s, -(i - 1) * step - u * 0.012, 'linear'], [s + 0.75, -i * step, GLIDE]); }); if (seconds > y[y.length - 1][0] + 0.05) y.push([seconds, y[y.length - 1][1] - u * 0.012, 'linear']);
    turn.push([0, -3], [seconds, 1.5, 'linear']); x.push([0, 0], [seconds, 0]);
  } else {
    // It runs; it jams, half a frame out and crooked; it judders; it is pulled straight and runs again.
    const speed = 9; let pos = 0; let t0 = 0; y.push([0, 0]); turn.push([0, 0]); x.push([0, 0]);
    at.forEach((t, i) => { const next = at[i + 1] ?? seconds; const run = Math.max(0.12, t - t0); pos += Math.round(run * speed) + 0.42; const jam = Math.max(y[y.length - 1][0] + 0.05, t); y.push([jam, pos * step, 'linear']); const way = i % 2 ? -1 : 1; turn.push([jam, 0], [jam + 0.07, way * 5.5, 'cubic-out']); x.push([jam, 0], [jam + 0.07, way * u * 0.05, 'cubic-out']); light.push(jam);
      [0.14, 0.24, 0.36, 0.5].forEach((d, k) => { if (jam + d < next - 0.45) { y.push([jam + d, (pos + (k % 2 ? 0.02 : -0.05) * (1 - k * 0.2)) * step, 'linear']); turn.push([jam + d, way * (5.5 + (k % 2 ? -1 : 1.2)), 'linear']); } });
      const free = next - 0.34; if (at[i + 1] != null && free > jam + 0.12) { const last = Math.max(y[y.length - 1][0] + 0.02, free); y.push([last, pos * step, 'linear']); pos = Math.ceil(pos); y.push([last + 0.12, pos * step, LAND]); turn.push([last, way * 5, 'linear'], [last + 0.12, 0, LAND]); x.push([last, way * u * 0.05], [last + 0.12, 0, LAND]); t0 = last + 0.12; } });
  }
  const last = Math.max(...y.map((e) => Math.abs(e[1]))) / step; const running = how !== 'slide'; const lastK = (l) => { if (l[l.length - 1][0] < seconds) l.push([seconds, l[l.length - 1][1]]); return keys(l); };
  nodes.push({ id: 'film', name: 'Film', kind: 'group', motionBlur: { shutter: 200, samples: 7 }, transform: { x: { k: lastK(x).k.map((e) => ({ ...e, v: cx + e.v })) }, y: cy, rotation: lastK(turn), scale: keys([[0, 1.0], [seconds, 1.09, 'linear']]) } }, { id: 'film-run', name: 'Runs', kind: 'group', parent: 'film', transform: { y: lastK(y) } });
  const [a, b] = running ? [-Math.ceil(last) - 1, 1] : [-1, Math.max(1, said.length)];
  const all = strip('one', 'film-run', W, H, step, a, b, (i) => (video ? 'video' : pics.length ? pics[running ? (((i % pics.length) + pics.length) % pics.length) : clamp(i, 0, pics.length - 1)] : null)); nodes.push(...all);
  const TINT = { warm: '#D9A55A', blue: '#5F86C9' }[tint]; if (TINT) nodes.push(shape('tint', 'Tinted film', cover(width, height), cx, cy, TINT, { blend: 'multiply', transform: { opacity: 0.75 } }));
  light.forEach((t, i) => nodes.push(shape(`hot-${i + 1}`, 'Lamp flares', cover(width, height), cx, cy, '#FFE9C4', { in: t, out: Math.min(seconds, t + 0.32) + 0.01, transform: { opacity: keys([[t, 0.7], [t + 0.08, 0.1, 'linear'], [t + 0.13, 0.42, 'linear'], [t + 0.3, 0, 'linear']]) } })));
  nodes.push(shape('gate-left', 'Edge falls dark', rect(width * 0.2, height + 4), width * 0.1, cy, { gradient: { type: 'linear', angle: 0, colors: ['#050608E0', '#05060800'] } }), shape('gate-right', 'Edge falls dark', rect(width * 0.2, height + 4), width * 0.9, cy, { gradient: { type: 'linear', angle: 180, colors: ['#050608E0', '#05060800'] } }));
  return sceneOf(width, height, '#15171B', nodes);
}

/** Your video fills the frame, then steps back: it was on a phone all along. */
export function inYourHand({ width, height, glyphs, seconds, heard, line, color }) {
  const u = Math.min(width, height); const tall = height > width * 1.05; const cx = width / 2; const cy = height / 2; const h = height * (tall ? 0.62 : 0.86); const w = h * 0.486; const rim = h * 0.014; const t = Math.min(0.9, seconds * 0.45); const from = Math.max(width / w, height / h) * 1.03; const px = tall || !line ? cx : width * 0.7; const py = tall && line ? height * 0.42 : cy;
  const nodes = [
    { id: 'phone', name: 'Phone', kind: 'group', motionBlur: { shutter: 160, samples: 6 }, transform: { x: keys([[0, cx], [t, px, GLIDE]]), y: keys([[0, cy], [t, py, GLIDE], [seconds, py - u * 0.012, 'linear']]), scale: keys([[0, from], [t, 1, GLIDE], [seconds, 1.04, 'linear']]), rotation: keys([[0, 0], [t, -5, GLIDE], [seconds, -2, 'linear']]) } },
    shape('phone-shade', 'Shadow', rect(w + rim * 2, h + rim * 2, h * 0.075), h * 0.02, h * 0.035, '#000000', { parent: 'phone', transform: { opacity: 0.55 }, effects: { blur: r1(h * 0.045) } }),
    shape('phone-body', 'Phone', rect(w + rim * 2, h + rim * 2, h * 0.075), 0, 0, { gradient: { type: 'linear', angle: 35, colors: ['#4A4E55', '#15171A', '#2C2F34'] } }, { parent: 'phone' }),
    shape('phone-screen', 'Your video', rect(w, h, h * 0.062), 0, 0, { color: '#0C0D10', media: 'video', fit: 'cover' }, { parent: 'phone' }),
    shape('phone-island', 'Camera', rect(w * 0.28, h * 0.034, h * 0.017), 0, -h * 0.455, '#050506', { parent: 'phone', transform: { opacity: keys([[t * 0.6, 0], [t, 1]]) } }),
    shape('phone-ring', 'Record button', circle(h * 0.09), 0, h * 0.405, null, { parent: 'phone', transform: { opacity: keys([[t * 0.6, 0], [t, 1]]) } }), shape('phone-rec', 'Record button', circle(h * 0.066), 0, h * 0.405, '#F03A30', { parent: 'phone', transform: { opacity: keys([[t * 0.6, 0], [t, 1]]) } })
  ]; nodes[5].stroke = { color: '#FFFFFF', width: r1(h * 0.006) };
  if (line) { const s = fit(glyphs, line, tall ? width * 0.84 : width * 0.46, u * (tall ? 0.13 : 0.17), { ...PLAIN, lines: 3 }); const when = cue(line, heard, t * 0.8); nodes.push({ ...text('line', 'Line', PLAIN, s, tall ? cx : width * 0.3, tall ? height * 0.84 : cy - ((s.lines - 1) * s.size * 1.02) / 2, '#FFFFFF'), textAnim: { in: { style: 'rise', by: 'word', order: 'start', start: when, each: 0.45, gap: 0.1 } } }); }
  return sceneOf(width, height, /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#1D3B34', nodes);
}

/** A recording of a screen: it opens on one part of it, filling the frame, and goes to the next as each is said. */
export function screenTour({ width, height, seconds, heard, line, stops }) {
  const said = partsOf(line, 6); const list = said.length ? said : ['']; const areas = String(stops || '').split(/[;\n]+/).map((p) => p.split(/[\s,]+/).filter(Boolean).map(Number)).filter((p) => p.length === 3 && p.every(Number.isFinite)); const at = moments(list, heard, seconds, 0); const area = (i) => areas[i] || (i ? [50, 50, 1] : [50, 40, 2]);
  const pose = (i) => { const [x, y, z0] = area(i); const z = clamp(z0, 1, 8); const half = 50 / z; const fx = clamp(x, half, 100 - half); const fy = clamp(y, half, 100 - half); return { x: width / 2, y: height / 2, ax: ((fx - 50) / 100) * width, ay: ((fy - 50) / 100) * height, z }; }; const track = (get) => { const e = [[0, get(pose(0), 0)]]; list.forEach((_, i) => { if (!i) return; const s = Math.max(e[e.length - 1][0] + 0.02, at[i] - 0.25); e.push([s, get(pose(i - 1), 1), 'linear'], [Math.min(seconds, s + (i === 1 ? 1.0 : 0.7)), get(pose(i), 0), GLIDE]); }); return e; };
  const done = (e) => { const l = e.filter((k, i) => !i || k[0] > e[i - 1][0]); if (l[l.length - 1][0] < seconds) l.push([seconds, l[l.length - 1][1]]); return keys(l); };
  return sceneOf(width, height, '#0B0C0F', [
    { id: 'screen', name: 'Your screen', kind: 'group', motionBlur: { shutter: 140, samples: 5 }, transform: { x: width / 2, y: height / 2, anchorX: done(track((p) => p.ax)), anchorY: done(track((p) => p.ay)), scale: done(track((p) => p.z)) } },
    shape('screen-face', 'The video', rect(width, height), 0, 0, { color: '#101418', media: 'video', fit: 'cover' }, { parent: 'screen' })
  ]);
}

/** The words of a voice as phrases to read: a new one after a full stop, a breath, or five words. */
function phrasesOf(heard) {
  const out = []; let open = [];
  (heard || []).forEach((h, i) => { open.push(h.w); const next = heard[i + 1]; if (!next || /[.!?:,;]["')\]”’]*$/.test(h.w) ? open.length > 1 || !next || !/,$/.test(h.w) : open.length >= 5 || next.t - h.e > 0.32) { out.push(open.join(' ')); open = []; } });
  if (open.length) out.push(open.join(' ')); return out;
}

/**
 * Captions for a story, lit like an old lamp: each word catches as it is said,
 * the ones that matter larger and in their own colour; one phrase at a time, in
 * one place, over your video. "/" starts a new phrase, *stars* mark what matters;
 * left empty, it writes what the voice says.
 */
export function lampCaptions({ width, height, glyphs, seconds, heard, line, color, place, size, shade }) {
  const u = Math.min(width, height); const tall = height > width * 1.05; const base = u * (tall ? 0.06 : 0.054) * ({ small: 0.84, large: 1.2 }[size] || 1); const room = width * (tall ? 0.8 : place === 'left' || place === 'right' ? 0.42 : 0.62);
  const written = String(line || '').trim() ? String(line).split(/\s*[/\n]\s*/).filter(Boolean) : phrasesOf(heard); const list = written.length ? written.slice(0, 80) : ['Your *words* here'];
  const phrases = list.map((p) => { let on = false; return p.split(/\s+/).filter(Boolean).map((raw) => { const opens = raw.startsWith('*'); if (opens) on = true; const key = on; if (/\*[.,!?;:]*$/.test(raw) && (!opens || raw.replace(/[.,!?;:]+$/, '').length > 1)) on = false; return { w: raw.replace(/\*/g, ''), key }; }).filter((x) => x.w); }).filter((p) => p.length);
  // When each word is said, phrase after phrase; with no voice, evenly.
  let from = -1; const total = phrases.reduce((n, p) => n + p.length, 0); let count = 0;
  const timed = phrases.map((p) => {
    const later = (heard || []).filter((h) => h.t > from); const near = later.slice(0, p.length + 10); const found = timesFor(p.map((x) => x.w).join(' '), near); const at = found && filledTimes(found); const even = p.map((_, i) => ((count + i) / total) * seconds * 0.92); count += p.length;
    const times = (at || even.map((t) => Math.max(t, from + 0.05))).map((t) => Math.max(0, t - LEAD)); from = (at ? Math.max(...at) : times[times.length - 1] + LEAD) + 0.001; const end = at ? near.find((h) => Math.abs(h.t - at[at.length - 1]) < 0.02)?.e : null;
    return { words: p, times, end: end ?? times[times.length - 1] + 0.5 };
  });
  const nodes = []; const x0 = { left: width * (tall ? 0.1 : 0.07), right: width * (tall ? 0.9 : 0.93) }[place] ?? width / 2; const low = height * ({ top: tall ? 0.2 : 0.17, middle: 0.53 }[place] || (tall ? 0.76 : 0.885)); const ink = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#FFD21E';
  if (shade !== 'no') nodes.push(shape('caption-shade', 'Darker behind the words', rect(width + 4, height * 0.34), width / 2, place === 'top' ? height * 0.17 : place === 'middle' ? height / 2 : height * (tall ? 0.76 : 0.83), { gradient: { type: 'linear', angle: place === 'top' ? 270 : 90, colors: ['#00000000', '#000000A6'] } }, { transform: { opacity: 0.9 } }));
  timed.forEach((p, n) => {
    const next = timed[n + 1]?.times[0]; const leave = Math.min(seconds, Math.max(p.times[p.times.length - 1] + 0.25, Math.min(next ?? seconds, p.end + 0.55)));
    const sized = p.words.map((x) => { const face = x.key ? TALL : PLAIN; const content = x.key ? x.w.toUpperCase() : x.w; const s = base * (x.key ? 1.9 : 1); return { ...x, face, content, s, wide: widthOf(glyphs, content, face.track, face.font, face.weight) * s }; }); const gap = base * 0.27;
    const across = (row) => row.reduce((t, x) => t + x.wide, 0) + gap * (row.length - 1); let rows = [sized];
    if (across(sized) > room) { let best = null; for (let c = 1; c < sized.length; c++) { const pair = [sized.slice(0, c), sized.slice(c)]; const worst = Math.max(...pair.map(across)); if (!best || worst < best.worst) best = { worst, pair }; } if (best) rows = best.pair; }
    const fitTo = Math.min(1, room / Math.max(...rows.map(across))); const step = base * 1.95 * fitTo; let k = 0;
    rows.forEach((row, ri) => {
      const wide = across(row) * fitTo; let x = place === 'left' ? x0 : place === 'right' ? x0 - wide : x0 - wide / 2; const y = low - (place === 'top' ? -ri : rows.length - 1 - ri) * step;
      row.forEach((word) => {
        const t = p.times[k]; const seed = n * 13 + k + 2; const id = `say-${n + 1}-${k + 1}`; const lit = catches(t, seed, word.key ? 3 : 1); const gone = leave - 0.1; const life = [...lit, ...(gone > caught(lit) + 0.1 ? [[gone, 0.25], [gone + FRAME, 0.85], [gone + FRAME * 2, 0]] : [[Math.max(leave, caught(lit) + 0.02), 0]])];
        const w = word.wide * fitTo; const s = word.s * fitTo; const tone = word.key ? ink : '#FFFFFF';
        nodes.push({ id, name: word.w.slice(0, 40), kind: 'text', in: Math.max(0, t - 0.02), out: Math.max(leave, t + 0.05), transform: { x: x + w / 2, y, opacity: jumps(life) }, text: { content: word.content, font: word.face.font, size: r1(s), weight: word.face.weight, color: tone, align: 'center', tracking: word.face.track, lineHeight: 1 }, effects: { shadowOpacity: 0.6, shadowBlur: r1(base * 0.3), shadowY: r1(base * 0.05), ...(word.key ? { glowColor: ink, glow: keys([[t, base * 1.1], [caught(lit) + 0.02, base * 0.9, 'linear'], [caught(lit) + 0.45, 0, 'cubic-out']]) } : {}) } });
        x += w + gap * fitTo; k += 1;
      });
    });
  });
  return { width, height, nodes };
}

const say = (key, label, value, more = {}) => ({ key, label, type: 'text', value, ...more });
const pick = (key, label, value, options) => ({ key, label, type: 'choice', value, columns: 2, options });
const photos = (label, max, hint) => ({ key: 'pictures', label, type: 'pictures', value: [], max, ...(hint ? { hint } : {}) });

export const FILM_SCENES = {
  lampCaptions: { label: 'Story captions', description: 'What is said, each word flickering on.', duration: 6, build: lampCaptions, fills: false,
    fields: [{ ...say('line', 'Words (empty: from the voice)', '', { max: 1600, hint: '/ starts a new phrase, *stars* make a word big.' }), optional: true }, { key: 'color', label: 'Big words', type: 'colour', value: '#FFD21E' }, pick('place', 'Where', 'bottom', [['bottom', 'Bottom'], ['top', 'Top'], ['middle', 'Middle'], ['left', 'Bottom left'], ['right', 'Bottom right']]), pick('size', 'Size', 'normal', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']]), pick('shade', 'Darker behind', 'yes', [['yes', 'Yes'], ['no', 'No']])] },
  swapTrick: { label: 'The swap', description: 'One thing turns into another, in one cut.', duration: 4, build: swapTrick,
    fields: [say('line', 'What it is, then what it becomes', 'Before, After', { max: 120 }), { ...say('word', 'Big word behind (optional)', ''), optional: true }, { key: 'back', label: 'Back picture', type: 'picture', value: '' }, photos('Cut-outs, in order', 6, 'Each takes the last one\'s place as it is said.'), { key: 'color', label: 'Word colour', type: 'colour', value: '#FFFFFF' },
      pick('enters', 'The first', 'left', [['left', 'Comes from the left'], ['right', 'Comes from the right'], ['there', 'Is there already'], ['flicker', 'Flickers in']]), { ...say('parts', 'Flicker parts (optional)', '', { hint: 'In percent across, like 12 38 82: each part flickers on its own.' }), optional: true }, pick('place', 'Where', 'middle', [['middle', 'In the middle'], ['left', 'On the left'], ['right', 'On the right']]), pick('floor', 'It stands', 'middle', [['high', 'Higher'], ['middle', 'In the middle'], ['low', 'Lower']]), pick('ending', 'After the last swap', 'colour', [['colour', 'Colour stays'], ['grey', 'Colour goes']])] },
  filmStrip: { label: 'Strip of film', description: 'Film runs, jams, or fills the screen.', duration: 5, build: filmStrip, showsVideo: 'shows',
    fields: [pick('how', 'The film', 'jam', [['jam', 'Runs, then jams'], ['slide', 'One frame to the next'], ['many', 'Strips of it']]), say('line', 'When, with commas', 'jammed', { max: 160 }), { ...say('word', 'Big word (for strips)', ''), optional: true }, pick('shows', 'On the film', 'pictures', [['pictures', 'Pictures'], ['video', 'My video']]), photos('Pictures', 12), pick('tint', 'Tint', 'none', [['none', 'None'], ['warm', 'Warm'], ['blue', 'Blue']])] },
  inYourHand: { label: 'On a phone', description: 'Your video turns out to be on a phone.', duration: 4, build: inYourHand, showsVideo: true,
    fields: [{ ...say('line', 'Line (optional)', ''), optional: true }, { key: 'color', label: 'Behind it', type: 'colour', value: '#1D3B34' }] },
  screenTour: { label: 'Tour of a screen', description: 'Moves over a screen recording as you talk.', duration: 6, build: screenTour, showsVideo: true,
    fields: [say('line', 'What to go to, with commas', 'First here, Then here', { max: 160 }), say('stops', 'Where: across, down and how close', '50 40 2; 50 50 1', { max: 160, hint: 'Across and down in percent, then how many times closer. One for each, with ; between.' })] }
};
export const FILM_SCENE_FONT = { font: TALL.font, weight: TALL.weight, fonts: [{ font: TALL.font, weight: 400, face: 'regular' }, { font: PLAIN.font, weight: 700, face: 'bold' }] };
