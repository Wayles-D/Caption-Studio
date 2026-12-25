/**
 * THE TEXT ANIMATOR (V2.9.62) — letters or words of a Motion Studio text part
 * coming in and going out one after another, from one setting. Rendered for
 * real on the export's canvas (@napi-rs/canvas) and measured in pixels:
 * nothing shows before it starts, the first letter lands before the last,
 * every order and style works, the settled text is the same as text with no
 * animation, it leaves when it goes out, and the export samples it densely.
 */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { registerBackendCanvasFonts } from './utils/graphicsFontLoader.js';
import {
  normalizeScene, drawMotionScene, sceneMotionSpans,
  normalizeTextAnim, textUnits, unitDelays, unitStates, entryLength, TEXT_ANIM_STYLES
} from '../shared/motionStudio/index.js';

if (typeof globalThis.Path2D !== 'function') globalThis.Path2D = Path2D;
registerBackendCanvasFonts();
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
console.log('--- Text animator ---');

// 1. Cleaning: unknown values fall back, an empty animator is none, out pieces follow in's.
{
  const a = normalizeTextAnim({ in: { style: 'wobble', by: 'word', order: 'sideways', each: -3, gap: 99 }, out: { style: 'fade', by: 'letter' } });
  ok(a.in.style === 'rise' && a.in.by === 'word' && a.in.order === 'start', 'unknown style/order fall back');
  ok(a.in.each === 0.02 && a.in.gap === 5, 'times are held to sensible limits');
  ok(a.out.by === 'letter', 'going out keeps its own pieces (in by word, out by letter)');
  ok(normalizeTextAnim({}) === null && normalizeTextAnim(null) === null, 'no in and no out is no animator');
  const s = normalizeScene({ nodes: [{ id: 't', kind: 'text', text: { content: 'Hi' }, textAnim: { in: { style: 'pop' } } }, { id: 's', kind: 'shape', shape: { type: 'rect', w: 10, h: 10 }, textAnim: { in: {} } }] });
  ok(s.nodes[0].textAnim?.in?.style === 'pop', 'a text part keeps its animator');
  ok(!s.nodes[1].textAnim, 'only text parts have one');
}

// 2. Pieces: spaces never count; words keep where they start.
{
  const l = textUnits('Edit less', 'letter');
  ok(l.length === 8 && l[4].text === 'l' && l[4].index === 5, 'letters skip spaces and keep their place');
  const w = textUnits('  Edit less. Post more. ', 'word');
  ok(w.map((x) => x.text).join('|') === 'Edit|less.|Post|more.' && w[0].index === 2, 'words are split on spaces');
}

// 3. Orders.
{
  ok(unitDelays('start', 4).join() === '0,1,2,3', 'one after another');
  ok(unitDelays('end', 4).join() === '3,2,1,0', 'last one first');
  ok(unitDelays('middle', 5).join() === '2,1,0,1,2', 'from the middle out');
  ok(unitDelays('edges', 5).join() === '0,1,2,1,0', 'from the edges in');
  const r1 = unitDelays('random', 9, 7); const r2 = unitDelays('random', 9, 7); const r3 = unitDelays('random', 9, 8);
  ok(r1.join() === r2.join() && [...r1].sort((a, b) => a - b).join() === '0,1,2,3,4,5,6,7,8', 'random is the same every time, and every piece once');
  ok(r1.join() !== r3.join(), 'another seed shuffles differently');
  ok(Math.abs(entryLength({ order: 'start', gap: 0.1, each: 0.4, style: 'rise' }, 5) - 0.8) < 1e-9, 'length = gaps + one piece');
}

// 4. Rendered: "HELLO" rising in letter by letter, 0.2 s apart, 0.4 s each, going out from 3 s.
const W = 600; const H = 300;
const sceneWith = (textAnim, content = 'HELLO') => normalizeScene({
  width: W, height: H,
  nodes: [{ id: 'txt', kind: 'text', transform: { x: W / 2, y: 190 }, text: { content, font: 'Poppins', size: 120, weight: 800, color: '#FFFFFF' }, ...(textAnim ? { textAnim } : {}) }]
});
function render(scene, time) {
  const c = createCanvas(W, H); const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  drawMotionScene(ctx, scene, { width: W, height: H, time });
  return ctx.getImageData(0, 0, W, H).data;
}
/** How much white is in a band of columns. */
const lit = (px, x0, x1) => { let n = 0; for (let y = 0; y < H; y += 1) for (let x = x0; x < x1; x += 1) if (px[(y * W + x) * 4] > 128) n += 1; return n; };
const plain = render(sceneWith(null), 0);
// Where the first and the last letter are, from the plain text.
const cols = []; for (let x = 0; x < W; x += 1) if (lit(plain, x, x + 1) > 0) cols.push(x);
const textL = cols[0]; const textR = cols[cols.length - 1];
const firstBand = [textL, textL + Math.round((textR - textL) / 5)];
const lastBand = [textR - Math.round((textR - textL) / 5), textR + 1];
ok(textR - textL > 250, `the plain text is drawn (${textR - textL}px wide)`);

{
  const scene = sceneWith({ in: { style: 'rise', order: 'start', start: 0.5, each: 0.4, gap: 0.2 }, out: { style: 'fade', order: 'start', start: 3, each: 0.3, gap: 0.1 } });
  ok(lit(render(scene, 0.2), 0, W) === 0, 'nothing shows before it starts');
  const early = render(scene, 0.85);
  ok(lit(early, ...firstBand) > 200 && lit(early, ...lastBand) === 0, 'the first letter is in while the last has not started');
  const mid = render(scene, 1.4);
  const glow = (px, [x0, x1]) => { let n = 0; for (let y = 0; y < H; y += 1) for (let x = x0; x < x1; x += 1) n += px[(y * W + x) * 4]; return n; };
  ok(lit(mid, ...lastBand) > 0 && glow(mid, lastBand) < glow(plain, lastBand) * 0.9, 'the last letter is on its way in');
  const settled = render(scene, 2);
  let diff = 0; for (let i = 0; i < settled.length; i += 4) diff += Math.abs(settled[i] - plain[i]);
  ok(diff === 0, 'once in, it is exactly the text drawn whole');
  // Rising: part-way in, the first letter is lower than it ends.
  const rowsLit = (px) => { const ys = []; for (let y = 0; y < H; y += 1) { let n = 0; for (let x = firstBand[0]; x < firstBand[1]; x += 1) if (px[(y * W + x) * 4] > 60) n += 1; if (n) ys.push(y); } return ys; };
  const part = render(scene, 0.6);
  ok(rowsLit(part)[0] > rowsLit(plain)[0] + 10, 'a rising letter starts below its place');
  const out = render(scene, 3.15);
  ok(glow(out, firstBand) < glow(plain, firstBand) * 0.95 && glow(out, lastBand) === glow(plain, lastBand), 'going out: the first letter fades while the last is still there');
  ok(lit(render(scene, 4), 0, W) === 0, 'gone once it has gone out');
  const spans = sceneMotionSpans(scene);
  ok(spans.some((s) => s.start === 0.5 && s.end > 1.7) && spans.some((s) => s.start === 3), 'the export samples it densely while it moves');
  const again = render(scene, 1.4); let same = true; for (let i = 0; i < mid.length; i += 1) if (mid[i] !== again[i]) { same = false; break; }
  ok(same, 'the same frame every time (preview = export)');
}

// 5. Typed on: letters appear whole, in steps.
{
  const scene = sceneWith({ in: { style: 'type', start: 0, gap: 0.1 } });
  const a = render(scene, 0.05); const b = render(scene, 0.45);
  ok(lit(a, ...firstBand) === lit(plain, ...firstBand) && lit(a, ...lastBand) === 0, 'typed on: the first letter appears whole at once');
  ok(lit(b, ...lastBand) === lit(plain, ...lastBand), 'typed on: all five letters after 0.4 s');
}

// 6. The end goes first; from the middle; every style draws and settles.
{
  const fromEnd = render(sceneWith({ in: { style: 'fade', order: 'end', start: 0, each: 0.2, gap: 0.3 } }), 0.25);
  ok(lit(fromEnd, ...lastBand) > 0 && lit(fromEnd, ...firstBand) === 0, 'last letter first');
  const fromMiddle = render(sceneWith({ in: { style: 'pop', order: 'middle', start: 0, each: 0.2, gap: 0.3 } }), 0.25);
  const centre = Math.round((textL + textR) / 2);
  ok(lit(fromMiddle, centre - 30, centre + 30) > 0 && lit(fromMiddle, ...firstBand) === 0 && lit(fromMiddle, ...lastBand) === 0, 'middle letter first, edges last');
  for (const style of TEXT_ANIM_STYLES) {
    const scene = sceneWith({ in: { style, start: 0, each: 0.4, gap: 0.1 } });
    const moving = render(scene, 0.3);
    const done = render(scene, 1.5);
    let d = 0; for (let i = 0; i < done.length; i += 4) d += Math.abs(done[i] - plain[i]);
    ok(lit(moving, 0, W) > 0 && d === 0, `${style}: draws while it moves and settles exactly`);
  }
}

// 7. Word by word: a whole word at a time.
{
  const scene = sceneWith({ in: { style: 'type', by: 'word', start: 0, gap: 0.5 } }, 'GO NOW');
  const plain2 = render(sceneWith(null, 'GO NOW'), 0);
  const c2 = []; for (let x = 0; x < W; x += 1) if (lit(plain2, x, x + 1) > 0) c2.push(x);
  // The space between the words: the widest gap in the lit columns.
  let half = c2[0]; let widest = 0; for (let i = 1; i < c2.length; i += 1) if (c2[i] - c2[i - 1] > widest) { widest = c2[i] - c2[i - 1]; half = Math.round((c2[i] + c2[i - 1]) / 2); }
  const a = render(scene, 0.1);
  ok(lit(a, c2[0], half) === lit(plain2, c2[0], half) && lit(a, half, W) === 0, 'the first word whole, the second not yet');
  const states = unitStates(normalizeTextAnim({ in: { style: 'type', by: 'word', gap: 0.5 } }), 2, 0.6);
  ok(states === null, 'both words in: drawn whole again');
}

// 8. In by letter, out by word: the exit clears a whole word at a time.
{
  const scene = sceneWith({ in: { style: 'fade', by: 'letter', start: 0, gap: 0.02, each: 0.1 }, out: { style: 'type', by: 'word', start: 2, gap: 0.5 } }, 'GO NOW');
  const plain2 = render(sceneWith(null, 'GO NOW'), 0);
  const c2 = []; for (let x = 0; x < W; x += 1) if (lit(plain2, x, x + 1) > 0) c2.push(x);
  let half = c2[0]; let widest = 0; for (let i = 1; i < c2.length; i += 1) if (c2[i] - c2[i - 1] > widest) { widest = c2[i] - c2[i - 1]; half = Math.round((c2[i] + c2[i - 1]) / 2); }
  const b = render(scene, 2.1);
  ok(lit(b, c2[0], half) === 0 && lit(b, half, W) === lit(plain2, half, W), 'out by word: the first word gone whole, the second still whole');
  ok(lit(render(scene, 1), 0, W) === lit(plain2, 0, W), 'before the out: drawn whole');
}

console.log(`All ${checks} text animator checks passed.`);
