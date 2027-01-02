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
import { SOLID_DEFAULTS } from './solid.js';
import { gradientFromColour } from './gradient.js';
import { evaluateProp, isKeyframed, DEFAULT_KEY_EASING } from './props.js';
import { evaluateScene, invert, apply, pathLength, EFFECT_DEFAULTS } from './scene.js';
import { boundsOfD, absolutePath, pathData, isClosedSpec } from './paths.js';
import { normalizeTextAnim, entryLength, textUnits, TEXT_ANIM_DEFAULTS, TEXT_ANIM_GAPS } from './textAnim.js';
import { normalizeRepeat, REPEAT_DEFAULTS } from './repeat.js';
import { soundKeyframes, voiceCode } from './soundMotion.js';
import { normalizeMotionBlur, MOTION_BLUR_DEFAULTS } from './motionBlur.js';
import { LOOKS, LOOK_DEFAULTS } from './looks.js';
import { SHATTER_DEFAULTS, SHATTER_LOOKS } from './shatter.js';
import { normalizeWordStyles, typeset, findWords, defaultMeasure, MARKER_DEFAULTS, ON_PATH_DEFAULTS } from './typeset.js';
import { normalizeWordMoves, stretchLetter, WORD_MOVES, STRETCH_TIMES } from './wordMoves.js';
import { GLASS_DEFAULTS } from './glass.js';
import { normalizeReact, REACT_DEFAULTS } from './react.js';
import { TAPER_DEFAULTS } from './line.js';
import { FLOW_DEFAULTS, HUG_DEFAULTS, normalizeFlow, normalizeHug } from './fit.js';
import { particlesFromLook, normalizeParticles } from './particles.js';
import { CAMERA_DEFAULTS, planeHomography } from './space3d.js';
import { projectPoint, perspectiveDistance } from '../transform3d.js';

/** Two key times closer than this are the same key (a frame at 120 fps). */
export const KEY_TOLERANCE = 1 / 120;

const TRANSFORM_DEFAULTS = { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, skewX: 0, opacity: 1, anchorX: 0, anchorY: 0 };
const GROUP_DEFAULTS = {
  // Depth and tilts read as 0 until set (V2.9.65); new parts do not store them.
  transform: { ...TRANSFORM_DEFAULTS, rotateX: 0, rotateY: 0, z: 0 },
  camera: { perspective: 50 },
  fill: { color: '#FFFFFF' },
  stroke: { color: '#FFFFFF', width: 4, trimStart: 0, trimEnd: 1, trimOffset: 0 },
  text: { content: '', font: 'Poppins', size: 64, weight: 700, color: '#FFFFFF', align: 'center', tracking: 0, lineHeight: 1.2, bend: 0 },
  media: { source: 'video', fit: 'cover' },
  follow: { progress: 0, orient: false },
  onPath: ON_PATH_DEFAULTS,
  hug: HUG_DEFAULTS,
  flow: FLOW_DEFAULTS,
  glass: GLASS_DEFAULTS,
  effects: EFFECT_DEFAULTS,
  looks: LOOK_DEFAULTS,
  shatter: SHATTER_DEFAULTS,
  solid: SOLID_DEFAULTS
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

const rootDefault = (rootSegs) => (rootSegs[0] === 'shape' ? undefined : rootSegs[1] in TAPER_DEFAULTS ? 0 : GROUP_DEFAULTS[rootSegs[0]]?.[rootSegs[1]]);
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

/** A property as it is stored: its value, or its keys. */
export const getProp = (node, path) => (node ? getIn(node, propRoot(path).rootSegs) : undefined);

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
  ['transform', 'fill', 'stroke', 'text', 'media', 'follow', 'onPath', 'hug', 'flow', 'glass', 'effects', 'looks', 'shatter', 'solid'].forEach((group) => {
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
/**
 * A text part's letters or words coming in or going out (V2.9.62,
 * ./textAnim.js): `which` is 'in' or 'out'; `patch` changes that entry
 * (made from the defaults when it has none), or null takes it off. Choosing
 * letters or words sets both entries, with the gap that suits them.
 */
export function setTextAnim(scene, id, which, patch) {
  return updateNode(scene, id, (nd) => {
    if (nd.kind !== 'text') return nd;
    const current = nd.textAnim || {};
    const next = { ...current };
    if (patch === null) delete next[which];
    else {
      const other = current[which === 'in' ? 'out' : 'in'];
      const base = current[which] || { ...TEXT_ANIM_DEFAULTS, ...(which === 'out' ? { style: 'fade' } : {}), by: other?.by || TEXT_ANIM_DEFAULTS.by };
      next[which] = { ...base, ...patch };
      if (patch.by && patch.by !== base.by) {
        next[which].gap = patch.gap ?? TEXT_ANIM_GAPS[patch.by];
        if (other) next[which === 'in' ? 'out' : 'in'] = { ...other, by: patch.by, gap: TEXT_ANIM_GAPS[patch.by] };
      }
    }
    const clean = normalizeTextAnim(next);
    const out = { ...nd };
    if (clean) out.textAnim = clean; else delete out.textAnim;
    return out;
  });
}

/** A part's own x and y back to 0 (unless they are animated): it sits exactly where its row puts it. */
function atItsPlace(scene, id) {
  return updateNode(scene, id, (nd) => ({ ...nd, transform: { ...nd.transform, ...(isAnimated(nd, 'transform.x') ? {} : { x: 0 }), ...(isAnimated(nd, 'transform.y') ? {} : { y: 0 }) } }));
}

/**
 * One word style of a text part (V2.9.116, ./typeset.js): `patch` changes style `index` (one past
 * the last adds one), null takes it away. A field set to undefined goes back to the text's own.
 * `marker` is changed field by field; null takes the marker off.
 */
export function setWordStyle(scene, id, index, patch) {
  return updateNode(scene, id, (nd) => {
    if (nd.kind !== 'text') return nd;
    const list = (nd.wordStyles || []).slice();
    if (patch === null) list.splice(index, 1);
    else {
      const now = list[index] || {};
      const next = { ...now, ...patch };
      if (patch.marker) next.marker = { ...MARKER_DEFAULTS, ...now.marker, ...patch.marker };
      list[index] = next;
    }
    const clean = normalizeWordStyles(list);
    const out = { ...nd };
    if (clean) out.wordStyles = clean; else delete out.wordStyles;
    return out;
  });
}

const sameWords = (a, b) => a.words === b.words && (a.nth || 0) === (b.nth || 0);
/** The move a word has, or null. */
export const wordMoveOf = (node, target) => node?.wordMoves?.find((m) => sameWords(m, target)) || null;

/**
 * What one word does (V2.9.120, ./wordMoves.js): `target` is { words, nth }, `patch` changes its move
 * (a new kind starts it afresh, at the same moment), null takes it away. A word has one move at a time.
 * A stretch is as long as the frame has room for, at time `t`.
 */
export function setWordMove(scene, id, target, patch, t = 0) {
  return updateNode(scene, id, (nd) => {
    if (nd.kind !== 'text') return nd;
    const list = nd.wordMoves || []; const now = list.find((m) => sameWords(m, target));
    let next = null;
    if (patch !== null) {
      const fresh = patch.kind && patch.kind !== now?.kind;
      const kept = fresh && now ? { start: now.start, said: now.said } : now || {};
      next = { ...kept, ...patch, words: target.words, nth: target.nth };
      if (fresh && next.each === undefined) next.each = WORD_MOVES.find((m) => m.id === patch.kind)?.each;
      if (fresh && next.kind === 'stretch' && next.times === undefined) next.times = roomToStretch(scene, nd, target, t);
    }
    const clean = normalizeWordMoves(now ? list.map((m) => (m === now ? next : m)) : [...list, next]);
    const { wordMoves: _w, ...rest } = nd;
    return clean ? { ...rest, wordMoves: clean } : rest;
  });
}
function roomToStretch(scene, nd, target, t) {
  const text = Object.fromEntries(Object.keys(nd.text || {}).map((k) => [k, valueAt(nd, `text.${k}`, t)]));
  const word = findWords(String(text.content ?? ''), target)[0];
  if (!word) return STRETCH_TIMES;
  const { letters, lines, track } = typeset({ ...nd, textAnim: undefined, wordMoves: undefined }, text, t, defaultMeasure());
  const inside = letters.filter((l) => l.index >= word[0] && l.index < word[1]);
  const letter = inside[Math.min(stretchLetter(inside.map((l) => l.ch).join('')), inside.length - 1)];
  const scale = Math.abs((Number(valueAt(nd, 'transform.scale', t)) || 1) * (Number(valueAt(nd, 'transform.scaleX', t)) || 1));
  const room = (scene.width * 0.88) / scale - lines[letter.line].width;
  return Math.max(3, Math.min(14, Math.floor(room / (letter.w + track))));
}

/** The words come in one by one as a voice says them (./voice.js times them): on, or off. */
export function setWordsWithVoice(scene, id, on, t = 0) {
  const node = findNode(scene, id);
  if (!on) return setTextAnim(scene, id, 'in', null);
  const now = node?.textAnim?.in;
  return setTextAnim(scene, id, 'in', { style: 'blur', start: t, each: 0.3, ...(now ? { style: now.style, start: now.start } : {}), by: 'word', order: 'start' });
}

/** Writes a text along a shape's outline (its id), or takes it off (null). It goes on the line itself: x and y start at 0. */
export function setOnPath(scene, id, target) {
  const node = findNode(scene, id);
  if (node?.kind !== 'text') return scene;
  if (!target) return updateNode(scene, id, ({ onPath: _off, ...rest }) => ({ ...rest, transform: { ...rest.transform, ...(node.onPath && !isAnimated(node, 'transform.x') ? { x: scene.width / 2 } : {}), ...(node.onPath && !isAnimated(node, 'transform.y') ? { y: scene.height / 2 } : {}) } }));
  // A line set from its left starts at the start of the path; a centred one is in the middle of it.
  const align = valueAt(node, 'text.align', 0);
  const start = align === 'left' ? 0 : align === 'right' ? 1 : 0.5;
  return updateNode(node.onPath ? scene : atItsPlace(scene, id), id, (nd) => { const { follow: _f, ...rest } = nd; return { ...rest, onPath: { ...ON_PATH_DEFAULTS, start, ...nd.onPath, target } }; });
}

/** Makes a shape as big as what is inside it, or as another part (`target`); null gives it its own size back. */
export function setHug(scene, id, patch) {
  return updateNode(scene, id, (nd) => {
    if (nd.kind !== 'shape') return nd;
    const { hug, ...rest } = nd;
    if (patch === null) return rest;
    const clean = normalizeHug({ ...HUG_DEFAULTS, ...hug, ...patch });
    return { ...rest, hug: clean };
  });
}

/** Makes a shape frosted glass (./glass.js), or solid again. */
export function setGlass(scene, id, on) {
  return updateNode(scene, id, (nd) => {
    if (nd.kind !== 'shape') return nd;
    const { glass, ...rest } = nd;
    return on ? { ...rest, glass: glass || { ...GLASS_DEFAULTS } } : rest;
  });
}

/** Gives a shape's outline a gradient (running along it), or one colour again: the gradient's first. */
export function setLineGradient(scene, id, on, t = 0) {
  return updateNode(scene, id, (nd) => {
    if (nd.kind !== 'shape') return nd;
    const now = valueAt(nd, 'stroke.gradient', t);
    if (!!now === !!on) return nd;
    const { gradient, ...stroke } = { ...GROUP_DEFAULTS.stroke, ...nd.stroke };
    return { ...nd, stroke: on ? { ...stroke, ...(stroke.width === 0 ? { width: 12 } : {}), gradient: { ...gradientFromColour(valueAt(nd, 'stroke.color', t)), along: true } } : { ...stroke, color: now.colors[0] } };
  });
}

/**
 * Lays a group's parts out in a row or a column, or stops (null). Turning it on keeps the parts in
 * the order they stand in now and the row where they are; turning it off leaves each where it is.
 */
export function setFlow(scene, id, patch, t = 0, sources = {}) {
  const group = findNode(scene, id);
  if (group?.kind !== 'group') return scene;
  const kids = scene.nodes.filter((nd) => nd.parent === id && nd.kind !== 'camera');
  if (patch && group.flow) return updateNode(scene, id, (nd) => ({ ...nd, flow: normalizeFlow({ ...nd.flow, ...patch }) }));
  const { resolved } = evaluateScene(scene, t, sources);
  const world = resolved.get(id)?.world;
  // Where a part's own origin is, in the group's space.
  const placeOf = (nd) => {
    const m = resolved.get(nd.id)?.world;
    return m && world ? apply(invert(world), ...apply(m, Number(valueAt(nd, 'transform.anchorX', t)) || 0, Number(valueAt(nd, 'transform.anchorY', t)) || 0)) : [0, 0];
  };
  if (!patch) {
    let next = updateNode(scene, id, ({ flow: _gone, ...rest }) => rest);
    kids.forEach((nd) => {
      const [x, y] = placeOf(nd);
      if (!isAnimated(nd, 'transform.x')) next = setValue(next, nd.id, 'transform.x', Math.round(x * 10) / 10, t);
      if (!isAnimated(nd, 'transform.y')) next = setValue(next, nd.id, 'transform.y', Math.round(y * 10) / 10, t);
    });
    return next;
  }
  const flow = normalizeFlow(patch);
  const along = flow.dir === 'column' ? 1 : 0;
  const places = new Map(kids.map((nd) => [nd.id, placeOf(nd)]));
  const middle = [0, 1].map((i) => { const v = kids.map((nd) => places.get(nd.id)[i]); return v.length ? (Math.min(...v) + Math.max(...v)) / 2 : 0; });
  const ordered = kids.slice().sort((a, b) => places.get(a.id)[along] - places.get(b.id)[along]);
  const rank = new Set(kids.map((nd) => nd.id));
  let at = 0;
  let next = { ...scene, nodes: scene.nodes.map((nd) => (rank.has(nd.id) ? ordered[at++] : nd)) };
  next = { ...next, nodes: flatten(next.nodes) };
  kids.forEach((nd) => { next = atItsPlace(next, nd.id); });
  if (world && kids.length && !isAnimated(group, 'transform.x') && !isAnimated(group, 'transform.y')) {
    const out = invert(group.parent ? resolved.get(group.parent)?.world || [1, 0, 0, 1, 0, 0] : [1, 0, 0, 1, 0, 0]);
    const [x, y] = apply(out, ...apply(world, middle[0], middle[1])); const [ox, oy] = apply(out, ...apply(world, 0, 0));
    next = updateNode(next, id, (nd) => ({ ...nd, transform: { ...nd.transform, x: Math.round(((nd.transform?.x || 0) + x - ox) * 10) / 10, y: Math.round(((nd.transform?.y || 0) + y - oy) * 10) / 10 } }));
  }
  return updateNode(next, id, (nd) => ({ ...nd, flow }));
}

/**
 * Copies of a part (V2.9.63, ./repeat.js): `patch` changes its setting
 * (made from the defaults when it has none), null takes the copies away.
 */
export function setRepeat(scene, id, patch) {
  return updateNode(scene, id, (nd) => {
    const out = { ...nd };
    const clean = patch === null ? null : normalizeRepeat({ ...(nd.repeat || REPEAT_DEFAULTS), ...patch });
    if (clean) out.repeat = clean; else delete out.repeat;
    return out;
  });
}

/** The special effects a part wears, in the panel's order (V2.9.85, ./looks.js). */
export const looksOn = (node) => LOOKS.filter((l) => node?.looks?.[l.id] !== undefined || node?.code?.[`looks.${l.id}`]);

/** Puts a special effect on a part at its starting strength, or takes it off with its keys, its code and its own settings. */
export function setLook(scene, id, lookId, on) {
  const def = LOOKS.find((l) => l.id === lookId);
  if (!def) return scene;
  return updateNode(scene, id, (nd) => {
    const looks = { ...(nd.looks || {}) };
    if (on) return { ...nd, looks: { ...looks, [lookId]: looks[lookId] ?? def.start } };
    delete looks[lookId];
    (def.more || []).forEach((m) => { delete looks[m.key]; });
    const out = { ...nd, looks };
    if (!Object.keys(looks).length) delete out.looks;
    if (nd.code?.[`looks.${lookId}`]) { const code = { ...nd.code }; delete code[`looks.${lookId}`]; if (Object.keys(code).length) out.code = code; else delete out.code; }
    return out;
  });
}

/** Breaking a part apart (./shatter.js): a style to start from, or null to make it whole again. */
export function setShatter(scene, id, style) {
  return updateNode(scene, id, (nd) => {
    const out = { ...nd };
    if (!style) {
      delete out.shatter;
      if (nd.code?.['shatter.amount']) { const code = { ...nd.code }; delete code['shatter.amount']; if (Object.keys(code).length) out.code = code; else delete out.code; }
      return out;
    }
    const k = Math.min(scene.width, scene.height) / 1080;
    const look = { ...(SHATTER_LOOKS[style] || SHATTER_LOOKS.shards) };
    look.power = Math.round(look.power * k); look.gravity = Math.round(look.gravity * k);
    out.shatter = { ...SHATTER_DEFAULTS, ...(nd.shatter || {}), ...look };
    return out;
  });
}

/** A patch on a particles part's settings (./particles.js), kept safe. */
export function setParticles(scene, id, patch) {
  return updateNode(scene, id, (nd) => (nd.kind === 'particles' ? { ...nd, particles: normalizeParticles({ ...nd.particles, ...patch }) } : nd));
}
/** One of the ready looks (confetti, snow…) on a particles part: all its settings, and where it comes from. Its start, and anything keyed, stay. */
export function setParticleLook(scene, id, lookId) {
  const { particles, x, y } = particlesFromLook(lookId, scene);
  const nd = findNode(scene, id);
  if (nd?.kind !== 'particles') return scene;
  const next = setParticles(scene, id, { ...particles, start: nd.particles.start });
  if (nd.parent || isKeyframed(nd.transform.x) || isKeyframed(nd.transform.y) || nd.follow) return next;
  return updateNode(next, id, (n) => ({ ...n, transform: { ...n.transform, x, y } }));
}

/**
 * Motion blur for a part (V2.9.64, ./motionBlur.js): a patch on its
 * setting (shutter, samples), or null to take it off.
 */
export function setMotionBlur(scene, id, patch) {
  return updateNode(scene, id, (nd) => {
    const out = { ...nd };
    const clean = patch === null ? null : normalizeMotionBlur({ ...(nd.motionBlur || MOTION_BLUR_DEFAULTS), ...patch });
    if (clean) out.motionBlur = clean; else delete out.motionBlur;
    return out;
  });
}

/**
 * Makes a property move with the sound (V2.9.63, ./soundMotion.js): its
 * keyframes become `curve` (from beatPulse or loudnessCurve), from the value
 * it had (`t` = the playhead) up `amount` of the way. That value is kept
 * (soundBase), so making it again, or taking it off, starts from it and not
 * from the middle of a pulse.
 */
export function applySoundMotion(scene, id, path, curve, amount, t) {
  return updateNode(scene, id, (nd) => {
    const base = Number.isFinite(nd.soundBase?.[path]) ? nd.soundBase[path] : Number(valueAt(nd, path, t)) || (path === 'transform.scale' || path === 'transform.opacity' ? 1 : 0);
    const keyed = soundKeyframes(path, base, amount, curve);
    if (!keyed) return nd;
    const [group, field] = path.split('.');
    const groupNow = nd[group] || (group === 'effects' ? { ...EFFECT_DEFAULTS } : {});
    return { ...nd, [group]: { ...groupNow, [field]: keyed }, soundBase: { ...(nd.soundBase || {}), [path]: base } };
  });
}

/** Stops a property moving with the sound: back to the value it had before, no keyframes. */
export function removeSoundMotion(scene, id, path) {
  return updateNode(scene, id, (nd) => {
    if (!Number.isFinite(nd.soundBase?.[path])) return nd;
    const [group, field] = path.split('.');
    const soundBase = { ...nd.soundBase };
    const base = soundBase[path];
    delete soundBase[path];
    const out = { ...nd, [group]: { ...(nd[group] || {}), [field]: base } };
    if (Object.keys(soundBase).length) out.soundBase = soundBase; else delete out.soundBase;
    return out;
  });
}

/** Seconds a text part's coming in (or going out) takes, for its words now. */
export function textAnimLength(node, which, content) {
  const entry = node?.textAnim?.[which];
  return entry ? entryLength(entry, textUnits(content ?? '', entry.by).length) : 0;
}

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

/** A property moving with the voice for as long as there is one: code, so it stays with the voice wherever that goes. */
export function setVoiceMotion(scene, id, path, amount) {
  const code = voiceCode(path, amount);
  if (!code) return scene;
  // A glow needs the part's effects to be there to add to.
  const ready = path.startsWith('effects.') ? updateNode(scene, id, (nd) => (nd.effects ? nd : { ...nd, effects: { ...EFFECT_DEFAULTS } })) : scene;
  return setCode(ready, id, path, code);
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

export function uniqueId(scene, base) {
  const taken = new Set(scene.nodes.map((nd) => nd.id));
  const stem = String(base || 'part').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'part';
  let id = stem; let i = 2;
  while (taken.has(id)) id = `${stem}-${i++}`;
  return id;
}

export function uniqueName(scene, base) {
  const taken = new Set(scene.nodes.map((nd) => nd.name));
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

const SHAPE_NAMES = { ellipse: 'Circle', rect: 'Square', star: 'Star', polygon: 'Hexagon', line: 'Line', icon: 'Icon' };
const KIND_NAMES = { group: 'Group', text: 'Text', media: 'Video', camera: 'Camera', particles: 'Particles', solid: '3D' };

/** The shape a new part starts as. */
export function defaultSpec(type, size = 240) {
  switch (type) {
    case 'rect': return { type: 'rect', w: size, h: size, r: Math.round(size * 0.12) };
    case 'star': return { type: 'star', points: 5, w: size, h: size, inner: 0.5 };
    case 'polygon': return { type: 'polygon', sides: 6, w: size, h: size };
    case 'line': return { type: 'line', x1: -size / 2, y1: 0, x2: size / 2, y2: 0 };
    case 'glyph': return { type: 'glyph', char: 'A', font: 'Poppins', size };
    // An icon from the library (V2.9.66): drawn as an outline, like the icon pickers show it.
    case 'icon': return { type: 'icon', name: 'Heart', size };
    default: return { type: 'ellipse', w: size, h: size };
  }
}

/**
 * Adds a part. kind: 'shape' (with shapeType), 'text', 'media' (the video) or
 * 'group'. It goes on top of its siblings, in the middle of the screen (or of
 * its parent). Returns { scene, id }.
 */
export function addNode(scene, { kind = 'shape', shapeType = 'ellipse', parent = null, colour = '#7C5CFF', name, icon, look = 'confetti', at = 0 } = {}) {
  const iconName = shapeType === 'icon' && icon ? String(icon) : null;
  const base = name || (iconName ? iconName.replace(/([a-z0-9])([A-Z])/g, '$1 $2') : kind === 'shape' ? SHAPE_NAMES[shapeType] || 'Shape' : kind === 'solid' ? { picture: '3D logo', shape: '3D shape', phone: 'Phone', laptop: 'Laptop' }[shapeType] || '3D words' : KIND_NAMES[kind] || 'Part');
  const id = uniqueId(scene, base);
  // A camera sits at the top level: it looks at the middle of the scene.
  if (kind === 'camera') parent = null;
  const atCentre = parent && findNode(scene, parent) ? { x: 0, y: 0 } : { x: scene.width / 2, y: scene.height / 2 };
  const size = Math.round(Math.min(scene.width, scene.height) * 0.22);
  const node = { id, name: uniqueName(scene, base), kind, parent: parent && findNode(scene, parent) ? parent : null, transform: { ...TRANSFORM_DEFAULTS, ...atCentre } };
  if (kind === 'shape') {
    node.shape = defaultSpec(shapeType, size);
    if (iconName) node.shape.name = iconName;
    if (shapeType === 'line') node.stroke = { ...GROUP_DEFAULTS.stroke, color: colour, width: 12 };
    else if (shapeType === 'icon') node.stroke = { ...GROUP_DEFAULTS.stroke, color: colour, width: iconStroke(size) };
    else node.fill = { color: colour };
  } else if (kind === 'text') {
    node.text = { ...GROUP_DEFAULTS.text, content: 'Your words', size: Math.round(scene.width * 0.08) };
  } else if (kind === 'media') {
    node.media = { source: 'video', w: Math.round(scene.width * 0.6), h: Math.round(scene.height * 0.34), fit: 'cover' };
  } else if (kind === 'particles') {
    const made = particlesFromLook(look, scene);
    node.particles = { ...made.particles, start: made.particles.already ? 0 : Math.round(at * 100) / 100 };
    if (!node.parent) { node.transform.x = made.x; node.transform.y = made.y; }
  } else if (kind === 'solid') {
    node.solid = newSolid(scene, shapeType);
  } else if (kind === 'camera') {
    node.camera = { ...CAMERA_DEFAULTS };
  }
  return { scene: { ...scene, nodes: flatten([...scene.nodes, node]) }, id };
}

/**
 * A shape drawn by hand on the video (V2.9.66): `d` is in scene pixels. It
 * becomes a visible outline part whose middle is where it was drawn, so it
 * turns and grows round its own centre. Returns { scene, id }.
 */
export function addDrawnShape(scene, d, { colour = '#FFFFFF', width = 12, parent = null } = {}) {
  const b = d && boundsOfD(d);
  if (!b || !(b.w > 0 || b.h > 0)) return { scene, id: null };
  const cx = b.x + b.w / 2; const cy = b.y + b.h / 2;
  const id = uniqueId(scene, 'Drawing');
  const node = {
    id, name: uniqueName(scene, 'Drawing'), kind: 'shape', parent: null,
    transform: { ...TRANSFORM_DEFAULTS, x: r1(cx), y: r1(cy) },
    shape: { type: 'svg', d: absolutePath(d, 1, -cx, -cy) },
    stroke: { ...GROUP_DEFAULTS.stroke, color: colour, width }
  };
  let next = { ...scene, nodes: flatten([...scene.nodes, node]) };
  if (parent && findNode(scene, parent)) next = setParent(next, id, parent, 0);
  return { scene: next, id };
}

/** A new 3D thing: its words, a logo, a shape, a phone or a laptop, at a size that suits the frame. */
function newSolid(scene, what) {
  const u = Math.min(scene.width, scene.height);
  const s = { ...SOLID_DEFAULTS };
  if (what === 'picture') return { ...s, type: 'picture', size: Math.round(u * 0.5), depth: 12, edge: 1.5, side: '#C9CED8', stay: 'swing' };
  if (what === 'phone') return { ...s, type: 'phone', size: Math.round(u * 0.95), color: '#0B0D12', side: '#8E949F', turn: -28, tilt: 6, stay: 'float' };
  if (what === 'laptop') return { ...s, type: 'laptop', size: Math.round(u * 0.8), color: '#0B0D12', side: '#B9BEC8', turn: -24, tilt: 14, stay: 'float' };
  if (what && what !== 'text') return { ...s, type: 'shape', shape: what === 'shape' ? 'ball' : what, size: Math.round(u * 0.35), color: '#FF6A1F', side: '#FF6A1F', stay: 'spin' };
  // Five letters fill about three quarters of the frame's width.
  return { ...s, size: Math.round(Math.min(u * 0.4, scene.width * 0.22)) };
}

/** What a part can be given thickness from: its words, a closed shape, or a picture. */
export const canBeSolid = (node, t = 0) => !!node && ((node.kind === 'text' && !!String(valueAt(node, 'text.content', t) || '').trim())
  || (node.kind === 'shape' && isClosedSpec(valueAt(node, 'shape', t)) && !!node.fill)
  || (node.kind === 'media' && /^image:/.test(String(valueAt(node, 'media.source', t)))));

/** A flat part made into a real 3D one, where it is, with its own words, outline, picture and colour. */
export function makeSolid(scene, id, t = 0) {
  const node = findNode(scene, id);
  if (!canBeSolid(node, t)) return scene;
  const u = Math.min(scene.width, scene.height); const colour = partColour(node, t) || '#FFFFFF'; const side = colour === '#FF6A1F' ? '#FFFFFF' : '#FF6A1F';
  let solid;
  if (node.kind === 'shape' && valueAt(node, 'shape', t)?.type === 'glyph') {
    const g = valueAt(node, 'shape', t);
    solid = { ...SOLID_DEFAULTS, content: g.char, font: g.font || 'Poppins', size: Number(g.size) || 200, color: colour, side };
  } else if (node.kind === 'text') {
    const v = (k) => valueAt(node, `text.${k}`, t);
    solid = { ...SOLID_DEFAULTS, content: String(v('content')), font: v('font'), weight: v('weight'), size: Number(v('size')) || 64, align: v('align') || 'center', color: colour, side };
  } else if (node.kind === 'media') {
    const w = Number(valueAt(node, 'media.w', t)) || u * 0.5; const h = Number(valueAt(node, 'media.h', t)) || w;
    solid = { ...newSolid(scene, 'picture'), stay: 'still', source: valueAt(node, 'media.source', t), size: Math.max(w, h), ratio: w / h };
  } else {
    const d = pathData(valueAt(node, 'shape', t)); const b = boundsOfD(d); const k = 100 / Math.max(b.w, b.h, 1);
    solid = { ...SOLID_DEFAULTS, type: 'shape', shape: 'path', d: absolutePath(d, k, -(b.x + b.w / 2) * k, -(b.y + b.h / 2) * k), size: Math.max(b.w, b.h), color: colour, side };
  }
  return updateNode(scene, id, (old) => {
    const next = { ...old, kind: 'solid', solid };
    ['text', 'shape', 'fill', 'stroke', 'media', 'textAnim', 'wordStyles', 'wordMoves', 'onPath', 'hug', 'mask', 'glass'].forEach((k) => delete next[k]);
    return next;
  });
}

/** An icon's outline width for its size: the library's own 2 in 24. */
export const iconStroke = (size) => Math.max(2, Math.round((Number(size) || 240) / 12));

/** Removes a part and everything under it; anything that pointed at them lets go. */
export function removeNode(scene, id) {
  const gone = subtreeIds(scene, id);
  const nodes = scene.nodes.filter((nd) => !gone.has(nd.id)).map((nd) => {
    let next = nd;
    if (nd.matte && gone.has(nd.matte)) { next = { ...next }; delete next.matte; }
    if (nd.follow?.target && gone.has(nd.follow.target)) { next = { ...next }; delete next.follow; }
    if (nd.onPath?.target && gone.has(nd.onPath.target)) { next = { ...next }; delete next.onPath; }
    if (nd.react?.target && gone.has(nd.react.target)) { next = { ...next }; delete next.react; }
    if (nd.hug?.target && gone.has(nd.hug.target)) { next = { ...next }; delete next.hug; }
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
    if (copy.onPath?.target && map.has(copy.onPath.target)) copy.onPath.target = map.get(copy.onPath.target);
    if (copy.hug?.target && map.has(copy.hug.target)) copy.hug.target = map.get(copy.hug.target);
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
  // In a row or column its place comes from the row: it goes to the end of it.
  if (target && findNode(next, target).flow) next = atItsPlace(next, id);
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
/**
 * A text part's rough size without a canvas (letters about 0.56 of the size
 * wide): its longest line with its letter spacing, and its lines' height.
 * `top` is the first line's offset (lines are centred on the one line's place,
 * as render.js layoutText draws them).
 */
function textBlock(content, size, tracking, lineHeight) {
  const lines = String(content || '').split('\n');
  const longest = Math.max(...lines.map((l) => [...l].length));
  const lh = (Number(lineHeight) > 0 ? Number(lineHeight) : 1.2) * size;
  const w = longest * size * 0.56 + Math.max(0, longest - 1) * (Number(tracking) || 0) * size;
  return { w, h: size + (lines.length - 1) * lh, top: -((lines.length - 1) / 2) * lh };
}

export function nodeFrame(scene, id, t, sources = {}, now = null) {
  const { resolved } = now || evaluateScene(scene, t, sources);
  const r = resolved.get(id);
  if (!r) return null;
  let box;
  if (r.d) box = boundsOfD(r.d);
  else if (r.set) box = { ...r.set.box };
  // Words as they really measure, and a group by all that is in it (V2.9.118).
  else if ((r.node.kind === 'text' || r.node.kind === 'group' || r.node.kind === 'solid') && resolved.boxOf?.(id)?.w > 0) box = { ...resolved.boxOf(id) };
  else if (r.node.kind === 'text' && r.text) {
    const size = Number(r.text.size) || 64;
    const { w, h, top } = textBlock(r.text.content, size, r.text.tracking, r.text.lineHeight);
    const left = r.text.align === 'left' ? 0 : r.text.align === 'right' ? -w : -w / 2;
    box = { x: left, y: top - size * 0.8, w, h };
  } else if (r.node.kind === 'media' && r.media) {
    const w = Number(r.media.w) || scene.width; const h = Number(r.media.h) || scene.height;
    box = { x: -w / 2, y: -h / 2, w, h };
  } else if (r.node.kind === 'particles') {
    // Where they come from: its box, big enough to take hold of.
    const w = Math.max(80, r.node.particles.areaW); const h = Math.max(80, r.node.particles.areaH);
    box = { x: -w / 2, y: -h / 2, w, h };
  } else box = { x: -24, y: -24, w: 48, h: 48 };
  if (!(box.w > 0)) box = { ...box, x: box.x - 12, w: 24 };
  if (!(box.h > 0)) box = { ...box, y: box.y - 12, h: 24 };
  // In 3D (./space3d.js), where it shows: its outline through the camera, unless part of it is behind it.
  const h = resolved.view && r.world3 ? planeHomography([1, 0, 0, 1, 0, 0], resolved.view, null, r.world3) : null;
  const seen = (x, y) => (h ? projectPoint(h, x, y) : null);
  const at = (x, y) => { const p = seen(x, y); return p ? [p.x, p.y] : apply(r.world, x, y); };
  const box4 = [[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]];
  const corners = h && box4.every(([x, y]) => seen(x, y)) ? box4.map(([x, y]) => at(x, y)) : box4.map(([x, y]) => apply(r.world, x, y));
  const parentWorld = r.node.parent && resolved.get(r.node.parent) ? resolved.get(r.node.parent).world : [1, 0, 0, 1, 0, 0];
  const anchorX = Number(valueAt(r.node, 'transform.anchorX', t)) || 0;
  const anchorY = Number(valueAt(r.node, 'transform.anchorY', t)) || 0;
  return { world: r.world, parentWorld, box, corners, origin: h && seen(anchorX, anchorY) ? at(anchorX, anchorY) : apply(r.world, anchorX, anchorY), visible: r.visible || r.helperParent };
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
    // From the piece between them, not the endless line: a drag back and forth along one line stays (V2.9.150).
    const on = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / (len * len)));
    const dist = Math.hypot(px - ax - (bx - ax) * on, py - ay - (by - ay) * on);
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
 * How far along its line a drag was at each moment (V2.9.148): the keys that
 * make a part ride the path as the finger went, pauses and all. `samples` are
 * [{ t, x, y }]; the waiting before and after is left out. Null for no drag.
 */
export function rideOf(samples, tolerance = 0.015) {
  const list = (samples || []).filter((p, i, all) => i === 0 || p.t > all[i - 1].t);
  if (list.length < 2) return null;
  let run = 0;
  const along = list.map((p, i) => { if (i) run += Math.hypot(p.x - list[i - 1].x, p.y - list[i - 1].y); return [p.t, run]; });
  if (!(run > 0)) return null;
  const first = Math.max(0, along.findIndex(([, d]) => d > run * 0.01) - 1);
  const last = along.findIndex(([, d]) => d >= run * 0.995);
  const from = along[first][0]; const took = Math.max(0.15, along[last][0] - from);
  // Few keys, where the speed changes, so that they can still be moved by hand.
  const pts = simplify(along.slice(first, last + 1).map(([t, d]) => [(t - from) / took, d / run]), tolerance);
  pts[0] = [0, 0]; pts[pts.length - 1] = [1, 1];
  return { duration: took, keys: pts.map(([t, v]) => ({ t: t * took, v: Math.round(v * 1000) / 1000 })) };
}

/**
 * Sends a part along a path drawn on the video (scene pixels): the path
 * becomes a hidden helper part of its own (editable, shown while the part is
 * picked), and the part rides it from time t for `duration` seconds. Its own
 * position becomes an offset from the path, so it is set to zero. Returns
 * { scene, pathId }. One that has already moved by t goes on from there
 * (V2.9.150): what it did before stays, and the new path joins the end.
 */
export function followDrawnPath(scene, id, d, t, duration = 2, { orient = false, ride = null } = {}) {
  const node = findNode(scene, id);
  if (!node || !d) return { scene, pathId: null };
  // Re-drawing replaces the part's previous drawn path.
  let working = scene;
  const old = node.follow?.target && findNode(scene, node.follow.target);
  if (old && old.drawnFor === id) working = removeNode(working, old.id);
  const mine = old?.drawnFor === id ? node.follow : null;
  const before = joinedTo(node, mine && evaluateProp(old.shape, t)?.d, t);
  const keys = ride ? ride.keys.map((k, i, all) => ({ t: Math.round((t + (k.t * duration) / ride.duration) * 1000) / 1000, v: k.v, ...(i ? { e: i === all.length - 1 && k.t - all[i - 1].t < 0.35 ? 'cubic-out' : 'linear' } : {}) })) : [{ t, v: 0 }, { t: t + Math.max(0.1, duration), v: 1, e: DEFAULT_KEY_EASING }];
  if (before) {
    const was = pathLength(before.d); const more = pathLength(d); const all = was + more;
    const share = (v) => Math.round((v / all) * 1e6) / 1e6;
    const joined = `${before.d} ${absolutePath(d, 1, -before.x, -before.y)}`;
    // Up to now as it was, then, in no time, onto the new line.
    const progress = [...before.keys.map((k) => ({ ...k, v: share(k.v * was) })), ...keys.map((k, i) => ({ ...k, t: i ? k.t : t + 0.002, v: share(was + 0.01 + k.v * (more - 0.01)), ...(i ? {} : { e: 'linear' }) }))];
    d = joined; keys.splice(0, keys.length, ...progress);
  }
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
    transform: { ...nd.transform, ...(before ? { x: heldFrom(nd.transform.x, t, before.x), y: heldFrom(nd.transform.y, t, before.y) } : { x: 0, y: 0 }) },
    follow: {
      target: pathId, orient: !!orient,
      // As the hand went, a flick settling at the end; else evenly there in `duration`.
      progress: { k: keys }
    }
  }));
  return { scene: working, pathId };
}

/** A value's keys up to t, and from there on still at `now`: what it was going to do later gives way to the hand. */
const heldFrom = (prop, t, now) => {
  if (!isKeyframed(prop) || !prop.k.some((k) => k.t < t - KEY_TOLERANCE)) return now;
  const kept = prop.k.filter((k) => k.t <= t + KEY_TOLERANCE);
  return { k: Math.abs(kept[kept.length - 1].t - t) <= KEY_TOLERANCE || kept.length === prop.k.length ? kept : [...kept, { t, v: now, e: 'linear' }] };
};

/**
 * What a part has already done by t, for a new path to be joined to: { d, keys,
 * x, y } (its offset from the path then), or null when it has not moved yet.
 */
function joinedTo(node, ridden, t) {
  const xy = ['x', 'y'].map((k) => node.transform?.[k]);
  const at = { x: Number(evaluateProp(xy[0], t)) || 0, y: Number(evaluateProp(xy[1], t)) || 0 };
  const began = (p) => isKeyframed(p) && p.k[0].t < t - KEY_TOLERANCE;
  const progress = node.follow?.progress;
  if (ridden) {
    if (!began(progress) && !xy.some(began)) return null;
    const keys = isKeyframed(progress) ? progress.k.filter((k) => k.t < t - KEY_TOLERANCE) : [];
    return { d: ridden, ...at, keys: [...keys, { t, v: Number(evaluateProp(progress, t)) || 0, e: 'linear' }] };
  }
  // Only its own position so far: it stays at the start of a path of no length to speak of.
  return !node.follow && xy.some(began) ? { d: 'M0,0L0.02,0', ...at, keys: [{ t: Math.max(0, t - 0.002), v: 0 }, { t, v: 0 }] } : null;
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

// --- Many keys at once (the Motion Studio page's timeline) --------------------------------

/**
 * A key picked on the wide timeline: { id, root, t } — which part, which
 * property, which time. Picks address keys exactly as the parts hold them.
 */
const pickKey = (p) => `${p.id}|${p.root}`;
function groupPicks(picks) {
  const groups = new Map();
  (picks || []).forEach((p) => {
    if (!p || !p.id || !p.root || !Number.isFinite(p.t)) return;
    const k = pickKey(p);
    if (!groups.has(k)) groups.set(k, { id: p.id, root: p.root, times: [] });
    groups.get(k).times.push(p.t);
  });
  return [...groups.values()];
}

/** How far the picked keys may move together and stay inside 0…length. */
export function clampShift(picks, delta, length = Infinity) {
  const times = (picks || []).map((p) => p.t);
  if (!times.length) return 0;
  const lo = Math.min(...times); const hi = Math.max(...times);
  return Math.max(-lo, Math.min(Number.isFinite(length) ? length - hi : delta, delta));
}

/**
 * Moves every picked key by delta seconds, together (After Effects: drag a
 * selection of keyframes). Keys that were not picked and land under a moved
 * key are replaced by it. Always applied to the scene as it was when the drag
 * began, so a long drag never accumulates rounding.
 */
export function shiftKeys(scene, picks, delta, length = Infinity) {
  const d = clampShift(picks, delta, length);
  if (!d) return scene;
  let next = scene;
  groupPicks(picks).forEach(({ id, root, times }) => {
    const { rootSegs } = propRoot(root);
    next = updateNode(next, id, (nd) => {
      const raw = getIn(nd, rootSegs);
      if (!isKeyframed(raw)) return nd;
      const moving = raw.k.filter((k) => times.some((t) => sameTime(k.t, t)));
      if (!moving.length) return nd;
      const moved = moving.map((k) => ({ ...k, t: Math.round(Math.max(0, k.t + d) * 1000) / 1000 }));
      const staying = raw.k.filter((k) => !moving.includes(k) && !moved.some((m) => sameTime(m.t, k.t)));
      return setIn(nd, rootSegs, { k: [...staying, ...moved].sort((a, b) => a.t - b.t) });
    });
  });
  return next;
}

/** The picks after shiftKeys moved them (to keep them picked). */
export function shiftedPicks(picks, delta, length = Infinity) {
  const d = clampShift(picks, delta, length);
  return (picks || []).map((p) => ({ ...p, t: Math.round(Math.max(0, p.t + d) * 1000) / 1000 }));
}

/** Removes every picked key (a property left with none keeps the value it had there). */
export function deleteKeys(scene, picks) {
  let next = scene;
  (picks || []).forEach((p) => { next = deleteKey(next, p.id, p.root, p.t); });
  return next;
}

/** The same curve into every picked key (After Effects' Easy Ease on a selection). */
export function setKeysEasing(scene, picks, easing) {
  let next = scene;
  (picks || []).forEach((p) => { next = setKeyEasing(next, p.id, p.root, p.t, easing); });
  return next;
}

/**
 * Copies the picked keys: their values and curves, timed from the earliest
 * one, so they can be pasted at any moment (on the same part or another).
 */
export function copyKeys(scene, picks) {
  const list = [];
  (picks || []).forEach((p) => {
    const node = findNode(scene, p.id);
    const raw = node && getIn(node, propRoot(p.root).rootSegs);
    const key = isKeyframed(raw) && raw.k.find((k) => sameTime(k.t, p.t));
    if (key) list.push({ id: p.id, root: p.root, t: key.t, v: key.v, e: key.e });
  });
  if (!list.length) return null;
  const start = Math.min(...list.map((k) => k.t));
  return { keys: list.map((k) => ({ ...k, t: Math.round((k.t - start) * 1000) / 1000 })) };
}

/**
 * Pastes copied keys at time `at`. Keys copied from ONE part can go onto
 * another (`onto`); keys from several parts go back onto their own parts.
 * Returns { scene, picks } so the pasted keys can be picked.
 */
export function pasteKeys(scene, clip, at, { onto = null, length = Infinity } = {}) {
  if (!clip?.keys?.length) return { scene, picks: [] };
  const fromOne = new Set(clip.keys.map((k) => k.id)).size === 1;
  let next = scene;
  const picks = [];
  clip.keys.forEach((k) => {
    const id = fromOne && onto ? onto : k.id;
    if (!findNode(next, id)) return;
    const t = Math.round(Math.min(length, Math.max(0, at + k.t)) * 1000) / 1000;
    const { rootSegs } = propRoot(k.root);
    next = updateNode(next, id, (nd) => {
      const raw = getIn(nd, rootSegs);
      const keys = isKeyframed(raw) ? raw.k.filter((x) => !sameTime(x.t, t)) : [];
      const key = { t, v: k.v };
      if (k.e) key.e = k.e;
      return setIn(nd, rootSegs, { k: [...keys, key].sort((a, b) => a.t - b.t) });
    });
    picks.push({ id, root: k.root, t });
  });
  return { scene: next, picks };
}

// --- One-click animations (V2.9.33) ---------------------------------------------------------

/**
 * Ready animations for one part — what a person would otherwise build key by
 * key. Each writes ordinary keyframes (so it can be retimed, eased or
 * changed on the timeline afterwards), starting at the playhead:
 *   in    from somewhere else INTO the part as it is now;
 *   out   from the part as it is now to somewhere else;
 *   loop  over and over, from the playhead to the end of the motion.
 */
export const ANIMATION_PRESETS = [
  { id: 'fade-in', label: 'Fade in', group: 'in' },
  { id: 'rise-in', label: 'Rise in', group: 'in' },
  { id: 'slide-in', label: 'Slide in', group: 'in' },
  { id: 'pop-in', label: 'Pop in', group: 'in' },
  { id: 'drop-in', label: 'Drop and bounce', group: 'in' },
  { id: 'spin-in', label: 'Spin in', group: 'in' },
  { id: 'blur-in', label: 'Blur in', group: 'in' },
  { id: 'flip-in', label: 'Flip in', group: 'in' },
  { id: 'fly-in', label: 'Fly in from far', group: 'in' },
  { id: 'draw-on', label: 'Draw on', group: 'in', needs: 'stroke' },
  { id: 'shards-in', label: 'Come together', group: 'in', needs: 'look' },
  { id: 'dust-in', label: 'Form from dust', group: 'in', needs: 'look' },
  { id: 'little-in', label: 'Gather into one', group: 'in', needs: 'look', byHand: true },
  { id: 'burn-in', label: 'Burn in', group: 'in', needs: 'look' },
  { id: 'glitch-in', label: 'Glitch in', group: 'in', needs: 'look' },
  { id: 'fade-out', label: 'Fade out', group: 'out' },
  { id: 'sink-out', label: 'Sink out', group: 'out' },
  { id: 'slide-out', label: 'Slide out', group: 'out' },
  { id: 'pop-out', label: 'Pop out', group: 'out' },
  { id: 'blur-out', label: 'Blur out', group: 'out' },
  { id: 'flip-out', label: 'Flip out', group: 'out' },
  { id: 'fly-out', label: 'Fly away', group: 'out' },
  { id: 'shards-out', label: 'Burst apart', group: 'out', needs: 'look' },
  { id: 'little-out', label: 'Burst into little ones', group: 'out', needs: 'look', byHand: true },
  { id: 'little-back', label: 'Burst, hang, come back', group: 'out', needs: 'look', byHand: true },
  { id: 'flood', label: 'Fill the screen', group: 'out', byHand: true },
  { id: 'dust-out', label: 'Blow away', group: 'out', needs: 'look' },
  { id: 'burn-out', label: 'Burn away', group: 'out', needs: 'look' },
  { id: 'glitch-out', label: 'Glitch out', group: 'out', needs: 'look' },
  { id: 'pulse', label: 'Pulse', group: 'loop' },
  { id: 'float', label: 'Float', group: 'loop' },
  { id: 'spin', label: 'Spin', group: 'loop' },
  { id: 'swing', label: 'Swing', group: 'loop' },
  { id: 'blink', label: 'Blink', group: 'loop' },
  { id: 'turn-3d', label: 'Turn in 3D', group: 'loop' },
  // A camera's own moves (V2.9.65): 2.5 seconds from the playhead.
  { id: 'cam-push', label: 'Push in', group: 'camera' },
  { id: 'cam-pull', label: 'Pull out', group: 'camera' },
  { id: 'cam-glide', label: 'Glide across', group: 'camera' },
  { id: 'cam-orbit', label: 'Orbit', group: 'camera' },
  { id: 'cam-rise', label: 'Rise up', group: 'camera' }
];
export const PRESET_GROUPS = [
  { id: 'in', label: 'Coming in' },
  { id: 'out', label: 'Going out' },
  { id: 'loop', label: 'All the time' }
];
/** A camera part's one-click moves (V2.9.65). */
export const CAMERA_PRESET_GROUP = { id: 'camera', label: 'Camera moves' };

const r3 = (x) => Math.round(x * 1000) / 1000;

/** Replaces a property's keys between `from` and `to` with `keys` (others are kept). */
export function writeKeys(scene, id, root, keys, from, to) {
  const { rootSegs } = propRoot(root);
  return updateNode(scene, id, (nd) => {
    const raw = getIn(nd, rootSegs);
    const kept = isKeyframed(raw) ? raw.k.filter((k) => k.t < from - KEY_TOLERANCE || k.t > to + KEY_TOLERANCE) : [];
    const added = keys.map((k) => ({ t: r3(k.t), v: k.v, ...(k.e ? { e: k.e } : {}) }));
    return setIn(nd, rootSegs, { k: [...kept, ...added].sort((a, b) => a.t - b.t) });
  });
}

/**
 * Puts a ready animation on a part at scene time t. `length` is the motion's
 * length (nothing goes past it); `duration` how long an in or out takes.
 */
export function applyAnimationPreset(scene, id, presetId, { t = 0, length = 5, duration = 0.6 } = {}) {
  const node = findNode(scene, id);
  const preset = ANIMATION_PRESETS.find((p) => p.id === presetId);
  if (!node || !preset) return scene;
  const start = Math.max(0, Math.min(t, length - 0.05));
  // Breaking up needs a moment longer than a fade to be seen.
  const end = Math.min(length, start + (preset.needs === 'look' ? duration * 2 : duration));
  const now = (path) => Number(valueAt(node, path, start));
  const slide = Math.round(Math.min(scene.width, scene.height) * 0.18);
  let next = scene;
  const two = (root, a, b, e = 'cubic-out') => { next = writeKeys(next, id, root, [{ t: start, v: a }, { t: end, v: b, e }], start, end); };

  if (preset.group === 'in' || preset.group === 'out') {
    const into = preset.group === 'in';
    const pair = (root, away, e) => (into ? two(root, away, now(root), e || 'cubic-out') : two(root, now(root), away, e || 'cubic-in'));
    switch (presetId) {
      case 'fade-in': case 'fade-out': pair('transform.opacity', 0); break;
      case 'rise-in': case 'sink-out': pair('transform.y', now('transform.y') + slide * 0.5); pair('transform.opacity', 0); break;
      case 'slide-in': pair('transform.x', now('transform.x') - slide, 'expo-out'); pair('transform.opacity', 0); break;
      case 'slide-out': pair('transform.x', now('transform.x') + slide, 'expo-in'); pair('transform.opacity', 0); break;
      case 'pop-in': pair('transform.scale', 0, 'back-out'); pair('transform.opacity', 0); break;
      case 'pop-out': pair('transform.scale', 0, 'back-in'); pair('transform.opacity', 0); break;
      case 'drop-in': pair('transform.y', now('transform.y') - slide * 1.5, 'bounce-out'); break;
      case 'spin-in': pair('transform.rotation', now('transform.rotation') - 180, 'back-out'); pair('transform.scale', 0, 'back-out'); break;
      case 'blur-in': case 'blur-out': pair('effects.blur', 40); pair('transform.opacity', 0); break;
      case 'draw-on': two('stroke.trimEnd', 0, 1, 'cubic-in-out'); break;
      case 'shards-in': case 'shards-out': case 'dust-in': case 'dust-out': {
        const style = presetId.startsWith('dust') ? 'dust' : 'shards';
        // Its pieces stay as they were set when it already breaks up this way.
        if (node.shatter?.style !== style) next = setShatter(next, id, style);
        // Keys for coming in and going out can both be there: whole in between.
        two('shatter.amount', into ? 1 : 0, into ? 0 : 1, into ? 'cubic-out' : 'cubic-in');
        break;
      }
      case 'little-in': case 'little-out': case 'little-back': {
        if (node.shatter?.style !== 'little') next = setShatter(next, id, 'little');
        if (presetId !== 'little-back') { two('shatter.amount', into ? 0.9 : 0, into ? 0 : 1, into ? 'cubic-in-out' : 'quint-out'); break; }
        // Out fast, drifting while it hangs, and back in all at once.
        const long = Math.min(length, start + 2.6); const out = start + (long - start) * 0.3; const far = start + (long - start) * 0.72;
        next = writeKeys(next, id, 'shatter.amount', [{ t: start, v: 0 }, { t: out, v: 0.72, e: 'quart-out' }, { t: far, v: 0.84, e: 'sine-out' }, { t: long, v: 0, e: 'quart-in' }], start, long);
        break;
      }
      case 'flood': next = floodWith(next, id, { t: start, duration: Math.min(duration, length - start) }); break;
      case 'burn-in': case 'burn-out': two('looks.dissolve', into ? 1 : 0, into ? 0 : 1, 'linear'); break;
      case 'glitch-in': case 'glitch-out': two('looks.glitch', into ? 1 : 0, into ? 0 : 1, 'linear'); pair('transform.opacity', 0, into ? 'expo-out' : 'expo-in'); break;
      case 'flip-in': pair('transform.rotateY', now('transform.rotateY') - 90, 'back-out'); pair('transform.opacity', 0, 'expo-out'); break;
      case 'flip-out': pair('transform.rotateY', now('transform.rotateY') + 90, 'back-in'); pair('transform.opacity', 0, 'expo-in'); break;
      case 'fly-in': pair('transform.z', now('transform.z') + scene.width * 3, 'expo-out'); pair('transform.opacity', 0); break;
      case 'fly-out': pair('transform.z', now('transform.z') + scene.width * 3, 'expo-in'); pair('transform.opacity', 0); break;
      default: break;
    }
    return next;
  }

  if (preset.group === 'camera') {
    const cEnd = Math.min(length, start + 2.5);
    const move = (root, a, b) => { next = writeKeys(next, id, root, [{ t: start, v: a }, { t: cEnd, v: b, e: 'cubic-in-out' }], start, cEnd); };
    // A third of the way to what it looks at: everything about 1.5 times the size.
    const push = perspectiveDistance(Number(valueAt(node, 'camera.perspective', start)) || 50, scene.width) / 3;
    switch (presetId) {
      case 'cam-push': move('transform.z', now('transform.z'), now('transform.z') + push); break;
      case 'cam-pull': move('transform.z', now('transform.z') + push, now('transform.z')); break;
      case 'cam-glide': move('transform.x', now('transform.x') - scene.width * 0.15, now('transform.x') + scene.width * 0.15); move('transform.rotateY', now('transform.rotateY') - 10, now('transform.rotateY') + 10); break;
      case 'cam-orbit': move('transform.rotateY', now('transform.rotateY') - 30, now('transform.rotateY') + 30); break;
      case 'cam-rise': move('transform.y', now('transform.y') + scene.height * 0.1, now('transform.y') - scene.height * 0.1); move('transform.rotateX', now('transform.rotateX') + 12, now('transform.rotateX') - 4); break;
      default: break;
    }
    return next;
  }

  // Loops: from the playhead to the end of the motion.
  const span = Math.max(0.1, length - start);
  const beats = (every, values, e) => {
    const keys = [];
    for (let i = 0, at = start; at <= length + 1e-6; i++, at = start + i * every) keys.push({ t: at, v: values[i % values.length], ...(i ? { e } : {}) });
    return keys;
  };
  switch (presetId) {
    case 'pulse': { const s = now('transform.scale'); next = writeKeys(next, id, 'transform.scale', beats(0.4, [s, s * 1.08], 'sine-in-out'), start, length); break; }
    case 'float': { const y = now('transform.y'); next = writeKeys(next, id, 'transform.y', beats(1, [y, y - slide * 0.12], 'sine-in-out'), start, length); break; }
    case 'swing': { const r = now('transform.rotation'); next = writeKeys(next, id, 'transform.rotation', beats(0.6, [r - 8, r + 8], 'sine-in-out'), start, length); break; }
    case 'turn-3d': {
      const r = now('transform.rotateY');
      next = writeKeys(next, id, 'transform.rotateY', [{ t: start, v: r }, { t: length, v: r + 360 * Math.max(1, Math.round(span / 3)), e: 'linear' }], start, length);
      break;
    }
    case 'blink': { const o = now('transform.opacity'); next = writeKeys(next, id, 'transform.opacity', beats(0.5, [o, 0], 'steps(1)'), start, length); break; }
    case 'spin': {
      const r = now('transform.rotation');
      next = writeKeys(next, id, 'transform.rotation', [{ t: start, v: r }, { t: length, v: r + 360 * Math.max(1, Math.round(span / 2)), e: 'linear' }], start, length);
      break;
    }
    default: break;
  }
  return next;
}

// --- Turning a part into something else (V2.9.33) ---------------------------------------------
//
// "Change anything to anything": a circle becomes a star, words become a
// shape, a shape becomes the video, and it keeps everything that is not about
// what it IS: where it is and how it moves (its transform and every key), its
// effects, blend, timing, path following, rolling, its children, and its
// colour where the new kind has one.

/** What a part can be turned into, in menu order. */
export const TURN_INTO_OPTIONS = [
  { value: 'shape:ellipse', label: 'Circle' },
  { value: 'shape:rect', label: 'Square' },
  { value: 'shape:star', label: 'Star' },
  { value: 'shape:polygon', label: 'Hexagon' },
  { value: 'shape:line', label: 'Line' },
  { value: 'shape:icon', label: 'Icon' },
  { value: 'text', label: 'Text' },
  { value: 'media', label: 'The video' }
];

/** The part's own size at scene time t (before its transform), as { w, h }. */
export function partSize(node, t = 0) {
  if (!node) return { w: 0, h: 0 };
  if (node.kind === 'shape') {
    const spec = valueAt(node, 'shape', t);
    if (spec?.type === 'line') return { w: Math.hypot(spec.x2 - spec.x1, spec.y2 - spec.y1), h: 0 };
    if (spec?.type === 'glyph' || spec?.type === 'icon') return { w: Number(spec.size) || 0, h: Number(spec.size) || 0 };
    if (Number(spec?.w) > 0) return { w: Number(spec.w), h: Number(spec.h) || Number(spec.w) };
    return { w: 240, h: 240 };
  }
  if (node.kind === 'text') {
    const size = Number(valueAt(node, 'text.size', t)) || 64;
    const { w, h } = textBlock(valueAt(node, 'text.content', t), size, valueAt(node, 'text.tracking', t), valueAt(node, 'text.lineHeight', t));
    return { w: Math.max(size, w), h };
  }
  if (node.kind === 'media') return { w: Number(valueAt(node, 'media.w', t)) || 0, h: Number(valueAt(node, 'media.h', t)) || 0 };
  return { w: 0, h: 0 };
}

/**
 * What fills a closed shape: 'colour', 'gradient', 'video' or 'picture'. One
 * at a time, as the panel shows it (a picture or the video is drawn over both).
 */
export function fillKind(node, t = 0) {
  const media = valueAt(node, 'fill.media', t) || '';
  if (media) return media === 'video' ? 'video' : 'picture';
  return valueAt(node, 'fill.gradient', t) ? 'gradient' : 'colour';
}

/**
 * Fills a shape with one colour or a gradient, in place of what it had. Going
 * to a gradient starts from the shape's own colour; coming back keeps the
 * gradient's first colour. Copies nothing it does not need: the other kind goes.
 */
export function setFillKind(scene, id, kind, t = 0) {
  const node = findNode(scene, id);
  if (!node || node.kind !== 'shape' || !['colour', 'gradient', 'video'].includes(kind) || fillKind(node, t) === kind) return scene;
  const colour = partColour(node, t) || '#FFFFFF';
  return updateNode(scene, id, (old) => {
    const { media, gradient, ...fill } = old.fill || {};
    if (kind === 'video') return { ...old, fill: { ...(old.fill || {}), media: 'video' } };
    if (kind === 'gradient') return { ...old, fill: { ...fill, gradient: gradient || gradientFromColour(colour) } };
    return { ...old, fill: gradient ? { ...fill, color: colour } : fill };
  });
}

/** The part's main colour at t (a shape's fill or outline, the words' colour), or null. */
function partColour(node, t) {
  // An outline-only part (an icon, a line) has no fill of its own: its colour is its outline's.
  const c = node.kind === 'shape' ? (node.fill ? valueAt(node, 'fill.gradient', t)?.colors?.[0] ?? valueAt(node, 'fill.color', t) : valueAt(node, 'stroke.color', t))
    : node.kind === 'text' ? valueAt(node, 'text.color', t) : null;
  return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toUpperCase() : null;
}

// Which code paths belong to which kind (the rest is kept for every kind).
const KIND_ROOTS = { shape: ['shape', 'fill', 'stroke'], text: ['text'], media: ['media'] };

/**
 * Turns part `id` into `target` ('shape:<type>', 'text' or 'media'). Groups
 * stay groups. Returns the scene unchanged when it already is that.
 */
export function turnNodeInto(scene, id, target, t = 0) {
  const node = findNode(scene, id);
  if (!node || node.kind === 'group' || node.kind === 'solid' || !TURN_INTO_OPTIONS.some((o) => o.value === target)) return scene;
  const [kind, shapeType] = target.startsWith('shape:') ? ['shape', target.slice(6)] : [target, null];
  if (kind === node.kind && (kind !== 'shape' || valueAt(node, 'shape', t)?.type === shapeType)) return scene;
  const colour = partColour(node, t) || (kind === 'media' ? null : '#FFFFFF');
  const { w, h } = partSize(node, t);
  const big = Math.round(Math.max(w, h)) || 240;
  let next = updateNode(scene, id, (old) => {
    const out = { ...old, kind };
    ['shape', 'fill', 'stroke', 'text', 'media'].forEach((k) => delete out[k]);
    if (kind === 'shape') {
      if (shapeType === 'line') {
        out.shape = defaultSpec('line', big);
        out.stroke = { ...GROUP_DEFAULTS.stroke, color: colour, width: Math.max(4, Math.round(big * 0.05)) };
      } else if (shapeType === 'icon') {
        // An outline icon the size of the part's footprint.
        out.shape = defaultSpec('icon', big);
        out.stroke = { ...GROUP_DEFAULTS.stroke, color: colour, width: iconStroke(big) };
      } else {
        const sized = defaultSpec(shapeType, big);
        // A round or pointed shape keeps the part's footprint; a long text becomes a band, not a needle.
        out.shape = { ...sized, w: Math.round(Math.max(w, 24)), h: Math.round(Math.max(h || w, 24)) };
        if (shapeType === 'star' || shapeType === 'polygon' || shapeType === 'ellipse') {
          const side = Math.round(Math.max(24, old.kind === 'text' ? Math.max(h * 1.6, Math.min(w, h * 3)) : Math.max(w, h)));
          if (old.kind === 'text') { out.shape.w = side; out.shape.h = side; }
        }
        out.fill = { color: colour };
        // An outline it had as well as a fill stays; an icon's or a line's outline was its whole look, so it goes.
        const wasOutline = ['icon', 'line'].includes(valueAt(old, 'shape', t)?.type);
        if (old.stroke && old.kind === 'shape' && !wasOutline) out.stroke = old.stroke;
      }
      if (old.mask) out.mask = true;
    } else {
      delete out.mask;
      if (kind === 'text') {
        const words = old.kind === 'text' ? old.text?.content : (old.name || 'Your words');
        out.text = { ...GROUP_DEFAULTS.text, content: words || 'Your words', size: Math.round(Math.max(28, Math.min(h || 120, 220) * 0.5)), color: colour };
      } else {
        out.media = { source: 'video', w: Math.round(Math.max(w, 120)), h: Math.round(Math.max(h || w * 0.56, 120)), fit: 'cover' };
      }
    }
    // Code on a property the new kind no longer has goes; the rest stays.
    if (out.code) {
      const gone = Object.entries(KIND_ROOTS).filter(([k]) => k !== kind).flatMap(([, roots]) => roots);
      const code = Object.fromEntries(Object.entries(out.code).filter(([path]) => !gone.includes(path.split('.')[0])));
      if (Object.keys(code).length) out.code = code; else delete out.code;
    }
    return out;
  });
  // Only a shape can be a matte: parts seen through this one let go when it stops being one.
  if (kind !== 'shape') next = { ...next, nodes: next.nodes.map((nd) => (nd.matte === id ? (({ matte, ...rest }) => rest)(nd) : nd)) };
  return next;
}

/**
 * The Shape card's "Shape" choice: makes a shape part a different shape,
 * keeping its size. Going to or from an outline-only shape (an icon or a
 * line) swaps fill for outline the way turnNodeInto does, so it never ends
 * up invisible.
 */
export function setShapeType(scene, id, type, t = 0) {
  const node = findNode(scene, id);
  if (!node || node.kind !== 'shape') return scene;
  const from = valueAt(node, 'shape', t)?.type;
  if (from === type) return scene;
  const outlineOnly = (k) => k === 'icon' || k === 'line';
  if (outlineOnly(type) || outlineOnly(from)) {
    if (type === 'glyph') {
      const next = turnNodeInto(scene, id, 'shape:ellipse', t);
      const { w, h } = partSize(findNode(next, id), t);
      return setValue(next, id, 'shape', defaultSpec('glyph', Math.round(Math.max(w, h)) || 240), t);
    }
    return turnNodeInto(scene, id, `shape:${type}`, t);
  }
  const spec = valueAt(node, 'shape', t);
  return setValue(scene, id, 'shape', defaultSpec(type, Number(spec?.w) || Number(spec?.size) || 240), t);
}

/**
 * A morph in one click: from the shape it has at scene time t into `shapeType`,
 * over `duration` seconds (never past `length`, the motion's end). Its
 * footprint is kept, so it changes form, not size.
 */
export function morphNodeInto(scene, id, shapeType, t = 0, { duration = 0.6, length = Infinity, char = null } = {}) {
  const node = findNode(scene, id);
  if (!node || node.kind !== 'shape') return scene;
  const from = valueAt(node, 'shape', t);
  // A letter (V2.9.34) can become another letter; any other shape only a different one.
  const letter = shapeType === 'glyph' ? String(char || '').trim().slice(0, 2) : '';
  if (!from || (shapeType === 'glyph' ? !letter || (from.type === 'glyph' && from.char === letter) : from.type === shapeType)) return scene;
  const { w, h } = partSize(node, t);
  const size = Math.round(Math.max(w, h)) || 240;
  const to = shapeType === 'line' ? defaultSpec('line', size)
    // A letter keeps the font of the letter it was, and fills the part's height.
    : shapeType === 'glyph' ? { type: 'glyph', char: letter, font: from.type === 'glyph' && from.font ? from.font : 'Poppins', size: Math.round(h || w) || size }
      : { ...defaultSpec(shapeType, size), ...(w > 0 ? { w: Math.round(w), h: Math.round(h || w) } : {}) };
  const end = Math.min(t + duration, length);
  if (end - t < 0.05) return setValue(scene, id, 'shape', to, t);
  return writeKeys(scene, id, 'shape', [{ t, v: from }, { t: end, v: to, e: 'cubic-in-out' }], t, end);
}

// --- Parts that deal with each other (V2.9.150) ---------------------------------------------

/** What a part feels of another (./react.js): a patch, or null to stop. Sizes start from the scene's. */
export function setReact(scene, id, patch) {
  return updateNode(scene, id, (nd) => {
    const out = { ...nd };
    if (!patch) { delete out.react; return out; }
    const k = Math.min(scene.width, scene.height) / 1080;
    const react = normalizeReact({ ...REACT_DEFAULTS, strength: Math.round(REACT_DEFAULTS.strength * k), reach: Math.round(REACT_DEFAULTS.reach * k), ...nd.react, ...patch });
    if (react) out.react = react; else delete out.react;
    return out;
  });
}

/** Where a text's full stop goes at t, in the scene: { x, y, size }, or null when it is no text. */
export function fullStopOf(scene, id, t, sources = {}) {
  const { resolved } = evaluateScene(scene, t, sources); const r = resolved.get(id);
  if (r?.node.kind !== 'text' || !r.text?.content) return null;
  const set = typeset({ ...r.node, react: undefined, textAnim: undefined }, r.text, t, sources.measure || defaultMeasure());
  const line = set.lines[set.lines.length - 1]; const size = set.size * 0.23;
  const [x, y] = apply(r.world, line.left + line.width + size * 0.8, line.y - size / 2);
  return { x, y, size: size * Math.hypot(r.world[0], r.world[1]) };
}

export const JUMP_PLACES = [
  { id: 'end', label: 'Be its full stop' },
  { id: 'top', label: 'Land on it' },
  { id: 'middle', label: 'Into the middle' },
  { id: 'gone', label: 'Go into it and be gone' }
];

/**
 * Part `id` jumps to part `to`, in an arc, landing `duration` after t: on it,
 * into it, or as the full stop of its words (then it takes that size too).
 * 'gone': drawn straight in, smaller and smaller, until it is part of it.
 * What it did before, a path it rode included, stays as it was.
 */
export function jumpTo(scene, id, to, { t = 0, duration = 0.5, place = 'end', sources = {} } = {}) {
  const me = findNode(scene, id); const target = findNode(scene, to);
  if (!me || !target || id === to) return scene;
  const end = r3(t + duration);
  // Where it will land is measured on a target that is not being pushed about by it.
  const calm = { ...scene, nodes: scene.nodes.map((nd) => { if (!nd.react) return nd; const n = { ...nd }; delete n.react; return n; }) };
  const from = nodeFrame(calm, id, t, sources); const there = nodeFrame(calm, id, end, sources); const frame = nodeFrame(calm, to, end, sources);
  if (!from || !there || !frame) return scene;
  const size = partSize(me, t); const grown = (Number(valueAt(me, 'transform.scale', t)) || 1);
  const stop = place === 'end' ? fullStopOf(calm, to, end, sources) : null;
  if (place === 'gone') {
    const mid = [(frame.corners[0][0] + frame.corners[2][0]) / 2, (frame.corners[0][1] + frame.corners[2][1]) / 2];
    const inv = invert(there.parentWorld); const [mx, my] = [mid[0] - there.origin[0], mid[1] - there.origin[1]];
    const go = (s, k, by) => writeKeys(s, id, `transform.${k}`, [{ t, v: r1(Number(valueAt(me, `transform.${k}`, t)) || 0) }, { t: end, v: r1((Number(valueAt(me, `transform.${k}`, end)) || 0) + by), e: 'cubic-in' }], t, end);
    const moved = go(go(scene, 'x', inv[0] * mx + inv[2] * my), 'y', inv[1] * mx + inv[3] * my);
    return writeKeys(moved, id, 'transform.scale', [{ t, v: grown }, { t: end, v: 0, e: 'cubic-in' }], t, end);
  }
  const scale = stop ? stop.size / Math.max(1, size.w) : grown;
  // One that sinks under it is landed on where it will have sunk to.
  const sink = target.react?.target === id && target.react.how === 'down' ? target.react.strength : 0;
  const [p0, p1, p2] = frame.corners;
  const goal = stop ? [stop.x, stop.y] : place === 'middle' ? [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2] : [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2 - (size.h * scale) / 2 + sink];
  const back = invert(there.parentWorld); const at = (k, when) => Number(valueAt(me, `transform.${k}`, when)) || 0;
  const step = (a, b) => [back[0] * (b[0] - a[0]) + back[2] * (b[1] - a[1]), back[1] * (b[0] - a[0]) + back[3] * (b[1] - a[1])];
  const [dx, dy] = step(there.origin, goal);
  const x1 = at('x', end) + dx; const y1 = at('y', end) + dy; const x0 = at('x', t); const y0 = at('y', t);
  const high = Math.min(y0, y1) - Math.max(scene.height * 0.07, Math.abs(x1 - x0) * 0.22);
  // A ball thrown up slows as it rises and quickens as it falls: the top comes when the two agree.
  const up = Math.sqrt(y0 - high); const down = Math.sqrt(y1 - high); const top = r3(t + (duration * up) / (up + down));
  let next = writeKeys(scene, id, 'transform.x', [{ t, v: r1(x0) }, { t: end, v: r1(x1), e: 'linear' }], t, end);
  next = writeKeys(next, id, 'transform.y', [{ t, v: r1(y0) }, { t: top, v: r1(high), e: RISE }, { t: end, v: r1(y1), e: FALL }], t, end);
  if (Math.abs(scale - grown) > 0.005) next = writeKeys(next, id, 'transform.scale', [{ t, v: grown }, { t: end, v: Math.round(scale * 1000) / 1000, e: 'sine-in-out' }], t, end);
  return next;
}
const RISE = 'cubic-bezier(0.333, 0.667, 0.667, 1)';
const FALL = 'cubic-bezier(0.333, 0, 0.667, 0.333)';

const light = (hex) => { const v = parseInt(String(hex).slice(1, 7), 16); return (((v >> 16) & 255) * 299 + ((v >> 8) & 255) * 587 + (v & 255) * 114) / 255000; };

/**
 * Part `id` grows until it covers the whole screen, and is then the
 * background of what comes next: its colour stays behind everything, what was
 * on screen is gone under it, and it is itself again, small, in a colour that
 * shows. Parts already waiting to come in later are left alone.
 */
export function floodWith(scene, id, { t = 0, duration = 0.6, sources = {} } = {}) {
  const node = findNode(scene, id); const frame = nodeFrame(scene, id, t, sources); const end = r3(t + Math.max(0.1, duration));
  const there = nodeFrame(scene, id, end, sources);
  if (!node || !frame || !there) return scene;
  const own = Number(valueAt(node, 'transform.scale', t)) || 1; const after = Number(valueAt(node, 'transform.scale', end)) || own;
  const [cx, cy] = there.origin; const size = partSize(node, t);
  const far = Math.max(...[[0, 0], [scene.width, 0], [0, scene.height], [scene.width, scene.height]].map(([x, y]) => Math.hypot(x - cx, y - cy)));
  const outer = Math.hypot(there.parentWorld[0], there.parentWorld[1]) || 1;
  // A circle has to reach the corners; anything else, its narrow side does.
  const big = Math.ceil(((far * 2.15) / (Math.max(1, Math.min(size.w, size.h || size.w)) * outer)) * 10) / 10;
  // It covers everything a moment before the swap, and the background changes under it, so no frame (a blurred one reaches either side) sees between them.
  const full = Math.max(t + 0.02, end - 0.08); const swap = r3((full + end) / 2);
  const root = node.kind === 'text' ? 'text.color' : 'fill.color';
  const paint = node.kind === 'shape' || node.kind === 'text' ? valueAt(node, root, t) : null;
  const colour = typeof paint === 'string' && /^#[0-9a-f]{6}/i.test(paint) ? paint.slice(0, 7) : '#FFFFFF';
  let next = writeKeys(scene, id, 'transform.scale', [{ t, v: own }, { t: full, v: big, e: 'quart-in' }, { t: end, v: big }, { t: end + 0.001, v: after, e: 'linear' }], t, end + 0.001);
  const bg = scene.background; const was = bg ? evaluateProp(bg.color, t) : null;
  const shows = typeof was === 'string' && Math.abs(light(was) - light(colour)) > 0.3 ? was.slice(0, 7) : light(colour) > 0.5 ? '#0A0A0C' : '#F3F4F7';
  if (paint !== null) next = writeKeys(next, id, root, [{ t, v: colour }, { t: end, v: colour }, { t: end + 0.001, v: shows, e: 'linear' }], t, end + 0.001);
  const hold = (prop, a, b) => { const k = isKeyframed(prop) ? prop.k.filter((x) => x.t < swap - KEY_TOLERANCE) : []; return { k: [...(k.length ? k : [{ t: 0, v: a }]), { t: swap, v: isKeyframed(prop) ? evaluateProp(prop, swap) : a }, { t: r3(swap + 0.001), v: b, e: 'linear' }] }; };
  next = { ...next, background: { ...(bg || { color: colour }), color: hold(bg?.color, typeof was === 'string' ? was : colour, colour), opacity: hold(bg?.opacity, bg ? Number(evaluateProp(bg.opacity, 0) ?? 1) : 0, 1) } };
  delete next.background.color2; delete next.background.picture;
  // Under it now: gone. Not itself, what carries it, a path, a camera, or what comes in later.
  const keep = new Set(subtreeIds(next, id));
  for (let n = findNode(next, id); n?.parent; n = findNode(next, n.parent)) keep.add(n.parent);
  const starts = (nd) => { const first = Math.min(...[nd.textAnim?.in?.start, ...(nd.textAnim?.in?.at || [])].filter(Number.isFinite), Infinity); return Math.max(nd.in ?? 0, first === Infinity ? 0 : first); };
  return { ...next, nodes: next.nodes.map((nd) => (keep.has(nd.id) || nd.visible === false || nd.kind === 'camera' || (nd.parent && !keep.has(nd.parent)) || starts(nd) >= end - 0.05 || (nd.out !== undefined && nd.out <= end) ? nd : { ...nd, out: end })) };
}

/**
 * A line left where part `id` goes from t on, drawn as it goes: a part of its
 * own, under it, that can be made thicker, coloured or animated. Null id when
 * it rides no path. What it does to the path later is not followed.
 */
export function leaveLine(scene, id, t = 0) {
  const node = findNode(scene, id); const path = node?.follow?.target && findNode(scene, node.follow.target);
  const shape = path && evaluateProp(path.shape, t); const progress = node?.follow?.progress;
  if (!shape || !isKeyframed(progress)) return { scene, id: null };
  // Of a path drawn in several goes, the go it is on: a line is trimmed piece by piece.
  const now = Number(evaluateProp(progress, t + 0.003)) || 0;
  const goes = pathData(shape).split(/(?=M)/).filter((d) => d.trim()); const long = goes.map((d) => pathLength(d)); const all = long.reduce((a, b) => a + b, 0) || 1;
  let before = 0; let go = 0;
  while (go < goes.length - 1 && before + long[go] <= now * all + 0.02) { before += long[go]; go += 1; }
  const within = (v) => Math.max(0, Math.min(1, Math.round(((v * all - before) / (long[go] || 1)) * 1e5) / 1e5));
  const share = within(now); const k = [{ t, v: share }];
  for (const x of progress.k) { if (x.t <= t + 0.003) continue; if (x.v * all > before + long[go] + 0.05) break; k.push({ ...x, v: within(x.v) }); }
  if (k.length < 2) return { scene, id: null };
  const colour = node.kind === 'text' ? valueAt(node, 'text.color', t) : valueAt(node, 'fill.color', t);
  const size = partSize(node, t); const wide = Math.max(2, Math.min(size.w, size.h || size.w) * (Number(valueAt(node, 'transform.scale', t)) || 1));
  const lineId = uniqueId(scene, `${node.name || id} line`);
  const line = {
    id: lineId, name: uniqueName(scene, `${node.name || 'Part'} line`), kind: 'shape', parent: node.parent || null, in: r3(t),
    transform: { ...TRANSFORM_DEFAULTS, x: Number(valueAt(node, 'transform.x', t)) || 0, y: Number(valueAt(node, 'transform.y', t)) || 0 },
    shape: { type: 'svg', d: goes[go].trim() },
    stroke: { ...GROUP_DEFAULTS.stroke, color: typeof colour === 'string' ? colour : '#FFFFFF', width: Math.round(wide * 0.6), trimStart: share, trimEnd: { k } }
  };
  const at = scene.nodes.findIndex((nd) => nd.id === id);
  return { scene: { ...scene, nodes: flatten([...scene.nodes.slice(0, at), line, ...scene.nodes.slice(at)]) }, id: lineId };
}
