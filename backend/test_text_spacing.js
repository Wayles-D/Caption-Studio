/**
 * LETTER SPACING AND LINES ON MOTION TEXT (V2.9.73) — rendered for real on the
 * export's canvas (@napi-rs/canvas) and measured in pixels: spacing widens the
 * words and can be animated, typed line breaks make lines whose distance is the
 * line height, a single line with no spacing draws exactly as before, and
 * letters coming in one by one land where the whole text is drawn.
 */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { registerBackendCanvasFonts } from './utils/graphicsFontLoader.js';
import { normalizeScene, drawMotionScene } from '../shared/motionStudio/index.js';
import { setValue, toggleKey, valueAt, findNode, nodeFrame } from '../shared/motionStudio/edit.js';

if (typeof globalThis.Path2D !== 'function') globalThis.Path2D = Path2D;
registerBackendCanvasFonts();
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
console.log('--- Text spacing and lines ---');

const W = 900; const H = 600;
const scene = (text, extra = {}) => normalizeScene({
  width: W, height: H,
  nodes: [{ id: 'txt', kind: 'text', transform: { x: W / 2, y: H / 2 }, text: { content: 'SPACE', font: 'Poppins', size: 100, weight: 800, color: '#FFFFFF', ...text }, ...extra }]
});
function render(s, time = 0) {
  const c = createCanvas(W, H); const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  drawMotionScene(ctx, s, { width: W, height: H, time });
  return ctx.getImageData(0, 0, W, H).data;
}
const litAt = (px, x, y) => px[(y * W + x) * 4] > 128;
/** The lit span [first, last] of columns, or of rows. */
function span(px, axis) {
  let lo = Infinity; let hi = -Infinity;
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (litAt(px, x, y)) { const v = axis === 'x' ? x : y; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return [lo, hi];
}
/** Rows with anything lit, grouped into bands: [[top, bottom], ...]. */
function rowBands(px) {
  const bands = []; let open = null;
  for (let y = 0; y < H; y += 1) {
    let any = false; for (let x = 0; x < W && !any; x += 1) any = litAt(px, x, y);
    if (any && !open) open = [y, y]; else if (any) open[1] = y; else if (open) { bands.push(open); open = null; }
  }
  if (open) bands.push(open);
  return bands;
}
const same = (a, b) => { for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false; return true; };

// 1. Nothing changes for text without spacing or lines.
{
  const plain = render(scene({}));
  ok(same(plain, render(scene({ tracking: 0, lineHeight: 1.2 }))), 'no spacing, one line: the same pixels as before');
}

// 2. Letter spacing widens the words by the spacing between each letter, centred where they were.
{
  const [l0, r0] = span(render(scene({})), 'x');
  const [l1, r1] = span(render(scene({ tracking: 0.2 })), 'x');
  const grew = (r1 - l1) - (r0 - l0);
  ok(Math.abs(grew - 4 * 0.2 * 100) <= 3, `four gaps of 20 px each: ${grew}px wider`);
  ok(Math.abs((l1 + r1) / 2 - (l0 + r0) / 2) <= 2, 'still centred on its place');
  const [ln, rn] = span(render(scene({ tracking: -0.05 })), 'x');
  ok(rn - ln < r0 - l0, 'negative spacing tightens the letters');
  const [la, ra] = span(render(scene({ tracking: 0.2, align: 'left' })), 'x');
  ok(Math.abs(la - W / 2) <= 12, `left aligned: it starts at its place (${la - W / 2}px)`);
  ok(ra - la === r1 - l1, 'the same width whichever way it is aligned');
}

// 3. Letter spacing can be keyed: it widens over time.
{
  let s = scene({});
  s = toggleKey(s, 'txt', 'text.tracking', 0);
  s = toggleKey(s, 'txt', 'text.tracking', 1);
  s = setValue(s, 'txt', 'text.tracking', 0.5, 1);
  ok(valueAt(findNode(s, 'txt'), 'text.tracking', 0) === 0, 'a key at 0 starts from no spacing');
  const w = (t) => { const [l, r] = span(render(s, t), 'x'); return r - l; };
  ok(w(0) < w(0.5) && w(0.5) < w(1), `it spreads out: ${w(0)} → ${w(0.5)} → ${w(1)} px`);
}

// 4. Typed line breaks make lines, the line height apart, centred on the one line's place.
{
  const one = rowBands(render(scene({ content: 'TOP' })));
  const two = rowBands(render(scene({ content: 'TOP\nTOP' })));
  ok(two.length === 2, `two lines drawn (${two.length} bands)`);
  const gap = two[1][0] - two[0][0];
  ok(Math.abs(gap - 120) <= 2, `120% line height: lines ${gap}px apart`);
  const tall = rowBands(render(scene({ content: 'TOP\nTOP', lineHeight: 2 })));
  ok(Math.abs((tall[1][0] - tall[0][0]) - 200) <= 2, 'line height 200%: 200px apart');
  const mid1 = (one[0][0] + one[0][1]) / 2; const mid2 = (two[0][0] + two[1][1]) / 2;
  ok(Math.abs(mid1 - mid2) <= 3, 'the block is centred on where the one line sat');
  const wide = span(render(scene({ content: 'A\nWIDE LINE' })), 'x');
  const alone = span(render(scene({ content: 'WIDE LINE' })), 'x');
  ok(Math.abs(wide[0] - alone[0]) <= 1 && Math.abs(wide[1] - alone[1]) <= 1, 'each line is centred on its own');
}

// 5. Letters coming in one by one land where the whole text is drawn, spacing and lines included.
{
  const text = { content: 'AB\nCD', tracking: 0.3 };
  const whole = render(scene(text));
  const settled = render(scene(text, { textAnim: { in: { style: 'fade', by: 'letter', start: 0, gap: 0.01, each: 0.05 } } }), 0.5);
  // A fade still running is drawn piece by piece: compare at a moment it is still moving.
  const moving = render(scene(text, { textAnim: { in: { style: 'type', by: 'word', start: 0, gap: 0.5 } } }), 0.1);
  const bands = rowBands(whole);
  ok(same(whole, settled), 'settled: exactly the whole text');
  let firstLineSame = true; let secondLineEmpty = true;
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    const inFirst = y >= bands[0][0] && y <= bands[0][1];
    if (inFirst && litAt(whole, x, y) !== litAt(moving, x, y)) firstLineSame = false;
    if (y >= bands[1][0] && litAt(moving, x, y)) secondLineEmpty = false;
  }
  ok(firstLineSame, 'the first word, spaced out, sits exactly where the whole text draws it');
  ok(secondLineEmpty, 'the second line has not come in yet');
}

// 6. The selection box follows the lines and the spacing.
{
  const h1 = nodeFrame(scene({ content: 'TOP' }), 'txt', 0);
  const h2 = nodeFrame(scene({ content: 'TOP\nTOP' }), 'txt', 0);
  const height = (f) => Math.max(...f.corners.map((c) => c[1])) - Math.min(...f.corners.map((c) => c[1]));
  const width = (f) => Math.max(...f.corners.map((c) => c[0])) - Math.min(...f.corners.map((c) => c[0]));
  ok(height(h2) > height(h1) + 100, 'two lines: a taller box');
  ok(width(nodeFrame(scene({ tracking: 0.5 }), 'txt', 0)) > width(nodeFrame(scene({}), 'txt', 0)) + 150, 'spaced out: a wider box');
}

console.log(`All ${checks} text spacing checks passed.`);
