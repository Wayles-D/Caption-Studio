/**
 * WHICH PROJECT IS OPEN, in the address (V2.8.0): `?project=<id>`. A reload
 * reopens it, Back returns to the projects home, Forward goes in again.
 *
 * Opening a project from the home screen happens in place (the editor under
 * the home screen is fresh). LEAVING one reloads the page instead: a fresh
 * page is the one reset that provably leaves nothing of the old project
 * behind (players, workers, caches, history). It is saved first, and the
 * intro is skipped.
 */
import { flushProjectSave } from './projectPersistence.js';
import { SKIP_SPLASH_ONCE } from '../components/SplashScreen.jsx';

export function projectIdFromUrl() {
  try { return new URLSearchParams(window.location.search).get('project') || null; } catch { return null; }
}

function urlWith(id) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set('project', id);
  else url.searchParams.delete('project');
  return url;
}

/** The project just opened or created: in the address, as a step Back can undo. */
export function showProjectInUrl(id) {
  if (projectIdFromUrl() === id) return;
  window.history.pushState({ project: id }, '', urlWith(id));
}

/** Forgets the open project in the address without a step (its opening failed). */
export function clearProjectFromUrl() {
  window.history.replaceState(null, '', urlWith(null));
}

function skipIntroOnce() {
  try { window.sessionStorage.setItem(SKIP_SPLASH_ONCE, '1'); } catch { /* the intro just plays */ }
}

/** Saves the open project (with a fresh card picture) and goes to the projects home. */
export async function goToProjectsHome() {
  document.getElementById('preview-video')?.pause();
  await flushProjectSave({ thumbnail: true });
  skipIntroOnce();
  window.location.assign(urlWith(null));
}

let backForwardWired = false;
/** Back and Forward between the home and a project load that page afresh. */
export function reloadOnBackForward() {
  if (backForwardWired) return;
  backForwardWired = true;
  window.addEventListener('popstate', async () => {
    await flushProjectSave({ thumbnail: true });
    skipIntroOnce();
    window.location.reload();
  });
}
