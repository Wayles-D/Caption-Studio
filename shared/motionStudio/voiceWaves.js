/**
 * THINGS THAT MOVE WITH THE VOICE (V2.9.114; fourteen styles and moved by hand in
 * V2.9.132) — each is a few shapes whose code asks loud(). All sit round one
 * point, inside waveBox(), which is also what they are held by on the video.
 */
export const WAVE_STYLES = [
  ['threads', 'Silky lines', 'Fine threads that swell with the voice.'],
  ['pulse', 'Pulse', 'A soft light that goes in and out with every syllable.'],
  ['dots', 'Circle of dots', 'Rings of little dots pushed outwards by the voice.'],
  ['ball', 'Dotted ball', 'A turning ball made of dots that grows as you speak.'],
  ['circleBars', 'Circle of bars', 'Bars round a circle, longer when you are louder.'],
  ['blob', 'Blob', 'A liquid shape that wobbles with the voice.'],
  ['ripples', 'Ripples', 'Every word sends a ring out, like a stone in water.'],
  ['bars', 'Bars', 'A row of round bars, like a voice note.'],
  ['lights', 'Rows of dots', 'Columns of dots that light up with the voice.'],
  ['line', 'One line', 'A single line that shakes while you speak and rests when you stop.'],
  ['rings', 'Wavy rings', 'Thin rings that lie together in silence and pull apart as you speak.'],
  ['swirl', 'Swirl', 'A slow spiral of dots that opens out with the voice.'],
  ['wide', 'Full width bars', 'Bars standing side by side across the whole frame.'],
  ['three', 'Three dots', 'Three dots that jump one after the other as you speak.']
];
const ROUND = new Set(['pulse', 'dots', 'ball', 'circleBars', 'blob', 'ripples', 'rings', 'swirl']);
const WIDE = new Set(['threads', 'wide']);
const PLACES = { top: 0.24, middle: 0.5, bottom: 0.74 };

/** How far it reaches from its middle, in scene pixels: across and up. */
function reach({ width, height, style, size }) {
  const k = { small: 0.6, medium: 1, big: 1.55 }[size];
  const u = Math.min(width, height);
  if (style === 'threads') return { x: width / 2, y: Math.round(height * { small: 0.1, medium: 0.19, big: 0.34 }[size]) };
  if (style === 'wide') return { x: width / 2, y: Math.round(height * 0.075 * k) };
  if (ROUND.has(style)) return { x: Math.round(u * 0.27 * k), y: Math.round(u * 0.27 * k) };
  return { x: Math.round(u * 0.29 * k), y: Math.round(u * 0.29 * k * { bars: 0.42, lights: 0.46, line: 0.36, three: 0.5 }[style]) };
}
/** The still box round it: { x, y, w, h }. */
export function waveBox(p) {
  const r = reach(p); const cy = p.height * PLACES[p.place];
  // These run the width of the frame: held a little inside it, so the corners can be taken hold of.
  const x = WIDE.has(p.style) ? r.x * 0.94 : r.x;
  return { x: p.width / 2 - x, y: cy - r.y, w: x * 2, h: r.y * 2 };
}

// Shared by the code below. soft(t): how loud, without the jitter. dot(): a little disc.
const HELP = `function soft(t) { return (loud(t) + loud(t - 0.05) + loud(t - 0.1)) / 3; }
function dot(x, y, r) { r = max(0.2, r); return 'M' + (x - r).toFixed(1) + ',' + y.toFixed(1) + 'a' + r.toFixed(1) + ',' + r.toFixed(1) + ' 0 1 0 ' + (2 * r).toFixed(1) + ',0a' + r.toFixed(1) + ',' + r.toFixed(1) + ' 0 1 0 ' + (-2 * r).toFixed(1) + ',0Z'; }
function bar(x, y0, y1) { return 'M' + x.toFixed(1) + ',' + y0.toFixed(1) + 'L' + x.toFixed(1) + ',' + y1.toFixed(1); }
let d = '';
`;
const drawn = (body) => `${HELP}${body}\n({ type: 'svg', d })`;

export function voiceWave(p) {
  const { width, height, c1, c2, place, style = 'threads' } = p;
  const cx = width / 2; const cy = Math.round(height * PLACES[place]);
  const { x: X, y: R } = reach(p);
  const part = (id, name, more) => ({ id, name, kind: 'shape', transform: { x: cx, y: cy }, shape: { type: 'svg', d: 'M-1,0L1,0' }, ...more });
  const nodes = {
    // Fine threads across the frame that open, turn over and close with how loud it is.
    threads: () => {
      const N = 6; const M = 7;
      return Array.from({ length: N }, (_, g) => ({ id: `threads-${g + 1}`, name: `Threads ${g + 1}`, kind: 'shape', transform: { x: 0, y: 0, opacity: Math.round((1 - g * 0.13) * 100) / 100 }, shape: { type: 'svg', d: `M0,${cy} L${width},${cy}` },
        stroke: { color: g % 2 ? c2 : c1, width: Math.max(1, Math.round(Math.min(width, height) * 0.02) / 10) }, code: { shape: `let d = ''; const W = width;
for (let j = 0; j < ${M}; j++) {
  const u = ((j * ${N} + ${g}) / ${N * M - 1}) * 2 - 1;
  for (let i = 0; i <= 68; i++) {
    const s = (i / 68) * 2 - 1, r = abs(s), a = 0.05 + loud(time - r * 0.24);
    const y = ${cy} + exp(-r * r * 2.1) * (a * ${R} * (sin(s * 4.4 - time * 5.2 + u * 1.2) * 0.62 + sin(s * 9.4 + time * 3.3 - u * 2) * 0.38) + u * ${Math.round(R * 0.85)} * (0.16 + a * 0.85) * cos(s * 3 + time * 0.8 + u * 0.35));
    d += (i ? 'L' : 'M') + (W * (s + 1) / 2).toFixed(1) + ',' + y.toFixed(1);
  }
}
({ type: 'svg', d })` } }));
    },
    // Three discs, each a moment behind the one inside it.
    pulse: () => [[0.99, 0.16, 0.16, c2], [0.78, 0.34, 0.08, c2], [0.56, 1, 0, c1]].map(([size, opacity, late, color], i) => part(`pulse-${i + 1}`, ['Outer light', 'Inner light', 'Middle'][i], {
      transform: { x: cx, y: cy, opacity }, shape: { type: 'ellipse', w: Math.round(R * 2 * size), h: Math.round(R * 2 * size) }, fill: { color },
      code: { 'transform.scale': `0.48 + 0.52 * (loud(time - ${late}) * 0.6 + loud(time - ${late + 0.05}) * 0.4)` }
    })),
    dots: () => Array.from({ length: 4 }, (_, g) => part(`dots-${g + 1}`, `Ring ${g + 1}`, {
      transform: { x: cx, y: cy, opacity: 1 - g * 0.17 }, fill: { color: g % 2 ? c2 : c1 },
      code: { shape: drawn(`for (let i = 0; i < 44; i++) {
  const a = (i + ${(g % 2) / 2}) / 44 * TAU + time * ${g % 2 ? -0.12 : 0.12};
  const l = soft(time - ${g * 0.06}) * (0.55 + 0.45 * noise(i * 0.45 + ${g * 9}, time * 1.6));
  const r = ${R} * (0.5 + ${g} * (0.035 + 0.085 * l) + 0.16 * l);
  d += dot(cos(a) * r, sin(a) * r, ${R} * (0.021 - ${g * 0.003} + 0.016 * l));
}`) }
    })),
    // Dots spread evenly over a ball, turning: the far half behind and fainter.
    ball: () => [[-1, c2, 0.45], [1, c1, 1]].map(([side, color, opacity]) => part(side < 0 ? 'ball-back' : 'ball-front', side < 0 ? 'Far side' : 'Near side', {
      transform: { x: cx, y: cy, opacity }, fill: { color },
      code: { shape: drawn(`const big = 0.62 + 0.24 * soft(time), turn = time * 0.55;
for (let i = 0; i < 220; i++) {
  const y = 1 - (i + 0.5) / 110, k = sqrt(1 - y * y), a = i * 2.39996 + turn;
  const x = cos(a) * k, z = sin(a) * k;
  if (z * ${side} < 0) continue;
  const out = ${R} * (big + 0.13 * soft(time) * noise(i * 0.31, time * 2.2));
  d += dot(x * out, (y * 0.96 + z * 0.2) * out, ${R} * (0.013 + 0.012 * (z + 1) / 2 + 0.006 * soft(time)));
}`) }
    })),
    circleBars: () => [c1, c2].map((color, g) => part(`bars-${g + 1}`, `Bars ${g + 1}`, {
      stroke: { color, width: Math.max(2, Math.round(R * 0.032)) },
      code: { shape: drawn(`for (let i = ${g}; i < 72; i += 2) {
  const a = i / 72 * TAU - PI / 2, near = abs(i / 36 - 1);
  const l = loud(time - near * 0.14) * (0.45 + 0.55 * abs(noise(i * 0.7, time * 3.4)) * 1.6);
  const r0 = ${R} * 0.52, r1 = r0 + ${R} * (0.025 + 0.42 * min(1, l));
  d += 'M' + (cos(a) * r0).toFixed(1) + ',' + (sin(a) * r0).toFixed(1) + 'L' + (cos(a) * r1).toFixed(1) + ',' + (sin(a) * r1).toFixed(1);
}`) }
    })),
    blob: () => [[c2, 0.4, 1, 0.09, 17], [c1, 1, 0.8, 0, 3]].map(([color, opacity, size, late, seed], g) => part(`blob-${g + 1}`, g ? 'Blob' : 'Blob behind', {
      transform: { x: cx, y: cy, opacity }, fill: { color },
      code: { shape: drawn(`const l = soft(time - ${late}), pts = [], N = 40;
for (let i = 0; i < N; i++) {
  const a = i / N * TAU;
  const w = sin(a * 3 + time * 1.7 + ${seed}) * 0.5 + sin(a * 2 - time * 2.3) * 0.3 + sin(a * 5 + time * 3.1 + ${seed}) * 0.2;
  const r = ${R} * ${size} * (0.6 + 0.2 * l + w * (0.035 + 0.17 * l));
  pts.push([cos(a) * r, sin(a) * r]);
}
for (let i = 0; i < N; i++) {
  const p = pts[i], q = pts[(i + 1) % N], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  if (!i) { const o = pts[N - 1]; d = 'M' + ((o[0] + p[0]) / 2).toFixed(1) + ',' + ((o[1] + p[1]) / 2).toFixed(1); }
  d += 'Q' + p[0].toFixed(1) + ',' + p[1].toFixed(1) + ' ' + m[0].toFixed(1) + ',' + m[1].toFixed(1);
}
d += 'Z';`) }
    })),
    // Each ring carries how loud it was when it set out.
    ripples: () => [...Array.from({ length: 7 }, (_, g) => {
      const age = `((time * 0.62 + ${g / 7}) % 1)`;
      return part(`ring-${g + 1}`, `Ring ${g + 1}`, { shape: { type: 'ellipse', w: R * 2, h: R * 2 }, stroke: { color: g % 2 ? c2 : c1, width: Math.max(2, Math.round(R * 0.03)) },
        code: { 'transform.scale': `0.26 + 0.74 * ${age}`, 'transform.opacity': `min(1, (1 - ${age}) * 1.3) * min(1, 0.06 + 1.2 * loud(time - ${age} / 0.62))` } });
    }), part('middle', 'Middle', { shape: { type: 'ellipse', w: Math.round(R * 0.5), h: Math.round(R * 0.5) }, fill: { color: c1 }, code: { 'transform.scale': '0.7 + 0.5 * (loud(time) * 0.6 + loud(time - 0.05) * 0.4)' } })],
    bars: () => [c1, c2].map((color, g) => part(`bars-${g + 1}`, `Bars ${g + 1}`, {
      stroke: { color, width: Math.max(3, Math.round(X * 0.042)) },
      code: { shape: drawn(`for (let i = ${g - 14}; i <= 14; i += 2) {
  const r = abs(i) / 14, l = loud(time - r * 0.22) * (0.35 + 0.65 * abs(sin(i * 1.7 + time * 6.1) * 0.6 + sin(i * 0.9 - time * 4.3) * 0.5));
  const h = ${R} * (0.03 + 0.93 * min(1, l) * (1 - 0.55 * r * r));
  d += bar(i / 14 * ${Math.round(X * 0.96)}, -h, h);
}`) }
    })),
    lights: () => [[c2, 0.28, 'Resting dots', 0], [c1, 1, 'Lit dots', 1]].map(([color, opacity, name, lit]) => part(lit ? 'lit' : 'resting', name, {
      transform: { x: cx, y: cy, opacity }, fill: { color },
      code: { shape: drawn(`for (let i = -9; i <= 9; i++) {
  const r = abs(i) / 9, l = loud(time - r * 0.2) * (0.4 + 0.6 * abs(sin(i * 1.3 + time * 5.2) * 0.6 + sin(i * 0.7 - time * 3.9) * 0.5)) * (1 - 0.4 * r);
  for (let j = -4; j <= 4; j++) {
    const on = clamp(l * 5.6 - abs(j) + 0.35, 0, 1);
    ${lit ? `if (on > 0.02) d += dot(i / 9 * ${Math.round(X * 0.95)}, j / 4 * ${Math.round(R * 0.88)}, ${R} * 0.075 * on);` : `d += dot(i / 9 * ${Math.round(X * 0.95)}, j / 4 * ${Math.round(R * 0.88)}, ${R} * 0.042);`}
  }
}`) }
    })),
    line: () => [[c2, 0.45, 0.1], [c1, 1, 0]].map(([color, opacity, late], g) => part(`line-${g + 1}`, g ? 'Line' : 'Line behind', {
      transform: { x: cx, y: cy, opacity }, stroke: { color, width: Math.max(3, Math.round(X * (g ? 0.022 : 0.012))) },
      code: { shape: drawn(`for (let i = 0; i <= 90; i++) {
  const s = i / 45 - 1, r = abs(s), l = loud(time - r * 0.18 - ${late}), hold = pow(cos(s * PI / 2), 1.5);
  const y = ${R} * 0.95 * hold * l * (sin(s * 13 - time * 9 + ${g}) * 0.6 + sin(s * 23 + time * 7) * 0.4);
  d += (i ? 'L' : 'M') + (s * ${X}).toFixed(1) + ',' + y.toFixed(1);
}`) }
    })),
    rings: () => Array.from({ length: 6 }, (_, g) => part(`ring-${g + 1}`, `Ring ${g + 1}`, {
      transform: { x: cx, y: cy, opacity: Math.round((1 - g * 0.11) * 100) / 100 }, stroke: { color: g % 2 ? c2 : c1, width: Math.max(2, Math.round(R * 0.014)) },
      code: { shape: drawn(`const l = soft(time - ${(g * 0.045).toFixed(3)});
for (let i = 0; i < 96; i++) {
  const a = i / 96 * TAU, w = sin(a * 4 + time * 1.9 + ${g * 0.55}) * 0.6 + sin(a * 7 - time * 2.7 + ${g * 0.8}) * 0.4;
  const r = ${R} * (0.6 + 0.12 * l + w * (0.012 + 0.2 * l));
  d += (i ? 'L' : 'M') + (cos(a) * r).toFixed(1) + ',' + (sin(a) * r).toFixed(1);
}
d += 'Z';`) }
    })),
    swirl: () => [c1, c2].map((color, g) => part(`arms-${g + 1}`, `Arms ${g + 1}`, {
      fill: { color },
      code: { shape: drawn(`for (let arm = ${g}; arm < 6; arm += 2) for (let i = 0; i < 26; i++) {
  const k = i / 25, l = soft(time - k * 0.3), a = arm / 6 * TAU + k * 2.4 + time * 0.5;
  const r = ${R} * (0.1 + k * (0.52 + 0.32 * l));
  d += dot(cos(a) * r, sin(a) * r, ${R} * (0.034 - 0.02 * k) * (0.7 + 0.75 * l));
}`) }
    })),
    wide: () => [c1, c2].map((color, g) => part(`bars-${g + 1}`, `Bars ${g + 1}`, {
      stroke: { color, width: Math.max(3, Math.round(X * 0.026)) },
      code: { shape: drawn(`for (let i = ${g - 24}; i <= 24; i += 2) {
  const r = abs(i) / 24, l = loud(time - r * 0.26) * min(1, 0.3 + 0.75 * abs(sin(i * 1.9 + time * 5.3) * 0.6 + sin(i * 0.8 - time * 3.7) * 0.6));
  d += bar(i / 24.5 * ${X}, ${R} * 0.95, ${R} * (0.88 - 1.8 * l));
}`) }
    })),
    three: () => [0, 1, 2].map((i) => part(`dot-${i + 1}`, `Dot ${i + 1}`, {
      transform: { x: cx + (i - 1) * X * 0.62, y: cy }, shape: { type: 'ellipse', w: Math.round(X * 0.34), h: Math.round(X * 0.34) }, fill: { color: i % 2 ? c2 : c1 },
      code: { 'transform.y': `value - ${Math.round(R * 0.66)} * (loud(time - ${i * 0.1}) * 0.6 + loud(time - ${i * 0.1 + 0.05}) * 0.4) * abs(sin(time * 7.5 - ${i * 0.8}))`, 'transform.scale': `0.72 + 0.28 * loud(time - ${i * 0.1})` }
    }))
  };
  return { width, height, nodes: (nodes[style] || nodes.threads)() };
}
