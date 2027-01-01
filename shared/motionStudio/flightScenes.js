/**
 * THE FLYING CAMERA (V2.9.138): pictures and words put in order, and a camera
 * that travels from one to the next, then shows them all together.
 *
 *   stops = [{ source, ratio, text, word, stay }]
 *     source   'image:<assetId>', or '' for words alone
 *     ratio    the picture's width over its height
 *     text     written with the picture, or the stop itself
 *     word     when it follows the voice: the word the camera arrives on ('' = its own text)
 *     stay     how long it stays, beside the others: 'quick' | 'normal' | 'long'
 *     front    the same picture with its background cut away: what is in it stands out of the photo ('' = no)
 *     lift     then, how much of the photo's top is taken down for it to stand out of (0 to 0.45)
 *     tone     the colour its picture is remembered by ('' = not known, ./mainColour.js), for "Their own colours"
 *
 * The camera is ordinary keys: one when it arrives, one when it leaves. So
 * turned into parts, a flight can be changed on the timeline like anything
 * else (the one 'like a gimbal' is a curve: ./gimbalScene.js). Things the camera has gone past are faded out before they reach it.
 * Pure: settings in, scene out.
 */
import { keys, evaluateProp } from './props.js';
import { mixColours } from '../keyframes.js';
import { perspectiveDistance } from '../transform3d.js';
import { cue } from './voice.js';
import { torn } from './storyScenes.js';
import { gimbal } from './gimbalScene.js';
import { fit, shape, rect, circle, frame, inkOn, col, OUT } from './fullScenes.js';

const HEAD = { font: 'Instrument Sans Narrow', weight: 700, track: -0.022 };
const SERIF = { font: 'Newsreader', weight: 800, track: -0.02 };
export const FLIGHT_FONT = { font: HEAD.font, weight: HEAD.weight, fonts: [{ font: HEAD.font, weight: HEAD.weight, face: 'bold' }, { font: SERIF.font, weight: SERIF.weight, face: 'bold' }] };

export const MAX_STOPS = 12;
export const STOP_TEXT_MAX = 60;
export const STAYS = [['quick', 'Quick', 0.6], ['normal', 'Normal', 1], ['long', 'Long', 1.8]];
export const EXAMPLE_STOPS = Object.freeze(['Your first idea', 'Then the next', 'And one more'].map((text) => Object.freeze({ source: '', ratio: 1, text, word: '', stay: 'normal', tone: '', front: '', lift: 0 })));

/** The stops, cleaned; `picture(source)` says whether a source is a picture. Ones with nothing in them stay while they are being filled in. */
export function cleanStops(raw, picture) {
  if (!Array.isArray(raw)) return EXAMPLE_STOPS.map((s) => ({ ...s }));
  const words = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trimStart().slice(0, STOP_TEXT_MAX) : '');
  return raw.filter((s) => s && typeof s === 'object').slice(0, MAX_STOPS).map((s) => {
    const has = !!picture(s.source); const ratio = Number(s.ratio); const front = has && picture(s.front) ? s.front : '';
    return { source: has ? s.source : '', ratio: has && Number.isFinite(ratio) && ratio > 0 ? ratio : 1, text: words(s.text), word: words(s.word), stay: STAYS.some(([id]) => id === s.stay) ? s.stay : 'normal', tone: has && /^#[0-9a-f]{6}$/i.test(s.tone) ? s.tone : '', front, lift: front ? r3(clamp(Number(s.lift) || 0, 0, 0.45)) : 0 };
  });
}

const r1 = (v) => Math.round(v * 10) / 10 || 0;
const r3 = (v) => Math.round(v * 1000) / 1000 || 0;
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const RAD = Math.PI / 180;
const GLIDE = 'cubic-bezier(0.6, 0, 0.18, 1)';
const FADE_STEP = 1 / 30;

/** Numbers that look random and never change. */
function dice(seed) {
  let a = (seed * 0x9E3779B1) >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// --- When -------------------------------------------------------------------------------------

/** When the camera arrives at each stop and sets off again, and when it starts to show them all (null: it never does). */
export function flightTimes(stops, seconds, { all = true, heard = null, title = '' } = {}) {
  const n = stops.length; const D = Math.max(0.1, seconds);
  const planned = all ? D - clamp(D * 0.26, Math.min(0.8, D * 0.3), 3.2) : D;
  const weight = stops.map((s) => STAYS.find(([id]) => id === s.stay)?.[2] ?? 1); const sum = weight.reduce((a, b) => a + b, 0) || 1;
  let from = 0; const own = weight.map((w) => { const at = from; from += (w / sum) * planned; return at; });
  // What the voice says comes first; the ones it does not say sit between their neighbours.
  const said = heard?.length ? stops.map((s, i) => (i ? cue(s.word || s.text, heard, null) : 0)) : null;
  let arrive = own; let show = all ? planned : null;
  if (said?.some((t, i) => i && t != null)) {
    let last = 0; const known = said.map((t, i) => { if (t == null || (i && t <= last)) return i ? null : 0; last = t; return t; });
    const tail = title && all ? cue(title, heard, null) : null;
    show = all ? Math.max(tail != null && tail > last ? tail - 0.5 : planned, last + 0.6) : null;
    if (show != null && show > D - 0.3) show = Math.max(last + 0.3, D - 0.6);
    const end = show ?? D;
    arrive = known.map((t, i) => {
      if (t != null) return t;
      const a = known.findLastIndex((v, j) => j < i && v != null); const b = known.findIndex((v, j) => j > i && v != null);
      const [t0, t1, m] = [known[a], b < 0 ? end : known[b], b < 0 ? n : b]; return t0 + ((t1 - t0) * (i - a)) / (m - a);
    });
  }
  const end = show ?? D;
  return { show, stops: arrive.map((at, i) => { const next = i < n - 1 ? arrive[i + 1] : end; const last = i === n - 1; const gap = Math.max(0.02, next - at); return { at: r3(at), leave: r3(last ? next : next - Math.min(0.95, gap * 0.58)) }; }) };
}

// --- Where ------------------------------------------------------------------------------------

/** The four flights. Each puts the stops in space and says where the camera is while it is at one. */
const FLIGHTS = {
  past: { gathers: true, place: (i, n, m) => ({ x: (i % 2 ? 1 : -1) * m.width * (n > 1 ? 0.34 : 0), y: ((i * 7) % 5 - 2) * m.height * 0.03, z: i * m.f * 1.5, ry: (i % 2 ? 1 : -1) * 7 }) },
  circle: { place: (i, n, m) => { const a = (i / n) * 360; const R = n < 2 ? 0 : Math.max(m.reach * 0.95, (m.reach * 1.12) / (2 * Math.sin(Math.PI / n))); return { x: R * Math.sin(a * RAD), y: -R * Math.cos(a * RAD), z: 0, ry: 0, turn: a, radius: R }; } },
  trail: { place: (i, n, m) => { const side = i % 2 ? 1 : -1; const along = (i - (n - 1) / 2); if (m.tall && n > 6) return { x: [-1, 0, 1, 0][i % 4] * m.boxW * 1.02, y: along * m.boxH * 0.52, z: 0, ry: 0 }; return m.tall ? { x: side * m.boxW * 0.62, y: along * m.boxH * 0.64, z: 0, ry: 0 } : { x: along * m.boxW * 0.66, y: side * m.boxH * 0.56, z: 0, ry: 0 }; } },
  tower: { gathers: true, place: (i, n, m) => { const a = i * 62; const R = m.boxW * 1.02; return { x: R * Math.sin(a * RAD), y: (i - (n - 1) / 2) * m.boxH * 0.62, z: -R * Math.cos(a * RAD), ry: a, orbit: a, axis: R }; } }
};
export const FLIGHT_STYLES = [['past', 'Fly past them'], ['circle', 'Round a circle'], ['trail', 'Along a trail'], ['tower', 'Up a spiral'], ['gimbal', 'Like a gimbal']];

/** Side by side on a wall that suits the frame, for the ones that come together at the end. */
function wall(n, m) {
  let best = null;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols); const far = Math.max((cols * m.boxW * 1.1) / m.width, (rows * m.boxH * 1.1) / (m.height * 0.74));
    if (!best || far < best.far - 1e-6) best = { cols, rows, far };
  }
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / best.cols); const here = row === best.rows - 1 ? n - row * best.cols : best.cols;
    return { x: ((i % best.cols) - (here - 1) / 2) * m.boxW * 1.1, y: (row - (best.rows - 1) / 2) * m.boxH * 1.1, z: 0 };
  });
}

// --- What stands there --------------------------------------------------------------------------

const PAPER = '#F0E4CC'; const PAPER_INK = '#1E1713';
/** The colour behind each stop: its picture's own; words alone keep the one before them. */
function tonesOf(stops, back) { let last = stops.find((s) => s.tone)?.tone || back; return stops.map((s) => { last = s.tone || last; return last; }); }
const words = (id, name, face, set, x, y, color, rest = {}) => ({
  id, name, kind: 'text', ...rest, transform: { x: r1(x), y: r1(y + set.size * 0.34), ...(rest.transform || {}) },
  text: { content: set.content, font: face.font, size: set.size, weight: face.weight, italic: false, color, align: 'center', tracking: face.track, lineHeight: 1 }
});
/** One stop: { parts, w, h }, its parts inside `id`, round its own middle. */
function stand(id, stop, seed, m, { look, grey, ink, float }, slim = 1) {
  const has = !!stop.source; const text = stop.text.trim(); const ratio = clamp(stop.ratio || 1, look === 'plain' ? 0.5 : 0.6, look === 'plain' ? 2 : 1.45);
  const maxW = m.boxW * 0.94; const maxH = m.boxH * 0.94; const body = `${id}-body`;
  // Stands out of its photo: the photo's top comes down, and the cut-out lies exactly over it, a little nearer.
  const out = look === 'plain' && stop.front; const near = m.f * 0.035;
  /** The photo without its top; the two dots keep the picture placed as if it were whole. */
  const lowered = (w, h, r) => { const [l, t, b] = [-w / 2, -h / 2 + h * stop.lift, h / 2].map(r1); const x = -l; const q = r1(r); return { type: 'svg', d: `M${l},${r1(-h / 2)}h0.01M${r1(l + r)},${t}H${r1(x - r)}Q${x},${t} ${x},${r1(t + q)}V${r1(b - r)}Q${x},${b} ${r1(x - r)},${b}H${r1(l + r)}Q${l},${b} ${l},${r1(b - r)}V${r1(t + q)}Q${l},${t} ${r1(l + r)},${t}Z` }; };
  const picture = (parent, w, h, y, r = 0) => ({ id: `${id}-picture`, name: 'Picture', kind: 'shape', parent, shape: out ? lowered(w, h, r) : rect(w, h, r), transform: { x: 0, y: r1(y) }, fill: { color: out ? 'none' : '#8C8A86', media: stop.source }, ...(float && look === 'plain' ? { effects: { shadowColor: '#0B0B0E', shadowOpacity: 0.28, shadowBlur: r1(m.u * 0.06), shadowY: r1(m.u * 0.03) } } : {}), ...(grey ? { looks: { duotone: 1, duoDark: '#141210', duoLight: look === 'plain' ? '#F4F4F2' : '#F3E8D2' } } : {}) });
  if (look === 'plain') {
    if (!has) { const set = fit(m.glyphs, text || ' ', maxW, m.u * 0.2, { ...HEAD, lines: 3, maxH: maxH * 0.7 }); return { parts: text ? [words(`${id}-words`, 'Words', HEAD, set, 0, 0, ink, { parent: id })] : [], w: maxW, h: set.size * set.lines }; }
    const set = text ? fit(m.glyphs, text, maxW, m.u * 0.075, { ...HEAD, lines: 2 }) : null; const foot = set ? set.size * (set.lines + 0.55) : 0;
    const h = Math.min(maxH - foot, maxW / ratio); const w = h * ratio;
    const up = out ? h * Math.max(0, stop.lift - 0.13) * 0.5 : 0; // What shows is in the middle, not the whole photo.
    return { parts: [picture(id, w, h, -foot / 2 - up, m.u * 0.022), ...(out ? [{ ...picture(id, w, h, 0), id: `${id}-front`, name: 'Out of the photo', shape: rect(w, h, m.u * 0.022), fill: { color: 'none', media: stop.front }, transform: { x: 0, y: r1(-foot / 2 - up), z: r1(-near), scale: r3(1 - near / m.f) }, effects: undefined }] : []), ...(set ? [words(`${id}-words`, 'Words', HEAD, set, 0, h / 2 - up + foot * 0.08, ink, { parent: id })] : [])], w, h: h + foot };
  }
  const news = look === 'news'; const card = look === 'card'; const face = news ? SERIF : HEAD; const paper = look === 'print' ? '#FFFFFF' : PAPER;
  const w = has ? Math.min(maxW, maxH * 0.8) * slim : Math.min(maxW * 0.86, maxH / (card ? 1.35 : 0.72)); const pad = w * (card ? 0.1 : news ? 0.055 : 0.05); const inner = w - pad * 2;
  const back = (spec) => shape(body, 'Paper', spec, 0, 0, { gradient: { type: 'linear', angle: 70, colors: [mixColours(paper, '#FFFFFF', 0.35), paper, mixColours(paper, '#7A5A30', look === 'print' ? 0.05 : 0.16)] } }, { parent: id });
  const edge = (h) => (card ? [{ ...shape(`${id}-edge`, 'Line round it', rect(w - pad, h - pad, w * 0.035), 0, 0, null, { parent: body }), stroke: { color: PAPER_INK, width: Math.max(2, r1(w * 0.006)) } }] : []);
  if (!has) {
    const h = card ? w * 1.35 : w * 0.72; const set = fit(m.glyphs, text || ' ', inner * 0.9, w * 0.3, { ...face, lines: 3, maxH: h * 0.62 });
    return { parts: [back(news ? torn(w, h, w * 0.016, seed) : rect(w, h, w * (card ? 0.06 : 0.012))), ...edge(h), ...(text ? [words(`${id}-words`, 'Words', face, set, 0, 0, PAPER_INK, { parent: body })] : [])], w, h };
  }
  const set = text ? fit(m.glyphs, text, inner, w * (news ? 0.17 : 0.105), { ...face, lines: 2 }) : null; const line = set ? set.size * set.lines + pad * (news ? 0.8 : 1) : 0;
  const small = news ? w * 0.13 : 0; const room = maxH - pad * 2 - line - small;
  // Too tall for the space: a narrower one, never a picture with its head cut off.
  if (inner / ratio > room * 1.01 && slim > 0.45) return stand(id, stop, seed, m, { look, grey, ink, float }, slim * Math.max(0.8, Math.min(0.97, (room * ratio) / inner)));
  const ph = Math.min(inner / ratio, room); const h = ph + pad * 2 + line + small; const top = -h / 2 + pad;
  // A headline stands over a newspaper's picture; elsewhere the words go under it.
  const parts = [back(news ? torn(w, h, w * 0.016, seed) : rect(w, h, w * (card ? 0.06 : 0.012))), ...edge(h), picture(body, card ? inner * 0.95 : inner, card ? ph * 0.95 : ph, top + (news ? line : 0) + ph / 2)];
  if (set) parts.push(words(`${id}-words`, 'Words', face, set, 0, news ? top + (set.size * set.lines) / 2 : top + ph + line / 2, PAPER_INK, { parent: body }));
  if (news) {
    const roll = dice(seed + 40); let d = '';
    for (const x0 of [-inner / 2, inner * 0.03]) for (let i = 0; i < 4; i++) { const y = top + line + ph + small * (0.3 + i * 0.22); d += `M${r1(x0)},${r1(y)}L${r1(x0 + inner * 0.47 * (i === 3 ? 0.5 : 0.93 + roll() * 0.07))},${r1(y)}`; }
    parts.push({ ...shape(`${id}-print`, 'Small print', { type: 'svg', d }, 0, 0, null, { parent: body, transform: { opacity: 0.45 } }), stroke: { color: PAPER_INK, width: Math.max(1.5, r1(w * 0.008)) } });
  }
  return { parts, w, h };
}

// --- The scene ----------------------------------------------------------------------------------

/** Only the keys straight lines between the others would miss, by more than a hundredth. */
function thin(points) {
  const [[t0, a], [t1, b]] = [points[0], points.at(-1)]; let worst = 0.01; let at = 0;
  for (let i = 1; i < points.length - 1; i++) { const off = Math.abs(a + ((b - a) * (points[i][0] - t0)) / (t1 - t0) - points[i][1]); if (off > worst) { worst = off; at = i; } }
  return at ? [...thin(points.slice(0, at + 1)).slice(0, -1), ...thin(points.slice(at))] : [points[0], points.at(-1)];
}

export function flight({ width, height, glyphs, seconds = 9, heard = null, stops: given, style = 'past', look = 'plain', colours = 'full', ending = 'all', title = '', lines = 'on', behind = 'colour', back = '#14161B', ink = '#FFFFFF', pop = '#E0AE62' }) {
  const D = Math.max(0.1, seconds); const kept = (given || []).filter((s) => s.source || s.text.trim()); const stops = kept.length ? kept : EXAMPLE_STOPS; const n = stops.length;
  const f0 = frame(width, height); const m = { ...f0, width, height, glyphs, f: perspectiveDistance(80, width), boxW: f0.tall ? width * 0.8 : Math.min(width * 0.46, height * 0.8), boxH: f0.tall ? Math.min(height * 0.5, width * 0.98) : height * 0.7 };
  m.reach = Math.max(m.boxW, m.boxH);
  const low = style === 'gimbal'; const way = FLIGHTS[style] || FLIGHTS.past; const at = stops.map((_, i) => Object.fromEntries(Object.entries(way.place(i, n, m)).map(([k, v]) => [k, r3(v)]))); const all = ending === 'all' && n > 1;
  const when = flightTimes(stops, D, { all, heard, title }); const T = when.stops; const show = when.show; const there = all ? r3(Math.min(D, show + Math.min(1.7, (D - show) * 0.72))) : null;
  const name = title.trim(); const orbit = style === 'tower'; const round = style === 'circle';

  // Each in its own colour: the background turns into the next one's on the way, and goes pale when they are all there.
  const own = behind === 'own'; const tones = own ? tonesOf(stops, back) : []; const pale = own ? mixColours(tones[n - 1], '#FFFFFF', 0.9) : back; const dark = own ? mixColours(tones[n - 1], '#0B0B0E', 0.9) : ink;
  const melt = (colours, end) => keys([...T.flatMap(({ at: a, leave: l }, i) => [[a, colours[i], ...(i ? [GLIDE] : [])], ...(l - a > 0.002 ? [[l, colours[i], 'linear']] : [])]), ...(all ? [[there, end, GLIDE]] : [])]);
  const inks = own ? tones.map((c) => { const on = inkOn(c); return all ? keys([[show, on], [there, dark, GLIDE]]) : on; }) : stops.map(() => ink);

  // How far back the camera goes to have them all in, and where they are then.
  const last = way.gathers || low ? wall(n, m) : at; const made = stops.map((s, i) => stand(`stop-${i + 1}`, s, i + 3, m, { look, grey: colours === 'grey', ink: inks[i], float: own }));
  const reachX = Math.max(...last.map((p, i) => Math.abs(p.x) + made[i].w / 2)); const reachY = Math.max(...last.map((p, i) => Math.abs(p.y) + made[i].h / 2));
  const above = name && !round ? 0.15 : 0; const far = Math.max(1, (reachX * 2 * 1.1) / width, (reachY * 2 * 1.1) / (height * (0.86 - above)));

  const sky = behind === 'video' ? {} : own ? { background: { color: melt(tones.map((c) => mixColours(c, '#FFFFFF', 0.12)), mixColours(pale, '#FFFFFF', 0.4)), color2: melt(tones.map((c) => mixColours(c, '#000000', 0.07)), pale), angle: 180, opacity: 1 } } : { background: { color: mixColours(back, inkOn(back), 0.09), color2: mixColours(back, '#000000', 0.25), angle: 180, opacity: 1 } };
  const titled = (parent, y, w, size, maxH, count, flatZ = -4) => { const start = r3(clamp(cue(name, heard, show + (there - show) * 0.6), show, Math.max(show, D - 0.4))); const set = fit(glyphs, name, w, size, { ...HEAD, lines: count, maxH });
    return words('title', 'Title', HEAD, set, 0, y(set), own ? dark : ink, { parent, in: start, transform: { z: flatZ, opacity: keys([[start, 0], [r3(start + 0.25), 1, OUT]]), scale: keys([[start, 1.14], [r3(start + 0.5), 1, OUT]]) } }); };
  const overAll = (set) => -reachY - (set.size * set.lines) / 2 - height * 0.025 * far;
  if (low) {
    const backs = stops.map((s, i) => (look === 'plain' ? mixColours(s.tone || tones[i] || '#C9CCD6', '#FFFFFF', 0.25) : look === 'print' ? '#E4E6EC' : mixColours(PAPER, '#7A5A30', 0.2)));
    const nodes = gimbal({ D, n, m, T, show, there, all, made, stops, last, far, middle: (-above / 2) * height * far, backs, look, lean: [-3.2, 2.6, -1.8, 3.4, -2.4] });
    if (name && all) nodes.push(titled('floor', overAll, width * 0.86 * far, m.u * 0.15 * far, height * 0.13 * far, 2));
    return { width, height, ...sky, nodes };
  }

  // The camera, as keys. It is never quite still while it is somewhere, and swings a little wide on the way.
  const K = { x: [], y: [], z: [], push: [], ry: [], rx: [], roll: [], turn: [], radius: [] }; const put = (k, t, v, e) => K[k].push([t, r3(v), ...(e ? [e] : [])]);
  T.forEach(({ at: a, leave: l }, i) => {
    const p = at[i]; const s = i % 2 ? 1 : -1; const e = i ? GLIDE : undefined; const calm = Math.max(a, l - 0.001) > a; const hold = 'sine-in-out';
    const two = (k, v, w = v) => { put(k, a, v, e); if (calm) put(k, l, w, hold); };
    if (orbit) { two('y', p.y); two('ry', p.orbit - 4, p.orbit + 4); two('push', -p.axis, -p.axis + m.f * 0.07); } else {
      if (round) { two('turn', p.turn - 1.2, p.turn + 1.2); two('radius', p.radius); } else { two('x', p.x); two('y', p.y); two('z', p.z); }
      two('ry', (p.ry || 0) * 0.4 + s * 9, (p.ry || 0) * 0.4 - s * 3); two('push', i ? 0 : -m.f * 0.14, m.f * 0.07);
    }
    two('rx', 3 * s, -2 * s); two('roll', 1.6 * s, 0.4 * s);
    if (i < n - 1 && (round || style === 'trail')) put('push', r3((l + T[i + 1].at) / 2), -m.f * 0.55, 'sine-in-out');
  });
  if (all) {
    const flat = Math.round((at[n - 1].orbit || 0) / 360) * 360; const rest = m.f * (1 - far); const middle = (-above / 2) * height * far;
    [['x', 0], ['y', middle], ['z', 0], ['radius', 0], ['turn', at[n - 1].turn || 0]].forEach(([k, v]) => { if (K[k].length) put(k, there, v, GLIDE); });
    put('ry', there, flat - 8, GLIDE); put('rx', there, 5, GLIDE); put('roll', there, 0, GLIDE); put('push', there, rest * 1.06, GLIDE);
    if (there < D - 0.1) { put('ry', D, flat + 4, 'sine-in-out'); put('rx', D, 1, 'sine-in-out'); put('push', D, rest, 'sine-in-out'); }
  }
  const C = Object.fromEntries(Object.entries(K).filter(([, k]) => k.length).map(([k, v]) => [k, keys(v)])); const read = (k, t) => (C[k] ? evaluateProp(C[k], t) : 0);

  // Where each stop is through the flight; the ones that come together at the end leave their places for the wall.
  const leaves = way.gathers && all; const spot = (i) => { const p = at[i]; if (!leaves) return { x: p.x, y: p.y, z: p.z, ry: p.ry }; const q = last[i]; const go = (a, b) => keys([[show, r3(a)], [there, r3(b), GLIDE]]); return { x: go(p.x, q.x), y: go(p.y, q.y), z: go(p.z, q.z), ry: go(p.ry, Math.round(p.ry / 360) * 360) }; };
  /** Seen or not: faded before it reaches the camera, and when its back is turned. */
  // Words with no paper under them need nothing showing behind them.
  const bare = style === 'past' && look === 'plain' && stops.some((s) => !s.source);
  const seen = (p, far = false) => {
    const points = []; const count = Math.ceil(D / FADE_STEP);
    for (let i = 0; i <= count; i++) {
      const t = r3(Math.min(D, i * FADE_STEP)); const v = (q) => evaluateProp(q, t);
      const a = read('turn', t) * RAD; const R = read('radius', t); const target = round ? [R * Math.sin(a), -R * Math.cos(a), 0] : [read('x', t), read('y', t), read('z', t)];
      const ry = read('ry', t) * RAD; const rx = read('rx', t) * RAD; const off = m.f - read('push', t);
      // The way it looks: straight in, turned round the point it looks at.
      const look3 = [-Math.sin(ry) * Math.cos(rx), Math.sin(rx), Math.cos(ry) * Math.cos(rx)]; const d = [v(p.x) - target[0], v(p.y) - target[1], v(p.z) - target[2]];
      const depth = (d[0] * look3[0] + d[1] * look3[1] + d[2] * look3[2] + off) / m.f; const facing = Math.cos(v(p.ry) * RAD - ry);
      points.push([t, r3(clamp((depth - 0.36) / 0.26) * clamp((facing - 0.12) / 0.3) * (far && !(all && t > show) ? clamp((2.3 - depth) / 0.5) : 1))]);
    }
    const kept2 = thin(points); return kept2.every(([, o]) => o === kept2[0][1]) ? kept2[0][1] : keys(kept2.map(([t, o], i) => [t, o, ...(i ? ['linear'] : [])]));
  };

  const nodes = [
    { id: 'middle', name: 'Middle', kind: 'group', transform: { x: m.cx, y: m.cy } },
    { id: 'path', name: 'Where the camera looks', kind: 'group', parent: 'middle', transform: round ? { rotation: C.turn } : { x: C.x ?? 0, y: C.y ?? 0, z: C.z ?? 0 } },
    { id: 'camera', name: 'Camera', kind: 'camera', parent: 'path', camera: { perspective: 80 }, transform: { x: 0, y: round ? { k: C.radius.k.map((k) => ({ ...k, v: r3(-k.v) })) } : 0, z: C.push, rotateY: C.ry, rotateX: C.rx, rotation: C.roll } }
  ];
  // Specks at every depth, so the movement is felt even between two stops.
  const span = { x: Math.max(width, ...at.map((p) => Math.abs(p.x) * 2 + width)), y: Math.max(height, ...at.map((p) => Math.abs(p.y) * 2 + height)), z: Math.max(0, ...at.map((p) => p.z)) }; const roll = dice(11);
  const faint = (o) => (!own ? o : typeof o === 'number' ? r3(o * 0.14) : { k: o.k.map((k) => ({ ...k, v: r3(k.v * 0.14) })) });
  // Behind their own colours they are fewer, big and faint, like lights out of focus.
  for (let i = 0; i < (own ? 14 : 26); i++) {
    const p = { x: r1((roll() - 0.5) * span.x), y: r1((roll() - 0.5) * span.y), z: r1(m.f * (own ? 0.5 + roll() * 1.4 : 0.1 + roll() * 0.9) + (i / (own ? 14 : 26)) * span.z), ry: 0 }; const size = m.u * (own ? 0.04 + roll() * 0.13 : 0.006 + roll() * 0.009);
    nodes.push(shape(`speck-${i + 1}`, 'Speck', circle(size), p.x, p.y, own ? '#FFFFFF' : mixColours(back, ink, 0.4), { parent: 'middle', transform: { z: p.z, opacity: orbit ? (own ? 0.14 : 0.6) : faint(seen(p)) } }));
  }
  // The way from one to the next, drawn just ahead of the camera, in short pieces.
  if (lines === 'on' && !way.gathers) for (let i = 0; i < n - 1; i++) {
    const [a, b] = [at[i], at[i + 1]]; const long = Math.hypot(b.x - a.x, b.y - a.y) || 1; const bow = (style === 'circle' ? 0.14 : i % 2 ? 0.16 : -0.16) * long; const c = [(a.x + b.x) / 2 + ((b.y - a.y) / long) * bow, (a.y + b.y) / 2 - ((b.x - a.x) / long) * bow];
    const on = (u) => [(1 - u) ** 2 * a.x + 2 * u * (1 - u) * c[0] + u * u * b.x, (1 - u) ** 2 * a.y + 2 * u * (1 - u) * c[1] + u * u * b.y]; // It stops short of what stands there, so it never runs through words.
    const inside = ([x, y], k) => Math.abs(x - at[k].x) < made[k].w / 2 + m.u * 0.03 && Math.abs(y - at[k].y) < made[k].h / 2 + m.u * 0.03;
    let u0 = 0; let u1 = 1; while (u0 < 0.45 && inside(on(u0), i)) u0 += 0.01; while (u1 > 0.55 && inside(on(u1), i + 1)) u1 -= 0.01; const along = (k) => on(u0 + (u1 - u0) * k);
    const count = Math.max(2, Math.ceil(long / (width * 0.28))); const t0 = T[i].leave; const each = Math.max(0.02, (T[i + 1].at - t0) / count);
    for (let j = 0; j < count; j++) {
      const p = along(j / count); const q = along((j + 1) / count); const h = along((j + 0.5) / count); const start = r3(t0 + each * j * 0.85);
      nodes.push({ ...shape(`way-${i + 1}-${j + 1}`, 'Line', { type: 'svg', d: `M${r1(p[0] - h[0])},${r1(p[1] - h[1])}Q0,0 ${r1(q[0] - h[0])},${r1(q[1] - h[1])}` }, r1(h[0]), r1(h[1]), null, { parent: 'middle', transform: { z: 6 } }), in: start, stroke: { color: pop, width: r1(m.u * 0.009), cap: 'round', trimStart: 0, trimEnd: keys([[start, 0], [r3(start + each), 1, 'linear']]) } });
    }
  }
  // Nearest last, so one in front covers the one behind it.
  stops.map((_, i) => i).sort((a, b) => at[b].z - at[a].z || a - b).forEach((i) => {
    const p = spot(i); const lean = look === 'plain' ? 0 : [-3.2, 2.6, -1.8, 3.4, -2.4][i % 5];
    nodes.push({ id: `stop-${i + 1}`, name: stops[i].text.trim() || `Stop ${i + 1}`, kind: 'group', parent: 'middle', transform: { x: p.x, y: p.y, z: p.z, rotateY: p.ry, rotation: lean, opacity: seen(p, bare) } }, ...made[i].parts);
  });
  if (name && all) {
    nodes.push(round ? titled('middle', () => 0, Math.max(m.u * 0.3 * far, (at[0].radius - m.boxW / 2) * 1.4), m.u * 0.13 * far, at[0].radius, 3) : titled('middle', overAll, width * 0.86 * far, m.u * 0.15 * far, height * 0.13 * far, 2));
  }
  return { width, height, ...sky, nodes };
}

const choice = (key, label, value, options, more = {}) => ({ key, label, type: 'choice', value, options, columns: 2, ...more });
export const FLIGHT_SCENES = {
  flight: { label: 'Flying camera', description: 'Put your pictures and words in order. The camera flies from one to the next, then shows them all.', duration: 9, build: flight,
    fields: [
      { key: 'stops', label: 'What the camera visits, in order', type: 'stops', value: EXAMPLE_STOPS },
      choice('style', 'How it flies', 'past', FLIGHT_STYLES),
      choice('ending', 'At the end', 'all', [['all', 'Show them all'], ['last', 'Stay on the last']]),
      { key: 'title', label: 'Title over them all', type: 'text', value: '', optional: true, max: 60, when: (p) => p.ending === 'all' },
      choice('look', 'Your pictures are', 'plain', [['plain', 'Plain'], ['print', 'White prints'], ['card', 'Old cards'], ['news', 'Newspaper']]),
      choice('colours', 'Their colours', 'full', [['full', 'Full colour'], ['grey', 'Black and white']]),
      choice('lines', 'A line joins them', 'on', [['on', 'On'], ['off', 'Off']], { when: (p) => p.style === 'circle' || p.style === 'trail' }),
      choice('behind', 'Behind them', 'colour', [['own', 'Their own colours'], ['colour', 'A colour'], ['video', 'My video']], { columns: 3 }),
      { ...col('back', 'Colour behind', '#14161B'), when: (p) => p.behind === 'colour' }, { ...col('ink', 'Words', '#FFFFFF'), when: (p) => p.behind !== 'own' }, { ...col('pop', 'Line', '#E0AE62'), when: (p) => p.lines === 'on' && (p.style === 'circle' || p.style === 'trail') }
    ] }
};
