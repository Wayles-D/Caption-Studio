/**
 * SCENES (V2.9.20, pro edits phase 1) — the cinematic card grown into a
 * scene: a full-frame background that is a colour, a gradient or a picture
 * (slowly pushing in, pulling out or panning), and a transition in and out
 * over the talking head — slide, colour wipe, zoom, blur, glitch.
 *
 * The same maths for the preview and the export: both paint a scene's
 * background with paintSceneBackground, and when a transition is running they
 * draw the whole card (background + text) onto its own canvas first, then lay
 * it over the frame with drawSceneTransition. The video under the card shows
 * wherever the card has not arrived yet, in both, because the card's layer is
 * transparent there.
 *
 * Stored on the interlude element (shared/textElement.js):
 *   background  { type: 'color', color }
 *               { type: 'gradient', colors: [top, bottom], angle }
 *               { type: 'picture', assetId, color, move, dim }
 *               { type: 'clip', assetId, color, duration, dim }   a b-roll video, looping
 *               { type: 'speaker', blur, dim }                    the talking head itself, blurred
 *
 * A clip or the speaker is a moving picture: the caller hands over the frame
 * to draw through getVideoFrame — the editor a playing <video>, the exporter
 * the frame ffmpeg pulled for that instant (backend/utils/sceneFrames.js).
 *   transition  { in: { type, duration }, out: { type, duration }, color }
 */
import { drawJoinWarp, joinLook, normalizeWarp } from './smoothJoin.js';
import { applyEasing } from './motion/easing.js';
import { traceVideoQuad, videoTransformFor } from './objects/subject.js';
import { videoToComposition } from './objects/coordinates.js';
import { layoutsOf, layoutMotionSpans, normalizeLayout, paintLayout } from './layout.js';

export const SCENE_BACKGROUND_TYPES = [
  { id: 'color', label: 'Colour' },
  { id: 'gradient', label: 'Gradient' },
  { id: 'picture', label: 'Picture' },
  { id: 'clip', label: 'Video clip' },
  { id: 'speaker', label: 'You, blurred' }
];

export const SCENE_PICTURE_MOVES = [
  { id: 'none', label: 'Still', description: 'The picture holds still.' },
  { id: 'push-in', label: 'Push in', description: 'Slowly moves closer.' },
  { id: 'pull-out', label: 'Pull out', description: 'Slowly moves away.' },
  { id: 'pan', label: 'Pan', description: 'Slowly drifts sideways.' }
];

export const SCENE_TRANSITIONS = [
  { id: 'cut', label: 'Cut', description: 'Straight in, no movement.' },
  { id: 'fade', label: 'Fade', description: 'The scene fades in over the video.' },
  { id: 'slide-up', label: 'Slide up', description: 'The scene rises over the video from below.' },
  { id: 'slide-down', label: 'Slide down', description: 'The scene drops over the video from above.' },
  { id: 'slide-left', label: 'Slide left', description: 'The scene comes in from the right.' },
  { id: 'slide-right', label: 'Slide right', description: 'The scene comes in from the left.' },
  { id: 'push-up', label: 'Push up', description: 'The scene rises in and pushes your video up and away.' },
  { id: 'push-down', label: 'Push down', description: 'The scene drops in and pushes your video down and away.' },
  { id: 'push-left', label: 'Push left', description: 'The scene comes in from the right and pushes your video out.' },
  { id: 'push-right', label: 'Push right', description: 'The scene comes in from the left and pushes your video out.' },
  { id: 'wipe', label: 'Colour wipe', description: 'A wave of colour sweeps up and leaves the scene behind it.' },
  { id: 'zoom', label: 'Zoom', description: 'The scene grows into the frame as it fades in.' },
  { id: 'blur', label: 'Blur', description: 'The scene fades in out of a blur.' },
  { id: 'glitch', label: 'Glitch', description: 'The scene tears in with a torn, doubled flicker.' },
  { id: 'shards', label: 'Shards', description: 'The scene flies in as torn pieces that lock into place.' },
  { id: 'peel', label: 'Page peel', description: 'The scene unrolls over the video like a page laid down, and peels off the same way.' }
];

// 'smooth' is a cut's own (shared/smoothJoin.js), never offered for a scene.
const TRANSITION_IDS = new Set([...SCENE_TRANSITIONS.map((t) => t.id), 'smooth']);
const MOVE_IDS = new Set(SCENE_PICTURE_MOVES.map((m) => m.id));
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_COLOR = '#FFFFFF';
// Light, so a new card's dark words (INTERLUDE_DEFAULT_STYLE) read on it.
const DEFAULT_GRADIENT = ['#FFFFFF', '#DCD6FF'];
const DEFAULT_WIPE_COLOR = '#FFD400';
export const TRANSITION_DURATION = { min: 0.15, max: 1.5, default: 0.45 };

const finite = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const hex = (v, d) => (HEX_COLOR.test(v || '') ? v.toUpperCase() : d);

/** A scene's background made safe. Old cards (a bare colour record) come through unchanged. */
export function normalizeSceneBackground(raw) {
  const bg = raw && typeof raw === 'object' ? raw : {};
  if (bg.type === 'gradient') {
    const colors = Array.isArray(bg.colors) ? bg.colors : [];
    return {
      type: 'gradient',
      colors: [hex(colors[0], DEFAULT_GRADIENT[0]), hex(colors[1], DEFAULT_GRADIENT[1])],
      angle: ((finite(bg.angle, 180) % 360) + 360) % 360
    };
  }
  if (bg.type === 'picture' && typeof bg.assetId === 'string' && bg.assetId) {
    return {
      type: 'picture',
      assetId: bg.assetId,
      // Shown until the picture has loaded, and around it if it cannot be.
      color: hex(bg.color, '#000000'),
      move: MOVE_IDS.has(bg.move) ? bg.move : 'push-in',
      // How much the picture is darkened, 0–80 %, so text over it reads.
      dim: clamp(finite(bg.dim, 25), 0, 80)
    };
  }
  if (bg.type === 'clip' && typeof bg.assetId === 'string' && bg.assetId) {
    return {
      type: 'clip',
      assetId: bg.assetId,
      // Shown until the clip has loaded.
      color: hex(bg.color, '#000000'),
      // Its length, so it loops on time (measured by the server on upload).
      duration: Math.max(0, finite(bg.duration, 0)),
      dim: clamp(finite(bg.dim, 25), 0, 80)
    };
  }
  if (bg.type === 'speaker') {
    const src = bg.source && typeof bg.source === 'object' && Number.isFinite(Number(bg.source.from)) ? bg.source : null;
    return {
      type: 'speaker',
      // How soft, 0–100 (0 = sharp).
      blur: clamp(finite(bg.blur, 60), 0, 100),
      dim: clamp(finite(bg.dim, 30), 0, 80),
      // The outgoing shot of a transition at a cut (V2.9.35, shared/cutEffects.js):
      // the video at its OWN time — from `from` in the file at `speed` (0 = held),
      // never past `end` — drawn where the video sits, not over the whole frame.
      ...(src ? { source: { from: Math.max(0, Number(src.from)), speed: Math.max(0, finite(src.speed, 1)), end: Number.isFinite(Number(src.end)) ? Number(src.end) : Infinity } } : {})
    };
  }
  return { type: 'color', color: hex(bg.color, DEFAULT_COLOR) };
}

/** Where in the file a speaker background with its own source is, `sceneTime` seconds in (null: it follows the edit). */
export function speakerSourceTime(background, sceneTime) {
  const src = background?.source;
  if (!src || !Number.isFinite(Number(src.from))) return null;
  const at = Number(src.from) + Math.max(0, sceneTime) * (Number(src.speed) || 0);
  return Math.max(0, Math.min(at, Number.isFinite(Number(src.end)) ? Number(src.end) : at));
}

/** Whether a background moves on its own for the scene's whole span (a clip, the speaker, a moving picture). */
export function isMovingSceneBackground(background) {
  const bg = normalizeSceneBackground(background);
  return bg.type === 'clip' || bg.type === 'speaker' || (bg.type === 'picture' && bg.move !== 'none');
}

/** Where in a clip the scene is at `sceneTime` seconds in: it loops when the scene outlasts it. */
export function clipTimeAt(background, sceneTime) {
  const d = Number(background?.duration) || 0;
  const t = Math.max(0, sceneTime);
  return d > 0.05 ? t % d : t;
}

/** One side of a transition made safe. */
function normalizeSide(raw) {
  const side = raw && typeof raw === 'object' ? raw : {};
  return {
    type: TRANSITION_IDS.has(side.type) ? side.type : 'cut',
    duration: clamp(finite(side.duration, TRANSITION_DURATION.default), TRANSITION_DURATION.min, TRANSITION_DURATION.max)
  };
}

/** A scene's transitions made safe: Cut both ways when absent. */
export function normalizeSceneTransition(raw) {
  const t = raw && typeof raw === 'object' ? raw : {};
  return { in: normalizeSide(t.in), out: normalizeSide(t.out), color: hex(t.color, DEFAULT_WIPE_COLOR) };
}

/**
 * How long each side really runs: within the scene, and when both sides move
 * and would overlap, never more than half of it each.
 */
function sideWindows(element) {
  const tr = normalizeSceneTransition(element?.transition);
  const span = Math.max(0, Number(element?.end) - Number(element?.start));
  let inDur = tr.in.type === 'cut' ? 0 : Math.min(tr.in.duration, span);
  let outDur = tr.out.type === 'cut' ? 0 : Math.min(tr.out.duration, span);
  if (inDur + outDur > span) {
    inDur = Math.min(inDur, span / 2);
    outDur = Math.min(outDur, span / 2);
  }
  return { tr, inDur, outDur };
}

/**
 * The transition running at `time`, or null when the scene is simply on
 * screen. `shown` is how much of the scene is there: 0 gone → 1 all of it.
 */
export function sceneTransitionAt(element, time) {
  // A layout (shared/layout.js) moves in and out in its own way.
  if (element?.layout) return null;
  if (!element || element.kind !== 'interlude' || !Number.isFinite(time)) return null;
  const { tr, inDur, outDur } = sideWindows(element);
  const start = Number(element.start);
  const end = Number(element.end);
  if (inDur > 0 && time >= start && time < start + inDur) {
    const raw = (time - start) / inDur;
    return { phase: 'in', type: tr.in.type, raw, shown: applyEasing(raw, 'ease-out'), color: tr.color };
  }
  if (outDur > 0 && time > end - outDur && time <= end) {
    const raw = (end - time) / outDur;
    return { phase: 'out', type: tr.out.type, raw, shown: applyEasing(raw, 'ease-out'), color: tr.color, ...(element.warp ? { warp: element.warp } : {}) };
  }
  return null;
}

/** Where a scene changes the picture over time — what the exporter samples densely. */
export function sceneMotionSpans(element) {
  if (!element || element.kind !== 'interlude') return [];
  const { inDur, outDur } = sideWindows(element);
  const start = Number(element.start);
  const end = Number(element.end);
  const spans = [];
  if (isMovingSceneBackground(element.background)) return [{ start, end }];
  if (element.layout) return layoutMotionSpans(element);
  if (inDur > 0) spans.push({ start, end: start + inDur });
  if (outDur > 0) spans.push({ start: end - outDur, end });
  return spans;
}

// Which way a push shoves the video, in frame widths/heights: the scene's
// own travel direction.
const PUSH_DIRECTIONS = {
  'push-up': [0, -1],
  'push-down': [0, 1],
  'push-left': [-1, 0],
  'push-right': [1, 0]
};

/** Only what a push needs from a scene — what rides on the video transform. */
const pushRecord = (el) => ({ kind: 'interlude', start: Number(el.start), end: Number(el.end), transition: el.transition });

/**
 * The scenes in `elements` that push the video, slimmed down — attached to the
 * video transform as `scenePushes` (withScenePushes), so the one resolver the
 * preview and the export both call moves the video too.
 */
export function scenePushesOf(elements) {
  return (elements || [])
    .filter((el) => el?.kind === 'interlude' && el.enabled !== false && !el.layout)
    .filter((el) => {
      const tr = normalizeSceneTransition(el.transition);
      return PUSH_DIRECTIONS[tr.in.type] || PUSH_DIRECTIONS[tr.out.type];
    })
    .map(pushRecord);
}

/**
 * How far the scenes push the video at `time`, in % of the frame: it leaves
 * as the scene arrives, in the scene's own direction, and comes back the same
 * way it went as the scene leaves. Between the two the opaque scene covers it.
 */
export function scenePushOffsetAt(pushes, time) {
  let xPct = 0;
  let yPct = 0;
  (pushes || []).forEach((el) => {
    const state = sceneTransitionAt(el, time);
    const dir = state && PUSH_DIRECTIONS[state.type];
    if (!dir) return;
    xPct += dir[0] * state.shown * 100;
    yPct += dir[1] * state.shown * 100;
  });
  return { xPct, yPct };
}

/** The windows where pushes move the video — what the exporter samples densely. */
export function scenePushSpans(pushes) {
  const spans = [];
  (pushes || []).forEach((el) => {
    const { tr, inDur, outDur } = sideWindows(el);
    if (inDur > 0 && PUSH_DIRECTIONS[tr.in.type]) spans.push({ start: el.start, end: el.start + inDur });
    if (outDur > 0 && PUSH_DIRECTIONS[tr.out.type]) spans.push({ start: el.end - outDur, end: el.end });
  });
  return spans;
}

/**
 * The video transform the frame is really drawn with: the person's own, plus
 * the pushes of these scenes and the places their layouts put it in
 * (shared/layout.js). Unchanged (the same object) when there are neither.
 */
export function withScenePushes(videoTransform, elements) {
  const pushes = scenePushesOf(elements);
  const layouts = layoutsOf(elements);
  if (!pushes.length && !layouts.length) return videoTransform;
  return { ...(videoTransform || {}), ...(pushes.length ? { scenePushes: pushes } : {}), ...(layouts.length ? { layouts } : {}) };
}

/** The picture's slow move at `p` (0 → 1 across the scene): its scale and drift. */
function pictureMove(move, p) {
  const e = applyEasing(clamp(p, 0, 1), 'ease-in-out');
  if (move === 'push-in') return { scale: 1 + 0.12 * e, dx: 0 };
  if (move === 'pull-out') return { scale: 1.12 - 0.12 * e, dx: 0 };
  if (move === 'pan') return { scale: 1.12, dx: (e - 0.5) * 0.1 };
  return { scale: 1, dx: 0 };
}

/**
 * Fills the WHOLE frame with a scene's background. `getPicture(assetId)` is
 * the decoded picture or null (not loaded yet: the scene's own colour shows);
 * `progress` is how far through the scene this frame is, 0 → 1.
 */
export function paintSceneBackground(ctx, background, canvasWidth, canvasHeight, { getPicture = null, getVideoFrame = null, progress = 0, sceneTime = 0, createOffscreenCanvas = null, videoPlacement = null, videoCornerRadius = 0 } = {}) {
  const bg = normalizeSceneBackground(background);
  if (bg.type === 'speaker' && bg.source) {
    paintOutgoingShot(ctx, bg, canvasWidth, canvasHeight, { getVideoFrame, sceneTime, videoPlacement, videoCornerRadius });
    return;
  }
  ctx.save();
  ctx.globalAlpha = 1;
  if (bg.type === 'gradient') {
    const rad = (bg.angle * Math.PI) / 180;
    // The CSS convention: 180° runs top → bottom; the line spans the frame's diagonal reach.
    const half = (Math.abs(canvasWidth * Math.sin(rad)) + Math.abs(canvasHeight * Math.cos(rad))) / 2;
    const cx = canvasWidth / 2;
    const cy = canvasHeight / 2;
    const dx = Math.sin(rad) * half;
    const dy = -Math.cos(rad) * half;
    const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    g.addColorStop(0, bg.colors[0]);
    g.addColorStop(1, bg.colors[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  } else if (bg.type === 'picture' || bg.type === 'clip' || bg.type === 'speaker') {
    ctx.fillStyle = bg.type === 'speaker' ? '#000000' : bg.color;
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
    const pic = bg.type === 'picture'
      ? (getPicture ? getPicture(bg.assetId) : null)
      : (getVideoFrame ? getVideoFrame(bg, bg.type === 'clip' ? clipTimeAt(bg, sceneTime) : null) : null);
    const pw = pic?.videoWidth || pic?.naturalWidth || pic?.width;
    const ph = pic?.videoHeight || pic?.naturalHeight || pic?.height;
    if (pw && ph) {
      if (bg.type === 'speaker') {
        drawBlurredCover(ctx, pic, pw, ph, canvasWidth, canvasHeight, bg.blur, createOffscreenCanvas);
      } else {
        // Cover the frame, then a picture's slow move on top.
        const { scale, dx } = bg.type === 'picture' ? pictureMove(bg.move, progress) : { scale: 1, dx: 0 };
        const cover = Math.max(canvasWidth / pw, canvasHeight / ph) * scale;
        const w = pw * cover;
        const h = ph * cover;
        ctx.drawImage(pic, (canvasWidth - w) / 2 + dx * canvasWidth, (canvasHeight - h) / 2, w, h);
      }
      if (bg.dim > 0) {
        ctx.fillStyle = `rgba(0,0,0,${(bg.dim / 100).toFixed(3)})`;
        ctx.fillRect(0, 0, canvasWidth, canvasHeight);
      }
    }
  } else {
    ctx.fillStyle = bg.color;
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  }
  ctx.restore();
}

/**
 * The outgoing shot of a transition at a cut: the video's frame at its own
 * source time, drawn exactly where the video sits on the canvas (its box,
 * scale, turn, place and rounded corners: `videoPlacement`, the shape
 * shared/objects/coordinates.js describes) so it lines up with the incoming
 * shot under it — and nothing around it, so the canvas background shows as it
 * does. Without a placement (a card's thumbnail) it covers the frame.
 */
function paintOutgoingShot(ctx, bg, canvasWidth, canvasHeight, { getVideoFrame, sceneTime, videoPlacement, videoCornerRadius }) {
  const frame = getVideoFrame ? getVideoFrame(bg, speakerSourceTime(bg, sceneTime)) : null;
  const pw = frame?.videoWidth || frame?.naturalWidth || frame?.width;
  const ph = frame?.videoHeight || frame?.naturalHeight || frame?.height;
  if (!pw || !ph) return;
  ctx.save();
  if (videoPlacement) {
    const opacity = Number(videoPlacement.transform?.opacity);
    if (Number.isFinite(opacity)) ctx.globalAlpha = Math.max(0, Math.min(1, opacity / 100));
    traceVideoQuad(ctx, videoPlacement, canvasWidth, canvasHeight, videoCornerRadius);
    ctx.clip();
    ctx.setTransform(...videoTransformFor(videoPlacement, canvasWidth, canvasHeight));
    ctx.drawImage(frame, 0, 0, 1, 1);
  } else {
    const cover = Math.max(canvasWidth / pw, canvasHeight / ph);
    ctx.drawImage(frame, (canvasWidth - pw * cover) / 2, (canvasHeight - ph * cover) / 2, pw * cover, ph * cover);
  }
  ctx.restore();
}

/**
 * A soft, blurred copy of `src` covering the frame. Blurred by drawing it
 * small and scaling it back up in steps — not ctx.filter, which older iPhones
 * lack — so the editor and the exporter blur it the same way. `amount` 0–100.
 */
function drawBlurredCover(ctx, src, pw, ph, w, h, amount, createOffscreenCanvas) {
  const factor = 1 + Math.round((amount / 100) * 31); // 1 (sharp) … 32
  // Blurred, slightly zoomed so the soft edges stay outside the frame; sharp,
  // exactly the video's own framing (a glitch at a cut draws it so).
  const cover = Math.max(w / pw, h / ph) * (factor > 1 ? 1.08 : 1);
  const dw = pw * cover;
  const dh = ph * cover;
  const x = (w - dw) / 2;
  const y = (h - dh) / 2;
  if (factor <= 1 || !createOffscreenCanvas) {
    ctx.drawImage(src, x, y, dw, dh);
    return;
  }
  // Down by halves (each step averages 2x2 pixels, so a moving picture does
  // not shimmer) to about 1/factor of the frame, then back up doubling at each
  // step, so the result is soft, not blocky.
  const step = (from, fw, fh) => {
    const c = createOffscreenCanvas(fw, fh);
    const cctx = c.getContext('2d');
    cctx.imageSmoothingEnabled = true;
    if (from === src) cctx.drawImage(src, (x * fw) / w, (y * fh) / h, (dw * fw) / w, (dh * fh) / h);
    else cctx.drawImage(from, 0, 0, fw, fh);
    return c;
  };
  let w0 = Math.max(2, Math.round(w / 2));
  let h0 = Math.max(2, Math.round(h / 2));
  let layer = step(src, w0, h0);
  while (w0 / 2 >= w / factor && w0 > 2 && h0 > 2) {
    w0 = Math.max(2, Math.round(w0 / 2));
    h0 = Math.max(2, Math.round(h0 / 2));
    layer = step(layer, w0, h0);
  }
  // The last bit (under a halving) to the exact size, so the slider is smooth.
  const tw = Math.max(2, Math.round(w / factor));
  const th = Math.max(2, Math.round(h / factor));
  if (tw < w0) {
    w0 = tw;
    h0 = th;
    layer = step(layer, w0, h0);
  }
  while (w0 * 2 < w && h0 * 2 < h) {
    w0 *= 2;
    h0 *= 2;
    layer = step(layer, w0, h0);
  }
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(layer, 0, 0, w, h);
  ctx.restore();
}

/** A repeatable 0…1 number for a glitch's strip `i` at step `step` — the same in the preview and the file. */
function noise(i, step) {
  const x = Math.sin(i * 127.1 + step * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Lays a whole scene (already drawn onto `source`, a full-frame canvas) over
 * the frame part-way through its transition `state` (sceneTransitionAt).
 */
export function drawSceneTransition(ctx, source, state, canvasWidth, canvasHeight, createOffscreenCanvas = null) {
  const w = canvasWidth;
  const h = canvasHeight;
  const { type, shown } = state;
  const gone = 1 - shown;
  ctx.save();
  switch (type) {
    // A push draws the scene exactly like the slide; the video moving with it
    // is the video transform's part (scenePushOffsetAt).
    case 'slide-up': case 'push-up': ctx.drawImage(source, 0, gone * h); break;
    case 'slide-down': case 'push-down': ctx.drawImage(source, 0, -gone * h); break;
    case 'slide-left': case 'push-left': ctx.drawImage(source, gone * w, 0); break;
    case 'slide-right': case 'push-right': ctx.drawImage(source, -gone * w, 0); break;
    case 'fade': ctx.globalAlpha = shown; ctx.drawImage(source, 0, 0); break;
    // A cut made not to show: the last picture bent onto the next as it goes.
    case 'smooth': {
      const look = joinLook(1 - state.raw);
      const warp = normalizeWarp(state.warp);
      ctx.globalAlpha = look.shown;
      if (!warp || !createOffscreenCanvas || look.bend < 0.002) { ctx.drawImage(source, 0, 0); break; }
      const bent = createOffscreenCanvas(w, h);
      drawJoinWarp(bent.getContext('2d'), source, warp, look.bend, w, h);
      ctx.drawImage(bent, 0, 0);
      break;
    }
    case 'zoom': {
      const s = 0.75 + 0.25 * shown;
      ctx.globalAlpha = shown;
      ctx.drawImage(source, (w - w * s) / 2, (h - h * s) / 2, w * s, h * s);
      break;
    }
    case 'blur': {
      ctx.globalAlpha = shown;
      const px = gone * Math.max(w, h) * 0.04;
      if (px > 0.3) ctx.filter = `blur(${px.toFixed(2)}px)`;
      ctx.drawImage(source, 0, 0);
      break;
    }
    case 'wipe': {
      // A band of colour with a wavy front rises up the frame; the scene is
      // left behind it (below it as it comes in, above it as it goes out).
      const band = h * 0.28;
      const amp = h * 0.035;
      const front = h + band - (h + 2 * band) * shown;
      const edge = (x, y) => y + Math.sin((x / w) * Math.PI * 2 + shown * Math.PI * 2) * amp;
      const path = (y) => {
        ctx.beginPath();
        ctx.moveTo(0, h + band);
        for (let x = 0; x <= w; x += Math.max(4, w / 48)) ctx.lineTo(x, edge(x, y));
        ctx.lineTo(w, edge(w, y));
        ctx.lineTo(w, h + band);
        ctx.closePath();
      };
      // The band first, everything below its front; the scene over it from
      // one band lower — so the colour shows between the two wavy edges.
      ctx.save();
      path(front);
      ctx.fillStyle = state.color || DEFAULT_WIPE_COLOR;
      ctx.fill();
      ctx.restore();
      ctx.save();
      path(front + band);
      ctx.clip();
      ctx.drawImage(source, 0, 0);
      ctx.restore();
      break;
    }
    case 'glitch': {
      // Flickers in: torn horizontal strips that settle, doubled copies
      // pulling apart then together.
      // Runs on plain time, not eased: a glitch is jagged, not smooth.
      const step = Math.floor(state.raw * 14);
      const left = 1 - state.raw;
      const strips = 9;
      const stripH = h / strips;
      const split = left * w * 0.05;
      ctx.globalAlpha = state.raw < 0.3 ? (step % 2 ? 0.85 : 0.2) : 1;
      for (let i = 0; i < strips; i++) {
        const n = noise(i, step);
        const off = n > 0.4 ? (n - 0.7) * left * w * 0.6 : 0;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, i * stripH, w, stripH + 1);
        ctx.clip();
        if (split > 0.5) {
          ctx.save();
          ctx.globalAlpha *= 0.55;
          ctx.drawImage(source, off - split, 0);
          ctx.drawImage(source, off + split, 0);
          ctx.restore();
        }
        ctx.drawImage(source, off, 0);
        ctx.restore();
      }
      break;
    }
    case 'shards': drawShards(ctx, source, state.raw, w, h); break;
    case 'peel': drawPeel(ctx, source, state.shown, w, h); break;
    default: ctx.drawImage(source, 0, 0);
  }
  ctx.restore();
}

/**
 * A page peel: the scene is a sheet folded back from its bottom-right corner
 * along a diagonal line. The part still lying down shows the scene; the
 * folded flap (the mirror of the part lifted off) shows the paper's back,
 * with the scene faintly through it, shaded toward the fold and casting a
 * shadow on the page; behind the lifted part the video shows. `shown` 1 =
 * flat, 0 = peeled right off the frame.
 */
function drawPeel(ctx, source, shown, w, h) {
  if (shown >= 1) { ctx.drawImage(source, 0, 0); return; }
  if (shown <= 0) return;
  const diag = Math.hypot(w, h);
  // The fold travels from the bottom-right corner (cx, cy) toward the top
  // left along (dx, dy); `fold` = how far the page has been lifted.
  const dx = -w / diag; const dy = -h / diag;
  const cx = w; const cy = h;
  const fold = (1 - shown) * diag;
  // The fold line's middle and its direction along the line.
  const mx = cx + dx * fold; const my = cy + dy * fold;
  const nx = -dy; const ny = dx;
  const R = diag * 3;
  // Everything on the far side of the fold: where the page still lies.
  const keep = () => {
    ctx.beginPath();
    ctx.moveTo(mx + nx * R, my + ny * R);
    ctx.lineTo(mx - nx * R, my - ny * R);
    ctx.lineTo(mx - nx * R + dx * R, my - ny * R + dy * R);
    ctx.lineTo(mx + nx * R + dx * R, my + ny * R + dy * R);
    ctx.closePath();
  };
  // The page still lying down.
  ctx.save();
  keep();
  ctx.clip();
  ctx.drawImage(source, 0, 0);
  ctx.restore();
  // The flap: the lifted part mirrored across the fold line, over the page.
  const k = (cx * dx + cy * dy) + fold;
  const mirror = () => ctx.transform(1 - 2 * dx * dx, -2 * dx * dy, -2 * dx * dy, 1 - 2 * dy * dy, 2 * k * dx, 2 * k * dy);
  ctx.save();
  keep();
  ctx.clip();
  // Its shadow on the page first, then the paper's back.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = Math.max(6, diag * 0.025);
  mirror();
  ctx.fillStyle = '#ECEAE6';
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
  ctx.save();
  mirror();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  ctx.globalAlpha = 0.18;
  ctx.drawImage(source, 0, 0);
  ctx.restore();
  // Shading: darker at the fold, lighter toward the flap's edge, so it reads curled.
  const reach = Math.min(fold, diag - fold) + 1;
  const g = ctx.createLinearGradient(mx, my, mx + dx * reach, my + dy * reach);
  g.addColorStop(0, 'rgba(0,0,0,0.28)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.10)');
  g.addColorStop(1, 'rgba(0,0,0,0.06)');
  ctx.save();
  mirror();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.restore();
  ctx.clip();
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

const SHARD_COLS = 4;
const SHARD_ROWS = 6;

/**
 * The scene as torn triangular pieces: a jittered grid, each cell cut in two,
 * every piece flying in from its own direction with its own spin and delay,
 * then locking into place. Fixed by `noise`, so the same pieces every time.
 */
function drawShards(ctx, source, raw, w, h) {
  if (raw >= 1) { ctx.drawImage(source, 0, 0); return; }
  // Grid points; the inner ones jittered so the edges look torn.
  const pt = (c, r) => {
    const inner = c > 0 && c < SHARD_COLS && r > 0 && r < SHARD_ROWS;
    const jx = inner ? (noise(c * 17 + r, 1) - 0.5) * 0.6 : 0;
    const jy = inner ? (noise(c * 17 + r, 2) - 0.5) * 0.6 : 0;
    return [((c + jx) / SHARD_COLS) * w, ((r + jy) / SHARD_ROWS) * h];
  };
  const reach = Math.max(w, h);
  let k = 0;
  for (let r = 0; r < SHARD_ROWS; r++) {
    for (let c = 0; c < SHARD_COLS; c++) {
      const a = pt(c, r); const b = pt(c + 1, r); const d = pt(c, r + 1); const e = pt(c + 1, r + 1);
      // Alternate the diagonal so the pieces don't all lean one way.
      const tris = (c + r) % 2 ? [[a, b, e], [a, e, d]] : [[a, b, d], [b, e, d]];
      tris.forEach((tri) => {
        const i = k++;
        const delay = noise(i, 3) * 0.4;
        const p = applyEasing(clamp((raw - delay) / 0.6, 0, 1), 'ease-out');
        if (p <= 0) return;
        const left = 1 - p;
        const angle = noise(i, 4) * Math.PI * 2;
        const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3;
        const cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
        ctx.save();
        ctx.globalAlpha = Math.min(1, p * 2);
        ctx.translate(cx + Math.cos(angle) * reach * 0.6 * left, cy + Math.sin(angle) * reach * 0.6 * left);
        ctx.rotate((noise(i, 5) - 0.5) * 1.6 * left);
        ctx.translate(-cx, -cy);
        ctx.beginPath();
        ctx.moveTo(tri[0][0], tri[0][1]);
        ctx.lineTo(tri[1][0], tri[1][1]);
        ctx.lineTo(tri[2][0], tri[2][1]);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(source, 0, 0);
        ctx.restore();
      });
    }
  }
}

/**
 * A whole scene onto `ctx` at `time`: its background, then whatever
 * `drawContent(c)` draws over it (the card's text) — straight onto the frame,
 * or, while a transition runs, onto a canvas of its own first and then laid
 * over the frame part-way in or out. The one sequence the preview and the
 * exporter both call. Returns what drawContent returns (the text's box).
 */
export function paintScene(ctx, element, time, { canvasWidth, canvasHeight, getPicture = null, getVideoFrame = null, createOffscreenCanvas, videoPlacementAt = null, videoCornerRadius = 0, layouts = null }, drawContent) {
  const span = Number(element.end) - Number(element.start);
  const progress = span > 0 ? clamp((time - Number(element.start)) / span, 0, 1) : 0;
  const state = sceneTransitionAt(element, time);
  // getVideoFrame learns which scene it draws for (the exporter keeps frames per scene).
  const frameFor = getVideoFrame ? (bg, clipTime) => getVideoFrame(bg, clipTime, element, time) : null;
  // Where the video sits now: an outgoing shot (a transition at a cut) is drawn there.
  const videoPlacement = videoPlacementAt ? videoPlacementAt(time) : null;
  const bgOptions = { getPicture, getVideoFrame: frameFor, progress, sceneTime: time - Number(element.start), createOffscreenCanvas, videoPlacement, videoCornerRadius };
  if (normalizeLayout(element.layout)) {
    // Its background with a window left in it, where the video shows.
    const shown = paintLayout(ctx, element, layouts || layoutsOf([element]), time, { canvasWidth, canvasHeight, createOffscreenCanvas },
      (c, w, h) => paintSceneBackground(c, element.background, w, h, bgOptions));
    return shown ? drawContent(ctx) : null;
  }
  if (!state || !createOffscreenCanvas) {
    paintSceneBackground(ctx, element.background, canvasWidth, canvasHeight, bgOptions);
    return drawContent(ctx);
  }
  const off = createOffscreenCanvas(canvasWidth, canvasHeight);
  const octx = off.getContext('2d');
  paintSceneBackground(octx, element.background, canvasWidth, canvasHeight, bgOptions);
  const result = drawContent(octx);
  // An outgoing shot at a cut leaves inside the video's own box (a smaller,
  // turned or rounded video peels, slides or shatters within its frame, not
  // over the whole picture) — except a push, which moves it a whole frame,
  // as it moves the incoming video.
  const box = videoPlacement && normalizeSceneBackground(element.background).source && !PUSH_DIRECTIONS[state.type]
    ? placedBox(videoPlacement, canvasWidth, canvasHeight)
    : null;
  if (box) {
    const crop = createOffscreenCanvas(box.w, box.h);
    crop.getContext('2d').drawImage(off, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    ctx.save();
    traceVideoQuad(ctx, videoPlacement, canvasWidth, canvasHeight, videoCornerRadius);
    ctx.clip();
    ctx.translate(box.x, box.y);
    drawSceneTransition(ctx, crop, state, box.w, box.h, createOffscreenCanvas);
    ctx.restore();
    return result;
  }
  drawSceneTransition(ctx, off, state, canvasWidth, canvasHeight, createOffscreenCanvas);
  return result;
}

/** The video's placed box on the canvas (its upright bounds, kept on the canvas), whole pixels. */
function placedBox(placement, canvasWidth, canvasHeight) {
  const pts = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => videoToComposition({ x, y }, placement));
  const x0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.x)) * canvasWidth));
  const y0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.y)) * canvasHeight));
  const x1 = Math.min(canvasWidth, Math.ceil(Math.max(...pts.map((p) => p.x)) * canvasWidth));
  const y1 = Math.min(canvasHeight, Math.ceil(Math.max(...pts.map((p) => p.y)) * canvasHeight));
  return x1 - x0 >= 2 && y1 - y0 >= 2 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** Whether a background is light overall (dark words read on it) — a picture counts as dark. */
export function isLightSceneBackground(background) {
  const bg = normalizeSceneBackground(background);
  if (bg.type === 'picture' || bg.type === 'clip' || bg.type === 'speaker') return false;
  const colors = bg.type === 'gradient' ? bg.colors : [bg.color];
  const lum = (hexColor) => {
    const n = parseInt(hexColor.slice(1), 16);
    return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  };
  return colors.reduce((sum, c) => sum + lum(c), 0) / colors.length > 150;
}

/** Every clip a list of scenes plays: [assetId], once each. */
export function sceneClipAssets(elements) {
  return [...new Set((elements || [])
    .filter((el) => el?.kind === 'interlude' && el.enabled !== false)
    .map((el) => normalizeSceneBackground(el.background))
    .filter((bg) => bg.type === 'clip')
    .map((bg) => bg.assetId))];
}

/** Every picture a list of scenes needs decoded: [{ assetId }] (the exporter's loadImageSources shape). */
export function scenePictureAssets(elements) {
  return (elements || [])
    .filter((el) => el?.kind === 'interlude' && el.enabled !== false)
    .map((el) => normalizeSceneBackground(el.background))
    .filter((bg) => bg.type === 'picture')
    .map((bg) => ({ assetId: bg.assetId }));
}
