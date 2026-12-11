/**
 * EDITING A MOTION BY HAND (Motion Studio, Stage 3 — shared/motionStudio/edit.js):
 * keyframes like After Effects (diamond, auto-key once animated, move, curve,
 * delete), a shape that morphs when another is picked at a keyframe, the tree
 * (add, duplicate, reorder, reparent keeping its place on screen, delete with
 * its references), a drawn path that a part then rides, and nothing mutated.
 * Rendered checks on @napi-rs/canvas where it matters.
 */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import {
  valueAt, setValue, toggleKey, hasKeyAt, isAnimated, moveKey, setKeyEasing, deleteKey, animatedProps, neighbourKey,
  addNode, removeNode, duplicateNode, moveNodeOrder, setParent, setNodeFields, nodeFrame, outline,
  pathFromPoints, followDrawnPath, stopFollowing, defaultSpec, findNode, screenDeltaToLocal
} from '../shared/motionStudio/edit.js';
import { normalizeScene, evaluateScene, drawMotionScene } from '../shared/motionStudio/index.js';
import { normalizeMotionLayer } from '../shared/motionLayer.js';

if (typeof globalThis.Path2D !== 'function') globalThis.Path2D = Path2D;
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;
console.log('--- Motion Studio: editing by hand ---');

const empty = normalizeScene({ width: 1080, height: 1920, nodes: [] });
const deepFreeze = (o) => { if (o && typeof o === 'object') { Object.freeze(o); Object.values(o).forEach(deepFreeze); } return o; };

// 1. Keyframes.
{
  let { scene, id } = addNode(empty, { kind: 'shape', shapeType: 'ellipse' });
  deepFreeze(scene); // every edit returns a new scene; none mutates its input
  ok(findNode(scene, id).transform.x === 540 && findNode(scene, id).transform.y === 960, 'a new part starts in the middle');
  let s = setValue(scene, id, 'transform.x', 100, 1);
  ok(valueAt(findNode(s, id), 'transform.x', 0) === 100 && !isAnimated(findNode(s, id), 'transform.x'), 'not animated: a change just changes it');
  s = toggleKey(s, id, 'transform.x', 0);
  ok(isAnimated(findNode(s, id), 'transform.x') && hasKeyAt(findNode(s, id), 'transform.x', 0), 'the diamond starts animating with a key at the playhead');
  s = setValue(s, id, 'transform.x', 700, 2);
  ok(hasKeyAt(findNode(s, id), 'transform.x', 2), 'once animated, a change at another time writes a keyframe there');
  ok(near(valueAt(findNode(s, id), 'transform.x', 1), 400, 60) && valueAt(findNode(s, id), 'transform.x', 1) > 100, 'and it moves in between');
  s = setValue(s, id, 'transform.x', 650, 2);
  ok(findNode(s, id).transform.x.k.length === 2 && valueAt(findNode(s, id), 'transform.x', 2) === 650, 'a change on a key updates that key');
  s = setKeyEasing(s, id, 'transform.x', 2, 'linear');
  ok(near(valueAt(findNode(s, id), 'transform.x', 1), 375), 'the curve into a key shapes the motion (linear: halfway at half time)');
  s = moveKey(s, id, 'transform.x', 2, 3);
  ok(hasKeyAt(findNode(s, id), 'transform.x', 3) && !hasKeyAt(findNode(s, id), 'transform.x', 2), 'a key moves in time');
  ok(neighbourKey(findNode(s, id), 1, 1) === 3 && neighbourKey(findNode(s, id), 1, -1) === 0, 'previous / next keyframe');
  s = toggleKey(s, id, 'transform.x', 1.5);
  ok(findNode(s, id).transform.x.k.length === 3, 'the diamond between keys adds one holding the value there');
  s = deleteKey(deleteKey(deleteKey(s, id, 'transform.x', 1.5), id, 'transform.x', 3), id, 'transform.x', 0);
  ok(!isAnimated(findNode(s, id), 'transform.x') && typeof findNode(s, id).transform.x === 'number', 'removing the last key leaves it fixed');
  ok(animatedProps(findNode(s, id)).length === 0, 'and nothing is listed as animated');
  // Colours keyframe and blend.
  s = toggleKey(s, id, 'fill.color', 0);
  s = setValue(s, id, 'fill.color', '#FF0000', 0);
  s = setValue(s, id, 'fill.color', '#0000FF', 1);
  const mid = valueAt(findNode(s, id), 'fill.color', 0.5);
  ok(/^#[0-9A-F]{6}$/i.test(mid) && mid.toUpperCase() !== '#FF0000' && mid.toUpperCase() !== '#0000FF', `colours blend between keys (${mid})`);
}
console.log('  keyframes: diamond, auto-key, move, curve, delete');

// 2. A shape picked at a keyframe MORPHS.
{
  let { scene, id } = addNode(empty, { kind: 'shape', shapeType: 'ellipse' });
  scene = toggleKey(scene, id, 'shape', 0);
  scene = setValue(scene, id, 'shape', defaultSpec('star', 400), 1);
  const at = (t) => evaluateScene(scene, t).resolved.get(id);
  ok(at(0).spec.type === 'ellipse' && at(1).spec.type === 'star', 'circle at the first key, star at the second');
  ok(at(0.5).spec.type === 'svg' && at(0.5).d.length > 20, 'a morphing outline in between');
  scene = setValue(scene, id, 'shape.w', 600, 1);
  ok(valueAt(findNode(scene, id), 'shape.w', 1) === 600 && valueAt(findNode(scene, id), 'shape', 1).type === 'star', 'its size edits inside the shape key');
  // Rendered: half-way it is neither the circle nor the star (pixels differ from both).
  const render = (t) => { const c = createCanvas(270, 480); drawMotionScene(c.getContext('2d'), scene, { width: 270, height: 480, time: t }); return c.getContext('2d').getImageData(0, 0, 270, 480).data; };
  const diff = (a, b) => { let n = 0; for (let i = 3; i < a.length; i += 4) if ((a[i] > 128) !== (b[i] > 128)) n++; return n; };
  const r0 = render(0); const rh = render(0.5); const r1 = render(1);
  ok(diff(r0, rh) > 200 && diff(rh, r1) > 200, 'drawn, the in-between differs from both ends');
}
console.log('  picking another shape at a keyframe morphs into it');

// 3. The tree.
{
  let { scene, id: group } = addNode(empty, { kind: 'group' });
  let r = addNode(scene, { kind: 'shape', shapeType: 'rect', parent: group }); scene = r.scene; const box = r.id;
  r = addNode(scene, { kind: 'text' }); scene = r.scene; const words = r.id;
  ok(findNode(scene, box).parent === group && findNode(scene, box).transform.x === 0, 'a part added inside a group sits at its middle');
  ok(outline(scene).map((row) => row.depth).join() === '0,1,0', 'the outline gives each part its depth');
  // Reparenting keeps the place on screen.
  scene = setValue(scene, group, 'transform.x', 300, 0);
  scene = setValue(scene, group, 'transform.rotation', 90, 0);
  const before = nodeFrame(scene, words, 0).origin;
  scene = setParent(scene, words, group, 0);
  const after = nodeFrame(scene, words, 0).origin;
  ok(findNode(scene, words).parent === group && near(before[0], after[0], 0.2) && near(before[1], after[1], 0.2), 'put inside a moved, turned group, it stays where it was on screen');
  ok(scene.nodes.findIndex((n) => n.id === group) < scene.nodes.findIndex((n) => n.id === words), 'a parent stays before its children');
  ok(setParent(scene, group, words, 0) === scene, 'a part cannot go inside its own child');
  // Order among siblings.
  const order = (s) => s.nodes.filter((n) => n.parent === group).map((n) => n.id).join();
  const o1 = order(scene);
  scene = moveNodeOrder(scene, box, 'up');
  ok(order(scene) !== o1 && order(scene).split(',').pop() === box, 'bring forward: drawn after its sibling');
  // Duplicate a subtree, then delete with references cleared.
  r = duplicateNode(scene, group); scene = r.scene;
  const copy = findNode(scene, r.id);
  ok(copy && copy.name.endsWith('copy') && scene.nodes.filter((n) => n.parent === r.id).length === 2, 'duplicate copies the part and what is inside it');
  r = addNode(scene, { kind: 'media' }); scene = setNodeFields(r.scene, r.id, { matte: box });
  scene = removeNode(scene, group);
  ok(!findNode(scene, group) && !findNode(scene, box) && !findNode(scene, words), 'delete removes the part and what is inside it');
  ok(!findNode(scene, r.id).matte, 'and a part seen through it is seen whole again');
  // Helpers.
  scene = setNodeFields(scene, r.id, { visible: false });
  ok(findNode(scene, r.id).visible === false, 'hide on the video');
  scene = setNodeFields(scene, r.id, { visible: true });
  ok(findNode(scene, r.id).visible === undefined, 'and show again');
  // A move on screen inside a turned parent.
  const [lx, ly] = screenDeltaToLocal([0, 1, -1, 0, 0, 0], 10, 0);
  ok(near(lx, 0) && near(ly, -10), 'a drag across the screen inside a parent turned 90° moves it along its own axis');
}
console.log('  the tree: add, reparent in place, order, duplicate, delete, hide');

// 4. A path drawn on the video, and the part riding it.
{
  const pts = []; for (let i = 0; i <= 60; i++) pts.push([100 + i * 14 + Math.sin(i) * 2, 1500 - Math.sin((i / 60) * Math.PI) * 700]);
  const d = pathFromPoints(pts, 6);
  ok(d.startsWith('M') && (d.match(/C/g) || []).length < 20, `a wobbly stroke becomes a smooth path of few curves (${(d.match(/C/g) || []).length})`);
  ok(pathFromPoints([[5, 5]]) === '' && pathFromPoints([[5, 5], [5.2, 5.1]]) === '', 'a tap is not a path');
  let { scene, id } = addNode(empty, { kind: 'shape', shapeType: 'ellipse' });
  scene = setValue(scene, id, 'transform.x', 999, 0);
  let r = followDrawnPath(scene, id, d, 0.5, 2);
  scene = r.scene;
  const helper = findNode(scene, r.pathId);
  ok(helper && helper.visible === false && helper.drawnFor === id, 'the path is a hidden helper part');
  ok(findNode(scene, id).transform.x === 0 && findNode(scene, id).follow.target === r.pathId, 'the part rides it, its own position zeroed');
  const o = (t) => nodeFrame(scene, id, t).origin;
  ok(near(o(0.5)[0], 100, 4) && near(o(0.5)[1], 1500, 4), 'at the start time it is at the start of the stroke');
  ok(near(o(2.5)[0], 940, 6) && near(o(2.5)[1], 1500, 6), 'two seconds later at its end');
  ok(o(1.5)[1] < 1000, 'and over the top of the arc in between');
  // Survives saving (normalize keeps the helper link).
  const saved = normalizeMotionLayer({ id: 'm', start: 0, end: 5, scene });
  ok(findNode(saved.scene, r.pathId)?.drawnFor === id, 'kept through saving and loading');
  // Redraw replaces; stop following keeps the place and removes the drawn path.
  r = followDrawnPath(scene, id, 'M0,0 L500,0', 0, 1); scene = r.scene;
  ok(scene.nodes.filter((n) => n.drawnFor === id).length === 1, 'drawing again replaces the old path');
  const where = nodeFrame(scene, id, 0.5).origin;
  scene = stopFollowing(scene, id, 0.5);
  ok(!findNode(scene, id).follow && !scene.nodes.some((n) => n.drawnFor === id), 'stop following: the path goes');
  const still = nodeFrame(scene, id, 0.5).origin;
  ok(near(where[0], still[0], 0.2) && near(where[1], still[1], 0.2), 'and the part stays where it was');
}
console.log('  a path drawn on the video, ridden, redrawn, let go');

// 5. A ready-made motion turned into parts keeps drawing the same.
{
  const recipeLayer = normalizeMotionLayer({ recipe: 'reveal', start: 0, end: 4 });
  const { MOTION_RECIPES } = await import('../shared/motionLayer.js');
  const built = normalizeScene(MOTION_RECIPES.reveal.build(recipeLayer.params, { width: 1080, height: 1920 }));
  const parts = normalizeMotionLayer({ ...recipeLayer, recipe: null, params: {}, scene: JSON.parse(JSON.stringify(built)) });
  ok(parts.recipe === null && parts.scene.nodes.length === built.nodes.length, 'a ready-made motion becomes its parts');
  const draw = (sc) => { const c = createCanvas(108, 192); drawMotionScene(c.getContext('2d'), sc, { width: 108, height: 192, time: 1.5 }); return c.toBuffer('image/png').toString('base64'); };
  ok(draw(parts.scene) === draw(built), 'and draws exactly as before');
}
console.log('  a ready-made motion turned into parts draws the same');

console.log(`\n✓ Motion Studio editing: ${checks} checks passed`);
