/**
 * THE SCENE (Motion Studio, V2.10) — a tree of nodes, each a thing on screen
 * (or an invisible helper), every property animatable (./props.js). The
 * model follows After Effects and Lottie: children move, turn and scale with
 * their parent; a node can be a MASK for its children (a shape with a video
 * inside); a node can FOLLOW another node's path, turning with it or ROLLING
 * along it like a wheel; a shape can MORPH into any other, letters included.
 *
 *   scene = { width, height, background?, nodes: [node] }     nodes in draw order, parents first
 *   background: { color, opacity, color2?, angle?, picture?, fit? }   a fill behind every part,
 *               all animatable (V2.9.33): one colour, a gradient color → color2 at
 *               `angle` degrees (180 = top to bottom), or a picture 'image:<assetId>' (V2.9.34);
 *                                    absent = see-through, the video shows behind
 *   node  = {
 *     id, name, kind: 'group' | 'shape' | 'text' | 'media' | 'camera' | 'particles',
 *     parent: id | null,
 *     in, out,                          seconds of scene time it is on screen (optional)
 *     visible: false                    a helper (a motion path) that is never drawn
 *     transform: { x, y, scale, scaleX, scaleY, rotation, skewX, opacity, anchorX, anchorY,
 *                  rotateX, rotateY, z }   the last three place it in 3D (./space3d.js, V2.9.65)
 *     camera: { perspective }           camera parts (never drawn): the lens; the first camera on
 *                                       screen is what the motion is seen through (./space3d.js)
 *     shape:  spec (./paths.js)         shape nodes — keyframe it to morph
 *     fill:   { color, gradient, media }    colour, a gradient, or a picture/video inside the shape
 *     stroke: { color, width, trimStart, trimEnd, trimOffset }   trim: 0..1 of its length
 *     mask:   true                      its shape clips its children
 *     matte:  id                        seen only inside node `id`'s shape (a track matte:
 *                                       clipped by it without moving with it)
 *     text:   { content, font, size, weight, color, align }      text nodes
 *     textAnim: { in, out }             text nodes: letters or words coming in and going out
 *                                       one after another (./textAnim.js, V2.9.62)
 *     repeat: { count, layout, … }      drawn as copies in a line, circle or grid, each
 *                                       able to wait behind the last (./repeat.js, V2.9.63)
 *     motionBlur: { shutter, samples }  fast moves leave a soft streak (./motionBlur.js, V2.9.64)
 *     particles: { shape, colors, … }   particles nodes: confetti, sparks, snow (./particles.js, V2.9.85)
 *     looks:  { glitch, neon, … }       special effects, as many as you like (./looks.js, V2.9.85)
 *     shatter: { amount, style, … }     broken into pieces that fly off or come together (./shatter.js, V2.9.85)
 *     soundBase: { 'transform.scale': 1 }   the value a property moves from when it was
 *                                       made to move with the sound (V2.9.63)
 *     media:  { source, w, h, fit }     media nodes: 'video' (the video, playing) or 'image:<assetId>'
 *     follow: { target, progress, orient }   ride along node `target`'s path (progress 0..1)
 *     code:   { 'transform.y': 'value + sin(time * 4) * 40' }   code run on a property every
 *                                       frame (an expression, ./code.js): its answer is drawn
 *     roll:   true | { radius }         turn by the distance travelled ÷ its radius (its own
 *                                       travel along a path, else its parent's — so a rig can
 *                                       follow the path and squash while the ball inside rolls)
 *   }
 *
 * evaluateScene(scene, t, sources) resolves every node at scene time t into
 * plain numbers, paths and colours, with a world matrix each — what
 * ./render.js draws. Pure and deterministic.
 */
import { svgPathProperties } from 'svg-path-properties';
import { evaluateProp, normalizeKeys, isKeyframed } from './props.js';
import { pathData, morphPath, specSize } from './paths.js';
import { runExpression, MAX_EXPRESSION_LENGTH } from './code.js';
import { normalizeTextAnim, textUnits, textAnimSpans } from './textAnim.js';
import { normalizeRepeat, repeatTail } from './repeat.js';
import { normalizeMotionBlur } from './motionBlur.js';
import { normalizeParticles, particleSpan } from './particles.js';
import { LOOK_DEFAULTS, LOOKS, looksMove } from './looks.js';
import { SHATTER_DEFAULTS } from './shatter.js';
import { TRANSFORM_3D_DEFAULTS, CAMERA_DEFAULTS, I4, mul4, local3, sceneIs3d, viewFor } from './space3d.js';

/** The properties code can drive: a group's field ('transform.x', 'fill.color') or the whole shape. */
export const CODE_PROPERTIES = [
  'transform.x', 'transform.y', 'transform.scale', 'transform.scaleX', 'transform.scaleY', 'transform.rotation',
  'transform.skewX', 'transform.opacity', 'transform.anchorX', 'transform.anchorY',
  'transform.rotateX', 'transform.rotateY', 'transform.z', 'camera.perspective',
  'fill.color', 'stroke.color', 'stroke.width', 'stroke.trimStart', 'stroke.trimEnd', 'stroke.trimOffset',
  'text.content', 'text.size', 'text.weight', 'text.color', 'text.font', 'text.align', 'text.tracking', 'text.lineHeight',
  'media.w', 'media.h', 'follow.progress', 'follow.orient', 'shape',
  'effects.blur', 'effects.shadowOpacity', 'effects.shadowBlur', 'effects.shadowX', 'effects.shadowY', 'effects.glow', 'effects.shadowColor', 'effects.glowColor',
  ...LOOKS.map((l) => `looks.${l.id}`), 'shatter.amount'
];
const CODE_SET = new Set(CODE_PROPERTIES);
export const CODE_PATH = { test: (path) => CODE_SET.has(path) };

/** A node's code, cleaned: known properties only, text, not too long. */
function cleanCode(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  Object.entries(raw).forEach(([path, src]) => {
    if (CODE_PATH.test(path) && typeof src === 'string' && src.trim() && src.length <= MAX_EXPRESSION_LENGTH) out[path] = src;
  });
  return Object.keys(out).length ? out : null;
}

export const NODE_KINDS = ['group', 'shape', 'text', 'media', 'camera', 'particles'];

/**
 * EFFECTS on a part (V2.9.33), every one animatable: a blur, a drop shadow
 * (colour, how strong, how soft, which way) and a glow. On a group they
 * reach every part inside it. Scene pixels, like everything else.
 */
export const EFFECT_DEFAULTS = { blur: 0, shadowColor: '#000000', shadowOpacity: 0, shadowBlur: 24, shadowX: 0, shadowY: 12, glow: 0, glowColor: '#FFFFFF' };
/** How a part mixes with what is under it (the canvas' own blend modes, the same in the export). */
export const BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];

/** A scene's backdrop when it has one: opaque black until changed. */
export const BACKGROUND_DEFAULTS = { color: '#000000', opacity: 1 };

const TRANSFORM_DEFAULTS = { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, skewX: 0, opacity: 1, anchorX: 0, anchorY: 0 };

let autoId = 0;
const cleanProp = (p, fallback) => (p === undefined || p === null ? fallback : isKeyframed(p) ? (normalizeKeys(p) ?? fallback) : p);
const cleanGroup = (raw, defaults) => {
  if (!raw || typeof raw !== 'object') return defaults ? { ...defaults } : undefined;
  const out = { ...(defaults || {}) };
  Object.entries(raw).forEach(([k, v]) => { out[k] = cleanProp(v, defaults?.[k]); });
  return out;
};

/** Where sound-driven properties move from: known properties, numbers only. */
function cleanSoundBase(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  Object.entries(raw).forEach(([path, v]) => { if (CODE_PATH.test(path) && Number.isFinite(v)) out[path] = v; });
  return Object.keys(out).length ? out : null;
}

/** A complete, safe scene: unknown kinds dropped, parents that do not exist cleared, cycles broken. */
export function normalizeScene(raw) {
  const width = Math.max(16, Number(raw?.width) || 1080);
  const height = Math.max(16, Number(raw?.height) || 1920);
  const list = (Array.isArray(raw?.nodes) ? raw.nodes : []).filter((nd) => nd && NODE_KINDS.includes(nd.kind));
  const ids = new Set();
  const nodes = list.map((nd) => {
    let id = typeof nd.id === 'string' && nd.id ? nd.id : `n${++autoId}`;
    while (ids.has(id)) id = `${id}_`;
    ids.add(id);
    return {
      id,
      name: typeof nd.name === 'string' ? nd.name : '',
      kind: nd.kind,
      parent: typeof nd.parent === 'string' ? nd.parent : null,
      ...(Number.isFinite(nd.in) ? { in: nd.in } : {}),
      ...(Number.isFinite(nd.out) ? { out: nd.out } : {}),
      ...(nd.visible === false ? { visible: false } : {}),
      // A path drawn on the video for one part (Stage 3): removed with it, replaced when it is redrawn.
      ...(typeof nd.drawnFor === 'string' && nd.drawnFor ? { drawnFor: nd.drawnFor } : {}),
      transform: cleanGroup(nd.transform, TRANSFORM_DEFAULTS),
      ...(nd.shape ? { shape: cleanProp(nd.shape) } : {}),
      ...(nd.fill ? { fill: cleanGroup(nd.fill) } : {}),
      ...(nd.stroke ? { stroke: cleanGroup(nd.stroke, { color: '#FFFFFF', width: 4, trimStart: 0, trimEnd: 1, trimOffset: 0 }) } : {}),
      ...(nd.effects && typeof nd.effects === 'object' ? { effects: cleanGroup(nd.effects, EFFECT_DEFAULTS) } : {}),
      ...(nd.kind === 'particles' ? { particles: normalizeParticles(nd.particles) } : {}),
      ...(nd.looks && typeof nd.looks === 'object' && nd.kind !== 'camera' ? { looks: cleanGroup(nd.looks) } : {}),
      ...(nd.shatter && typeof nd.shatter === 'object' && nd.kind !== 'camera' ? { shatter: cleanGroup(nd.shatter, SHATTER_DEFAULTS) } : {}),
      ...(BLEND_MODES.includes(nd.blend) && nd.blend !== 'normal' ? { blend: nd.blend } : {}),
      ...(nd.mask ? { mask: true } : {}),
      ...(typeof nd.matte === 'string' && nd.matte ? { matte: nd.matte } : {}),
      ...(nd.text ? { text: cleanGroup(nd.text, { content: '', font: 'Poppins', size: 64, weight: 700, color: '#FFFFFF', align: 'center' }) } : {}),
      ...(nd.kind === 'text' && normalizeTextAnim(nd.textAnim) ? { textAnim: normalizeTextAnim(nd.textAnim) } : {}),
      ...(normalizeRepeat(nd.repeat) ? { repeat: normalizeRepeat(nd.repeat) } : {}),
      ...(normalizeMotionBlur(nd.motionBlur) ? { motionBlur: normalizeMotionBlur(nd.motionBlur) } : {}),
      ...(cleanSoundBase(nd.soundBase) ? { soundBase: cleanSoundBase(nd.soundBase) } : {}),
      ...(nd.media ? { media: cleanGroup(nd.media, { source: 'video', fit: 'cover' }) } : {}),
      ...(nd.kind === 'camera' ? { camera: cleanGroup(nd.camera, CAMERA_DEFAULTS) } : {}),
      ...(nd.follow?.target ? { follow: cleanGroup(nd.follow, { progress: 0, orient: false }) } : {}),
      ...(nd.roll ? { roll: nd.roll === true ? true : { radius: Number(nd.roll.radius) || undefined } } : {}),
      ...(cleanCode(nd.code) ? { code: cleanCode(nd.code) } : {})
    };
  });
  // Parents must exist and come first; a parent chain must not loop.
  const index = new Map(nodes.map((nd, i) => [nd.id, i]));
  nodes.forEach((nd, i) => {
    if (nd.parent == null) return;
    let p = nd.parent; let hops = 0; let ok = index.has(p) && index.get(p) < i;
    while (ok && p != null && hops++ < nodes.length) { if (p === nd.id) ok = false; p = nodes[index.get(p)]?.parent ?? null; }
    if (!ok) nd.parent = null;
  });
  // The backdrop behind every part: a colour (keyframe it to change colour) at an opacity.
  const background = raw?.background && typeof raw.background === 'object' ? cleanGroup(raw.background, BACKGROUND_DEFAULTS) : null;
  return { width, height, ...(background ? { background } : {}), nodes };
}

// --- 2D matrices ([a, b, c, d, e, f], the canvas' own convention) ----------------------
export const IDENTITY = [1, 0, 0, 1, 0, 0];
export const multiply = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]
];
export const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export function invert(m) {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-12;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}
function localMatrix(tr) {
  const r = (tr.rotation * Math.PI) / 180;
  const cos = Math.cos(r); const sin = Math.sin(r);
  const sx = tr.scale * tr.scaleX; const sy = tr.scale * tr.scaleY;
  const k = Math.tan((Math.max(-80, Math.min(80, tr.skewX)) * Math.PI) / 180);
  // T(x, y) · R · Skew · S · T(-anchor)
  let m = [cos, sin, -sin, cos, tr.x, tr.y];
  m = multiply(m, [1, 0, k, 1, 0, 0]);
  m = multiply(m, [sx, 0, 0, sy, 0, 0]);
  return multiply(m, [1, 0, 0, 1, -tr.anchorX, -tr.anchorY]);
}

// --- Paths measured once ------------------------------------------------------------------
const MEASURES = new Map();
function measure(d) {
  let m = MEASURES.get(d);
  if (!m) {
    try { m = new svgPathProperties(d); } catch { m = null; }
    if (MEASURES.size > 400) MEASURES.clear();
    MEASURES.set(d, m);
  }
  return m;
}
/** A path's length, and the point and direction (degrees) at a share of it. */
export function pointAlong(d, share) {
  const m = measure(d);
  if (!m) return { x: 0, y: 0, angle: 0, length: 0 };
  const length = m.getTotalLength();
  const at = Math.max(0, Math.min(1, share)) * length;
  const p = m.getPointAtLength(at);
  const tan = m.getTangentAtLength(Math.min(length, Math.max(0, at)));
  return { x: p.x, y: p.y, angle: (Math.atan2(tan.y, tan.x) * 180) / Math.PI, length };
}
export const pathLength = (d) => measure(d)?.getTotalLength() || 0;

// --- Evaluation ----------------------------------------------------------------------------


/**
 * Every node at scene time t: { node, visible, world, opacity, d, fill,
 * stroke, text, media, size }, in draw order, with `children` ids. Nodes
 * off screen at t (outside in/out) resolve with visible: false (their
 * children with them).
 */
export function evaluateScene(scene, t, sources = {}) {
  const morph = (a, b, p) => ({ type: 'svg', d: morphPath(pathData(a, sources), pathData(b, sources), p) });
  const byId = new Map(scene.nodes.map((nd) => [nd.id, nd]));
  const resolved = new Map();
  const in3d = sceneIs3d(scene);

  // Code on a property (./code.js): run on the property's own value at that
  // moment; its answer replaces it. prop('Ball', 'transform.x') reads another
  // part's property (its own value, code included — not where a path puts it).
  const env = { width: scene.width, height: scene.height, duration: Number(sources.duration) || 0, sound: sources.sound || null };
  const indexOf = new Map(scene.nodes.map((nd, i) => [nd.id, i]));
  const coded = (nd, path, base, at) => {
    const src = nd.code?.[path];
    if (!src) return base;
    return runExpression(src, { ...env, time: at, value: base, nodeId: nd.id, name: nd.name, path, index: indexOf.get(nd.id), lookup }).value;
  };
  const propOf = (nd, path, at) => {
    const [group, field] = path.split('.');
    const raw = path === 'shape' ? nd.shape : nd[group]?.[field];
    const base = raw === undefined ? (group === 'transform' ? TRANSFORM_DEFAULTS[field] ?? TRANSFORM_3D_DEFAULTS[field] : group === 'camera' ? CAMERA_DEFAULTS[field] : group === 'looks' ? LOOK_DEFAULTS[field] : group === 'shatter' ? SHATTER_DEFAULTS[field] : undefined) : evaluateProp(raw, at, morph);
    return coded(nd, path, base, at);
  };
  function lookup(ref, path, at) {
    const nd = byId.get(ref) || scene.nodes.find((n) => n.name === ref);
    return nd && CODE_PATH.test(path) ? propOf(nd, path, at) : undefined;
  }
  /** A group of properties at t (transform, fill…), code applied. */
  const groupAt = (nd, name) => {
    const group = nd[name];
    const codes = nd.code ? Object.keys(nd.code).filter((p) => p.startsWith(`${name}.`)) : [];
    if (!group && !codes.length) return undefined;
    const out = {};
    Object.entries(group || {}).forEach(([k, v]) => { out[k] = evaluateProp(v, t, morph); });
    codes.forEach((p) => { const field = p.slice(name.length + 1); out[field] = coded(nd, p, out[field], t); });
    return out;
  };

  const resolve = (nd, depth = 0) => {
    if (resolved.has(nd.id)) return resolved.get(nd.id);
    if (depth > 64) return null;
    const parent = nd.parent ? resolve(byId.get(nd.parent), depth + 1) : null;
    const tr = { ...TRANSFORM_DEFAULTS, ...TRANSFORM_3D_DEFAULTS, ...groupAt(nd, 'transform') };
    const spec = nd.shape ? coded(nd, 'shape', evaluateProp(nd.shape, t, morph), t) : null;
    const follow = nd.follow ? groupAt(nd, 'follow') : null;
    const d = spec ? pathData(spec, sources) : '';
    const parentWorld = parent?.world || IDENTITY;

    // Following another node's path: placed on it, optionally turned with it.
    let travelled = null;
    if (nd.follow?.target && byId.has(nd.follow.target) && nd.follow.target !== nd.id) {
      const target = resolve(byId.get(nd.follow.target), depth + 1);
      if (target?.d) {
        const share = Number(follow.progress) || 0;
        const at = pointAlong(target.d, share);
        const [wx, wy] = apply(target.world, at.x, at.y);
        const [lx, ly] = apply(invert(parentWorld), wx, wy);
        tr.x += lx; tr.y += ly;
        if (follow.orient) {
          const [tx, ty] = [target.world[0] * Math.cos((at.angle * Math.PI) / 180) + target.world[2] * Math.sin((at.angle * Math.PI) / 180),
            target.world[1] * Math.cos((at.angle * Math.PI) / 180) + target.world[3] * Math.sin((at.angle * Math.PI) / 180)];
          tr.rotation += (Math.atan2(ty, tx) - Math.atan2(parentWorld[1], parentWorld[0])) * 180 / Math.PI;
        }
        const scaleOfTarget = Math.hypot(target.world[0], target.world[1]);
        const start = Number(propOf(nd, 'follow.progress', followStartTime(nd))) || 0;
        travelled = (share - start) * at.length * scaleOfTarget;
      }
    }
    // Rolling: a wheel turns by the distance it travels over its radius.
    if (nd.roll) {
      const size = spec ? specSize(spec, sources) : { w: 100, h: 100 };
      const radius = (nd.roll.radius || Math.max(1, size.w / 2)) * Math.abs(tr.scale * tr.scaleX);
      const distance = travelled ?? parent?.travelled ?? (tr.x - (Number(propOf(nd, 'transform.x', followStartTime(nd))) || 0));
      tr.rotation += (distance / Math.max(1e-3, radius)) * 180 / Math.PI;
    }

    const local = localMatrix(tr);
    const world = multiply(parentWorld, local);
    // In 3D, its place in space as well (a camera ignores what it sits in, other than to be placed).
    const world3 = in3d ? mul4(parent?.world3 || I4, local3(tr, local)) : null;
    const onScreen = onScreenAt(nd, t);
    const visible = onScreen && nd.visible !== false && (parent ? parent.visible || parent.helperParent : true);
    // Opacity passes down through groups (fading a whole group); other parents do not pass their OWN
    // on (as in After Effects), but a group's fade above them still reaches what is inside them (a
    // phone-screen mask inside a fading group fades its contents with it).
    const inherited = !parent ? 1 : parent.node.kind === 'group' ? parent.opacity : (parent.groupFade ?? 1);
    const r = {
      node: nd,
      visible,
      // A hidden helper (a motion path) still lets its children show.
      helperParent: nd.visible === false && onScreen,
      world,
      world3,
      pivot: in3d ? [tr.anchorX, tr.anchorY] : undefined,
      tr: nd.kind === 'camera' ? tr : undefined,
      camera: nd.kind === 'camera' ? { ...CAMERA_DEFAULTS, ...groupAt(nd, 'camera') } : undefined,
      travelled,
      opacity: Math.max(0, Math.min(1, tr.opacity)) * inherited,
      // The fade it received from groups above (what a non-group parent hands on to its children).
      groupFade: inherited,
      spec,
      d,
      fill: groupAt(nd, 'fill'),
      stroke: groupAt(nd, 'stroke'),
      text: groupAt(nd, 'text'),
      textAnim: nd.textAnim || null,
      media: groupAt(nd, 'media'),
      effects: groupAt(nd, 'effects'),
      looks: groupAt(nd, 'looks'),
      shatter: groupAt(nd, 'shatter'),
      children: []
    };
    resolved.set(nd.id, r);
    return r;
  };

  scene.nodes.forEach((nd) => resolve(nd));
  scene.nodes.forEach((nd) => { if (nd.parent && resolved.has(nd.parent)) resolved.get(nd.parent).children.push(nd.id); });
  // 3D: what the motion is seen through at t (the first camera on screen, else the default one).
  // Kept on the map, so a moment fetched again for copies or motion blur carries its own view.
  if (in3d) {
    const cam = scene.nodes.map((nd) => resolved.get(nd.id)).find((r) => r?.node.kind === 'camera' && onScreenAt(r.node, t));
    resolved.view = viewFor(scene, cam || null);
  }
  return { resolved, roots: scene.nodes.filter((nd) => !nd.parent || !resolved.has(nd.parent)).map((nd) => nd.id) };
}

/** Whether a node is on screen at scene time t (its in and out points). */
const onScreenAt = (nd, t) => (nd.in === undefined || t >= nd.in) && (nd.out === undefined || t < nd.out);

/** The most pieces a text part has at any keyframe (letters or words, whichever is more). */
function mostUnits(nd) {
  const c = nd.text?.content;
  const values = c && typeof c === 'object' && Array.isArray(c.k) ? c.k.map((k) => k.v) : [c];
  return Math.max(0, ...values.map((v) => textUnits(v, 'letter').length));
}

/** When a node's travel is measured from: its first keyframe, else its in-point, else 0. */
function followStartTime(nd) {
  const first = (p) => (isKeyframed(p) ? p.k[0].t : null);
  return first(nd.follow?.progress) ?? first(nd.transform?.x) ?? nd.in ?? 0;
}

/**
 * The scene-time spans where anything changes (every keyframed property's
 * first-to-last key; a part with code, all the time it is on) — what the
 * exporter samples densely.
 */
export function sceneMotionSpans(scene) {
  const spans = [];
  const visit = (v) => {
    if (isKeyframed(v) && v.k.length > 1) spans.push({ start: v.k[0].t, end: v.k[v.k.length - 1].t });
    else if (v && typeof v === 'object' && !Array.isArray(v)) Object.values(v).forEach(visit);
  };
  scene.nodes.forEach((nd) => {
    visit(nd.camera); visit(nd.transform); visit(nd.shape); visit(nd.fill); visit(nd.stroke); visit(nd.text); visit(nd.follow); visit(nd.effects); visit(nd.looks); visit(nd.shatter);
    if (nd.kind === 'particles') { const s = particleSpan(nd.particles); spans.push({ start: Math.max(nd.in ?? 0, s.start), end: Math.min(nd.out ?? Infinity, s.end) }); }
    if (looksMove(nd.looks)) spans.push({ start: nd.in ?? 0, end: nd.out ?? Infinity });
    if (nd.media?.source === 'video') spans.push({ start: nd.in ?? 0, end: nd.out ?? Infinity, video: true });
    if (nd.code) spans.push({ start: nd.in ?? 0, end: nd.out ?? Infinity });
    if (nd.textAnim) spans.push(...textAnimSpans(nd.textAnim, mostUnits(nd)));
  });
  // Copies that wait behind the part move on after it stops: sample that long after too.
  const tail = Math.max(0, ...scene.nodes.map((nd) => repeatTail(nd.repeat)));
  return tail > 0 ? spans.map((s) => ({ ...s, end: s.end + tail })) : spans;
}
