/**
 * PARTS THAT DEAL WITH EACH OTHER (V2.9.150): letters that get out of a ball's
 * way, a floor that sinks under it, jumping onto and into another part, going
 * on from where the last move ended, bursting and coming back, and filling the
 * screen. All of it put together by hand here, from an empty scene.
 */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { normalizeScene, evaluateScene, drawMotionScene, sceneMotionSpans } from '../shared/motionStudio/index.js';
import { normalizeReact, REACT_HOWS } from '../shared/motionStudio/react.js';
import { boundsOfD } from '../shared/motionStudio/paths.js';
import { addNode, updateNode, findNode, valueAt, nodeFrame, removeNode, setReact, jumpTo, fullStopOf, followDrawnPath, pathFromPoints, leaveLine, floodWith, applyAnimationPreset, ANIMATION_PRESETS } from '../shared/motionStudio/edit.js';

if (typeof globalThis.Path2D !== 'function') globalThis.Path2D = Path2D;
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, by, m) => ok(Math.abs(a - b) <= by, `${m} (${a} and ${b})`);
console.log('--- Parts that deal with each other ---');

const W = 1080; const H = 1920;
/** An empty scene, a line of words and a ball, as the Add buttons make them. */
function hand() {
  let scene = { width: W, height: H, nodes: [] };
  const words = addNode(scene, { kind: 'text' }); scene = updateNode(words.scene, words.id, (n) => ({ ...n, text: { ...n.text, content: 'Move it', size: 180 } }));
  const ball = addNode(scene, { kind: 'shape', shapeType: 'ellipse', colour: '#F2B84B' });
  scene = updateNode(ball.scene, ball.id, (n) => ({ ...n, shape: { type: 'ellipse', w: 100, h: 100 }, transform: { ...n.transform, x: 100, y: 700 } }));
  return { scene, words: words.id, ball: ball.id };
}
const at = (scene, t) => evaluateScene(normalizeScene(scene), t).resolved;
const where = (scene, id, t) => nodeFrame(scene, id, t).origin;
const pushed = (scene, id, t) => (at(scene, t).get(id).set?.letters || []).map((l) => Math.hypot(l.mv?.dx || 0, l.mv?.dy || 0));
const sweep = (scene, ball, t = 0) => followDrawnPath(scene, ball, 'M100,900 L980,900', t, 1).scene;

// ── Feeling it come near ──
{
  const { scene: s0, words, ball } = hand();
  const s = setReact(sweep(s0, ball), words, { target: ball, how: 'up' });
  ok(pushed(s, words, 0).every((d) => d < 0.5), 'nobody has moved before it comes');
  const mid = pushed(s, words, 0.5);
  ok(Math.max(...mid) > 40 && Math.min(...mid) < 10, 'the letters it is at jump, the far ones do not');
  ok(pushed(s, words, 2.2).every((d) => d < 0.5), 'they are back in their places afterwards');
  ok(at(s, 0.5).get(words).set.letters.every((l) => !l.mv || l.mv.dy < 12), 'up is up');
  // Any frame on its own, in any order, is the same frame: the export is the preview.
  const again = JSON.stringify(at(JSON.parse(JSON.stringify(s)), 0.5).get(words).set.letters.map((l) => l.mv));
  ok(again === JSON.stringify(at(s, 0.5).get(words).set.letters.map((l) => l.mv)), 'a frame drawn on its own is the same');
  const spans = sceneMotionSpans(normalizeScene(s));
  ok(spans.some((x) => x.end > 1.25), 'the export watches them until they have settled');

  const still = setReact(updateNode(s0, ball, (n) => ({ ...n, transform: { ...n.transform, x: 540, y: 900 } })), words, { target: ball, how: 'away' });
  ok(pushed(still, words, 1).every((d) => d < 0.5), 'letters leave alone one that only sits there');
  ok(Math.max(...pushed(setReact(still, words, { rest: true }), words, 1)) > 20, 'unless asked to');
  for (const { id } of REACT_HOWS) ok(Math.max(...pushed(setReact(sweep(s0, ball), words, { target: ball, how: id }), words, 0.5)) > 10, `${id} moves them`);

  const whole = setReact(s, words, { by: 'whole' });
  ok(Math.abs(where(whole, words, 0.5)[1] - where(s0, words, 0.5)[1]) > 20 && Math.max(0, ...pushed(whole, words, 0.5)) === 0, 'all of it at once');
  ok(!findNode(removeNode(s, ball), words).react, 'the other one deleted: nothing left to feel');
  ok(!findNode(setReact(s, words, null), words).react, 'and it is switched off');
  ok(normalizeReact({ target: '' }) === null && normalizeReact({ target: 'a', how: 'x', strength: 1e9, bounce: -4 }).strength === 2000, 'bad settings are made safe');
  const each = setReact(setReact(s, words, { target: ball }), ball, { target: words });
  ok(at(each, 0.4).size === each.nodes.length, 'two that feel each other do not go round for ever');
}
{
  // A floor that sinks where the ball is, and only there.
  const { scene: s0, ball } = hand();
  const floor = addNode(s0, { kind: 'shape', shapeType: 'rect' });
  let s = updateNode(floor.scene, floor.id, (n) => ({ ...n, shape: { type: 'rect', w: 1400, h: 900, r: 0 }, transform: { ...n.transform, x: 540, y: 1750 } }));
  s = setReact(s, floor.id, { target: ball, how: 'down', strength: 90, reach: 300 });
  const flat = boundsOfD(at(s0 && floor.scene, 0).get(floor.id).d);
  s = jumpTo(s, ball, floor.id, { t: 1, duration: 0.5, place: 'top' });
  const d = at(s, 2.5).get(floor.id).d; const pts = [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]).filter((p) => p[1] < -300);
  ok(flat.w > 0 && pts.length > 30, 'the floor bends');
  const under = Math.max(...pts.filter((p) => Math.abs(p[0]) < 30).map((p) => p[1])); const far = Math.max(...pts.filter((p) => Math.abs(p[0]) > 400 && Math.abs(p[0]) < 690).map((p) => p[1]));
  near(under, -450 + 90, 3, 'it has sunk under the ball'); near(far, -450, 1, 'and nowhere else');
  near(where(s, ball, 2.5)[1] + 50, 1750 - 450 + 90, 3, 'the ball sits in the dip, not on the old floor');
}

// ── Jumping ──
{
  const { scene: s0, words, ball } = hand();
  const s = jumpTo(s0, ball, words, { t: 0.5, duration: 0.6, place: 'end' });
  const stop = fullStopOf(s0, words, 1.1); const [x, y] = where(s, ball, 1.1);
  near(x, stop.x, 1, 'it lands at the end of the words'); near(y, stop.y, 1, 'on their line');
  near(100 * valueAt(findNode(s, ball), 'transform.scale', 1.1), stop.size, 1, 'as big as their full stop');
  ok(where(s, ball, 0.8)[1] < Math.min(700, y) - 60, 'over the top on the way');
  assert.deepStrictEqual(where(s, ball, 0.4), [100, 700]); checks += 1;
  const two = updateNode(s0, words, (n) => ({ ...n, text: { ...n.text, content: 'One line\ntwo' } }));
  ok(fullStopOf(two, words, 0).y > fullStopOf(s0, words, 0).y + 60, 'the last line has the full stop');
  const gone = jumpTo(s0, words, ball, { t: 1, duration: 0.5, place: 'gone' });
  near(where(gone, words, 1.5)[0], 100, 1, 'drawn into it'); ok(valueAt(findNode(gone, words), 'transform.scale', 1.5) === 0, 'and gone');
  ok(jumpTo(s0, ball, ball, {}) === s0 && jumpTo(s0, ball, 'nobody', {}) === s0, 'nothing to jump to: nothing happens');
}

// ── One move after another, each from where the last ended ──
{
  const { scene: s0, words, ball } = hand();
  let s = jumpTo(s0, ball, words, { t: 0.5, duration: 0.6 });
  const was = [0.2, 0.6, 0.8, 1, 1.1].map((t) => where(s, ball, t)); const p = where(s, ball, 1.5);
  s = followDrawnPath(s, ball, pathFromPoints([p, [500, 400], [200, 600]], 2), 1.5, 1).scene;
  [0.2, 0.6, 0.8, 1, 1.1].forEach((t, i) => { const [x, y] = where(s, ball, t); near(Math.hypot(x - was[i][0], y - was[i][1]), 0, 1.5, `the jump before it is as it was at ${t}`); });
  near(where(s, ball, 2.5)[0], 200, 2, 'then it goes where the finger went');
  const end = where(s, ball, 2.6); const half = where(s, ball, 2);
  s = followDrawnPath(s, ball, pathFromPoints([end, [900, 1500]], 2), 3, 1).scene;
  near(Math.hypot(where(s, ball, 2)[0] - half[0], where(s, ball, 2)[1] - half[1]), 0, 2, 'a second drag leaves the first');
  near(where(s, ball, 4)[1], 1500, 2, 'and goes on from it');
  ok(s.nodes.filter((n) => n.drawnFor === ball).length === 1, 'one path, not a heap of them');
  for (let t = 2.9; t < 3.3; t += 1 / 60) { const [a, b] = [where(s, ball, t), where(s, ball, t + 1 / 60)]; ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 90, 'no leap where they join'); }
  s = jumpTo(s, ball, words, { t: 4.5, duration: 0.5 });
  near(where(s, ball, 5)[0], fullStopOf(s, words, 5).x, 2, 'home again');
  // Keys it already had for later give way to the hand.
  const keyed = updateNode(s0, ball, (n) => ({ ...n, transform: { ...n.transform, x: { k: [{ t: 0, v: 100 }, { t: 1, v: 300, e: 'linear' }, { t: 3, v: 50 }] } } }));
  const over = followDrawnPath(keyed, ball, pathFromPoints([where(keyed, ball, 1), [900, 1500]], 2), 1, 1).scene;
  near(where(over, ball, 2)[0], 900, 2, 'it goes where the finger went, not where it was going to');
  near(where(over, ball, 3.5)[0], 900, 2, 'and stays'); near(where(over, ball, 0.5)[0], 200, 2, 'what came before is kept');
  // Back and forth along one line is a real move (it used to be tidied away).
  const back = followDrawnPath(s0, ball, pathFromPoints([[500, 900], [300, 900], [100, 900], [300, 900], [500, 900]], 3), 0, 1).scene;
  near(Math.min(...[0.4, 0.45, 0.5, 0.55, 0.6].map((t) => where(back, ball, t)[0])), 100, 25, 'there and back');

  const line = leaveLine(s, ball, 3);
  const l = at(line.scene, 3.6).get(line.id); const now = where(s, ball, 3.6);
  ok(l.stroke.trimStart < 0.001 && l.stroke.trimEnd > 0 && l.stroke.trimEnd < 1, 'a line is drawn as it goes');
  ok(at(line.scene, 2.9).get(line.id).visible === false, 'from there on, not before');
  const tip = boundsOfD(l.d); const o = at(line.scene, 3.6).get(line.id).world;
  ok(now[0] >= o[4] + tip.x - 2 && now[0] <= o[4] + tip.x + tip.w + 2, 'under the ball');
  ok(leaveLine(s0, ball, 1).id === null, 'no path, no line');
}

// ── Filling the screen; bursting and coming back ──
{
  const canvas = (w, h) => createCanvas(w, h);
  const paint = (scene, t) => { const c = createCanvas(108, 192); drawMotionScene(c.getContext('2d'), normalizeScene(scene), { width: 108, height: 192, time: t, sources: { canvas } }); return c.getContext('2d').getImageData(0, 0, 108, 192).data; };
  const px = (d, x, y) => [...d.slice((y * 108 + x) * 4, (y * 108 + x) * 4 + 4)];
  const { scene: s0, words, ball } = hand(); const base = { ...s0, background: { color: '#0A0A0C', opacity: 1 } };
  const later = addNode(base, { kind: 'text' }); const s1 = updateNode(later.scene, later.id, (n) => ({ ...n, in: 1.6 }));
  const s = floodWith(s1, ball, { t: 1, duration: 0.6 });
  const near2 = (c, hex, by = 3) => [1, 3, 5].every((i, k) => Math.abs(parseInt(hex.slice(i, i + 2), 16) - c[k]) < by);
  // Seen on its own, with the softest blur there is, no frame round the swap lets the old background through.
  const soft = updateNode(s, ball, (n) => ({ ...n, motionBlur: { shutter: 360, samples: 32 } }));
  for (let f = 1.55; f < 1.66; f += 1 / 120) ok(near2(px(paint(soft, f), 106, 2), '#F2B84B', 10), `no flash at ${f.toFixed(3)}`);
  const full = paint(s, 1.5995);
  ok([[1, 1], [106, 1], [1, 190], [106, 190]].every(([x, y]) => near2(px(full, x, y), '#F2B84B')), 'it reaches every corner');
  const after = paint(s, 3);
  ok(near2(px(after, 1, 190), '#F2B84B') && near2(px(after, 10, 70), '#0A0A0C'), 'its colour stays behind, and it is small again in one that shows');
  ok(at(s, 2).get(words).visible === false && at(s, 2).get(later.id).visible, 'what was there is gone, what comes next is not');
  ok(near2(px(paint(s, 0.5), 1, 190), '#0A0A0C'), 'nothing changed before it');
  ok(sceneMotionSpans(normalizeScene(s)).some((x) => x.start <= 1.6 && x.end >= 1.6), 'the export watches it');
  const clear = floodWith(s0, ball, { t: 1, duration: 0.6 });
  ok(px(paint(clear, 0.5), 1, 190)[3] === 0 && px(paint(clear, 2), 1, 190)[3] === 255, 'over a video: see-through until then');

  const big = updateNode(s0, ball, (n) => ({ ...n, transform: { ...n.transform, x: 540, y: 960, scale: 3 } }));
  const only = { ...big, nodes: big.nodes.filter((n) => n.id === ball) };
  const b = applyAnimationPreset(only, ball, 'little-back', { t: 1, length: 6 });
  const lit = (d) => { let n = 0; let wide = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) { n += 1; const x = ((i - 3) / 4) % 108; wide = Math.max(wide, Math.abs(x - 54)); } return [n, wide]; };
  const whole = lit(paint(b, 0.5)); const out = lit(paint(b, 2.5)); const home = lit(paint(b, 3.7));
  ok(out[1] > whole[1] * 2.5, 'they fly out and hang'); assert.deepStrictEqual(home, whole); checks += 1;
  ok(Buffer.compare(Buffer.from(paint(b, 2.1)), Buffer.from(paint(b, 2.1))) === 0, 'the same every time');
  for (const id of ['little-in', 'little-out', 'flood']) ok(ANIMATION_PRESETS.some((p) => p.id === id) && paint(applyAnimationPreset(only, ball, id, { t: 1, length: 5 }), 1.4).length > 0, `${id} draws`);
}
console.log(`All ${checks} checks passed`);
