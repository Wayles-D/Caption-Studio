/**
 * COMES ALIVE (V2.9.102) — still pictures that behave like a filmed place.
 * It starts as an empty page; cut-outs spring onto it one after another, the
 * far ones first, each at its own depth, while the camera is always on its
 * way somewhere, like scenery coming up through a stage. Small, plain captions
 * go with it, and can act out what they say.
 *
 * Rules they keep:
 *   - nothing just sits there: what has landed still sways a little;
 *   - turning white (./looks.js) is for ONE thing now and then, to say "look
 *     at this". Never on words;
 *   - captions stay small and one colour, clear of the middle of the picture.
 */
import { keys } from './props.js';
import { cue, timesFor, filledTimes, LEAD } from './voice.js';
import { widthOf, shape, rect, cover } from './fullScenes.js';
import { stage, ARRIVALS } from './collageScenes.js';

const PLAIN = { font: 'Instrument Sans Narrow', weight: 700, track: -0.005 };
const LAND = 'cubic-bezier(0.16, 1, 0.3, 1)'; const FRAME = 1 / 30;
const r1 = (v) => Math.round(v * 10) / 10; const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** The backdrops: flat stage paint, top to bottom, and the dark of the wings. */
export const PAGES = {
  warm: { label: 'Warm sky', colors: ['#B9C6CE', '#EBD4B8', '#FAD08A'], dark: '#3B2410' },
  teal: { label: 'Teal', colors: ['#0F5F63', '#177B7C', '#2A9490'], dark: '#052527' },
  yellow: { label: 'Yellow', colors: ['#E9A800', '#F4B90F', '#FBCB3A'], dark: '#4A3000' },
  red: { label: 'Red', colors: ['#9E1B26', '#BB2430', '#CC3340'], dark: '#32050A' },
  green: { label: 'Green', colors: ['#0F4A35', '#156045', '#227A5A'], dark: '#04190F' },
  night: { label: 'Night', colors: ['#06070B', '#0D1019', '#181D2B'], dark: '#000000' },
  grey: { label: 'Light grey', colors: ['#E4E6E8', '#D9DCDF', '#CBCFD3'], dark: '#3A4048' },
  // Nothing behind the cut-outs: they stand in front of whatever is under them.
  none: { label: 'See-through', colors: [], dark: '#000000' }
};
/** Seconds a sheet takes to come down out of the wind, and to flow up from below. */
const PAPER = 1.45; const RISE = 1.2;
const WAYS = ['up', 'rise', 'left', 'right', 'drop', 'grow', 'paper', 'toss', 'away', 'there', 'swap'];

/** It comes as a white shape, winks its own colours, is white again, then they come back: the strength of `looks.white`. */
export function whiteFlicker(t, arrives = 0) {
  const f = FRAME; const a = Math.max(0, t); const b = a + arrives;
  const e = [[a, 1], [b + f * 3, 1, 'linear'], [b + f * 4, 0.12, 'linear'], [b + f * 6, 0.12, 'linear'], [b + f * 7, 1, 'linear'], [b + f * 11, 1, 'linear'], [b + f * 19, 0, 'cubic-out']];
  return keys(a > 0.01 ? [[0, 0], [a - 0.005, 0, 'linear'], ...e] : e);
}

/** "across down size way" for each, with ; between. What is left out is laid out by itself. */
function placesOf(text, n, tall) {
  const own = { 1: [[50, 97, 74]], 2: [[50, 88, 78], [50, 99, 56]], 3: [[50, 84, 72], [26, 97, 54], [75, 101, 60]] }[n] || Array.from({ length: n }, (_, i) => (i ? [12 + (76 * (i - 1)) / Math.max(1, n - 2), 96 + (i % 2) * 4, 46] : [50, 82, 70]));
  const given = String(text || '').split(/[;\n]+/).map((p) => p.trim().split(/[\s,]+/).filter(Boolean));
  return own.map((o, i) => {
    const g = given[i] || []; const num = g.map(Number).filter(Number.isFinite); const way = g.find((w) => WAYS.includes(w)) || (n > 2 && i ? (i % 2 ? 'left' : 'right') : 'up');
    return { x: num[0] ?? o[0], y: num[1] ?? o[1], size: (num[2] ?? o[2]) * (tall && num[2] === undefined ? 0.7 : 1), way };
  });
}

/**
 * A little theatre round the scene: drapes at the sides, a border above, the
 * front of the stage with its footlights below (where small captions sit).
 * `curtain`: 'open' pulls them apart at the start, 'close' brings them
 * together at the end, anything else leaves them drawn back.
 */
function theatreParts(width, height, seconds, curtain) {
  const u = Math.min(width, height); const tall = height > width; const floor = height * FLOOR; const nodes = []; const half = width / 2 + u * 0.01; const rest = (width * (tall ? 0.06 : 0.072)) / half; const folds = 7; const fw = half / folds;
  const front = shape('stage-front', 'Front of the stage', rect(width * 1.04, height - floor + 4), width / 2, (floor + height) / 2 + 2, { gradient: { type: 'linear', angle: 90, colors: ['#2B1512', '#1B0C0B', '#0C0505'] } });
  const T = curtain === 'open' ? [[0, 1], [0.1, 1], [0.85, rest, 'cubic-bezier(0.6, 0, 0.15, 1)'], [1.15, rest * 1.12, 'sine-in-out'], [1.5, rest, 'sine-in-out']] : curtain === 'close' ? [[0, rest], [Math.max(0.05, seconds - 0.85), rest], [Math.max(0.1, seconds - 0.08), 1, 'cubic-bezier(0.6, 0, 0.3, 1)']] : [[0, rest], [seconds / 2, rest * 1.05, 'sine-in-out'], [seconds, rest, 'sine-in-out']];
  [-1, 1].forEach((side) => { const id = side < 0 ? 'drape-left' : 'drape-right';
    nodes.push({ id, name: 'Curtain', kind: 'group', transform: { x: side < 0 ? -u * 0.005 : width + u * 0.005, scaleX: keys(T) } });
    for (let i = 0; i < folds; i++) nodes.push(shape(`${id}-${i + 1}`, 'Fold', rect(fw + 1.5, floor + u * 0.03, u * 0.012), -side * fw * (i + 0.5), (floor + u * 0.01) / 2, { gradient: { type: 'linear', angle: 0, colors: ['#4A060D', '#8C1420', '#C22433', '#8C1420', '#4A060D'] } }, { parent: id })); });
  // The border hangs in swags; each is a half ellipse with its own light.
  const swags = tall ? 4 : 7; const sw = width / swags; for (let i = 0; i < swags; i++) nodes.push(shape(`swag-${i + 1}`, 'Border', { type: 'svg', d: `M${r1(-sw / 2 - 1)},0 L${r1(sw / 2 + 1)},0 L${r1(sw / 2 + 1)},${r1(u * 0.035)} Q0,${r1(u * 0.135)} ${r1(-sw / 2 - 1)},${r1(u * 0.035)} Z` }, sw * (i + 0.5), -2, { gradient: { type: 'linear', angle: 90, colors: ['#3E050B', '#A51A28', '#6E0D17'] } }));
  nodes.push(front, shape('stage-edge', 'Edge of the stage', rect(width * 1.04, u * 0.008), width / 2, floor + u * 0.003, '#C99536'));
  const lamps = tall ? 5 : 9; for (let i = 0; i < lamps; i++) { const x = width * (0.1 + (0.8 * i) / (lamps - 1)); nodes.push(shape(`lamp-${i + 1}`, 'Footlight', { type: 'svg', d: `M${r1(-u * 0.032)},0 A${r1(u * 0.032)},${r1(u * 0.028)} 0 0 1 ${r1(u * 0.032)},0 Z` }, x, floor + u * 0.004, { gradient: { type: 'linear', angle: 90, colors: ['#7A5416', '#D9A441'] } })); }
  return nodes;
}
/** Where the stage's floor is, down the frame, when there is a theatre round it. */
const FLOOR = 0.845;

/** Cut-outs spring onto an empty page, each as it is named; the camera never stops. */
export function comesAlive({ width, height, seconds, heard, line, page, back, backRatio, pictures, spots, camera, arrive, ending, shows, theatre }) {
  const u = Math.min(width, height); const tall = height > width * 1.05; const cx = width / 2; const cy = height / 2; const clear = page === 'none' && shows !== 'video' && !back; const look = clear ? PAGES.none : PAGES[page]?.colors.length ? PAGES[page] : PAGES.warm;
  const list = pictures?.length ? pictures : back || shows === 'video' ? [] : ['', '']; const n = list.length; const staged = theatre && theatre !== 'none'; const G = staged ? FLOOR + 0.02 : 1; const at = placesOf(spots, n, tall);
  const raw = String(line || '').split(/[,;\n]+/).map((s) => s.trim()).slice(0, Math.max(1, n)); while (raw.length < n) raw.push(''); const white = raw.map((s) => /\*/.test(s)); const said = raw.map((s) => s.replace(/\*/g, '').trim());
  const start = theatre === 'open' ? 0.42 : arrive && arrive !== 'cut' ? 0.12 : 0;
  // With no words to wait for, they follow each other quickly; a named one lands on its word.
  const times = [];
  said.forEach((s, i) => {
    const before = i ? Math.max(...times) : -1; const soon = i ? before + (at[i].way === 'swap' ? Math.max(0.8, seconds * 0.4) : 0.22) : start + 0.05;
    const heardAt = s ? cue(s, (heard || []).filter((x) => x.t >= before - 0.05), null) : null; times.push(clamp(Math.max(before + 0.06, heardAt ?? soon), 0, Math.max(0, seconds - 0.1)));
  });
  // Pieces of one picture flow up from the front to the back: the road, then what stands behind it.
  let first = 0; while (first < n && at[first].way === 'rise' && !said[first]) first += 1;
  if (first > 1) { const step = Math.min(0.13, (seconds * 0.3) / first); for (let i = 0; i < first; i++) times[i] = start + 0.02 + step * (first - 1 - i); }
  // Turning into something takes the place of whatever stood nearest.
  const gone = {}; at.forEach((p, i) => { if (p.way !== 'swap' || !i) return; const live = at.map((q, k) => k).filter((k) => k < i && gone[k] === undefined && !['toss', 'away'].includes(at[k].way)); if (live.length) gone[live.sort((j, k) => Math.hypot(at[j].x - p.x, at[j].y - p.y) - Math.hypot(at[k].x - p.x, at[k].y - p.y) || k - j)[0]] = times[i]; });
  const nodes = []; const run = Math.min(1.5, seconds * 0.6);
  const zoom = { out: [1.42, 1.04, 1], in: [1, 1.06, 1.24], up: [1.12, 1.05, 1.02], still: [1.03, 1.02, 1] }[camera] || [1.42, 1.04, 1]; const tilt = { out: -7, in: 0, up: 3, still: 0 }[camera] ?? -7;
  nodes.push({ id: 'world', name: 'Camera', kind: 'group', transform: { x: cx, y: cy, rotation: keys([[0, tilt], [run, tilt * 0.06, LAND], [seconds, 0.35, 'linear']]) } });
  // Everything in the world moves by how near it is: 0 the sky, 1 right in front.
  const depth = (id, name, d, parent = 'world') => ({ id, name, kind: 'group', parent, transform: { y: camera === 'up' ? keys([[0, height * 0.5 * d], [run, 0, LAND]]) : 0, scale: keys(zoom.map((z, i) => [[0, run, seconds][i], r3(1 + (z - 1) * (0.25 + d)), i === 1 ? LAND : 'linear'])) } });
  const W = Math.hypot(width, height) * 1.12; nodes.push(depth('far', 'Page', 0));
  if (!clear) nodes.push(shape('page', 'Page', rect(W, W), 0, 0, { gradient: { type: 'linear', angle: 90, colors: [look.colors[0], ...look.colors, look.colors[2]] } }, { parent: 'far' }));
  // One slow shaft of light, so the empty page is a place.
  if (!clear) nodes.push(shape('shaft', 'Light', { type: 'svg', d: `M${r1(-u * 0.1)},${r1(-W / 2)} L${r1(u * 0.32)},${r1(-W / 2)} L${r1(u * 0.9)},${r1(W / 2)} L${r1(-u * 0.25)},${r1(W / 2)} Z` }, 0, 0, '#FFFFFF', { parent: 'far', transform: { x: keys([[0, -width * 0.25], [seconds, width * 0.1, 'linear']]), opacity: page === 'night' ? 0.05 : 0.14 }, effects: { blur: r1(u * 0.06) } }));
  if (shows === 'video') nodes.push(shape('video-back', 'Your video', rect(width * 1.26, height * 1.26), 0, 0, { color: '#101418', media: 'video', fit: 'cover' }, { parent: 'far' }));
  else if (back) {
    const R = backRatio > 0 ? backRatio : width / height; const bh = Math.max(height, width / R) * 1.2; const bw = bh * R;
    // The place itself is put together in front of you, piece by piece.
    const cols = tall ? 3 : 5; const rows = tall ? 5 : 3; const vw = Math.min(bw, width * 1.24); const vh = Math.min(bh, height * 1.24); const pw = vw / cols; const ph = vh / rows; const last = start + 0.62 + 0.055 * (cols + rows);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const t = start + 0.055 * (Math.abs(c - (cols - 1) / 2) * 1.4 + (rows - 1 - r)); const x = (c + 0.5) * pw - vw / 2; const y = (r + 0.5) * ph - vh / 2; const id = `pane-${r + 1}-${c + 1}`; const side = c % 2 ? 1 : -1;
      nodes.push(shape(id, 'Piece', rect(pw + 1, ph + 1), x, y, null, { parent: 'far', mask: true, out: last, transform: { y: keys([[t, y + height * 1.25], [t + 0.6, y, LAND]]), rotation: keys([[t, side * 14], [t + 0.6, 0, LAND]]) } }),
        { id: `${id}-picture`, name: 'Its picture', kind: 'media', parent: id, out: last, transform: { x: -x, y: -y }, media: { source: back, w: Math.round(bw), h: Math.round(bh), fit: 'cover' } });
    }
    nodes.push({ id: 'back', name: 'Back picture', kind: 'media', parent: 'far', in: last, transform: {}, media: { source: back, w: Math.round(bw), h: Math.round(bh), fit: 'cover' } });
  }
  const swaps = [];
  list.forEach((source, i) => {
    const p = at[i]; const toss = p.way === 'toss' || p.way === 'away'; const thrown = times[i]; const t = toss ? Math.min(thrown, (i ? times[i - 1] : start) + 0.05) : thrown; const swap = p.way === 'swap' && i > 0; const next = gone[i] ?? null; const d = p.way === 'rise' ? 0 : n > 1 ? 0.35 + (0.65 * i) / (n - 1) : 0.8; if (swap) swaps.push(t);
    const h = (height * G * p.size) / 100; const rise = p.way === 'rise'; const w = rise ? width * 1.5 : Math.min(h * 2.6, width * 1.5); const x = (p.x / 100) * width - cx; const y = (p.y / 100) * height * G - cy; const id = `thing-${i + 1}`; const lean = i % 2 ? 1 : -1; const off = h + (cy - y) + height * 0.35;
    if (i === n - 1 && ending === 'grey') {
      const g = i ? t : seconds * 0.45; nodes.push(shape('grey', 'Colour goes', rect(W, W), 0, 0, '#7A7A7A', { parent: 'world', blend: 'saturation', in: g, transform: { opacity: keys([[g, 0], [g + 0.2, 1]]) } }), shape('dim', 'Darker', rect(W, W), 0, 0, look.dark, { parent: 'world', in: g, transform: { opacity: keys([[g, 0], [g + 0.25, 0.34]]) } }));
    }
    nodes.push(depth(`plane-${i + 1}`, `How near ${i + 1}`, d));
    // How it gets there. It springs past, comes back, and then never stands quite still.
    const sway = [[t + 1.5, lean * 0.5, 'sine-in-out'], [t + 3, -lean * 0.4, 'sine-in-out'], [t + 5, lean * 0.4, 'sine-in-out'], [t + 7.5, -lean * 0.3, 'sine-in-out']]; const T = { x, y }; let turn = [[t, lean * 7], [t + 0.36, -lean * 1.6, 'cubic-out'], [t + 0.7, 0, 'sine-in-out']];
    if (p.way === 'up') { T.y = keys([[t, y + off], [t + 0.34, y - h * 0.045, 'cubic-out'], [t + 0.52, y + h * 0.012, 'sine-in-out'], [t + 0.68, y, 'sine-in-out']]); T.scaleY = keys([[t, 1.16], [t + 0.36, 1.03, 'cubic-out'], [t + 0.5, 0.965, 'sine-in-out'], [t + 0.72, 1, 'sine-in-out']]); }
    else if (p.way === 'drop') { T.y = keys([[t, y - h - height * 0.7], [t + 0.3, y, 'cubic-in'], [t + 0.42, y - h * 0.05, 'cubic-out'], [t + 0.56, y, 'cubic-in']]); T.scaleY = keys([[t, 1.08], [t + 0.3, 1.06], [t + 0.35, 0.9, 'cubic-out'], [t + 0.5, 1.02, 'sine-in-out'], [t + 0.66, 1, 'sine-in-out']]); }
    else if (p.way === 'left' || p.way === 'right') {
      const s = p.way === 'left' ? -1 : 1; const far = s * (cx + w * 0.55) * 1.35; const D = 1.05; const jog = [[t, y]]; for (let k = 1; k <= 6; k++) jog.push([t + (D * k) / 6, y - (k % 2 ? h * 0.018 * (1 - k / 7) : 0), 'sine-in-out']);
      T.x = keys([[t, far], [t + D, x, 'cubic-bezier(0.14, 0.75, 0.25, 1)'], [Math.max(t + D + 0.1, seconds), x - s * u * 0.035, 'linear']]); T.y = keys(jog); turn = [[t, -s * 2.4], [t + D * 0.6, s * 1.1, 'sine-in-out'], [t + D, 0, 'sine-in-out']];
    } else if (p.way === 'grow') { T.scale = keys([[t, 0], [t + 0.24, 1.1, 'cubic-out'], [t + 0.38, 0.97, 'sine-in-out'], [t + 0.52, 1, 'sine-in-out']]); }
    else if (swap) { turn = [[t, lean * 2.5], [t + 0.12, -lean, 'cubic-out'], [t + 0.3, 0, 'sine-in-out']]; T.scale = keys([[t, 1.09], [t + 0.3, 1, LAND]]); } else turn = [[t, 0]];
    if (rise) {
      // It flows up from under the frame like a sheet being drawn out, goes a little too far, and lies down flat.
      const s = p.x > 58 ? 1 : p.x < 42 ? -1 : 0; T.y = keys([[t, y + height * 1.1], [t + RISE * 0.62, y - height * 0.035, 'cubic-bezier(0.2, 0.7, 0.3, 1)'], [t + RISE, y, 'sine-in-out']]); T.x = keys([[t, x + s * width * 0.12], [t + RISE * 0.8, x, 'cubic-out']]); turn = [[t, s * 7 || lean * 3], [t + RISE * 0.62, -s * 1.2, 'cubic-out'], [t + RISE, 0, 'sine-in-out']];
    }
    if (p.way === 'paper') {
      // Let go of in the wind: it swoops in from high up, dips, is lifted once more, and lies down where it belongs.
      const s = p.x > 58 ? 1 : -1; const D = PAPER;
      T.x = keys([[t, x + s * (width * 0.62 + w * 0.3)], [t + D * 0.38, x - s * width * 0.07, 'sine-in-out'], [t + D * 0.7, x + s * width * 0.03, 'sine-in-out'], [t + D, x, 'sine-in-out']]); T.y = keys([[t, y - height * 0.95], [t + D * 0.38, y + h * 0.1, 'sine-in-out'], [t + D * 0.7, y - h * 0.13, 'sine-in-out'], [t + D, y, 'cubic-bezier(0.4, 0, 0.3, 1)']]);
      T.scale = keys([[t, 0.62], [t + D * 0.7, 0.94, 'sine-in-out'], [t + D, 1, 'sine-in-out']]); turn = [[t, s * 34], [t + D * 0.38, -s * 13, 'sine-in-out'], [t + D * 0.7, s * 6, 'sine-in-out'], [t + D, 0, 'sine-in-out']];
    }
    if (p.way === 'away') {
      const go = Math.max(t + 0.3, thrown); T.x = keys([[t, x], [go, x], [go + 0.2, x - u * 0.02, 'sine-in-out'], [go + 1.05, cx + w * 0.75, 'cubic-in']]); T.y = y; turn = [[t, 0], [go, 0], [go + 0.2, 1.4, 'sine-in-out'], [go + 0.6, -1.8, 'sine-in-out']];
    } else if (toss) {
      // Held up for a look, then thrown over a shoulder.
      const go = Math.max(t + 0.75, thrown); const side = p.x > 55 ? 1 : p.x < 45 ? -1 : lean; T.y = keys([[t, y + off], [t + 0.34, y - h * 0.045, 'cubic-out'], [t + 0.6, y, 'sine-in-out'], [go - 0.12, y], [go, y + h * 0.05, 'sine-in-out'], [go + 0.32, y - height * 0.3, 'cubic-out'], [go + 0.95, y + height * 1.1, 'cubic-in']]); T.x = keys([[go, x], [go + 0.95, x + side * (width * 0.62), 'linear']]); turn = [[t, lean * 6], [t + 0.4, 0, 'cubic-out'], [go, -side * 5, 'sine-in-out'], [go + 0.95, side * 260, 'linear']];
    }
    const from = turn[turn.length - 1][0]; T.rotation = keys([...turn, ...(rise ? [] : sway.filter(([k]) => k > from + 0.3))]);
    const life = { in: ['there', 'away'].includes(p.way) ? 0 : t, ...(next != null ? { out: next } : {}) }; const paper = p.way === 'paper'; const flow = paper ? [[t, 1], [t + PAPER * 0.6, 0.75, 'linear'], [t + PAPER * 1.02, 0, 'sine-in-out']] : rise ? [[t, 1], [t + RISE * 0.45, 0.85, 'linear'], [t + RISE * 1.02, 0, 'sine-in-out']] : null; const worn = { ...(white[i] ? { white: whiteFlicker(t, ['left', 'right'].includes(p.way) ? 0.36 : p.way === 'there' ? 0 : 0.16) } : {}), ...(flow ? { flutter: keys(flow) } : {}) }; const looks = Object.keys(worn).length ? { looks: worn } : {};
    nodes.push({ id, name: `Thing ${i + 1}`, kind: 'group', parent: `plane-${i + 1}`, ...life, ...(swap || flow || p.way === 'there' ? {} : { motionBlur: { shutter: 170, samples: 6 } }), transform: T });
    if (p.y > 88 && h > 0 && !rise) nodes.push(shape(`${id}-shade`, 'Its shadow', { type: 'ellipse', w: r1(Math.min(w, h * 1.3) * 0.82), h: r1(h * 0.07) }, 0, -h * 0.01, '#000000', { parent: id, transform: { opacity: paper ? keys([[t + PAPER * 0.75, 0], [t + PAPER, 0.38]]) : 0.38 }, effects: { blur: r1(u * 0.014) } }));
    nodes.push(source ? { id: `${id}-picture`, name: `Picture ${i + 1}`, kind: 'media', parent: id, ...looks, transform: { y: -h / 2 }, media: { source, w: r1(w), h: r1(h), fit: 'contain', align: 'bottom' } }
      : shape(`${id}-picture`, `Picture ${i + 1} (pick a cut-out)`, i % 2 ? { type: 'ellipse', w: r1(h * 0.6), h: r1(h * 0.6) } : rect(h * 0.95, h, h * 0.03), 0, i % 2 ? -h * 0.3 : -h / 2, i % 2 ? '#F2C230' : '#1F3A5F', { parent: id, ...looks }));
  });
  // Turning into something else: the light blows out, then settles.
  swaps.forEach((t, i) => nodes.push(shape(`blown-${i + 1}`, 'Too much light', cover(width, height), cx, cy, '#FFFFFF', { in: Math.max(0, t - FRAME), out: t + 0.4, transform: { opacity: keys([[Math.max(0, t - FRAME), 0.55], [t + 0.01, 0.94, 'linear'], [t + FRAME * 2, 0.7, 'linear'], [t + 0.36, 0, 'cubic-out']]) } })));
  if (staged) nodes.push(...theatreParts(width, height, seconds, theatre));
  return clear ? { width, height, nodes } : stage(width, height, look.colors[1], arrive, nodes);
}

/** When each word of `list` is said, after `from`; evenly without a voice. */
function wordTimes(list, heard, from, even) {
  const near = (heard || []).filter((h) => h.t > from).slice(0, list.length + 10); const found = timesFor(list.join(' '), near); const at = found && filledTimes(found);
  return { times: (at || even).map((t) => Math.max(0, t - (at ? LEAD : 0))), last: at ? Math.max(...at) : even[even.length - 1], end: at ? near.find((h) => Math.abs(h.t - at[at.length - 1]) < 0.02)?.e : null };
}

/** What a voice says as short phrases: a new one after a stop, a breath, or five words. */
function phrasesOf(heard) {
  const out = []; let open = [];
  (heard || []).forEach((h, i) => { open.push(h.w); const next = heard[i + 1]; const stop = /[.!?:;]["')\]”’]*$/.test(h.w) || (/,$/.test(h.w) && open.length > 1); if (!next || stop || open.length >= 5 || next.t - h.e > 0.32) { out.push(open.join(' ')); open = []; } });
  return out;
}

/**
 * How one caption word comes and goes. Falling: said, it hangs a moment, then
 * drops off the frame, each word tumbling its own way. Climbing back: it comes
 * up from down there, tumbling, into its place.
 */
function acting(moves, { x, y, t, leave, i, base, down }) {
  const way = Math.sin(i * 5.1 + 0.8); const spin = (way < 0 ? -1 : 1) * (50 + 60 * Math.abs(Math.cos(i * 3.3)));
  if (moves === 'fall') {
    const f = Math.max(t + 0.15, leave - 0.1 + i * 0.05);
    return { x: keys([[f, x], [f + 0.75, x + way * base * 3, 'linear']]), y: keys([[t, y + base * 0.22], [t + 0.14, y, 'cubic-out'], [f, y], [f + 0.1, y - base * 0.5, 'cubic-out'], [f + 0.75, y + down, 'cubic-in']]), rotation: keys([[f, 0], [f + 0.75, spin, 'sine-in']]), opacity: keys([[t, 0], [t + 0.09, 1]]) };
  }
  if (moves === 'back') return { x: keys([[t - 0.3, x + way * base * 3], [t + 0.2, x, 'cubic-out']]), y: keys([[t - 0.3, y + down], [t + 0.12, y - base * 0.4, 'cubic-out'], [t + 0.26, y, 'sine-in-out']]), rotation: keys([[t - 0.3, spin], [t + 0.2, 0, 'cubic-out']]) };
  return { x, y: keys([[t, y + base * 0.22], [t + 0.16, y, 'cubic-out']]), opacity: keys([[t, 0], [t + 0.09, 1]]) };
}

/** Small captions over your video, a phrase at a time, each word as it is said. One size, one colour. */
export function smallCaptions({ width, height, glyphs, seconds, heard, line, place, size, moves, ink, shade }) {
  const u = Math.min(width, height); const tall = height > width * 1.05; const base = u * (tall ? 0.054 : 0.05) * ({ small: 0.84, large: 1.2 }[size] || 1); const room = width * (tall ? 0.78 : 0.5);
  const written = String(line || '').trim() ? String(line).split(/\s*[/\n]\s*/).filter(Boolean) : phrasesOf(heard); const phrases = (written.length ? written.slice(0, 90) : ['Your words here']).map((p) => p.split(/\s+/).filter(Boolean)); const total = phrases.reduce((s, p) => s + p.length, 0);
  // Words nobody says stay up to the end of their clip.
  const unsaid = written.length > 0 && !timesFor(phrases[phrases.length - 1].join(' '), heard || []);
  let from = -1; let count = 0; const timed = phrases.map((p) => { const w = wordTimes(p, heard, from, p.map((_, i) => Math.max(from + 0.05, phrases.length === 1 ? i * Math.min(0.32, (seconds * 0.92) / total) : ((count + i) / total) * seconds * 0.92))); count += p.length; from = w.last + 0.001; return { words: p, ...w, end: w.end ?? w.last + 0.5 }; });
  const x0 = { left: width * (tall ? 0.1 : 0.07), right: width * (tall ? 0.9 : 0.93) }[place] ?? width / 2; const low = height * ({ top: tall ? 0.18 : 0.13, middle: 0.52 }[place] || (tall ? 0.77 : 0.93)); const nodes = [];
  // A soft shade right across, so words can be read on a busy picture.
  if (shade === 'soft') nodes.push(shape('shade', 'Shade', rect(width * 1.3, base * 3.4), width / 2, low + base * (place === 'top' ? 0.1 : -0.25), ink === 'black' ? '#FFFFFF' : '#000000', { transform: { opacity: 0.62 }, effects: { blur: r1(base * 1.1) } }));
  timed.forEach((p, n) => {
    const next = timed[n + 1]?.times[0]; const leave = Math.min(seconds, Math.max(p.times[p.times.length - 1] + 0.2, Math.min((next ?? seconds) - (moves === 'back' && next ? 0.3 : 0), unsaid && next === undefined ? seconds : p.end + 0.6))); const wide = p.words.map((w) => widthOf(glyphs, w, PLAIN.track, PLAIN.font, PLAIN.weight) * base); const gap = base * 0.26; const span = (a, b) => wide.slice(a, b).reduce((s, w) => s + w, 0) + gap * (b - a - 1);
    let rows = [[0, wide.length]]; if (span(0, wide.length) > room) { let best = null; for (let c = 1; c < wide.length; c++) { const worst = Math.max(span(0, c), span(c, wide.length)); if (!best || worst < best.worst) best = { worst, c }; } if (best) rows = [[0, best.c], [best.c, wide.length]]; }
    const widest = Math.max(...rows.map(([a, b]) => span(a, b))); const k = Math.min(1, room / widest); const mid = place === 'left' ? x0 + (widest * k) / 2 : place === 'right' ? x0 - (widest * k) / 2 : x0; const s = n % 2 ? 1 : -1; const early = moves === 'back' ? 0.3 : 0; const t0 = Math.max(0, p.times[0] - early); const end = p.end; const stays = moves === 'fall' ? Math.min(seconds, p.end + 1.3) : leave; const id = `say-${n + 1}`;
    const move = { drift: { x: keys([[t0, mid - s * base * 0.7], [leave, mid + s * base * 0.7, 'linear']]) }, turn: { rotation: keys([[t0, s * 3.4], [leave, -s * 2, 'cubic-out']]), scale: keys([[t0, 1.1], [leave, 1, 'cubic-out']]) } }[moves] || {};
    nodes.push({ id, name: p.words.join(' ').slice(0, 40), kind: 'group', in: t0, out: Math.max(stays, t0 + 0.05), transform: { x: mid, y: low, ...move } });
    rows.forEach(([a, b], ri) => { let x = -(span(a, b) * k) / 2; for (let i = a; i < b; i++) { const t = p.times[i]; const step = moves === 'steps' ? Math.sin(i * 2.4 + n) * base * 0.28 : 0; const y = (place === 'top' ? ri : ri - rows.length + 1) * base * 1.25 * k + step; nodes.push({ id: `${id}-${i + 1}`, name: p.words[i].slice(0, 40), kind: 'text', parent: id, in: Math.max(0, t - early), transform: acting(moves, { x: x + (wide[i] * k) / 2, y, t, leave: end, i, base, down: height - low + base * 2 }), text: { content: p.words[i], font: PLAIN.font, size: r1(base * k), weight: PLAIN.weight, color: ink === 'black' ? '#15110C' : '#FFFFFF', align: 'center', tracking: PLAIN.track, lineHeight: 1 }, effects: { shadowOpacity: ink === 'black' ? 0 : 0.95, shadowBlur: r1(base * 0.32), shadowY: r1(base * 0.05) } }); x += (wide[i] + gap) * k; } });
  });
  return { width, height, nodes };
}

const say = (key, label, value, more = {}) => ({ key, label, type: 'text', value, ...more });
const pick = (key, label, value, options) => ({ key, label, type: 'choice', value, columns: 2, options });
const PAGE = (value) => pick('page', 'Page', value, Object.entries(PAGES).map(([id, p]) => [id, p.label])); const COMES = pick('arrive', 'How it takes over', 'cut', ARRIVALS);

export const ALIVE_SCENES = {
  comesAlive: { label: 'Comes alive', description: 'Cut-outs spring onto an empty page.', duration: 4, build: comesAlive, showsVideo: 'shows',
    fields: [{ ...say('line', 'When each comes, with commas', '', { max: 200, hint: 'A word from the voice for each picture. Put *stars* round one and it turns white first, so people look at it.' }), optional: true }, { key: 'pictures', label: 'Cut-outs, far to near', type: 'pictures', value: [], max: 10 }, { ...say('spots', 'Where each stands (optional)', '', { max: 400, hint: 'Across, down and height in percent, then up, rise (flows up from the bottom like a sheet; the pieces of one picture follow each other, front first), left, right, drop, grow, paper (flies in on the wind), toss (thrown away at its word), away (drives off), there or swap. Like 50 98 70 up; 30 100 50 left.' }), optional: true }, PAGE('warm'), { key: 'back', label: 'Back picture (optional)', type: 'picture', value: '' }, pick('shows', 'Behind them', 'page', [['page', 'The page'], ['video', 'My video']]), pick('camera', 'Camera', 'out', [['out', 'Pulls back'], ['in', 'Moves in'], ['up', 'Rises'], ['still', 'Nearly still']]), pick('ending', 'When the last one comes', 'colour', [['colour', 'Colour stays'], ['grey', 'The rest goes grey']]), pick('theatre', 'Little theatre', 'none', [['none', 'None'], ['stage', 'Round it'], ['open', 'Curtain opens'], ['close', 'Curtain closes']]), COMES] },
  smallCaptions: { label: 'Small captions', description: 'What is said, small and plain.', duration: 6, build: smallCaptions, fills: false,
    fields: [{ ...say('line', 'Words (empty: from the voice)', '', { max: 1600, hint: '/ starts a new phrase.' }), optional: true }, pick('place', 'Where', 'bottom', [['bottom', 'Bottom'], ['top', 'Top'], ['middle', 'Middle'], ['left', 'Bottom left'], ['right', 'Bottom right']]), pick('moves', 'They', 'still', [['still', 'Stay still'], ['drift', 'Drift'], ['turn', 'Turn a little'], ['steps', 'Go up and down'], ['fall', 'Fall away'], ['back', 'Climb back up']]), pick('ink', 'Colour', 'white', [['white', 'White'], ['black', 'Black']]), pick('shade', 'Shade behind', 'none', [['none', 'None'], ['soft', 'Soft']]), pick('size', 'Size', 'normal', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']])] }
};
