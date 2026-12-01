/**
 * Direct on-canvas manipulation for the VIDEO target — drag to move, corner
 * handles to scale, the rotate handle to rotate — the video-target
 * counterpart to canvasTransform.js's existing caption/word/keyword/group
 * gestures. A separate, self-contained overlay (own hit-area/box/handles —
 * see src/components/PreviewStage.jsx's `video-transform-*` elements, which
 * reuse the SAME `.caption-transform-*` CSS classes for a consistent look)
 * rather than retrofitting canvasTransform.js's own drag machinery, which is
 * deeply tied to phrase/word/group semantics the video doesn't have — one
 * object, no fan-out, no scope.
 *
 * Every gesture here writes through videoTransform.js's setVideoValue(s) —
 * the SAME canonical appState.videoTransform + auto-keying path the timeline
 * panel's numeric inputs already use, so direct manipulation and precision
 * editing are just two different ways to write the one canonical transform
 * state (never a separate visual-only/CSS-only transform).
 */
import {
  isVideoTargetSelected,
  deselectVideoTarget,
  getCurrentVideoValue,
  setVideoValue,
  setVideoValues,
  applyVideoTransformToElement
} from './videoTransform.js';
import { resolveVideoTransformAtTime } from '../../../shared/videoTransform.js';
import { appState, updateState } from '../state.js';
import { getCanvasContentRect } from '../utils/canvasGeometry.js';
import { getVideoBoxFraction } from './compositionView.js';
import { getTimelineTime } from '../timelineClock.js';

let overlayEl, boxEl, hitAreaEl, rotateHandleEl;
let drag = null; // { kind: 'move'|'resize'|'rotate', startClientX, startClientY, start*, moved }
let rafId = null;

const MOVE_CLICK_THRESHOLD_PX = 4;

// getCanvasContentRect() (see src/js/utils/canvasGeometry.js), NOT
// .phone-frame's own rect — its 4px CSS border is included in that rect,
// but resize/rotate need the actual content surface's true center.
function getPhoneFrameRect() {
  return getCanvasContentRect();
}

/** Called once per render tick (see preview.js) — shows/hides the overlay and keeps the box's CSS transform in sync with the video's own, so the selection box always visually wraps the video exactly, at whatever time the playhead is at. */
export function updateVideoTransformOverlay(currentTime) {
  if (!overlayEl) return;
  const active = isVideoTargetSelected();
  overlayEl.classList.toggle('active', active);
  if (!active) return;

  // Overlay is `position: fixed` (see style.css's .caption-transform-overlay
  // doc comment, shared by this video-target overlay) so .phone-frame's
  // overflow:hidden can't clip the resize/rotate handles once the video is
  // panned/zoomed near an edge — needs its own left/top/width/height kept in
  // sync with the real content rect explicitly every time it's shown.
  const rect = getPhoneFrameRect();
  if (rect) {
    overlayEl.style.left = `${rect.left}px`;
    overlayEl.style.top = `${rect.top}px`;
    overlayEl.style.width = `${rect.width}px`;
    overlayEl.style.height = `${rect.height}px`;
  }

  const resolved = resolveVideoTransformAtTime(appState.videoTransform, currentTime);
  if (boxEl && rect) {
    boxEl.hidden = false;
    // Wraps the video's own box inside the composition — the same resting box
    // and the same canvas-relative offset compositionView.js places the
    // <video> with. A video that fills the frame keeps the box's original 3%
    // inset (see PreviewStage.jsx), so its handles never sit on the frame's
    // own edge.
    //
    // V2.9.14: sized to the video's REAL size rather than scaled with CSS —
    // a CSS scale grew the handles with the video and pushed them over the
    // play bar and the timeline, out of reach, once it was zoomed in.
    const { width: fw, height: fh } = getVideoBoxFraction();
    const inset = fw > 0.999 && fh > 0.999 ? 0.06 : 0;
    const w = (fw - inset) * rect.width * resolved.scale;
    const h = (fh - inset) * rect.height * resolved.scale;
    const cx = rect.width / 2 + (resolved.offsetXPct / 100) * rect.width;
    const cy = rect.height / 2 + (resolved.offsetYPct / 100) * rect.height;
    boxEl.style.left = `${cx - w / 2}px`;
    boxEl.style.top = `${cy - h / 2}px`;
    boxEl.style.width = `${w}px`;
    boxEl.style.height = `${h}px`;
    boxEl.style.transform = `rotate(${resolved.rotation}deg)`;
    keepControlsOnStage(rect, { cx: rect.left + cx, cy: rect.top + cy, w, h, rotation: resolved.rotation });
  }
}

/** Where the preview area is on screen, a little inside its edges — what the video's controls must stay within. */
function stageRect() {
  const stage = document.querySelector('.bhynd-stage');
  const r = stage ? stage.getBoundingClientRect() : null;
  if (!r || !r.width) return null;
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

/**
 * KEEPS THE VIDEO'S CONTROLS WHERE A FINGER CAN REACH THEM (V2.9.14). A
 * handle whose place would fall outside the preview slides in along the line
 * to the video's centre until it is inside (resizing measures from the
 * centre, so it still works from there); the rotate button and Reset do the
 * same. Everything outside the preview is clipped, so nothing of the box
 * covers the play bar or the timeline.
 */
function keepControlsOnStage(frame, box) {
  const stage = stageRect();
  if (!stage) return;
  // Clip the overlay (fixed, the frame's size) to the stage.
  overlayEl.style.clipPath = `polygon(${stage.left - frame.left}px ${stage.top - frame.top}px, ${stage.right - frame.left}px ${stage.top - frame.top}px, ${stage.right - frame.left}px ${stage.bottom - frame.top}px, ${stage.left - frame.left}px ${stage.bottom - frame.top}px)`;
  const a = (box.rotation * Math.PI) / 180;
  const cos = Math.cos(a); const sin = Math.sin(a);
  // How far along centre → (lx, ly) (box-local px from the centre) stays on
  // stage, `m` px clear of its edges (the control's own half-size): 0..1.
  const reach = (lx, ly, m) => {
    const st = { left: stage.left + m, top: stage.top + m, right: stage.right - m, bottom: stage.bottom - m };
    const dx = lx * cos - ly * sin;
    const dy = lx * sin + ly * cos;
    let k = 1;
    if (box.cx + dx > st.right) k = Math.min(k, (st.right - box.cx) / dx);
    if (box.cx + dx < st.left) k = Math.min(k, (st.left - box.cx) / dx);
    if (box.cy + dy > st.bottom) k = Math.min(k, (st.bottom - box.cy) / dy);
    if (box.cy + dy < st.top) k = Math.min(k, (st.top - box.cy) / dy);
    return Math.max(0, Math.min(1, k));
  };
  const place = (el, lx, ly, m) => {
    if (!el) return;
    const k = reach(lx, ly, m);
    el.style.left = `${box.w / 2 + lx * k}px`;
    el.style.top = `${box.h / 2 + ly * k}px`;
  };
  boxEl.querySelectorAll('.caption-transform-handle[data-handle]').forEach((handle) => {
    const c = handle.dataset.handle;
    place(handle, (c.includes('l') ? -1 : 1) * (box.w / 2), (c.includes('t') ? -1 : 1) * (box.h / 2), 12);
  });
  // The rotate button sits just inside the top edge; Reset just inside the bottom.
  place(rotateHandleEl, 0, -box.h / 2 + 30, 20);
  const toolbar = document.getElementById('video-transform-toolbar');
  if (toolbar) {
    const k = reach(0, box.h / 2 - 10 - 18, 22);
    toolbar.style.bottom = 'auto';
    toolbar.style.top = `${box.h / 2 + (box.h / 2 - 10 - 18) * k}px`;
    toolbar.style.transform = 'translate(-50%, -50%)';
  }
}

/** The video's centre on screen: the frame's centre moved by its current position — the point it scales and rotates about. */
function videoCenter(rect) {
  return {
    x: rect.left + rect.width / 2 + (getCurrentVideoValue('positionX') / 100) * rect.width,
    y: rect.top + rect.height / 2 + (getCurrentVideoValue('positionY') / 100) * rect.height
  };
}

export function hideVideoTransformOverlay() {
  if (overlayEl) overlayEl.classList.remove('active');
  if (boxEl) boxEl.hidden = true;
}

function beginMove(e) {
  drag = {
    kind: 'move',
    startTransform: JSON.parse(JSON.stringify(appState.videoTransform ?? null)),
    startClientX: e.clientX,
    startClientY: e.clientY,
    startX: getCurrentVideoValue('positionX'),
    startY: getCurrentVideoValue('positionY'),
    moved: false
  };
  boxEl.setPointerCapture(e.pointerId);
}

function beginResize(e) {
  const rect = getPhoneFrameRect();
  if (!rect) return;
  const { x: centerX, y: centerY } = videoCenter(rect);
  drag = {
    kind: 'resize',
    startTransform: JSON.parse(JSON.stringify(appState.videoTransform ?? null)),
    startDist: Math.hypot(e.clientX - centerX, e.clientY - centerY) || 1,
    startScale: getCurrentVideoValue('scale'),
    moved: false
  };
  e.target.setPointerCapture(e.pointerId);
}

function beginRotate(e) {
  const rect = getPhoneFrameRect();
  if (!rect) return;
  const { x: centerX, y: centerY } = videoCenter(rect);
  drag = {
    kind: 'rotate',
    startTransform: JSON.parse(JSON.stringify(appState.videoTransform ?? null)),
    startAngle: (Math.atan2(e.clientY - centerY, e.clientX - centerX) * 180) / Math.PI,
    startRotation: getCurrentVideoValue('rotation'),
    moved: false
  };
  e.target.setPointerCapture(e.pointerId);
}

/*
 * TWO FINGERS (V2.9.14), as on CapCut: pinch to zoom the video, twist to turn
 * it, and both fingers together move it — no handle to reach for. One Undo
 * per gesture. A second finger landing turns a one-finger move into this.
 */
const touches = new Map();

function startPinch() {
  const [a, b] = [...touches.values()];
  drag = {
    kind: 'pinch',
    startTransform: drag?.startTransform ?? JSON.parse(JSON.stringify(appState.videoTransform ?? null)),
    dist0: Math.hypot(b.x - a.x, b.y - a.y) || 1,
    angle0: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
    mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    scale0: getCurrentVideoValue('scale'),
    rotation0: getCurrentVideoValue('rotation'),
    x0: getCurrentVideoValue('positionX'),
    y0: getCurrentVideoValue('positionY'),
    moved: true
  };
}

function onPinchMove(rect) {
  const [a, b] = [...touches.values()];
  const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  let turn = angle - drag.angle0;
  turn = ((((turn + 180) % 360) + 360) % 360) - 180;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  let rotation = drag.rotation0 + turn;
  const right = Math.round(rotation / 90) * 90;
  if (Math.abs(rotation - right) <= 4) rotation = right;
  setVideoValues({
    scale: Math.max(0.3, Math.min(3, drag.scale0 * (dist / drag.dist0))),
    rotation: ((((rotation + 180) % 360) + 360) % 360) - 180,
    positionX: drag.x0 + ((mid.x - drag.mid0.x) / rect.width) * 100,
    positionY: drag.y0 + ((mid.y - drag.mid0.y) / rect.height) * 100
  }, { recordHistory: false });
}

function onPointerMove(e) {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!drag) return;
  const rect = getPhoneFrameRect();
  if (!rect) return;
  if (drag.kind === 'pinch') {
    if (touches.size >= 2) onPinchMove(rect);
    return;
  }

  if (drag.kind === 'move') {
    const deltaX = e.clientX - drag.startClientX;
    const deltaY = e.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(deltaX, deltaY) < MOVE_CLICK_THRESHOLD_PX) return;
    drag.moved = true;
    // Plain pointer-delta-as-percentage-of-frame — deliberately not
    // de-rotated (matches canvasTransform.js's own caption move gesture,
    // which is equally simplified — see its onPointerMove doc comment).
    const xPct = drag.startX + (deltaX / rect.width) * 100;
    const yPct = drag.startY + (deltaY / rect.height) * 100;
    setVideoValues({ positionX: xPct, positionY: yPct }, { recordHistory: false });
  } else if (drag.kind === 'resize') {
    const { x: centerX, y: centerY } = videoCenter(rect);
    const dist = Math.hypot(e.clientX - centerX, e.clientY - centerY) || 1;
    if (!drag.moved && Math.abs(dist - drag.startDist) < MOVE_CLICK_THRESHOLD_PX) return;
    drag.moved = true;
    const ratio = dist / drag.startDist;
    const nextScale = Math.max(0.3, Math.min(3, drag.startScale * ratio));
    setVideoValue('scale', nextScale, { recordHistory: false });
  } else if (drag.kind === 'rotate') {
    const { x: centerX, y: centerY } = videoCenter(rect);
    const angleDeg = (Math.atan2(e.clientY - centerY, e.clientX - centerX) * 180) / Math.PI;
    drag.moved = true;
    // CapCut-style, as the other objects turn (canvasTransform.js's
    // rotationNow): the turn since the press, unwrapped across ±180, snapping
    // to right angles within a few degrees (Shift: 15° steps).
    let turn = angleDeg - drag.startAngle;
    turn = ((((turn + 180) % 360) + 360) % 360) - 180;
    let next = drag.startRotation + turn;
    if (e.shiftKey) next = Math.round(next / 15) * 15;
    else {
      const right = Math.round(next / 90) * 90;
      next = Math.abs(next - right) <= 4 ? right : Math.round(next);
    }
    setVideoValue('rotation', ((((next + 180) % 360) + 360) % 360) - 180, { recordHistory: false });
  }
}

function endDrag(e) {
  if (e && touches.has(e.pointerId)) {
    touches.delete(e.pointerId);
    // A pinch ends when a finger lifts; the one still down moves nothing more.
    if (drag?.kind === 'pinch' && touches.size === 1) touches.clear();
  }
  if (!drag) return;
  const { kind, moved, startTransform } = drag;
  drag = null;

  // A plain click (no real movement) on the move hit-area deselects the
  // video — matches "click empty space to deselect" convention, and is the
  // only way back to selecting a caption while the video overlay covers the
  // whole frame (see this module's own doc comment on why it's a SEPARATE
  // overlay from the caption one rather than sharing the same hit-area).
  if (kind === 'move' && !moved) {
    deselectVideoTarget();
    return;
  }
  if (!moved) return;

  // One undo step for the whole gesture: REWIND to where it started, then
  // write the final value with history on — the same rewind-then-commit the
  // image and shape gestures use. The live values during the drag were
  // written with recordHistory:false, so committing the final value WITHOUT
  // the rewind recorded a "before" that was already the final state, and Undo
  // did nothing.
  const finalTransform = JSON.parse(JSON.stringify(appState.videoTransform ?? null));
  updateState({ videoTransform: startTransform }, { recordHistory: false });
  updateState({ videoTransform: finalTransform }, { recordHistory: true });
}

export function initVideoCanvasControls() {
  overlayEl = document.getElementById('video-transform-overlay');
  boxEl = document.getElementById('video-transform-box');
  hitAreaEl = document.getElementById('video-transform-hit-area');
  rotateHandleEl = document.getElementById('video-transform-handle-rotate');
  if (!overlayEl || !boxEl || !hitAreaEl) return;

  // The move gesture is wired to boxEl, NOT hitAreaEl — once the box is
  // shown (always true whenever the video target is active) it visually
  // sits on top of and fully covers the hit-area beneath it, so a
  // hitAreaEl-only listener would never actually fire (confirmed: this was
  // a real bug during testing — drags silently did nothing). hitAreaEl
  // still exists for layout/CSS-class parity with the caption overlay this
  // one is modeled on, but has no listener of its own here since video
  // selection happens via the timeline's "Video" chip, not a canvas click.
  boxEl.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) { startPinch(); return; }
    }
    beginMove(e);
  });

  boxEl.querySelectorAll('.caption-transform-handle[data-handle]').forEach((handle) => {
    handle.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      beginResize(e);
    });
  });

  if (rotateHandleEl) {
    rotateHandleEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      beginRotate(e);
    });
  }

  const resetBtn = document.getElementById('btn-video-transform-reset');
  if (resetBtn) {
    resetBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    resetBtn.addEventListener('click', () => {
      setVideoValues({ positionX: 0, positionY: 0, scale: 1, rotation: 0 }, { recordHistory: true });
    });
  }

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  // A self-contained refresh loop (same pattern as timelinePanel.js's own
  // rAF loop), rather than relying solely on preview.js's syncVideoSubtitles
  // — that function's own re-render cadence is driven by caption playback
  // (timeupdate/the "while playing" rAF loop in preview.js), so it can go
  // silent for long stretches while the video is paused. Selecting the Video
  // target (or dragging it) while paused still needs the overlay box/the
  // video's own CSS transform to update immediately, not only on the next
  // caption-driven tick.
  const tick = () => {
    const video = document.getElementById('preview-video');
    const currentTime = video ? getTimelineTime() : 0;
    applyVideoTransformToElement(currentTime);
    updateVideoTransformOverlay(currentTime);
    rafId = requestAnimationFrame(tick);
  };
  if (rafId) cancelAnimationFrame(rafId);
  tick();

  return () => { if (rafId) cancelAnimationFrame(rafId); };
}
