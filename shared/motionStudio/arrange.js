/**
 * SEVERAL PARTS AT ONCE (V2.9.118): lining them up, spacing them evenly,
 * putting them in a group and taking it apart, moving them together, giving
 * them one animation a moment apart. Pure, like ./edit.js: scene in, scene out.
 *
 * Lining up and spacing move a part's WHOLE movement (every key of where it is),
 * so a part that slides in still slides in, to its new place. The parts of a row or
 * column (./fit.js) are left where the row puts them.
 */
import { isKeyframed, evaluateProp } from './props.js';
import { evaluateScene, apply, invert, multiply } from './scene.js';
import {
  findNode, nodeFrame, subtreeIds, updateNode, setParent, setFlow, setValue, flatten, uniqueId, uniqueName, removeNode, duplicateNode, applyAnimationPreset, valueAt, isAnimated, writeKeys,
  screenDeltaToLocal
} from './edit.js';

const r2 = (v) => Math.round(v * 100) / 100;
/** fn over a plain value, or over the value of every key. */
export const mapProp = (raw, fn) => (isKeyframed(raw) ? { ...raw, k: raw.k.map((key) => ({ ...key, v: fn(key.v) })) } : fn(raw));

/** The picked parts without any that already goes along inside another picked one, in stacking order. */
export function topParts(scene, ids) {
  const set = new Set(ids);
  const inside = (nd) => { for (let p = nd.parent, hops = 0; p && hops < 64; p = findNode(scene, p)?.parent, hops += 1) if (set.has(p)) return true; return false; };
  return scene.nodes.filter((nd) => set.has(nd.id) && !inside(nd)).map((nd) => nd.id);
}

/** The upright box round a part on the frame at t: { x, y, w, h }, in scene px. */
export function boxOnFrame(scene, id, t, sources = {}, now = null) {
  const f = nodeFrame(scene, id, t, sources, now);
  if (!f) return null;
  const xs = f.corners.map((c) => c[0]); const ys = f.corners.map((c) => c[1]);
  const x = Math.min(...xs); const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function boxRound(boxes) {
  const all = boxes.filter(Boolean);
  if (!all.length) return null;
  const x = Math.min(...all.map((b) => b.x)); const y = Math.min(...all.map((b) => b.y));
  return { x, y, w: Math.max(...all.map((b) => b.x + b.w)) - x, h: Math.max(...all.map((b) => b.y + b.h)) - y };
}

/** Moves a part's whole movement by dx, dy in its parent's space. */
export function shiftPart(scene, id, dx, dy) {
  if (!dx && !dy) return scene;
  return updateNode(scene, id, (nd) => ({ ...nd, transform: { ...nd.transform, x: mapProp(nd.transform?.x ?? 0, (v) => r2(v + dx)), y: mapProp(nd.transform?.y ?? 0, (v) => r2(v + dy)) } }));
}

const inRow = (scene, id) => !!findNode(scene, findNode(scene, id)?.parent)?.flow;
/** The picked parts that can be put somewhere: not a camera, nor one its row places. */
export const placeable = (scene, ids) => topParts(scene, ids).filter((id) => findNode(scene, id).kind !== 'camera' && !inRow(scene, id));

/** Moves parts on the frame: `moves` Map(id → [dx, dy]) in scene px. */
function moveOnFrame(scene, moves, t, sources) {
  const { resolved } = evaluateScene(scene, t, sources);
  let next = scene;
  moves.forEach(([dx, dy], id) => {
    if (Math.abs(dx) < 0.005 && Math.abs(dy) < 0.005) return;
    const parent = findNode(scene, id).parent;
    next = shiftPart(next, id, ...screenDeltaToLocal(resolved.get(parent)?.world || [1, 0, 0, 1, 0, 0], dx, dy));
  });
  return next;
}

export const ALIGN_WAYS = ['left', 'center', 'right', 'top', 'middle', 'bottom'];

/**
 * Lines parts up: 'left' 'center' 'right' 'top' 'middle' 'bottom'. To each
 * other (the box round them all), or to the frame (`to: 'frame'`, and always
 * for one part alone).
 */
export function alignParts(scene, ids, how, t = 0, { to = 'parts', sources = {} } = {}) {
  const list = placeable(scene, ids);
  if (!list.length || !ALIGN_WAYS.includes(how)) return scene;
  const now = evaluateScene(scene, t, sources);
  const boxes = new Map(list.map((id) => [id, boxOnFrame(scene, id, t, sources, now)]));
  const all = to === 'frame' || list.length < 2 ? { x: 0, y: 0, w: scene.width, h: scene.height } : boxRound([...boxes.values()]);
  const moves = new Map();
  boxes.forEach((b, id) => {
    if (!b) return;
    const dx = how === 'left' ? all.x - b.x : how === 'right' ? all.x + all.w - b.x - b.w : how === 'center' ? all.x + all.w / 2 - b.x - b.w / 2 : 0;
    const dy = how === 'top' ? all.y - b.y : how === 'bottom' ? all.y + all.h - b.y - b.h : how === 'middle' ? all.y + all.h / 2 - b.y - b.h / 2 : 0;
    moves.set(id, [dx, dy]);
  });
  return moveOnFrame(scene, moves, t, sources);
}

/**
 * The same space between parts, along 'x' or 'y'. With no `gap` the two at the
 * ends stay and the rest share the room (three parts or more); with one, the
 * first stays and the others follow it, that many px apart.
 */
export function spaceParts(scene, ids, axis = 'x', { gap = null, t = 0, sources = {} } = {}) {
  const list = placeable(scene, ids);
  const [at, size] = axis === 'y' ? ['y', 'h'] : ['x', 'w'];
  if (list.length < (gap === null ? 3 : 2)) return scene;
  const now = evaluateScene(scene, t, sources);
  const boxes = list.map((id) => ({ id, b: boxOnFrame(scene, id, t, sources, now) })).filter((e) => e.b).sort((p, q) => p.b[at] + p.b[size] / 2 - q.b[at] - q.b[size] / 2);
  const first = boxes[0].b; const last = boxes[boxes.length - 1].b;
  const room = gap === null ? (last[at] + last[size] - first[at] - boxes.reduce((n, e) => n + e.b[size], 0)) / (boxes.length - 1) : gap;
  let place = first[at];
  const moves = new Map();
  boxes.forEach(({ id, b }) => { const d = place - b[at]; moves.set(id, axis === 'y' ? [0, d] : [d, 0]); place += b[size] + room; });
  return moveOnFrame(scene, moves, t, sources);
}

/** The space between parts now, along the way they are spread out: { axis, gap }, or null for fewer than two. */
export function spaceBetween(scene, ids, t = 0, sources = {}) {
  const list = placeable(scene, ids);
  if (list.length < 2) return null;
  const now = evaluateScene(scene, t, sources);
  const boxes = list.map((id) => boxOnFrame(scene, id, t, sources, now)).filter(Boolean);
  if (boxes.length < 2) return null;
  const spread = (at, size) => { const mids = boxes.map((b) => b[at] + b[size] / 2); return Math.max(...mids) - Math.min(...mids); };
  const axis = spread('y', 'h') > spread('x', 'w') ? 'y' : 'x';
  const [at, size] = axis === 'y' ? ['y', 'h'] : ['x', 'w'];
  const sorted = boxes.sort((a, b) => a[at] + a[size] / 2 - b[at] - b[size] / 2);
  const gaps = sorted.slice(1).map((b, i) => b[at] - sorted[i][at] - sorted[i][size]);
  return { axis, gap: Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) };
}

/** Moves parts together at the playhead (a drag on the video): an animated one gets a key there, as when moved alone. */
export function dragParts(scene, starts, dx, dy, t) {
  let next = scene;
  starts.forEach((s) => {
    const [lx, ly] = screenDeltaToLocal(s.parentWorld, dx, dy);
    next = setValue(next, s.id, 'transform.x', Math.round((s.x + lx) * 10) / 10, t);
    next = setValue(next, s.id, 'transform.y', Math.round((s.y + ly) * 10) / 10, t);
  });
  return next;
}

/** Puts parts in a new group, where they are. Returns { scene, id }. */
export function groupParts(scene, ids, t = 0, { sources = {}, name = 'Group' } = {}) {
  const list = topParts(scene, ids).filter((id) => findNode(scene, id).kind !== 'camera');
  if (!list.length) return { scene, id: null };
  const parents = new Set(list.map((id) => findNode(scene, id).parent || null));
  const parent = parents.size === 1 ? [...parents][0] : null;
  let next = scene;
  if (parents.size > 1) list.forEach((id) => { next = setParent(next, id, null, t, sources); });
  const { resolved } = evaluateScene(next, t, sources);
  const back = invert(parent ? resolved.get(parent).world : [1, 0, 0, 1, 0, 0]);
  const flow = parent && !!findNode(next, parent).flow;
  if (flow) {
    // A row placed them: the group takes one place in it, and holds them as they stood.
    list.forEach((id) => {
      const [x, y] = apply(back, ...nodeFrame(next, id, t, sources).origin);
      if (!isAnimated(findNode(next, id), 'transform.x')) next = setValue(next, id, 'transform.x', r2(x), t);
      if (!isAnimated(findNode(next, id), 'transform.y')) next = setValue(next, id, 'transform.y', r2(y), t);
    });
  }
  const now = { resolved };
  const box = boxRound(list.map((id) => boxOnFrame(next, id, t, sources, flow ? null : now)));
  const [cx, cy] = apply(back, box.x + box.w / 2, box.y + box.h / 2).map(Math.round);
  list.forEach((id) => { next = shiftPart(next, id, -cx, -cy); });
  const id = uniqueId(next, name);
  const group = { id, name: uniqueName(next, name), kind: 'group', parent, transform: { x: flow ? 0 : cx, y: flow ? 0 : cy, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, skewX: 0, opacity: 1, anchorX: 0, anchorY: 0 } };
  // It stands where the front-most of them stood; inside, they keep their order.
  const last = Math.max(...list.map((k) => next.nodes.findIndex((nd) => nd.id === k)));
  const mine = new Set(list);
  const nodes = [];
  next.nodes.forEach((nd, i) => { if (!mine.has(nd.id)) nodes.push(nd); if (i === last) nodes.push(group, ...list.map((k) => ({ ...findNode(next, k), parent: id }))); });
  return { scene: { ...next, nodes: flatten(nodes) }, id };
}

/**
 * Takes a group apart: what was in it stays where it is at t, at the size, turn and
 * opacity the group gave it. What the group itself did (its keys, its effects) goes.
 * Returns { scene, ids }.
 */
export function ungroupPart(scene, id, t = 0, sources = {}) {
  const group = findNode(scene, id);
  const kids = scene.nodes.filter((nd) => nd.parent === id);
  if (group?.kind !== 'group' || !kids.length) return { scene, ids: [] };
  let next = group.flow ? setFlow(scene, id, null, t, sources) : scene;
  const { resolved } = evaluateScene(next, t, sources);
  const up = group.parent ? resolved.get(group.parent)?.world : null;
  const m = multiply(invert(up || [1, 0, 0, 1, 0, 0]), resolved.get(id).world);
  const g = (path) => Number(valueAt(group, path, t));
  const grow = g('transform.scale'); const turn = g('transform.rotation'); const fade = g('transform.opacity');
  kids.forEach(({ id: kid }) => {
    next = updateNode(next, kid, (nd) => {
      const tr = nd.transform || {}; const x = tr.x ?? 0; const y = tr.y ?? 0;
      let place;
      if (Math.abs(m[1]) < 1e-6 && Math.abs(m[2]) < 1e-6) place = { x: mapProp(x, (v) => r2(m[0] * v + m[4])), y: mapProp(y, (v) => r2(m[3] * v + m[5])) };
      else if (!isKeyframed(x) && !isKeyframed(y)) { const [px, py] = apply(m, x, y); place = { x: r2(px), y: r2(py) }; }
      else {
        // A turned group mixes across with up and down: both get a key wherever either had one.
        const all = [...(x.k || []), ...(y.k || [])].sort((a, b) => a.t - b.t).filter((k, i, l) => !i || k.t - l[i - 1].t > 1e-4);
        const at = all.map((k) => ({ k, p: apply(m, Number(evaluateProp(x, k.t)), Number(evaluateProp(y, k.t))) }));
        place = { x: { k: at.map(({ k, p }) => ({ ...k, v: r2(p[0]) })) }, y: { k: at.map(({ k, p }) => ({ ...k, v: r2(p[1]) })) } };
      }
      const times = (raw, by, dflt) => mapProp(raw ?? dflt, (v) => Math.round(v * by * 1000) / 1000);
      return { ...nd, parent: group.parent || null, transform: {
        ...tr, ...place, scale: times(tr.scale, grow, 1), scaleX: times(tr.scaleX, g('transform.scaleX'), 1), scaleY: times(tr.scaleY, g('transform.scaleY'), 1),
        rotation: mapProp(tr.rotation ?? 0, (v) => r2(v + turn)), opacity: times(tr.opacity, fade, 1)
      } };
    });
  });
  return { scene: removeNode({ ...next, nodes: flatten(next.nodes) }, id), ids: kids.map((nd) => nd.id) };
}

/** Copies of several parts, each just above its own. Returns { scene, ids }. */
export function duplicateParts(scene, ids) {
  let next = scene; const made = [];
  topParts(scene, ids).forEach((id) => { const r = duplicateNode(next, id); next = r.scene; made.push(r.id); });
  return { scene: next, ids: made };
}

export function removeParts(scene, ids) {
  let next = scene;
  topParts(scene, ids).forEach((id) => { next = removeNode(next, id); });
  return next;
}

/**
 * One ready animation on several parts, each `apart` seconds after the one before.
 * They go left to right (top to bottom when they stand under each other), or the other way.
 */
export function animateParts(scene, ids, presetId, { t = 0, length = 5, duration = 0.6, apart = 0.1, backwards = false, sources = {} } = {}) {
  const now = evaluateScene(scene, t, sources);
  const list = topParts(scene, ids).map((id) => ({ id, b: boxOnFrame(scene, id, t, sources, now) || { x: 0, y: 0, w: 0, h: 0 } }));
  const mid = (e, at, size) => e.b[at] + e.b[size] / 2;
  const spread = (at, size) => Math.max(...list.map((e) => mid(e, at, size))) - Math.min(...list.map((e) => mid(e, at, size)));
  const [at, size] = list.length && spread('y', 'h') > spread('x', 'w') ? ['y', 'h'] : ['x', 'w'];
  list.sort((a, b) => (mid(a, at, size) - mid(b, at, size)) * (backwards ? -1 : 1));
  let next = scene;
  list.forEach(({ id }, i) => { next = applyAnimationPreset(next, id, presetId, { t: t + i * apart, length, duration }); });
  return next;
}

/** The setting that holds a part's main colour, or null. */
export function colourPath(node, t = 0) {
  if (node?.kind === 'text') return 'text.color';
  if (node?.kind !== 'shape') return null;
  const fill = valueAt(node, 'fill.color', t);
  if (node.fill && fill && fill !== 'none') return 'fill.color';
  return node.stroke ? 'stroke.color' : 'fill.color';
}

/**
 * A pointer goes to a part and presses it: it travels there from where it is,
 * dips, and what it presses dips with it. Starts at t.
 */
export function clickOn(scene, pointer, target, t = 0, { travel = 0.7, length = Infinity, sources = {} } = {}) {
  const p = findNode(scene, pointer);
  if (!p || !findNode(scene, target) || pointer === target || subtreeIds(scene, pointer).has(target)) return scene;
  const start = Math.max(0, Math.min(t, length - travel - 0.35)); const there = start + travel;
  const box = boxOnFrame(scene, target, there, sources); const f = nodeFrame(scene, pointer, start, sources);
  const [dx, dy] = screenDeltaToLocal(f.parentWorld, box.x + box.w * 0.58 - f.origin[0], box.y + box.h * 0.6 - f.origin[1]);
  let next = scene;
  const move = (path, by) => { const v = Number(valueAt(p, path, start)) || 0; next = writeKeys(next, pointer, path, [{ t: start, v }, { t: there, v: r2(v + by), e: 'cubic-in-out' }], start, there); };
  move('transform.x', dx); move('transform.y', dy);
  const press = (id, deep) => {
    const s = Number(valueAt(findNode(scene, id), 'transform.scale', there)) || 1;
    next = writeKeys(next, id, 'transform.scale', [{ t: there, v: s }, { t: there + 0.1, v: Math.round(s * deep * 1000) / 1000, e: 'cubic-out' }, { t: there + 0.35, v: s, e: 'back-out' }], there, there + 0.35);
  };
  press(pointer, 0.8); press(target, 0.93);
  return next;
}

/** The front-most part under a point of the frame: { id, chain } with what it is inside, outermost first; null for none. */
export function partAt(scene, x, y, t, sources = {}) {
  const now = evaluateScene(scene, t, sources);
  const within = (c) => c.reduce((n, [ax, ay], i) => { const [bx, by] = c[(i + 1) % c.length]; return n + Math.sign((bx - ax) * (y - ay) - (by - ay) * (x - ax)); }, 0);
  for (let i = scene.nodes.length - 1; i >= 0; i -= 1) {
    const nd = scene.nodes[i]; const r = now.resolved.get(nd.id);
    if (!['shape', 'text', 'media'].includes(nd.kind) || nd.mask || !r?.visible || !(r.opacity > 0.01)) continue;
    const f = nodeFrame(scene, nd.id, t, sources, now);
    if (!f || Math.abs(within(f.corners)) < 4) continue;
    const chain = [nd.id];
    for (let p = nd.parent, hops = 0; p && hops < 64; p = findNode(scene, p)?.parent, hops += 1) chain.unshift(p);
    return { id: nd.id, chain };
  }
  return null;
}

/** The parts whose box touches a box dragged on the frame: the outermost of each. */
export function partsIn(scene, box, t, sources = {}) {
  const now = evaluateScene(scene, t, sources);
  return scene.nodes.filter((nd) => {
    if (nd.parent || nd.kind === 'camera' || !now.resolved.get(nd.id)?.visible) return false;
    const b = boxOnFrame(scene, nd.id, t, sources, now);
    return b && b.x < box.x + box.w && b.x + b.w > box.x && b.y < box.y + box.h && b.y + b.h > box.y;
  }).map((nd) => nd.id);
}

/**
 * Where a box being dragged catches: its edges and middle against the frame's and the
 * other parts'. `reach` px. Returns { dx, dy, lines: [{ axis, at }] }.
 */
export function snapBox(box, others, frame, reach) {
  const along = (at, size) => {
    const marks = [frame, ...others].flatMap((b) => [b[at], b[at] + b[size] / 2, b[at] + b[size]]);
    let best = null;
    [box[at] + box[size] / 2, box[at], box[at] + box[size]].forEach((v) => marks.forEach((m) => { const d = m - v; if (Math.abs(d) <= reach && (!best || Math.abs(d) < Math.abs(best.d) - 1e-6)) best = { d, at: m }; }));
    return best;
  };
  const x = along('x', 'w'); const y = along('y', 'h');
  return { dx: x?.d || 0, dy: y?.d || 0, lines: [...(x ? [{ axis: 'x', at: x.at }] : []), ...(y ? [{ axis: 'y', at: y.at }] : [])] };
}
