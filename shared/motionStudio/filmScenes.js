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
import { cue } from './voice.js';
import { fit, shape, rect, circle, cover, sceneOf } from './fullScenes.js';

const TALL = { font: 'Anton', weight: 400, track: 0.004 };
const PLAIN = { font: 'Instrument Sans Narrow', weight: 700, track: -0.01 };
const LAND = 'cubic-bezier(0.12, 0.9, 0.24, 1)'; const GLIDE = 'cubic-bezier(0.62, 0, 0.18, 1)';
const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const svg = (d) => ({ type: 'svg', d });
const partsOf = (s, max) => String(s || '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean).slice(0, max);
const dice = (i, k = 1) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
const text = (id, name, face, set, x, y, color, rest = {}) => ({ id, name, kind: 'text', ...rest, transform: { x, y: y + set.size * 0.36, ...(rest.transform || {}) }, text: { content: set.content, font: face.font, size: set.size, weight: face.weight, color, align: 'center', tracking: face.track, lineHeight: 1.02 } });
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
export function swapTrick({ width, height, glyphs, seconds, heard, line, word, back, backRatio, pictures, picturesRatio, color, enters, place, ending, floor }) {
  const u = Math.min(width, height); const tall = height > width * 1.05; const cx = width / 2; const cy = height / 2; const list = pictures?.length ? pictures : word && back ? [] : ['', ''];
  // To one side (on a wide frame), the word has the other and nobody stands before it.
  const off = tall ? 0 : ({ left: -1, right: 1 }[place] || 0); const sx = cx + off * width * 0.27; const wx = cx - off * width * 0.15; const said = partsOf(line, Math.max(1, list.length)).slice(0, list.length); while (said.length < list.length) said.push('');
  const at = moments(said, heard, seconds, 0); const swaps = list.map((_, i) => (i ? at[i] : 0)); const R = back && backRatio > 0 ? backRatio : width / height; const bh = Math.max(height, width / R) * 1.16; const bw = bh * R; const ground = height * ({ high: 0.84, low: 1.0 }[floor] || 0.94);
  // The camera pushes in all the while; each swap knocks it a little.
  const knock = (base, amount) => { const e = [[0, base[0]]]; swaps.slice(1).forEach((t, i) => { const v = base[0] + ((base[1] - base[0]) * t) / seconds; e.push([Math.max(e[e.length - 1][0] + 0.01, t - 0.01), v, 'linear'], [t + 0.03, v + amount * (i % 2 ? -1 : 1), 'linear'], [t + 0.09, v - amount * 0.5 * (i % 2 ? -1 : 1), 'linear'], [t + 0.2, v, 'sine-in-out']); }); if (seconds > e[e.length - 1][0] + 0.02) e.push([seconds, base[1], 'linear']); return keys(e); };
  const far = { x: cx, y: knock([cy, cy - u * 0.008], u * 0.014), scale: keys([[0, 1], [seconds, 1.07, 'linear']]) }; const nodes = [];
  nodes.push(back ? { id: 'back', name: 'Back picture', kind: 'media', transform: far, media: { source: back, w: Math.round(bw), h: Math.round(bh), fit: 'cover' } } : shape('back', 'Back (pick a picture)', cover(width * 1.2, height * 1.2), 0, 0, { gradient: { type: 'linear', angle: 90, colors: ['#7FA6C9', '#D9C9A6', '#6D5D4A'] } }, { transform: far }));
  if (word) {
    const s = fit(glyphs, String(word).toUpperCase(), width * (off ? 0.6 : 0.86), u * (tall ? 0.42 : 0.56), { ...TALL, lines: tall ? 2 : 1 }); const t = cue(word, heard, 0.05);
    nodes.push({ id: 'behind', name: 'Word, behind', kind: 'group', transform: { x: wx, y: keys([[Math.max(0, t - 0.1), height * (tall ? 0.42 : 0.56)], [Math.max(0, t - 0.1) + 0.55, height * (tall ? 0.33 : 0.385), LAND], [Math.max(t + 0.6, seconds), height * (tall ? 0.325 : 0.375), 'linear']]), scale: keys([[0, 1], [seconds, 1.1, 'linear']]), opacity: keys([[Math.max(0, t - 0.1), 0], [Math.max(0, t - 0.1) + 0.12, 1]]) } }, { ...text('behind-word', 'Word', TALL, s, 0, 0, /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#FFFFFF', { parent: 'behind' }), effects: { shadowOpacity: 0.35, shadowBlur: r1(u * 0.03), shadowY: r1(u * 0.006) } });
  }
  // The street in front goes darker, so who stands there is part of it.
  nodes.push(shape('ground', 'Ground shade', rect(width * 1.1, height * 0.36), cx, height * 0.84, { gradient: { type: 'linear', angle: 270, colors: ['#0A0C10B0', '#0A0C1000'] } }));
  const PR = clamp(picturesRatio || 1.4, 0.4, 2.4); const h = Math.min(height * (tall ? 0.42 : 0.62), (width * (tall ? 0.96 : 0.74)) / PR); const w = h * PR; const side = enters === 'right' ? 1 : -1; const come = enters === 'there' ? 0 : Math.min(1.15, Math.max(0.45, (swaps[1] ?? seconds) * 0.8));
  if (list.length) nodes.push({ id: 'who', name: 'What is swapped', kind: 'group', ...(come ? { motionBlur: { shutter: 170, samples: 6 } } : {}), transform: { x: come ? keys([[0, cx + side * (width * 0.5 + w * 0.6)], [come, sx, 'cubic-bezier(0.16, 0.7, 0.3, 1)'], [seconds, sx - side * u * 0.03, 'linear']]) : keys([[0, sx - u * 0.015], [seconds, sx + u * 0.015, 'linear']]), y: knock([ground, ground + u * 0.03], u * 0.012), scale: keys([[0, 1], [seconds, 1.13, 'linear']]) } });
  list.forEach((source, i) => {
    const life = { in: swaps[i], ...(i < list.length - 1 ? { out: swaps[i + 1] } : {}) }; const id = `thing-${i + 1}`;
    nodes.push(shape(`${id}-shade`, 'Its shadow', { type: 'ellipse', w: r1(w * 0.9), h: r1(h * 0.09) }, 0, -h * 0.012, '#000000', { parent: 'who', ...life, transform: { opacity: 0.55 }, effects: { blur: r1(u * 0.014) } }),
      source ? { id, name: `Thing ${i + 1}`, kind: 'media', parent: 'who', ...life, transform: { y: -h / 2 }, media: { source, w: r1(w), h: r1(h), fit: 'contain', align: 'bottom' } } : shape(id, `Thing ${i + 1} (pick a cut-out)`, i % 2 ? circle(h * 0.7) : rect(h * 0.7, h * 0.7, h * 0.05), 0, -h * 0.35, i % 2 ? '#20242B' : '#C9442E', { parent: 'who', ...life }));
  });
  if (ending === 'grey' && swaps.length) nodes.push(shape('grey', 'Colour goes', cover(width, height), cx, cy, '#7A7A7A', { blend: 'saturation', in: swaps[swaps.length - 1] }), shape('dim', 'Darker', cover(width, height), cx, cy, '#000000', { in: swaps[swaps.length - 1], transform: { opacity: 0.16 } }));
  swaps.slice(1).forEach((t, i) => nodes.push(shape(`flash-${i + 1}`, 'One white frame', cover(width, height), cx, cy, '#FFFFFF', { in: Math.max(0, t - 0.02), out: t + 0.16, transform: { opacity: keys([[Math.max(0, t - 0.02), 0.95], [t + 0.05, 0.6, 'linear'], [t + 0.15, 0, 'linear']]) } })));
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
  const said = partsOf(line, 12); const list = said.length ? said : ['']; const areas = String(stops || '').split(/[;\n]+/).map((p) => p.split(/[\s,]+/).filter(Boolean).map(Number)).filter((p) => p.length === 3 && p.every(Number.isFinite)); const at = moments(list, heard, seconds, 0); const area = (i) => areas[i] || (i ? [50, 50, 1] : [50, 40, 2]);
  const pose = (i) => { const [x, y, z0] = area(i); const z = clamp(z0, 1, 8); const half = 50 / z; const fx = clamp(x, half, 100 - half); const fy = clamp(y, half, 100 - half); return { x: width / 2, y: height / 2, ax: ((fx - 50) / 100) * width, ay: ((fy - 50) / 100) * height, z }; }; const track = (get) => { const e = [[0, get(pose(0), 0)]]; list.forEach((_, i) => { if (!i) return; const s = Math.max(e[e.length - 1][0] + 0.02, at[i] - 0.25); e.push([s, get(pose(i - 1), 1), 'linear'], [Math.min(seconds, s + (i === 1 ? 1.0 : 0.7)), get(pose(i), 0), GLIDE]); }); return e; };
  const done = (e) => { const l = e.filter((k, i) => !i || k[0] > e[i - 1][0]); if (l[l.length - 1][0] < seconds) l.push([seconds, l[l.length - 1][1]]); return keys(l); };
  return sceneOf(width, height, '#0B0C0F', [
    { id: 'screen', name: 'Your screen', kind: 'group', motionBlur: { shutter: 140, samples: 5 }, transform: { x: width / 2, y: height / 2, anchorX: done(track((p) => p.ax)), anchorY: done(track((p) => p.ay)), scale: done(track((p) => p.z)) } },
    shape('screen-face', 'The video', rect(width, height), 0, 0, { color: '#101418', media: 'video', fit: 'cover' }, { parent: 'screen' })
  ]);
}

const say = (key, label, value, more = {}) => ({ key, label, type: 'text', value, ...more });
const pick = (key, label, value, options) => ({ key, label, type: 'choice', value, columns: 2, options });
const photos = (label, max, hint) => ({ key: 'pictures', label, type: 'pictures', value: [], max, ...(hint ? { hint } : {}) });

export const FILM_SCENES = {
  swapTrick: { label: 'The swap', description: 'One thing turns into another, in one cut.', duration: 4, build: swapTrick,
    fields: [say('line', 'What it is, then what it becomes', 'Before, After', { max: 120 }), { ...say('word', 'Big word behind (optional)', ''), optional: true }, { key: 'back', label: 'Back picture', type: 'picture', value: '' }, photos('Cut-outs, in order', 6, 'Each takes the last one\'s place as it is said.'), { key: 'color', label: 'Word colour', type: 'colour', value: '#FFFFFF' },
      pick('enters', 'The first', 'left', [['left', 'Comes from the left'], ['right', 'Comes from the right'], ['there', 'Is there already']]), pick('place', 'Where', 'middle', [['middle', 'In the middle'], ['left', 'On the left'], ['right', 'On the right']]), pick('floor', 'It stands', 'middle', [['high', 'Higher'], ['middle', 'In the middle'], ['low', 'Lower']]), pick('ending', 'After the last swap', 'colour', [['colour', 'Colour stays'], ['grey', 'Colour goes']])] },
  filmStrip: { label: 'Strip of film', description: 'Film runs, jams, or fills the screen.', duration: 5, build: filmStrip, showsVideo: 'shows',
    fields: [pick('how', 'The film', 'jam', [['jam', 'Runs, then jams'], ['slide', 'One frame to the next'], ['many', 'Strips of it']]), say('line', 'When, with commas', 'jammed', { max: 160 }), { ...say('word', 'Big word (for strips)', ''), optional: true }, pick('shows', 'On the film', 'pictures', [['pictures', 'Pictures'], ['video', 'My video']]), photos('Pictures', 12), pick('tint', 'Tint', 'none', [['none', 'None'], ['warm', 'Warm'], ['blue', 'Blue']])] },
  inYourHand: { label: 'On a phone', description: 'Your video turns out to be on a phone.', duration: 4, build: inYourHand, showsVideo: true,
    fields: [{ ...say('line', 'Line (optional)', ''), optional: true }, { key: 'color', label: 'Behind it', type: 'colour', value: '#1D3B34' }] },
  screenTour: { label: 'Tour of a screen', description: 'Moves over a screen recording as you talk.', duration: 6, build: screenTour, showsVideo: true,
    fields: [say('line', 'What to go to, with commas', 'First here, Then here', { max: 240 }), say('stops', 'Where: across, down and how close', '50 40 2; 50 50 1', { max: 240, hint: 'Across and down in percent, then how many times closer. One for each, with ; between.' })] }
};
export const FILM_SCENE_FONT = { font: TALL.font, weight: TALL.weight, fonts: [{ font: TALL.font, weight: 400, face: 'regular' }, { font: PLAIN.font, weight: 700, face: 'bold' }] };
