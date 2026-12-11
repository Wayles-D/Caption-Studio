/**
 * EDITING A SCENE (Motion Studio, Stage 3) — every change a person makes by
 * hand, as pure functions: scene in, new scene out (the input is never
 * changed, so Undo is a plain swap and the preview's caches stay valid).
 *
 * PROPERTIES are addressed by a path:
 *   'transform.x'  'transform.rotation'  'fill.color'  'stroke.trimEnd'
 *   'text.content' 'follow.progress'     'shape'       'shape.w'
 * A path's ROOT is the property that holds keyframes: the field of a group
 * ('transform.x'), or the whole shape ('shape' — keyframing the shape is how
 * it morphs, so 'shape.w' edits the width inside the shape's own keys).
 *
 * Like After Effects: once a property has keyframes, changing it at the
 * playhead writes a keyframe there; a property without keyframes simply
 * changes. The diamond (toggleKey) starts, adds and removes keys.
 *
 * STRUCTURE: nodes stay in draw order with parents first (./scene.js) — every
 * structural edit re-flattens the tree depth-first, so sibling order is
 * stacking order.
 */
import { evaluateProp, isKeyframed, DEFAULT_KEY_EASING } from './props.js';
import { evaluateScene, invert, apply } from './scene.js';
import { boundsOfD } from './paths.js';

/** Two key times closer than this are the same key (a frame at 120 fps). */
export const KEY_TOLERANCE = 1 / 120;

const TRANSFORM_DEFAULTS = { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, skewX: 0, opacity: 1, anchorX: 0, anchorY: 0 };
const GROUP_DEFAULTS = {
  transform: TRANSFORM_DEFAULTS,
  fill: { color: '#FFFFFF' },
  stroke: { color: '#FFFFFF', width: 4, trimStart: 0, trimEnd: 1, trimOffset: 0 },
  text: { content: '', font: 'Poppins', size: 64, weight: 700, color: '#FFFFFF', align: 'center' },
  media: { source: 'video', fit: 'cover' },
  follow: { progress: 0, orient: false }
};

// --- Paths ---------------------------------------------------------------------------------

const split = (path) => String(path).split('.').filter(Boolean);

/** { root: 'transform.x' | 'shape', sub: [] | ['w'] } */
export function propRoot(path) {
  const segs = split(path);
  if (segs[0] === 'shape') return { root: 'shape', rootSegs: ['shape'], sub: segs.slice(1) };
  return { root: segs.slice(0, 2).join('.'), rootSegs: segs.slice(0, 2), sub: segs.slice(2) };
}

const getIn = (obj, segs) => segs.reduce((o, k) => (o == null ? undefined : o[k]), obj);
function setIn(obj, segs, value) {
  if (!segs.length) return value;
  const [head, ...rest] = segs;
  const base = obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
  return { ...base, [head]: setIn(base[head], rest, value) };
}

const rootDefault = (rootSegs) => (rootSegs[0] === 'shape' ? undefined : GROUP_DEFAULTS[rootSegs[0]]?.[rootSegs[1]]);
const sameTime = (a, b) => Math.abs(a - b) < KEY_TOLERANCE;

// --- Reading ------------------------------------------------------------------------------

export const findNode = (scene, id) => scene?.nodes?.find((nd) => nd.id === id) || null;

/** A property's value on a node at scene time t (a shape between two different shapes reads as the nearer one). */
export function valueAt(node, path, t) {
  if (!node) return undefined;
  const { rootSegs, sub } = propRoot(path);
  const raw = getIn(node, rootSegs);
  const v = evaluateProp(raw === undefined ? rootDefault(rootSegs) : raw, t);
  return sub.length ? getIn(v, sub) : v;
}

/** Whether the property at `path` (its root) has keyframes. */
export const isAnimated = (node, path) => isKeyframed(getIn(node, propRoot(path).rootSegs));

/** Whether a key sits at time t on the property at `path`. */
export function hasKeyAt(node, path, t) {
  const raw = getIn(node, propRoot(path).rootSegs);
  return isKeyframed(raw) && raw.k.some((key) => sameTime(key.t, t));
}

/** Every keyframed property of a node: [{ root, keys: [{ t, e }] }], transform first. */
export function animatedProps(node) {
  if (!node) return [];
  const out = [];
  ['transform', 'fill', 'stroke', 'text', 'media', 'follow'].forEach((group) => {
    Object.entries(node[group] || {}).forEach(([field, prop]) => {
      if (isKeyframed(prop)) out.push({ root: `${group}.${field}`, keys: prop.k.map((key) => ({ t: key.t, e: key.e || DEFAULT_KEY_EASING })) });
    });
  });
  if (isKeyframed(node.shape)) out.push({ root: 'shape', keys: node.shape.k.map((key) => ({ t: key.t, e: key.e || DEFAULT_KEY_EASING })) });
  return out;
}

/** The previous / next key time of any of a node's properties from t (or null). */
export function neighbourKey(node, t, direction) {
  const times = animatedProps(node).flatMap((p) => p.keys.map((key) => key.t));
  const pick = direction < 0
    ? times.filter((x) => x < t - KEY_TOLERANCE).sort((a, b) => b - a)[0]
    : times.filter((x) => x > t + KEY_TOLERANCE).sort((a, b) => a - b)[0];
  return pick ?? null;
}

// --- Writing one node ----------------------------------------------------------------------

/** The scene with one node replaced by fn(node). */
export function updateNode(scene, id, fn) {
  let changed = false;
  const nodes = scene.nodes.map((nd) => {
    if (nd.id !== id) return nd;
    const next = fn(nd);
    if (next !== nd) changed = true;
    return next;
  });
  return changed ? { ...scene, nodes } : scene;
}

/**
 * Sets a property at scene time t. Animated: the key at t takes the value (a
 * new key is made at t if there is none). Not animated: it simply changes.
 */
export function setValue(scene, id, path, value, t) {
  const { rootSegs, sub } = propRoot(path);
  return updateNode(scene, id, (nd) => {
    const raw = getIn(nd, rootSegs);
    if (isKeyframed(raw)) {
      const at = raw.k.findIndex((key) => sameTime(key.t, t));
      const keysNext = raw.k.slice();
      if (at >= 0) keysNext[at] = { ...keysNext[at], v: sub.length ? setIn(keysNext[at].v, sub, value) : value };
      else {
        const now = evaluateProp(raw, t);
        keysNext.push({ t, v: sub.length ? setIn(now, sub, value) : value });
        keysNext.sort((a, b) => a.t - b.t);
      }
      return setIn(nd, rootSegs, { k: keysNext });
    }
    const base = raw === undefined ? rootDefault(rootSegs) : raw;
    return setIn(nd, rootSegs, sub.length ? setIn(base, sub, value) : value);
  });
}

/**
 * The diamond: a property without keys starts animating with one key at t; a
 * key at t is removed (the last one removed makes the property fixed at its
 * value); otherwise a key is added at t holding the value it has there.
 */
export function toggleKey(scene, id, path, t) {
  const { rootSegs } = propRoot(path);
  return updateNode(scene, id, (nd) => {
    const raw = getIn(nd, rootSegs);
    const current = evaluateProp(raw === undefined ? rootDefault(rootSegs) : raw, t);
    if (!isKeyframed(raw)) return setIn(nd, rootSegs, { k: [{ t, v: current }] });
    const at = raw.k.findIndex((key) => sameTime(key.t, t));
    if (at >= 0) {
      const left = raw.k.filter((_, i) => i !== at);
      return setIn(nd, rootSegs, left.length ? { k: left } : current);
    }
    return setIn(nd, rootSegs, { k: [...raw.k, { t, v: current }].sort((a, b) => a.t - b.t) });
  });
}

/** Removes the key at t (the last one leaves the property fixed at its value). */
export function deleteKey(scene, id, path, t) {
  const node = findNode(scene, id);
  return hasKeyAt(node, path, t) ? toggleKey(scene, id, path, t) : scene;
}

/** Moves a key in time. A key already at the new time is replaced. */
export function moveKey(scene, id, path, from, to) {
  const { rootSegs } = propRoot(path);
  const time = Math.max(0, to);
  return updateNode(scene, id, (nd) => {
    const raw = getIn(nd, rootSegs);
    if (!isKeyframed(raw)) return nd;
    const key = raw.k.find((k) => sameTime(k.t, from));
    if (!key) return nd;
    const rest = raw.k.filter((k) => k !== key && !sameTime(k.t, time));
    return setIn(nd, rootSegs, { k: [...rest, { ...key, t: time }].sort((a, b) => a.t - b.t) });
  });
}

/** The curve INTO the key at t (any shared/motion/easing.js spec). */
export function setKeyEasing(scene, id, path, t, easing) {
  const { rootSegs } = propRoot(path);
  return updateNode(scene, id, (nd) => {
    const raw = getIn(nd, rootSegs);
    if (!isKeyframed(raw)) return nd;
    return setIn(nd, rootSegs, { k: raw.k.map((key) => (sameTime(key.t, t) ? { ...key, e: easing } : key)) });
  });
}

/** Moves every key of every property of a node from one time to another (a whole column of diamonds). */
export function moveKeysAt(scene, id, from, to) {
  let next = scene;
  animatedProps(findNode(scene, id)).forEach(({ root, keys }) => {
    if (keys.some((key) => sameTime(key.t, from))) next = moveKey(next, id, root, from, to);
  });
  return next;
}

/** Plain (non-animated) fields: name, visible, mask, matte, roll, in/out, follow target / orient. */
export function setNodeFields(scene, id, patch) {
  return updateNode(scene, id, (nd) => {
    const next = { ...nd };
    Object.entries(patch).forEach(([key, value]) => {
      // visible: false makes a helper (never drawn); anything else draws it.
      if (key === 'visible') { if (value === false) next.visible = false; else delete next.visible; return; }
      if (value === undefined || value === null || value === false || value === '') delete next[key];
      else next[key] = value;
    });
    return next;
  });
}

/**
 * Puts code on a property (an expression, ./code.js), or takes it off (code
 * empty or null). The property keeps its own value and keys: the code reads
 * them as `value`, so removing it brings them straight back.
 */
export function setCode(scene, id, path, code) {
  const root = propRoot(path).root;
  return updateNode(scene, id, (nd) => {
    const src = typeof code === 'string' ? code : '';
    const current = nd.code?.[root];
    if ((current || '') === (src.trim() ? src : '')) return nd;
    const next = { ...(nd.code || {}) };
    if (src.trim()) next[root] = src; else delete next[root];
    const { code: _drop, ...rest } = nd;
    return Object.keys(next).length ? { ...rest, code: next } : rest;
  });
}

/** The code on a property (its root), or ''. */
export const codeOf = (node, path) => node?.code?.[propRoot(path).root] || '';

/** Every property of a node that has code, in order. */
export const codedProps = (node) => Object.keys(node?.code || {});

// --- Structure -----------------------------------------------------------------------------

/** Nodes depth-first: each parent, then its children in their order — draw order. */
export function flatten(nodes) {
  const ids = new Set(nodes.map((nd) => nd.id));
  const kids = new Map();
  const roots = [];
  nodes.forEach((nd) => {
    if (nd.parent && ids.has(nd.parent) && nd.parent !== nd.id) {
      if (!kids.has(nd.parent)) kids.set(nd.parent, []);
      kids.get(nd.parent).push(nd);
    } else roots.push(nd.parent && !ids.has(nd.parent) ? { ...nd, parent: null } : nd);
  });
  const out = [];
  const seen = new Set();
  const visit = (nd) => {
    if (seen.has(nd.id)) return;
    seen.add(nd.id);
    out.push(nd);
    (kids.get(nd.id) || []).forEach(visit);
  };
  roots.forEach(visit);
  // Anything caught in a loop of parents becomes a root.
  nodes.forEach((nd) => { if (!seen.has(nd.id)) visit({ ...nd, parent: null }); });
  return out;
}

/** The outline as rows: [{ node, depth }] in draw order (the outliner shows them top-first). */
export function outline(scene) {
  const depth = new Map();
  return (scene?.nodes || []).map((nd) => {
    const d = nd.parent && depth.has(nd.parent) ? depth.get(nd.parent) + 1 : 0;
    depth.set(nd.id, d);
    return { node: nd, depth: d };
  });
}

/** A node and everything under it. */
export function subtreeIds(scene, id) {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    scene.nodes.forEach((nd) => { if (nd.parent && out.has(nd.parent) && !out.has(nd.id)) { out.add(nd.id); grew = true; } });
  }
  return out;
}

function uniqueId(scene, base) {
  const taken = new Set(scene.nodes.map((nd) => nd.id));
  const stem = String(base || 'part').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'part';
  let id = stem; let i = 2;
  while (taken.has(id)) id = `${stem}-${i++}`;
  return id;
}

function uniqueName(scene, base) {
  const taken = new Set(scene.nodes.map((nd) => nd.name));
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

const SHAPE_NAMES = { ellipse: 'Circle', rect: 'Square', star: 'Star', polygon: 'Hexagon', line: 'Line' };
const KIND_NAMES = { group: 'Group', text: 'Text', media: 'Video' };

/** The shape a new part starts as. */
export function defaultSpec(type, size = 240) {
  switch (type) {
    case 'rect': return { type: 'rect', w: size, h: size, r: Math.round(size * 0.12) };
    case 'star': return { type: 'star', points: 5, w: size, h: size, inner: 0.5 };
    case 'polygon': return { type: 'polygon', sides: 6, w: size, h: size };
    case 'line': return { type: 'line', x1: -size / 2, y1: 0, x2: size / 2, y2: 0 };
    case 'glyph': return { type: 'glyph', char: 'A', font: 'Poppins', size };
    default: return { type: 'ellipse', w: size, h: size };
  }
}

/**
 * Adds a part. kind: 'shape' (with shapeType), 'text', 'media' (the video) or
 * 'group'. It goes on top of its siblings, in the middle of the screen (or of
 * its parent). Returns { scene, id }.
 */
export function addNode(scene, { kind = 'shape', shapeType = 'ellipse', parent = null, colour = '#7C5CFF', name } = {}) {
  const base = name || (kind === 'shape' ? SHAPE_NAMES[shapeType] || 'Shape' : KIND_NAMES[kind] || 'Part');
  const id = uniqueId(scene, base);
  const atCentre = parent && findNode(scene, parent) ? { x: 0, y: 0 } : { x: scene.width / 2, y: scene.height / 2 };
  const size = Math.round(Math.min(scene.width, scene.height) * 0.22);
  const node = { id, name: uniqueName(scene, base), kind, parent: parent && findNode(scene, parent) ? parent : null, transform: { ...TRANSFORM_DEFAULTS, ...atCentre } };
  if (kind === 'shape') {
    node.shape = defaultSpec(shapeType, size);
    if (shapeType === 'line') node.stroke = { ...GROUP_DEFAULTS.stroke, color: colour, width: 12 };
    else node.fill = { color: colour };
  } else if (kind === 'text') {
    node.text = { ...GROUP_DEFAULTS.text, content: 'Your words', size: Math.round(scene.width * 0.08) };
  } else if (kind === 'media') {
    node.media = { source: 'video', w: Math.round(scene.width * 0.6), h: Math.round(scene.height * 0.34), fit: 'cover' };
  }
  return { scene: { ...scene, nodes: flatten([...scene.nodes, node]) }, id };
}

/** Removes a part and everything under it; anything that pointed at them lets go. */
export function removeNode(scene, id) {
  const gone = subtreeIds(scene, id);
  const nodes = scene.nodes.filter((nd) => !gone.has(nd.id)).map((nd) => {
    let next = nd;
    if (nd.matte && gone.has(nd.matte)) { next = { ...next }; delete next.matte; }
    if (nd.follow?.target && gone.has(nd.follow.target)) { next = { ...next }; delete next.follow; }
    return next;
  });
  return { ...scene, nodes };
}

/** A copy of a part (and everything under it), right above the original. Returns { scene, id }. */
export function duplicateNode(scene, id) {
  const ids = subtreeIds(scene, id);
  const map = new Map();
  let working = scene;
  scene.nodes.filter((nd) => ids.has(nd.id)).forEach((nd) => {
    const fresh = uniqueId(working, nd.id);
    map.set(nd.id, fresh);
    working = { ...working, nodes: [...working.nodes, { id: fresh }] };
  });
  const copies = scene.nodes.filter((nd) => ids.has(nd.id)).map((nd) => {
    const copy = JSON.parse(JSON.stringify(nd));
    copy.id = map.get(nd.id);
    if (nd.id === id) copy.name = uniqueName(scene, `${nd.name || 'Part'} copy`);
    if (copy.parent && map.has(copy.parent)) copy.parent = map.get(copy.parent);
    if (copy.matte && map.has(copy.matte)) copy.matte = map.get(copy.matte);
    if (copy.follow?.target && map.has(copy.follow.target)) copy.follow.target = map.get(copy.follow.target);
    return copy;
  });
  // Right after the original's block, so it stacks just above it.
  const lastIndex = Math.max(...scene.nodes.map((nd, i) => (ids.has(nd.id) ? i : -1)));
  const nodes = [...scene.nodes.slice(0, lastIndex + 1), ...copies, ...scene.nodes.slice(lastIndex + 1)];
  return { scene: { ...scene, nodes: flatten(nodes) }, id: map.get(id) };
}

/** Moves a part one place up (drawn later, on top) or down among its siblings. */
export function moveNodeOrder(scene, id, direction) {
  const node = findNode(scene, id);
  if (!node) return scene;
  const siblings = scene.nodes.filter((nd) => (nd.parent || null) === (node.parent || null));
  const i = siblings.findIndex((nd) => nd.id === id);
  const j = direction === 'up' ? i + 1 : i - 1;
  if (j < 0 || j >= siblings.length) return scene;
  const order = siblings.map((nd) => nd.id);
  [order[i], order[j]] = [order[j], order[i]];
  // The siblings take each other's places; flatten() then carries each one's children along.
  const rank = new Set(order);
  const slots = scene.nodes.map((nd, k) => (rank.has(nd.id) ? k : -1)).filter((k) => k >= 0);
  const nodes = scene.nodes.slice();
  slots.forEach((slot, k) => { nodes[slot] = findNode(scene, order[k]); });
  return { ...scene, nodes: flatten(nodes) };
}

/**
 * Puts a part inside another (or at the top level with null). It stays where
 * it is on screen at time t: its position is worked out again in its new
 * parent's space (its size and turn are kept as they are).
 */
export function setParent(scene, id, parentId, t = 0, sources = {}) {
  const node = findNode(scene, id);
  if (!node) return scene;
  const target = parentId && findNode(scene, parentId) ? parentId : null;
  if (target && subtreeIds(scene, id).has(target)) return scene; // never inside itself
  if ((node.parent || null) === target) return scene;
  const { resolved } = evaluateScene(scene, t, sources);
  const here = resolved.get(id);
  const newParentWorld = target ? resolved.get(target)?.world : [1, 0, 0, 1, 0, 0];
  let next = updateNode(scene, id, (nd) => ({ ...nd, parent: target }));
  if (here && newParentWorld && !node.follow?.target) {
    // Where its own origin is on screen, in the new parent's space.
    const anchorX = Number(valueAt(node, 'transform.anchorX', t)) || 0;
    const anchorY = Number(valueAt(node, 'transform.anchorY', t)) || 0;
    const [wx, wy] = apply(here.world, anchorX, anchorY);
    const [lx, ly] = apply(invert(newParentWorld), wx, wy);
    next = setValue(next, id, 'transform.x', Math.round(lx * 10) / 10, t);
    next = setValue(next, id, 'transform.y', Math.round(ly * 10) / 10, t);
  }
  // A parent goes before its child: moved to the end of the new parent's children.
  const moved = findNode(next, id);
  const nodes = [...next.nodes.filter((nd) => nd.id !== id), moved];
  return { ...next, nodes: flatten(nodes) };
}

// --- On the video --------------------------------------------------------------------------

/**
 * Where a part is at time t, in scene pixels: its world matrix, its own box
 * (local, before the matrix) and its four corners on screen. Groups get a
 * small box round their origin. null if the part is not in the scene.
 */
export function nodeFrame(scene, id, t, sources = {}) {
  const { resolved } = evaluateScene(scene, t, sources);
  const r = resolved.get(id);
  if (!r) return null;
  let box;
  if (r.d) box = boundsOfD(r.d);
  else if (r.node.kind === 'text' && r.text) {
    const size = Number(r.text.size) || 64;
    const w = String(r.text.content || '').length * size * 0.56;
    const left = r.text.align === 'left' ? 0 : r.text.align === 'right' ? -w : -w / 2;
    box = { x: left, y: -size * 0.8, w, h: size };
  } else if (r.node.kind === 'media' && r.media) {
    const w = Number(r.media.w) || scene.width; const h = Number(r.media.h) || scene.height;
    box = { x: -w / 2, y: -h / 2, w, h };
  } else box = { x: -24, y: -24, w: 48, h: 48 };
  if (!(box.w > 0)) box = { ...box, x: box.x - 12, w: 24 };
  if (!(box.h > 0)) box = { ...box, y: box.y - 12, h: 24 };
  const corners = [[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]].map(([x, y]) => apply(r.world, x, y));
  const parentWorld = r.node.parent && resolved.get(r.node.parent) ? resolved.get(r.node.parent).world : [1, 0, 0, 1, 0, 0];
  const anchorX = Number(valueAt(r.node, 'transform.anchorX', t)) || 0;
  const anchorY = Number(valueAt(r.node, 'transform.anchorY', t)) || 0;
  return { world: r.world, parentWorld, box, corners, origin: apply(r.world, anchorX, anchorY), visible: r.visible || r.helperParent };
}

/** A move on screen (scene pixels) as a move in the part's parent's space. */
export function screenDeltaToLocal(parentWorld, dx, dy) {
  const inv = invert(parentWorld);
  return [inv[0] * dx + inv[2] * dy, inv[1] * dx + inv[3] * dy];
}

// --- Drawing a motion path -----------------------------------------------------------------

/** Ramer–Douglas–Peucker: the fewest points that keep the stroke's shape within `tolerance`. */
function simplify(points, tolerance) {
  if (points.length < 3) return points.slice();
  const [ax, ay] = points[0]; const [bx, by] = points[points.length - 1];
  const len = Math.hypot(bx - ax, by - ay) || 1e-9;
  let far = 0; let at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i];
    const dist = Math.abs((by - ay) * px - (bx - ax) * py + bx * ay - by * ax) / len;
    if (dist > far) { far = dist; at = i; }
  }
  if (far <= tolerance) return [points[0], points[points.length - 1]];
  return [...simplify(points.slice(0, at + 1), tolerance).slice(0, -1), ...simplify(points.slice(at), tolerance)];
}

const r1 = (v) => Math.round(v * 10) / 10;

/**
 * A hand-drawn stroke as a smooth path: simplified, then joined with
 * Catmull-Rom curves (written as cubic béziers), so a wobbly line becomes the
 * smooth arc it was meant to be. Returns SVG path data, or '' for a dot.
 */
export function pathFromPoints(points, tolerance = 6) {
  const clean = (points || []).filter((p, i, all) => i === 0 || Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) > 0.5);
  if (clean.length < 2) return '';
  const pts = simplify(clean, tolerance);
  if (pts.length < 2) return '';
  let d = `M${r1(pts[0][0])},${r1(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i]; const p1 = pts[i]; const p2 = pts[i + 1]; const p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${r1(c1[0])},${r1(c1[1])} ${r1(c2[0])},${r1(c2[1])} ${r1(p2[0])},${r1(p2[1])}`;
  }
  return d;
}

/**
 * Sends a part along a path drawn on the video (scene pixels): the path
 * becomes a hidden helper part of its own (editable, shown while the part is
 * picked), and the part rides it from time t for `duration` seconds. Its own
 * position becomes an offset from the path, so it is set to zero. Returns
 * { scene, pathId }.
 */
export function followDrawnPath(scene, id, d, t, duration = 2, { orient = false } = {}) {
  const node = findNode(scene, id);
  if (!node || !d) return { scene, pathId: null };
  // Re-drawing replaces the part's previous drawn path.
  let working = scene;
  const old = node.follow?.target && findNode(scene, node.follow.target);
  if (old && old.drawnFor === id) working = removeNode(working, old.id);
  const pathId = uniqueId(working, `${node.name || id} path`);
  const helper = {
    id: pathId, name: uniqueName(working, `${node.name || 'Part'} path`), kind: 'shape', parent: null, visible: false, drawnFor: id,
    transform: { ...TRANSFORM_DEFAULTS },
    shape: { type: 'svg', d },
    stroke: { ...GROUP_DEFAULTS.stroke, color: '#FFFFFF', width: 4 }
  };
  working = { ...working, nodes: flatten([helper, ...working.nodes]) };
  working = updateNode(working, id, (nd) => ({
    ...nd,
    transform: { ...nd.transform, x: 0, y: 0 },
    follow: { target: pathId, progress: { k: [{ t, v: 0 }, { t: t + Math.max(0.1, duration), v: 1, e: DEFAULT_KEY_EASING }] }, orient: !!orient }
  }));
  return { scene: working, pathId };
}

/** Stops following: the part stays where it is on screen at t; a path drawn for it goes too. */
export function stopFollowing(scene, id, t = 0, sources = {}) {
  const node = findNode(scene, id);
  if (!node?.follow) return scene;
  const frame = nodeFrame(scene, id, t, sources);
  let next = updateNode(scene, id, (nd) => { const copy = { ...nd }; delete copy.follow; return copy; });
  if (frame) {
    const [lx, ly] = apply(invert(frame.parentWorld), frame.origin[0], frame.origin[1]);
    next = updateNode(next, id, (nd) => ({ ...nd, transform: { ...nd.transform, x: r1(lx), y: r1(ly) } }));
  }
  const helper = findNode(next, node.follow.target);
  if (helper?.drawnFor === id) next = removeNode(next, helper.id);
  return next;
}
