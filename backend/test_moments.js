// MOMENTS (V2.9.135): the pages of a flip book. shared/motionStudio/moments.js
import assert from 'node:assert/strict';
import { normalizeScene, evaluateScene } from '../shared/motionStudio/scene.js';
import { isKeyframed } from '../shared/motionStudio/props.js';
import * as E from '../shared/motionStudio/edit.js';
import { groupParts, ungroupPart, removeParts, dragParts, alignParts, duplicateParts } from '../shared/motionStudio/arrange.js';
import * as M from '../shared/motionStudio/moments.js';

let n = 0; const ok = (v, why) => { assert.ok(v, why); n += 1; }; const same = (a, b, why) => { assert.deepEqual(a, b, why); n += 1; };
const base = () => { let s = M.startMoments(normalizeScene({ width: 1000, height: 1000, nodes: [] })); let r = E.addNode(s, { shapeType: 'ellipse' }); s = r.scene; r = E.addNode(s, { kind: 'text' }); return [r.scene, 'circle', r.id]; };
const [first, C, W] = (() => { const [s] = base(); return [s, s.nodes[0].id, s.nodes[1].id]; })();
/** An edit as the editor makes it, with the playhead resting on moment i (or at time t). */
const on = (s, i, fn, t = s.moments[i].at) => M.keepMoments(s, fn(s, t), t);
const set = (s, i, id, path, v, t) => on(s, i, (q, at) => E.setValue(q, id, path, v, at), t);
const seq = (s, id, path) => s.moments.map((m) => { const v = E.valueAt(E.findNode(s, id), path, m.at); return typeof v === 'number' ? Math.round(v * 100) / 100 : v; });
const three = () => M.addMoment(M.addMoment(first).scene).scene;
const clean = (s) => { const c = normalizeScene(JSON.parse(JSON.stringify(s))); same(c.moments, s.moments, 'its moments survive saving'); same(c.nodes.map((q) => [q.in, q.out, E.animatedProps(q)]), s.nodes.map((q) => [q.in, q.out, E.animatedProps(q)]), 'and so do its keys'); };

{ // A new moment looks like the one before; what is changed in it moves there, and nothing before it does.
  let s = three(); same(s.moments.map((m) => [m.at, m.move]), [[0, 0], [1.7, 0.7], [3.4, 0.7]], 'a second to look, then the move'); ok(!s.nodes.some((nd) => isKeyframed(nd.transform.x)), 'nothing moves yet');
  s = set(s, 1, C, 'transform.x', 800); same(seq(s, C, 'transform.x'), [500, 800, 800], 'from here on'); same(E.findNode(s, C).transform.x, { k: [{ t: 1, v: 500 }, { t: 1.7, v: 800 }] }, 'two plain keys');
  s = set(s, 2, C, 'transform.x', 200); same(seq(s, C, 'transform.x'), [500, 800, 200], 'and again');
  s = set(s, 1, C, 'transform.x', 700); same(seq(s, C, 'transform.x'), [500, 700, 200], 'a later moment that says otherwise keeps its own');
  s = set(s, 0, C, 'transform.x', 100); same(seq(s, C, 'transform.x'), [100, 700, 200], 'so does the first');
  s = set(s, 0, C, 'transform.y', 50); ok(E.findNode(s, C).transform.y === 50, 'the same everywhere: no keys at all'); s = set(s, 1, C, 'transform.x', 100); s = set(s, 2, C, 'transform.x', 100); ok(E.findNode(s, C).transform.x === 100, 'put back: the keys go'); clean(set(s, 1, C, 'transform.x', 3));
}
{ // Every kind of thing: colour, outline, size, words, an effect not there before; not a font.
  let s = three(); s = set(s, 1, C, 'fill.color', '#FF0000'); s = set(s, 2, C, 'shape', { type: 'star', points: 5, w: 200, h: 200, inner: 0.5 }); s = set(s, 1, W, 'text.content', 'Then this'); s = set(s, 1, C, 'effects.blur', 12); s = set(s, 1, C, 'shape.w', 300); s = set(s, 1, W, 'text.font', 'Inter');
  same(seq(s, C, 'fill.color'), ['#7C5CFF', '#FF0000', '#FF0000'], 'colour'); same(seq(s, C, 'effects.blur'), [0, 12, 12], 'an effect grows from nothing'); same(seq(s, W, 'text.content'), ['Your words', 'Then this', 'Then this'], 'words'); same(seq(s, C, 'shape').map((q) => [q.type, q.w]), [['ellipse', 220], ['ellipse', 300], ['star', 200]], 'an outline becomes another'); ok(E.findNode(s, W).text.font === 'Inter', 'a font is one font');
  const k = E.findNode(s, W).text.content.k; ok(Math.abs(k[1].t - 1.35) < 0.01, 'words change in the middle of the move'); clean(s);
  let g = on(three(), 1, (q) => E.setFillKind(q, C, 'gradient')); const v = seq(g, C, 'fill.gradient'); ok(v[0].colors.every((c) => c === '#7C5CFF') && v[1].colors[0] !== v[1].colors[1], 'one colour opens into a gradient');
  evaluateScene(g, 1.3, {}); evaluateScene(s, 3, {});
}
{ // Dragging: the editor makes every step from where it started; half way there counts as the moment it goes to.
  let s = set(three(), 1, C, 'transform.x', 800); const w = [1, 0, 0, 1, 0, 0]; const starts = [{ id: C, parentWorld: w, x: 800, y: 500 }];
  for (const dx of [10, 60, 90]) s = on(s, 1, (q, t) => dragParts(q, starts, dx, 0, t)); same(seq(s, C, 'transform.x'), [500, 890, 890], 'every step lands in one place'); ok(E.findNode(s, C).transform.x.k.length === 2, 'and leaves no keys behind');
  for (const dx of [-10, -90]) s = on(s, 1, (q, t) => dragParts(q, starts, dx, 0, t), 1.3); same(seq(s, C, 'transform.x'), [500, 710, 710], 'picked up on its way'); ok(E.findNode(s, C).transform.x.k.length === 2, 'no key half way');
  s = on(s, 2, (q, t) => alignParts(q, [C, W], 'left', t, { to: 'frame' })); ok(seq(s, C, 'transform.x')[2] < 200 && seq(s, C, 'transform.x')[1] === 710, 'lined up in the last only');
}
{ // New in a moment: it comes in there. Taken away: it leaves there. Taken away where it came in: gone.
  let id; let s = on(three(), 1, (q) => { const r = E.addNode(q, { shapeType: 'star' }); id = r.id; return r.scene; }); same(M.presence(s, id), [false, true, true], 'in from there'); ok(E.findNode(s, id).in === 1, 'not drawn before'); same(M.edgeOf(s, id, 1), 'grow', 'it grows in'); clean(s);
  same(M.movers(s, 1), [id], 'the only thing that changes'); same(M.movers(s, 2), [], 'nothing after');
  s = on(s, 2, (q) => removeParts(q, [id])); same(M.presence(s, id), [false, true, false], 'left there'); ok(E.findNode(s, id).out === 3.4, 'gone once it has left'); same(M.edgeOf(s, id, 1, 'out'), 'grow', 'as it came'); clean(s);
  for (const e of M.MOMENT_EDGES) { const q = M.setEdge(s, id, 1, 'in', e.id); same(M.edgeOf(q, id, 1), e.id, `it comes in: ${e.id}`); same(seq(q, id, 'transform.x')[1], 500, 'to the same place'); same(M.presence(q, id), [false, true, false], 'there as before'); }
  const back = M.setPresent(s, id, 2, true); same(M.presence(back, id), [false, true, true], 'brought back'); same(seq(back, id, 'transform.scale').slice(1), [1, 1], 'whole again');
  ok(!E.findNode(on(s, 1, (q) => removeParts(q, [id])), id), 'taken away where it came in: gone'); ok(!E.findNode(on(three(), 0, (q) => removeParts(q, [C])), C), 'and from the first'); ok(E.findNode(on(three(), 1, (q) => removeParts(q, [C])), C), 'but later it only leaves');
  const early = M.setPresent(s, id, 0, true); same(M.presence(early, id), [true, true, false], 'in from the start'); ok(E.findNode(early, id).in === undefined, 'always drawn');
  const p = E.findNode(on(three(), 1, (q) => { const r = E.addNode(q, { kind: 'particles', at: 1.7 }); id = r.id; return r.scene; }), id); ok(p.particles.start === 1.7 && p.in === 1, 'confetti starts where it was put');
}
{ // What is changed about something that comes in or leaves here is already so while it is on its way.
  let id; let s = on(three(), 1, (q) => { const r = E.addNode(q, { kind: 'text' }); id = r.id; return r.scene; }); s = on(s, 2, (q) => removeParts(q, [id]));
  s = set(s, 1, id, 'text.content', 'One idea'); ok(E.findNode(s, id).text.content === 'One idea', 'its words never switch on the way'); s = set(s, 1, id, 'text.color', '#00FF00'); ok(E.findNode(s, id).text.color === '#00FF00', 'nor its colour');
  s = set(s, 1, id, 'transform.x', 700); same(seq(s, id, 'transform.x'), [700, 700, 700], 'it comes in where it now is'); s = M.setEdge(s, id, 1, 'in', 'left'); s = set(s, 1, id, 'transform.x', 400); same(seq(s, id, 'transform.x'), [100, 400, 400], 'from the left still'); s = set(s, 1, id, 'transform.scale', 2); same(seq(s, id, 'transform.scale'), [2, 2, 1.2], 'and leaves as it did'); same(M.presence(s, id), [false, true, false], 'there as before');
}
{ // Groups: made or taken apart in a moment, nothing jumps in any other.
  let s = set(three(), 1, C, 'transform.x', 800); const world = (q, t) => { const w = evaluateScene(q, t, {}).resolved.get(C).world; return [Math.round(w[4]), Math.round(w[5])]; }; const was = s.moments.map((m) => world(s, m.at)); let id;
  let g = on(s, 2, (q, t) => { const r = groupParts(q, [C, W], t); id = r.id; return r.scene; }); same(g.moments.map((m) => world(g, m.at)), was, 'grouped'); same(M.presence(g, id), [true, true, true], 'as old as what is in it');
  g = set(g, 2, id, 'transform.rotation', 90); same(world(g, 0), was[0], 'the first stays'); g = on(set(g, 2, id, 'transform.rotation', 0), 2, (q, t) => ungroupPart(q, id, t).scene); same(g.moments.map((m) => world(g, m.at)), was, 'taken apart'); ok(!E.findNode(g, id), 'the group is gone');
  const gone = on(on(s, 2, (q, t) => groupParts(q, [C, W], t).scene), 2, (q) => removeParts(q, [id])); same(M.presence(gone, id), [true, true, false], 'a whole group leaves'); ok(gone.nodes.length === 3, 'with what is in it');
  const copy = on(s, 2, (q) => { const r = duplicateParts(q, [C]); id = r.ids[0]; return r.scene; }); same(M.presence(copy, id), [false, false, true], 'a copy comes in where it was made');
}
{ // Times: longer, shorter, in between, taken out, all together; what was in a moment stays in it.
  let s = set(set(three(), 1, C, 'transform.x', 800), 2, C, 'transform.x', 200); const xs = (q) => seq(q, C, 'transform.x');
  let q = M.setMoment(s, 1, { move: 1.5 }); same([q.moments[1].at, q.moments[2].at, q.moments[1].move], [2.5, 4.2, 1.5], 'a slower move, the rest wait'); same(xs(q), [500, 800, 200], 'the same places');
  q = M.setMoment(s, 1, { stay: 3 }); same([q.moments[1].at, M.stays(q.moments, 0)], [3.7, 3], 'a longer look at the one before'); same(xs(q), [500, 800, 200], 'places'); q = M.setMoment(s, 1, { at: 2.2, said: 'now' }); same([q.moments[1].at, q.moments[2].at, q.moments[1].said], [2.2, 3.4, 'now'], 'on a word: the next keeps its time'); same(xs(q), [500, 800, 200], 'places'); ok(!M.setMoment(q, 1, { move: 0.5 }).moments[1].said, 'moved off the word');
  q = M.setMoment(s, 2, { at: 0.1 }); ok(q.moments[2].at > q.moments[1].at, 'never before the last one'); q = M.setMoment(s, 1, { ease: 'spring(0.35)' }); ok(E.findNode(q, C).transform.x.k[1].e === 'spring(0.35)' && !E.findNode(q, C).transform.x.k[3].e, 'how it moves there, only there');
  q = M.addMoment(s, 0); same([q.index, q.scene.moments.length, ...xs(q.scene)], [1, 4, 500, 500, 800, 200], 'one put in between'); same(xs(M.removeMoment(q.scene, 1)), [500, 800, 200], 'and taken out'); same(xs(M.removeMoment(s, 1)), [500, 200], 'the middle one gone'); const nf = M.removeMoment(s, 0); same([...xs(nf), nf.moments[0].at, nf.moments[1].at], [800, 200, 0, 1.7], 'the first gone'); same(E.valueAt(E.findNode(nf, C), 'transform.x', 0.5), 800, 'still at rest');
  q = M.fitMoments(s, 1.7); same([q.moments[2].at, q.moments[1].at], [1.7, 0.85], 'into less room'); same(xs(q), [500, 800, 200], 'places'); clean(q);
  let id; let a = on(s, 1, (z) => { const r = E.addNode(z, {}); id = r.id; return r.scene; }); a = M.setMoment(a, 1, { move: 1.5 }); same([E.findNode(a, id).in, ...M.presence(a, id)], [1, false, true, true], 'what came in still does'); a = M.removeMoment(a, 0); same(M.presence(a, id), [true, true], 'in from the first now'); ok(E.findNode(a, id).in === undefined, 'no start of its own');
  a = on(s, 1, (z) => { const r = E.addNode(z, {}); id = r.id; return r.scene; }); a = on(a, 2, (z) => removeParts(z, [id])); ok(!E.findNode(M.removeMoment(a, 1), id), 'only there in the moment that went: gone with it');
}
{ // One after another: each moves in its turn, all are there when it has arrived.
  let s = three(); s = set(s, 1, C, 'transform.x', 800); s = set(s, 1, W, 'transform.x', 200); s = M.setMoment(s, 1, { apart: true }); const [a, b] = [C, W].map((id) => E.findNode(s, id).transform.x.k); ok(a[0].t === 1 && a[1].t < b[1].t && b[0].t > a[0].t && Math.abs(b[1].t - 1.7) < 0.01, 'in turn'); same([seq(s, C, 'transform.x'), seq(s, W, 'transform.x')], [[500, 800, 800], [500, 200, 200]], 'the same places');
  s = set(s, 1, C, 'transform.y', 100); same(E.findNode(s, C).transform.y.k.map((k) => k.t), E.findNode(s, C).transform.x.k.map((k) => k.t), 'a part moves as one'); s = M.setMoment(s, 1, { apart: false }); same(E.findNode(s, W).transform.x.k.map((k) => k.t), [1, 1.7], 'all at once again'); clean(s);
}
{ // Keys made by hand are the maker's: an edit adds a key as it always did, and they move with the moments round them.
  let s = E.writeKeys(three(), C, 'transform.rotation', [{ t: 0.2, v: 0 }, { t: 0.6, v: 40 }], 0.2, 0.6); const raw = JSON.stringify(E.findNode(s, C).transform.rotation); s = set(s, 1, C, 'transform.x', 800); ok(JSON.stringify(E.findNode(s, C).transform.rotation) === raw, 'left alone'); const t = set(s, 1, C, 'transform.rotation', 90); ok(E.findNode(t, C).transform.rotation.k.length === 3, 'a key more, no more'); const m = M.setMoment(s, 1, { stay: 2 }); same(E.findNode(m, C).transform.rotation.k.map((k) => k.t), [0.4, 1.2], 'and carried along');
}
{ // The backdrop: new here it fades in, its colour changes from here.
  let s = on(three(), 1, (q) => ({ ...q, background: { color: '#112233', opacity: 1 } })); const o = (q) => q.moments.map((m) => E.valueAt({ background: q.background }, 'background.opacity', m.at)); same(o(s), [0, 1, 1], 'in from here'); s = on(s, 2, (q, t) => ({ ...q, background: { ...q.background, color: '#FF0000' } })); same(s.moments.map((m) => E.valueAt({ background: s.background }, 'background.color', m.at)), ['#112233', '#112233', '#FF0000'], 'another colour'); const { background: _b, ...none } = s; same(o(M.keepMoments(s, none, 3.4)), [0, 1, 0], 'taken away here'); clean(s);
}
{ // With one moment, or none, an edit is only an edit. Bad lists are mended.
  const s = first; ok(M.keepMoments(s, E.setValue(s, C, 'transform.x', 3, 2), 2).nodes[0].transform.x === 3, 'one moment'); const { moments: _m, ...plain } = s; const e = E.setValue(plain, C, 'transform.x', 3, 0); ok(M.keepMoments(plain, e, 0) === e, 'none');
  same(M.normalizeMoments([{ at: 5 }, { at: 1, move: 9 }, null, { at: 0.5 }]).map((m) => [m.at, m.move]), [[0, 0], [1, 1], [1.1, 0.1]], 'in order, none before the last'); ok(M.normalizeMoments([]) === null && M.normalizeMoments('x') === null, 'nothing is nothing'); ok(!M.stopMoments(three()).moments, 'and they can go');
  let many = first; for (let i = 0; i < 60; i += 1) many = M.addMoment(many).scene; ok(many.moments.length === M.MAX_MOMENTS, 'not without end');
  const list = three().moments; same([0, 0.9, 1.2, 1.7, 2.5, 9].map((t) => M.momentAt(list, t)), [0, 0, 1, 1, 1, 2], 'which one the playhead is on'); ok(M.onTheWay(list, 1.3) && !M.onTheWay(list, 1.7) && !M.onTheWay(list, 0.5), 'and whether it is on its way');
}
{ // Any order of edits: every moment keeps saying what it was last told, however long it goes on.
  let seed = 7; const rnd = (k) => { seed = (seed * 16807) % 2147483647; return seed % k; };
  for (let round = 0; round < 30; round += 1) {
    let s = three(); s = M.addMoment(s).scene; let want = s.moments.map(() => 500);
    for (let step = 0; step < 25; step += 1) { const i = rnd(s.moments.length); const v = 10 * rnd(90) + 5; const old = want[i];
      if (rnd(6) === 0) s = M.setMoment(s, i, { [['move', 'stay'][rnd(2)]]: 0.2 + rnd(10) / 5 }); else if (rnd(8) === 0) s = M.setMoment(s, i, { apart: rnd(2) === 0 });
      else if (rnd(10) === 0 && s.moments.length < 7) { s = M.addMoment(s, i).scene; want.splice(i + 1, 0, old); } else if (rnd(12) === 0 && s.moments.length > 2) { s = M.removeMoment(s, i); want = want.filter((_, q) => q !== i); }
      else { s = set(s, i, C, 'transform.x', v); for (let q = i; q < want.length && want[q] === old; q += 1) want[q] = v; }
      assert.deepEqual(seq(s, C, 'transform.x'), want, `round ${round}, step ${step}`); }
    n += 1; clean(s);
  }
}
console.log(`Moments: ${n} checks passed`);
