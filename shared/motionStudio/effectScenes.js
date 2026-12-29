/**
 * PARTICLES AND EFFECTS, READY MADE (V2.9.85) — one click each: things that
 * fall, burst and glow over the video, and words that break up, burn or
 * light up. Built only from what the panel offers (./particles.js,
 * ./looks.js, ./shatter.js), so turned into parts nothing in them is locked.
 * The words size themselves to any frame, like the full scenes.
 */
import { keys } from './props.js';
import { fit, say } from './fullScenes.js';
import { particlesFromLook } from './particles.js';
import { SHATTER_LOOKS } from './shatter.js';

const T = (key, label, value) => ({ key, label, type: 'text', value });
const C = (key, label, value) => ({ key, label, type: 'colour', value });
const white = C('color', 'Text colour', '#FFFFFF');

const frame = (width, height) => ({ width, height, u: Math.min(width, height), cx: width / 2, cy: height / 2 });
/** A line in the middle of the frame, as big as fits. */
const line = (f, glyphs, str, color, o = {}, max = 0.3) => {
  const set = fit(glyphs, str, f.width * 0.84, f.u * max, { lines: f.height > f.width ? 3 : 2, maxH: f.height * 0.6 });
  return { set, node: say('words', 'Words', set, f.cx, f.cy, color, o) };
};
/** One of the particle looks as a part, where it belongs on this frame. */
const flying = (f, look, id, name, patch = {}, at = null) => {
  const p = particlesFromLook(look, f);
  return { id, name, kind: 'particles', transform: { x: at ? at[0] : p.x, y: at ? at[1] : p.y }, particles: { ...p.particles, ...patch } };
};
const scene = (f, nodes) => ({ width: f.width, height: f.height, nodes });
const only = (look, name) => ({ width, height, ...colours }) => { const f = frame(width, height); return scene(f, [flying(f, look, 'pieces', name, { colors: Object.keys(colours).filter((k) => /^c\d$/.test(k)).map((k) => colours[k]) })]); };
const broken = (f, style, amount, extra = {}) => { const k = f.u / 1080; const s = SHATTER_LOOKS[style]; return { ...s, power: s.power * k, gravity: s.gravity * k, ...extra, amount }; };

function celebrate({ width, height, glyphs, word, color, c1, c2, c3 }) {
  const f = frame(width, height);
  const { node } = line(f, glyphs, word, color, { transform: { scale: keys([[0, 0], [0.45, 1.12, 'back-out'], [0.7, 1], [3.6, 1.05, 'linear'], [3.95, 0, 'back-in']]), rotation: keys([[0, -8], [0.5, 0, 'back-out']]) } });
  const side = (x, angle, seed) => flying(f, 'confetti', `confetti-${seed}`, `Confetti ${seed}`, { colors: [c1, c2, c3, '#FFFFFF'], count: 130, angle, spread: 42, start: 0.2, seed }, [x, height * 1.02]);
  // Aimed up and in from the two bottom corners, as far as the frame is tall.
  const up = Math.min(2.4, (height / f.u) * 1.15);
  return scene(f, [side(0, -62, 1), side(width, -118, 2)].map((n) => ({ ...n, particles: { ...n.particles, speed: n.particles.speed * up * 1.25 } })).concat({ ...node, effects: { shadowOpacity: 0.35, shadowBlur: 30, shadowY: 12 } }));
}

function burstWord({ width, height, glyphs, word, color, c1, c2 }) {
  const f = frame(width, height);
  const { node } = line(f, glyphs, word, color, { transform: { scale: keys([[0, 0.4], [0.5, 1, 'back-out'], [1.9, 1], [2.05, 0.9, 'cubic-out'], [2.15, 1.08, 'cubic-in']]), opacity: keys([[0, 0], [0.2, 1]]) } }, 0.34);
  return scene(f, [
    flying(f, 'sparks', 'sparks', 'Sparks', { colors: [c1, c2, '#FFFFFF'], count: 130, start: 2.15, seed: 4 }),
    { ...node, shatter: broken(f, 'shards', keys([[2.12, 0], [3.5, 1, 'cubic-out']]), { pieces: 170 }) }
  ]);
}

function dustWord({ width, height, glyphs, word, color, c1 }) {
  const f = frame(width, height);
  const { node } = line(f, glyphs, word, color, {}, 0.34);
  return scene(f, [
    flying(f, 'dust', 'dust', 'Dust', { colors: [c1, '#FFFFFF'], count: 22 }),
    { ...node, shatter: broken(f, 'dust', keys([[0, 1], [1.8, 0, 'cubic-out'], [3.2, 0], [4.9, 1, 'cubic-in']])) }
  ]);
}

function neonSign({ width, height, glyphs, word, neon }) {
  const f = frame(width, height);
  const { node } = line(f, glyphs, word, neon, {}, 0.3);
  // It catches, flickers, then holds; one more flicker later, as a real tube does.
  const on = [[0, 0], [0.25, 1], [0.32, 0.1], [0.45, 1], [0.52, 0.15], [0.62, 0.15], [0.7, 1], [2.9, 1], [2.94, 0.3], [3, 1], [3.05, 0.5], [3.1, 1], [4.6, 1], [4.7, 0]];
  return scene(f, [{ ...node, transform: { ...node.transform, opacity: keys(on.map(([t, v]) => [t, v, 'steps(1)'])) }, looks: { neon: 1, neonColor: neon } }]);
}

function glitchTitle({ width, height, glyphs, word, color }) {
  const f = frame(width, height);
  const { node } = line(f, glyphs, word, color, { transform: { opacity: keys([[0, 0], [0.1, 1], [3.85, 1], [4, 0]]) } }, 0.34);
  return scene(f, [{ ...node, looks: { glitch: keys([[0, 1], [0.7, 0.05, 'cubic-out'], [1.9, 0.05], [2, 0.8, 'steps(1)'], [2.25, 0.05, 'steps(1)'], [3.4, 0.05], [4, 1, 'cubic-in']]), split: keys([[0, 40], [0.7, 5, 'cubic-out'], [3.4, 5], [4, 50, 'cubic-in']]), lines: 0.35 } }]);
}

function burnWord({ width, height, glyphs, word, color, c1 }) {
  const f = frame(width, height);
  const { node } = line(f, glyphs, word, color, {}, 0.34);
  return scene(f, [
    flying(f, 'embers', 'embers', 'Embers', { colors: [c1, '#FFC93C', '#FFF3C4'], count: 30 }),
    { ...node, looks: { dissolve: keys([[0, 1], [1.4, 0, 'linear'], [2.8, 0], [4.3, 1, 'linear']]), dissolveColor: c1 }, effects: { glow: 14, glowColor: c1 } }
  ]);
}

function sticker({ width, height, glyphs, word, picture, pictureRatio, color, edge }) {
  const f = frame(width, height);
  const pop = { scale: keys([[0, 0], [0.45, 1, 'back-out'], [3.6, 1], [3.95, 0, 'back-in']]), rotation: keys([[0, -30], [0.5, -6, 'back-out'], [1.3, 5, 'sine-in-out'], [2.1, -5, 'sine-in-out'], [2.9, 4, 'sine-in-out'], [3.7, -4, 'sine-in-out']]) };
  const dress = { looks: { outline: Math.round(f.u * 0.018), outlineColor: edge }, effects: { shadowOpacity: 0, shadowBlur: 0 } };
  if (picture) {
    const h = Math.min(f.u * 0.7, (f.width * 0.8) / (pictureRatio > 0 ? pictureRatio : 1));
    return scene(f, [{ id: 'sticker', name: 'Sticker', kind: 'media', transform: { x: f.cx, y: f.cy, ...pop }, media: { source: picture, w: Math.round(h * (pictureRatio > 0 ? pictureRatio : 1)), h: Math.round(h), fit: 'contain' }, ...dress }]);
  }
  const { set, node } = line(f, glyphs, word, color, {}, 0.3);
  return scene(f, [{ id: 'sticker', name: 'Sticker', kind: 'group', transform: { x: f.cx, y: f.cy, ...pop }, ...dress }, { ...node, parent: 'sticker', transform: { x: 0, y: set.size * 0.35 } }]);
}

function oldFilm({ width, height }) {
  const f = frame(width, height);
  return scene(f, [{ id: 'film', name: 'The video', kind: 'media', transform: { x: f.cx, y: f.cy }, media: { source: 'video', w: width, h: height, fit: 'cover' }, looks: { grain: 0.3, lines: 0.12 } },
    { id: 'tone', name: 'Old colour', kind: 'shape', transform: { x: f.cx, y: f.cy, opacity: 0.55 }, shape: { type: 'rect', w: width, h: height, r: 0 }, fill: { color: '#B07A3C' }, blend: 'color' },
    flying(f, 'dust', 'specks', 'Specks', { colors: ['#FFFFFF', '#1A120A'], count: 14, life: 0.3, size: 10, speed: 0, wander: 0, twinkle: false })]);
}

/** Fine threads across the frame that open, turn over and close with how loud it is. */
function voiceWave({ width, height, c1, c2, place, size }) {
  const f = frame(width, height); const N = 6; const M = 7;
  const cy = Math.round(height * { top: 0.24, middle: 0.5, bottom: 0.74 }[place]);
  const high = Math.round(height * { small: 0.1, medium: 0.19, big: 0.34 }[size]);
  const strand = (g) => `let d = ''; const W = width;
for (let j = 0; j < ${M}; j++) {
  const u = ((j * ${N} + ${g}) / ${N * M - 1}) * 2 - 1;
  for (let i = 0; i <= 68; i++) {
    const s = (i / 68) * 2 - 1, r = abs(s), a = 0.05 + loud(time - r * 0.24);
    const y = ${cy} + exp(-r * r * 2.1) * (a * ${high} * (sin(s * 4.4 - time * 5.2 + u * 1.2) * 0.62 + sin(s * 9.4 + time * 3.3 - u * 2) * 0.38) + u * ${Math.round(high * 0.85)} * (0.16 + a * 0.85) * cos(s * 3 + time * 0.8 + u * 0.35));
    d += (i ? 'L' : 'M') + (W * (s + 1) / 2).toFixed(1) + ',' + y.toFixed(1);
  }
}
({ type: 'svg', d })`;
  return scene(f, Array.from({ length: N }, (_, g) => ({ id: `threads-${g + 1}`, name: `Threads ${g + 1}`, kind: 'shape', transform: { x: 0, y: 0, opacity: Math.round((1 - g * 0.13) * 100) / 100 }, shape: { type: 'svg', d: `M0,${cy} L${width},${cy}` },
    stroke: { color: g % 2 ? c2 : c1, width: Math.max(1, Math.round(f.u * 0.02) / 10) }, code: { shape: strand(g) } })));
}

const party = [C('c1', 'First colour', '#FF4D6D'), C('c2', 'Second colour', '#FFC93C'), C('c3', 'Third colour', '#4DD0E1')];
export const EFFECT_SCENES = {
  confettiPop: { label: 'Confetti', description: 'A pop of confetti.', duration: 4, build: only('confetti', 'Confetti'), fields: party },
  celebrate: { label: 'Celebrate', description: 'Your words pop up as confetti shoots in from both corners.', duration: 4, build: celebrate, fields: [T('word', 'The words', 'You did it!'), white, ...party] },
  fireworks: { label: 'Fireworks', description: 'One burst after another.', duration: 6, build: only('fireworks', 'Fireworks'), fields: party },
  snowfall: { label: 'Snow', description: 'Soft snow falling over your video.', duration: 8, build: only('snow', 'Snow'), fields: [C('c1', 'Colour', '#FFFFFF')] },
  goldDust: { label: 'Gold dust', description: 'Little lights drifting and twinkling.', duration: 8, build: only('dust', 'Gold dust'), fields: [C('c1', 'First colour', '#FFD166'), C('c2', 'Second colour', '#FFF3C4')] },
  voiceWave: { label: 'Voice wave', description: 'Silky lines that swell with the voice.', duration: 6, build: voiceWave, usesCode: true, listens: true,
    fields: [C('c1', 'First colour', '#FFFFFF'), C('c2', 'Second colour', '#A3AFC0'), { key: 'size', label: 'Size', type: 'choice', value: 'medium', options: [['small', 'Small'], ['medium', 'Medium'], ['big', 'Big']] }, { key: 'place', label: 'Where', type: 'choice', value: 'middle', options: [['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']] }] },
  heartsUp: { label: 'Hearts', description: 'Hearts float up the screen.', duration: 6, build: only('hearts', 'Hearts'), fields: [C('c1', 'First colour', '#FF4D6D'), C('c2', 'Second colour', '#FF8FA3')] },
  burstWord: { label: 'Burst apart', description: 'Your words land, then blow into pieces in a shower of sparks.', duration: 3.8, build: burstWord, fields: [T('word', 'The words', 'BOOM'), white, C('c1', 'Spark colour', '#FFC93C'), C('c2', 'Second spark colour', '#FF8A1E')] },
  dustWord: { label: 'Made of dust', description: 'Your words form out of dust, then blow away.', duration: 5, build: dustWord, fields: [T('word', 'The words', 'Remember this'), white, C('c1', 'Dust colour', '#FFD166')] },
  neonSign: { label: 'Neon sign', description: 'Your words flicker on like a neon sign.', duration: 5, build: neonSign, fields: [T('word', 'The words', 'Open late'), C('neon', 'Neon colour', '#FF2FD0')] },
  glitchTitle: { label: 'Glitch title', description: 'Your words break in and out like a bad signal.', duration: 4, build: glitchTitle, fields: [T('word', 'The words', 'NO SIGNAL'), white] },
  burnWord: { label: 'Burn', description: 'Your words burn in, then burn away among embers.', duration: 4.5, build: burnWord, fields: [T('word', 'The words', 'ON FIRE'), white, C('c1', 'Fire colour', '#FF6A1E')] },
  sticker: { label: 'Sticker', description: 'Words, a logo or a cut-out picture with a thick sticker edge, popping in and wobbling.', duration: 4, build: sticker,
    fields: [T('word', 'The words', 'NEW!'), { key: 'picture', label: 'Or a picture instead', type: 'picture', value: '', hint: 'A picture with a see-through background gets an edge all the way round its shape.' }, C('color', 'Text colour', '#FF4D6D'), C('edge', 'Edge colour', '#FFFFFF')] },
  oldFilm: { label: 'Old film', description: 'Your video with grain, warm old colour and specks of dust.', duration: 6, build: oldFilm, fields: [], showsVideo: true }
};
