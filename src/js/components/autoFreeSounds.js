/**
 * AUTOMATIC SOUNDS FROM THE FREE LIBRARY (V2.9.57; the rules in
 * shared/soundSource.js).
 *
 * When the automatic sounds come from the free library, alone or with BHYND's,
 * applySemanticEvents (audioTimeline.js) hands over the moments it has no
 * choice for yet. They are sent to the server in one request
 * (POST /api/sounds/choose), each free recording chosen is brought into Media
 * exactly as the Free library tab does it (freeSounds.js takeFreeSound:
 * levelled, its silent start skipped, saved with the project), and the picks
 * are kept and placed.
 *
 * EVERY AUTOMATIC SOUND (V2.9.58): the stand-ins for BHYND's own sounds
 * (templates, edit styles, lists, flashes; autoSoundSource.js) are asked for
 * the same way, whether or not Auto Sound Effects is on.
 *
 * Requests are gathered for a moment first (the emphasis slider asks on every
 * step of a drag), one runs at a time, and a moment whose request failed is
 * not asked for again on this visit until "Try again".
 */
import { create } from 'zustand';
import { appState } from '../state.js';
import { setSoundPickRequester, storeSoundPicks, regenerateAutoSoundEffects, refreshAutoSounds } from './audioTimeline.js';
import { takeFreeSound } from './freeSounds.js';
import { getSoundDefinition } from '../../../shared/soundRegistry.js';
import { MAX_PICK_MOMENTS, soundSourceOf, isKindPickKey } from '../../../shared/soundSource.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const GATHER_MS = 400;
const DOWNLOADS_AT_ONCE = 3;
const toast = (message) => window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: message }));

/** What the Auto Sound Effects card shows: { state: 'idle' | 'working' | 'error', done, total, message, source }. */
export const useSoundPicking = create(() => ({ state: 'idle', done: 0, total: 0, message: '', source: null }));

const waiting = new Map(); // `${source}:${key}` -> { source, moment }
// `${source}:${key}` already asked for on this visit (answered or failed):
// never asked again by itself, so placing can never set off a loop of requests.
const asked = new Set();
let timer = null;
let running = false;

function request(source, moments) {
  for (const moment of moments) {
    const id = `${source}:${moment.key}`;
    if (!asked.has(id)) waiting.set(id, { source, moment });
  }
  if (!waiting.size || running) return;
  clearTimeout(timer);
  timer = setTimeout(run, GATHER_MS);
}
setSoundPickRequester(request);

/** Runs `job` over `items`, a few at once. */
async function inTurns(items, job) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(DOWNLOADS_AT_ONCE, items.length) }, async () => {
    while (next < items.length) await job(items[next++]);
  }));
}

async function run() {
  if (running) return;
  running = true;
  try {
    while (waiting.size) {
      // One source at a time: the current one first.
      const current = soundSourceOf(appState.soundSource);
      const entries = [...waiting.entries()];
      const source = entries.some(([, w]) => w.source === current) ? current : entries[0][1].source;
      const batch = entries.filter(([, w]) => w.source === source).slice(0, MAX_PICK_MOMENTS);
      batch.forEach(([id]) => waiting.delete(id));
      // A source given up on in the meantime is not fetched for; nor are the
      // moments of what is said once Auto Sound Effects is off.
      const moments = batch.map(([, w]) => w.moment).filter((m) => appState.autoSoundEffects || isKindPickKey(m.key));
      if (source !== current || !moments.length) continue;
      await choose(source, moments);
    }
  } finally {
    running = false;
  }
}

async function choose(source, moments) {
  moments.forEach((m) => asked.add(`${source}:${m.key}`));
  const total = moments.length;
  useSoundPicking.setState({ state: 'working', done: 0, total, message: '', source });
  try {
    let response;
    try {
      response = await fetch(`${API_BASE_URL}/api/sounds/choose`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, moments })
      });
    } catch {
      throw new Error('The free library could not be reached. Check your connection and try again.');
    }
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(answer.message || 'Free sounds could not be chosen just now. Try again in a moment.');

    const picks = {};
    let done = 0;
    let lost = 0;
    const tick = () => useSoundPicking.setState({ done: ++done });
    await inTurns(Array.isArray(answer.picks) ? answer.picks : [], async (pick) => {
      if (!pick?.key) return tick();
      if (pick.kind === 'free' && pick.sound?.file) {
        try {
          const taken = await takeFreeSound(pick.sound);
          if (taken) {
            picks[pick.key] = {
              kind: 'free',
              soundId: taken.soundId,
              volume: taken.volume,
              trimStart: taken.trimStart,
              name: getSoundDefinition(taken.soundId).label || pick.sound.name,
              duration: getSoundDefinition(taken.soundId).duration ?? pick.sound.seconds ?? null
            };
          }
        } catch {
          // Its file did not come: asked for again on the next visit (or Try
          // again), silent until then.
          lost++;
        }
      } else if (pick.kind === 'bhynd' && typeof pick.soundId === 'string') picks[pick.key] = { kind: 'bhynd', soundId: pick.soundId };
      else picks[pick.key] = { kind: 'none' };
      tick();
    });
    // A moment the answer said nothing about: nothing was chosen for it.
    moments.forEach((m) => { if (!(m.key in picks) && !(answer.picks || []).some((p) => p?.key === m.key && p.kind === 'free')) picks[m.key] = { kind: 'none' }; });
    storeSoundPicks(source, picks);
    const found = Object.values(picks).filter((p) => p.kind === 'free').length;
    useSoundPicking.setState({ state: 'idle', message: '' });
    const lostNote = lost ? `${lost} free sound${lost === 1 ? '' : 's'} could not be downloaded. Use Try again in a moment.` : '';
    if (lost) useSoundPicking.setState({ state: 'error', message: lostNote, source });
    if (source === 'free') {
      toast(found
        ? `${found} free sound${found === 1 ? '' : 's'} found and placed.${lost ? ` ${lostNote}` : ''}`
        : lost ? lostNote : 'Nothing in the free library fitted these moments, so they stay silent.');
    } else if (lost) toast(lostNote);
  } catch (err) {
    useSoundPicking.setState({ state: 'error', message: err.message, source });
  }
}

/** "Try again": asks again for every moment still without a choice. */
export function retrySoundPicks() {
  asked.clear();
  useSoundPicking.setState({ state: 'idle', message: '' });
  if (appState.autoSoundEffects) regenerateAutoSoundEffects({ recordHistory: false });
  refreshAutoSounds();
}
