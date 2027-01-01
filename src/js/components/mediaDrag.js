/**
 * DRAGGING MEDIA IN (V2.9.26): a tile from the Media panel — or a file
 * straight from the computer — dropped onto the video (placed at the
 * playhead, a picture centred where it landed) or onto the timeline (placed
 * at that moment). Pointer events, so a mouse and a finger on a tablet drag
 * the same way; on touch the drag starts after a short hold, so the panel
 * still scrolls under a swipe.
 *
 * While dragging, the video glows where it would land, and on the timeline a
 * line with the time shows the exact moment.
 */
import { getTimelineTime, getTimelineDuration } from '../timelineClock.js';
import { placeMediaItem, importMediaFiles, bringIn } from './mediaLibrary.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const inside = (r, x, y) => r && r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

function clock(t) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

/** Where a drop at this point would go: { type: 'video', x, y, time } | { type: 'timeline', time } | { type: 'media' } | null. */
export function dropTargetAt(x, y) {
  const under = document.elementFromPoint(x, y);
  if (under?.closest?.('#media-panel')) return { type: 'media' };
  const frame = document.getElementById('state-video');
  const fr = frame?.getBoundingClientRect();
  if (inside(fr, x, y)) {
    return { type: 'video', x: clamp(((x - fr.left) / fr.width) * 100, 0, 100), y: clamp(((y - fr.top) / fr.height) * 100, 0, 100), time: getTimelineTime() };
  }
  const scroll = document.getElementById('timeline-scroll');
  const sr = scroll?.getBoundingClientRect();
  if (!inside(sr, x, y)) return null;
  // Every lane track shares the ruler's axis: any visible one gives the time.
  const track = [...document.querySelectorAll('.timeline-lane-track')].map((t) => t.getBoundingClientRect()).find((r) => r.width > 0);
  if (!track || x < Math.max(sr.left, track.left)) return null;
  const time = clamp(((x - track.left) / track.width) * getTimelineDuration(), 0, getTimelineDuration());
  // ...and which lane: a sound dropped on the SFX or Audio lane becomes that kind (V2.9.28).
  const lane = under?.closest?.('[data-lane]')?.dataset.lane || null;
  return { type: 'timeline', time, lane, lineX: x, top: sr.top, bottom: sr.bottom };
}

// ── What it looks like while dragging ────────────────────────────────────────
let line = null;
function showTarget(target) {
  document.querySelector('.phone-frame')?.classList.toggle('is-media-drop', target?.type === 'video');
  document.getElementById('media-panel')?.classList.toggle('is-file-over', target?.type === 'media');
  if (target?.type !== 'timeline') { line?.remove(); line = null; return; }
  if (!line) {
    line = document.createElement('div');
    line.className = 'media-drop-line';
    line.setAttribute('aria-hidden', 'true');
    line.innerHTML = '<span class="media-drop-time"></span>';
    document.body.appendChild(line);
  }
  line.style.left = `${target.lineX}px`;
  line.style.top = `${target.top}px`;
  line.style.height = `${target.bottom - target.top}px`;
  line.firstChild.textContent = clock(target.time);
}

/** Where it goes, in words, for screen readers and the ghost. */
const placeFor = (target) => (target.type === 'video' || target.type === 'timeline'
  ? { time: target.time, ...(target.type === 'video' ? { x: target.x, y: target.y } : {}), ...(target.lane ? { lane: target.lane } : {}) }
  : null);

// ── A tile dragged out of the panel ──────────────────────────────────────────
const HOLD_MS = 280;
const MOVE_PX = 6;

/**
 * Starts watching a press on a tile: a mouse drags once it moves a few
 * pixels; a finger once it has held still a moment. A press that never
 * becomes a drag is left alone (a click, a scroll).
 */
export function pressMediaTile(item, event, ghostSource) {
  if (event.button != null && event.button !== 0) return;
  const touch = event.pointerType === 'touch' || event.pointerType === 'pen';
  const start = { x: event.clientX, y: event.clientY };
  let dragging = false;
  let ghost = null;
  let target = null;
  let holdTimer = null;

  const begin = () => {
    dragging = true;
    ghost = document.createElement('div');
    ghost.className = 'media-drag-ghost';
    ghost.setAttribute('aria-hidden', 'true');
    if (ghostSource) ghost.appendChild(ghostSource.cloneNode(true));
    document.body.appendChild(ghost);
    document.body.classList.add('is-media-dragging');
    move({ clientX: start.x, clientY: start.y });
  };
  const move = (e) => {
    if (!dragging) {
      if (touch) { if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cleanup(); return; }
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < MOVE_PX) return;
      begin();
    }
    ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    target = dropTargetAt(e.clientX, e.clientY);
    ghost.classList.toggle('is-placeable', !!placeFor(target || {}));
    showTarget(target);
  };
  const up = () => {
    const place = dragging && target ? placeFor(target) : null;
    cleanup();
    if (place) placeMediaItem(item, place);
  };
  // A finger dragging must not also scroll the page or the panel.
  const blockScroll = (e) => { if (dragging) e.preventDefault(); };
  function cleanup() {
    clearTimeout(holdTimer);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cleanup);
    window.removeEventListener('touchmove', blockScroll);
    ghost?.remove();
    ghost = null;
    showTarget(null);
    document.body.classList.remove('is-media-dragging');
    dragging = false;
  }
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cleanup);
  window.addEventListener('touchmove', blockScroll, { passive: false });
  if (touch) holdTimer = setTimeout(begin, HOLD_MS);
}

// ── Files dropped from the computer ──────────────────────────────────────────
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');

/**
 * Lets files from the computer be dropped onto the Media panel (brought in),
 * the video or the timeline (brought in and placed there). Returns the stop.
 */
export function listenForFileDrops() {
  const over = (e) => {
    if (!hasFiles(e)) return;
    const target = dropTargetAt(e.clientX, e.clientY);
    showTarget(target);
    if (target) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }
  };
  const leave = (e) => { if (!e.relatedTarget) showTarget(null); };
  const drop = (e) => {
    if (!hasFiles(e)) return;
    const target = dropTargetAt(e.clientX, e.clientY);
    showTarget(null);
    if (!target) return;
    e.preventDefault();
    if (target.type === 'media') { bringIn(e.dataTransfer.files); return; }
    importMediaFiles(e.dataTransfer.files, { place: placeFor(target) });
  };
  window.addEventListener('dragover', over);
  window.addEventListener('dragleave', leave);
  window.addEventListener('drop', drop);
  return () => {
    window.removeEventListener('dragover', over);
    window.removeEventListener('dragleave', leave);
    window.removeEventListener('drop', drop);
  };
}
