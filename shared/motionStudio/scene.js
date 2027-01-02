/**
 * THE SCENE (Motion Studio, V2.10) — a tree of nodes, each a thing on screen
 * (or an invisible helper), every property animatable (./props.js). The
 * model follows After Effects and Lottie: children move, turn and scale with
 * their parent; a node can be a MASK for its children (a shape with a video
 * inside); a node can FOLLOW another node's path, turning with it or ROLLING
 * along it like a wheel; a shape can MORPH into any other, letters included.
 *
 *   scene = { width, height, background?, nodes: [node] }     nodes in draw order, parents first
 *   moments: [{ id, at, move, … }]    the pages it was made as (./moments.js); drawing never needs them
 *   background: { color, opacity, color2?, angle?, picture?, fit? }   a fill behind every part,
 *               all animatable (V2.9.33): one colour, a gradient color → color2 at
 *               `angle` degrees (180 = top to bottom), or a picture 'image:<assetId>' (V2.9.34);
 *                                    absent = see-through, the video shows behind
 *   node  = {
 *     id, name, kind: 'group' | 'shape' | 'text' | 'media' | 'camera' | 'particles',
 *     parent: id | null,
 *     in, out,                          seconds of scene time it is on screen (optional)
 *     still: true                       not moved by hand when the scene is (./handmade.js)
 *     smooth: true                      its transform glides although the scene moves in steps (a camera's drift)
 *     boil:   pixels                    its outline is drawn afresh all the time, this far off (one line only)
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
 *     react:  { target, how, … }        it feels another part come near (./react.js, V2.9.150)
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
import { SOLID_DEFAULTS, solidSafe, solidFace, solidSpans } from './solid.js';
import { svgPathProperties } from 'svg-path-properties';
import { evaluateProp, normalizeKeys, isKeyframed } from './props.js';
import { pathData, morphPath, specSize, boundsOfD, absolutePath } from './paths.js';
import { runExpression, MAX_EXPRESSION_LENGTH } from './code.js';
import { normalizeTextAnim, textUnits, textAnimSpans } from './textAnim.js';
import { normalizeWordMoves, wordMoveSpans } from './wordMoves.js';
import { normalizeReact, pullOn, bendOutline, moversOf, reactTail } from './react.js';
import { normalizeWordStyles, typeset, isRichText, defaultMeasure, ON_PATH_DEFAULTS } from './typeset.js';
import { GLASS_DEFAULTS, glassAt } from './glass.js';
import { FLOW_EASE, normalizeFlow, normalizeHug, flowOffsets, unionBox, mapBox } from './fit.js';
import { normalizeRepeat, repeatTail } from './repeat.js';
import { normalizeMotionBlur } from './motionBlur.js';
import { normalizeParticles, particleSpan } from './particles.js';
import { LOOK_DEFAULTS, LOOKS, looksMove } from './looks.js';
import { SHATTER_DEFAULTS } from './shatter.js';
import { normalizeMoments } from './momentTimes.js';
import { normalizeHandmade, handmadeTime, handmadeShift, boiled } from './handmade.js';
import { TRANSFORM_3D_DEFAULTS, CAMERA_DEFAULTS, I4, mul4, local3, sceneIs3d, viewFor } from './space3d.js';

/** The properties code can drive: a group's field ('transform.x', 'fill.color') or the whole shape. */
export const CODE_PROPERTIES = [
  'transform.x', 'transform.y', 'transform.scale', 'transform.scaleX', 'transform.scaleY', 'transform.rotation',
  'transform.skewX', 'transform.opacity', 'transform.anchorX', 'transform.anchorY',
  'transform.rotateX', 'transform.rotateY', 'transform.z', 'camera.perspective',
  'fill.color', 'stroke.color', 'stroke.width', 'stroke.trimStart', 'stroke.trimEnd', 'stroke.trimOffset',
  'text.content', 'text.size', 'text.weight', 'text.color', 'text.font', 'text.align', 'text.tracking', 'text.lineHeight', 'text.bend',
  'media.w', 'media.h', 'follow.progress', 'follow.orient', 'onPath.start', 'onPath.offset', 'shape',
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

export const NODE_KINDS = ['group', 'shape', 'text', 'media', 'camera', 'particles', 'solid'];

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
      ...(nd.still === true ? { still: true } : {}),
      ...(nd.smooth === true ? { smooth: true } : {}),
      ...(Number(nd.boil) > 0 ? { boil: Math.min(60, Number(nd.boil)) } : {}),
      // A path drawn on the video for one part (Stage 3): removed with it, replaced when it is redrawn.
      ...(typeof nd.drawnFor === 'string' && nd.drawnFor ? { drawnFor: nd.drawnFor } : {}),
      // A ready-made piece with something of its own to offer (./pieces.js): a pointer that can click.
      ...(nd.block === 'pointer' ? { block: 'pointer' } : {}),
      transform: cleanGroup(nd.transform, TRANSFORM_DEFAULTS),
      ...(nd.shape ? { shape: cleanProp(nd.shape) } : {}),
      ...(nd.fill ? { fill: cleanGroup(nd.fill) } : {}),
      ...(nd.stroke ? { stroke: cleanGroup(nd.stroke, { color: '#FFFFFF', width: 4, trimStart: 0, trimEnd: 1, trimOffset: 0 }) } : {}),
      ...(nd.effects && typeof nd.effects === 'object' ? { effects: cleanGroup(nd.effects, EFFECT_DEFAULTS) } : {}),
      ...(nd.kind === 'shape' && nd.glass && typeof nd.glass === 'object' ? { glass: cleanGroup(nd.glass, GLASS_DEFAULTS) } : {}),
      ...(nd.kind === 'particles' ? { particles: normalizeParticles(nd.particles) } : {}),
      ...(nd.kind === 'solid' ? { solid: cleanGroup(nd.solid || {}, SOLID_DEFAULTS) } : {}),
      ...(nd.looks && typeof nd.looks === 'object' && nd.kind !== 'camera' ? { looks: cleanGroup(nd.looks) } : {}),
      ...(nd.shatter && typeof nd.shatter === 'object' && nd.kind !== 'camera' ? { shatter: cleanGroup(nd.shatter, SHATTER_DEFAULTS) } : {}),
      ...(BLEND_MODES.includes(nd.blend) && nd.blend !== 'normal' ? { blend: nd.blend } : {}),
      ...(nd.mask ? { mask: true } : {}),
      ...(typeof nd.matte === 'string' && nd.matte ? { matte: nd.matte } : {}),
      ...(nd.text ? { text: cleanGroup(nd.text, { content: '', font: 'Poppins', size: 64, weight: 700, color: '#FFFFFF', align: 'center' }) } : {}),
      ...(nd.kind === 'text' && normalizeTextAnim(nd.textAnim) ? { textAnim: normalizeTextAnim(nd.textAnim) } : {}),
      ...(nd.kind === 'text' && normalizeWordStyles(nd.wordStyles) ? { wordStyles: normalizeWordStyles(nd.wordStyles) } : {}),
      ...(nd.kind === 'text' && normalizeWordMoves(nd.wordMoves) ? { wordMoves: normalizeWordMoves(nd.wordMoves) } : {}),
      ...(nd.kind === 'text' && nd.onPath?.target ? { onPath: cleanGroup(nd.onPath, ON_PATH_DEFAULTS) } : {}),
      ...(nd.kind === 'group' && normalizeFlow(nd.flow) ? { flow: cleanGroup(normalizeFlow(nd.flow)) } : {}),
      ...(nd.kind === 'shape' && normalizeHug(nd.hug) ? { hug: cleanGroup(normalizeHug(nd.hug)) } : {}),
      ...(normalizeRepeat(nd.repeat) ? { repeat: normalizeRepeat(nd.repeat) } : {}),
      ...(normalizeMotionBlur(nd.motionBlur) ? { motionBlur: normalizeMotionBlur(nd.motionBlur) } : {}),
      ...(cleanSoundBase(nd.soundBase) ? { soundBase: cleanSoundBase(nd.soundBase) } : {}),
      ...(nd.media ? { media: cleanGroup(nd.media, { source: 'video', fit: 'cover' }) } : {}),
      ...(nd.kind === 'camera' ? { camera: cleanGroup(nd.camera, CAMERA_DEFAULTS) } : {}),
      ...(nd.follow?.target ? { follow: cleanGroup(nd.follow, { progress: 0, orient: false }) } : {}),
      ...(nd.kind !== 'camera' && normalizeReact(nd.react) ? { react: normalizeReact(nd.react) } : {}),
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
  const handmade = normalizeHandmade(raw?.handmade);
  const moments = normalizeMoments(raw?.moments);
  return { width, height, ...(background ? { background } : {}), ...(handmade ? { handmade } : {}), ...(moments ? { moments } : {}), nodes };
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
    const base = raw === undefined ? (group === 'transform' ? TRANSFORM_DEFAULTS[field] ?? TRANSFORM_3D_DEFAULTS[field] : group === 'camera' ? CAMERA_DEFAULTS[field] : group === 'looks' ? LOOK_DEFAULTS[field] : group === 'shatter' ? SHATTER_DEFAULTS[field] : group === 'solid' ? SOLID_DEFAULTS[field] : undefined) : evaluateProp(raw, at, morph);
    return coded(nd, path, base, at);
  };
  function lookup(ref, path, at) {
    const nd = byId.get(ref) || scene.nodes.find((n) => n.name === ref);
    // How big a part is now (its words, its shape, or all that is in it): "size.w" and "size.h".
    if (nd && (path === 'size.w' || path === 'size.h')) return contentBox(nd)?.[path.slice(-1)] ?? 0;
    return nd && CODE_PATH.test(path) ? propOf(nd, path, at) : undefined;
  }
  /** A group of properties at t (transform, fill…), code applied. */
  const groupAt = (nd, name) => {
    const group = nd[name];
    const codes = nd.code ? Object.keys(nd.code).filter((p) => p.startsWith(`${name}.`)) : [];
    if (!group && !codes.length) return undefined;
    const out = {};
    const at = nd.smooth && name === 'transform' ? sources.now ?? t : t;
    Object.entries(group || {}).forEach(([k, v]) => { out[k] = evaluateProp(v, at, morph); });
    codes.forEach((p) => { const field = p.slice(name.length + 1); out[field] = coded(nd, p, out[field], t); });
    return out;
  };

  // --- Parts that know each other's size (./fit.js, ./typeset.js) ---
  const measureText = sources.measure || defaultMeasure();
  const kidsOf = new Map();
  scene.nodes.forEach((nd) => { if (nd.parent) { if (!kidsOf.has(nd.parent)) kidsOf.set(nd.parent, []); kidsOf.get(nd.parent).push(nd); } });
  const once = (fn) => { const seen = new Map(); const busy = new Set(); return (nd) => { if (seen.has(nd.id)) return seen.get(nd.id); if (busy.has(nd.id)) return null; busy.add(nd.id); const v = fn(nd); busy.delete(nd.id); seen.set(nd.id, v); return v; }; };
  /** How much of a part has come on (0..1): it makes room for itself as it arrives, and gives it back as it leaves. */
  const presence = (nd) => {
    const p = nd.in === undefined ? 1 : Math.max(0, Math.min(1, (t - nd.in) / FLOW_EASE));
    const q = nd.out === undefined ? 1 : 1 - Math.max(0, Math.min(1, (t - nd.out) / FLOW_EASE));
    const x = Math.min(p, q);
    return x * x * (3 - 2 * x);
  };
  /** Where a group that lays its parts out puts each of them: { at: Map(id → [x, y]), box }. */
  const flowed = once((nd) => {
    const items = (kidsOf.get(nd.id) || []).filter((c) => !c.hug?.target && c.visible !== false && c.kind !== 'camera' && c.kind !== 'particles').map((c) => {
      const tr = { ...TRANSFORM_DEFAULTS, ...groupAt(c, 'transform') };
      const box = contentBox(c);
      return { id: c.id, share: presence(c), box: box ? mapBox(localMatrix({ ...tr, x: 0, y: 0 }), box, apply) : null };
    });
    return flowOffsets(groupAt(nd, 'flow'), items);
  });
  /** A part's own transform, moved to its place in the row it stands in. */
  const placed = once((nd) => {
    const tr = { ...TRANSFORM_DEFAULTS, ...TRANSFORM_3D_DEFAULTS, ...groupAt(nd, 'transform') };
    const parent = nd.parent && byId.get(nd.parent);
    const at = parent?.flow ? flowed(parent)?.at.get(nd.id) : null;
    return at ? { ...tr, x: tr.x + at[0], y: tr.y + at[1] } : tr;
  });
  /** Its place in the scene from parents alone (what a box needs to know of the part it fits). */
  const chain = (nd) => { let m = IDENTITY; for (let p = nd, hops = 0; p && hops < 64; p = p.parent ? byId.get(p.parent) : null, hops += 1) m = multiply(localMatrix(placed(p) || TRANSFORM_DEFAULTS), m); return m; };
  const textOf = once((nd) => groupAt(nd, 'text'));
  const solidOf = once((nd) => solidSafe(groupAt(nd, 'solid')));
  /** A shape's outline now, fitted round what it hugs when it does. */
  const outlined = once((nd) => {
    const spec = nd.shape ? coded(nd, 'shape', evaluateProp(nd.shape, t, morph), t) : null;
    if (!spec || !nd.hug) { const d = spec ? pathData(spec, sources) : ''; return { spec, d: nd.boil && d ? boiled(d, measure(d), nd.boil, scene.handmade, nd.id, t) : d }; }
    const hug = groupAt(nd, 'hug');
    const target = hug.target ? byId.get(hug.target) || scene.nodes.find((n) => n.name === hug.target) : null;
    let b = null;
    if (target && target !== nd) { const inner = contentBox(target); b = inner && mapBox(multiply(invert(chain(nd)), chain(target)), inner, apply); }
    else if (!hug.target) b = insideBox(nd);
    if (!b) return { spec, d: pathData(spec, sources) };
    const w = Math.max(Number(hug.minW) || 0, b.w + (Number(hug.padX) || 0) * 2, 0.01); const h = Math.max(Number(hug.minH) || 0, b.h + (Number(hug.padY) || 0) * 2, 0.01);
    const fitted = { ...spec, w, h };
    return { spec: fitted, d: absolutePath(pathData(fitted, sources), 1, b.x + b.w / 2, b.y + b.h / 2) };
  });
  /** The box round everything inside a part, in the part's own space. */
  const insideBox = (nd) => unionBox((kidsOf.get(nd.id) || []).filter((c) => c.visible !== false && onScreenAt(c, t)).map((c) => { const b = contentBox(c); return b && mapBox(localMatrix(placed(c) || TRANSFORM_DEFAULTS), b, apply); }));
  /** What a part takes up, in its own space; null for one with no size (a camera, particles). */
  const contentBox = once((nd) => {
    if (nd.kind === 'text') return typeset(nd, textOf(nd), t, measureText).box;
    if (nd.kind === 'shape') { const { d } = outlined(nd) || {}; const b = d ? boundsOfD(d) : null; return b ? { x: b.x, y: b.y, w: b.w, h: b.h } : null; }
    if (nd.kind === 'media') { const m = groupAt(nd, 'media') || {}; const w = Number(m.w); const h = Number(m.h); return w > 0 && h > 0 ? { x: -w / 2, y: -h / 2, w, h } : null; }
    if (nd.kind === 'solid') return solidFace(solidOf(nd), sources);
    if (nd.kind === 'group') return nd.flow ? flowed(nd)?.box || null : insideBox(nd);
    return null;
  });

  const resolve = (nd, depth = 0) => {
    if (resolved.has(nd.id)) return resolved.get(nd.id);
    if (depth > 64) return null;
    const parent = nd.parent ? resolve(byId.get(nd.parent), depth + 1) : null;
    const tr = { ...placed(nd) };
    const { spec, d } = outlined(nd);
    const follow = nd.follow ? groupAt(nd, 'follow') : null;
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
    // Words along another part's outline: they sit where it is, each letter on it (./typeset.js).
    let guide = null;
    if (nd.onPath?.target && byId.has(nd.onPath.target) && nd.onPath.target !== nd.id) {
      const target = resolve(byId.get(nd.onPath.target), depth + 1);
      if (target?.d) {
        const back = multiply(invert(parentWorld), target.world);
        tr.x += back[4]; tr.y += back[5];
        guide = guideAlong(target.d, back, groupAt(nd, 'onPath'));
      }
    }
    // Rolling: a wheel turns by the distance it travels over its radius.
    if (nd.roll) {
      const size = spec ? specSize(spec, sources) : { w: 100, h: 100 };
      const radius = (nd.roll.radius || Math.max(1, size.w / 2)) * Math.abs(tr.scale * tr.scaleX);
      const distance = travelled ?? parent?.travelled ?? (tr.x - (Number(propOf(nd, 'transform.x', followStartTime(nd))) || 0));
      tr.rotation += (distance / Math.max(1e-3, radius)) * 180 / Math.PI;
    }

    // Groups and cameras only hold other parts: moved as well, everything in them would shake twice.
    if (scene.handmade && !nd.still && nd.kind !== 'group' && nd.kind !== 'camera') { const by = handmadeShift(scene.handmade, nd.id, t, Math.min(scene.width, scene.height)); if (by) { tr.x += by.x; tr.y += by.y; tr.rotation += by.rotation; } }

    // What it feels of another part (./react.js): all of it moves, or its letters and its outline do.
    const pull = nd.react ? pullOn(scene, nd, t, sources, evaluateScene) : null;
    const inPieces = nd.react?.by === 'pieces' && (nd.kind === 'text' || (nd.kind === 'shape' && !!d));
    if (pull && !inPieces) {
      const b = contentBox(nd); const m = multiply(parentWorld, localMatrix(tr));
      const felt = pull(...apply(m, b ? b.x + b.w / 2 : tr.anchorX, b ? b.y + b.h / 2 : tr.anchorY));
      const back = invert(parentWorld);
      tr.x += back[0] * felt.dx + back[2] * felt.dy; tr.y += back[1] * felt.dx + back[3] * felt.dy; tr.rotation += felt.rot;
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
      // How far it is lifted off what it is in, and whether it leans out of it.
      lift: in3d ? Number(tr.z) || 0 : 0,
      leans: in3d && !!(tr.rotateX || tr.rotateY),
      tr: nd.kind === 'camera' ? tr : undefined,
      camera: nd.kind === 'camera' ? { ...CAMERA_DEFAULTS, ...groupAt(nd, 'camera') } : undefined,
      travelled,
      opacity: Math.max(0, Math.min(1, tr.opacity)) * inherited,
      // The fade it received from groups above (what a non-group parent hands on to its children).
      groupFade: inherited,
      spec,
      d: pull && inPieces && nd.kind === 'shape' ? bendOutline(d, world, pull, nd.react.reach) : d,
      fill: groupAt(nd, 'fill'),
      stroke: groupAt(nd, 'stroke'),
      ...(nd.kind === 'shape' && nd.glass ? { glass: glassAt(groupAt(nd, 'glass')) } : {}),
      text: nd.kind === 'text' ? textOf(nd) : groupAt(nd, 'text'),
      textAnim: nd.textAnim || null,
      media: groupAt(nd, 'media'),
      // A real 3D thing (./solid.js), with the moment it is at in its own life.
      ...(nd.kind === 'solid' ? { solid: solidOf(nd), solidAt: { t: t - (nd.in ?? 0), life: (nd.out ?? (Number(sources.duration) || Infinity)) - (nd.in ?? 0), scene: t } } : {}),
      effects: groupAt(nd, 'effects'),
      looks: groupAt(nd, 'looks'),
      shatter: groupAt(nd, 'shatter'),
      children: []
    };
    if (nd.kind === 'text' && r.text?.content && isRichText(nd, r.text)) r.set = typeset(nd, r.text, t, measureText, guide);
    if (r.set && pull && inPieces) leanLetters(r.set, world, pull, nd.react.strength);
    resolved.set(nd.id, r);
    return r;
  };

  scene.nodes.forEach((nd) => resolve(nd));
  scene.nodes.forEach((nd) => { if (nd.parent && resolved.has(nd.parent)) resolved.get(nd.parent).children.push(nd.id); });
  // What a part takes up in its own space, for whoever needs it (./edit.js nodeFrame).
  // A row's parts can be moved from their places in it: this is the box round where they are.
  resolved.boxOf = (id) => { const nd = byId.get(id); return nd ? (nd.flow && insideBox(nd)) || contentBox(nd) : null; };
  // 3D: what the motion is seen through at t (the first camera on screen, else the default one).
  // Kept on the map, so a moment fetched again for copies or motion blur carries its own view.
  if (in3d) {
    const cam = scene.nodes.map((nd) => resolved.get(nd.id)).find((r) => r?.node.kind === 'camera' && onScreenAt(r.node, t));
    resolved.view = viewFor(scene, cam || null);
  }
  return { resolved, roots: scene.nodes.filter((nd) => !nd.parent || !resolved.has(nd.parent)).map((nd) => nd.id) };
}

/**
 * The curve letters ride: how far along the line (from where it starts) and
 * how far off it → where, and turned how much. Null past an open path's ends.
 */
function guideAlong(d, m, on) {
  const { length } = pointAlong(d, 0);
  if (!(length > 0)) return null;
  const a = pointAlong(d, 0); const z = pointAlong(d, 1);
  const closed = /z\s*$/i.test(d) || Math.hypot(a.x - z.x, a.y - z.y) < 1;
  const from = (Number(on.start) || 0) * length; const off = Number(on.offset) || 0;
  return (x, y) => {
    let at = from + x;
    if (closed) at = ((at % length) + length) % length;
    else if (at < 0 || at > length) return null;
    const p = pointAlong(d, at / length); const r = (p.angle * Math.PI) / 180;
    const vx = m[0] * Math.cos(r) + m[2] * Math.sin(r); const vy = m[1] * Math.cos(r) + m[3] * Math.sin(r);
    const turn = Math.atan2(vy, vx); const away = y - off;
    return { x: m[0] * p.x + m[2] * p.y - Math.sin(turn) * away, y: m[1] * p.x + m[3] * p.y + Math.cos(turn) * away, turn };
  };
}

/** A text's letters, each moved by what it feels where it stands (./react.js). */
function leanLetters(set, m, pull, strength) {
  const back = invert(m); const size = Math.hypot(m[0], m[1]) || 1;
  set.letters.forEach((l) => {
    if (l.hidden || !l.ch.trim()) return;
    const mid = l.style.size * 0.35;
    const [x, y] = set.curve ? [l.rx, l.ry] : [l.x + l.w / 2, l.y - mid];
    const p = pull(...apply(m, x, y));
    if (Math.abs(p.dx) + Math.abs(p.dy) < 0.05 && Math.abs(p.rot) < 0.05) return;
    let dx = back[0] * p.dx + back[2] * p.dy; let dy = back[1] * p.dx + back[3] * p.dy;
    if (set.curve && l.turn) { const c = Math.cos(-l.turn); const s = Math.sin(-l.turn); [dx, dy] = [dx * c - dy * s, dx * s + dy * c]; }
    const mv = l.mv || { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, alpha: 1 };
    l.mv = { ...mv, dx: mv.dx + dx, dy: mv.dy + dy, rot: mv.rot + p.rot };
  });
  const pad = (strength * 1.6) / size; const b = set.bounds;
  set.bounds = { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 };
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
/** Whether glass can have the video behind it: always, unless the scene has a solid background of its own. */
export function glassSeesVideo(scene, nd) {
  if (!nd.glass) return false;
  const bg = scene.background;
  return !(bg && typeof bg.color === 'string' && (bg.opacity ?? 1) === 1 && !scene.background.picture);
}

export function sceneMotionSpans(scene) {
  // Moved by hand, it is never still.
  const spans = scene.handmade ? [{ start: 0, end: Infinity }] : [];
  const flows = new Set(scene.nodes.filter((nd) => nd.flow).map((nd) => nd.id));
  const visit = (v) => {
    if (isKeyframed(v) && v.k.length > 1) spans.push({ start: v.k[0].t, end: v.k[v.k.length - 1].t });
    else if (v && typeof v === 'object' && !Array.isArray(v)) Object.values(v).forEach(visit);
  };
  visit(scene.background);
  scene.nodes.forEach((nd) => {
    visit(nd.camera); visit(nd.solid); visit(nd.transform); visit(nd.shape); visit(nd.fill); visit(nd.stroke); visit(nd.glass); visit(nd.text); visit(nd.follow); visit(nd.effects); visit(nd.looks); visit(nd.shatter); visit(nd.onPath); visit(nd.hug); visit(nd.flow);
    (nd.wordStyles || []).forEach((s) => { if (s.marker?.start !== undefined) spans.push({ start: s.marker.start, end: s.marker.start + s.marker.each + 1 / 60 }); });
    spans.push(...wordMoveSpans(nd.wordMoves));
    // A row makes room for a part as it comes, and closes up as it goes.
    if (nd.parent && flows.has(nd.parent)) ['in', 'out'].forEach((k) => { if (nd[k] !== undefined) spans.push({ start: nd[k], end: nd[k] + FLOW_EASE + 1 / 60 }); });
    if (nd.kind === 'particles') { const s = particleSpan(nd.particles); spans.push({ start: Math.max(nd.in ?? 0, s.start), end: Math.min(nd.out ?? Infinity, s.end) }); }
    if (nd.kind === 'solid') solidSpans(nd.solid).forEach((s) => spans.push({ start: (nd.in ?? 0) + s.start, end: Math.min(nd.out ?? Infinity, (nd.in ?? 0) + s.end) }));
    if (looksMove(nd.looks)) spans.push({ start: nd.in ?? 0, end: nd.out ?? Infinity });
    if (nd.media?.source === 'video' || glassSeesVideo(scene, nd)) spans.push({ start: nd.in ?? 0, end: nd.out ?? Infinity, video: true });
    if (nd.code) spans.push({ start: nd.in ?? 0, end: nd.out ?? Infinity });
    if (nd.textAnim) spans.push(...textAnimSpans(nd.textAnim, mostUnits(nd)));
    // What feels another part moves while that one does, comes or goes, and a little after.
    if (nd.react) {
      const other = moversOf(scene, nd.react.target); const tail = reactTail(nd.react.bounce) + 1 / 30;
      sceneMotionSpans({ nodes: other }).forEach((s) => spans.push({ ...s, end: s.end + tail }));
      other.forEach((o) => ['in', 'out'].forEach((k) => { if (o[k] !== undefined) spans.push({ start: o[k], end: o[k] + tail }); }));
    }
  });
  // Copies that wait behind the part move on after it stops: sample that long after too.
  const tail = Math.max(0, ...scene.nodes.map((nd) => repeatTail(nd.repeat)));
  return tail > 0 ? spans.map((s) => ({ ...s, end: s.end + tail })) : spans;
}
