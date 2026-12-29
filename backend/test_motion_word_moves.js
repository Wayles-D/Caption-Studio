/** WHAT ONE WORD DOES (V2.9.120): shared/motionStudio/wordMoves.js, the sums and what is really drawn. */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { normalizeScene, sceneMotionSpans, evaluateScene } from '../shared/motionStudio/scene.js';
import { drawMotionScene } from '../shared/motionStudio/render.js';
import { typeset, measureWith } from '../shared/motionStudio/typeset.js';
import { normalizeWordMoves, sharedLetters, stretchLetter, WORD_MOVES } from '../shared/motionStudio/wordMoves.js';
import { setWordMove, setWordsWithVoice, wordMoveOf, findNode } from '../shared/motionStudio/edit.js';
import { followVoice } from '../shared/motionStudio/voice.js';
import { delayNode, startOfNode } from '../shared/motionStudio/pieces.js';
import { runSceneScript, loadMotionCode } from '../shared/motionStudio/code.js';

globalThis.Path2D ??= Path2D;
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, e, m) => ok(Math.abs(a - b) <= e, `${m} (${a} vs ${b})`);
const W = 900; const H = 400;
const ctx = createCanvas(W, H).getContext('2d');
const measure = measureWith(createCanvas(4, 4).getContext('2d'));
const scene = (moves, content = 'the long part', extra = {}) => normalizeScene({ width: W, height: H, nodes: [{ id: 't', name: 'T', kind: 'text', transform: { x: W / 2, y: H / 2 }, text: { content, size: 60, weight: 700, color: '#FFFFFF' }, wordMoves: moves, ...extra }] });
const set = (s, t) => { const n = s.nodes[0]; return typeset(n, n.text, t, measure); };
const words = (s, t) => set(s, t).letters.filter((l) => !l.gone).map((l) => l.ch).join('');
const draw = (s, t) => { ctx.clearRect(0, 0, W, H); drawMotionScene(ctx, s, { width: W, height: H, time: t }); return ctx.getImageData(0, 0, W, H).data; };
const box = (d, test = (r, g, b, a) => a > 60) => { let x0 = W; let x1 = -1; let y0 = H; let y1 = -1; let n = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (test(d[i], d[i + 1], d[i + 2], d[i + 3])) { n += 1; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } } return { x0, x1, y0, y1, n, w: x1 - x0, h: y1 - y0 }; };
const diff = (a, b) => { let n = 0; for (let i = 3; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 40) n += 1; return n; };
const blue = (r, g, b, a) => a > 100 && b > 180 && r < 90 && g < 90;

ok(normalizeWordMoves([{ words: '', kind: 'wave' }, { words: 'x', kind: 'nope' }, null]) === null, 'junk goes');
{ const m = normalizeWordMoves([{ words: 'a', kind: 'stretch', times: 999, each: 0 }])[0]; ok(m.times === 60 && m.each === 0.05 && m.start === 0, 'limits hold'); }
ok(stretchLetter('long') === 1 && stretchLetter('hmm') === 1, 'the vowel, else the middle');
ok(JSON.stringify(sharedLetters([...'behind'], [...'bhYnd'])) === '[[0,0],[2,1],[4,3],[5,4]]', 'the letters behind and bhYnd share');

const still = draw(scene(undefined), 0); const plain = box(still);
{ // Before and after, nothing is out of place; meanwhile something is.
  for (const { id, each } of WORD_MOVES) {
    if (id === 'stretch' || id === 'turn') continue;
    const s = scene([{ words: 'long', kind: id, start: 1 }]);
    ok(diff(draw(s, 0.9), still) < 60, `${id}: still before it starts`);
    ok(diff(draw(s, 1 + each + 0.05), still) < 60, `${id}: back in place after`);
    const during = [0.15, 0.3, 0.5].map((q) => { const d = draw(s, 1 + each * q); let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - still[i]) + Math.abs(d[i + 2] - still[i + 2]) + Math.abs(d[i + 3] - still[i + 3]) > 90) n += 1; return n; });
    ok(Math.max(...during) > 150, `${id}: it moves (${during})`);
  }
}
{ // Stretch: more of the letter, the line grows both ways and pushes its neighbours.
  const s = scene([{ words: 'long', kind: 'stretch', start: 1, each: 1, times: 6 }]);
  ok(words(s, 1) === 'the long part' && words(s, 2) === 'the looooooong part', 'six more');
  const end = box(draw(s, 2)); const o = measure('700 60px "Poppins", "Poppins", sans-serif', 'o');
  near(end.w - plain.w, o * 6, 6, 'as wide as its letters'); near((end.x0 + end.x1) / 2, (plain.x0 + plain.x1) / 2, 2, 'still in the middle');
  let prev = 0; for (let t = 1; t <= 2; t += 0.05) { const w = set(s, t).box.w; ok(w >= prev - 0.01 && w - prev < 60 || !prev, 'grows without jumps'); prev = w; }
  ok(words(scene([{ words: 'long', kind: 'stretch', start: 0, each: 1, times: 2, letter: 3 }]), 1) === 'the longgg part', 'another letter');
  const hugged = normalizeScene({ width: W, height: H, nodes: [{ id: 'b', name: 'B', kind: 'shape', transform: { x: 450, y: 200 }, shape: { type: 'rect', w: 10, h: 10 }, hug: { padX: 10, padY: 10 } }, { ...s.nodes[0], parent: 'b', transform: { x: 0, y: 0 } }] });
  const wide = (t) => evaluateScene(hugged, t, { measure }).resolved.get('b').spec.w; near(wide(2) - wide(0), o * 6, 6, 'a box round it grows with it');
}
{ // Turn into: the shared letters travel, the rest change, the line re-fits.
  const s = scene([{ words: 'behind', kind: 'turn', to: 'bhYnd', start: 1, each: 1, color: '#0000FF' }], 'behind');
  ok(words(s, 1) === 'behind' && words(s, 2) === 'bhYnd', 'it becomes the other word');
  const same = box(draw(scene(undefined, 'bhYnd'), 0)); const end = box(draw(s, 2)); near(end.x0, same.x0, 2, 'set as if typed'); near(end.x1, same.x1, 2, 'to its other end');
  const y = box(draw(s, 2), blue); ok(y.n > 100 && y.w < same.w / 3, 'only the new letter in its colour');
  const mid = set(s, 1.5).letters.find((l) => l.ch === 'h'); const a = set(s, 1).letters.find((l) => l.ch === 'h'); const b = set(s, 2).letters.find((l) => l.ch === 'h');
  ok(mid.x < Math.max(a.x, b.x) && mid.x > Math.min(a.x, b.x), 'a shared letter slides between');
  ok(words(scene([{ words: 'cat', kind: 'turn', to: '', start: 0 }], 'cat'), 5) === 'cat', 'into nothing: stays');
  ok(words(scene([{ words: 'one', kind: 'turn', to: 'number two', start: 0, each: 1 }], 'one thing'), 1) === 'number two thing', 'into two words');
}
{ // Slice: apart in the middle, and it can stay so.
  const s = scene([{ words: 'long', kind: 'slice', start: 1, each: 1, color: '#0000FF' }]);
  ok(box(draw(s, 1.2), blue).n > 60, 'the blade shows in its colour'); ok(box(draw(s, 1.6), blue).n === 0, 'and is gone');
  const cut = scene([{ words: '*', kind: 'slice', start: 0, each: 1, stay: true }]); const c = box(draw(cut, 5));
  ok(c.w > plain.w + 12, 'cut in two it reaches further'); const n = box(still).n; near(c.n, n, n * 0.06, 'and no ink is lost');
}
{ // On a curve, over lines, with a letter entrance, twice in the text: nothing breaks.
  for (const { id } of WORD_MOVES) {
    const m = [{ words: 'part', kind: id, start: 0.2, to: 'whole' }, { words: '*', kind: 'float', start: 0 }];
    ok(box(draw(scene(m, 'the\nlong part'), 0.5)).n > 500 && box(draw(scene(m, 'the long part', { textAnim: { in: { style: 'rise', by: 'letter', start: 0, grow: true } } }), 0.6)).n > 100, `${id}: two lines, and with an entrance`);
    const bent = scene(m); bent.nodes[0].text.bend = 90; ok(box(draw(bent, 0.5)).n > 500, `${id}: on a curve`);
  }
  ok(words(scene([{ words: 'go', nth: 2, kind: 'stretch', letter: 1, times: 2, start: 0, each: 0.1 }], 'go go go'), 1) === 'go gooo go', 'only the second');
}
{ // By hand, in code, moved in time, and with a voice.
  let s = scene(undefined); const target = { words: 'long' };
  s = setWordMove(s, 't', target, { kind: 'stretch', start: 0.5 }); const m = wordMoveOf(findNode(s, 't'), target);
  ok(m.times >= 3 && m.times <= 14 && set(s, 5).box.w <= W * 0.95, 'as long as there is room for');
  s = setWordMove(s, 't', target, { kind: 'wave' }); ok(s.nodes[0].wordMoves.length === 1 && s.nodes[0].wordMoves[0].start === 0.5 && s.nodes[0].wordMoves[0].kind === 'wave', 'one move a word, at the same moment');
  ok(sceneMotionSpans(s).some((x) => x.start === 0.5 && x.end > 1.3), 'the export knows when it moves');
  ok(startOfNode(delayNode(findNode(s, 't'), 2)) === 2.5, 'a piece put in later moves later');
  ok(JSON.stringify(normalizeScene(JSON.parse(JSON.stringify(s)))) === JSON.stringify(s), 'saved and opened the same');
  ok(setWordMove(s, 't', target, null).nodes[0].wordMoves === undefined, 'taken away');
  const heard = [['the', 1, 1.2], ['long', 1.4, 2], ['part', 2.1, 2.5]].map(([w, a, e]) => ({ w, t: a, e }));
  const said = followVoice(setWordMove(setWordMove(setWordsWithVoice(scene(undefined), 't', true), 't', target, { kind: 'stretch', said: true, start: 0 }), 't', { words: 'part' }, { kind: 'turn', to: 'bit', said: true }), heard).nodes[0];
  near(said.wordMoves[0].start, 1.45, 0.001, 'it starts as it is said'); near(said.wordMoves[1].start, 2.6, 0.001, 'a word turns once it has been said');
  ok(JSON.stringify(said.textAnim.in.at) === '[0.9,1.3,2]', 'the words come in with the voice');
  await loadMotionCode();
  const run = await runSceneScript("text({ text: 'so long', size: 80, moves: [{ words: 'long', kind: 'stretch', start: 1 }] })", { width: W, height: H, duration: 3 });
  ok((run.scene || run).nodes[0].wordMoves[0].kind === 'stretch', 'from code');
}
console.log(`word moves: ${checks} checks ok`);
