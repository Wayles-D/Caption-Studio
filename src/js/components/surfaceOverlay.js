/**
 * THE SURFACE OVERLAY (V2.9.70) — an editing aid over the preview while the
 * Objects tool is open, like objectOverlay.js (and above it):
 *
 *   marking   the four corners being placed (surfaceTracking.js's
 *             surfaceMark), each a 44 px handle to drag onto the real corner
 *             of the road, wall or screen; the frame under them is blocked so
 *             a stray tap does not select an object instead
 *   otherwise the selected surface's outline where it is at the playhead
 *
 * Editor-only DOM: the renderer, the canvases and the export never see it.
 * Corners go through shared/objects/coordinates.js both ways, so what is
 * drawn and what is dragged always agree, however the video is placed.
 */
import { appState, subscribe } from '../state.js';
import { videoToComposition, compositionToVideo, screenToComposition } from '../../../shared/objects/coordinates.js';
import { currentPlacement } from './objectOverlay.js';
import { getSelectedSurface, surfaceOnCanvas, moveMarkCorner } from './surfaceTracking.js';
import { getTimelineTime } from '../timelineClock.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CORNER_NAMES = ['Top left corner', 'Top right corner', 'Bottom right corner', 'Bottom left corner'];
let root = null;
let poly = null;
let handles = [];
let rafId = null;
let lastSig = '';
let dragging = -1;

function build() {
  const frame = document.getElementById('state-video');
  if (!frame) return false;
  root = document.createElement('div');
  root.id = 'surface-overlay';
  root.className = 'surface-overlay';
  root.hidden = true;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 1 1');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.classList.add('surface-overlay-lines');
  poly = document.createElementNS(SVG_NS, 'polygon');
  poly.setAttribute('vector-effect', 'non-scaling-stroke');
  poly.classList.add('surface-quad');
  svg.appendChild(poly);
  root.appendChild(svg);
  handles = CORNER_NAMES.map((name, i) => {
    const h = document.createElement('button');
    h.type = 'button';
    h.className = 'surface-handle';
    h.id = `surface-handle-${i}`;
    h.setAttribute('aria-label', `${name}. Drag it, or use the arrow keys, onto the surface's corner.`);
    h.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      dragging = i;
      try { h.setPointerCapture(e.pointerId); } catch { /* fine */ }
    });
    h.addEventListener('pointermove', (e) => {
      if (dragging !== i) return;
      moveCornerTo(i, e.clientX, e.clientY);
    });
    const end = () => { dragging = -1; };
    h.addEventListener('pointerup', end);
    h.addEventListener('pointercancel', end);
    // Fine placing from the keyboard: arrows move it a little, Shift more.
    h.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      const mark = appState.surfaceMark;
      if (!d || !mark) return;
      e.preventDefault();
      const r = root.getBoundingClientRect();
      const placement = currentPlacement(getTimelineTime());
      const at = videoToComposition({ x: mark.corners[i][0], y: mark.corners[i][1] }, placement);
      const step = e.shiftKey ? 10 : 1;
      moveCornerTo(i, r.left + at.x * r.width + d[0] * step, r.top + at.y * r.height + d[1] * step);
    });
    root.appendChild(h);
    return h;
  });
  // While marking, the frame is ours: a tap off the handles does nothing.
  root.addEventListener('pointerdown', (e) => { if (appState.surfaceMark) { e.stopPropagation(); e.preventDefault(); } });
  frame.appendChild(root);
  return true;
}

function moveCornerTo(i, clientX, clientY) {
  const rect = root.getBoundingClientRect();
  const v = compositionToVideo(screenToComposition({ x: clientX, y: clientY }, rect), currentPlacement(getTimelineTime()));
  moveMarkCorner(i, [v.x, v.y]);
}

function render() {
  if (!root && !build()) return;
  const mark = appState.surfaceMark;
  const time = getTimelineTime();
  let quad = null;
  if (mark) {
    const placement = currentPlacement(time);
    quad = mark.corners.map(([x, y]) => { const p = videoToComposition({ x, y }, placement); return [p.x, p.y]; });
  } else {
    const surface = appState.objectsMode ? getSelectedSurface() : null;
    quad = surface ? surfaceOnCanvas(surface, time) : null;
  }
  const on = !!appState.objectsMode && !!quad;
  if (root.hidden === on) root.hidden = !on;
  root.classList.toggle('is-marking', !!mark);
  if (!on) return;
  const sig = JSON.stringify([quad, !!mark]);
  if (sig === lastSig) return;
  lastSig = sig;
  poly.setAttribute('points', quad.map(([x, y]) => `${x},${y}`).join(' '));
  handles.forEach((h, i) => {
    h.hidden = !mark;
    h.style.left = `${quad[i][0] * 100}%`;
    h.style.top = `${quad[i][1] * 100}%`;
  });
}

export function initSurfaceOverlay() {
  const loop = () => {
    render();
    rafId = requestAnimationFrame(loop);
  };
  const start = () => {
    if (appState.objectsMode && !rafId) loop();
    if (!appState.objectsMode && rafId) { cancelAnimationFrame(rafId); rafId = null; render(); }
  };
  subscribe('objectsMode', start);
  start();
}
