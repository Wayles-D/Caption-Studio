/**
 * FULL SCENES (V2.9.84) — whole-screen moments to start from: the ones the
 * BHYND launch film is made of, with the words, colours and pictures left
 * open. Each returns a plain scene (./scene.js) built only from what the
 * panel offers (shapes, gradients, text that comes in by the word or letter,
 * copies, paths, the camera), so turned into parts nothing in it is locked.
 *
 * Every scene lays itself out for the frame it is given (wide, tall or
 * square) and sizes its words to fit, so any words work.
 */
import { keys } from './props.js';
import { mixColours } from '../keyframes.js';
import { perspectiveDistance } from '../transform3d.js';

export const OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const IN = 'cubic-bezier(0.7, 0, 0.84, 0)';
const FONT = 'Poppins'; const WEIGHT = 700; const TRACK = -0.03;

const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };
/** Black or white, whichever reads on `hex`. */
export const inkOn = (hex) => (lum(hex) > 0.6 ? '#0A0A0C' : '#FFFFFF');
const round = (v) => Math.round(v);

// --- Words that fit -------------------------------------------------------------------------

/** How wide `str` is at size 1, with the scenes' letter spacing (and, for other scenes, in another face). */
export const widthOf = (glyphs, str, track = TRACK, font = FONT, weight = WEIGHT) => (glyphs?.advance(str, font, 100, weight) ?? str.length * 58) / 100 + Math.max(0, [...str].length - 1) * track;

/** The words split into `n` lines as evenly as they go. */
function inLines(words, n, wide) {
  if (n === 1) return [words.join(' ')];
  let best = null;
  for (let i = 1; i <= words.length - n + 1; i++) {
    const lines = [words.slice(0, i).join(' '), ...inLines(words.slice(i), n - 1, wide)];
    const w = Math.max(...lines.map(wide));
    if (!best || w < best.w) best = { w, lines };
  }
  return best.lines;
}

/** The biggest setting of `str` within maxW × maxH, up to `max` px, in up to `lines` lines. */
export function fit(glyphs, str, maxW, max, { lines = 1, maxH = Infinity, font, weight, track } = {}) {
  const words = String(str).trim().split(/\s+/).slice(0, 24);
  const wide = (s) => widthOf(glyphs, s, track, font, weight);
  let best = null;
  for (let n = 1; n <= Math.min(lines, words.length); n++) {
    const set = inLines(words, n, wide);
    const size = Math.min(max, maxW / Math.max(0.01, ...set.map(wide)), maxH / (1 + (n - 1) * 1.08));
    // One more line has to earn its place.
    if (!best || size > best.size * 1.12) best = { size, content: set.join('\n'), n };
  }
  return { content: best.content, size: Math.max(8, Math.floor(best.size)), lines: best.n };
}

/** Each letter of a word and the middle of where it sits: [{ c, x }] round `cx`. */
function lettersOf(glyphs, word, size, cx, track = TRACK) {
  const all = [...word];
  const w = all.map((c) => widthOf(glyphs, c) * size);
  let x = cx - (w.reduce((a, b) => a + b, 0) + track * size * (all.length - 1)) / 2;
  return all.map((c, i) => { const at = x + w[i] / 2; x += w[i] + track * size; return { c, x: at, i }; });
}

// --- Parts ----------------------------------------------------------------------------------

/** A text part whose words sit round (x, y) (y is their middle, not their baseline). */
export const say = (id, name, set, x, y, color, { anim, transform = {}, ...rest } = {}) => ({
  id, name, kind: 'text', ...rest,
  transform: { x, y: y + set.size * 0.35, ...transform },
  text: { content: set.content, font: FONT, size: set.size, weight: WEIGHT, color, align: 'center', tracking: TRACK, lineHeight: 1.08 },
  ...(anim ? { textAnim: anim } : {})
});
const enter = (style, by, start, gap, each = 0.55) => ({ in: { style, by, order: 'start', start, each, gap } });
const words = (start, gap = 0.12) => enter('rise', 'word', start, gap);
const letters = (start, gap = 0.035) => enter('rise', 'letter', start, gap, 0.5);

export const shape = (id, name, spec, x, y, fill, rest = {}) => ({
  id, name, kind: 'shape', ...rest,
  transform: { x, y, ...(rest.transform || {}) },
  shape: spec, ...(fill ? { fill: typeof fill === 'string' ? { color: fill } : fill } : {})
});
export const circle = (d) => ({ type: 'ellipse', w: round(d), h: round(d) });
export const rect = (w, h, r = 0) => ({ type: 'rect', w: round(w), h: round(h), r: round(r) });
export const cover = (width, height) => rect(width + 4, height + 4);
export const linear = (angle, ...colors) => ({ gradient: { type: 'linear', angle, colors } });
/** A soft light: a colour that melts away to the circle's edge. */
export const light = (color) => ({ gradient: { type: 'radial', cx: 0.5, cy: 0.5, radius: 0.5, colors: [color, color], fade: true } });
/** The one warm ball: lit from its upper left. */
const ballFill = (c) => ({ gradient: { type: 'radial', cx: 0.36, cy: 0.3, radius: 0.72, colors: [mixColours(c, '#FFFFFF', 0.78), mixColours(c, '#FFFFFF', 0.36), c, mixColours(c, '#000000', 0.22)] } });
const ball = (id, d, x, y, color, rest = {}) => shape(id, 'Ball', circle(d), x, y, ballFill(color), { effects: { glow: round(d * 0.5), glowColor: color }, ...rest });

/** A slowly moving surface: a gradient of the three colours with lights drifting over it. */
function surface(width, height, [a, b, c], seconds) {
  const D = Math.max(width, height);
  const drift = (from, by) => keys([[0, from], [seconds / 2, from + by, 'sine-in-out'], [seconds, from, 'sine-in-out']]);
  const lights = [[a, 0.12, 0.1, 0.85, 0.14, 0.1], [c, 0.88, 1, 0.8, -0.16, -0.12], [b, 0.5, 0.92, 0.7, 0.14, -0.14], [mixColours(b, '#FFFFFF', 0.3), 0.7, 0.22, 0.6, -0.14, 0.12]];
  return [
    shape('surface', 'Surface', cover(width, height), width / 2, height / 2, linear(75, a, b, c)),
    ...lights.map(([color, x, y, d, dx, dy], i) => shape(`light-${i + 1}`, `Light ${i + 1}`, circle(D * d), 0, 0, light(color),
      { transform: { x: drift(width * x, D * dx), y: drift(height * y, D * dy), opacity: 0.85 } }))
  ];
}
export const sceneOf = (width, height, color, nodes) => ({ width, height, background: { color, opacity: 1 }, nodes });
/** Shared measures: the short side, whether it is tall, and the width words may take. */
export const frame = (width, height) => ({ u: Math.min(width, height), tall: height > width * 1.05, cx: width / 2, cy: height / 2, room: width * 0.86 });

// --- The scenes -----------------------------------------------------------------------------

/** A question in words, then its last word takes over the screen on a wall of itself. */
export function wordWall({ width, height, glyphs, question, word, paper, color }) {
  const { u, cx, cy, room, tall } = frame(width, height);
  const w = fit(glyphs, word, width * 0.94, u * 0.46);
  // The wall is clearly smaller than the word in front of it.
  const size = round(Math.min(u * 0.17, w.size * 0.6)); const step = size * 0.98;
  const rows = Math.ceil(height / step) + 1;
  const one = widthOf(glyphs, `${word} `) * size;
  const line = Array.from({ length: Math.min(24, Math.ceil((width * 1.7) / Math.max(1, one)) + 1) }, () => word).join(' ');
  const nodes = [];
  for (let r = 0; r < rows; r++) {
    const way = r % 2 ? -1 : 1;
    nodes.push(say(`row-${r + 1}`, `Wall row ${r + 1}`, { content: line, size }, 0, step * r, mixColours(paper, color, r % 2 ? 0.14 : 0.09), {
      in: 1.6, transform: { x: keys([[1.6, cx + way * width * 0.8], [2.25, cx + way * width * 0.07, OUT], [4, cx - way * width * 0.08, 'linear']]) }
    }));
  }
  const q = fit(glyphs, question, room, u * 0.17, { lines: tall ? 4 : 2, maxH: height * 0.5 });
  nodes.push(say('question', 'Question', q, cx, cy, color, {
    out: 1.75, anim: words(0.1, 0.13), transform: { opacity: keys([[1.5, 1], [1.72, 0]]) }
  }));
  nodes.push(say('word', 'The word', w, 0, cy, color, { anim: letters(1.62, 0.03), transform: { x: cx, scale: keys([[1.6, 0.92], [4, 1, 'linear']]) } }));
  return sceneOf(width, height, paper, nodes);
}

/** A ball of light rises; on the second line it swells and throws off sparks. */
export function ideaRises({ width, height, glyphs, line1, line2, ballColor, color, background }) {
  const { u, cx, room, tall } = frame(width, height);
  const d = u * (tall ? 0.26 : 0.2); const by = height * (tall ? 0.64 : 0.68);
  const a = fit(glyphs, line1, room, u * 0.16, { lines: tall ? 3 : 2, maxH: height * 0.24 });
  const b = fit(glyphs, line2, room, u * 0.19, { lines: tall ? 3 : 2, maxH: height * 0.24 });
  // Once both are in, they stack with air between, their middle a third of the way down.
  const small = 0.66; const ah = a.size * a.lines * small; const bh = b.size * b.lines; const air = u * 0.05;
  const mid = height * 0.32; const top = mid - (ah + air + bh) / 2 + ah / 2; const second = top + ah / 2 + air + bh / 2;
  const half = a.size * 0.35;
  return sceneOf(width, height, background, [
    shape('glow-low', 'Glow below', circle(Math.max(width, height) * 1.05), cx, height * 0.96, light(ballColor), { transform: { opacity: keys([[0, 0], [1.4, 0.62, 'cubic-out'], [4, 0.45]]), scale: keys([[0, 0.4], [1.5, 1.05, OUT]]) } }),
    shape('glow-ball', 'Glow round the ball', circle(u * 0.95), cx, by, light(mixColours(ballColor, '#FFFFFF', 0.4)), { transform: { opacity: keys([[0.1, 0], [1.5, 0.5]]), y: keys([[0, height * 1.15], [1.6, by, OUT]]) } }),
    { id: 'sparks', name: 'Sparks', kind: 'group', in: 1.42, out: 2.05, transform: { x: cx, y: by, scale: keys([[1.42, 0.45], [2, 1, OUT]]), opacity: keys([[1.42, 1], [1.7, 1], [2.02, 0]]) } },
    shape('spark', 'Spark', rect(u * 0.008, u * 0.07, u * 0.004), 0, 0, mixColours(ballColor, '#FFFFFF', 0.7), { parent: 'sparks', repeat: { count: 12, layout: 'circle', radius: round(d * 1.45), orient: true } }),
    ball('ball', d, cx, 0, ballColor, { transform: { y: keys([[0, height + d], [1.45, by, OUT], [4, by - height * 0.02, 'sine-in-out']]), scale: keys([[1.38, 1], [1.5, 1.16, 'cubic-out'], [1.9, 1, 'spring(0.4)']]) } }),
    say('line-1', 'First line', a, cx, 0, color, { anim: words(0.25), transform: { y: keys([[1.25, mid + half], [1.65, top + half, OUT]]), scale: keys([[1.25, 1], [1.65, small, OUT]]), opacity: keys([[1.25, 1], [1.65, 0.75]]) } }),
    say('line-2', 'Second line', b, cx, second, color, { anim: words(1.42, 0.11) })
  ]);
}

/** A short line, then one word rises letter by letter and hits the front of the screen. */
export function bigWord({ width, height, glyphs, line, word, color, color1, color2, color3 }) {
  const { u, cx, cy, room, tall } = frame(width, height);
  const a = fit(glyphs, line, room, u * 0.17, { lines: tall ? 3 : 1 });
  const w = fit(glyphs, word, width * 0.84, u * 0.5, { maxH: height * 0.6 });
  const at = 1.35;
  return sceneOf(width, height, color1, [
    ...surface(width, height, [color1, color2, color3], 4.5),
    say('line', 'First line', a, cx, 0, color, { out: at + 0.05, anim: words(0.2), transform: { opacity: keys([[1.1, 1], [1.32, 0]]), y: keys([[1.08, cy + a.size * 0.35], [1.35, cy - height * 0.08, 'cubic-in']]) } }),
    { id: 'word', name: 'Word', kind: 'group', transform: { x: cx, y: cy, scale: keys([[at, 1], [2.55, 1], [2.68, 0.93, 'cubic-out'], [2.95, 1.13, 'back-out'], [4.5, 1.17, 'linear']]) } },
    ...lettersOf(glyphs, w.content, w.size, 0).filter((l) => l.c !== ' ').map(({ c, x, i }) => {
      const t = at + i * 0.045;
      return say(`letter-${i + 1}`, `Letter ${c}`, { content: c, size: w.size }, x, 0, color, { parent: 'word', in: t, transform: { y: keys([[t, w.size * 1.05], [t + 0.55, w.size * 0.35, OUT]]), opacity: keys([[t, 0], [t + 0.18, 1]]), rotation: keys([[t, 14], [t + 0.55, 0, OUT]]) } });
    })
  ]);
}

/** Each letter of a word bounces, one after another, lower every time. */
export function bouncingWord({ width, height, glyphs, word, color, color1, color2, color3 }) {
  const { u, cx, cy } = frame(width, height);
  const w = fit(glyphs, word, width * 0.86, u * 0.46);
  const base = cy + w.size * 0.35; const H = Math.min(height * 0.3, w.size * 0.9);
  return sceneOf(width, height, color1, [
    ...surface(width, height, [color1, color2, color3], 4),
    ...lettersOf(glyphs, w.content, w.size, cx).filter((l) => l.c !== ' ').map(({ c, x, i }) => {
      const s = 0.1 + i * 0.055;
      const y = [[s, -w.size * 0.3], [s + 0.4, base, 'cubic-in']]; const sy = [[s + 0.38, 1], [s + 0.44, 0.78, 'cubic-out']];
      let t = s + 0.44;
      [1, 0.9, 0.6, 0.3, 0.12].forEach((k) => {
        const half = 0.27 * Math.sqrt(k);
        y.push([t, base], [t + half, base - H * k, 'cubic-out'], [t + half * 2, base, 'cubic-in']);
        sy.push([t + 0.1, 1, 'cubic-out'], [t + half * 2 - 0.02, 1], [t + half * 2 + 0.05, 1 - 0.2 * k, 'cubic-out']);
        t += half * 2 + 0.05;
      });
      sy.push([t + 0.15, 1, 'cubic-out']);
      return say(`letter-${i + 1}`, `Letter ${c}`, { content: c, size: w.size }, x, 0, color, { transform: { y: keys(y), scaleY: keys(sy) } });
    })
  ]);
}

/** A ball flies in and knocks the first letters off; the rest close up and grow. */
export function knockOff({ width, height, glyphs, word, count, ballColor, color, color1, color2, color3 }) {
  const { u, cx, cy } = frame(width, height);
  const all = [...word];
  const off = Math.max(1, Math.min(all.length - 1, Number(count) || 2));
  const w = fit(glyphs, word, width * 0.86, u * 0.44);
  const rest = all.slice(off).join('').trim() || all[all.length - 1];
  const after = fit(glyphs, rest, width * 0.86, w.size * 1.35);
  const gap = all.length - [...rest].length;
  const from = lettersOf(glyphs, word, w.size, cx); const to = lettersOf(glyphs, rest, after.size, cx);
  const mid = cy + w.size * 0.35; const hit = 1.15; const d = u * 0.15;
  const nodes = surface(width, height, [color1, color2, color3], 4);
  from.forEach(({ c, x, i }) => {
    if (c === ' ') return;
    const pop = keys([[0.1 + i * 0.03, 0], [0.45 + i * 0.03, 1, 'back-out']]);
    if (i < off || i < gap) {
      const t = hit + (off - 1 - i) * 0.03;
      // Turned about its own middle as it tumbles.
      nodes.push(say(`letter-${i + 1}`, `Knocked off ${c}`, { content: c, size: w.size }, 0, 0, color, { transform: {
        anchorY: -w.size * 0.35, scale: pop,
        x: keys([[t, x], [t + 1.1, x - width * (0.12 + 0.07 * (off - i)), 'cubic-out']]),
        y: keys([[t, cy], [t + 0.3, cy - height * 0.13 - i * u * 0.03, 'cubic-out'], [t + 1.1, height + w.size, 'cubic-in']]),
        rotation: keys([[t, 0], [t + 1.1, -190 + i * 60, 'cubic-out']])
      } }));
      return;
    }
    const q = to[i - gap]; const t = 1.5 + (i - off) * 0.03;
    nodes.push(say(`letter-${i + 1}`, `Letter ${c}`, { content: c, size: w.size }, 0, 0, color, { transform: {
      x: keys([[hit, x], [hit + 0.08, x + u * 0.02, 'cubic-out'], [t, x], [t + 0.6, q.x, OUT]]),
      y: keys([[t, mid], [t + 0.6, cy + after.size * 0.35, OUT]]),
      scale: keys([...pop.k.map((k) => [k.t, k.v, k.e]), [t, 1], [t + 0.6, after.size / w.size, 'back-out']])
    } }));
  });
  const x0 = from[0].x;
  nodes.push(ball('ball', d, 0, 0, ballColor, { transform: {
    x: keys([[0.6, width + d * 2], [hit, x0 + w.size * 0.2, 'cubic-in'], [1.8, -d * 2, 'cubic-out']]),
    y: keys([[0.6, -d], [hit, cy - w.size * 0.1, 'cubic-in'], [1.45, cy + height * 0.12], [1.8, height * 0.85]])
  }, motionBlur: { shutter: 200, samples: 12 } }));
  return sceneOf(width, height, color1, nodes);
}

/** A big word with somebody (a picture with its background removed) standing in front of it. */
export function standInFront({ width, height, glyphs, word, picture, pictureRatio, color, color1, color2, color3 }) {
  const { u, cx, tall } = frame(width, height);
  const w = fit(glyphs, word, width * 0.92, u * 0.62, { maxH: height * 0.5 });
  const wy = height * (tall ? 0.42 : 0.36);
  const nodes = [
    ...surface(width, height, [color1, color2, color3], 4),
    say('word', 'Word behind', w, cx, 0, color, { anim: letters(0.1, 0.035), transform: { y: keys([[0.6, wy + w.size * 0.35 + height * 0.1], [1.35, wy + w.size * 0.35, OUT]]), scale: keys([[0, 1], [4, 1.05, 'linear']]) } })
  ];
  // The feet of the part sit on the bottom edge, whatever its shape.
  const stand = (h) => ({ x: keys([[0.45, cx + width * 0.015], [4, cx - width * 0.01, 'linear']]), y: keys([[0.45, height + h * 0.6], [1.3, height + 2, OUT]]), scale: keys([[1.3, 1], [4, 1.05, 'linear']]) });
  const shadow = { shadowColor: mixColours(color1, '#000000', 0.6), shadowOpacity: 0.4, shadowBlur: round(u * 0.06), shadowY: round(u * 0.02) };
  if (picture) {
    const ratio = pictureRatio > 0 ? pictureRatio : 1;
    // Tall enough to reach over the word, and never much wider than the frame.
    const h = Math.min(height * (tall ? 0.66 : 0.84), (width * 1.3) / ratio);
    nodes.push({ id: 'person', name: 'In front', kind: 'media', transform: { ...stand(h), anchorY: h / 2 }, media: { source: picture, w: round(h * ratio), h: round(h), fit: 'contain' }, effects: shadow });
  } else {
    // Nobody picked yet: a figure keeps the place.
    const h = height * (tall ? 0.66 : 0.72); const s = Math.min(h, width * 1.15);
    nodes.push(
      { id: 'person', name: 'In front (pick a picture)', kind: 'group', transform: stand(h), effects: shadow },
      shape('shoulders', 'Shoulders', { type: 'svg', d: `M${-s * 0.42},${s * 0.1} C${-s * 0.42},${-s * 0.42} ${-s * 0.2},${-s * 0.46} 0,${-s * 0.46} C${s * 0.2},${-s * 0.46} ${s * 0.42},${-s * 0.42} ${s * 0.42},${s * 0.1} Z` }, 0, 0, linear(90, '#2B2F3D', '#12141C'), { parent: 'person' }),
      shape('head', 'Head', circle(s * 0.38), 0, -s * 0.7, linear(90, '#4A5066', '#2B2F3D'), { parent: 'person' })
    );
  }
  return sceneOf(width, height, color1, nodes);
}

const HEART = (k) => `M0,${-90 * k} C${-60 * k},${-210 * k} ${-260 * k},${-200 * k} ${-260 * k},${-40 * k} C${-260 * k},${90 * k} ${-110 * k},${170 * k} 0,${270 * k} C${110 * k},${170 * k} ${260 * k},${90 * k} ${260 * k},${-40 * k} C${260 * k},${-200 * k} ${60 * k},${-210 * k} 0,${-90 * k} Z`;

/** A circle becomes a star, the star a heart, and back; rings of little ones follow along. */
export function shapeShift({ width, height, glyphs, line, paper, color1, color2, color3 }) {
  const { u, cx, tall, room } = frame(width, height);
  const hy = height * (tall ? 0.44 : 0.43); const D = u * (tall ? 0.46 : 0.4);
  const forms = (d) => {
    const round_ = circle(d); const star = { type: 'star', points: 5, w: round(d * 1.35), h: round(d * 1.35), inner: 0.46 }; const heart = { type: 'svg', d: HEART(d / 440) };
    return keys([[0, round_], [1, round_], [1.35, star, 'back-out'], [2.1, star], [2.45, heart, 'back-out'], [3.4, heart], [3.75, round_, 'cubic-out']]);
  };
  const beat = (a) => keys([[0, a], [0.8, 1, OUT], [1, 1], [1.35, 1.06, 'cubic-out'], [2.1, 1], [2.45, 1.06, 'cubic-out'], [4.5, 1.08]]);
  const quiet = mixColours(paper, inkOn(paper), 0.16);
  const nodes = [shape('halo', 'Soft light', circle(D * 2.6), cx, hy, light(color2), { transform: { opacity: keys([[0, 0], [0.8, 0.35, 'cubic-out']]) } })];
  [[0.98, 14, -40, 50], [1.5, 22, 40, -30]].forEach(([r, count, a, b], i) => nodes.push(
    { id: `ring-${i + 1}-turn`, name: `Ring ${i + 1}`, kind: 'group', transform: { x: cx, y: hy, rotation: keys([[0, a], [4.5, b, 'linear']]), scale: beat(0.4), opacity: keys([[0, 0], [0.5, i ? 0.35 : 1]]) } },
    { ...shape(`ring-${i + 1}`, 'Little one', forms(D * 0.14), 0, 0, null, { parent: `ring-${i + 1}-turn` }), stroke: { color: quiet, width: Math.max(2, round(u * 0.006)) }, repeat: { count, layout: 'circle', radius: round(D * r), orient: true } }
  ));
  nodes.push(shape('hero', 'The shape', forms(D), cx, hy, linear(60, color1, color2, color3), { transform: { scale: keys([[0, 0], [0.55, 1, 'back-out'], [1, 1], [1.1, 0.9], [1.36, 1.08, 'cubic-out'], [1.7, 1, 'spring(0.4)'], [2.1, 1], [2.2, 0.9], [2.47, 1.08, 'cubic-out'], [2.9, 1, 'cubic-out']]), rotation: keys([[1, -24], [1.7, 0, OUT]]) }, effects: { shadowColor: color1, shadowOpacity: 0.3, shadowBlur: round(u * 0.07), shadowY: round(u * 0.03) } }));
  const t = fit(glyphs, line, room, u * 0.095, { lines: tall ? 3 : 1 });
  nodes.push(say('line', 'Line', t, cx, height * (tall ? 0.8 : 0.885), inkOn(paper), { anim: words(0.9, 0.14) }));
  return sceneOf(width, height, paper, nodes);
}

/** A flight through a tunnel of frames, three lines rushing past on the way. */
export function flyThrough({ width, height, glyphs, line1, line2, line3, color, background, color1, color2, color3 }) {
  const { u, cx, cy, tall } = frame(width, height);
  const lens = 76;
  const near = perspectiveDistance(lens, width); // how far the viewer stands
  const total = 4; const k = near / 2645; // lengths in the film were set for this lens
  const gone = (t) => (-150 + 1300 * t + 2080 * (t / 4) ** 2.2) * k;
  const path = (z0) => keys(Array.from({ length: 17 }, (_, i) => [i * 0.25, z0 - gone(i * 0.25), 'linear']));
  const passes = (z0) => { for (let t = 0; t < total; t += 0.02) if (z0 - gone(t) < -near) return t; return total; };
  const along = (m) => (m < 0.5 ? mixColours(color1, color2, m * 2) : mixColours(color2, color3, m * 2 - 1));
  const gate = rect(width * 0.78, height * 0.8, u * 0.12);
  const nodes = [{ id: 'camera', name: 'Camera', kind: 'camera', transform: { x: keys([[0, cx], [1.4, cx + width * 0.026, 'sine-in-out'], [2.8, cx - width * 0.026, 'sine-in-out'], [4, cx, 'sine-in-out']]), y: cy, rotation: keys([[0, 0], [2, 10, 'sine-in-out'], [4, 0, 'sine-in-out']]), rotateY: keys([[0, 0], [1.4, -6, 'sine-in-out'], [2.8, 6, 'sine-in-out'], [4, 0, 'sine-in-out']]) }, camera: { perspective: lens } }];
  const N = 22;
  for (let i = 0; i < N; i++) {
    const z0 = (i * 340 + 200) * k;
    nodes.push({ ...shape(`frame-${i + 1}`, `Frame ${i + 1}`, gate, cx, cy, null, { out: passes(z0), transform: { z: path(z0), rotation: i * 4 } }), stroke: { color: along(i / (N - 1)), width: Math.max(2, round(u * (i % 2 ? 0.0085 : 0.018))) } });
  }
  [[line1, 0.05, 1.3], [line2, 1.3, 2.55], [line3, 2.55, 4]].forEach(([str, a, b], i) => {
    const t = fit(glyphs, str, width * 0.6, u * 0.22, { lines: tall ? 3 : 2, maxH: height * 0.4 });
    const last = i === 2;
    nodes.push(say(`line-${i + 1}`, `Line ${i + 1}`, t, cx, cy, color, { in: a, ...(last ? {} : { out: b }), transform: {
      z: last ? keys([[a, 2600 * k], [a + 0.45, 60 * k, OUT], [4, -120 * k, 'linear']]) : keys([[a, 2600 * k], [a + 0.4, 200 * k, OUT], [a + 0.75, 60 * k, 'linear'], [b, -near * 0.72, 'cubic-in']]),
      opacity: last ? keys([[a, 0], [a + 0.15, 1]]) : keys([[a, 0], [a + 0.15, 1], [b - 0.12, 1], [b, 0]])
    } }));
  });
  return sceneOf(width, height, background, nodes);
}

/** A hard cut on every beat: three words, then three patterns, round again. */
export function beatCuts({ width, height, glyphs, word1, word2, word3, bpm, color1, color2, color3, paper }) {
  const { u, cx, cy, tall } = frame(width, height);
  const b = 60 / (Number(bpm) || 120); const total = 4;
  const nodes = [];
  const said = [[word1, paper], [word2, color1], [word3, color2]];
  for (let i = 0; i * b < total - 0.01; i++) {
    const a = i * b; const z = (i + 1) * b; const kind = i % 6; const span = { in: a, out: z }; const id = `beat-${i + 1}`;
    const back = kind < 3 ? said[kind][1] : [inkOn(paper), color3, paper][kind - 3];
    nodes.push(shape(`${id}-back`, `Beat ${i + 1}`, cover(width, height), cx, cy, back, span));
    if (kind < 3) {
      const t = fit(glyphs, said[kind][0], width * 0.9, u * 0.6, { lines: tall ? 3 : 2, maxH: height * 0.7 });
      nodes.push(say(`${id}-word`, `Beat ${i + 1} word`, t, cx, cy, inkOn(back), { ...span, transform: { scale: keys([[a, 1.16], [a + b * 0.6, 1, OUT], [z, 0.985, 'linear']]) } }));
    } else if (kind === 3) {
      const D = Math.max(width, height);
      for (let r = 0; r < 9; r++) nodes.push({ ...shape(`${id}-ring-${r + 1}`, `Ring ${r + 1}`, circle(D * (0.09 + r * 0.12)), cx, cy, null, { ...span, transform: { scale: keys([[a, 0.3 + r * 0.05], [a + b * 0.85, 1, OUT]]) } }), stroke: { color: [color1, paper, color2][r % 3], width: round(u * 0.024) } });
    } else if (kind === 4) {
      const n = tall ? 7 : 12; const w = width / n;
      for (let r = 0; r < n; r++) nodes.push(shape(`${id}-bar-${r + 1}`, `Bar ${r + 1}`, rect(w * 1.04, height + 8), w * (r + 0.5), 0, r % 2 ? color2 : paper, { ...span, transform: { y: keys([[a + r * 0.012, cy + (r % 2 ? 1 : -1) * height * 1.02], [a + b * 0.6 + r * 0.012, cy, OUT]]), scaleX: keys([[a + b * 0.6, 0.96], [z, 0.4, 'cubic-in']]) } }));
    } else {
      const across = tall ? 5 : 8; const cell = width / across; const down = Math.ceil(height / cell);
      for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) {
        const far = Math.hypot(x - (across - 1) / 2, y - (down - 1) / 2);
        nodes.push(shape(`${id}-dot-${x + 1}-${y + 1}`, 'Dot', circle(cell * 0.66), cell * (x + 0.5), height / 2 + cell * (y - (down - 1) / 2), [color1, inkOn(paper), color2, inkOn(paper), inkOn(paper)][(x + y) % 5], { ...span, transform: { scale: keys([[a + far * 0.02, 0.1], [a + far * 0.02 + b * 0.45, 1, 'back-out']]) } }));
      }
    }
  }
  return sceneOf(width, height, paper, nodes);
}

/** A line draws itself and the ball runs along it, under two lines of words. */
export function alongAPath({ width, height, glyphs, line1, line2, ballColor, color, color1, color2, color3 }) {
  const { u, cx, tall, room } = frame(width, height);
  const W = width * 0.37; const lift = height * (tall ? 0.07 : 0.12);
  const d = `M${-W},${lift} C${-W * 0.6},${lift} ${-W * 0.43},${-lift * 0.6} 0,${-lift * 0.6} C${W * 0.43},${-lift * 0.6} ${W * 0.6},${lift} ${W},${lift}`;
  const a = fit(glyphs, line1, room, u * 0.12, { lines: tall ? 3 : 1 });
  const b = fit(glyphs, line2, room, u * 0.165, { lines: tall ? 3 : 1 });
  const run = (late) => keys([[0.15 + late, 0], [2.35 + late, 1, 'sine-in-out']]);
  const size = u * 0.09;
  const nodes = [...surface(width, height, [color1, color2, color3], 4),
    { ...shape('path', 'Path', { type: 'svg', d }, cx, height * (tall ? 0.7 : 0.73), null, { transform: { opacity: 0.6 } }), stroke: { color, width: Math.max(2, round(u * 0.005)), trimStart: 0, trimEnd: run(0) } }];
  for (let i = 5; i > 0; i--) nodes.push(ball(`trail-${i}`, size * (1 - i * 0.12), 0, 0, ballColor, { name: `Trail ${i}`, effects: { glow: 0 }, transform: { opacity: 0.5 - i * 0.07 }, follow: { target: 'path', progress: run(i * 0.05) } }));
  nodes.push(ball('ball', size, 0, 0, ballColor, { follow: { target: 'path', progress: run(0) } }));
  const ay = height * (tall ? 0.22 : 0.24); const by = height * (tall ? 0.42 : 0.42);
  nodes.push(say('line-1', 'First line', a, cx, ay, color, { anim: words(0.2) }), say('line-2', 'Second line', b, cx, by, color, { anim: words(1.4) }));
  return sceneOf(width, height, color1, nodes);
}

/** The video, full screen, steps back into a card with a line under it. */
export function stepBack({ width, height, glyphs, line, color, color1, color2, color3 }) {
  const { u, cx, tall, room } = frame(width, height);
  const t = fit(glyphs, line, room, u * 0.09, { lines: tall ? 3 : 1, maxH: height * 0.2 });
  const below = t.size * t.lines * 1.1;
  const h = Math.min(height * 0.74, height * 0.9 - below); const s = h / height;
  const move = 'cubic-bezier(0.7, 0, 0.15, 1)';
  const cy = height * 0.06 + h / 2;
  return sceneOf(width, height, color1, [
    ...surface(width, height, [color1, color2, color3], 4.5),
    shape('card', 'The video', keys([[0.4, rect(width + 4, height + 4, 0)], [1.7, rect(width * s, h, u * 0.03), move]]), 0, 0, { color: color1, media: 'video', fit: 'cover' },
      { transform: { x: cx, y: keys([[0.4, height / 2], [1.7, cy, move]]), rotation: keys([[0.4, 0], [1.05, -2.5, 'sine-in-out'], [1.7, 0, 'cubic-out']]) }, effects: { shadowColor: '#000000', shadowOpacity: 0.45, shadowBlur: round(u * 0.08), shadowY: round(u * 0.03) } }),
    say('line', 'Line', t, cx, (cy + h / 2 + height) / 2, color, { anim: words(1.6, 0.1) })
  ]);
}

/** The last shot: the name (and a logo, if there is one) over a glowing horizon. */
export function signOff({ width, height, glyphs, name, line, picture, pictureRatio, color, background, color1, color2 }) {
  const { u, cx, tall, room } = frame(width, height);
  const D = Math.max(width, height);
  const n = fit(glyphs, name, room, u * 0.27, { lines: tall ? 2 : 1 });
  const t = fit(glyphs, line, room, u * 0.085, { lines: tall ? 3 : 1 });
  const logo = picture ? u * 0.2 : 0; const gap = u * 0.06;
  const tallness = logo + (logo ? gap : 0) + n.size * n.lines * 0.95 + gap + t.size * t.lines;
  let y = height * 0.44 - tallness / 2;
  const nodes = [
    shape('horizon', 'Horizon', circle(D * 1.35), cx, 0, light(color1), { transform: { y: keys([[0, height * 1.95], [1.6, height * (tall ? 1.12 : 1.5), OUT], [4, height * (tall ? 1.1 : 1.46)]]), opacity: 0.95 } }),
    shape('horizon-core', 'Horizon core', circle(D * 0.95), cx, 0, light(mixColours(color1, '#FFFFFF', 0.55)), { transform: { y: keys([[0.1, height * 1.85], [1.8, height * (tall ? 1.16 : 1.38), OUT]]), opacity: 0.55 } }),
    shape('sky', 'Sky', circle(D * 1.15), cx, tall ? -height * 0.08 : -height * 0.45, light(color2), { transform: { opacity: keys([[0, 0], [1.2, 0.55, 'cubic-out']]) } })
  ];
  if (logo) {
    const w = Math.min(logo * (pictureRatio > 0 ? pictureRatio : 1), width * 0.6);
    nodes.push({ id: 'logo', name: 'Logo', kind: 'media', transform: { x: cx, y: y + logo / 2, scale: keys([[0.3, 0], [0.8, 1, 'back-out']]), opacity: keys([[0.3, 0], [0.45, 1]]) }, media: { source: picture, w: round(w), h: round(logo), fit: 'contain' } });
    y += logo + gap;
  }
  const nh = n.size * n.lines * 0.95;
  nodes.push(say('name', 'Name', n, cx, y + nh / 2, color, { anim: letters(0.6, 0.045), transform: { scale: keys([[0.6, 1.08], [1.6, 1, OUT]]) } }));
  y += nh + gap;
  nodes.push(say('line', 'Line', t, cx, y + (t.size * t.lines) / 2, mixColours(color, background, 0.12), { anim: words(1.4, 0.16) }));
  return sceneOf(width, height, background, nodes);
}

// Surfaces to start from: dawn, ember, night.
const DAWN = { color1: '#1E3CFF', color2: '#6FBBFF', color3: '#FF6A2C' };
const EMBER = { color1: '#E5380F', color2: '#FF7A33', color3: '#FFC08A' };
export const say_ = (key, label, value) => ({ key, label, type: 'text', value });
export const col = (key, label, value) => ({ key, label, type: 'colour', value });
const three = (d) => [col('color1', 'Colour 1', d.color1), col('color2', 'Colour 2', d.color2), col('color3', 'Colour 3', d.color3)];
const picture = (label, hint) => ({ key: 'picture', label, type: 'picture', value: '', hint });
const white = col('color', 'Text colour', '#FFFFFF');
const dark = col('background', 'Background', '#050506');
const orange = col('ballColor', 'Ball colour', '#FF5A1F');

/** What the gallery offers and the panel edits: each field carries its own starting value. */
export const FULL_SCENES = {
  ideaRises: { label: 'An idea rises', description: 'A glowing ball rises, then lights up on your second line.', duration: 4, build: ideaRises,
    fields: [say_('line1', 'First line', 'You had an idea.'), say_('line2', 'Second line', 'A good one.'), orange, white, dark] },
  bigWord: { label: 'Big word', description: 'A short line, then one word comes in a letter at a time and punches forward.', duration: 4.5, build: bigWord,
    fields: [say_('line', 'First line', 'Take a word.'), say_('word', 'The word', 'impossible'), white, ...three(EMBER)] },
  bouncingWord: { label: 'Bouncing word', description: 'Every letter drops in and bounces, one after another.', duration: 4, build: bouncingWord,
    fields: [say_('word', 'The word', 'bounce'), white, ...three(DAWN)] },
  knockOff: { label: 'Knock letters off', description: 'A ball knocks the first letters off and a new word is left: impossible becomes possible.', duration: 4, build: knockOff,
    fields: [say_('word', 'The word', 'impossible'), { key: 'count', label: 'Letters knocked off the front', type: 'choice', value: '2', columns: 4, options: [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']] }, orange, white, ...three(DAWN)] },
  standInFront: { label: 'In front of a word', description: 'You, or a product, stand in front of a big word.', duration: 4, build: standInFront,
    fields: [say_('word', 'The word', 'possible'), picture('Who stands in front', 'Use a picture with its background already removed (a PNG with a see-through background).'), white, ...three(DAWN)] },
  shapeShift: { label: 'Shape shifter', description: 'A circle turns into a star, then a heart, and rings of little ones follow.', duration: 4.5, build: shapeShift,
    fields: [say_('line', 'Line', 'Turn it into anything.'), col('paper', 'Background', '#F6F5F2'), ...three({ color1: '#1E3CFF', color2: '#FFB48A', color3: '#FF4A1C' })] },
  flyThrough: { label: 'Fly-through', description: 'A flight through a tunnel of frames, with three lines rushing past.', duration: 4, build: flyThrough,
    fields: [say_('line1', 'First line', 'Go on,'), say_('line2', 'Second line', 'fly right'), say_('line3', 'Last line', 'through it.'), white, dark, ...three({ color1: '#1E3CFF', color2: '#FFC7A1', color3: '#FF4A1C' })] },
  beatCuts: { label: 'Cut to the beat', description: 'A hard cut on every beat: three words, then rings, bars and dots.', duration: 4, build: beatCuts,
    fields: [say_('word1', 'First word', 'Cut it'), say_('word2', 'Second word', 'to the'), say_('word3', 'Third word', 'beat.'),
      { key: 'bpm', label: 'Speed (beats a minute)', type: 'choice', value: '120', columns: 4, options: [['90', '90'], ['100', '100'], ['120', '120'], ['140', '140']] },
      col('paper', 'Light colour', '#F6F5F2'), ...three({ color1: '#FF4A1C', color2: '#1E3CFF', color3: '#FFC7A1' })] },
  alongAPath: { label: 'Along a path', description: 'A line draws itself and a ball runs along it, under your words.', duration: 4, build: alongAPath,
    fields: [say_('line1', 'First line', 'If you can picture it,'), say_('line2', 'Second line', 'you can move it.'), orange, white, ...three({ color1: '#0A1C9E', color2: '#2C55FF', color3: '#8FC4FF' })] },
  stepBack: { label: 'Step back', description: 'Your video, full screen, steps back into a card with a line under it.', duration: 4.5, build: stepBack, showsVideo: true,
    fields: [say_('line', 'Line', 'And this? Made in one place.'), white, ...three({ color1: '#10132E', color2: '#1E3CFF', color3: '#FF5A1F' })] },
  wordWall: { label: 'Word wall', description: 'A question, then its answer in front of a wall of itself.', duration: 4, build: wordWall,
    fields: [say_('question', 'Question', 'When did it start to feel like'), say_('word', 'The word', 'homework?'), col('color', 'Text colour', '#0A0A0C'), col('paper', 'Background', '#F6F5F2')] },
  signOff: { label: 'Sign-off', description: 'Your name, a line and your logo over a glowing horizon.', duration: 4, build: signOff,
    fields: [say_('name', 'Name', 'Your name'), say_('line', 'Line', 'Go on. Surprise yourself.'), picture('Logo (optional)', 'A logo with a see-through background looks best.'), white, dark, col('color1', 'Horizon colour', '#FF4A1C'), col('color2', 'Sky colour', '#1E3CFF')] }
};
export const FULL_SCENE_FONT = { font: FONT, weight: WEIGHT };
