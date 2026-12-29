/**
 * 3D, READY MADE (V2.9.121) — one click each: words with thickness, a logo cut
 * out of its picture, a phone, a laptop that opens. Built only from what the
 * 3D card offers (./solid.js), so opened as parts nothing in them is locked:
 * whatever is seen here can be made again by hand.
 */
import { keys } from './props.js';
import { fit, say } from './fullScenes.js';
import { SOLID_DEFAULTS, SOLID_LOOKS, SOLID_ENTERS, SOLID_STAYS, solidLayout, solidSafe } from './solid.js';

const T = (key, label, value, more = {}) => ({ key, label, type: 'text', value, ...more });
const C = (key, label, value) => ({ key, label, type: 'colour', value });
const pickOf = (key, label, list, value, only = null) => ({ key, label, type: 'choice', columns: 3, value, options: list.filter((o) => !only || only.includes(o.id)).map((o) => [o.id, o.label]) });
const LOOK = (v) => pickOf('look', 'Made of', SOLID_LOOKS, v);
const BACK = [{ key: 'back', label: 'Behind it', type: 'choice', value: 'video', options: [['video', 'Your video'], ['colour', 'A colour']] }, C('backColor', 'Colour behind it', '#0F1B3D')];

const frame = (width, height) => ({ width, height, u: Math.min(width, height), cx: width / 2, cy: height / 2 });
const solid = (id, name, x, y, s, more = {}) => ({ id, name, kind: 'solid', ...more, transform: { x: Math.round(x), y: Math.round(y), ...more.transform }, solid: { ...SOLID_DEFAULTS, ...s } });
const scene = (f, nodes, p) => ({ width: f.width, height: f.height, ...(p.back === 'colour' ? { background: { color: p.backColor, opacity: 1 } } : {}), nodes });

/** Words on as many lines as make them biggest, and the size that fits them. */
function sized(glyphs, words, maxW, maxH, o = {}) {
  const list = words.trim().split(/\s+/); let best = null;
  for (let lines = 1; lines <= Math.min(4, list.length); lines++) {
    // Each line takes words until it is as long as the others.
    const rows = []; const each = words.length / lines; let row = '';
    list.forEach((w) => { if (row && row.length + w.length / 2 > each && rows.length < lines - 1) { rows.push(row); row = w; } else row = row ? `${row} ${w}` : w; });
    rows.push(row);
    const content = rows.join('\n'); const l = glyphs && solidLayout(solidSafe({ content, ...o }), glyphs);
    const w = l?.w || Math.max(...rows.map((r) => r.length)) * 65; const h = l?.h || rows.length * 100;
    const size = Math.min((maxW / w) * 100, (maxH / h) * 100, 420);
    if (!best || size > best.size * 1.04) best = { content, size: Math.round(size) };
  }
  return best;
}

function title3d({ width, height, glyphs, word, color, side, look, enter, stay, ...p }) {
  const f = frame(width, height); const s = sized(glyphs, word, width * 0.74, height * 0.42);
  return scene(f, [solid('words', 'Words', f.cx, f.cy, { ...s, color, side, look, enter, enterTime: 1.2, stay, pace: 5, sway: 24, turn: stay === 'still' ? -24 : 0, leave: 'none' }, { effects: { shadowOpacity: 0.3, shadowBlur: 40, shadowY: Math.round(f.u * 0.03) } })], p);
}

function logo3d({ width, height, glyphs, picture, pictureRatio, word, side, look, color, ...p }) {
  const f = frame(width, height); const tall = word ? f.cy - f.u * 0.09 : f.cy; const nodes = [];
  if (word) { const set = fit(glyphs, word, width * 0.8, f.u * 0.09, { lines: 1 }); nodes.push(say('name', 'Name', set, f.cx, tall + f.u * 0.38, color, { transform: { opacity: keys([[1, 0], [1.5, 1]]) } })); }
  nodes.push(solid('logo', 'Logo', f.cx, tall, { type: 'picture', source: picture, ratio: pictureRatio > 0 ? pictureRatio : 1, size: Math.round(f.u * 0.52), depth: 12, edge: 1.5, side, look, turn: 0, tilt: 8, enter: 'spin', enterTime: 1.3, stay: 'swing', pace: 5, sway: 32 }, { effects: { shadowOpacity: 0.3, shadowBlur: 40, shadowY: Math.round(f.u * 0.03) } }));
  return scene(f, nodes, p);
}

function phone3d({ width, height, glyphs, picture, word, color, side, stay, ...p }) {
  const f = frame(width, height); const wide = width > height; const h = wide ? height * 0.82 : Math.min(height * 0.62, width * 1.15); const nodes = [];
  const px = wide && word ? width * 0.7 : f.cx; const py = wide || !word ? f.cy : height * 0.58;
  if (word) { const set = fit(glyphs, word, wide ? width * 0.42 : width * 0.84, f.u * 0.12, { lines: 3, maxH: height * (wide ? 0.6 : 0.2) }); nodes.push(say('words', 'Words', set, wide ? width * 0.27 : f.cx, wide ? f.cy : height * 0.15, color, { textAnim: { in: { style: 'rise', by: 'word', start: 0.5 } } })); }
  nodes.push(solid('phone', 'Phone', px, py, { type: 'phone', source: picture, size: Math.round(h), color: '#0B0D12', side, turn: stay === 'spin' ? 0 : -26, tilt: 6, enter: 'spin', enterTime: 1.4, stay, pace: stay === 'spin' ? 6 : 5, sway: 30 }, { effects: { shadowOpacity: 0.35, shadowBlur: 60, shadowY: Math.round(f.u * 0.04) } }));
  return scene(f, nodes, p);
}

function laptop3d({ width, height, glyphs, picture, word, color, side, ...p }) {
  const f = frame(width, height); const wide = width > height; const w = wide ? Math.min(width * 0.56, height * 0.95) : width * 0.76; const nodes = [];
  const ly = word ? (wide ? height * 0.6 : height * 0.56) : f.cy;
  if (word) { const set = fit(glyphs, word, width * 0.84, f.u * 0.1, { lines: wide ? 1 : 3, maxH: height * 0.2 }); nodes.push(say('words', 'Words', set, f.cx, wide ? height * 0.14 : height * 0.18, color, { textAnim: { in: { style: 'rise', by: 'word', start: 1.4 } } })); }
  nodes.push(solid('laptop', 'Laptop', f.cx, ly, { type: 'laptop', source: picture, size: Math.round(w), color: '#0B0D12', side, open: keys([[0.3, 3], [1.9, 108, 'cubic-in-out']]), turn: keys([[0, -58], [2.2, -18, 'cubic-out'], [5, 6, 'sine-in-out']]), tilt: keys([[0, 34], [2.2, 13, 'cubic-out']]), enter: 'grow', enterTime: 0.6 }, { effects: { shadowOpacity: 0.35, shadowBlur: 60, shadowY: Math.round(f.u * 0.04) } }));
  return scene(f, nodes, p);
}

function shapes3d({ width, height, glyphs, word, color, c1, c2, c3, look, ...p }) {
  const f = frame(width, height); const s = sized(glyphs, word, width * 0.62, height * 0.3); const e = f.u * 0.2;
  // Each comes up at its own moment, turns at its own pace, and drifts a little.
  const thing = (id, name, shape, x, y, k, c, at, pace, stay) => solid(id, name, width * x, height * y, { type: 'shape', shape, size: Math.round(e * k), color: c, side: c, look, depth: 40, enter: 'grow', enterTime: 0.7, stay, pace, turn: 20, tilt: 24 },
    { in: at, transform: { y: keys([[0, Math.round(height * y)], [2.5, Math.round(height * (y - 0.018)), 'sine-in-out'], [5, Math.round(height * y), 'sine-in-out']]) } });
  return scene(f, [
    thing('donut', 'Donut', 'donut', 0.2, 0.24, 1.25, c1, 0.1, 5, 'tumble'), thing('gem', 'Gem', 'gem', 0.82, 0.2, 0.9, c2, 0.25, 4, 'spin'), thing('ball', 'Ball', 'ball', 0.86, 0.72, 1.1, c3, 0.4, 4, 'still'),
    thing('pill', 'Pill', 'pill', 0.17, 0.76, 1.2, c2, 0.55, 6, 'tumble'), thing('star', 'Star', 'star', 0.52, 0.86, 0.8, c1, 0.7, 5, 'swing'),
    solid('words', 'Words', f.cx, f.cy, { ...s, color, side: c1, look, enter: 'pop', enterTime: 1.1, stay: 'swing', pace: 5, sway: 16, turn: 0, tilt: 6 })
  ], p);
}

function heart3d({ width, height, color, look, ...p }) {
  const f = frame(width, height);
  const beat = [[0.8, 1]]; for (let t = 1; t < 5; t += 1) beat.push([t, 1], [t + 0.12, 1.16, 'cubic-out'], [t + 0.28, 1, 'cubic-in-out'], [t + 0.4, 1.09, 'cubic-out'], [t + 0.6, 1, 'cubic-in-out']);
  return scene(f, [solid('heart', 'Heart', f.cx, f.cy, { type: 'shape', shape: 'heart', size: Math.round(f.u * 0.5), color, side: color, look, depth: 34, edge: 10, enter: 'spin', enterTime: 0.9, stay: 'swing', pace: 4, sway: 26, turn: 0, tilt: 4 }, { transform: { scale: keys(beat) }, effects: { shadowOpacity: 0.3, shadowBlur: 40, shadowY: Math.round(f.u * 0.03) } })], p);
}

const screen = (label) => ({ key: 'picture', label, type: 'picture', value: '', hint: 'A screenshot looks best.' });
export const SOLID_SCENES = {
  title3d: { label: '3D words', description: 'Your words with real thickness, light and shadow. They stand up letter by letter, then sway.', duration: 5, build: title3d,
    fields: [T('word', 'The words', 'BIG NEWS', { max: 40 }), LOOK('glossy'), pickOf('enter', 'How they come in', SOLID_ENTERS, 'stand'), pickOf('stay', 'Then they', SOLID_STAYS, 'swing'), C('color', 'Front colour', '#FFFFFF'), C('side', 'Side colour', '#FF6A1F'), ...BACK] },
  logo3d: { label: '3D logo', description: 'Your logo cut out, given thickness and spun in.', duration: 5, build: logo3d,
    fields: [{ key: 'picture', label: 'Your logo', type: 'picture', value: '', hint: 'One with a see-through or plain background is cut out round its shape. Any other picture becomes a thick card.' }, T('word', 'Name under it', '', { optional: true, max: 30 }), LOOK('glossy'), C('side', 'Side colour', '#4A3DFF'), C('color', 'Name colour', '#FFFFFF'), ...BACK] },
  phone3d: { label: '3D phone', description: 'A phone spins in with your own screen on it.', duration: 5, build: phone3d,
    fields: [screen('On its screen'), T('word', 'The words', 'See it move', { optional: true }), pickOf('stay', 'Then it', SOLID_STAYS, 'float', ['still', 'spin', 'swing', 'float']), C('side', 'Frame colour', '#8E949F'), C('color', 'Text colour', '#FFFFFF'), ...BACK] },
  laptop3d: { label: '3D laptop', description: 'A laptop opens to show your own screen.', duration: 5, build: laptop3d,
    fields: [screen('On its screen'), T('word', 'The words', 'Open it up', { optional: true }), C('side', 'Laptop colour', '#B9BEC8'), C('color', 'Text colour', '#FFFFFF'), ...BACK] },
  shapes3d: { label: '3D shapes', description: 'A word with solid shapes turning round it.', duration: 5, build: shapes3d,
    fields: [T('word', 'The word', 'PLAY', { max: 24 }), LOOK('glossy'), C('color', 'Word colour', '#FFFFFF'), C('c1', 'First colour', '#FF6A1F'), C('c2', 'Second colour', '#4A3DFF'), C('c3', 'Third colour', '#1FBF8F'), ...BACK] },
  heart3d: { label: '3D heart', description: 'A heart that beats.', duration: 5, build: heart3d, fields: [C('color', 'Colour', '#F0284A'), LOOK('glossy'), ...BACK] }
};
