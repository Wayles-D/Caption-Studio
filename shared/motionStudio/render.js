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
 *
 * The scene is authored in its own pixel size (scene.width × scene.height)
 * and fitted onto the canvas, so it looks the same at any resolution.
 */
import { evaluateScene, pathLength } from './scene.js';
import { boundsOfD } from './paths.js';

/** Draws `scene` at scene time `time` onto `ctx` (a width × height canvas). */
export function drawMotionScene(ctx, scene, { width, height, time, sources = {} }) {
  if (!scene?.nodes?.length) return;
  const { resolved, roots } = evaluateScene(scene, time, sources);
  const k = Math.min(width / scene.width, height / scene.height);
  const base = [k, 0, 0, k, (width - scene.width * k) / 2, (height - scene.height * k) / 2];
  ctx.save();
  roots.forEach((id) => drawNode(ctx, resolved, id, base, time, sources));
  ctx.restore();
}

function setMatrix(ctx, base, m) {
  ctx.setTransform(
    base[0] * m[0] + base[2] * m[1], base[1] * m[0] + base[3] * m[1],
    base[0] * m[2] + base[2] * m[3], base[1] * m[2] + base[3] * m[3],
    base[0] * m[4] + base[2] * m[5] + base[4], base[1] * m[4] + base[3] * m[5] + base[5]
  );
}

function drawNode(ctx, resolved, id, base, time, sources) {
  const r = resolved.get(id);
  if (!r) return;
  const drawsChildren = r.visible || r.helperParent;
  if (!drawsChildren) return;
  ctx.save();
  // A track matte: this node (and its children) only inside another node's shape.
  if (r.node.matte) {
    const m = resolved.get(r.node.matte);
    if (!m?.d) { ctx.restore(); return; }
    setMatrix(ctx, base, m.world);
    ctx.clip(new Path2D(m.d));
  }
  if (r.visible && r.opacity > 0) {
    setMatrix(ctx, base, r.world);
    ctx.globalAlpha = r.opacity;
    if (r.node.kind === 'shape' && r.d) drawShape(ctx, r, time, sources);
    else if (r.node.kind === 'text' && r.text) drawText(ctx, r.text);
    else if (r.node.kind === 'media' && r.media) drawMedia(ctx, r.media, time, sources);
    ctx.globalAlpha = 1;
  }
  // A mask: its children are seen only inside its shape.
  if (r.node.mask && r.d) {
    setMatrix(ctx, base, r.world);
    ctx.clip(new Path2D(r.d));
  }
  r.children.forEach((child) => drawNode(ctx, resolved, child, base, time, sources));
  ctx.restore();
}

function drawShape(ctx, r, time, sources) {
  const path = new Path2D(r.d);
  const { fill, stroke } = r;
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
  if (stroke && stroke.width > 0 && stroke.color && stroke.color !== 'none') {
    const start = clamp01(Math.min(stroke.trimStart ?? 0, stroke.trimEnd ?? 1));
    const end = clamp01(Math.max(stroke.trimStart ?? 0, stroke.trimEnd ?? 1));
    if (end - start <= 0.0005) return;
    ctx.lineWidth = stroke.width;
    ctx.strokeStyle = stroke.color;
    ctx.lineCap = stroke.cap || 'round';
    ctx.lineJoin = 'round';
    // Trim paths: only the stretch [start, end] of its length is drawn (offset slides it).
    if (start > 0 || end < 1) {
      const length = pathLength(r.d);
      const offset = ((stroke.trimOffset || 0) % 1) * length;
      ctx.setLineDash([(end - start) * length, length * 2]);
      ctx.lineDashOffset = -(start * length + offset);
    }
    ctx.stroke(path);
    ctx.setLineDash([]);
  }
}

function gradientFor(ctx, g, b) {
  const colors = Array.isArray(g.colors) && g.colors.length ? g.colors : ['#FFFFFF', '#000000'];
  let grad;
  if (g.type === 'radial') {
    const cx = b.x + b.w * (g.cx ?? 0.5); const cy = b.y + b.h * (g.cy ?? 0.5);
    grad = ctx.createRadialGradient(cx, cy, 0, b.x + b.w / 2, b.y + b.h / 2, Math.max(b.w, b.h) * (g.radius ?? 0.6));
  } else {
    const a = ((g.angle ?? 90) * Math.PI) / 180;
    const cx = b.x + b.w / 2; const cy = b.y + b.h / 2;
    const reach = (Math.abs(Math.cos(a)) * b.w + Math.abs(Math.sin(a)) * b.h) / 2;
    grad = ctx.createLinearGradient(cx - Math.cos(a) * reach, cy - Math.sin(a) * reach, cx + Math.cos(a) * reach, cy + Math.sin(a) * reach);
  }
  colors.forEach((c, i) => grad.addColorStop(colors.length === 1 ? 0 : i / (colors.length - 1), c));
  return grad;
}

function drawText(ctx, text) {
  if (!text.content) return;
  ctx.font = `${text.weight || 700} ${Math.max(1, text.size || 64)}px "${text.font || 'Poppins'}", "Poppins", sans-serif`;
  ctx.textAlign = text.align || 'center';
  ctx.textBaseline = 'alphabetic';
  if (text.stroke && text.strokeWidth > 0) {
    ctx.lineWidth = text.strokeWidth; ctx.strokeStyle = text.stroke; ctx.lineJoin = 'round';
    ctx.strokeText(String(text.content), 0, 0);
  }
  ctx.fillStyle = text.color || '#FFFFFF';
  ctx.fillText(String(text.content), 0, 0);
}

function drawMedia(ctx, media, time, sources) {
  const src = sources.media?.(media.source, time);
  if (!src) return;
  const w = media.w || src.width; const h = media.h || src.height;
  drawCover(ctx, src, -w / 2, -h / 2, w, h, media.fit);
}

/** A picture or video frame into a box: 'cover' fills it (cropping), 'contain' fits inside, 'stretch' fills exactly. */
function drawCover(ctx, src, x, y, w, h, fit = 'cover') {
  const sw = src.width || 1; const sh = src.height || 1;
  if (fit === 'stretch') { ctx.drawImage(src.image, x, y, w, h); return; }
  const k = fit === 'contain' ? Math.min(w / sw, h / sh) : Math.max(w / sw, h / sh);
  const dw = sw * k; const dh = sh * k;
  ctx.drawImage(src.image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
