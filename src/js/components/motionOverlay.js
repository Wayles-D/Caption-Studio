/**
 * MOTION PARTS ON THE VIDEO (Motion Studio, Stage 3) — editor-only handles
 * for the picked part of the picked motion: drag it to move it, a corner to
 * scale it, the top handle to turn it; its motion path is drawn while it
 * follows one; and "Draw a path" lets you drag a path straight on the video.
 *
 * On the Motion Studio page (V2.9.118) the frame itself takes the pointer: press a
 * part to pick it (its group first, then what is inside), hold Shift to pick
 * several, drag across empty space to pick all it touches. A part being moved catches on
 * the frame's and the other parts' edges and middles (hold Ctrl or Alt to stop it).
 *
 * Like every edit in the app, a gesture is ONE Undo (captureDocument on
 * press, live writes without history, commitAsOneUndo on release), and
 * writes at the playhead: once a property has keyframes the move becomes a
 * keyframe there (shared/motionStudio/edit.js's setValue).
 *
 * A READY-MADE motion (V2.9.132) has no parts to pick, so it is held as one: press
 * it on the video to pick it, drag it, size it by a corner, turn it (shared/motionLayer.js's `place`).
 *
 * Never drawn into the export. Positioned like #caption-transform-overlay:
 * `position: fixed` over getCanvasContentRect(), the frame the preview's
 * canvases fill, so the scene maps onto it exactly as drawMotionScene fits it.
 */
import { appState, updateState, subscribe, captureDocument, commitAsOneUndo } from '../state.js';
import { getCanvasContentRect } from '../utils/canvasGeometry.js';
import { motionLayerScene, isMotionLayerActive, canPlaceMotion, placeOf, placeBox, placePivot, PLACED_ID } from '../../../shared/motionLayer.js';
import { findNode, nodeFrame, valueAt, setValue, partSize, pathFromPoints, rideOf, followDrawnPath, addDrawnShape } from '../../../shared/motionStudio/edit.js';
import { boxOnFrame, boxRound, dragParts, partAt, partsIn, snapBox, topParts } from '../../../shared/motionStudio/arrange.js';
import { evaluateScene } from '../../../shared/motionStudio/scene.js';
import { getMotionLayer, getMotionLayers, selectMotionLayer, updateMotionLayer, motionGlyphs, editMotionScene, selectMotionNode, selectMotionNodes, toggleMotionNode, pickedMotionNodes } from './motionLayers.js';
import { useMotionStudioStore } from '../../store/motionStudioStore.js';
import { getPlayheadTime } from './textElements.js';
import { seekTimeline } from '../timelineClock.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
let root = null;
let svg = null;
let hint = null;
let gesture = null;
let drawing = null; // { points: [[x, y]] } while a path is being drawn
let lastTime = 0;
let marquee = null; // { x0, y0, x1, y1 } in scene px, while a box is dragged across parts

function el(tag, attrs = {}, parent = svg) {
  const node = document.createElementNS(SVG_NS, tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
  if (parent) parent.appendChild(node);
  return node;
}

function ensureRoot() {
  if (root) return root;
  root = document.createElement('div');
  root.id = 'motion-part-overlay';
  root.className = 'cs-motion-overlay';
  svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'cs-motion-overlay-svg');
  root.appendChild(svg);
  hint = document.createElement('div');
  hint.className = 'cs-motion-overlay-hint';
  hint.setAttribute('role', 'status');
  root.appendChild(hint);
  // A finger on a handle drags it, never the page (`touch-action` alone is not enough on shapes in an SVG).
  root.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  document.body.appendChild(root);
  // Esc stops drawing a path.
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && appState.motionPathDrawing) stopDrawingPath(); });
  return root;
}

/**
 * Everything on the overlay is drawn afresh as it moves, but the handle that is
 * pressed stays (unseen) until it is let go: a finger whose element is taken away
 * is cut off after its first move (V2.9.132).
 */
let held = null;
function keepHold(e) {
  held = svg?.contains(e.target) ? e.target : null;
  const release = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    window.removeEventListener('pointerup', release); window.removeEventListener('pointercancel', release);
    held?.remove(); held = null;
    syncMotionOverlay();
  };
  window.addEventListener('pointerup', release); window.addEventListener('pointercancel', release);
}
function clearHandles() {
  [...svg.childNodes].forEach((n) => { if (n !== held) n.remove(); });
  if (held) { held.style.visibility = 'hidden'; ['data-motion-whole', 'data-corner', 'data-grab'].forEach((k) => held.removeAttribute(k)); }
}

/** The selected motion layer and part, if both are picked and the layer is a hand-editable scene. */
function picked() {
  const layer = getMotionLayer(appState.selectedMotionLayerId);
  // Drawing a new shape (V2.9.66) needs only the motion, not a picked part.
  if (appState.motionPathDrawing?.shape && layer?.scene && appState.motionPathDrawing.layerId === layer.id) return { layer, nodeId: null };
  if (!layer?.scene) return null;
  const ids = pickedMotionNodes(layer);
  // On the page the frame takes the pointer even with nothing picked: that is how a part is picked.
  const onPage = useMotionStudioStore.getState().layerId === layer.id;
  if (!ids.length && !onPage) return null;
  return { layer, nodeId: ids[ids.length - 1] || null, ids, onPage };
}

/** Scene pixels → overlay CSS pixels, for this frame's rect and the canvas's shape. */
function mapping(scene) {
  const rect = getCanvasContentRect();
  const canvas = document.getElementById('text-elements-canvas');
  if (!rect || !canvas || !canvas.width) return null;
  const k = Math.min(canvas.width / scene.width, canvas.height / scene.height);
  const css = rect.width / canvas.width;
  const s = k * css;
  const ox = ((canvas.width - scene.width * k) / 2) * css;
  const oy = ((canvas.height - scene.height * k) / 2) * css;
  return { rect, s, ox, oy, toCss: ([x, y]) => [ox + x * s, oy + y * s], toScene: (cx, cy) => [(cx - ox) / s, (cy - oy) / s] };
}

function hide() {
  if (root) root.classList.remove('active');
}

/**
 * Called by the preview after every frame it draws (preview.js), and when
 * the picked part changes: draws the handles for the picked part at `time`.
 */
export function syncMotionOverlay(time = lastTime) {
  lastTime = time;
  const whole = !appState.motionPathDrawing && wholeAt(getMotionLayer(appState.selectedMotionLayerId), time);
  if (whole) { drawWhole(whole); return; }
  const p = picked();
  if (!p || !isMotionLayerActive(p.layer, time)) { if (!drawing) hide(); return; }
  ensureRoot();
  const canvas = document.getElementById('text-elements-canvas');
  const scene = motionLayerScene(p.layer, { canvasWidth: canvas?.width, canvasHeight: canvas?.height, glyphs: motionGlyphs });
  const map = scene && mapping(scene);
  if (!map) { hide(); return; }
  Object.assign(root.style, { left: `${map.rect.left}px`, top: `${map.rect.top}px`, width: `${map.rect.width}px`, height: `${map.rect.height}px` });
  root.classList.add('active');
  root.classList.toggle('is-drawing', !!appState.motionPathDrawing);
  clearHandles();
  const t = time - p.layer.start;
  const sources = { glyph: motionGlyphs.glyph, advance: motionGlyphs.advance, duration: p.layer.end - p.layer.start };

  if (appState.motionPathDrawing) {
    hint.textContent = appState.motionPathDrawing.shape ? 'Drag on the video to draw the shape. Press Esc to stop.' : 'Drag it the way it should move: it copies your speed. Press Esc to stop.';
    hint.hidden = false;
    const catcher = el('rect', { x: 0, y: 0, width: '100%', height: '100%', class: 'cs-motion-draw-area' });
    catcher.addEventListener('pointerdown', (e) => startDraw(e, p, scene, map));
    if (drawing?.points.length > 1) {
      el('polyline', { points: drawing.points.map((pt) => map.toCss(pt).join(',')).join(' '), class: 'cs-motion-path is-live' });
    }
    return;
  }
  hint.hidden = true;

  if (p.onPage) {
    const catcher = el('rect', { x: 0, y: 0, width: '100%', height: '100%', class: 'cs-motion-catch' });
    catcher.addEventListener('pointerdown', (e) => pressFrame(e, p, scene, map, sources));
  }
  (gesture?.lines || []).forEach(({ axis, at }) => {
    const [x, y] = map.toCss([at, at]);
    el('line', axis === 'x' ? { x1: x, x2: x, y1: 0, y2: '100%', class: 'cs-motion-snap' } : { y1: y, y2: y, x1: 0, x2: '100%', class: 'cs-motion-snap' });
  });
  if (marquee) {
    const [x, y] = map.toCss([Math.min(marquee.x0, marquee.x1), Math.min(marquee.y0, marquee.y1)]);
    el('rect', { x, y, width: Math.abs(marquee.x1 - marquee.x0) * map.s, height: Math.abs(marquee.y1 - marquee.y0) * map.s, class: 'cs-motion-marquee' });
  }
  if (!p.nodeId) return;
  if (p.ids.length > 1) {
    // Several: an outline each, and one box round them all to move them by.
    const now = evaluateScene(scene, t, sources);
    p.ids.forEach((id) => { const f = nodeFrame(scene, id, t, sources, now); if (f) el('polygon', { points: f.corners.map((c) => map.toCss(c).join(',')).join(' '), class: 'cs-motion-outline' }); });
    const all = boxRound(p.ids.map((id) => boxOnFrame(scene, id, t, sources, now)));
    if (!all) return;
    const [x, y] = map.toCss([all.x, all.y]);
    const box = el('rect', { x, y, width: all.w * map.s, height: all.h * map.s, class: 'cs-motion-box' });
    box.addEventListener('pointerdown', (e) => startMove(e, p, scene, map, sources));
    return;
  }

  const node = findNode(scene, p.nodeId);
  // Its path, while it follows one (the path's own world matrix applied to its outline).
  if (node.follow?.target || node.onPath?.target) {
    const { resolved } = evaluateScene(scene, t, sources);
    const target = resolved.get(node.follow?.target || node.onPath.target);
    if (target?.d) {
      const [a, b, c, d, e, f] = target.world;
      el('path', { d: target.d, class: 'cs-motion-path', transform: `translate(${map.ox} ${map.oy}) scale(${map.s}) matrix(${a} ${b} ${c} ${d} ${e} ${f})`, 'vector-effect': 'non-scaling-stroke' });
    }
  }
  // A camera has nothing on screen to grab: its values are in its card.
  if (node.kind === 'camera') return;
  const frame = nodeFrame(scene, p.nodeId, t, sources);
  if (!frame) return;
  const corners = frame.corners.map(map.toCss);
  const body = el('polygon', { points: corners.map((c) => c.join(',')).join(' '), class: 'cs-motion-box' });
  body.addEventListener('pointerdown', (e) => startMove(e, p, scene, map, sources));
  corners.forEach(([x, y], i) => {
    const h = el('rect', { x: x - 6, y: y - 6, width: 12, height: 12, rx: 2, class: 'cs-motion-handle', 'data-corner': i });
    h.addEventListener('pointerdown', (e) => startGesture(e, 'scale', p, scene, map, frame));
  });
  // The turn handle: above the middle of the top edge, away from the box's centre.
  const [tlx, tly] = corners[0]; const [trx, try_] = corners[1];
  const mid = [(tlx + trx) / 2, (tly + try_) / 2];
  const centre = corners.reduce((acc, c) => [acc[0] + c[0] / 4, acc[1] + c[1] / 4], [0, 0]);
  const away = [mid[0] - centre[0], mid[1] - centre[1]];
  const len = Math.hypot(away[0], away[1]) || 1;
  const knob = [mid[0] + (away[0] / len) * 26, mid[1] + (away[1] / len) * 26];
  el('line', { x1: mid[0], y1: mid[1], x2: knob[0], y2: knob[1], class: 'cs-motion-stem' });
  const rot = el('circle', { cx: knob[0], cy: knob[1], r: 7, class: 'cs-motion-handle is-rotate' });
  rot.addEventListener('pointerdown', (e) => startGesture(e, 'rotate', p, scene, map, frame));
  const [ox, oy] = map.toCss(frame.origin);
  el('circle', { cx: ox, cy: oy, r: 3.5, class: 'cs-motion-origin' });
}

// --- A ready-made motion, held as one (V2.9.132) ------------------------------------------

/** Where a ready-made motion is on the frame at `time`: its corners in scene pixels, or null when it cannot be held. */
function wholeAt(layer, time) {
  if (!canPlaceMotion(layer) || !isMotionLayerActive(layer, time)) return null;
  const canvas = document.getElementById('text-elements-canvas');
  const scene = motionLayerScene(layer, { canvasWidth: canvas?.width, canvasHeight: canvas?.height, glyphs: motionGlyphs, asOne: true });
  const map = scene && mapping(scene);
  if (!map) return null;
  const sources = { glyph: motionGlyphs.glyph, advance: motionGlyphs.advance, duration: layer.end - layer.start };
  let box = placeBox(layer, scene) || nodeFrame(scene, PLACED_ID, time - layer.start, sources)?.box;
  if (!box) return null;
  // Pieces that fly off are not what it is held by: never more than the frame it was made in, never too small to press.
  const x0 = Math.max(0, box.x); const y0 = Math.max(0, box.y);
  box = { x: x0, y: y0, w: Math.min(scene.width, box.x + box.w) - x0, h: Math.min(scene.height, box.y + box.h) - y0 };
  const least = 60; const [mx, my] = placePivot(layer, scene);
  if (!(box.w > least)) box = { ...box, x: mx - least, w: least * 2 };
  if (!(box.h > least)) box = { ...box, y: my - least, h: least * 2 };
  const place = placeOf(layer);
  const origin = [mx + place.x * scene.width, my + place.y * scene.height];
  const a = (place.rotation * Math.PI) / 180; const c = Math.cos(a) * place.scale; const s = Math.sin(a) * place.scale;
  const corners = [[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]]
    .map(([x, y]) => [origin[0] + (x - mx) * c - (y - my) * s, origin[1] + (x - mx) * s + (y - my) * c]);
  return { layer, scene, map, corners, origin, place };
}

/** Whether any ready-made motion on screen now can be pressed (the video's press area must be on). */
export const hasPlaceableMotion = () => getMotionLayers().some((l) => canPlaceMotion(l) && isMotionLayerActive(l, getPlayheadTime()));

/** Whether a press lands on this ready-made motion. */
export function motionHitAt(id, clientX, clientY) {
  const w = wholeAt(getMotionLayer(id), lastTime);
  if (!w) return false;
  const [x, y] = w.map.toScene(clientX - w.map.rect.left, clientY - w.map.rect.top);
  const side = w.corners.map(([ax, ay], i) => { const [bx, by] = w.corners[(i + 1) % 4]; return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0; });
  return side.every(Boolean);
}

/** Picks it and starts moving it on the same press. */
export function pressMotion(e, id) {
  selectMotionLayer(id);
  const w = wholeAt(getMotionLayer(id), lastTime);
  if (w) startWhole(e, 'move', w);
}

function drawWhole(w) {
  const { map, corners, layer } = w;
  ensureRoot();
  Object.assign(root.style, { left: `${map.rect.left}px`, top: `${map.rect.top}px`, width: `${map.rect.width}px`, height: `${map.rect.height}px` });
  root.classList.add('active');
  root.classList.remove('is-drawing');
  hint.hidden = true;
  clearHandles();
  (gesture?.lines || []).forEach(({ axis, at }) => {
    const [x, y] = map.toCss([at, at]);
    el('line', axis === 'x' ? { x1: x, x2: x, y1: 0, y2: '100%', class: 'cs-motion-snap' } : { y1: y, y2: y, x1: 0, x2: '100%', class: 'cs-motion-snap' });
  });
  const at = corners.map(map.toCss);
  // The handler reads where it is when pressed, not when it was drawn.
  const hold = (node, mode) => node.addEventListener('pointerdown', (e) => { const now = wholeAt(getMotionLayer(layer.id), lastTime); if (now) startWhole(e, mode, now); });
  hold(el('polygon', { points: at.map((c) => c.join(',')).join(' '), class: 'cs-motion-box', 'data-motion-whole': layer.id }), 'move');
  const mid = [(at[0][0] + at[1][0]) / 2, (at[0][1] + at[1][1]) / 2];
  const centre = [(at[0][0] + at[2][0]) / 2, (at[0][1] + at[2][1]) / 2];
  const len = Math.hypot(mid[0] - centre[0], mid[1] - centre[1]) || 1;
  const knob = [0, 1].map((i) => mid[i] + ((mid[i] - centre[i]) / len) * 26);
  el('line', { x1: mid[0], y1: mid[1], x2: knob[0], y2: knob[1], class: 'cs-motion-stem' });
  // A finger needs more to press than the eye does: each handle has a wide clear one over it.
  const handle = (tag, attrs, [x, y], mode) => { el(tag, attrs); hold(el('circle', { cx: x, cy: y, r: 18, class: `cs-motion-grab${mode === 'rotate' ? ' is-rotate' : ''}`, 'data-grab': mode }), mode); };
  at.forEach(([x, y]) => handle('rect', { x: x - 6, y: y - 6, width: 12, height: 12, rx: 2, class: 'cs-motion-handle' }, [x, y], 'scale'));
  handle('circle', { cx: knob[0], cy: knob[1], r: 7, class: 'cs-motion-handle is-rotate' }, knob, 'rotate');
}

function startWhole(e, mode, w) {
  if (e.button > 0) return;
  e.preventDefault();
  e.stopPropagation();
  document.activeElement?.blur?.();
  const { map, origin, place, scene, layer, corners } = w;
  const local = (ev) => map.toScene(ev.clientX - map.rect.left, ev.clientY - map.rect.top);
  const from = local(e); const captured = captureDocument(); const pointer = e.pointerId;
  const round = { x: Math.min(...corners.map((c) => c[0])), y: Math.min(...corners.map((c) => c[1])) };
  const box = { ...round, w: Math.max(...corners.map((c) => c[0])) - round.x, h: Math.max(...corners.map((c) => c[1])) - round.y };
  gesture = { lines: [] };
  keepHold(e);
  let moved = false;
  const write = (patch) => updateMotionLayer(layer.id, { place: { ...place, ...patch } }, { recordHistory: false });
  const move = (ev) => {
    if (ev.pointerId !== pointer) return;
    const to = local(ev);
    let dx = to[0] - from[0]; let dy = to[1] - from[1];
    if (!moved && Math.hypot(dx, dy) * map.s < 3) return;
    moved = true;
    if (mode === 'move') {
      const free = ev.ctrlKey || ev.altKey || ev.metaKey;
      const snap = free ? { dx: 0, dy: 0, lines: [] } : snapBox({ ...box, x: box.x + dx, y: box.y + dy }, [], { x: 0, y: 0, w: scene.width, h: scene.height }, 6 / map.s);
      dx += snap.dx; dy += snap.dy; gesture.lines = snap.lines;
      write({ x: place.x + dx / scene.width, y: place.y + dy / scene.height });
    } else if (mode === 'scale') {
      const far = (pt) => Math.hypot(pt[0] - origin[0], pt[1] - origin[1]);
      write({ scale: place.scale * (far(to) / (far(from) || 1)) });
    } else {
      const angle = (pt) => Math.atan2(pt[1] - origin[1], pt[0] - origin[0]);
      let deg = place.rotation + ((angle(to) - angle(from)) * 180) / Math.PI;
      deg = ((((deg + 180) % 360) + 360) % 360) - 180;
      // It catches on level; Shift goes in steps of 15.
      write({ rotation: ev.shiftKey ? Math.round(deg / 15) * 15 : Math.abs(deg) < 2.5 ? 0 : deg });
    }
  };
  const up = (ev) => {
    if (ev.pointerId !== pointer) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    gesture = null;
    if (moved) commitAsOneUndo(captured);
    syncMotionOverlay();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

/** Which part a press means: the outermost group there, a neighbour of the one picked, or (pressed again) what is inside it. */
function meantBy(hit, scene, picked, again) {
  const at = hit.chain.indexOf(picked);
  if (at >= 0) return again ? hit.chain[Math.min(at + 1, hit.chain.length - 1)] : picked;
  const home = findNode(scene, picked)?.parent;
  return (home && hit.chain[hit.chain.indexOf(home) + 1 || 0]) || hit.chain[0];
}
const adding = (e) => e.shiftKey || useMotionStudioStore.getState().many;

/** A press on the frame, away from the picked part's handles. */
function pressFrame(e, p, scene, map, sources) {
  if (e.button > 0) return;
  e.preventDefault();
  document.activeElement?.blur?.();
  const local = (ev) => map.toScene(ev.clientX - map.rect.left, ev.clientY - map.rect.top);
  const from = local(e); const t = getPlayheadTime() - p.layer.start;
  const hit = partAt(scene, ...from, t, sources);
  if (hit) {
    const id = meantBy(hit, scene, p.nodeId, false);
    if (adding(e)) { toggleMotionNode(id); return; }
    selectMotionNode(id);
    startMove(e, { ...p, nodeId: id, ids: [id], fresh: true }, scene, map, sources);
    return;
  }
  // Nothing there: a box dragged from here picks what it touches; a plain press lets go.
  keepHold(e);
  const before = adding(e) ? p.ids : [];
  const move = (ev) => {
    const [x, y] = local(ev);
    if (!marquee && Math.hypot(x - from[0], y - from[1]) * map.s < 4) return;
    marquee = { x0: from[0], y0: from[1], x1: x, y1: y };
    const box = { x: Math.min(from[0], x), y: Math.min(from[1], y), w: Math.abs(x - from[0]), h: Math.abs(y - from[1]) };
    selectMotionNodes([...before, ...partsIn(scene, box, t, sources)]);
    syncMotionOverlay();
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    if (!marquee && !before.length) selectMotionNode(null);
    marquee = null;
    syncMotionOverlay();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

/** Moving what is picked, one part or several. */
function startMove(e, p, scene, map, sources) {
  if (e.button > 0) return;
  const t = getPlayheadTime() - p.layer.start;
  const ids = topParts(scene, p.ids);
  const now = evaluateScene(scene, t, sources);
  const starts = ids.filter((id) => findNode(scene, id).kind !== 'camera').map((id) => ({ id, parentWorld: nodeFrame(scene, id, t, sources, now).parentWorld, x: Number(valueAt(findNode(scene, id), 'transform.x', t)) || 0, y: Number(valueAt(findNode(scene, id), 'transform.y', t)) || 0 }));
  // What it can catch on: the frame, and the parts beside it.
  const homes = new Set([null, ...ids.map((id) => findNode(scene, id).parent || null)]);
  const mine = new Set(ids); ids.forEach((id) => { for (let up = findNode(scene, id).parent; up; up = findNode(scene, up)?.parent) mine.add(up); });
  const beside = scene.nodes.filter((nd) => homes.has(nd.parent || null) && !mine.has(nd.id) && ['shape', 'text', 'media', 'group'].includes(nd.kind) && now.resolved.get(nd.id)?.visible && now.resolved.get(nd.id).opacity > 0.01).slice(-40);
  startGesture(e, 'move', p, scene, map, { ...nodeFrame(scene, p.nodeId, t, sources, now) }, {
    starts, box: boxRound(ids.map((id) => boxOnFrame(scene, id, t, sources, now))), others: beside.map((nd) => boxOnFrame(scene, nd.id, t, sources, now)).filter(Boolean),
    frame: { x: 0, y: 0, w: scene.width, h: scene.height }, reach: 6 / map.s, px: map.s,
    press: { add: adding(e), fresh: !!p.fresh, scene, sources, p }
  });
}

function startGesture(e, mode, p, scene, map, frame, more = {}) {
  e.preventDefault();
  e.stopPropagation();
  const t = getPlayheadTime() - p.layer.start;
  const node = findNode(scene, p.nodeId);
  const local = (cx, cy) => map.toScene(cx - map.rect.left, cy - map.rect.top);
  gesture = {
    mode, layerId: p.layer.id, nodeId: p.nodeId, t, captured: captureDocument(),
    start: local(e.clientX, e.clientY), local, origin: frame.origin, parentWorld: frame.parentWorld,
    x: Number(valueAt(node, 'transform.x', t)) || 0,
    y: Number(valueAt(node, 'transform.y', t)) || 0,
    scale: Number(valueAt(node, 'transform.scale', t)) || 1,
    rotation: Number(valueAt(node, 'transform.rotation', t)) || 0,
    ...more
  };
  // On the window: the handles are redrawn every frame, so the element pressed is soon gone.
  keepHold(e);
  window.addEventListener('pointermove', moveGesture);
  window.addEventListener('pointerup', endGesture);
  window.addEventListener('pointercancel', endGesture);
}

function moveGesture(e) {
  const g = gesture;
  if (!g) return;
  const [px, py] = g.local(e.clientX, e.clientY);
  if (g.mode === 'move') {
    let dx = px - g.start[0]; let dy = py - g.start[1];
    if (!g.moved && Math.hypot(dx, dy) * g.px < 3) return;
    g.moved = true;
    const snap = g.box && !e.ctrlKey && !e.altKey && !e.metaKey ? snapBox({ ...g.box, x: g.box.x + dx, y: g.box.y + dy }, g.others, g.frame, g.reach) : { dx: 0, dy: 0, lines: [] };
    dx += snap.dx; dy += snap.dy; g.lines = snap.lines;
    editMotionScene(g.layerId, (scene) => dragParts(scene, g.starts, dx, dy, g.t), { recordHistory: false });
    return;
  }
  editMotionScene(g.layerId, (scene) => {
    const [cx, cy] = g.origin;
    if (g.mode === 'scale') {
      const from = Math.hypot(g.start[0] - cx, g.start[1] - cy) || 1;
      const to = Math.hypot(px - cx, py - cy);
      return setValue(scene, g.nodeId, 'transform.scale', Math.max(0.02, Math.round(g.scale * (to / from) * 1000) / 1000), g.t);
    }
    const a0 = Math.atan2(g.start[1] - cy, g.start[0] - cx);
    const a1 = Math.atan2(py - cy, px - cx);
    let deg = g.rotation + ((a1 - a0) * 180) / Math.PI;
    if (e.shiftKey) deg = Math.round(deg / 15) * 15;
    return setValue(scene, g.nodeId, 'transform.rotation', Math.round(deg * 10) / 10, g.t);
  }, { recordHistory: false });
}

function endGesture() {
  window.removeEventListener('pointermove', moveGesture);
  window.removeEventListener('pointerup', endGesture);
  window.removeEventListener('pointercancel', endGesture);
  const g = gesture;
  gesture = null;
  if (g?.mode === 'move' && !g.moved) {
    // Pressed, not dragged, on what was already picked: what is inside it, or in front of it, is meant.
    const { add, fresh, scene, sources, p } = g.press;
    const hit = !fresh && p.onPage && partAt(scene, ...g.start, g.t, sources);
    if (hit && add) toggleMotionNode(p.ids.find((id) => hit.chain.includes(id)) || meantBy(hit, scene, p.nodeId, false));
    else if (hit) selectMotionNode(meantBy(hit, scene, p.nodeId, true));
  } else if (g) commitAsOneUndo(g.captured);
  syncMotionOverlay();
}

// --- Drawing a path ----------------------------------------------------------------------

let playing = 0;
/**
 * Shows what was just made: plays it once from a moment before, and stops a
 * moment after; then goes to `then`, or back to where it was made from.
 */
export function playOnce(from, seconds, then = null) {
  const player = document.getElementById('preview-video'); const mine = ++playing;
  if (!player) return;
  const back = getPlayheadTime();
  seekTimeline(Math.max(0, from - 0.3));
  player.play().catch(() => {});
  let was = null;
  const watch = () => {
    if (mine !== playing || player.paused) return;
    const now = getPlayheadTime();
    // Somebody moved the playhead: it is theirs now, and it stays where they put it.
    if (was !== null && Math.abs(now - was) > 0.6) { player.pause(); return; }
    was = now;
    if (now < from + seconds + 0.4) { requestAnimationFrame(watch); return; }
    // Back where it was drawn from, so drawing again starts at the same moment.
    player.pause(); seekTimeline(then ?? back);
  };
  requestAnimationFrame(watch);
}

/** Starts "draw a path" for a part: the next drag on the video is its path. */
export function startDrawingPath(layerId, nodeId) {
  updateState({ motionPathDrawing: { layerId, nodeId } }, { recordHistory: false });
  syncMotionOverlay();
}

/** Drawing a new shape on the video (V2.9.66): the next drag becomes an outline part. */
export function startDrawingShape(layerId, parent = null) {
  updateState({ motionPathDrawing: { layerId, nodeId: null, shape: true, parent } }, { recordHistory: false });
  syncMotionOverlay();
}

export function stopDrawingPath() {
  drawing = null;
  updateState({ motionPathDrawing: null }, { recordHistory: false });
  syncMotionOverlay();
}

function startDraw(e, p, scene, map) {
  e.preventDefault();
  e.stopPropagation();
  const local = (cx, cy) => map.toScene(cx - map.rect.left, cy - map.rect.top);
  drawing = { points: [local(e.clientX, e.clientY)], times: [e.timeStamp / 1000] };
  keepHold(e);
  const move = (ev) => {
    drawing.points.push(local(ev.clientX, ev.clientY));
    drawing.times.push(ev.timeStamp / 1000);
    syncMotionOverlay();
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    const ride = rideOf(drawing.points.map(([x, y], i) => ({ t: drawing.times[i], x, y })));
    const from = drawing.points[0];
    if (!appState.motionPathDrawing?.shape && p.nodeId) {
      // Taken hold of on the part itself, it is carried from where it is, not from under the finger.
      const node = findNode(scene, p.nodeId); const at = nodeFrame(scene, p.nodeId, Math.max(0, getPlayheadTime() - p.layer.start), { glyph: motionGlyphs.glyph, advance: motionGlyphs.advance })?.origin;
      const size = node && partSize(node);
      if (at && size && Math.abs(from[0] - at[0]) <= Math.max(size.w / 2, 60) && Math.abs(from[1] - at[1]) <= Math.max(size.h / 2, 60)) drawing.points = drawing.points.map(([x, y]) => [x - from[0] + at[0], y - from[1] + at[1]]);
    }
    const d = pathFromPoints(drawing.points, Math.max(2, 3 / map.s));
    drawing = null;
    if (d && appState.motionPathDrawing?.shape) {
      // A drawn shape: a new outline part, picked so it can be styled and animated.
      let made = null;
      editMotionScene(p.layer.id, (s) => { const r = addDrawnShape(s, d, { parent: appState.motionPathDrawing.parent }); made = r.id; return r.scene; });
      stopDrawingPath();
      if (made) selectMotionNode(made);
      return;
    }
    if (d) {
      const layer = getMotionLayer(p.layer.id);
      const t = Math.max(0, getPlayheadTime() - layer.start);
      // It rides the path from the playhead as the finger drew it (V2.9.148), or in what is left of the clip.
      const duration = Math.max(0.3, Math.min(ride?.duration ?? 2, layer.end - layer.start - t));
      editMotionScene(p.layer.id, (s) => followDrawnPath(s, p.nodeId, d, t, duration, { ride }).scene);
      stopDrawingPath();
      playOnce(layer.start + t, duration);
      return;
    }
    stopDrawingPath();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

// The handles follow the picked part and the drawing mode, not only the preview's frames.
['selectedMotionNodeId', 'motionPickedIds', 'selectedMotionLayerId', 'motionLayers', 'motionPathDrawing'].forEach((key) => subscribe(key, () => syncMotionOverlay()));
useMotionStudioStore.subscribe(() => syncMotionOverlay());
window.addEventListener('resize', () => syncMotionOverlay());
