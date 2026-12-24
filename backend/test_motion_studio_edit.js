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
  pathFromPoints, followDrawnPath, stopFollowing, defaultSpec, findNode, screenDeltaToLocal,
  shiftKeys, shiftedPicks, clampShift, deleteKeys, setKeysEasing, copyKeys, pasteKeys, applyAnimationPreset, ANIMATION_PRESETS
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

// 6. Many keys at once (the Motion Studio page's timeline, V2.9.33).
{
  let { scene, id: a } = addNode(empty, { kind: 'shape', shapeType: 'ellipse' });
  let r = addNode(scene, { kind: 'shape', shapeType: 'rect' }); scene = r.scene; const b = r.id;
  scene = setValue(toggleKey(scene, a, 'transform.x', 0), a, 'transform.x', 0, 0);
  scene = setValue(toggleKey(scene, a, 'transform.x', 1), a, 'transform.x', 100, 1);
  scene = toggleKey(scene, a, 'transform.x', 2);
  scene = setValue(toggleKey(scene, b, 'transform.opacity', 0.5), b, 'transform.opacity', 0.2, 0.5);
  scene = toggleKey(scene, b, 'transform.opacity', 1.5);
  deepFreeze(scene);
  const picks = [{ id: a, root: 'transform.x', t: 1 }, { id: b, root: 'transform.opacity', t: 0.5 }];
  const moved = shiftKeys(scene, picks, 0.25, 3);
  ok(hasKeyAt(findNode(moved, a), 'transform.x', 1.25) && !hasKeyAt(findNode(moved, a), 'transform.x', 1), 'picked keys move together (part one)');
  ok(hasKeyAt(findNode(moved, b), 'transform.opacity', 0.75) && near(valueAt(findNode(moved, b), 'transform.opacity', 0.75), 0.2), 'and part two, keeping its value');
  ok(hasKeyAt(findNode(moved, a), 'transform.x', 0) && hasKeyAt(findNode(moved, a), 'transform.x', 2), 'keys not picked stay put');
  ok(near(clampShift(picks, -5, 3), -0.5), 'they cannot move before the start');
  ok(near(clampShift(picks, 5, 3), 2), 'or past the end');
  const over = shiftKeys(scene, [{ id: a, root: 'transform.x', t: 1 }], 1, 3);
  ok(animatedProps(findNode(over, a))[0].keys.length === 2 && near(valueAt(findNode(over, a), 'transform.x', 2), 100), 'a key landing on another replaces it');
  ok(shiftedPicks(picks, 0.25, 3).every((p, i) => near(p.t, picks[i].t + 0.25)), 'the picks follow them');
  const eased = setKeysEasing(scene, picks, 'linear');
  ok(animatedProps(findNode(eased, a))[0].keys.find((k) => near(k.t, 1)).e === 'linear', 'one curve onto every picked key');
  const held = setKeysEasing(scene, [{ id: a, root: 'transform.x', t: 1 }], 'steps(1)');
  ok(near(valueAt(findNode(held, a), 'transform.x', 0.9), 0) && near(valueAt(findNode(held, a), 'transform.x', 1), 100), 'Hold keeps the value, then jumps');
  const gone = deleteKeys(scene, picks);
  ok(!hasKeyAt(findNode(gone, a), 'transform.x', 1) && !hasKeyAt(findNode(gone, b), 'transform.opacity', 0.5), 'picked keys deleted');
  const clip = copyKeys(scene, [{ id: a, root: 'transform.x', t: 1 }, { id: a, root: 'transform.x', t: 2 }]);
  ok(clip && near(clip.keys[0].t, 0) && near(clip.keys[1].t, 1), 'copied keys are timed from the first');
  const pasted = pasteKeys(scene, clip, 0.5, { onto: b, length: 3 });
  ok(hasKeyAt(findNode(pasted.scene, b), 'transform.x', 0.5) && near(valueAt(findNode(pasted.scene, b), 'transform.x', 0.5), 100), 'keys from one part paste onto another at the playhead');
  ok(pasted.picks.length === 2 && pasted.picks.every((p) => p.id === b), 'and come back picked');
  const both = copyKeys(scene, picks);
  const back = pasteKeys(scene, both, 2, { onto: b, length: 3 });
  ok(hasKeyAt(findNode(back.scene, a), 'transform.x', 2.5) && hasKeyAt(findNode(back.scene, b), 'transform.opacity', 2), 'keys from several parts go back onto their own parts');
  ok(pasteKeys(scene, null, 1).scene === scene && shiftKeys(scene, [], 1) === scene, 'nothing to do changes nothing');
}
console.log('  many keyframes moved, eased, held, deleted, copied and pasted together');

// 7. Effects, blending and one-click animations (V2.9.33), drawn by the export's own renderer.
{
  const base = normalizeScene({ width: 200, height: 200, nodes: [] });
  let { scene, id } = addNode(base, { kind: 'shape', shapeType: 'rect', colour: '#FFFFFF' });
  scene = setValue(scene, id, 'transform.x', 100, 0); scene = setValue(scene, id, 'transform.y', 100, 0);
  scene = setValue(scene, id, 'shape', { type: 'rect', w: 80, h: 80, r: 0 }, 0);
  const px = (sc, x, y, bg = '#000000') => {
    const c = createCanvas(200, 200); const ctx = c.getContext('2d');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 200, 200);
    drawMotionScene(ctx, normalizeScene(sc), { width: 200, height: 200, time: 0.5 });
    return Array.from(ctx.getImageData(x, y, 1, 1).data);
  };
  ok(px(scene, 100, 100)[0] === 255 && px(scene, 55, 100)[0] === 0, 'a plain square: hard edge');
  const blurred = setValue(scene, id, 'effects.blur', 12, 0);
  ok(px(blurred, 55, 100)[0] > 10 && px(blurred, 62, 100)[0] < 250, 'blurred: soft on both sides of the edge');
  const shadowed = setValue(setValue(setValue(scene, id, 'effects.shadowOpacity', 1, 0), id, 'effects.shadowColor', '#FF0000', 0), id, 'effects.shadowY', 30, 0);
  const below = px(shadowed, 100, 155);
  ok(below[0] > 100 && below[1] < 60, 'a red shadow falls below it');
  const glowing = setValue(setValue(scene, id, 'effects.glow', 20, 0), id, 'effects.glowColor', '#00FF00', 0);
  ok(px(glowing, 100, 145)[1] > 30, 'a green glow around it');
  const mult = setNodeFields(scene, id, { blend: 'multiply' });
  const onRed = px(mult, 100, 100, '#FF0000');
  ok(onRed[0] === 255 && onRed[1] === 0, 'multiply: white on red stays red');
  ok(normalizeScene({ width: 10, height: 10, nodes: [{ kind: 'shape', blend: 'nonsense', effects: { blur: 3 } }] }).nodes[0].blend === undefined, 'an unknown blend mode is dropped');
  // Animated blur, and the animations.
  const blurKeys = applyAnimationPreset(scene, id, 'blur-in', { t: 0, length: 2 });
  ok(near(valueAt(findNode(blurKeys, id), 'effects.blur', 0), 40) && near(valueAt(findNode(blurKeys, id), 'effects.blur', 0.6), 0), 'Blur in: from 40 px to sharp');
  const pop = applyAnimationPreset(scene, id, 'pop-in', { t: 0.5, length: 2 });
  ok(near(valueAt(findNode(pop, id), 'transform.scale', 0.5), 0) && near(valueAt(findNode(pop, id), 'transform.scale', 1.1), 1), 'Pop in: from nothing to its size');
  ok(near(valueAt(findNode(pop, id), 'transform.opacity', 1.1), 1), 'and fully seen');
  const out = applyAnimationPreset(scene, id, 'slide-out', { t: 1, length: 2 });
  ok(near(valueAt(findNode(out, id), 'transform.x', 1), 100) && valueAt(findNode(out, id), 'transform.x', 1.6) > 120, 'Slide out: from where it is, away');
  const spin = applyAnimationPreset(scene, id, 'spin', { t: 0, length: 4 });
  ok(near(valueAt(findNode(spin, id), 'transform.rotation', 4), 720), 'Spin: whole turns to the end');
  const blink = applyAnimationPreset(scene, id, 'blink', { t: 0, length: 2 });
  ok(near(valueAt(findNode(blink, id), 'transform.opacity', 0.6), 0) && near(valueAt(findNode(blink, id), 'transform.opacity', 1.1), 1), 'Blink: on and off, no fading');
  const late = applyAnimationPreset(scene, id, 'fade-in', { t: 1.9, length: 2 });
  ok(animatedProps(findNode(late, id))[0].keys.every((k) => k.t <= 2), 'nothing goes past the end of the motion');
  ANIMATION_PRESETS.forEach((pr) => { const r2 = applyAnimationPreset(scene, id, pr.id, { t: 0.2, length: 3 }); ok(r2 !== scene || pr.needs, `${pr.label} does something`); });
}
console.log('  effects (blur, shadow, glow), blend modes and one-click animations, drawn');


// --- 8. Nothing locked: turn into, morph into, a background (V2.9.33) -------------------------
{
  const { turnNodeInto, morphNodeInto, partSize, TURN_INTO_OPTIONS, updateNode } = await import('../shared/motionStudio/edit.js');
  let r = addNode({ width: 1080, height: 1920, nodes: [] }, { kind: 'shape', shapeType: 'ellipse', colour: '#FF0000' });
  let scene = r.scene; const id = r.id;
  scene = updateNode(scene, id, (nd) => ({ ...nd, transform: { ...nd.transform, x: { k: [{ t: 0, v: 100 }, { t: 1, v: 400 }] } }, effects: { glow: 12 }, code: { 'transform.y': 'value + 1', 'fill.color': '"#00FF00"' } }));
  const before = findNode(scene, id);
  const asText = turnNodeInto(scene, id, 'text', 0);
  const tn = findNode(asText, id);
  ok(tn.kind === 'text' && tn.text.color === '#FF0000' && !tn.shape && !tn.fill, 'a circle becomes text in its colour, with no shape left over');
  ok(JSON.stringify(tn.transform) === JSON.stringify(before.transform), 'and keeps where it is and how it moves (its keys)');
  ok(tn.effects?.glow === 12, 'and its effects');
  ok(tn.code['transform.y'] && !tn.code['fill.color'], 'code on a setting it no longer has goes; the rest stays');
  const asStar = turnNodeInto(asText, id, 'shape:star', 0);
  ok(findNode(asStar, id).shape.type === 'star' && findNode(asStar, id).fill.color === '#FF0000', 'text becomes a star in its colour');
  const asVideo = turnNodeInto(asStar, id, 'media', 0);
  ok(findNode(asVideo, id).media?.source === 'video' && !findNode(asVideo, id).fill, 'a shape becomes the video');
  ok(turnNodeInto(asStar, id, 'shape:star', 0) === asStar, 'turning into what it already is changes nothing');
  // A part seen through this shape lets go when it stops being a shape.
  const withMatte = { ...asStar, nodes: [...asStar.nodes, { id: 'seen', name: 'Seen', kind: 'media', parent: null, matte: id, transform: {}, media: { source: 'video' } }] };
  ok(!findNode(turnNodeInto(withMatte, id, 'text', 0), 'seen').matte, 'a matte that stops being a shape is let go');
  ok(TURN_INTO_OPTIONS.length === 8, 'eight things to turn into (Icon added in V2.9.66)');
  // Morph into, in one click.
  const morphed = morphNodeInto(asStar, id, 'polygon', 1, { duration: 0.6, length: 5 });
  const keys = findNode(morphed, id).shape.k;
  ok(keys.length === 2 && keys[0].t === 1 && near(keys[1].t, 1.6) && keys[1].v.type === 'polygon', 'morph: from the star at the playhead to a hexagon 0.6 s later');
  ok(partSize(findNode(morphed, id), 1.6).w === partSize(findNode(asStar, id), 0).w, 'it keeps its footprint');
  ok(findNode(morphNodeInto(asStar, id, 'rect', 4.8, { duration: 0.6, length: 5 }), id).shape.k.at(-1).t <= 5, 'never past the end of the motion');
  // The background: kept by normalizeScene, drawn behind every part, animatable.
  const bgScene = normalizeScene({ width: 100, height: 100, background: { color: { k: [{ t: 0, v: '#000000' }, { t: 2, v: '#0000FF' }] }, opacity: 1 }, nodes: [] });
  ok(bgScene.background && bgScene.background.opacity === 1, 'a background survives cleaning');
  const c = createCanvas(100, 100); const cx = c.getContext('2d');
  drawMotionScene(cx, bgScene, { width: 100, height: 100, time: 2 });
  const px = cx.getImageData(50, 50, 1, 1).data;
  ok(px[2] > 240 && px[0] < 10 && px[3] === 255, 'drawn: blue at 2 s');
  const cx2 = createCanvas(100, 100).getContext('2d');
  drawMotionScene(cx2, bgScene, { width: 100, height: 100, time: 1 });
  const mid = cx2.getImageData(50, 50, 1, 1).data;
  ok(mid[2] > 100 && mid[2] < 160, 'and half way there at 1 s');
  ok(!normalizeScene({ width: 100, height: 100, nodes: [] }).background, 'no background: see-through');
}
console.log('  nothing locked: turn into, morph into, a background');

// --- 9. Pictures, gradients and letters (V2.9.34) ---------------------------------------------
{
  const { morphNodeInto, updateNode } = await import('../shared/motionStudio/edit.js');
  const { motionLayerPictureAssets, motionPictureId, motionPictureSource } = await import('../shared/motionLayer.js');
  ok(motionPictureId('image:abc') === 'abc' && motionPictureId('video') === null && motionPictureSource('abc') === 'image:abc', 'a picture source names its asset');
  // A green picture (a canvas stands in for a decoded file), resolved by the sources like the export does.
  const pic = createCanvas(20, 10); const pcx = pic.getContext('2d'); pcx.fillStyle = '#00FF00'; pcx.fillRect(0, 0, 20, 10);
  const media = (src) => (motionPictureId(src) === 'logo' ? { image: pic, width: 20, height: 10 } : null);
  // A media part showing it.
  const partScene = normalizeScene({ width: 100, height: 100, nodes: [{ id: 'p', name: 'Logo', kind: 'media', transform: { x: 50, y: 50 }, media: { source: 'image:logo', w: 40, h: 20, fit: 'stretch' } }] });
  const c1 = createCanvas(100, 100).getContext('2d');
  drawMotionScene(c1, partScene, { width: 100, height: 100, time: 0, sources: { media } });
  const g = c1.getImageData(50, 50, 1, 1).data;
  ok(g[1] > 240 && g[0] < 10 && g[3] === 255, 'a media part shows a picture from Media');
  ok(c1.getImageData(5, 5, 1, 1).data[3] === 0, 'only where the part is');
  // A circle filled with it.
  let r = addNode({ width: 100, height: 100, nodes: [] }, { kind: 'shape', shapeType: 'ellipse', colour: '#FF0000' });
  const filled = updateNode(r.scene, r.id, (nd) => ({ ...nd, fill: { ...nd.fill, media: 'image:logo' } }));
  const c2 = createCanvas(100, 100).getContext('2d');
  drawMotionScene(c2, filled, { width: 100, height: 100, time: 0, sources: { media } });
  const f = c2.getImageData(50, 50, 1, 1).data;
  ok(f[1] > 240 && f[0] < 10, 'a shape filled with a picture shows the picture, not its colour');
  // Listed for the export, the restore and Media, once each, background included.
  const assets = motionLayerPictureAssets([{ scene: { ...filled, background: { picture: 'image:bg' }, nodes: [...filled.nodes, ...partScene.nodes] } }, { enabled: false, scene: { nodes: [{ media: { source: 'image:off' } }] } }]);
  ok(JSON.stringify(assets.map((a) => a.assetId).sort()) === JSON.stringify(['bg', 'logo']), `every picture listed once, switched-off layers left out (${assets.map((a) => a.assetId)})`);
  // Backgrounds: a gradient top to bottom; a picture over its colour.
  const grad = normalizeScene({ width: 100, height: 100, background: { color: '#FF0000', color2: '#0000FF', angle: 180, opacity: 1 }, nodes: [] });
  const c3 = createCanvas(100, 100).getContext('2d');
  drawMotionScene(c3, grad, { width: 100, height: 100, time: 0 });
  const top = c3.getImageData(50, 2, 1, 1).data; const bottom = c3.getImageData(50, 97, 1, 1).data;
  ok(top[0] > 230 && top[2] < 25 && bottom[2] > 230 && bottom[0] < 25, `a gradient background runs red to blue down the frame (${[...top].slice(0, 3)} → ${[...bottom].slice(0, 3)})`);
  const sideways = normalizeScene({ width: 100, height: 100, background: { color: '#FF0000', color2: '#0000FF', angle: 90, opacity: 1 }, nodes: [] });
  const c4 = createCanvas(100, 100).getContext('2d');
  drawMotionScene(c4, sideways, { width: 100, height: 100, time: 0 });
  ok(c4.getImageData(2, 50, 1, 1).data[0] > 230 && c4.getImageData(97, 50, 1, 1).data[2] > 230, 'at 90° it runs left to right');
  const picBg = normalizeScene({ width: 100, height: 100, background: { color: '#FF0000', picture: 'image:logo', opacity: 1 }, nodes: [] });
  const c5 = createCanvas(100, 100).getContext('2d');
  drawMotionScene(c5, picBg, { width: 100, height: 100, time: 0, sources: { media } });
  ok(c5.getImageData(50, 50, 1, 1).data[1] > 240 && c5.getImageData(2, 2, 1, 1).data[1] > 240, 'a picture background covers the frame');
  const c6 = createCanvas(100, 100).getContext('2d');
  drawMotionScene(c6, picBg, { width: 100, height: 100, time: 0, sources: { media: () => null } });
  ok(c6.getImageData(50, 50, 1, 1).data[0] > 240, 'its colour shows until the picture has loaded');
  // Morph into a letter, and a letter into another.
  const toA = morphNodeInto(r.scene, r.id, 'glyph', 0.5, { char: 'A', length: 5 });
  const kA = findNode(toA, r.id).shape.k;
  ok(kA.length === 2 && kA[1].v.type === 'glyph' && kA[1].v.char === 'A' && near(kA[1].t, 1.1), 'a circle morphs into the letter A from the playhead');
  const toB = morphNodeInto(toA, r.id, 'glyph', 2, { char: 'B', length: 5 });
  ok(findNode(toB, r.id).shape.k.at(-1).v.char === 'B', 'and A into B');
  ok(morphNodeInto(toA, r.id, 'glyph', 2, { char: '  ', length: 5 }) === toA, 'no letter typed: nothing changes');
  ok(morphNodeInto(toB, r.id, 'glyph', 3, { char: 'B', length: 5 }) === toB, 'the letter it already is: nothing changes');
}
console.log('  pictures in parts, shapes and backgrounds; gradients; morph into a letter');

console.log(`\n✓ Motion Studio editing: ${checks} checks passed`);
