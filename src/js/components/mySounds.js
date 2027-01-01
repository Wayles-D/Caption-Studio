/**
 * MY SOUNDS (V2.9.143): sound effects kept for every project, on this device,
 * like your styles and motions (src/js/deviceLibrary.js). A sound effect made
 * with your own ElevenLabs account is kept by itself, since it was paid for;
 * any other sound effect in Media is kept with its bookmark. Private to you:
 * never uploaded, and never part of the sounds the app comes with.
 *
 * A project opened here brings the made ones it holds with it, so a project
 * file from another computer brings its sounds too. One you took out stays out
 * (`gone`), even when a project that holds it is opened again.
 */
import { deviceCollection } from '../deviceLibrary.js';
import { appState, subscribe } from '../state.js';
import { getSavedAudioFile } from '../projectPersistence.js';
import { importMediaFiles, placeMediaItem } from './mediaLibrary.js';

const read = (raw) => {
  if (!raw?.id) return null;
  if (raw.gone) return { id: raw.id, gone: true };
  return raw.blob instanceof Blob ? { ...raw, name: String(raw.name || 'Sound'), duration: Number(raw.duration) || null } : null;
};
const sounds = deviceCollection('sound', read);

// The same sound is the same sound in every project: known by its contents.
async function printOf(blob) {
  const bytes = await blob.arrayBuffer();
  if (globalThis.crypto?.subtle) return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${bytes.byteLength}`;
}

let cache = { from: null, list: [] };
/** The kept sounds, newest first. */
export function mySounds() {
  const from = sounds.list();
  if (cache.from !== from) cache = { from, list: from.filter((s) => !s.gone).sort((a, b) => (b.created || 0) - (a.created || 0)) };
  return cache.list;
}
export const subscribeMySounds = sounds.subscribe;

/** Which Media items are kept: assetId → the kept sound's id. */
const keptAs = new Map();
export const keptId = (assetId) => { const id = keptAs.get(assetId); return id && mySounds().some((s) => s.id === id) ? id : null; };

/** Keeps a sound of this project. `auto`: not one that was taken out before. Resolves true when the device kept it. */
export async function keepSound(item, { auto = false } = {}) {
  const blob = await getSavedAudioFile(item?.assetId).catch(() => null);
  if (!blob) return false;
  await sounds.ready();
  const id = await printOf(blob);
  keptAs.set(item.assetId, id);
  const had = sounds.list().find((s) => s.id === id);
  if (had && (!had.gone || auto)) return !had.gone;
  return sounds.put({ id, name: item.name.replace(/\.(mp3|wav|m4a|aac|ogg|flac)$/i, ''), duration: item.duration ?? null, madeWith: item.madeWith || null, created: Date.now(), blob });
}

/** Takes one out, for good. Projects that use it keep it. */
export const dropSound = (id) => sounds.put({ id, gone: true, created: Date.now() });

/** Puts a kept sound in this project at the playhead, bringing it into Media the first time. */
export async function useMySound(sound, place = {}) {
  let item = (appState.mediaLibrary || []).find((i) => i.assetId && (i.mySound === sound.id || keptAs.get(i.assetId) === sound.id));
  if (!item) {
    const ext = { 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/flac': 'flac' }[sound.blob.type] || 'mp3';
    [item] = await importMediaFiles([new File([sound.blob], `${sound.name}.${ext}`, { type: sound.blob.type || 'audio/mpeg' })], { details: { role: 'sfx', mySound: sound.id, ...(sound.madeWith ? { madeWith: sound.madeWith } : {}) } });
    if (!item) return null;
    keptAs.set(item.assetId, sound.id);
  }
  return placeMediaItem(item, { ...place, lane: 'sfx' });
}

// ── The made ones, kept by themselves ────────────────────────────────────────
const looked = new Set();
function keepMade() {
  (appState.mediaLibrary || []).forEach((item) => {
    if (item.kind !== 'audio' || looked.has(item.assetId)) return;
    if (item.mySound) { looked.add(item.assetId); keptAs.set(item.assetId, item.mySound); return; }
    if (item.role !== 'sfx' || item.madeWith !== 'elevenlabs') return;
    looked.add(item.assetId);
    // Its file can still be on its way to this device: one more look.
    keepSound(item, { auto: true }).then((ok) => { if (!ok && !keptAs.has(item.assetId)) setTimeout(() => keepSound(item, { auto: true }).catch(() => {}), 2000); }).catch(() => {});
  });
}
let watching = false;
/** Started with the editor (Media is always there). */
export function watchMadeSounds() {
  if (watching) return;
  watching = true;
  subscribe('mediaLibrary', keepMade);
  keepMade();
}
