/**
 * DRAWING A SCENE (Motion Studio, V2.10) — one function for the preview and
 * the export: drawMotionScene(ctx, scene, { width, height, time, sources }).
 *
 * `sources` connects the scene to the outside world, so this file stays pure:
 *   glyph(char, font, size)   → { d, w, h }  a letter's outline, centred (./glyphs.js)
 *   media(source, time)       → { image, width, height } | null
 *                               'video' = the video at that moment (preview: the
 *                               <video> element; export: a decoded frame);
 *                               'image:<assetId>' = a picture
 *   canvas(w, h)              → a blank canvas (motion blur draws a part on its own
 *                               first); without it, motion blur is left out
 *   blurCap                   → at most this many drawings for motion blur (a
 *                               playing preview); left out, as many as it needs
 *
 * The scene is authored in its own pixel size (scene.width × scene.height)
 * and fitted onto the canvas, so it looks the same at any resolution.
 */
import { handmadeTime } from './handmade.js';
import { solidLayout, solidPose, solidBox } from './solid.js';
import { setCanvasFont } from '../canvasFont.js';
import { clipForBlur, shadowReach } from '../blurClip.js';
import { gradientFor } from './gradient.js';
import { evaluateScene, pathLength, pointAlong, glassSeesVideo, EFFECT_DEFAULTS, multiply, invert, IDENTITY } from './scene.js';
import { copyTransform } from './repeat.js';
import { blurMoments, blurNeeded, blurSteps, BLUR_FRAME } from './motionBlur.js';
import { planeHomography, affineOf, depthOf } from './space3d.js';
import { projectPoint, projectCanvasRegion } from '../transform3d.js';
import { evaluateProp } from './props.js';
import { absolutePath, boundsOfD, outlinesOf } from './paths.js';
import { textUnits, unitStates } from './textAnim.js';
import { motionCanvasFont } from './textFont.js';
import { measureWith } from './typeset.js';
import { isShapedLine, drawShapedLine } from './line.js';
import { softBehind } from './glass.js';
import { mixColours } from '../keyframes.js';
import { drawParticles } from './particles.js';
import { looksAt, looksReach, raysReach, applyLooks } from './looks.js';
import { shatterAt, drawPieces as drawShattered } from './shatter.js';

// The letters' source for the drawing under way (boxes are asked for deep inside it; drawing never waits).
let sourcesNow = {};

/** Draws `scene` at scene time `time` onto `ctx` (a width × height canvas). */
export function drawMotionScene(ctx, scene, { width, height, time, sources = {} }) {
  if (!scene?.nodes?.length && !scene?.background) return;
  if (scene.handmade) { sources = { ...sources, now: time }; time = handmadeTime(scene.handmade, time); }
  const k = Math.min(width / scene.width, height / scene.height);
  const base = [k, 0, 0, k, (width - scene.width * k) / 2, (height - scene.height * k) / 2];
  ctx.save();
  // The backdrop first, over the whole scene, behind every part.
  if (scene.background) {
    // A scene's size is in whole pixels, so on a wide frame it can fall a hair short of
    // the edges: a gap that small is filled. A frame of another shape keeps its bars.
    const gx = base[4] <= 2 * k ? 0 : base[4]; const gy = base[5] <= 2 * k ? 0 : base[5];
    drawBackground(ctx, scene.background, gx, gy, width - gx * 2, height - gy * 2, time, sources);
  }
  if (!scene.nodes.length) { ctx.restore(); return; }
  // Words are measured with the canvas they are drawn on, so nothing else can disagree about their size.
  if (!sources.measure) sources = { ...sources, measure: measureWith(ctx) };
  sourcesNow = sources;
  const { resolved, roots } = evaluateScene(scene, time, sources);
  // Copies that wait behind a part (./repeat.js) see the scene at an earlier moment.
  const moments = new Map([[time, resolved]]);
  // pre: a 2D matrix in the scene's plane before a part's own place (copies); null = none.
  // frame, onto: what is on the frame so far, and how it lies on a canvas a part is drawn on first (glass looks through both).
  const env = { scene, frame: ctx.canvas, onto: IDENTITY, alpha: 1, pre: null, copying: new Set(), styled: new Set(), blurring: false, at: (t) => { if (!moments.has(t)) moments.set(t, evaluateScene(scene, t, sources).resolved); return moments.get(t); } };
  inDepthOrder(resolved, roots).forEach((id) => drawNode(ctx, resolved, id, base, time, sources, env));
  ctx.restore();
}

const setM = (ctx, m) => ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);

/**
 * Where a part lands on the frame: a 2D matrix `m` (its own space → canvas
 * px), or, when it is tilted toward the camera (./space3d.js), a homography `h`.
 */
function screenOf(resolved, r, base, env) {
  if (!resolved.view || !r.world3) return { m: multiply(base, env.pre ? multiply(env.pre, r.world) : r.world) };
  const h = planeHomography(base, resolved.view, env.pre, r.world3);
  const m = affineOf(h);
  return m ? { m } : { h };
}
/** A point of a part's own space on the frame (null behind the camera). */
function screenPoint(s, x, y) {
  return s.m ? { x: s.m[0] * x + s.m[2] * y + s.m[4], y: s.m[1] * x + s.m[3] * y + s.m[5] } : projectPoint(s.h, x, y);
}
/** Pixels per unit of the part's own space, and per scene unit (shadow offsets, glow), there. */
function scalesOf(s, r, base, env, at = [0, 0]) {
  if (s.m) {
    const world = Math.hypot(s.m[0], s.m[1]);
    if (!s.depth) { const b = env.pre ? multiply(base, env.pre) : base; return { world, scene: Math.hypot(b[0], b[1]) }; }
    return { world, scene: world / Math.max(1e-9, Math.hypot(r.world[0], r.world[1])) };
  }
  const p = projectPoint(s.h, at[0], at[1]); const px = projectPoint(s.h, at[0] + 1, at[1]); const py = projectPoint(s.h, at[0], at[1] + 1);
  const world = p && px && py ? Math.max(Math.hypot(px.x - p.x, px.y - p.y), Math.hypot(py.x - p.x, py.y - p.y)) : 1;
  return { world, scene: world / Math.max(1e-9, Math.hypot(r.world[0], r.world[1])) };
}
/** Parts in 3D: farther ones first, so nearer ones are drawn over them (the list's order where equal). */
function inDepthOrder(resolved, ids, parent = null) {
  if (!resolved.view || ids.length < 2) return ids;
  return (parent?.world3 && onTilted(resolved, ids, parent.world3)) || byDepth(resolved, ids);
}
/** Whether a part, and everything in it, lies flat in the plane it is put on. */
const liesFlat = (resolved, r) => !r || (!r.lift && !r.leans && (r.children || []).every((c) => liesFlat(resolved, resolved.get(c))));
/**
 * What is on a tilted card (V2.9.151). The parts lying flat on it are in one
 * plane, so the list says which is on top, however far down the card each
 * sits; what is lifted off it is drawn over them, what is pushed behind it
 * under them, each by depth. Null when the card is not tilted or has nothing
 * lying on it: then depth alone decides.
 */
function onTilted(resolved, ids, w) {
  if (Math.abs(w[2]) + Math.abs(w[6]) < 1e-6) return null;
  const flat = new Set(ids.filter((id) => liesFlat(resolved, resolved.get(id))));
  if (!flat.size) return null;
  // Seen from behind, over and under change places.
  const V = resolved.view.V; const eye = [0, 1, 2].map((c) => -(V[c] * V[3] + V[4 + c] * V[7] + V[8 + c] * V[11]));
  const side = w[2] * (eye[0] - w[3]) + w[6] * (eye[1] - w[7]) + w[10] * (eye[2] - w[11]) > 0 ? -1 : 1;
  const lift = (id) => { const z = (resolved.get(id)?.lift || 0) * side; return Math.abs(z) < 1e-3 ? 0 : z; };
  const on = ids.filter((id) => lift(id) === 0); const standing = byDepth(resolved, on.filter((id) => !flat.has(id)));
  return [...byDepth(resolved, ids.filter((id) => lift(id) > 0)), ...on.map((id) => (flat.has(id) ? id : standing.shift())), ...byDepth(resolved, ids.filter((id) => lift(id) < 0))];
}
function byDepth(resolved, ids) {
  if (ids.length < 2) return ids;
  const depth = (id) => { const r = resolved.get(id); return r?.world3 ? depthOf(r.world3, r.pivot?.[0], r.pivot?.[1]) : 0; };
  const all = ids.map((id, i) => ({ id, i, z: depth(id) })).sort((a, b) => (b.z - a.z) || (a.i - b.i));
  // Parts at one depth keep the order they are listed in: sums that end a hair apart are the same depth.
  for (let i = 0; i < all.length;) { let j = i + 1; while (j < all.length && all[j - 1].z - all[j].z < 1e-6) j += 1; if (j - i > 1) all.splice(i, j - i, ...all.slice(i, j).sort((a, b) => a.i - b.i)); i = j; }
  return all.map((e) => e.id);
}

function drawNode(ctx, resolved, id, base, time, sources, env) {
  const r = resolved.get(id);
  if (!r) return;
  if (sources.canvas && !env.styled.has(id) && styledNow(r)) { drawStyled(ctx, resolved, id, base, time, sources, env); return; }
  if (r.node.motionBlur && !env.blurring && sources.canvas && blurNeeded(env.scene, id, r.node.motionBlur, time)) { drawBlurred(ctx, id, base, time, sources, env); return; }
  if (r.node.repeat && !env.copying.has(id)) { drawCopies(ctx, resolved, id, base, time, sources, env); return; }
  if (sources.canvas && env.soft !== id && onlySoft(resolved, r)) { if (drawSoft(ctx, resolved, id, base, time, sources, env)) return; }
  const drawsChildren = r.visible || r.helperParent;
  if (!drawsChildren) return;
  ctx.save();
  // A track matte: this node (and its children) only inside another node's shape.
  if (r.node.matte) {
    const m = resolved.get(r.node.matte);
    if (!m?.d) { ctx.restore(); return; }
    const ms = screenOf(resolved, m, base, env);
    clipTo(ctx, m.d, ms);
  }
  const screen = screenOf(resolved, r, base, env);
  if (resolved.view) screen.depth = true;
  const paints = PAINTED.has(r.node.kind);
  // A part tilted toward the camera is drawn flat on its own and then put in
  // perspective, its effects with it; anything else as it always was.
  const projected = !!screen.h && paints;
  // Effects and blending: a group passes them to every part inside it.
  const k = projected ? null : scalesOf(screen, r, base, env);
  const styled = projected || env.soft === id ? null : applyLook(ctx, r, k.world, k.scene, !!sources.canvas && !r.glass);
  if (r.visible && r.opacity > 0 && paints) {
    if (projected) drawProjected(ctx, r, screen.h, base, time, sources, env);
    else {
      setM(ctx, screen.m);
      ctx.globalAlpha = r.opacity * env.alpha;
      paintPart(ctx, r, styled, time, sources, env);
      ctx.globalAlpha = 1;
    }
  }
  if (styled && r.node.kind !== 'group') clearLook(ctx);
  // A mask: its children are seen only inside its shape.
  if (r.node.mask && r.d) clipTo(ctx, r.d, screen);
  inDepthOrder(resolved, r.children, r).forEach((child) => drawNode(ctx, resolved, child, base, time, sources, env));
  ctx.restore();
}

/**
 * Only inside an outline from here on. Tilted toward the camera, the outline
 * is put in perspective point by point first (V2.9.151: a phone's screen that
 * turns keeps what is on it inside). Left open when part of it is behind the camera.
 */
function clipTo(ctx, d, screen) {
  if (screen.m) { setM(ctx, screen.m); ctx.clip(new Path2D(d)); return; }
  const out = []; let x = 0; let y = 0; let lost = false;
  const put = (c, px, py) => { const p = projectPoint(screen.h, px, py); if (p) out.push(`${c}${p.x.toFixed(2)},${p.y.toFixed(2)}`); else lost = true; };
  for (const [, c, rest] of absolutePath(d).matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    if (c === 'Z') { out.push('Z'); continue; }
    const v = (rest.match(/-?[\d.]+(?:e[-+]?\d+)?/gi) || []).map(Number);
    if (c === 'C') for (let i = 1; i <= 12; i += 1) { const t = i / 12; const q = 1 - t; put('L', q * q * q * x + 3 * q * q * t * v[0] + 3 * q * t * t * v[2] + t * t * t * v[4], q * q * q * y + 3 * q * q * t * v[1] + 3 * q * t * t * v[3] + t * t * t * v[5]); } else put(c, v[0], v[1]);
    [x, y] = v.slice(-2);
  }
  if (lost || !out.length) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clip(new Path2D(out.join('')));
}

const PAINTED = new Set(['shape', 'text', 'media', 'particles', 'solid']);

/** Whether a part is blurred and nothing else is asked of it or of what is inside it (V2.9.91). */
function onlySoft(resolved, r) {
  const fx = r.effects;
  if (!(Number(fx?.blur) > 0) || Number(fx.shadowOpacity) > 0 || Number(fx.glow) > 0) return false;
  if (r.node.blend || r.node.mask || r.node.matte || !(r.visible || r.helperParent)) return false;
  const plain = (id, depth) => {
    const c = resolved.get(id);
    return !c || (depth < 64 && !c.effects && !c.node.blend && !c.node.motionBlur && !c.node.repeat && !styledNow(c) && c.node.kind !== 'particles' && (c.children || []).every((x) => plain(x, depth + 1)));
  };
  return r.node.kind !== 'particles' && (r.children || []).every((id) => plain(id, 0));
}

/**
 * A soft part drawn sharp on a canvas just big enough, then softened once.
 * Softening as it is drawn costs a whole frame for every letter of a line.
 * False when where it paints cannot be said, so it is drawn the other way.
 */
function drawSoft(ctx, resolved, id, base, time, sources, env) {
  const r = resolved.get(id); const screen = screenOf(resolved, r, base, env);
  if (screen.h) return false;
  if (resolved.view) screen.depth = true;
  const blur = Number(r.effects.blur) * scalesOf(screen, r, base, env).world;
  if (!(blur > 0.05)) return false;
  const box = paintBox(ctx, resolved, id, base, env);
  if (!box) return false;
  const W = ctx.canvas.width; const H = ctx.canvas.height; const reach = Math.ceil(blur * 3) + 2;
  const x0 = Math.floor(Math.max(-reach, box.x0 - 2)); const y0 = Math.floor(Math.max(-reach, box.y0 - 2)); const x1 = Math.ceil(Math.min(W + reach, box.x1 + 2)); const y1 = Math.ceil(Math.min(H + reach, box.y1 + 2));
  if (!(x1 > x0) || !(y1 > y0)) return true;
  const w = x1 - x0; const h = y1 - y0;
  const own = scratch(sources, w, h, `soft${env.blurring ? 'B' : ''}`); const oc = own.getContext('2d');
  oc.save(); oc.setTransform(1, 0, 0, 1, 0, 0); oc.globalAlpha = 1; oc.globalCompositeOperation = 'source-over'; oc.filter = 'none';
  oc.clearRect(0, 0, w, h); oc.beginPath(); oc.rect(0, 0, w, h); oc.clip();
  drawNode(oc, resolved, id, multiply([1, 0, 0, 1, -x0, -y0], base), time, sources, { ...env, soft: id, onto: multiply([1, 0, 0, 1, -x0, -y0], env.onto) });
  oc.restore();
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
  ctx.beginPath(); ctx.rect(Math.max(0, x0 - reach), Math.max(0, y0 - reach), Math.min(W, x1 + reach) - Math.max(0, x0 - reach), Math.min(H, y1 + reach) - Math.max(0, y0 - reach)); ctx.clip();
  ctx.filter = `blur(${blur.toFixed(2)}px)`;
  ctx.drawImage(own, 0, 0, w, h, x0, y0, w, h);
  ctx.restore();
  return true;
}
/** The part's own drawing, with its glow, in the matrix and alpha already set. */
function paintPart(ctx, r, styled, time, sources, env = null) {
  const paint = (to = ctx) => {
    if (r.node.kind === 'shape' && r.d) drawShape(to, r, time, sources, env);
    else if (r.set) drawSet(to, r.set, r.text);
    else if (r.node.kind === 'text' && r.text) drawText(to, r.text, r.textAnim, time);
    else if (r.node.kind === 'media' && r.media) drawMedia(to, r.media, time, sources);
    else if (r.solid) drawSolid(to, r, sources);
    else if (r.node.kind === 'particles') drawParticles(to, r.node.particles, time, r.node.particles.leave && env && !r.world3 ? leftBehind(r, env) : null);
  };
  // A glow is a soft copy behind it, in its colour, before the shadow pass.
  if (styled?.glow) {
    ctx.save();
    ctx.shadowColor = styled.glow.color; ctx.shadowBlur = styled.glow.blur; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
    paint(); paint();
    ctx.restore();
  }
  const { cast } = styled || {};
  if (cast && !castShadow(ctx, r, cast, paint, sources)) { ctx.shadowColor = cast.color; ctx.shadowBlur = cast.blur; ctx.shadowOffsetX = cast.x; ctx.shadowOffsetY = cast.y; }
  paint();
}

/**
 * Pieces left behind (./particles.js `leave`): for the moment one was made,
 * the way from where the part was then to where it is now. Moments are taken
 * at most 60 across a piece's life, so a long trail stays cheap.
 */
function leftBehind(r, env) {
  const back = invert(r.world);
  const step = Math.max(1 / 60, r.node.particles.life / 60);
  const seen = new Map();
  return (born) => {
    const i = Math.round(born / step);
    if (!seen.has(i)) { const was = env.at(Math.round(i * step * 1e6) / 1e6).get(r.node.id); seen.set(i, was?.world ? multiply(back, was.world) : null); }
    return seen.get(i);
  };
}

// --- Special effects and breaking apart (V2.9.85) ---------------------------------------------

const styledNow = (r) => !!(r.looks && looksAt(r.looks)) || !!(r.shatter && shatterAt(r.shatter));
/** A playing preview works its effects out on at most this many pixels, then draws them at full size. */
const PLAYING_PIXELS = 360000;

/** Whether anything in this part paints outside its own outline at this moment (so the whole frame is used). */
function spills(resolved, id, depth = 0, unblurred = false) {
  const r = resolved.get(id);
  if (!r || depth > 64) return false;
  if ((r.node.motionBlur && !unblurred) || r.node.kind === 'particles' || (depth > 0 && styledNow(r))) return true;
  return (r.children || []).some((c) => spills(resolved, c, depth + 1, unblurred));
}

/**
 * A part (and everything inside it) with special effects (./looks.js), broken
 * apart (./shatter.js), or both: drawn on its own, worked on, and laid on the
 * frame through whatever it sits inside, in its own blend.
 */
function drawStyled(ctx, resolved, id, base, time, sources, env) {
  const r = resolved.get(id);
  if (!(r.visible || r.helperParent)) return;
  const looks = looksAt(r.looks); const shatter = shatterAt(r.shatter);
  if (shatter?.amount >= 1 || looks?.dissolve >= 1) return;
  const W = ctx.canvas.width; const H = ctx.canvas.height;
  // Burst into little ones of itself: it is drawn plain, and each of them leaves its own streak.
  const little = shatter?.style === 'little';
  const inner = { ...env, styled: new Set(env.styled).add(id), ...(little ? { blurring: true } : {}) };
  const kb = env.pre ? multiply(base, env.pre) : base;
  const k = Math.hypot(kb[0], kb[1]);
  const found = spills(resolved, id, 0, little) ? null : paintBox(ctx, resolved, id, base, inner);
  if (found && !(found.x1 > found.x0)) return;
  let { x0, y0, x1, y1 } = found || { x0: 0, y0: 0, x1: W, y1: H };
  const middle = found ? [(x0 + x1) / 2, (y0 + y1) / 2] : [W / 2, H / 2];
  const span = found ? x1 - x0 : W;
  if (found && looks) {
    const pad = looksReach(looks) * k; const rx = raysReach(looks) * (x1 - x0) * 0.6; const ry = raysReach(looks) * (y1 - y0) * 0.6;
    x0 -= pad + rx; x1 += pad + rx; y0 -= pad + ry; y1 += pad + ry;
  }
  // Pieces can come from just off the frame; anything else is only needed where it shows.
  const over = shatter || looks?.flutter > 0 ? 0.5 : 0;
  x0 = Math.floor(Math.max(-W * over, x0)); y0 = Math.floor(Math.max(-H * over, y0)); x1 = Math.ceil(Math.min(W * (1 + over), x1)); y1 = Math.ceil(Math.min(H * (1 + over), y1));
  if (x1 <= x0 || y1 <= y0) return;
  const q = sources.blurCap && looks ? Math.min(1, Math.sqrt(PLAYING_PIXELS / ((x1 - x0) * (y1 - y0)))) : 1;
  const w = Math.max(1, Math.ceil((x1 - x0) * q)); const h = Math.max(1, Math.ceil((y1 - y0) * q));
  // Effects inside effects each have canvases of their own.
  const level = env.styled.size;
  const own = scratch(sources, w, h, `style${level}`, true); const oc = own.getContext('2d', { willReadFrequently: true });
  oc.save();
  oc.setTransform(1, 0, 0, 1, 0, 0); oc.globalAlpha = 1; oc.globalCompositeOperation = 'source-over'; oc.filter = 'none';
  oc.clearRect(0, 0, w, h);
  oc.beginPath(); oc.rect(0, 0, w, h); oc.clip();
  inner.onto = multiply([q, 0, 0, q, -x0 * q, -y0 * q], env.onto);
  drawNode(oc, resolved, id, multiply([q, 0, 0, q, -x0 * q, -y0 * q], base), time, sources, inner);
  oc.restore();
  if (looks) applyLooks(own, w, h, looks, { k: k * q, t: time, middle: [(middle[0] - x0) * q, (middle[1] - y0) * q], span: span * q, scratch: (slot) => scratch(sources, w, h, `look${level}${slot}`) });
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  if (r.node.blend) ctx.globalCompositeOperation = r.node.blend;
  if (shatter) drawShattered(ctx, own, w, h, { x0, y0, k, q, shatter, before: little && r.node.motionBlur ? Number(env.at(time - 1 / 60).get(id)?.shatter?.amount) || 0 : null });
  else ctx.drawImage(own, 0, 0, w, h, x0, y0, w / q, h / q);
  ctx.restore();
}

/** Where a part paints in its own space: its outline, picture or text box, and how far its stroke reaches. */
function localBounds(ctx, r) {
  if (r.node.kind === 'shape' && r.d) {
    const d = boundsOfD(r.d);
    return { b: [d.x, d.y, d.x + d.w, d.y + d.h], pad: r.stroke ? (Number(r.stroke.width) || 0) / 2 + 2 : 0 };
  }
  if (r.node.kind === 'media' && r.media) {
    const w = Number(r.media.w); const h = Number(r.media.h);
    return w > 0 && h > 0 ? { b: [-w / 2, -h / 2, w / 2, h / 2], pad: 0 } : null;
  }
  if (r.solid) {
    const b = solidShown(r, sourcesNow)?.box;
    return b ? { b: [-b.w / 2, -b.h / 2, b.w / 2, b.h / 2], pad: 0 } : null;
  }
  if (r.set) { const b = r.set.bounds; return { b: [b.x, b.y, b.x + b.w, b.y + b.h], pad: Number(r.text.strokeWidth) || 0 }; }
  if (r.node.kind === 'text' && r.text?.content) {
    // Measured; its width either side covers any alignment. Pieces of an
    // animated line can rise, drop or slide up to about twice the size.
    const size = Math.max(1, r.text.size || 64);
    ctx.save();
    setCanvasFont(ctx, motionCanvasFont(r.text, size));
    ctx.textAlign = r.text.align || 'center';
    const lay = layoutText(ctx, String(r.text.content), size, r.text);
    ctx.restore();
    const width = Math.max(...lay.lines.map((ln) => ln.width)) || String(r.text.content).length * size;
    const top = lay.lines[0].y; const bottom = lay.lines[lay.lines.length - 1].y;
    return { b: [-width, top - size * 1.2, width, bottom + size * 0.5], pad: (r.textAnim ? size * 2 : size * 0.2) + (Number(r.text.strokeWidth) || 0) };
  }
  return undefined;
}
/** How far its blur, shadow and glow reach, in pixels. */
function effectReach(r, k) {
  const fx = r.effects ? { ...EFFECT_DEFAULTS, ...r.effects } : null;
  let px = 2;
  if (fx) {
    px += Math.max(0, Number(fx.blur) || 0) * k.world * 3;
    if (Number(fx.shadowOpacity) > 0) px += (Math.max(0, Number(fx.shadowBlur) || 0) * 2 + Math.abs(Number(fx.shadowX) || 0) + Math.abs(Number(fx.shadowY) || 0)) * k.scene;
    px += Math.max(0, Number(fx.glow) || 0) * k.scene * 2;
  }
  return px;
}

/**
 * A part tilted toward the camera: drawn flat (with its effects) at about
 * the size it shows on the frame, then put in perspective
 * (../transform3d.js projectCanvasRegion, the same pixels in the preview and
 * the export).
 */
function drawProjected(ctx, r, h, base, time, sources, env) {
  const lb = localBounds(ctx, r);
  const lay = layFlat(r, h);
  const corners = lb ? [[lb.b[0], lb.b[1]], [lb.b[2], lb.b[1]], [lb.b[0], lb.b[3]], [lb.b[2], lb.b[3]]] : [];
  // Its sharpest place on the frame sets how finely the flat drawing is made.
  let s = 0;
  for (const [x, y] of corners) s = Math.max(s, scalesOf({ h }, r, base, env, [x, y]).world);
  const behind = corners.some(([x, y]) => !projectPoint(h, x, y));
  if (!lb || behind || !sources.canvas || !(s > 0)) {
    // Not measurable (a picture of unknown size, no scratch canvas): the nearest flat look, at its middle.
    const c = lb ? [(lb.b[0] + lb.b[2]) / 2, (lb.b[1] + lb.b[3]) / 2] : [0, 0];
    const p = projectPoint(h, c[0], c[1]); const px = projectPoint(h, c[0] + 1, c[1]); const py = projectPoint(h, c[0], c[1] + 1);
    if (!p || !px || !py || behind) return;
    const m = [px.x - p.x, px.y - p.y, py.x - p.x, py.y - p.y, 0, 0];
    m[4] = p.x - m[0] * c[0] - m[2] * c[1]; m[5] = p.y - m[1] * c[0] - m[3] * c[1];
    ctx.save(); setM(ctx, m); ctx.globalAlpha = r.opacity * env.alpha;
    paintPart(ctx, r, applyLook(ctx, r, Math.hypot(m[0], m[1]), Math.hypot(m[0], m[1]) / Math.max(1e-9, Math.hypot(r.world[0], r.world[1]))), time, sources);
    ctx.restore();
    return;
  }
  if (drawFace(ctx, r, h, env)) return;
  const k = { world: s, scene: s / Math.max(1e-9, Math.hypot(r.world[0], r.world[1])) };
  const reach = effectReach(r, k) / s + lb.pad;
  let x0 = lb.b[0]; let y0 = lb.b[1]; let x1 = lb.b[2]; let y1 = lb.b[3];
  if (lay) { const on = corners.map(([x, y]) => [lay[0] * x - lay[1] * y, lay[1] * x + lay[0] * y]); [x0, y0, x1, y1] = [Math.min(...on.map((c) => c[0])), Math.min(...on.map((c) => c[1])), Math.max(...on.map((c) => c[0])), Math.max(...on.map((c) => c[1]))]; }
  x0 -= reach; y0 -= reach; x1 += reach; y1 += reach;
  // Wholly off the frame: nothing of it would show (V2.9.138).
  const on = lay ? mul3(h, [lay[0], lay[1], 0, -lay[1], lay[0], 0, 0, 0, 1]) : h;
  const seen = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => projectPoint(on, x, y));
  if (seen.every(Boolean) && (seen.every((p) => p.x < -2) || seen.every((p) => p.y < -2) || seen.every((p) => p.x > ctx.canvas.width + 2) || seen.every((p) => p.y > ctx.canvas.height + 2))) return;
  // Held to a sensible size: a part seen very close is not drawn at many times the frame.
  s = Math.min(s, 2048 / Math.max(1e-9, x1 - x0), 2048 / Math.max(1e-9, y1 - y0));
  x0 = Math.floor(x0 * s) / s; y0 = Math.floor(y0 * s) / s;
  const w = Math.max(1, Math.ceil((x1 - x0) * s)); const hh = Math.max(1, Math.ceil((y1 - y0) * s));
  const flat = sources.canvas(w, hh);
  const fc = flat.getContext('2d');
  const styled = applyLook(fc, r, s, s / Math.max(1e-9, Math.hypot(r.world[0], r.world[1])), true);
  fc.globalCompositeOperation = 'source-over';
  setM(fc, lay ? [s * lay[0], s * lay[1], -s * lay[1], s * lay[0], -x0 * s, -y0 * s] : [s, 0, 0, s, -x0 * s, -y0 * s]);
  fc.globalAlpha = r.opacity * env.alpha;
  // A picture that fills its box is cropped by the drawing's own edges; turned, it has to be cropped itself.
  if (lay && r.media) { fc.beginPath(); fc.rect(lb.b[0], lb.b[1], lb.b[2] - lb.b[0], lb.b[3] - lb.b[1]); fc.clip(); }
  paintPart(fc, r, styled, time, sources);
  // flat px → its own space → the frame.
  const H = mul3(lay ? mul3(h, [lay[0], lay[1], 0, -lay[1], lay[0], 0, 0, 0, 1]) : h, [1 / s, 0, x0, 0, 1 / s, y0, 0, 0, 1]);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  if (r.node.blend) ctx.globalCompositeOperation = r.node.blend;
  if (!drawTurned(ctx, flat, w, hh, H)) projectCanvasRegion(ctx, flat, 0, 0, H, { canvasWidth: ctx.canvas.width, canvasHeight: ctx.canvas.height, createOffscreenCanvas: sources.canvas });
  ctx.restore();
}
/**
 * A plain face with straight edges and one colour (the side of a box): its
 * corners put in perspective and filled, exact and next to free (V2.9.133).
 * False when there is more to it than that.
 */
function drawFace(ctx, r, h, env) {
  if (r.node.kind !== 'shape' || !r.fill?.color || r.fill.color === 'none' || r.fill.gradient || r.fill.media || r.stroke?.width > 0 || r.effects || r.glass || !/^M[^M]*$/.test(r.d || '') || !/^[MLHVZ\d\s,.-]+$/.test(r.d)) return false;
  let x = 0; let y = 0; const corners = [...r.d.matchAll(/([MLHV])\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+))?/g)].map(([, c, a, b]) => { if (c === 'V') y = Number(a); else { x = Number(a); if (c !== 'H') y = Number(b); } return [x, y]; });
  const at = corners.map(([a, b]) => projectPoint(h, a, b));
  if (at.length < 3 || at.some((p) => !p)) return false;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (r.node.blend) ctx.globalCompositeOperation = r.node.blend;
  ctx.globalAlpha = r.opacity * env.alpha; ctx.fillStyle = r.fill.color;
  ctx.beginPath(); at.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); ctx.fill(); ctx.restore();
  return true;
}
/**
 * Something lying turned on a tilted table (V2.9.98): turned flat first, it is
 * then a plane tilted only one way, which drawTurned draws many times quicker.
 * [cos, sin] of that turn, or null: when the plane leans two ways, when it
 * needs no turn, or when a shadow set off to one side would turn with it.
 */
function layFlat(r, h) {
  const g = Math.hypot(h[6], h[7]); const e = Math.hypot(h[3], h[4]);
  if (!(g > 1e-9) || !(e > 1e-9) || Math.abs(h[3] * h[7] - h[4] * h[6]) > 1e-6 * g * e) return null;
  if (Math.abs(h[6]) < 1e-6 * g || (Number(r.effects?.shadowOpacity) > 0 && (r.media || Number(r.effects.shadowX) || Number(r.effects.shadowY)))) return null;
  const k = h[7] < 0 ? -1 : 1; return [(h[7] / g) * k, (h[6] / g) * k];
}

/**
 * A plane turned only one way (rotateY seen by a level camera, or rotateX
 * alone) keeps its columns (or rows) straight, so each one-pixel strip of the
 * frame is one strip of the flat drawing, stretched: exact, and many times
 * quicker than working out every pixel (V2.9.91). False when it is turned
 * both ways, or passes behind the camera: then every pixel is worked out.
 */
function drawTurned(ctx, flat, w, h, H) {
  const even = (v, by) => Math.abs(v) < 1e-7 * Math.max(1e-6, Math.abs(by));
  const upright = Math.abs(H[1]) * h < 0.02 * Math.abs(H[8]) && Math.abs(H[7]) * h < 1e-5 * Math.abs(H[8]);
  const level = Math.abs(H[3]) * w < 0.02 * Math.abs(H[8]) && Math.abs(H[6]) * w < 1e-5 * Math.abs(H[8]);
  if ((!upright && !level) || even(H[8], 1)) return false;
  // Along: the way the strips follow each other; across: the length of one.
  const [n, len, size] = upright ? [w, h, ctx.canvas.width] : [h, w, ctx.canvas.height];
  const [a, c, g, i] = upright ? [H[0], H[2], H[6], H[8]] : [H[4], H[5], H[7], H[8]];
  const [p, q, o] = upright ? [H[3], H[4], H[5]] : [H[1], H[0], H[2]];
  if (!(i > 0) || !(g * n + i > 0)) return false;
  const e0 = c / i; const e1 = (a * n + c) / (g * n + i); const lo = Math.max(0, Math.min(e0, e1)); const hi = Math.min(size, Math.max(e0, e1));
  const back = (x) => Math.max(0, Math.min(n, (c - i * x) / (g * x - a)));
  const alpha = ctx.globalAlpha;
  // How far its long edges climb across one strip decides how wide a strip can be: under a third of a pixel, no step shows.
  const edge = (x, end) => { const u = back(x); return (p * u + end * q * len + o) / (g * u + i); };
  const climb = hi - lo > 2 ? Math.max(...[lo, hi - 1].flatMap((x) => [0, 1].map((end) => Math.abs(edge(x + 1, end) - edge(x, end))))) : 1;
  const step = Math.max(1, Math.min(6, Math.floor(0.3 / Math.max(climb, 1e-6))));
  let next;
  for (let x = Math.floor(lo); x < hi; x = next) {
    // The first and last pixels on their own, so the edge of the plane stays smooth.
    next = x < lo + 1 ? x + 1 : Math.max(x + 1, Math.min(x + step, Math.ceil(hi) - 1));
    const from = Math.max(lo, x); const to = Math.min(hi, next); if (to - from < 1e-3) continue;
    const u0 = back(from); const u1 = back(to); const u = (u0 + u1) / 2; const z = g * u + i; const s0 = Math.min(u0, u1); const sw = Math.max(0.01, Math.abs(u1 - u0));
    const y0 = (p * u + o) / z; const y1 = (p * u + q * len + o) / z;
    // A strip that only part covers its pixel (the plane's edge) shows that much.
    const wide = next - x; ctx.globalAlpha = alpha * ((to - from) / wide);
    // Mirrored: browsers draw a negative length unmirrored, so the canvas itself is turned over.
    const over = y1 < y0; const long = Math.abs(y1 - y0); const at = over ? -y0 : y0;
    // Turned right round, the strips run backwards too, and so does what is inside each (V2.9.151).
    const round = u1 < u0; const along = round ? -1 : 1; const across = over ? -1 : 1; const sx = round ? -next : x;
    if (over || round) ctx.scale(upright ? along : across, upright ? across : along);
    if (upright) ctx.drawImage(flat, s0, 0, sw, len, sx, at, wide, long); else ctx.drawImage(flat, 0, s0, len, sw, at, sx, long, wide);
    if (over || round) ctx.scale(upright ? along : across, upright ? across : along);
  }
  ctx.globalAlpha = alpha;
  return true;
}
const mul3 = (p, q) => [
  p[0] * q[0] + p[1] * q[3] + p[2] * q[6], p[0] * q[1] + p[1] * q[4] + p[2] * q[7], p[0] * q[2] + p[1] * q[5] + p[2] * q[8],
  p[3] * q[0] + p[4] * q[3] + p[5] * q[6], p[3] * q[1] + p[4] * q[4] + p[5] * q[7], p[3] * q[2] + p[4] * q[5] + p[5] * q[8],
  p[6] * q[0] + p[7] * q[3] + p[8] * q[6], p[6] * q[1] + p[7] * q[4] + p[8] * q[7], p[6] * q[2] + p[7] * q[5] + p[8] * q[8]
];

/** Scratch canvases per caller, kept between frames: grown when needed, never shrunk. */
const pools = new WeakMap();
function scratch(sources, w, h, slot, read = false) {
  let pool = pools.get(sources.canvas);
  if (!pool) { pool = new Map(); pools.set(sources.canvas, pool); }
  let c = pool.get(slot);
  if (!c || c.width < w || c.height < h) { c = sources.canvas(Math.max(w, c?.width || 0), Math.max(h, c?.height || 0)); pool.set(slot, c); if (read) c.getContext('2d', { willReadFrequently: true }); }
  return c;
}

/**
 * Where a part (and everything inside it) can paint on the frame, in pixels:
 * its outline, picture or text box, through where it lands (in perspective
 * too), widened for its stroke, blur, shadow and glow. Null when that cannot
 * be said (copies, a picture of unknown size, behind the camera), so the
 * whole frame is used.
 */
function paintBox(ctx, resolved, id, base, env, box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, depth = 0) {
  const r = resolved.get(id);
  if (!r || depth > 64) return box;
  if (r.node.repeat || (!env.styled.has(id) && styledNow(r))) return null;
  if (r.visible && r.opacity > 0 && PAINTED.has(r.node.kind)) {
    const lb = localBounds(ctx, r);
    if (!lb) return null;
    const s = screenOf(resolved, r, base, env);
    if (resolved.view) s.depth = true;
    const px = effectReach(r, scalesOf(s, r, base, env));
    const b = lb.b; const pad = lb.pad;
    for (const [x, y] of [[b[0] - pad, b[1] - pad], [b[2] + pad, b[1] - pad], [b[0] - pad, b[3] + pad], [b[2] + pad, b[3] + pad]]) {
      const p = screenPoint(s, x, y);
      if (!p) return null;
      box.x0 = Math.min(box.x0, p.x - px); box.y0 = Math.min(box.y0, p.y - px);
      box.x1 = Math.max(box.x1, p.x + px); box.y1 = Math.max(box.y1, p.y + px);
    }
  }
  for (const child of r.children || []) if (!paintBox(ctx, resolved, child, base, env, box, depth + 1)) return null;
  return box;
}

/**
 * Whether a part paints with one stroke of the brush, so its drawings can be
 * added straight onto each other: nothing inside it, no copies, and nothing
 * of it laid over another bit of it (an outline over a fill, a glow, a
 * shadow) or mixed in another way (a blend).
 */
function drawsInOnePass(r) {
  if (!r || r.children?.length || r.glass || r.looks || r.shatter || r.node.kind === 'particles' || r.node.repeat || r.node.blend || r.node.mask || r.node.matte) return false;
  const fx = r.effects ? { ...EFFECT_DEFAULTS, ...r.effects } : null;
  if (fx && (Number(fx.glow) > 0 || Number(fx.shadowOpacity) > 0)) return false;
  if (r.node.kind === 'shape') return !(r.fill && r.stroke && Number(r.stroke.width) > 0);
  if (r.node.kind === 'text') return !(r.text?.stroke && Number(r.text.strokeWidth) > 0);
  return r.node.kind === 'media' || r.node.kind === 'solid';
}

/** The one colour a part is painted in, or null when it has more than one (a gradient, an outline, a glow, parts inside). */
function onlyColour(r) {
  if (!r || r.children?.length || r.glass || r.looks || r.node.repeat || r.node.kind !== 'shape' || (r.fill && r.stroke && Number(r.stroke.width) > 0)) return null;
  const fx = r.effects ? { ...EFFECT_DEFAULTS, ...r.effects } : null;
  if (fx && (Number(fx.glow) > 0 || Number(fx.shadowOpacity) > 0)) return null;
  const paint = r.fill || r.stroke;
  return paint && !paint.gradient && /^#[0-9a-f]{6}$/i.test(paint.color) ? paint.color : null;
}

/**
 * Motion blur (./motionBlur.js): the part (and everything inside it) drawn
 * at each moment the shutter is open, each on its own, the drawings added
 * at an equal share (so the average of the colours AND of how see-through
 * they are), then laid on the frame — through anything it sits inside. Only
 * the box it paints in across the open shutter is worked on, so a small
 * part costs little even on a large frame.
 */
function drawBlurred(ctx, id, base, time, sources, env) {
  const W = ctx.canvas.width; const H = ctx.canvas.height;
  const node = env.at(time).get(id).node;
  const blur = node.motionBlur;
  const open = (blur.shutter / 360) * BLUR_FRAME;
  // A playing preview may ask for fewer drawings (sources.blurCap); paused, and in the export, all of them.
  const steps = Math.min(blurSteps(blur, travel(env, id, base, time - open / 2, time + open / 2)), Math.max(3, sources.blurCap || Infinity));
  const moments = blurMoments(blur, time, steps);
  // The box: where it paints at the first, middle and last moment (a short
  // shutter: its path in between stays inside), else the whole frame.
  let box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const t of [moments[0], time, moments[moments.length - 1]]) { box = paintBox(ctx, env.at(t), id, base, env, box); if (!box) break; }
  const x0 = box ? Math.max(0, Math.floor(box.x0) - 2) : 0; const y0 = box ? Math.max(0, Math.floor(box.y0) - 2) : 0;
  const x1 = box ? Math.min(W, Math.ceil(box.x1) + 2) : W; const y1 = box ? Math.min(H, Math.ceil(box.y1) + 2) : H;
  const w = x1 - x0; const h = y1 - y0;
  if (w <= 0 || h <= 0) return;
  env = { ...env, onto: multiply([1, 0, 0, 1, -x0, -y0], env.onto) };
  const shifted = [base[0], base[1], base[2], base[3], base[4] - x0, base[5] - y0];
  // The drawings are added in small groups, then the groups added: every
  // addition rounds to whole colour levels, and fewer, larger shares keep a
  // solid colour true (32 shares of 1/32 could drift it by several levels).
  const n = moments.length;
  const size = Math.max(1, Math.round(Math.sqrt(n)));
  const direct = drawsInOnePass(env.at(time).get(id));
  const sum = scratch(sources, w, h, 'sum'); const group = scratch(sources, w, h, 'group');
  const sc = sum.getContext('2d'); const gc = group.getContext('2d');
  const fresh = (c) => { c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.filter = 'none'; c.clearRect(0, 0, w, h); };
  fresh(sc);
  for (let i = 0; i < n; i += size) {
    const part = moments.slice(i, i + size);
    fresh(gc);
    part.forEach((t) => {
      if (direct) {
        // One part painted in one go: each drawing goes straight on at its share.
        gc.save(); gc.beginPath(); gc.rect(0, 0, w, h); gc.clip();
        gc.globalCompositeOperation = 'lighter';
        drawNode(gc, env.at(t), id, shifted, t, sources, { ...env, alpha: env.alpha / part.length, blurring: true });
        gc.restore();
      } else {
        // Anything else is drawn whole on its own first, so where it lies over itself it is not added twice.
        const one = scratch(sources, w, h, 'one'); const oc = one.getContext('2d');
        fresh(oc);
        oc.save(); oc.beginPath(); oc.rect(0, 0, w, h); oc.clip();
        drawNode(oc, env.at(t), id, shifted, t, sources, { ...env, blurring: true });
        oc.restore();
        gc.globalCompositeOperation = 'lighter'; gc.globalAlpha = 1 / part.length;
        gc.drawImage(one, 0, 0, w, h, 0, 0, w, h);
      }
    });
    sc.globalCompositeOperation = 'lighter'; sc.globalAlpha = part.length / n;
    sc.drawImage(group, 0, 0, w, h, 0, 0, w, h);
  }
  // Many faint shares, each rounded, leave a plain colour a few levels off: it is given back its own (V2.9.150).
  const colour = onlyColour(env.at(time).get(id));
  if (colour && colour === onlyColour(env.at(moments[0]).get(id)) && colour === onlyColour(env.at(moments[n - 1]).get(id))) {
    sc.globalAlpha = 1; sc.globalCompositeOperation = 'source-in'; sc.fillStyle = colour; sc.fillRect(0, 0, w, h);
  }
  // Laid on the frame as the part itself would be: through what it sits in
  // (a group's blur or shadow, a matte), in its own blend.
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  if (node.blend) ctx.globalCompositeOperation = node.blend;
  ctx.drawImage(sum, 0, 0, w, h, x0, y0, w, h);
  ctx.restore();
}

/**
 * How far a part moves on the frame between two moments, in pixels: the
 * most any of three of its points (its middle, and 100 units across and
 * down from it) moves, so turning, growing and depth count as well.
 */
function travel(env, id, base, t0, t1) {
  const A = env.at(t0); const B = env.at(t1);
  const a = A.get(id); const b = B.get(id);
  if (!a?.world || !b?.world) return Infinity;
  const sa = screenOf(A, a, base, env); const sb = screenOf(B, b, base, env);
  let most = 0;
  for (const [x, y] of [[0, 0], [100, 0], [0, 100]]) {
    const p = screenPoint(sa, x, y); const q = screenPoint(sb, x, y);
    if (!p || !q) return Infinity;
    most = Math.max(most, Math.hypot(p.x - q.x, p.y - q.y));
  }
  return most;
}

const translation = (x, y) => [1, 0, 0, 1, x, y];
const turnAndSize = (deg, k) => { const a = (deg * Math.PI) / 180; return [Math.cos(a) * k, Math.sin(a) * k, -Math.sin(a) * k, Math.cos(a) * k, 0, 0]; };

/**
 * A part with copies (./repeat.js): the last copy first, the part itself on
 * top. Each copy is the whole part (its parts inside too) at its own moment
 * (a copy that waits sees the scene that much earlier), moved in its
 * parent's space and turned and sized about its own middle.
 */
function drawCopies(ctx, resolved, id, base, time, sources, env) {
  const rep = resolved.get(id).node.repeat;
  const copying = new Set(env.copying).add(id);
  for (let i = rep.count - 1; i >= 0; i -= 1) {
    const c = copyTransform(rep, i);
    const at = c.wait > 0 ? Math.round((time - c.wait) * 1e6) / 1e6 : time;
    const moment = at === time ? resolved : env.at(at);
    const r = moment.get(id);
    // A part shrunk to nothing shows nothing (and has no middle to turn about).
    if (!r || Math.abs(r.world[0] * r.world[3] - r.world[1] * r.world[2]) < 1e-9) continue;
    const parentWorld = r.node.parent && moment.get(r.node.parent) ? moment.get(r.node.parent).world : IDENTITY;
    // In the parent's space: moved; about the part's own middle: turned and sized.
    const moved = multiply(multiply(parentWorld, translation(c.dx, c.dy)), invert(parentWorld));
    const spun = multiply(multiply(r.world, turnAndSize(c.rotation, c.scale)), invert(r.world));
    const pre = multiply(moved, spun);
    drawNode(ctx, moment, id, base, at, sources, { ...env, pre: env.pre ? multiply(env.pre, pre) : pre, alpha: env.alpha * c.opacity, copying });
  }
}

function rgba(hex, a) {
  const h = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#000000';
  return `rgba(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)}, ${Math.max(0, Math.min(1, a))})`;
}

/** Sets blur, shadow and blend for a node; returns what else it needs (a glow pass), or null. */
// kWorld: pixels per unit of the part's own space (its blur); kScene: per scene unit (shadow and glow).
// small: a wide shadow may be drawn small and stretched (castShadow) instead of by the canvas.
function applyLook(ctx, r, kWorld, kScene, small = false) {
  const blend = r.node.blend;
  const fx = r.effects ? { ...EFFECT_DEFAULTS, ...r.effects } : null;
  if (!blend && !fx) return null;
  if (blend) ctx.globalCompositeOperation = blend;
  if (!fx) return {};
  const blur = Math.max(0, Number(fx.blur) || 0) * kWorld;
  if (blur > 0.05) ctx.filter = `blur(${blur.toFixed(2)}px)`;
  const opacity = Math.max(0, Math.min(1, Number(fx.shadowOpacity) || 0));
  const kb = kScene; let cast = null;
  if (small && opacity > 0 && !blend && !(blur > 0.05) && r.node.kind !== 'group' && (Number(fx.shadowBlur) || 0) * kb > 12) {
    cast = { color: rgba(fx.shadowColor, opacity), blur: Number(fx.shadowBlur) * kb, x: (Number(fx.shadowX) || 0) * kb, y: (Number(fx.shadowY) || 0) * kb };
  } else if (opacity > 0) {
    ctx.shadowColor = rgba(fx.shadowColor, opacity);
    ctx.shadowBlur = Math.max(0, Number(fx.shadowBlur) || 0) * kb;
    ctx.shadowOffsetX = (Number(fx.shadowX) || 0) * kb;
    ctx.shadowOffsetY = (Number(fx.shadowY) || 0) * kb;
  }
  const glow = Math.max(0, Number(fx.glow) || 0);
  return { ...(cast ? { cast } : {}), ...(glow > 0 ? { glow: { blur: glow * kScene, color: rgba(fx.glowColor, 1) } } : {}) };
}

/**
 * A wide soft shadow, drawn at a fraction of its size and stretched: it has no
 * detail to lose, and softening it at full size is most of what a frame of
 * large pictures costs (V2.9.91). False when it cannot be, so the canvas does it.
 */
function castShadow(ctx, r, cast, paint, sources) {
  const m = ctx.getTransform?.(); const lb = localBounds(ctx, r);
  if (!m || !lb) return false;
  const W = ctx.canvas.width; const H = ctx.canvas.height; const soft = cast.blur * 1.5 + 4;
  const xs = []; const ys = [];
  for (const [x, y] of [[lb.b[0] - lb.pad, lb.b[1] - lb.pad], [lb.b[2] + lb.pad, lb.b[1] - lb.pad], [lb.b[0] - lb.pad, lb.b[3] + lb.pad], [lb.b[2] + lb.pad, lb.b[3] + lb.pad]]) { xs.push(m.a * x + m.c * y + m.e); ys.push(m.b * x + m.d * y + m.f); }
  // What is far off the frame casts nothing onto it.
  const x0 = Math.max(Math.min(...xs) - soft, -soft - Math.max(0, cast.x)); const x1 = Math.min(Math.max(...xs) + soft, W + soft - Math.min(0, cast.x));
  const y0 = Math.max(Math.min(...ys) - soft, -soft - Math.max(0, cast.y)); const y1 = Math.min(Math.max(...ys) + soft, H + soft - Math.min(0, cast.y));
  if (!(x1 > x0) || !(y1 > y0)) return true;
  // Six pixels of softness are kept: enough that stretching it back does not show.
  const q = 6 / cast.blur; const w = Math.max(1, Math.ceil((x1 - x0) * q)); const h = Math.max(1, Math.ceil((y1 - y0) * q));
  const sharp = scratch(sources, w + 2, h + 2, 'cast'); const sc = sharp.getContext('2d'); const done = scratch(sources, w + 2, h + 2, 'cast-soft'); const dc = done.getContext('2d');
  // Kept clear just past the edge too: stretching looks there.
  sc.save(); sc.setTransform(1, 0, 0, 1, 0, 0); sc.globalAlpha = 1; sc.globalCompositeOperation = 'source-over'; sc.clearRect(0, 0, w + 2, h + 2);
  sc.beginPath(); sc.rect(0, 0, w, h); sc.clip();
  sc.save(); sc.setTransform(m.a * q, m.b * q, m.c * q, m.d * q, (m.e - x0) * q, (m.f - y0) * q); sc.globalAlpha = ctx.globalAlpha; paint(sc); sc.restore();
  sc.globalCompositeOperation = 'source-in'; sc.fillStyle = cast.color; sc.fillRect(0, 0, w, h); sc.restore();
  dc.save(); dc.setTransform(1, 0, 0, 1, 0, 0); dc.globalAlpha = 1; dc.globalCompositeOperation = 'source-over'; dc.clearRect(0, 0, w + 2, h + 2);
  dc.beginPath(); dc.rect(0, 0, w, h); dc.clip();
  dc.filter = `blur(${((cast.blur * q) / 2).toFixed(2)}px)`; dc.drawImage(sharp, 0, 0, w, h, 0, 0, w, h); dc.restore();
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
  ctx.drawImage(done, 0, 0, w, h, x0 + cast.x, y0 + cast.y, w / q, h / q);
  ctx.restore();
  return true;
}

/** Parts inside a shape are not blurred or shadowed with it (only a group's parts are). */
function clearLook(ctx) {
  ctx.filter = 'none';
  ctx.shadowColor = 'rgba(0, 0, 0, 0)';
  ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
  ctx.globalCompositeOperation = 'source-over';
}

/**
 * The scene's backdrop (V2.9.33, gradient and picture V2.9.34): a picture
 * from Media when it has one (its colour shows until the picture loads), else
 * a gradient from `color` to `color2` at `angle` degrees (CSS-style: 180 =
 * top to bottom), else the one colour. Everything animatable.
 */
function drawBackground(ctx, bg, x, y, w, h, time, sources) {
  const opacity = Math.max(0, Math.min(1, Number(evaluateProp(bg.opacity, time)) || 0));
  if (opacity <= 0) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = opacity;
  const picture = bg.picture ? sources.media?.(evaluateProp(bg.picture, time), time) : null;
  const color = evaluateProp(bg.color, time);
  const color2 = bg.color2 ? evaluateProp(bg.color2, time) : null;
  if (picture) {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    drawCover(ctx, picture, x, y, w, h, evaluateProp(bg.fit, time) || 'cover');
  } else if (typeof color === 'string' && typeof color2 === 'string') {
    const deg = Number(evaluateProp(bg.angle, time));
    const a = ((Number.isFinite(deg) ? deg : 180) * Math.PI) / 180;
    // The line through the middle along the angle, long enough to reach the corners.
    const dx = Math.sin(a); const dy = -Math.cos(a);
    const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
    const cx = x + w / 2; const cy = y + h / 2;
    const g = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
    g.addColorStop(0, color);
    g.addColorStop(1, color2);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  } else if (typeof color === 'string') {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
}

// A path's outlines for trimming, each with its length and Path2D (cached).
const TRIM_PIECES = new Map();
function trimPieces(d) {
  let pieces = TRIM_PIECES.get(d);
  if (!pieces) {
    pieces = outlinesOf(d).map((sub) => ({ d: sub, path: new Path2D(sub), length: pathLength(sub) })).filter((p) => p.length > 0);
    if (TRIM_PIECES.size > 200) TRIM_PIECES.clear();
    TRIM_PIECES.set(d, pieces);
  }
  return pieces;
}

/**
 * Frosted glass (./glass.js): what is on the frame behind the shape, and the
 * video behind that, softened inside its outline. The shape's fill goes over it after.
 */
function drawGlass(ctx, r, path, time, sources, env) {
  const m = ctx.getTransform?.(); const b = boundsOfD(r.d);
  if (!m || !b) return;
  // Its shadow falls outside it only: under glass it would show through.
  if (ctx.shadowColor && !/^(transparent|rgba\(.*,\s*0\))$/.test(ctx.shadowColor)) {
    ctx.save();
    const out = new Path2D(r.d); const far = 1e5; out.rect(b.x - far, b.y - far, b.w + far * 2, b.h + far * 2);
    ctx.clip(out, 'evenodd'); ctx.fillStyle = '#000000'; ctx.fill(path);
    ctx.restore();
  }
  ctx.shadowColor = 'transparent';
  if (!(r.glass.blur > 0)) return;
  const W = ctx.canvas.width; const H = ctx.canvas.height;
  const on = [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
  const region = { x0: Math.max(0, Math.floor(Math.min(...on.map((p) => p[0])))), y0: Math.max(0, Math.floor(Math.min(...on.map((p) => p[1])))), x1: Math.min(W, Math.ceil(Math.max(...on.map((p) => p[0])))), y1: Math.min(H, Math.ceil(Math.max(...on.map((p) => p[1])))) };
  if (!(region.x1 > region.x0) || !(region.y1 > region.y0)) return;
  const level = `glass${env.styled.size}${env.blurring ? 'B' : ''}`;
  const { frame, onto } = env; const video = glassSeesVideo(env.scene, r.node) ? sources.media?.('video', time) : null;
  const scale = Math.hypot(onto[0], onto[1]) * Math.min(frame.width / env.scene.width, frame.height / env.scene.height);
  // The edge of the frame, as it lies on this canvas: past it there is nothing to see.
  const soft = softBehind(region, r.glass.blur * scale, {
    W: Math.ceil(onto[4] + frame.width * onto[0]), H: Math.ceil(onto[5] + frame.height * onto[3]),
    scratch: (slot, w, h) => scratch(sources, w, h, `${level}${slot}`),
    behind: (c, x, y, q) => {
      c.setTransform(onto[0] * q, onto[1] * q, onto[2] * q, onto[3] * q, (onto[4] - x) * q, (onto[5] - y) * q);
      if (video) drawCover(c, video, 0, 0, frame.width, frame.height);
      c.drawImage(frame, 0, 0);
      if (ctx.canvas !== frame) { c.setTransform(q, 0, 0, q, -x * q, -y * q); c.drawImage(ctx.canvas, 0, 0); }
    }
  });
  ctx.save();
  // What is there sharp gives way to the soft copy of it.
  if (ctx.globalCompositeOperation === 'source-over') { ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000000'; ctx.fill(path); ctx.globalCompositeOperation = 'source-over'; }
  ctx.clip(path); ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(soft.image, 0, 0, soft.sw, soft.sh, soft.x, soft.y, soft.w, soft.h);
  ctx.restore();
}

/** The light on the rim of glass, just inside its outline. */
function drawGlassEdge(ctx, r, path) {
  const b = boundsOfD(r.d); const g = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h); const at = (a) => `rgba(255, 255, 255, ${(a * r.glass.edge).toFixed(3)})`;
  g.addColorStop(0, at(0.95)); g.addColorStop(0.45, at(0.18)); g.addColorStop(1, at(0.6));
  ctx.save(); ctx.clip(path); ctx.lineWidth = Math.max(3, Math.min(b.w, b.h) * 0.018); ctx.strokeStyle = g; ctx.stroke(path); ctx.restore();
}

/**
 * A line whose colour or thickness changes along it (./line.js), made on its
 * own canvas first: it is many small pieces, and a shadow, a glow or see-through
 * must fall on the whole of it once.
 */
function drawOwnLine(ctx, r, sources, env, from, to, gradient) {
  const pieces = trimPieces(r.d); const lb = localBounds(ctx, r); const m = ctx.getTransform?.();
  const draw = (c) => drawShapedLine(c, pieces, r.stroke, from, to, pointAlong, gradient ? gradientFor(c, gradient, boundsOfD(r.d)) : null, m ? 1 / Math.max(1e-6, Math.hypot(m.a, m.b)) : 1);
  if (!m || !sources.canvas || !lb) { draw(ctx); return; }
  const on = [[lb.b[0] - lb.pad, lb.b[1] - lb.pad], [lb.b[2] + lb.pad, lb.b[1] - lb.pad], [lb.b[0] - lb.pad, lb.b[3] + lb.pad], [lb.b[2] + lb.pad, lb.b[3] + lb.pad]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
  const reach = 200; // what is just off the frame can still cast its glow onto it
  const x0 = Math.floor(Math.max(-reach, Math.min(...on.map((p) => p[0])))); const y0 = Math.floor(Math.max(-reach, Math.min(...on.map((p) => p[1]))));
  const x1 = Math.ceil(Math.min(ctx.canvas.width + reach, Math.max(...on.map((p) => p[0])))); const y1 = Math.ceil(Math.min(ctx.canvas.height + reach, Math.max(...on.map((p) => p[1]))));
  const w = x1 - x0; const h = y1 - y0;
  if (!(w > 0) || !(h > 0)) return;
  const own = scratch(sources, w, h, `line${env?.styled?.size || 0}`); const c = own.getContext('2d');
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); c.beginPath(); c.rect(0, 0, w, h); c.clip();
  c.setTransform(m.a, m.b, m.c, m.d, m.e - x0, m.f - y0); draw(c); c.restore();
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(own, 0, 0, w, h, x0, y0, w, h); ctx.restore();
}

function drawShape(ctx, r, time, sources, env = null) {
  const path = new Path2D(r.d);
  const { fill, stroke } = r;
  const whole = ctx.globalAlpha;
  if (r.glass) {
    // Tilted toward the camera there is no telling what is behind it: its tint alone.
    if (env?.frame && sources.canvas) drawGlass(ctx, r, path, time, sources, env);
    ctx.globalAlpha = whole * r.glass.tint;
  }
  if (fill) {
    if (fill.media) {
      const media = sources.media?.(fill.media, time);
      if (media) {
        ctx.save();
        ctx.clip(path);
        const b = boundsOfD(r.d);
        drawCover(ctx, media, b.x, b.y, b.w, b.h, fill.fit);
        ctx.restore();
      }
    } else if (fill.gradient) {
      ctx.fillStyle = gradientFor(ctx, fill.gradient, boundsOfD(r.d));
      ctx.fill(path);
    } else if (fill.color && fill.color !== 'none') {
      ctx.fillStyle = fill.color;
      ctx.fill(path);
    }
  }
  if (r.glass) { ctx.globalAlpha = whole; if (r.glass.edge > 0) drawGlassEdge(ctx, r, path); }
  if (stroke && stroke.width > 0 && (stroke.gradient || (stroke.color && stroke.color !== 'none'))) {
    const start = clamp01(Math.min(stroke.trimStart ?? 0, stroke.trimEnd ?? 1));
    const end = clamp01(Math.max(stroke.trimStart ?? 0, stroke.trimEnd ?? 1));
    if (end - start <= 0.0005) return;
    if (isShapedLine(stroke)) {
      const total = trimPieces(r.d).reduce((n, p) => n + p.length, 0); const offset = ((stroke.trimOffset || 0) % 1) * total;
      drawOwnLine(ctx, r, sources, env, start * total + offset, end * total + offset, stroke.gradient && !stroke.gradient.along ? stroke.gradient : null);
      return;
    }
    ctx.lineWidth = stroke.width;
    ctx.strokeStyle = stroke.gradient ? gradientFor(ctx, stroke.gradient, boundsOfD(r.d)) : stroke.color;
    ctx.lineCap = stroke.cap || 'round';
    ctx.lineJoin = 'round';
    // Trim paths: only the stretch [start, end] of its length is drawn (offset slides it).
    // A path of several outlines (an icon, a letter, a drawing) is trimmed
    // along all of them in turn (V2.9.66): a dash restarts at each outline,
    // so each is drawn with its own share of the stretch.
    if ((start > 0 || end < 1) && trimPieces(r.d).length > 1) {
      const pieces = trimPieces(r.d);
      const total = pieces.reduce((sum, p) => sum + p.length, 0);
      const offset = ((stroke.trimOffset || 0) % 1) * total;
      const windows = [[start * total + offset, end * total + offset]];
      windows.push([windows[0][0] - total, windows[0][1] - total], [windows[0][0] + total, windows[0][1] + total]);
      let at = 0;
      pieces.forEach((p) => {
        windows.forEach(([w0, w1]) => {
          const lo = Math.max(w0, at); const hi = Math.min(w1, at + p.length);
          if (hi - lo <= 0.01) return;
          ctx.setLineDash([hi - lo, p.length * 2 + 1]);
          ctx.lineDashOffset = -(lo - at);
          ctx.stroke(p.path);
        });
        at += p.length;
      });
      ctx.setLineDash([]);
      return;
    }
    if (start > 0 || end < 1) {
      const length = pathLength(r.d);
      if (!(length > 0)) return; // a line with no length has no stretch to draw, and the export's canvas throws on an empty dash
      const offset = ((stroke.trimOffset || 0) % 1) * length;
      ctx.setLineDash([(end - start) * length, length * 2]);
      ctx.lineDashOffset = -(start * length + offset);
    }
    ctx.stroke(path);
    ctx.setLineDash([]);
  }
}

function drawText(ctx, text, anim, time) {
  if (!text.content) return;
  const content = String(text.content);
  const size = Math.max(1, text.size || 64);
  setCanvasFont(ctx, motionCanvasFont(text, size));
  ctx.textAlign = text.align || 'center';
  ctx.textBaseline = 'alphabetic';
  const outline = text.stroke && text.strokeWidth > 0;
  if (outline) { ctx.lineWidth = text.strokeWidth; ctx.strokeStyle = text.stroke; ctx.lineJoin = 'round'; }
  ctx.fillStyle = text.color || '#FFFFFF';
  // Letters or words coming in / going out one by one (./textAnim.js): each piece on its own.
  const entry = anim ? (anim.out && time >= anim.out.start ? anim.out : anim.in || anim.out) : null;
  const units = entry ? textUnits(content, entry.by) : [];
  const states = entry ? unitStates(anim, units.length, time) : null;
  const layout = layoutText(ctx, content, size, text);
  if (!states) {
    // One line at its natural spacing: drawn whole, exactly as before letter spacing and lines existed.
    if (layout.simple) {
      if (outline) ctx.strokeText(content, 0, 0);
      ctx.fillText(content, 0, 0);
      return;
    }
    const align = ctx.textAlign;
    ctx.textAlign = 'left';
    layout.lines.forEach((ln) => drawRun(ctx, ln.text, ln.left, ln.y, layout.track, outline));
    ctx.textAlign = align;
    return;
  }
  drawPieces(ctx, layout, units, states, size, outline);
}

/**
 * Where a text part's letters sit (V2.9.72): its lines (typed line breaks),
 * the extra space after each letter (`tracking`, a share of the size, so it
 * keeps its look when the size changes) and the distance between lines
 * (`lineHeight`, times the size). The lines are centred on where the one
 * line sat, so a single line is where it always was.
 */
export function layoutText(ctx, content, size, text = {}) {
  const track = (Number(text.tracking) || 0) * size;
  const lineHeight = (Number.isFinite(Number(text.lineHeight)) && Number(text.lineHeight) > 0 ? Number(text.lineHeight) : 1.2) * size;
  const align = ctx.textAlign;
  const parts = String(content).split('\n');
  let start = 0;
  const lines = parts.map((line, i) => {
    const chars = [...line].length;
    const width = ctx.measureText(line).width + Math.max(0, chars - 1) * track;
    const left = align === 'left' || align === 'start' ? 0 : align === 'right' || align === 'end' ? -width : -width / 2;
    const out = { text: line, start, left, width, y: (i - (parts.length - 1) / 2) * lineHeight };
    start += line.length + 1;
    return out;
  });
  return { lines, track, lineHeight, simple: lines.length === 1 && !track };
}

/** The marker pens under the words: a strip along the line, or along the curve they sit on. */
function drawMarks(ctx, set) {
  const alpha = ctx.globalAlpha;
  set.marks.forEach(({ x0, x1, y, marker, size, share, alpha: a }) => {
    const under = marker.kind === 'underline';
    const pad = under ? 0 : size * 0.14;
    const from = x0 - pad; const to = from + (x1 - x0 + pad * 2) * share;
    const thick = size * (under ? 0.09 : 1.16); const middle = y + size * (under ? 0.17 : -0.3);
    ctx.globalAlpha = alpha * a;
    if (set.curve) {
      const steps = Math.max(2, Math.ceil((to - from) / (size * 0.12)));
      const pts = Array.from({ length: steps + 1 }, (_, i) => set.curve(from + ((to - from) * i) / steps, middle)).filter(Boolean);
      if (pts.length < 2) return;
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.lineWidth = thick; ctx.strokeStyle = marker.color; ctx.lineCap = under ? 'round' : 'butt'; ctx.lineJoin = 'round';
      ctx.stroke();
    } else {
      const w = to - from; const round = Math.min(under ? thick / 2 : size * 0.16, w / 2);
      ctx.fillStyle = marker.color;
      ctx.beginPath();
      ctx.moveTo(from + round, middle - thick / 2);
      [[to, -1, to, 1], [to, 1, from, 1], [from, 1, from, -1], [from, -1, to, -1]].forEach(([ax, ay, bx, by]) => ctx.arcTo(ax, middle + (ay * thick) / 2, bx, middle + (by * thick) / 2, round));
      ctx.closePath();
      ctx.fill();
    }
  });
  ctx.globalAlpha = alpha;
}

/**
 * A text laid out letter by letter (./typeset.js): word styles, gradients,
 * markers, curves and lines that grow. Letters side by side that look and
 * move alike are drawn as one run, so the font's own spacing is kept.
 */
function drawSet(ctx, set, text) {
  drawMarks(ctx, set);
  const outline = text.stroke && text.strokeWidth > 0;
  const alpha = ctx.globalAlpha;
  const filter = ctx.filter && ctx.filter !== 'none' ? ctx.filter : '';
  const m = ctx.getTransform ? ctx.getTransform() : null;
  const onScreen = m ? Math.hypot(m.a, m.b) : 1;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const alone = !!set.curve || !!set.track;
  const runs = [];
  set.letters.forEach((l) => {
    if (l.hidden) return;
    const blank = !l.ch.trim();
    const last = runs[runs.length - 1];
    // A growing line's letters stand where the line puts them, piece by piece.
    if (!alone && last && last.line === l.line && last.style === l.style && !l.mv && !l.copy && !last.letter.mv && !last.letter.copy && last.letter.cut === l.cut && last.box === l.gradientBox && last.unit === l.unit && last.next === l.index) { last.str += l.ch; last.next += l.ch.length; last.w = l.x + l.w - last.x; return; }
    if (blank) return;
    runs.push({ str: l.ch, x: l.x, y: l.y, w: l.w, style: l.style, line: l.line, unit: l.unit, next: l.index + l.ch.length, box: l.gradientBox, letter: l });
  });
  // The pieces the entry moves turn and grow about the middle of the whole piece, not of each run in it.
  const pieces = new Map();
  if (set.states && !set.curve) set.letters.forEach((l) => { if (l.unit < 0) return; const p = pieces.get(l.unit); if (p) p.to = l.x + l.w; else pieces.set(l.unit, { from: l.x, to: l.x + l.w }); });
  const paintRun = (run, half = 0) => {
    const st = set.states && run.unit >= 0 ? set.states[run.unit] : null;
    if (st && (!(st.alpha > 0.001) || !(st.scale > 0.001))) return;
    const { size, font } = run.style;
    const l = run.letter;
    const piece = pieces.get(run.unit);
    const cx = set.curve ? 0 : piece ? (piece.from + piece.to) / 2 : run.x + run.w / 2;
    const middleY = -set.size * 0.35;
    const { mv, cut } = l;
    if (mv && (!(mv.alpha > 0.001) || !(mv.sx > 0.002))) return;
    ctx.save();
    // One half of a sliced word: only what is on its side of the cut, slipped along it.
    const clipHalf = (y0, x0 = 0, x1 = 0) => {
      const lean = set.curve ? 0 : (x1 - x0) * 0.06; const far = set.size * 4;
      ctx.translate(half * cut.open, half * cut.open * 0.3);
      ctx.beginPath(); ctx.moveTo(x0 - far, y0 + lean); ctx.lineTo(x0, y0 + lean); ctx.lineTo(x1, y0 - lean); ctx.lineTo(x1 + far, y0 - lean); ctx.lineTo(x1 + far, y0 + half * far); ctx.lineTo(x0 - far, y0 + half * far); ctx.closePath(); ctx.clip();
    };
    if (half && !set.curve) clipHalf(run.y - cut.size * 0.35, cut.x0, cut.x1);
    setCanvasFont(ctx, font);
    ctx.globalAlpha = alpha * (mv ? mv.alpha : 1) * (st ? Math.min(1, st.alpha) : 1);
    if (st && st.blur > 0.001) ctx.filter = `${filter} blur(${(st.blur * set.size * onScreen).toFixed(2)}px)`.trim();
    if (set.curve) { ctx.translate(l.rx, l.ry); ctx.rotate(l.turn); if (half) clipHalf(-cut.size * 0.35); } else ctx.translate(cx, run.y);
    ctx.translate((st?.dx || 0) * set.size, middleY + (st?.dy || 0) * set.size);
    if (st?.rotation) ctx.rotate((st.rotation * Math.PI) / 180);
    if (st && st.scale !== 1) ctx.scale(st.scale, st.scale);
    let x = set.curve ? -run.w / 2 : run.x - cx;
    if (mv) { ctx.translate(x + run.w / 2 + mv.dx, mv.dy); if (mv.rot) ctx.rotate((mv.rot * Math.PI) / 180); if (mv.sx !== 1 || mv.sy !== 1) ctx.scale(mv.sx, mv.sy); x = -run.w / 2; }
    const y = -middleY;
    const tint = set.tint && st ? 1 - Math.max(0, Math.min(1, st.q ?? 1)) : 0;
    const paint = (c) => (tint > 0 && /^#[0-9a-f]{6}$/i.test(c) ? mixColours(c, set.tint, tint) : c);
    const g = mv?.color ? null : run.style.gradient;
    if (g) { const b = run.box; ctx.fillStyle = gradientFor(ctx, { ...g, colors: g.colors.map(paint) }, { x: b.x - run.x + x, y: b.y - run.y + y, w: b.w, h: b.h }); }
    else ctx.fillStyle = paint(mv?.color || run.style.color);
    // Its blur reaches only so far (not with an effect of the whole part on top, which may reach further).
    if (st && st.blur > 0.001 && !filter) softClip(ctx, x, y, run.w, Math.max(size, set.size), st.blur * set.size * onScreen, outline ? text.strokeWidth : 0);
    if (outline) { ctx.lineWidth = text.strokeWidth; ctx.strokeStyle = text.stroke; ctx.lineJoin = 'round'; ctx.strokeText(run.str, x, y); }
    ctx.fillText(run.str, x, y);
    ctx.restore();
  };
  runs.forEach((run) => { if (run.letter.cut?.open > 0.01) { paintRun(run, -1); paintRun(run, 1); } else paintRun(run); });
  // The blade itself, thin, going through.
  set.cuts.forEach((c) => {
    if (!c.blade) return;
    const over = c.size * 0.35; const from = c.x0 - over; const long = c.x1 - c.x0 + over * 2;
    const lean = (x) => ((c.x0 + c.x1) / 2 - x) * 0.12; const mid = c.y - c.size * 0.35;
    const steps = set.curve ? 24 : 1;
    const pts = Array.from({ length: steps + 1 }, (_, i) => { const x = from + long * (c.blade[0] + ((c.blade[1] - c.blade[0]) * i) / steps); return set.curve ? set.curve(x, mid) : { x, y: mid + lean(x) }; }).filter(Boolean);
    if (pts.length < 2) return;
    ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.lineWidth = Math.max(1, c.size * 0.055); ctx.strokeStyle = c.color || c.letters[0].style.color; ctx.lineCap = 'round'; ctx.stroke();
  });
}

/** A soft piece of text blurs only what it can reach (shared/blurClip.js). */
function softClip(ctx, x, baseline, w, size, blurPx, line) {
  clipForBlur(ctx, { x, y: baseline - size, w, h: size }, blurPx, { room: size + line, shadowPx: shadowReach(ctx.shadowBlur, ctx.shadowOffsetX, ctx.shadowOffsetY) });
}

/** Where the character at `index` of the content starts: { x, y, line }. */
function placeOf(ctx, layout, index) {
  let line = layout.lines[0];
  for (const ln of layout.lines) if (index >= ln.start) line = ln;
  const before = line.text.slice(0, index - line.start);
  return { x: line.left + ctx.measureText(before).width + [...before].length * layout.track, y: line.y, line };
}

/** A run of text from its left edge, letter by letter when it is spaced out. */
function drawRun(ctx, str, x, y, track, outline) {
  if (!track) {
    if (outline) ctx.strokeText(str, x, y);
    ctx.fillText(str, x, y);
    return;
  }
  // Each letter where the font sets it (what comes before it is measured whole, so a "T"
  // still tucks over a "w"), plus the spacing: words keep the gap between them (V2.9.91).
  let before = ''; let i = 0;
  for (const ch of str) {
    const at = x + ctx.measureText(before + ch).width - ctx.measureText(ch).width + i++ * track;
    if (outline) ctx.strokeText(ch, at, y);
    ctx.fillText(ch, at, y);
    before += ch;
  }
}

/**
 * The pieces of the text, each where it sits in the whole (what comes before
 * it is measured, so spacing matches the text drawn whole), moved, turned,
 * grown and faded about its own middle.
 */
function drawPieces(ctx, layout, units, states, size, outline) {
  const align = ctx.textAlign;
  const middleY = -size * 0.35;
  const alpha = ctx.globalAlpha;
  const filter = ctx.filter && ctx.filter !== 'none' ? ctx.filter : '';
  const m = ctx.getTransform ? ctx.getTransform() : null;
  const onScreen = m ? Math.hypot(m.a, m.b) : 1;
  ctx.textAlign = 'left';
  units.forEach((u, i) => {
    const s = states[i];
    if (!(s.alpha > 0.001) || !(s.scale > 0.001)) return;
    const { x, y } = placeOf(ctx, layout, u.index);
    const w = ctx.measureText(u.text).width + Math.max(0, [...u.text].length - 1) * layout.track;
    ctx.save();
    ctx.globalAlpha = alpha * Math.min(1, s.alpha);
    if (s.blur > 0.001) ctx.filter = `${filter} blur(${(s.blur * size * onScreen).toFixed(2)}px)`.trim();
    ctx.translate(x + w / 2 + s.dx * size, y + middleY + s.dy * size);
    if (s.rotation) ctx.rotate((s.rotation * Math.PI) / 180);
    if (s.scale !== 1) ctx.scale(s.scale, s.scale);
    if (s.blur > 0.001 && !filter) softClip(ctx, -w / 2, -middleY, w, size, s.blur * size * onScreen, outline ? ctx.lineWidth : 0);
    drawRun(ctx, u.text, -w / 2, -middleY, layout.track, outline);
    ctx.restore();
  });
  ctx.textAlign = align;
}

/** A 3D thing as it stands at its moment: { layout, pose, box }, or null until its letters are in. */
function solidShown(r, sources) {
  if (r.shown === undefined) {
    const layout = solidLayout(r.solid, sources);
    const pose = layout && solidPose(r.solid, r.solidAt.t, r.solidAt.life, layout.pieces.length);
    r.shown = layout ? { layout, pose, box: layout.pieces.length ? solidBox(r.solid, layout, pose) : null } : null;
  }
  return r.shown;
}

/** Its picture, drawn by the device (preview) or sent with the export, laid on its middle. */
function drawSolid(ctx, r, sources) {
  const m = ctx.getTransform(); const shown = solidShown(r, sources);
  if (shown && !shown.box) return;
  const made = sources.solid?.({ id: r.node.id, solid: r.solid, at: r.solidAt, ...shown, scale: Math.max(Math.hypot(m.a, m.b), Math.hypot(m.c, m.d)) });
  if (made?.image) ctx.drawImage(made.image, made.sx || 0, made.sy || 0, made.sw || made.image.width, made.sh || made.image.height, -made.w / 2, -made.h / 2, made.w, made.h);
}

function drawMedia(ctx, media, time, sources) {
  const src = sources.media?.(media.source, time);
  if (!src) return;
  const w = media.w || src.width; const h = media.h || src.height;
  // A picture of another shape than its box is cropped to it (its overflow used to show).
  const crop = media.fit !== 'contain' && media.fit !== 'stretch' && Math.abs((src.width / Math.max(1, src.height)) / (w / Math.max(1, h)) - 1) > 0.02;
  if (crop) { ctx.save(); ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w, h); ctx.clip(); }
  drawCover(ctx, src, -w / 2, -h / 2, w, h, media.fit, media.align);
  if (crop) ctx.restore();
}

/** A picture or video frame into a box: 'cover' fills it (cropping), 'contain' fits inside, 'stretch' fills exactly. */
function drawCover(ctx, src, x, y, w, h, fit = 'cover', align = 'middle') {
  const sw = src.width || 1; const sh = src.height || 1;
  if (fit === 'stretch') { ctx.drawImage(src.image, x, y, w, h); return; }
  const k = fit === 'contain' ? Math.min(w / sw, h / sh) : Math.max(w / sw, h / sh);
  const dw = sw * k; const dh = sh * k;
  ctx.drawImage(src.image, x + (w - dw) / 2, y + (h - dh) * (align === 'bottom' ? 1 : 0.5), dw, dh);
}

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
