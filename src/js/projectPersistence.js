/**
 * Keeps every project across a reload — a LIBRARY of them (V2.8.0).
 *
 * Before this, closing or reloading the tab lost everything — captions,
 * edits, sound effects, overlays, cinematic text — because the project only
 * ever lived in memory, and the preview played the video from an in-memory
 * blob URL that dies with the page. V1 then kept ONE project; starting
 * another threw it away. Now each upload is its own project, kept until it is
 * deleted, and the app home (src/components/home/AppHome.jsx) lists them.
 *
 * What is saved, in this browser's IndexedDB (database `bhynd`, version 2):
 *   - `projects`: a small card per project (name, dates, length, a preview
 *     picture) — all the home screen reads, so it opens fast;
 *   - `docs`: each project's document (state.js's getProjectSnapshot),
 *     re-saved a moment after every change to the OPEN project;
 *   - `files`: each project's ORIGINAL video, editing proxy, imported audio,
 *     pictures and analysis masks, as Blobs, every key prefixed with its
 *     project's id (`<id>|video:<baseName>`) — deleting one project removes
 *     exactly its own files. The preview plays from these, and they can be
 *     sent back to the server if it has since deleted its copy (it purges
 *     uploads after 30 minutes; see ensureServerHasProjectFiles).
 *
 * Version 1 kept the single project under `project/current`; opening the
 * database upgrades it in place into the library's first project, its files
 * re-keyed, nothing lost.
 *
 * The open project is named in the address (`?project=<id>`), so a reload
 * reopens it and Back returns to the home screen.
 *
 * IndexedDB rather than localStorage because a video is far too big for
 * localStorage, and because it stores Blobs natively. Every call degrades to
 * a no-op if IndexedDB is unavailable (a private window, a blocked origin) —
 * the editor works exactly as it did before, it just doesn't remember.
 */
import { getSessionUser, isSimulatedId, REAL_ACCOUNTS } from './auth.js';
import { withCurrentSounds, withoutAutomaticPops } from '../../shared/soundProfiles.js';
import { appState, subscribe, getProjectSnapshot, restoreProjectSnapshot } from './state.js';
import { userSoundAssetId } from '../../shared/soundRegistry.js';
import { scenePictureAssets, sceneClipAssets } from '../../shared/scene.js';
import { motionLayerPictureAssets } from '../../shared/motionLayer.js';
import { graphicLayerPictureAssets } from '../../shared/graphicLayer.js';
import { packProject, unpackProject, PROJECT_FILE_EXTENSION } from './projectFile.js';

const DB_NAME = 'bhynd';
const DB_VERSION = 2;
const PROJECT_STORE = 'projects';
const DOC_STORE = 'docs';
const FILE_STORE = 'files';
// Version 1's single-project store, migrated and then removed.
const LEGACY_DOC_STORE = 'project';
const LEGACY_DOC_KEY = 'current';
const SAVE_DELAY_MS = 600;
// The card's preview picture is refreshed at most this often while editing
// (and always when leaving the project).
const THUMB_EVERY_MS = 15000;
const THUMB_WIDTH = 360;
export const NAME_MAX = 60;

export const newProjectId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** "My video.mp4" → "My video", trimmed to fit a project name. */
export function nameFromFile(fileName) {
  const name = String(fileName || '').replace(/\.[a-z0-9]{2,5}$/i, '').trim();
  return (name || 'Untitled project').slice(0, NAME_MAX);
}

function cardFromDoc(id, doc) {
  const at = doc.savedAt || Date.now();
  return {
    id,
    name: nameFromFile(doc.uploadedFile?.name),
    createdAt: at,
    updatedAt: at,
    duration: Number(doc.videoDuration) || null,
    demo: !!doc.uploadedFile?.demo,
    thumbnail: null
  };
}

// VERSION 1 → 2: the one saved project becomes the library's first, inside
// the upgrade's own transaction (so it is all-or-nothing), and its files are
// re-keyed under its id. An empty version 1 simply drops its leftover files.
function migrateLegacyProject(db, tx) {
  const id = newProjectId();
  const files = tx.objectStore(FILE_STORE);
  const get = tx.objectStore(LEGACY_DOC_STORE).get(LEGACY_DOC_KEY);
  get.onsuccess = () => {
    const doc = get.result;
    db.deleteObjectStore(LEGACY_DOC_STORE);
    if (!doc?.baseName) { files.clear(); return; }
    tx.objectStore(DOC_STORE).put(doc, id);
    tx.objectStore(PROJECT_STORE).put(cardFromDoc(id, doc), id);
    files.openCursor().onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor) return;
      const key = String(cursor.key);
      if (!key.startsWith(`${id}|`)) {
        files.put(cursor.value, `${id}|${key}`);
        cursor.delete();
      }
      cursor.continue();
    };
  };
}

let dbPromise = null;
function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    let req;
    try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch { return resolve(null); }
    req.onupgradeneeded = (e) => {
      const db = req.result;
      for (const name of [PROJECT_STORE, DOC_STORE, FILE_STORE]) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
      if (e.oldVersion >= 1 && db.objectStoreNames.contains(LEGACY_DOC_STORE)) migrateLegacyProject(db, req.transaction);
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab opening a newer version: step aside rather than block it.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return dbPromise;
}

/** One transaction over one or more stores; resolves with what `fn` returns (or the last request's result), null on any failure. */
function run(storeNames, mode, fn) {
  return openDb().then((db) => new Promise((resolve) => {
    if (!db) return resolve(null);
    let result = null;
    try {
      const tx = db.transaction(storeNames, mode);
      const store = (name) => tx.objectStore(name);
      const req = fn(Array.isArray(storeNames) ? store : store(storeNames), tx);
      if (req && 'onsuccess' in req) req.onsuccess = () => { result = req.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  }));
}

// THE OPEN PROJECT — whose document autosave writes, and whose files the
// put/get helpers below address.
let currentId = null;
export const currentProjectId = () => currentId;

const prefixed = (id, key) => `${id}|${key}`;
const projectRange = (id) => IDBKeyRange.bound(`${id}|`, `${id}|￿`);

const videoKey = (baseName) => `video:${baseName}`;
// The EDITING PROXY (backend/utils/proxyVideo.js): a browser-safe copy the
// editor plays. Kept BESIDE the original, never instead of it — the original
// is what ensureServerHasProjectFiles re-sends for an export, and exporting
// from the proxy would quietly turn a 4K video into a 1080p one.
const proxyKey = (baseName) => `proxy:${baseName}`;
const audioKey = (assetId) => `audio:${assetId}`;
const imageKey = (assetId) => `image:${assetId}`;
const clipKey = (assetId) => `clip:${assetId}`;

/** Saves a file Blob (the video, an imported audio file) under its key, in the open project. */
function putFile(key, blob) {
  if (!currentId) return Promise.resolve(null);
  return run(FILE_STORE, 'readwrite', (store) => store.put(blob, prefixed(currentId, key)));
}
function getFile(key) {
  if (!currentId) return Promise.resolve(null);
  return run(FILE_STORE, 'readonly', (store) => store.get(prefixed(currentId, key)));
}

// ── THE LIBRARY ──────────────────────────────────────────────────────────

/** A project made under a simulated account, before accounts were real: whoever signs in on this device has it. */
const leftBehind = (card) => REAL_ACCOUNTS && isSimulatedId(card.ownerId);

/**
 * Every project's card, newest edit first. A project deleted on the home
 * screen can be brought back until its Undo toast is gone; one left deleted
 * by a closed tab is purged on the next visit (`purgeTrashed`, the first list).
 */
export async function listProjects({ purgeTrashed = false } = {}) {
  const me = getSessionUser()?.id ?? null;
  const cards = (await run(PROJECT_STORE, 'readonly', (store) => store.getAll())) || [];
  // ACCOUNTS (V2.8.8): each project is its account's. Projects saved before
  // accounts existed belong to the first account signed in on this device.
  // The same for those of the simulated accounts, once accounts are real (V2.9.140).
  if (me) for (const card of cards.filter((c) => !c.ownerId || leftBehind(c))) { card.ownerId = me; await patchCard(card.id, { ownerId: me }); }
  const mine = cards.filter((c) => c.ownerId === me);
  if (purgeTrashed) for (const card of mine.filter((c) => c.deletedAt)) await purgeProject(card.id);
  return mine.filter((c) => !c.deletedAt).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function getProjectCard(id) {
  return id ? run(PROJECT_STORE, 'readonly', (store) => store.get(id)) : Promise.resolve(null);
}

function patchCard(id, patch) {
  return run(PROJECT_STORE, 'readwrite', (store) => {
    const get = store.get(id);
    get.onsuccess = () => { if (get.result) store.put({ ...get.result, ...patch }, id); };
  });
}

export function renameProject(id, name) {
  const clean = String(name || '').trim().slice(0, NAME_MAX);
  return clean ? patchCard(id, { name: clean }) : Promise.resolve(null);
}

/** Hidden from the library at once; gone for good on purgeProject (or the next visit). */
export const trashProject = (id) => patchCard(id, { deletedAt: Date.now() });
export const untrashProject = (id) => patchCard(id, { deletedAt: null });

/** Removes a project for good: its card, its document and every one of its files. */
export function purgeProject(id) {
  return run([PROJECT_STORE, DOC_STORE, FILE_STORE], 'readwrite', (store) => {
    store(PROJECT_STORE).delete(id);
    store(DOC_STORE).delete(id);
    store(FILE_STORE).delete(projectRange(id));
  });
}

/** A copy of a project — document, files and card — under a new id and "<name> copy". Returns the new card. */
export async function duplicateProject(id) {
  const card = await getProjectCard(id);
  if (!card) return null;
  const copyId = newProjectId();
  const now = Date.now();
  const copy = { ...card, id: copyId, name: `${card.name} copy`.slice(0, NAME_MAX), createdAt: now, updatedAt: now, deletedAt: null };
  await run([PROJECT_STORE, DOC_STORE, FILE_STORE], 'readwrite', (store) => {
    const doc = store(DOC_STORE).get(id);
    doc.onsuccess = () => { if (doc.result) store(DOC_STORE).put(doc.result, copyId); };
    store(FILE_STORE).openCursor(projectRange(id)).onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor) return;
      store(FILE_STORE).put(cursor.value, prefixed(copyId, String(cursor.key).slice(id.length + 1)));
      cursor.continue();
    };
    store(PROJECT_STORE).put(copy, copyId);
  });
  return copy;
}

/** A project as one file to keep or open elsewhere (V2.9.129): { blob, name }, or null when it is gone. */
export async function projectAsFile(id) {
  if (id === currentId) await flushProjectSave();
  const [card, doc] = await Promise.all([getProjectCard(id), run(DOC_STORE, 'readonly', (store) => store.get(id))]);
  if (!card || !doc) return null;
  const keys = (await run(FILE_STORE, 'readonly', (store) => store.getAllKeys(projectRange(id)))) || [];
  const files = [];
  for (const key of keys) {
    const blob = await run(FILE_STORE, 'readonly', (store) => store.get(key));
    if (blob instanceof Blob) files.push([String(key).slice(id.length + 1), blob]);
  }
  // The card's picture goes as a file of its own; whose it is stays behind.
  if (card.thumbnail instanceof Blob) files.push(['thumbnail', card.thumbnail]);
  const blob = packProject({ card: { name: card.name, createdAt: card.createdAt, duration: card.duration, demo: !!card.demo }, doc, files });
  const safe = card.name.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/ {2,}/g, ' ').trim() || 'Project';
  return { blob, name: `${safe}${PROJECT_FILE_EXTENSION}` };
}

/** Puts a project file in this device's library, as a new project of this account. Returns its card; throws with a message to show. */
export async function addProjectFromFile(file) {
  const { card, doc, files } = await unpackProject(file);
  const id = newProjectId();
  const now = Date.now();
  // Read out before the write: a file just picked can be slow, and a transaction does not wait.
  const ready = [];
  for (const [key, blob] of files) ready.push([key, blob instanceof File ? new File([await blob.arrayBuffer()], blob.name, { type: blob.type }) : new Blob([await blob.arrayBuffer()], { type: blob.type })]);
  const added = {
    id, name: (String(card.name || '').trim() || nameFromFile(file.name)).slice(0, NAME_MAX), createdAt: now, updatedAt: now,
    duration: Number(card.duration) || null, demo: !!card.demo, thumbnail: ready.find(([key]) => key === 'thumbnail')?.[1] || null,
    ownerId: getSessionUser()?.id ?? null
  };
  const done = await run([PROJECT_STORE, DOC_STORE, FILE_STORE], 'readwrite', (store) => {
    ready.forEach(([key, blob]) => { if (key !== 'thumbnail') store(FILE_STORE).put(blob, prefixed(id, key)); });
    store(DOC_STORE).put(doc, id);
    return store(PROJECT_STORE).put(added, id);
  });
  if (!done) throw new Error('There is not enough room on this device for that project. Free some space, then try again.');
  return added;
}

/** Asks the browser to keep this site's data when the disk runs low (best effort; some browsers ask the user, some decide on their own). */
export function requestPersistentStorage() {
  try { return navigator.storage?.persist?.() ?? Promise.resolve(false); } catch { return Promise.resolve(false); }
}

// ── THE OPEN PROJECT ─────────────────────────────────────────────────────

/**
 * A NEW project has begun (a fresh upload, or the demo): a new card in the
 * library, made the open project, with its video kept. Returns its id, and
 * whether the video could be stored.
 * Awaited before the proxy is saved, so the proxy lands in this project.
 */
export async function startProjectWithVideo(baseName, file, { name, demo = false } = {}) {
  const id = newProjectId();
  const now = Date.now();
  await run(PROJECT_STORE, 'readwrite', (store) => store.put({
    id, name: (name || nameFromFile(file?.name)).slice(0, NAME_MAX), createdAt: now, updatedAt: now, duration: null, demo, thumbnail: null,
    ownerId: getSessionUser()?.id ?? null
  }, id));
  currentId = id;
  discarded = false;
  lastThumbAt = 0;
  // A full disk fails this put (QuotaExceededError): the caller says so.
  const videoSaved = !(baseName && file) || !!(await putFile(videoKey(baseName), file));
  // The editor's state was set before this project existed; save it now.
  scheduleSave();
  return { id, videoSaved };
}

/**
 * The open project's video becomes a longer one with it at the start (V2.9.139,
 * ./components/joinVideos.js): kept under its own name, the old one let go once
 * the new one is safe. Resolves to whether this device kept it.
 */
export async function replaceProjectVideo(oldBaseName, baseName, file) {
  const saved = !!(await putFile(videoKey(baseName), file));
  if (saved && currentId) {
    const id = currentId;
    await run(FILE_STORE, 'readwrite', (store) => { store.delete(prefixed(id, videoKey(oldBaseName))); return store.delete(prefixed(id, proxyKey(oldBaseName))); });
  }
  return saved;
}

/** Keeps the editing proxy, so a reload plays it straight away instead of a video the browser may not decode. */
export function rememberProxyFile(baseName, blob) {
  if (!baseName || !blob) return Promise.resolve(null);
  return putFile(proxyKey(baseName), blob);
}

/** The saved editing proxy for this project, or null. */
export function getSavedProxyFile(baseName) {
  return baseName ? getFile(proxyKey(baseName)) : Promise.resolve(null);
}

/** Remembers an imported audio file, for the preview after a reload and for re-sending it to the server. */
export function rememberAudioFile(assetId, file) {
  if (!assetId || !file) return Promise.resolve(null);
  return putFile(audioKey(assetId), file);
}

/** Remembers an imported picture (shared/imageLayer.js), for the preview after a reload and for re-sending it to the server. */
export function rememberImageFile(assetId, file) {
  if (!assetId || !file) return Promise.resolve(null);
  return putFile(imageKey(assetId), file);
}

/** Remembers a scene's video clip (the server's own re-encoded file), for the preview after a reload and for re-sending it. */
export function rememberClipFile(assetId, file) {
  if (!assetId || !file) return Promise.resolve(null);
  return putFile(clipKey(assetId), file);
}

/** A remembered audio file, or null. */
export function getSavedAudioFile(assetId) {
  return assetId ? getFile(audioKey(assetId)) : Promise.resolve(null);
}

/** A remembered scene clip, or null. */
export function getSavedClipFile(assetId) {
  return assetId ? getFile(clipKey(assetId)) : Promise.resolve(null);
}

/** A remembered picture, or null. */
export function getSavedImageFile(assetId) {
  return assetId ? getFile(imageKey(assetId)) : Promise.resolve(null);
}

// ANALYSIS ARTIFACTS (object segmentation masks — objectSegmentation.js):
// derived data too big for the project document, kept beside it in the
// files store. Never uploaded; dropped with the project or when the analysis
// they belong to is replaced or goes stale.
const analysisKey = (key) => `analysis:${key}`;
export function putAnalysisFile(key, blob) {
  return key && blob ? putFile(analysisKey(key), blob) : Promise.resolve(null);
}
export function getAnalysisFile(key) {
  return key ? getFile(analysisKey(key)) : Promise.resolve(null);
}
export function deleteAnalysisFile(key) {
  if (!key || !currentId) return Promise.resolve(null);
  return run(FILE_STORE, 'readwrite', (store) => store.delete(prefixed(currentId, analysisKey(key))));
}

// THE CARD'S PICTURE: the frame on screen, video and every overlay canvas
// above it (captions, text, pictures), drawn small — what the creator last
// saw. A cross-origin or not-yet-decoded video simply leaves the old picture.
const THUMB_LAYERS = ['object-effects-canvas', 'images-under-canvas', 'captions-canvas', 'text-elements-canvas'];
// The captions' extra blend layers (V2.9.20) are made as needed: whichever are showing, after the first.
const thumbLayerIds = () => {
  const blends = Array.from(document.querySelectorAll('.captions-blend-layer.active')).map((c) => c.id);
  const at = THUMB_LAYERS.indexOf('captions-canvas') + 1;
  return [...THUMB_LAYERS.slice(0, at), ...blends, ...THUMB_LAYERS.slice(at)];
};
async function captureThumbnail() {
  // Mid-seek, the frame on screen is not yet the one asked for: wait for it (briefly).
  const playing = document.getElementById('preview-video');
  if (playing?.seeking) {
    await new Promise((done) => {
      const t = setTimeout(done, 800);
      playing.addEventListener('seeked', () => { clearTimeout(t); requestAnimationFrame(() => done()); }, { once: true });
    });
  }
  return new Promise((resolve) => {
    try {
      const video = document.getElementById('preview-video');
      if (!video || video.readyState < 2 || !video.videoWidth) return resolve(null);
      const frame = video.getBoundingClientRect();
      if (!frame.width || !frame.height) return resolve(null);
      const canvas = document.createElement('canvas');
      canvas.width = THUMB_WIDTH;
      canvas.height = Math.round(THUMB_WIDTH * frame.height / frame.width);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      for (const id of thumbLayerIds()) {
        const layer = document.getElementById(id);
        if (!layer?.width || !layer.height) continue;
        const r = layer.getBoundingClientRect();
        ctx.drawImage(layer,
          (r.left - frame.left) * canvas.width / frame.width, (r.top - frame.top) * canvas.height / frame.height,
          r.width * canvas.width / frame.width, r.height * canvas.height / frame.height);
      }
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.8);
    } catch {
      resolve(null);
    }
  });
}

let saveTimer = null;
let lastThumbAt = 0;
// Set when the open project has been put away (deleted): nothing — a pending
// save, the page-hide flush — may write it back.
let discarded = false;
// THE EDITS FIRST, THE PICTURE AFTER. The document is written at once, in
// this same task — the page may be going away (pagehide), and anything
// awaited before the write could lose the last edits with it. The card's
// picture is taken afterwards and written on its own, if there is still time.
function saveNow({ thumbnail = false } = {}) {
  saveTimer = null;
  const id = currentId;
  if (!id || discarded || !appState.isLoaded || !appState.baseName) return Promise.resolve(null);
  let doc;
  try {
    // Structured-clone-safe: a JSON round trip drops anything that isn't
    // plain data (a File, a function) instead of failing the whole save.
    doc = JSON.parse(JSON.stringify(getProjectSnapshot()));
  } catch {
    return Promise.resolve(null);
  }
  doc.savedAt = Date.now();
  const video = typeof document !== 'undefined' ? document.getElementById('preview-video') : null;
  const duration = Number.isFinite(video?.duration) ? video.duration : null;
  const written = run([DOC_STORE, PROJECT_STORE], 'readwrite', (store) => {
    store(DOC_STORE).put(doc, id);
    const get = store(PROJECT_STORE).get(id);
    get.onsuccess = () => {
      const card = get.result;
      if (card) store(PROJECT_STORE).put({ ...card, updatedAt: doc.savedAt, duration: duration ?? card.duration }, id);
    };
  });
  if (!thumbnail && Date.now() - lastThumbAt <= THUMB_EVERY_MS) return written;
  const pictured = captureThumbnail().then((picture) => {
    if (!picture || discarded) return null;
    lastThumbAt = Date.now();
    return patchCard(id, { thumbnail: picture });
  });
  return Promise.all([written, pictured]).then(([result]) => result);
}
function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, SAVE_DELAY_MS);
}

/** Writes any pending save immediately (tests, the page going away, leaving for the home screen). */
export function flushProjectSave({ thumbnail = false } = {}) {
  if (saveTimer) clearTimeout(saveTimer);
  return saveNow({ thumbnail });
}

/** Stops saving the open project — it has just been deleted elsewhere. */
export function forgetOpenProject() {
  discarded = true;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
}

let autosaveStarted = false;
/** Re-saves the open project a moment after any change. Idempotent. */
export function startProjectAutosave() {
  if (autosaveStarted) return;
  autosaveStarted = true;
  subscribe('*', (key) => {
    // Pure UI churn doesn't need a save; everything else might be an edit.
    if (key === 'history' || key === 'stateChanged' || key === 'isProcessing') return;
    scheduleSave();
  });
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => { flushProjectSave(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushProjectSave(); });
  }
}

/**
 * Opens a saved project: makes it the open project, restores its document
 * and returns the URL to play the video from (a fresh blob URL for an
 * uploaded video, the demo's own URL for the demo), or null when there is no
 * such project or its video can no longer be found.
 *
 * Imported audio tracks get fresh blob URLs too — the ones they were saved
 * with died with the page.
 */
export async function openSavedProject(id, { demoVideoUrl }) {
  const [card, doc] = await Promise.all([getProjectCard(id), run(DOC_STORE, 'readonly', (store) => store.get(id))]);
  if (!card || card.deletedAt || !doc || !doc.baseName) return null;
  // Another account's project does not open (a link copied between accounts on one device).
  const me = getSessionUser()?.id ?? null;
  if (card.ownerId && card.ownerId !== me && !leftBehind(card)) return null;
  currentId = id;
  discarded = false;
  lastThumbAt = card.thumbnail ? Date.now() : 0;

  let videoUrl = null;
  // Whether this reopened project still needs its proxy fetched (it was
  // reloaded before the proxy finished) — the caller resumes the wait.
  let awaitingProxy = false;
  if (doc.uploadedFile?.demo) {
    videoUrl = demoVideoUrl;
  } else {
    // The proxy first: it is the copy the browser is guaranteed to play. The
    // original is the fallback (and is always what an export is made from).
    const proxy = await getSavedProxyFile(doc.baseName);
    const blob = proxy || await getFile(videoKey(doc.baseName));
    if (!blob) { currentId = null; return null; }
    videoUrl = URL.createObjectURL(blob);
    awaitingProxy = !proxy;
  }

  const tracks = await Promise.all((doc.audioTracks || []).map(async (track) => {
    if (!track?.assetId) return track;
    const blob = await getFile(audioKey(track.assetId));
    return blob ? { ...track, url: URL.createObjectURL(blob) } : track;
  }));

  restoreProjectSnapshot(withCurrentSounds(withoutAutomaticPops({ ...doc, audioTracks: tracks })));
  return { videoUrl, name: card.name, savedAt: doc.savedAt || null, baseName: doc.baseName, awaitingProxy };
}

/**
 * Before a render: the server keeps an upload for 30 minutes and an imported
 * audio file for 24 hours, then purges it. A project reopened later — or
 * simply edited for longer than that — would fail to render ("original video
 * not found") or render with its music silently missing. This asks the server
 * which of this project's files it no longer has and sends those back from
 * the saved copies, under the same names, so nothing in the project changes.
 */
export async function ensureServerHasProjectFiles(apiBase) {
  // Pictures are checked for every project, the demo included (a picture
  // placed on the demo video is the user's own file, and is purged like any
  // other); the video and audio only for a real upload, as before.
  const isRealUpload = !!appState.baseName && !appState.uploadedFile?.demo;
  const baseName = isRealUpload ? appState.baseName : null;
  // ...and your own sounds used as sound effects (V2.9.28), the same imported files.
  const assetIds = isRealUpload ? [
    ...(appState.audioTracks || []).map((t) => t?.assetId),
    ...(appState.soundEvents || []).map((e) => userSoundAssetId(e?.soundId)),
    // ...and the video's separate mic recording (V2.9.128).
    appState.videoVoice?.mic?.assetId
  ].filter(Boolean) : [];
  // Image layers AND an image used as a replaced BACKGROUND (V2.1 subject
  // isolation): both are the user's own pictures, purged alike, and an
  // export without the background image would quietly lose it.
  const backgroundAssetIds = (appState.objectEffects || [])
    .filter((e) => e?.type === 'background' && e.enabled !== false && e.appearance?.mode === 'image')
    .map((e) => e.appearance.imageAssetId)
    .filter(Boolean);
  // ...and a picture filling a shape (V2.8.6).
  const shapeFillAssetIds = (appState.shapeLayers || []).map((s) => (s?.appearance?.fill?.kind === 'image' ? s.appearance.fill.assetId : null));
  // ...and the pictures in list cards (V2.8.6).
  (appState.lists || []).forEach((l) => (l?.items || []).forEach((it) => { if (it?.imageAssetId) shapeFillAssetIds.push(it.imageAssetId); }));
  // A moving picture's frames (its sprite sheet) are an asset of their own.
  // ...and a scene's picture (V2.9.20).
  const scenePictureIds = scenePictureAssets(appState.textElements).map((p) => p.assetId);
  // ...and pictures shown by Motion Studio parts (V2.9.34).
  const motionPictureIds = motionLayerPictureAssets(appState.motionLayers).map((p) => p.assetId);
  const graphicPictureIds = graphicLayerPictureAssets(appState.graphicLayers).map((p) => p.assetId);
  const imageAssetIds = [...new Set([...(appState.imageLayers || []).flatMap((img) => [img?.assetId, img?.animation?.assetId]), ...backgroundAssetIds, ...shapeFillAssetIds, ...scenePictureIds, ...motionPictureIds, ...graphicPictureIds].filter(Boolean))];
  // A scene's video clip (b-roll) is the user's own file too.
  const clipAssetIds = sceneClipAssets(appState.textElements);
  if (!baseName && !imageAssetIds.length && !clipAssetIds.length) return;
  let status;
  try {
    const res = await fetch(`${apiBase}/api/upload/session-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseName, assetIds, imageAssetIds, clipAssetIds })
    });
    if (!res.ok) return;
    status = await res.json();
  } catch {
    return;
  }

  if (baseName && status && status.videoPresent === false) {
    const blob = await getFile(videoKey(baseName));
    if (blob) {
      const form = new FormData();
      form.append('baseName', baseName);
      form.append('video', blob, appState.uploadedFile?.name || `${baseName}.mp4`);
      await fetch(`${apiBase}/api/upload/restore-video`, { method: 'POST', body: form }).catch(() => null);
    }
  }
  for (const assetId of (status?.missingAssets || [])) {
    const blob = await getFile(audioKey(assetId));
    if (!blob) continue;
    const form = new FormData();
    form.append('assetId', assetId);
    form.append('audio', blob, assetId);
    await fetch(`${apiBase}/api/upload/restore-audio`, { method: 'POST', body: form }).catch(() => null);
  }
  for (const assetId of (status?.missingImages || [])) {
    const blob = await getFile(imageKey(assetId));
    if (!blob) continue;
    const form = new FormData();
    form.append('assetId', assetId);
    form.append('image', blob, assetId);
    await fetch(`${apiBase}/api/upload/restore-image`, { method: 'POST', body: form }).catch(() => null);
  }
  for (const assetId of (status?.missingClips || [])) {
    const blob = await getFile(clipKey(assetId));
    if (!blob) continue;
    const form = new FormData();
    form.append('assetId', assetId);
    form.append('clip', blob, assetId);
    await fetch(`${apiBase}/api/upload/restore-clip`, { method: 'POST', body: form }).catch(() => null);
  }
}

// ── THE PERSON'S OWN LIBRARY (V2.9.33) ───────────────────────────────────
// Things kept on this device across every project — imported LUTs and saved
// colour looks — in the files store under `library|<kind>|<id>`, a prefix no
// project id starts with, so deleting a project never touches them. Too big
// for localStorage (a 33-point LUT is ~200 KB). Never uploaded.
const libraryKey = (kind, id) => `library|${kind}|${id}`;
const libraryRange = (kind) => IDBKeyRange.bound(`library|${kind}|`, `library|${kind}|￿`);

/** Every item of one kind (e.g. 'lut', 'look'), oldest first; [] when storage is unavailable. */
export async function listLibraryItems(kind) {
  const items = await run(FILE_STORE, 'readonly', (store) => store.getAll(libraryRange(kind)));
  return Array.isArray(items) ? items.sort((a, b) => (a?.created || 0) - (b?.created || 0)) : [];
}
/** Saves (or replaces) one item; resolves true when it was written. */
export async function putLibraryItem(kind, item) {
  if (!item?.id) return false;
  const done = await run(FILE_STORE, 'readwrite', (store) => store.put(item, libraryKey(kind, item.id)));
  return done !== null;
}
export function deleteLibraryItem(kind, id) {
  return run(FILE_STORE, 'readwrite', (store) => store.delete(libraryKey(kind, id)));
}
