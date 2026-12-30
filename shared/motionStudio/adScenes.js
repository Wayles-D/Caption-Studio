/**
 * SAY IT AND IT HAPPENS (V2.9.107) — scenes for showing something to someone:
 * a title that does what it is told, a feed that scrolls past, the same thing
 * on a laptop and a phone, and an ending that asks for a follow and a comment.
 *
 * Rules they keep: each move answers a word; one thing moves at a time; what
 * matters stays inside what a phone app's own buttons leave clear.
 */
import { keys } from './props.js';
import { cue } from './voice.js';
import { fit, shape, rect, circle, cover, sceneOf } from './fullScenes.js';
import { PAGES } from './aliveScenes.js';

const TALL = { font: 'Anton', weight: 400, track: 0.004 };
const PLAIN = { font: 'Instrument Sans Narrow', weight: 700, track: -0.01 };
const LAND = 'cubic-bezier(0.16, 1, 0.3, 1)'; const GLIDE = 'cubic-bezier(0.62, 0, 0.18, 1)';
const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hex = (v, or) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : or);
const partsOf = (s, max) => String(s || '').split(/[,;\n]+/).map((x) => x.trim()).slice(0, max);
const words = (id, name, face, size, content, x, y, color, rest = {}) => ({ id, name, kind: 'text', ...rest, transform: { x, y: y + size * 0.36, ...(rest.transform || {}) }, text: { content, font: face.font, size: r1(size), weight: face.weight, color, align: rest.align || 'center', tracking: face.track, lineHeight: 1.02 } });
/** When each of `list` is said, in order; what is not said (or left empty) is spread out evenly. */
function whens(list, heard, seconds) {
  const out = []; list.forEach((s, i) => { const even = (seconds * 0.85 * i) / list.length; const t = s ? cue(s, (heard || []).filter((h) => !i || h.t > out[i - 1] + 0.06), null) : null; out.push(clamp(t ?? Math.max(even, i ? out[i - 1] + 0.3 : 0), i ? out[i - 1] + 0.12 : 0, Math.max(0.05, seconds - 0.1))); });
  return out;
}
/** Keys that never go back in time. */
const track = (list) => { const e = []; list.forEach((k) => { const t = e.length ? Math.max(e[e.length - 1][0] + 0.001, k[0]) : k[0]; e.push([t, ...k.slice(1)]); }); return keys(e); };

const WAYS = ['pop', 'glide', 'land', 'lift', 'there'];
/** "across down size way" for each step, with ; between. */
const stepsOf = (s, n) => { const given = String(s || '').split(/[;\n]+/).map((p) => p.trim().split(/[\s,]+/).filter(Boolean)); return Array.from({ length: Math.max(n, 1) }, (_, i) => { const g = given[i] || []; const v = g.map(Number).filter(Number.isFinite); return { x: v[0] ?? 50, y: v[1] ?? 40, size: v[2] ?? 20, way: g.find((w) => WAYS.includes(w)) || (i ? 'glide' : 'pop') }; }); };

/**
 * A title told what to do: it comes, grows, moves, and lands, each on its word.
 * There is no page: it lies over (or, further down the timeline, under) what is
 * there. With / between them the words themselves change too.
 */
export function cuedTitle({ width, height, glyphs, seconds, heard, line, when, stops, face, color }) {
  const F = face === 'plain' ? PLAIN : TALL; const said = String(line || '').split('/').map((s) => s.trim()).filter(Boolean); const cues = partsOf(when, 8); const n = Math.max(cues.length, said.length, 1); while (cues.length < n) cues.push('');
  const at = whens(cues, heard, seconds); const S = stepsOf(stops, n); const u = Math.min(width, height); const base = height * 0.2; const px = (i) => (S[i].x / 100) * width; const py = (i) => (S[i].y / 100) * height; const sc = (i) => (height * S[i].size) / 100 / base;
  const x = [[at[0], px(0)]]; const y = [[at[0], py(0)]]; const k = [[at[0], 0.6 * sc(0)], [at[0] + 0.2, 1.06 * sc(0), 'cubic-out'], [at[0] + 0.36, sc(0), 'sine-in-out']]; const sq = [[0, 1]]; const nodes = []; const hits = [];
  if (S[0].way === 'there') k.splice(0, 3, [at[0], sc(0)]);
  if (S[0].way === 'land') { k.splice(0, 3, [at[0], sc(0)]); y.splice(0, 1, [Math.max(0, at[0] - 0.2), -height * 0.25], [at[0], py(0), 'cubic-in']); hits.push(0); }
  for (let i = 1; i < n; i++) {
    const t = at[i]; const way = S[i].way;
    if (way === 'land') {
      // Up first, so there is something to fall; it hits exactly on the word.
      const up = Math.max(y[y.length - 1][0] + 0.02, t - 0.62); y.push([up, y[y.length - 1][1]], [up + 0.3, Math.min(py(i - 1), py(i)) - height * 0.14, 'cubic-out'], [Math.max(up + 0.32, t - 0.15), Math.min(py(i - 1), py(i)) - height * 0.145, 'linear'], [Math.max(up + 0.4, t), py(i), 'cubic-in']); x.push([up, x[x.length - 1][1]], [Math.max(up + 0.4, t), px(i), 'sine-in-out']); k.push([up, k[k.length - 1][1]], [Math.max(up + 0.4, t), sc(i), 'linear']); hits.push(i);
    } else {
      const d = way === 'pop' ? 0.3 : 0.6; const e = way === 'pop' ? 'back-out' : GLIDE; x.push([t, x[x.length - 1][1]], [t + d, px(i), e]); y.push([t, y[y.length - 1][1]]);
      if (way === 'lift') y.push([t + d * 0.45, Math.min(py(i - 1), py(i)) - height * 0.1, 'cubic-out'], [t + d + 0.25, py(i), 'sine-in-out']); else y.push([t + d, py(i), e]); k.push([t, k[k.length - 1][1]], [t + d, sc(i), e]);
    }
  }
  hits.forEach((i) => { const t = at[i]; sq.push([Math.max(0, t - 0.01), 1.05], [t + 0.05, 0.86, 'cubic-out'], [t + 0.2, 1.04, 'sine-in-out'], [t + 0.36, 1, 'sine-in-out']); });
  nodes.push({ id: 'title', name: 'Title', kind: 'group', in: S[0].way === 'land' ? Math.max(0, at[0] - 0.2) : at[0], motionBlur: { shutter: 160, samples: 6 }, transform: { x: track(x), y: track(y), scale: track(k), scaleY: track(sq) } });
  said.forEach((s, i) => {
    const last = i === said.length - 1; const set = fit(glyphs, s, (width * 0.9) / Math.max(...S.slice(i, last ? n : i + 1).map((_, j) => sc(i + j))), base, { ...F, lines: 1 });
    nodes.push(...(set.content ? [{ ...words(`words-${i + 1}`, s.slice(0, 40), F, set.size, set.content, 0, 0, hex(color, '#FFFFFF'), { parent: 'title', ...(i ? { in: at[i] } : {}), ...(last ? {} : { out: at[i + 1] }) }), effects: { shadowOpacity: 0.3, shadowBlur: r1(u * 0.025), shadowY: r1(u * 0.005) } }] : []));
  });
  return { width, height, nodes };
}

const HEART = 'M0,14 C-22,-2 -16,-20 -4,-15 C-1,-14 0,-11 0,-9 C0,-11 1,-14 4,-15 C16,-20 22,-2 0,14 Z';
/** Your video is one post in a feed. On the first word it is scrolled past; on the second it comes back. */
export function scrollPast({ width, height, seconds, heard, line, pictures }) {
  const u = Math.min(width, height); const cx = width / 2; const said = partsOf(line, 2); while (said.length < 2) said.push(''); const at = said.map((s, i) => (s ? whens([s], (heard || []).filter((h) => !i || h.t > 0.5), seconds)[0] : null)); const go = at[0] ?? seconds * 0.4; const back = at[1] != null && at[1] > go + 0.5 ? at[1] : null;
  const list = pictures?.length ? pictures : ['', '']; const H = height; const n = Math.min(list.length, 4); const y = [[0, 0], [go, 0], [go + 0.05, H * 0.012, 'sine-in-out'], [go + 0.38, -H, LAND]]; let t = go + 0.38;
  for (let i = 2; i <= n && t + 0.4 < (back ?? seconds) - 0.1; i++) { y.push([t + 0.14, -(i - 1) * H], [t + 0.47, -i * H, LAND]); t += 0.47; }
  if (back != null) y.push([Math.max(t + 0.02, back), y[y.length - 1][1]], [Math.max(t + 0.02, back) + 0.6, 0, GLIDE]);
  const nodes = [{ id: 'feed', name: 'The feed', kind: 'group', motionBlur: { shutter: 180, samples: 7 }, transform: { y: track(y) } }, shape('post-1', 'Your video', cover(width, height), cx, H / 2, { color: '#101418', media: 'video', fit: 'cover' }, { parent: 'feed' })];
  for (let i = 0; i < n; i++) nodes.push(list[i] ? { id: `post-${i + 2}`, name: `Post ${i + 2}`, kind: 'media', parent: 'feed', transform: { x: cx, y: H * (i + 1.5) }, media: { source: list[i], w: Math.round(width + 4), h: Math.round(H + 2), fit: 'cover' } } : shape(`post-${i + 2}`, `Post ${i + 2} (pick a picture)`, cover(width, H), cx, H * (i + 1.5), i % 2 ? '#3C5A4C' : '#6B5A7A', { parent: 'feed' }));
  // What every post has at its side: a heart, a word, a way to send it on.
  const s = u / 400; const side = width - u * 0.095; const low = height * 0.55; const gap = u * 0.155; const ink = { effects: { shadowOpacity: 0.45, shadowBlur: r1(u * 0.012) } };
  nodes.push(shape('heart', 'Heart', { type: 'svg', d: HEART }, side, low, '#FFFFFF', { transform: { scale: s }, ...ink }), shape('says', 'Comments', { type: 'svg', d: 'M-15,-12 h30 q3,0 3,3 v18 q0,3 -3,3 h-17 l-8,8 v-8 h-5 q-3,0 -3,-3 v-18 q0,-3 3,-3 Z' }, side, low + gap, '#FFFFFF', { transform: { scale: s }, ...ink }), shape('send', 'Send', { type: 'svg', d: 'M-16,-12 L18,0 L-16,13 L-10,0 Z' }, side, low + gap * 2, '#FFFFFF', { transform: { scale: s }, ...ink }));
  return sceneOf(width, height, '#0B0C0F', nodes);
}

const pageOf = (width, height, page) => { const look = PAGES[page]?.colors.length ? PAGES[page] : PAGES.grey; return { look, node: shape('page', 'Page', cover(width, height), width / 2, height / 2, { gradient: { type: 'linear', angle: 90, colors: look.colors } }) }; };
/** A picture on a screen, or a plain one that asks for it. */
const onScreen = (id, name, source, w, h, r, parent, top = false) => [shape(id, name, rect(w, h, r), 0, 0, '#17191E', { parent, mask: !!source }), ...(source ? [{ id: `${id}-picture`, name: 'Picture', kind: 'media', parent: id, transform: {}, media: { source, w: Math.round(w), h: Math.round(h), fit: 'cover', ...(top ? { align: 'top' } : {}) } }] : [])];

/** The same thing on a laptop and on a phone: each comes in as it is named. */
export function bothScreens({ width, height, seconds, heard, line, pictures, page }) {
  const u = Math.min(width, height); const tall = height > width * 1.05; const cx = width / 2; const at = whens([...partsOf(line, 2), '', ''].slice(0, 2), heard, seconds); const [big, small] = pictures || []; const { node } = pageOf(width, height, page); const nodes = [node];
  const W = tall ? width * 0.86 : height * 0.98; const H = W * 0.625; const rim = W * 0.016; const lx = tall ? cx - width * 0.01 : cx - u * 0.2; const ly = height * (tall ? 0.378 : 0.46); const ph = height * (tall ? 0.4 : 0.68); const pw = ph * 0.486; const px = tall ? cx + width * 0.17 : lx + W / 2 + u * 0.16; const py = height * (tall ? 0.6 : 0.55); const edge = ph * 0.014; const [a, b] = at;
  const rises = (t, y, from) => keys([[Math.max(0, t - 0.15), from], [Math.max(0, t - 0.15) + 0.62, y, LAND], [Math.max(t + 0.7, seconds), y - u * 0.012, 'linear']]);
  nodes.push(
    { id: 'laptop', name: 'Laptop', kind: 'group', in: Math.max(0, a - 0.15), motionBlur: { shutter: 160, samples: 6 }, transform: { x: lx, y: rises(a, ly, height + H), scale: keys([[0, 1], [seconds, 1.03, 'linear']]) } },
    shape('laptop-shade', 'Shadow', { type: 'ellipse', w: r1(W * 1.2), h: r1(W * 0.06) }, 0, H / 2 + W * 0.045, '#000000', { parent: 'laptop', transform: { opacity: 0.35 }, effects: { blur: r1(W * 0.02) } }),
    shape('laptop-lid', 'Lid', rect(W + rim * 2, H + rim * 2.6, W * 0.022), 0, 0, '#0B0C0E', { parent: 'laptop' }), ...onScreen('laptop-screen', 'Its screen', big, W, H, W * 0.006, 'laptop'),
    shape('laptop-base', 'Base', { type: 'svg', d: `M${r1(-W * 0.6)},0 H${r1(W * 0.6)} V${r1(W * 0.012)} Q${r1(W * 0.59)},${r1(W * 0.03)} ${r1(W * 0.56)},${r1(W * 0.03)} H${r1(-W * 0.56)} Q${r1(-W * 0.59)},${r1(W * 0.03)} ${r1(-W * 0.6)},${r1(W * 0.012)} Z` }, 0, H / 2 + rim * 1.2, { gradient: { type: 'linear', angle: 90, colors: ['#D5D9DE', '#8E949C'] } }, { parent: 'laptop' }),
    shape('laptop-notch', 'Where it opens', rect(W * 0.16, W * 0.009, W * 0.004), 0, H / 2 + rim * 1.2 + W * 0.0045, '#7D838B', { parent: 'laptop' }),
    { id: 'phone', name: 'Phone', kind: 'group', in: Math.max(0, b - 0.15), motionBlur: { shutter: 160, samples: 6 }, transform: { x: px, y: rises(b, py, height + ph), rotation: keys([[Math.max(0, b - 0.15), 9], [b + 0.5, 0, LAND]]) } },
    shape('phone-shade', 'Shadow', rect(pw + edge * 2, ph + edge * 2, ph * 0.075), ph * 0.012, ph * 0.03, '#000000', { parent: 'phone', transform: { opacity: 0.45 }, effects: { blur: r1(ph * 0.035) } }),
    shape('phone-body', 'Phone', rect(pw + edge * 2, ph + edge * 2, ph * 0.072), 0, 0, { gradient: { type: 'linear', angle: 35, colors: ['#5A5F67', '#15171A', '#34383E'] } }, { parent: 'phone' }), ...onScreen('phone-screen', 'Its screen', small, pw, ph, ph * 0.06, 'phone', true)
  );
  return sceneOf(width, height, PAGES.grey.colors[1], nodes);
}

/** The ending: your logo and name, a Follow button pressed on its word, then a comment being typed. */
export function followUs({ width, height, glyphs, seconds, heard, line, name, under, button, pressed, comment, picture, page }) {
  const u = Math.min(width, height); const tall = height > width * 1.05; const cx = width / 2; const { node, look } = pageOf(width, height, page); const dark = page === 'night' || page === 'teal' || page === 'red' || page === 'green'; const ink = dark ? '#FFFFFF' : '#15171A'; const [a, b] = whens([...partsOf(line, 2), '', ''].slice(0, 2), heard, seconds); const nodes = [node]; const top = height * (tall ? 0.33 : 0.3); const L = u * (tall ? 0.24 : 0.2);
  nodes.push({ id: 'all', name: 'Everything', kind: 'group', transform: { x: cx, y: height / 2, scale: keys([[0, 1], [seconds, 1.035, 'linear']]) } });
  const y0 = (y) => y - height / 2; const come = (t, y, s = 0.045) => ({ y: keys([[t, y0(y) + u * s], [t + 0.4, y0(y), LAND]]), opacity: keys([[t, 0], [t + 0.12, 1]]) });
  if (picture) nodes.push({ id: 'logo', name: 'Logo', kind: 'media', parent: 'all', transform: { x: 0, ...come(0.02, top) }, media: { source: picture, w: Math.round(L), h: Math.round(L), fit: 'contain' } });
  const ns = fit(glyphs, name || ' ', width * 0.8, u * 0.1, { ...PLAIN, lines: 1 }); const ny = top + L / 2 + u * 0.085; nodes.push(words('name', 'Name', PLAIN, ns.size, ns.content, 0, 0, ink, { parent: 'all', transform: { x: 0, y: y0(ny) + ns.size * 0.36, opacity: keys([[0.12, 0], [0.26, 1]]) } }));
  if (under) { const us = fit(glyphs, under, width * 0.72, u * 0.046, { ...PLAIN, lines: 1 }); nodes.push(words('under', 'Small line', PLAIN, us.size, us.content, 0, 0, ink, { parent: 'all', transform: { x: 0, y: y0(ny + u * 0.075) + us.size * 0.36, opacity: keys([[0.3, 0], [0.5, 0.72]]) } })); }
  // The button gives under the finger, and says so: its two colours change places, with a tick.
  const [on, off] = dark ? ['#15171A', '#FFFFFF'] : ['#FFFFFF', '#15171A']; const now = pressed || 'Following';
  const bw = u * 0.44; const bh = u * 0.105; const by = ny + u * (under ? 0.185 : 0.135); const bs = u * 0.05; const nowW = ((glyphs?.advance(now, PLAIN.font, 100, PLAIN.weight) ?? 50 * now.length) / 100 + PLAIN.track * now.length) * bs; nodes.push({ id: 'button', name: 'Button', kind: 'group', parent: 'all', transform: { x: 0, y: y0(by), scale: track([[0.35, 0], [0.62, 1, 'back-out'], [a, 1], [a + 0.08, 0.92, 'cubic-out'], [a + 0.3, 1, 'back-out']]) } },
    shape('button-face', 'Its face', rect(bw, bh, bh / 2), 0, 0, dark ? '#FFFFFF' : '#15171A', { parent: 'button', out: a + 0.08 }), words('button-says', 'Before', PLAIN, bs, button || 'Follow', 0, 0, dark ? '#15171A' : '#FFFFFF', { parent: 'button', out: a + 0.08 }),
    { ...shape('button-done', 'Its face, pressed', rect(bw, bh, bh / 2), 0, 0, on, { parent: 'button', in: a + 0.08 }), stroke: { color: off, width: r1(u * 0.004) } }, words('button-now', 'After', PLAIN, bs, now, bh * 0.24, 0, off, { parent: 'button', in: a + 0.08 }),
    { ...shape('tick', 'Tick', { type: 'svg', d: `M${r1(-bs * 0.3)},0 L${r1(-bs * 0.07)},${r1(bs * 0.23)} L${r1(bs * 0.33)},${r1(-bs * 0.25)}` }, bh * 0.24 - nowW / 2 - bs * 0.6, 0, null, { parent: 'button', in: a + 0.08, transform: { scale: keys([[a + 0.08, 0.3], [a + 0.32, 1, 'back-out']]) } }), stroke: { color: off, width: r1(bs * 0.13) } },
    { ...shape('ring', 'Pressed', circle(bh), 0, 0, null, { parent: 'button', in: a, out: a + 0.45, transform: { scale: keys([[a, 0.5], [a + 0.45, 4.6, 'cubic-out']]), opacity: keys([[a, 0.7], [a + 0.45, 0, 'linear']]) } }), stroke: { color: off, width: r1(u * 0.004) } });
  if (comment) {
    const cw = Math.min(width * 0.8, u * 1.05); const ch = u * 0.12; const cy = by + u * 0.165; const cs = fit(glyphs, comment, cw - ch * 1.1, u * 0.046, { ...PLAIN, lines: 1 }); const left = -cw / 2 + ch * 0.5; const letters = [...comment]; const each = Math.min(0.055, Math.max(0.02, (seconds - b - 0.7) / letters.length));
    nodes.push({ id: 'box', name: 'Comment', kind: 'group', parent: 'all', in: Math.max(0, b - 0.35), transform: { x: 0, ...come(Math.max(0, b - 0.35), cy, 0.08) } }, { ...shape('box-face', 'Box', rect(cw, ch, ch * 0.32), 0, 0, dark ? '#FFFFFF' : '#FFFFFF', { parent: 'box' }), effects: { shadowOpacity: 0.18, shadowBlur: r1(u * 0.03), shadowY: r1(u * 0.008) } });
    let x = left; letters.forEach((c, i) => { const w = ((glyphs?.advance(c, PLAIN.font, 100, PLAIN.weight) ?? 50) / 100 + PLAIN.track) * cs.size; if (c.trim()) nodes.push(words(`letter-${i + 1}`, c, PLAIN, cs.size, c, x + w / 2, 0, '#15171A', { parent: 'box', in: b + i * each })); x += w; });
    const px = track([[0, left], ...letters.map((c, i) => { let s = left; for (let k = 0; k <= i; k++) s += ((glyphs?.advance(letters[k], PLAIN.font, 100, PLAIN.weight) ?? 50) / 100 + PLAIN.track) * cs.size; return [b + i * each, s + cs.size * 0.08, 'steps(1)']; })]);
    nodes.push(shape('caret', 'Cursor', rect(u * 0.005, cs.size * 1.05), 0, 0, '#15171A', { parent: 'box', transform: { x: px } }));
  }
  return sceneOf(width, height, look.colors[1], nodes);
}

const say = (key, label, value, more = {}) => ({ key, label, type: 'text', value, ...more });
const pick = (key, label, value, options) => ({ key, label, type: 'choice', value, columns: 2, options });
const PAGE = (value) => pick('page', 'Page', value, Object.entries(PAGES).filter(([, p]) => p.colors.length).map(([id, p]) => [id, p.label]));

export const AD_SCENES = {
  cuedTitle: { label: 'Title that listens', description: 'A title that comes, grows, moves and lands, each on your word.', duration: 5, build: cuedTitle, fills: false,
    fields: [say('line', 'The title', 'Your title', { max: 120, hint: 'With / between them, the words change at each step.' }), { ...say('when', 'What it listens for, with commas', '', { max: 200, hint: 'A word from the voice for each step: title, bigger, lands.' }), optional: true }, { ...say('stops', 'What it does at each', '50 40 20 pop', { max: 300, hint: 'Across, down and size in percent, then pop, glide, lift (up and over), land or there. Like 50 30 12 pop; 50 30 24 pop; 50 42 24 land.' }), optional: true }, pick('face', 'Letters', 'tall', [['tall', 'Tall'], ['plain', 'Plain']]), { key: 'color', label: 'Colour', type: 'colour', value: '#FFFFFF' }] },
  scrollPast: { label: 'Scrolled past', description: 'Your video is a post in a feed, scrolled past, then found again.', duration: 5, build: scrollPast, showsVideo: true,
    fields: [say('line', 'Past, then back, with a comma', 'past, back', { max: 120 }), { key: 'pictures', label: 'The other posts', type: 'pictures', value: [], max: 4 }] },
  bothScreens: { label: 'Laptop and phone', description: 'The same thing on both screens.', duration: 4, build: bothScreens,
    fields: [{ ...say('line', 'When each comes, with a comma', 'laptop, phone', { max: 120 }), optional: true }, { key: 'pictures', label: 'Laptop picture, then phone picture', type: 'pictures', value: [], max: 2 }, PAGE('grey')] },
  followUs: { label: 'Follow and comment', description: 'Your logo, a Follow button that gets pressed, and a comment being typed.', duration: 7, build: followUs,
    fields: [{ ...say('line', 'Pressed at, then typed at, with a comma', 'follow, comments', { max: 120 }), optional: true }, { key: 'picture', label: 'Logo', type: 'picture', value: '' }, say('name', 'Name', 'Your name', { max: 40 }), { ...say('under', 'Small line (optional)', ''), optional: true }, say('button', 'On the button', 'Follow', { max: 20 }), say('pressed', 'Once pressed', 'Following', { max: 20 }), { ...say('comment', 'The comment (optional)', 'I want to try it', { max: 60 }), optional: true }, PAGE('grey')] }
};
