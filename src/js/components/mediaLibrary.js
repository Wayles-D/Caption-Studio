/**
 * THE MEDIA PANEL's library (V2.9.26, src/components/MediaPanel.jsx): the
 * pictures, video clips and sounds brought into this project — placed or
 * not — and the one way each is placed:
 *
 *   a picture  → an image layer at that time (centred where it was dropped)
 *   a sound    → an audio clip at that time
 *   a clip     → a b-roll scene at that time: it plays over the video for
 *                its length, muted, while the voice carries on
 *
 * Importing uses each kind's own import (the same uploads and saved copies
 * the timeline's + buttons use), so a placed item is exactly what those make.
 * The list is saved with the project (appState.mediaLibrary, not undoable);
 * what the project already uses is listed too, so an older project's Media
 * is never empty.
 */
import { create } from 'zustand';
import { appState, updateState, asOneUndo, subscribe } from '../state.js';
import { getTimelineTime, getTimelineDuration } from '../timelineClock.js';
import { importImageAsset, placeImageAsset, getImagePicture, getImagePictureUrl } from './imageLayers.js';
import { importAudioAsset, AUDIO_ACCEPT } from './audioImport.js';
import { addAudioTrack, addSoundEvent } from './audioTimeline.js';
import { userSoundId, userSoundAssetId, registerUserSound, getSoundDefinition } from '../../../shared/soundRegistry.js';
import { importClipAsset } from './sceneClips.js';
import { addInterlude } from './textElements.js';
import { getSavedAudioFile, getSavedClipFile } from '../projectPersistence.js';
import { extractThumbnails } from './filmstrip.js';
import { getWaveformPeaks } from './audioWaveform.js';
import { IMAGE_ACCEPT } from '../../../shared/imageFormats.js';
import { motionLayerPictureAssets } from '../../../shared/motionLayer.js';
import { graphicLayerPictureAssets } from '../../../shared/graphicLayer.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const toast = (message) => window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: message }));

/** What the Import button's picker accepts: every picture, clip and sound the app takes. */
export const MEDIA_ACCEPT = `${IMAGE_ACCEPT},video/*,${AUDIO_ACCEPT}`;

/** 'image' | 'video' | 'audio' for a file, or null when it is none of them. */
export function kindOfFile(file) {
  const type = (file?.type || '').toLowerCase();
  const ext = (file?.name || '').toLowerCase().split('.').pop();
  if (type.startsWith('video/') || ['mp4', 'mov', 'm4v', 'webm', 'mkv'].includes(ext)) return 'video';
  if (type.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'].includes(ext)) return 'audio';
  if (type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'avif', 'tif', 'tiff', 'svg', 'bmp'].includes(ext)) return 'image';
  return null;
}

// ── The list ─────────────────────────────────────────────────────────────────
const newId = () => `med_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// ── Music and sound effects (V2.9.28) ──────────────────────────────────────
/** A sound up to this long comes in as a sound effect; longer, as music. */
export const SFX_MAX_SECONDS = 10;

/** 'sfx' | 'music' for a sound (its own choice, else by its length); null for a picture or clip. */
export function roleOf(item) {
  if (item?.kind !== 'audio') return null;
  if (item.role === 'sfx' || item.role === 'music') return item.role;
  return Number(item.duration) > 0 && Number(item.duration) <= SFX_MAX_SECONDS ? 'sfx' : 'music';
}

/** Switches a sound between music and sound effect (the tile's switch). */
export function setMediaRole(item, role) {
  const own = appState.mediaLibrary || [];
  const next = own.some((i) => i.id === item.id)
    ? own.map((i) => (i.id === item.id ? { ...i, role } : i))
    // One the project uses but Media did not list yet: listed now, with its choice.
    : [{ ...item, id: newId(), addedAt: Date.now(), role }, ...own];
  updateState({ mediaLibrary: next }, { recordHistory: false });
}

let derivedCache = { key: null, items: [] };
/** What the project already uses, as Media items (an older project's, or one placed before it was listed). */
function itemsInUse() {
  const { imageLayers = [], audioTracks = [], textElements = [], soundEvents = [], motionLayers = [], graphicLayers = [] } = appState;
  if (derivedCache.key && derivedCache.key[0] === imageLayers && derivedCache.key[1] === audioTracks && derivedCache.key[2] === textElements && derivedCache.key[3] === soundEvents && derivedCache.key[4] === motionLayers && derivedCache.key[5] === graphicLayers) return derivedCache.items;
  const items = [];
  // Your own sounds used as sound effects (V2.9.28).
  soundEvents.forEach((e) => {
    const assetId = userSoundAssetId(e.soundId);
    if (assetId) items.push({ id: `asset:${assetId}`, kind: 'audio', role: 'sfx', name: getSoundDefinition(e.soundId).label, assetId, duration: getSoundDefinition(e.soundId).duration ?? null });
  });
  imageLayers.forEach((l) => items.push({ id: `asset:${l.assetId}`, kind: 'image', name: l.name || 'Picture', assetId: l.assetId, width: l.naturalWidth, height: l.naturalHeight, ...(l.animation ? { animation: l.animation } : {}) }));
  audioTracks.forEach((t) => t.assetId && items.push({ id: `asset:${t.assetId}`, kind: 'audio', role: 'music', name: t.name || 'Sound', assetId: t.assetId, duration: t.duration ?? null, url: t.url }));
  textElements.forEach((el) => {
    const bg = el.background;
    if (bg?.type === 'clip' && bg.assetId) items.push({ id: `asset:${bg.assetId}`, kind: 'video', name: bg.name || 'Clip', assetId: bg.assetId, duration: bg.duration ?? null });
  });
  // Pictures shown by Motion Studio parts (V2.9.34).
  motionLayerPictureAssets(motionLayers).forEach(({ assetId }) => items.push({ id: `asset:${assetId}`, kind: 'image', name: 'Picture', assetId }));
  // ...and the photo cards' and logo outros' pictures (V2.9.44).
  graphicLayerPictureAssets(graphicLayers).forEach(({ assetId }) => items.push({ id: `asset:${assetId}`, kind: 'image', name: 'Picture', assetId }));
  derivedCache = { key: [imageLayers, audioTracks, textElements, soundEvents, motionLayers, graphicLayers], items };
  return items;
}

let listCache = { key: null, items: [] };
/** Every Media item, newest first: imported ones, then whatever else the project uses. */
export function getMediaItems() {
  const own = appState.mediaLibrary || [];
  const used = itemsInUse();
  if (listCache.key && listCache.key[0] === own && listCache.key[1] === used) return listCache.items;
  const seen = new Set(own.map((i) => i.assetId));
  const items = [...own, ...used.filter((i) => !seen.has(i.assetId) && seen.add(i.assetId))];
  listCache = { key: [own, used], items };
  return items;
}

let usedCache = { key: null, set: new Set() };
/** The assets placed somewhere in the video now. */
export function usedAssetIds() {
  const used = itemsInUse();
  if (usedCache.key === used) return usedCache.set;
  usedCache = { key: used, set: new Set(used.map((i) => i.assetId)) };
  return usedCache.set;
}

/** Takes an imported item out of Media (only one not placed anywhere: the video keeps what it uses). */
export function removeMediaItem(id) {
  updateState({ mediaLibrary: (appState.mediaLibrary || []).filter((i) => i.id !== id) }, { recordHistory: false });
}

// ── Importing ────────────────────────────────────────────────────────────────
/** Files being brought in now, for the panel's placeholder tiles. */
export const useMediaImports = create(() => ({ pending: [] }));

async function importOne(file) {
  const kind = kindOfFile(file);
  if (!kind) throw new Error(`"${file.name}" is not a picture, a video clip or a sound, so it cannot go in Media.`);
  if (kind === 'image') {
    const a = await importImageAsset(file);
    return { kind, name: a.name, assetId: a.assetId, width: a.width, height: a.height, ...(a.animation ? { animation: a.animation } : {}) };
  }
  if (kind === 'audio') {
    const a = await importAudioAsset(file);
    audioUrls.set(a.assetId, a.url);
    return { kind, name: a.name, assetId: a.assetId, duration: a.duration };
  }
  const a = await importClipAsset(file);
  if (a.trimmed) toast(`"${file.name}" is longer than a minute: its first minute is kept.`);
  return { kind, name: a.name, assetId: a.assetId, width: a.width, height: a.height, duration: a.duration };
}

/**
 * Brings files into Media, one after another (each its own upload), each
 * listed as soon as it is in. With `place`, each is also placed as it
 * arrives — a file dropped straight onto the video or the timeline. Returns
 * the items brought in (each also carrying `details`); a file that fails is said in plain words and skipped.
 */
export async function importMediaFiles(files, { place = null, details = null } = {}) {
  const list = [...(files || [])];
  const done = [];
  for (const file of list) {
    const ticket = { id: newId(), name: file.name, kind: kindOfFile(file) || 'image' };
    useMediaImports.setState((s) => ({ pending: [...s.pending, ticket] }));
    try {
      const item = { id: newId(), addedAt: Date.now(), ...(await importOne(file)), ...(details || {}) };
      updateState({ mediaLibrary: [item, ...(appState.mediaLibrary || [])] }, { recordHistory: false });
      done.push(item);
      if (place) placeMediaItem(item, place);
    } catch (err) {
      toast(err?.message || `"${file.name}" could not be brought in. Please try again.`);
    } finally {
      useMediaImports.setState((s) => ({ pending: s.pending.filter((p) => p.id !== ticket.id) }));
    }
  }
  return done;
}

/**
 * Files brought into Media with nowhere named for them: a video is asked about
 * first (the next part of the video, or shown over it, joinVideos.js), the rest
 * simply come in.
 */
export async function bringIn(files) {
  const list = [...(files || [])];
  const { askWhere, canAddVideo } = await import('./joinVideos.js');
  const videos = canAddVideo() ? list.filter((f) => kindOfFile(f) === 'video') : [];
  if (videos.length) askWhere(videos, importMediaFiles);
  const rest = list.filter((f) => !videos.includes(f));
  if (rest.length) await importMediaFiles(rest);
}

/** Opens the file picker for Media (several at once). */
export function promptForMedia() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = MEDIA_ACCEPT;
  input.multiple = true;
  input.style.display = 'none';
  document.body.appendChild(input);
  input.addEventListener('change', () => {
    const files = [...(input.files || [])];
    input.remove();
    if (files.length) bringIn(files);
  });
  input.click();
}

// ── Placing ──────────────────────────────────────────────────────────────────
const audioUrls = new Map();
/** A playable URL for a sound in Media — the clip's own, else this device's saved copy — or null when this device has neither. */
export async function audioUrlFor(item) {
  if (item.url) return item.url;
  if (audioUrls.has(item.assetId)) return audioUrls.get(item.assetId);
  const blob = await getSavedAudioFile(item.assetId).catch(() => null);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  audioUrls.set(item.assetId, url);
  return url;
}

/**
 * Places a Media item at timeline time `time` (the playhead by default) —
 * and a picture, at `x`/`y` (% of the canvas) when dropped on the video.
 * One Undo. Returns what was made.
 */
export async function placeMediaItem(item, { time = getTimelineTime(), x = null, y = null, lane = null } = {}) {
  const total = getTimelineDuration();
  const at = Math.max(0, Math.min(time, Math.max(0, total - 0.1)));
  if (item.kind === 'image') {
    return placeImageAsset({ assetId: item.assetId, width: item.width, height: item.height, name: item.name, animation: item.animation || null }, { start: at, x, y });
  }
  if (item.kind === 'audio') {
    const url = await audioUrlFor(item);
    if (!url) { toast(`"${item.name}" is not saved on this device. Import it again to use it here.`); return null; }
    // Dropped on the SFX or Audio lane, it becomes that kind, whatever its tile says.
    const role = lane === 'sfx' ? 'sfx' : lane === 'audio' ? 'music' : roleOf(item);
    if (role === 'sfx') {
      // A sound effect on the SFX lane, like the library's own (shared/soundRegistry.js user sounds).
      registerUserSound({ assetId: item.assetId, name: item.name, duration: item.duration, url });
      return addSoundEvent(userSoundId(item.assetId), at, { volume: 1, userSound: { name: item.name, duration: item.duration ?? null } });
    }
    return addAudioTrack({ name: item.name, assetId: item.assetId, url, duration: item.duration ?? null }, { startTime: at });
  }
  // A clip: a b-roll scene for its own length (never past the end).
  const length = Math.max(0.5, Math.min(item.duration || 3, total > 0 ? total - at : item.duration || 3));
  let scene = null;
  asOneUndo(() => {
    scene = addInterlude({ start: at, end: at + length, text: '', background: { type: 'clip', assetId: item.assetId, duration: item.duration ?? null, name: item.name } });
  });
  return scene;
}

// ── Thumbnails ───────────────────────────────────────────────────────────────
/** Each item's picture for its tile: { url } (a picture, a clip's frame), { frames } (a clip's strip for scrubbing), { peaks } (a sound). */
export const useMediaThumbs = create(() => ({ thumbs: {} }));
const asked = new Set();
const setThumb = (assetId, patch) => useMediaThumbs.setState((s) => ({ thumbs: { ...s.thumbs, [assetId]: { ...(s.thumbs[assetId] || {}), ...patch } } }));

async function clipUrl(assetId) {
  const blob = await getSavedClipFile(assetId).catch(() => null);
  return blob ? URL.createObjectURL(blob) : `${API_BASE_URL}/api/upload/clip/${encodeURIComponent(assetId)}`;
}

/** Starts making an item's tile picture, once. */
export function ensureMediaThumb(item) {
  if (!item?.assetId || asked.has(item.assetId)) return;
  asked.add(item.assetId);
  if (item.kind === 'image') {
    const ready = () => { const url = getImagePictureUrl(item.assetId); if (url) setThumb(item.assetId, { url }); return !!url; };
    if (!ready()) {
      getImagePicture(item.assetId);
      // The picture loads from this device's saved copy; its URL appears once it has.
      let tries = 0;
      const wait = setInterval(() => { if (ready() || ++tries > 40) clearInterval(wait); }, 250);
    }
  } else if (item.kind === 'video') {
    clipUrl(item.assetId).then((src) => extractThumbnails(src, { count: 8, tileWidthPx: 160 }))
      .then(({ tiles }) => {
        const frames = tiles.map((t) => t.url).filter(Boolean);
        if (frames.length) setThumb(item.assetId, { url: frames[Math.min(1, frames.length - 1)], frames });
      })
      .catch(() => {});
  } else if (item.kind === 'audio') {
    audioUrlFor(item).then((url) => (url ? getWaveformPeaks(url) : null)).then((peaks) => { if (peaks) setThumb(item.assetId, { peaks }); }).catch(() => {});
  }
}

// ── Your sounds as sound effects, playable in this browser ────────────────────
// A sound effect made from one of your sounds needs a playable URL here: this
// device's saved copy, found once per sound — after a reload too. The SFX lane
// is redrawn once a URL arrives, so its waveform appears.
const urlAsked = new Set();
function findUserSoundUrls() {
  (appState.soundEvents || []).forEach((e) => {
    const assetId = userSoundAssetId(e.soundId);
    if (!assetId) return;
    // Its name and length, from the sound effect itself: a reopened project's
    // effects are not read through normalizeSoundEvent, which registers them.
    if (e.userSound && !getSoundDefinition(e.soundId).duration) registerUserSound({ assetId, name: e.userSound.name, duration: e.userSound.duration });
    if (urlAsked.has(assetId) || getSoundDefinition(e.soundId).url) return;
    urlAsked.add(assetId);
    audioUrlFor({ assetId }).then((url) => {
      if (!url) return;
      registerUserSound({ assetId, url });
      updateState({ soundEvents: [...(appState.soundEvents || [])] }, { recordHistory: false });
    });
  });
}
subscribe('soundEvents', findUserSoundUrls);
findUserSoundUrls();
