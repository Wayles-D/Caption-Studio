/**
 * MOTION STUDIO'S ADDRESS (V2.9.33): `?project=<id>&studio=<motion id>`.
 *
 * Motion Studio is a page of its own over the same project: the same motion,
 * the same Undo history, saved and exported as before. Its address means a
 * reload stays on it, a link opens it, and the browser's Back returns to the
 * editor (and Forward goes back in) without reloading anything: see
 * onSameProjectStep in ./projectRoute.js.
 *
 * While the page is open the motion stays selected (its handles are on the
 * video), and Delete / Esc act on the page, not on the editor behind it.
 */
import { appState, subscribe } from './state.js';
import { onSameProjectStep } from './projectRoute.js';
import { useMotionStudioStore } from '../store/motionStudioStore.js';
import { getMotionLayer, selectMotionLayer, unlockMotionParts } from './components/motionLayers.js';

export function studioIdFromUrl() {
  try { return new URLSearchParams(window.location.search).get('studio') || null; } catch { return null; }
}

function urlWithStudio(id) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set('studio', id);
  else url.searchParams.delete('studio');
  return url;
}

// True when this page put the studio step into the history (so leaving can
// be the browser's own Back, and Forward goes in again).
let steppedIn = false;

function show(id) {
  useMotionStudioStore.setState({ layerId: id || null });
  if (id && getMotionLayer(id)) {
    selectMotionLayer(id);
    // In the Studio nothing is locked: a ready-made motion opens as its parts.
    unlockMotionParts(id);
  }
}

/** Opens Motion Studio on a motion (a step Back can undo). */
export function openMotionStudio(id) {
  if (!id || !getMotionLayer(id)) return false;
  if (studioIdFromUrl() !== id) {
    window.history.pushState({ ...(window.history.state || {}), studio: id }, '', urlWithStudio(id));
    steppedIn = true;
  }
  show(id);
  return true;
}

/** Back to the editor, at the same playhead, with the motion still selected. */
export function closeMotionStudio() {
  if (!useMotionStudioStore.getState().layerId && !studioIdFromUrl()) return;
  if (steppedIn) {
    steppedIn = false;
    // The browser's own Back: the popstate below switches the page.
    window.history.back();
    return;
  }
  // Opened by a reload or a link: there is no editor step behind it.
  window.history.replaceState(window.history.state, '', urlWithStudio(null));
  show(null);
}

/** Forgets the studio without a step (its motion is gone). */
export function dropMotionStudio() {
  steppedIn = false;
  window.history.replaceState(window.history.state, '', urlWithStudio(null));
  show(null);
}

export function isMotionStudioOpen() {
  return !!useMotionStudioStore.getState().layerId;
}

let wired = false;
/** Reads the address once (a reload on the page) and follows Back / Forward. */
export function initMotionStudioRoute() {
  if (wired) return;
  wired = true;
  useMotionStudioStore.setState({ layerId: studioIdFromUrl() });
  onSameProjectStep(() => {
    const id = studioIdFromUrl();
    if (!id) steppedIn = false;
    show(id);
  });
  // The page edits ONE motion: picking something else on the video while it
  // is open (or clicking the empty video) keeps that motion picked.
  subscribe('selectedMotionLayerId', () => {
    const id = useMotionStudioStore.getState().layerId;
    if (id && appState.selectedMotionLayerId !== id && getMotionLayer(id)) {
      queueMicrotask(() => {
        if (useMotionStudioStore.getState().layerId === id && appState.selectedMotionLayerId !== id && getMotionLayer(id)) selectMotionLayer(id);
      });
    }
  });
}
