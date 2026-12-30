/**
 * MOTION STUDIO (V2.10) — the scene engine, rendered for real on the export's
 * canvas (@napi-rs/canvas) and measured in pixels, through its two acceptance
 * scenes:
 *   1. a caption's full stop grows into a ball that drops and rolls away;
 *   2. a shape appears, the video fills it, and it grows to fill the screen.
 * Plus the pieces: morphing, parenting, follow-path, rolling, trim paths,
 * masks and track mattes, letters as outlines, determinism.
 *
 * Set MS_FRAMES=<folder> to also write the frames as PNGs to look at.
 */
import assert from 'assert';
import { motionTextFont, motionCanvasFont, fontHasItalic } from '../shared/motionStudio/textFont.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import {
  normalizeScene, evaluateScene, drawMotionScene, keys, createGlyphSource, fullStopToBall, shapeReveal, pointAlong, morphPath, pathData, boundsOfD
} from '../shared/motionStudio/index.js';

if (typeof globalThis.Path2D !== 'function') globalThis.Path2D = Path2D;
const here = path.dirname(fileURLToPath(import.meta.url));
const FRAMES = process.env.MS_FRAMES || '';
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
console.log('--- Motion Studio engine ---');

const W = 540; const H = 960;
const glyphs = createGlyphSource((file) => {
  const b = fs.readFileSync(path.join(here, 'fonts', file));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
});
glyphs.readySync('Poppins', 800);

// A stand-in "video": left half red, right half blue, with a moving white bar (so it plays).
function videoFrame(t) {
  const c = createCanvas(320, 568); const x = c.getContext('2d');
  x.fillStyle = '#D81B1B'; x.fillRect(0, 0, 160, 568);
  x.fillStyle = '#1B4FD8'; x.fillRect(160, 0, 160, 568);
  x.fillStyle = '#FFFFFF'; x.fillRect(((t * 100) % 300), 0, 20, 568);
  return { image: c, width: 320, height: 568 };
}
const sources = { glyph: glyphs.glyph, media: (source, t) => (source === 'video' ? videoFrame(t) : null) };

function render(scene, t) {
  const c = createCanvas(W, H); const x = c.getContext('2d');
  drawMotionScene(x, scene, { width: W, height: H, time: t, sources });
  return c;
}
// Frames are saved over a dark backdrop (white text would vanish on a viewer's white).
function save(c, name) {
  if (!FRAMES) return;
  fs.mkdirSync(FRAMES, { recursive: true });
  const out = createCanvas(W, H); const x = out.getContext('2d');
  x.fillStyle = '#20232B'; x.fillRect(0, 0, W, H); x.drawImage(c, 0, 0);
  fs.writeFileSync(path.join(FRAMES, `${name}.png`), out.toBuffer('image/png'));
}
/** Pixels matching a test, with their centroid and bounds. */
function blob(c, test) {
  const d = c.getContext('2d').getImageData(0, 0, W, H).data;
  let n = 0; let sx = 0; let sy = 0; let x0 = W; let x1 = -1; let y0 = H; let y1 = -1;
  for (let i = 0; i < W * H; i++) {
    const p = i * 4;
    if (!test(d[p], d[p + 1], d[p + 2], d[p + 3])) continue;
    const x = i % W; const y = (i / W) | 0;
    n++; sx += x; sy += y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return { n, cx: n ? sx / n : NaN, cy: n ? sy / n : NaN, w: x1 - x0 + 1, h: y1 - y0 + 1, x0, x1, y0, y1 };
}
const isBall = (r, g, b, a) => a > 200 && r > 200 && g < 120 && b > 70 && b < 150; // #FF4D6D
const isStripe = (r, g, b, a) => a > 200 && r > 90 && r < 150 && g < 40 && b > 30 && b < 70; // #7A1030
const isWhite = (r, g, b, a) => a > 200 && r > 230 && g > 230 && b > 230;
const isRed = (r, g, b, a) => a > 200 && r > 180 && g < 60 && b < 60;
const isBlue = (r, g, b, a) => a > 200 && b > 180 && r < 60;

// 1. Letters as outlines: the real full stop of the font.
{
  const dot = glyphs.glyph('.', 'Poppins', 96, 800);
  ok(dot && dot.d.startsWith('M') && dot.w > 5 && dot.w < 40 && Math.abs(dot.w - dot.h) < 6, `the full stop is a small, roughly round outline (${dot?.w?.toFixed(1)} × ${dot?.h?.toFixed(1)})`);
  ok(dot.cy < 0 && dot.cy > -30, 'it sits just above the baseline');
  ok(glyphs.advance('Hello', 'Poppins', 96, 800) > 200, 'text widths come from the font');
}
console.log('  letters as outlines from the real font');

// 2. The full stop becomes a ball, drops and rolls away.
{
  const scene = normalizeScene(fullStopToBall({ width: 1080, height: 1920, text: 'That is the whole idea.', glyphs }));
  const k = W / 1080;
  const f05 = render(scene, 0.6); save(f05, 'ball-0.6');
  const dotAt = blob(f05, isWhite);
  ok(dotAt.n > 2000, 'the caption is written');
  const atStart = blob(f05, isBall);
  ok(atStart.n === 0, 'no ball yet: the full stop is still white');
  const f16 = render(scene, 1.6); save(f16, 'ball-1.6');
  const grown = blob(f16, isBall);
  const fitted = scene.nodes.find((nd) => nd.id === 'words').text.size;
  ok(glyphs.advance('That is the whole idea.', 'Poppins', fitted, 800) <= 1080 * 0.86 + 1, `the line is fitted to the screen (${fitted}px)`);
  const r = (fitted * 1.6 * k) / 2;
  ok(grown.n > Math.PI * r * r * 0.75, `the full stop has grown into a ball (${grown.n} px, a circle of r=${r.toFixed(1)} is ${(Math.PI * r * r).toFixed(0)})`);
  ok(Math.abs(grown.w - grown.h) < 6, `and it is round (${grown.w} × ${grown.h})`);
  const f30 = render(scene, 3.0); save(f30, 'ball-3.0');
  const f36 = render(scene, 3.6); save(f36, 'ball-3.6');
  const b30 = blob(f30, (...p) => isBall(...p) || isStripe(...p));
  const b36 = blob(f36, (...p) => isBall(...p) || isStripe(...p));
  ok(b30.cy > grown.cy + 100 * k, `it has dropped to the floor (${grown.cy.toFixed(0)} → ${b30.cy.toFixed(0)})`);
  ok(b36.cx > b30.cx + 20, `and rolls to the right (${b30.cx.toFixed(0)} → ${b36.cx.toFixed(0)})`);
  ok(Math.abs(b36.cy - b30.cy) < 6, 'along the floor');
  // Rolling: the stripe turns by distance ÷ radius.
  const angle = (c, ball) => {
    const d = c.getContext('2d').getImageData(0, 0, W, H).data;
    let sxx = 0; let syy = 0; let sxy = 0; let n = 0;
    for (let i = 0; i < W * H; i++) { const p = i * 4; if (!isStripe(d[p], d[p + 1], d[p + 2], d[p + 3])) continue; const x = (i % W) - ball.cx; const y = ((i / W) | 0) - ball.cy; sxx += x * x; syy += y * y; sxy += x * y; n++; }
    return n ? (0.5 * Math.atan2(2 * sxy, sxx - syy) * 180) / Math.PI : NaN;
  };
  const a30 = angle(f30, b30); const a36 = angle(f36, b36);
  const travelled = (b36.cx - b30.cx) / k;
  const expectTurn = ((travelled / (fitted * 1.6 / 2)) * 180 / Math.PI) % 180;
  const turned = ((a36 - a30) % 180 + 180) % 180;
  ok(Number.isFinite(a30) && Number.isFinite(a36) && Math.abs(turned - ((expectTurn % 180) + 180) % 180) < 14, `it rolls: the stripe turned ${turned.toFixed(0)}° (distance ÷ radius says ${((expectTurn % 180 + 180) % 180).toFixed(0)}°)`);
  const end = blob(render(scene, 4.5), (...p) => isBall(...p) || isStripe(...p));
  ok(end.n === 0 || end.x0 > W - 40, 'and is gone off the right edge at the end');
}
console.log('  the full stop grows into a ball, drops and rolls away');

// 3. A shape appears, the video fills it, and it grows to fill the screen.
{
  // Measured without the backdrop (null), so 'inside the shape' is what is opaque.
  const scene = normalizeScene(shapeReveal({ width: 1080, height: 1920, backdrop: null }));
  const f03 = render(scene, 0.3); save(f03, 'reveal-0.3');
  const small = blob(f03, isWhite);
  ok(small.n > 200 && small.w < W * 0.4, `a small shape appears (${small.w}px wide)`);
  const f15 = render(scene, 1.5); save(f15, 'reveal-1.5');
  const red = blob(f15, isRed); const blue = blob(f15, isBlue);
  const inside = blob(f15, (r, g, b, a) => a > 200);
  ok(red.n > 500 && blue.n > 500, 'the video fills the shape');
  ok(inside.w < W * 0.45 && inside.h < H * 0.3, `only inside the shape (${inside.w} × ${inside.h})`);
  const f40 = render(scene, 4.0); save(f40, 'reveal-4.0');
  const all = blob(f40, (r, g, b, a) => a > 250);
  ok(all.n > W * H * 0.995, `then it covers the whole screen (${((all.n / (W * H)) * 100).toFixed(1)}%)`);
  const p1 = blob(render(scene, 3.6), isWhite); const p2 = blob(render(scene, 3.9), isWhite);
  ok(p1.cx !== p2.cx, 'and the video keeps playing (its bar moves)');
  // The video does not turn with the window (a track matte, not a child).
  const tilted = render(scene, 2.6);
  const redT = blob(tilted, isRed); const blueT = blob(tilted, isBlue);
  ok(redT.n > 0 && blueT.n > 0 && redT.x1 <= W / 2 + 2 && blueT.x0 >= W / 2 - 2, 'the window turns; the video behind it stays upright');
  // With its backdrop (the default), the window opens in a dark screen, not over the video.
  const dark = render(normalizeScene(shapeReveal({ width: 1080, height: 1920 })), 1.5);
  const backdrop = blob(dark, (r, g, b, a) => a > 250 && r < 20 && g < 20 && b < 25);
  ok(backdrop.n > W * H * 0.8, `by default it opens in a dark screen (${((backdrop.n / (W * H)) * 100).toFixed(0)}%)`);
}
console.log('  a shape fills with the video and grows to fill the screen');

// 4. The pieces.
{
  // Morphing: half way between a circle and a star is neither.
  const half = morphPath(pathData({ type: 'ellipse', w: 100, h: 100 }), pathData({ type: 'star', points: 5, w: 100, h: 100 }), 0.5);
  ok(half.startsWith('M') && half !== pathData({ type: 'ellipse', w: 100, h: 100 }), 'circle → star morphs');
  // Parenting: a child moves with its parent.
  const s = normalizeScene({ width: 100, height: 100, nodes: [
    { id: 'p', kind: 'group', transform: { x: 50, y: 50, rotation: 90 } },
    { id: 'c', kind: 'shape', parent: 'p', transform: { x: 20 }, shape: { type: 'ellipse', w: 4, h: 4 }, fill: { color: '#fff' } }
  ] });
  const c = evaluateScene(s, 0).resolved.get('c');
  ok(Math.abs(c.world[4] - 50) < 1e-6 && Math.abs(c.world[5] - 70) < 1e-6, 'a child turns with its parent (20 right → 20 down)');
  // Fades: a group's fade reaches parts inside a mask inside it; a shape's own opacity is not passed on.
  const fade = normalizeScene({ width: 100, height: 100, nodes: [
    { id: 'phone', kind: 'group', transform: { opacity: 0.25 } },
    { id: 'screen', kind: 'shape', parent: 'phone', mask: true, transform: { opacity: 0.5 }, shape: { type: 'rect', w: 50, h: 80 }, fill: { color: '#111' } },
    { id: 'feed', kind: 'group', parent: 'screen', transform: { opacity: 0.8 } },
    { id: 'card', kind: 'shape', parent: 'feed', shape: { type: 'rect', w: 40, h: 20 }, fill: { color: '#fff' } }
  ] });
  const fr = evaluateScene(fade, 0).resolved;
  ok(Math.abs(fr.get('screen').opacity - 0.125) < 1e-9, 'a mask fades with its group (0.5 × 0.25)');
  ok(Math.abs(fr.get('feed').opacity - 0.2) < 1e-9 && Math.abs(fr.get('card').opacity - 0.2) < 1e-9, "parts inside a mask fade with the group above it, not with the mask's own opacity");
  // Follow a path with orient.
  const f = normalizeScene({ width: 200, height: 200, nodes: [
    { id: 'path', kind: 'shape', visible: false, shape: { type: 'line', x1: 0, y1: 0, x2: 0, y2: 100 } },
    { id: 'car', kind: 'shape', shape: { type: 'rect', w: 10, h: 4 }, follow: { target: 'path', progress: 0.5, orient: true } }
  ] });
  const car = evaluateScene(f, 0).resolved.get('car');
  ok(Math.abs(car.world[5] - 50) < 1e-6 && Math.abs(Math.atan2(car.world[1], car.world[0]) * 180 / Math.PI - 90) < 1e-6, 'it rides half way down the path, turned to face along it');
  ok(Math.abs(pointAlong('M0,0L300,400', 1).length - 500) < 1e-6, 'paths are measured');
  // Trim paths: a stroke drawn on.
  const trim = (end) => blob((() => {
    const cv = createCanvas(W, H); drawMotionScene(cv.getContext('2d'), normalizeScene({ width: W, height: H, nodes: [
      { id: 'l', kind: 'shape', shape: { type: 'line', x1: 20, y1: 100, x2: 520, y2: 100 }, stroke: { color: '#FFFFFF', width: 10, trimEnd: end, cap: 'butt' } }
    ] }), { width: W, height: H, time: 0, sources }); return cv;
  })(), isWhite).w;
  ok(Math.abs(trim(0.5) - 250) < 4 && Math.abs(trim(1) - 500) < 4, `trim paths draw part of a stroke (${trim(0.5)} of ${trim(1)} px)`);
  // A mask clips its children.
  const masked = blob((() => { const cv = createCanvas(W, H); drawMotionScene(cv.getContext('2d'), normalizeScene({ width: W, height: H, nodes: [
    { id: 'm', kind: 'shape', mask: true, transform: { x: W / 2, y: H / 2 }, shape: { type: 'ellipse', w: 100, h: 100 } },
    { id: 'v', kind: 'media', parent: 'm', media: { source: 'video', w: W, h: H } }
  ] }), { width: W, height: H, time: 0, sources }); return cv; })(), (r, g, b, a) => a > 200);
  ok(masked.w <= 102 && masked.h <= 102 && masked.n > 7000, `a mask shows its children only inside it (${masked.w} × ${masked.h})`);
  // Keyframes with any curve, including springs that overshoot.
  const sp = normalizeScene({ width: 10, height: 10, nodes: [{ id: 'a', kind: 'group', transform: { x: keys([[0, 0], [1, 100, 'spring(0.6)']]) } }] });
  const xs = Array.from({ length: 21 }, (_, i) => evaluateScene(sp, i / 20).resolved.get('a').world[4]);
  ok(Math.max(...xs) > 100.5 && Math.abs(xs[20] - 100) < 1e-9, 'a springy key overshoots and lands');
  // Bad data is made safe: unknown kinds dropped, missing/looping parents cleared.
  const bad = normalizeScene({ nodes: [{ id: 'x', kind: 'laser' }, { id: 'a', kind: 'group', parent: 'b' }, { id: 'b', kind: 'group', parent: 'a' }, null] });
  ok(bad.nodes.length === 2 && bad.nodes.every((nd) => nd.parent === null || nd.parent === 'a') && bad.nodes[0].parent === null, 'bad scenes are made safe');
}
console.log('  morph, parenting, follow-path, trim, mask, springs, safe data');

// 5. Determinism: the same frame twice is the same pixels.
{
  const scene = normalizeScene(fullStopToBall({ width: 1080, height: 1920, glyphs }));
  const a = render(scene, 2.37).getContext('2d').getImageData(0, 0, W, H).data;
  const b = render(scene, 2.37).getContext('2d').getImageData(0, 0, W, H).data;
  let same = true; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { same = false; break; }
  ok(same, 'the same moment draws the same pixels');
}

// Fonts on text parts: chosen by name (with italic) or, in older scenes, by the family as written.
{
  console.log('  a text part\'s font resolves to the same face everywhere');
  ok(motionTextFont({ font: 'Druk Bold Trial' }).family === 'Druk Bold Trial' && motionTextFont({ font: 'Druk Bold Trial' }).displayName === 'Druk Wide', 'an older scene keeps its family as written');
  const it = motionTextFont({ font: 'PP Editorial New', italic: true, weight: 700 });
  ok(it.family === 'PP Editorial New' && it.italic && it.face === 'italic', 'chosen italic: the italic face');
  ok(motionTextFont({ font: 'PP Editorial New', italic: false, weight: 700 }).family === 'PP Editorial New Ultrabold', 'chosen upright: its bold face');
  ok(motionTextFont({ font: 'Anton', italic: false, weight: 700 }).family === 'Anton', 'a one-face font: its regular face');
  ok(motionCanvasFont({ font: 'PP Editorial New', italic: true, weight: 700 }, 50).startsWith('italic 700 50px "PP Editorial New"'), 'the canvas font asks for italic');
  ok(fontHasItalic('PP Editorial New') && !fontHasItalic('Anton'), 'italic offered only where there is one');
}

{
  console.log('  a rounded rectangle is measured as it is, not as a square (V2.9.82)');
  const size = (spec) => { const b = boundsOfD(pathData(spec)); return [Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h)].join(); };
  ok(size({ type: 'rect', w: 654, h: 1416, r: 72 }) === '-327,-708,654,1416', 'a tall rounded rectangle keeps its width');
  ok(size({ type: 'rect', w: 1440, h: 898, r: 20 }) === '-720,-449,1440,898', 'a wide one keeps its height');
  ok(size({ type: 'rect', w: 300, h: 900 }) === '-150,-450,300,900', 'square corners as before');
  ok(size({ type: 'ellipse', w: 200, h: 80 }) === '-100,-40,200,80', 'an ellipse as before');
}

// A line with no length, drawn on bit by bit (V2.9.115): it draws nothing. The
// export's canvas throws on a dash of nothing, which stopped the whole export.
{
  const c = createCanvas(108, 192);
  const blank = { width: 1080, height: 1920, nodes: [{ id: 'dot', kind: 'shape', shape: { type: 'svg', d: 'M0,0' }, stroke: { color: '#ffffff', width: 9, trimStart: 0, trimEnd: 0.5 } }] };
  let error = null;
  try { drawMotionScene(c.getContext('2d'), blank, { width: 108, height: 192, time: 0 }); } catch (e) { error = e; }
  ok(!error, `a line with no length does not stop the export (${error?.message || 'fine'})`);
}

console.log(`\n✓ Motion Studio: ${checks} checks passed${FRAMES ? ` (frames in ${FRAMES})` : ''}`);
